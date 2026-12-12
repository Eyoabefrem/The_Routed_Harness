import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CacheTracker } from "../src/cache.ts";
import { SignalTracker } from "../src/signals.ts";
import { formatSubtaskSpec } from "../src/subtask.ts";
import { TraceWriter } from "../src/trace.ts";
import { formatTaskReceipt } from "../src/ui.ts";
import { applyPolicy, loadPolicy, loadPriceTable } from "../src/policy.ts";
import { RulesEngine } from "../src/engines/rules.ts";

test("signals track failed command streak, test failures after edit, and repeat edits", () => {
  const s = new SignalTracker();
  s.recordToolExecution("edit", { path: "payments/ledger.ts" }, false);
  s.recordToolExecution("edit", { path: "payments/ledger.ts" }, false);
  s.recordToolExecution("edit", { path: "payments/ledger.ts" }, false);
  s.recordToolExecution("bash", { command: "npm test" }, true);
  s.recordToolExecution("bash", { command: "npm test" }, true);
  s.endTurn();

  assert.equal(s.sameRegionEdits, 3);
  assert.equal(s.failedCommandStreak, 2);
  assert.equal(s.failingTestsAfterEdit, true);
  assert.deepEqual(s.touchedPaths, ["payments/ledger.ts"]);
});

test("compaction resets cache warmth and enables priced step-down switch in policy", () => {
  const c = new CacheTracker();
  c.recordCallComplete(1000);
  assert.equal(c.cacheMarkedCold, false);

  const policy = loadPolicy(path.resolve("../policy/policy.yaml"));
  const prices = loadPriceTable(path.resolve("../policy/prices.json"));
  const rules = new RulesEngine({
    strongModelKey: policy.models.strong.id,
    cheapModelKey: policy.models.cheap.id,
    stepUp: policy.step_up,
    stepDown: policy.step_down,
  });

  const features = {
    turn: 18,
    currentModelKey: policy.models.strong.id,
    currentEffort: "medium" as const,
    prefixTokens: 20_000,
    taskTextLength: 500,
    touchedPaths: ["src/format.ts"],
    failedCommandStreak: 0,
    failingTestsAfterEdit: false,
    sameRegionEdits: 0,
    turnsWithoutProgress: 0,
    cleanTurnsWithPassingTests: 5,
    taskCostUsd: 0.05,
    lastLatencyMs: 1200,
    hasPriorToolCalls: true,
  };

  // Before compaction: warm prefix > 4096 with only 2 remaining calls blocks switch
  const beforeCompact = applyPolicy(policy, prices, {
    features,
    suggestion: rules.suggest(features),
    secondsSinceLastCall: 10,
    cacheMarkedCold: c.cacheMarkedCold,
    projectedRemainingCalls: 2,
    routerDisabled: false,
  });
  assert.equal(beforeCompact.estimate.cacheWarm, true);
  assert.equal(beforeCompact.switched, false);
  assert.equal(beforeCompact.ruleFired, "no_switch_warm_short_horizon");

  // Compaction fires -> resets cacheMarkedCold = true -> switch now proceeds on cold cache!
  c.recordCompaction();
  assert.equal(c.cacheMarkedCold, true);
  assert.equal(c.compactionCount, 1);

  const afterCompact = applyPolicy(policy, prices, {
    features,
    suggestion: rules.suggest(features),
    secondsSinceLastCall: 10,
    cacheMarkedCold: c.cacheMarkedCold,
    projectedRemainingCalls: 2,
    routerDisabled: false,
  });
  assert.equal(afterCompact.estimate.cacheWarm, false);
  assert.equal(afterCompact.switched, true);
  assert.equal(afterCompact.model, policy.models.cheap.id);
});

test("subtask spec contains all 5 required sections and receipt labels ESTIMATE", () => {
  const spec = formatSubtaskSpec({
    goal: "Fix rounding bug",
    relevant_paths: ["payments/calc.ts"],
    parent_learned: "Line 42 uses Math.floor instead of Math.round",
    constraints: "Do not modify public API",
    done_criterion: "npm test passes",
  });
  assert.match(spec, /Goal/);
  assert.match(spec, /Relevant File Paths/);
  assert.match(spec, /What Parent Already Learned/);
  assert.match(spec, /Constraints/);
  assert.match(spec, /Done Criterion/);

  const tmp = path.join(os.tmpdir(), `trace-test-${Date.now()}.jsonl`);
  const tw = new TraceWriter(tmp);
  tw.append({
    ts: new Date().toISOString(),
    task_id: "t1",
    run_id: "r1",
    config: "best",
    policy_version: "1.0.0",
    level: "call",
    turn: 1,
    engine: { name: "rules", inputs: {}, output: { model: "openrouter/openai/gpt-5-nano", effort: "low", confidence: 0.8 } },
    floor_applied: false,
    rule_fired: "engine_accepted",
    estimate: { stay_cost: 0.001, switch_cost: 0.002, prefix_tokens: 5000, cache_warm: true, prices_source: "test" },
    decision: { model: "openrouter/openai/gpt-5-nano", effort: "low", switched: false },
    served_model: "openrouter/openai/gpt-5-nano",
    usage: { cached_in: 4000, uncached_in: 1000, cache_write: 0, out: 200, latency_ms: 500 },
    outcome: null,
  });
  tw.finalizeOutcome("completed");
  const lines = fs.readFileSync(tmp, "utf-8").trim().split("\n");
  assert.equal(JSON.parse(lines[0]).outcome, "completed");
  fs.unlinkSync(tmp);

  const prices = loadPriceTable(path.resolve("../policy/prices.json"));
  const receipt = formatTaskReceipt(tw.records, prices, "openrouter/google/gemini-4-hydrogen");
  assert.match(receipt, /ESTIMATE/);
  assert.match(receipt, /Cache hit rate: 80\.0% \(4000 cached \/ 5000 total input tokens; 200 output tokens\)/);
  assert.match(receipt, /Model mix: openrouter\/openai\/gpt-5-nano: 1\/1 calls \(100\.0%/);
});
