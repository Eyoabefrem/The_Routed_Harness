import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { CacheTracker } from "./cache.ts";
import { LlmEngine } from "./engines/llm.ts";
import { RulesEngine } from "./engines/rules.ts";
import type { EffortLevel, RoutingEngine, SessionFeatures } from "./engines/types.ts";
import { applyPolicy, loadPolicy, loadPriceTable, type PolicyDecision } from "./policy.ts";
import { SignalTracker } from "./signals.ts";
import { runIsolatedSubtask } from "./subtask.ts";
import { TraceWriter, type TraceRecord } from "./trace.ts";
import { formatRouteExplanation, formatTaskReceipt } from "./ui.ts";

function resolvePolicyFile(filename: string): string {
  const candidates = [
    path.resolve("/tmp/harbor-routed-policy", filename),
    path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../policy", filename),
    path.resolve(process.cwd(), "policy", filename),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Could not locate policy file: ${filename}`);
}

interface PendingCallMeta {
  turn: number;
  engineName: string;
  engineInputs: Record<string, unknown>;
  engineOutput: { model: string; effort: string; confidence: number };
  decision: PolicyDecision;
  prefixTokens: number;
}

export default function routedHarnessExtension(pi: ExtensionAPI): void {
  const policyPath = process.env.ROUTED_POLICY_PATH || resolvePolicyFile("policy.yaml");
  const pricesPath = process.env.ROUTED_PRICES_PATH || resolvePolicyFile("prices.json");
  const policy = loadPolicy(policyPath);
  const priceTable = loadPriceTable(pricesPath);

  const engineName = process.env.ROUTED_ENGINE || "rules";
  const engine: RoutingEngine =
    engineName === "llm"
      ? new LlmEngine({
          decisionModel: process.env.ROUTED_DECISION_MODEL || "openai/gpt-5-nano",
          strongModelKey: policy.models.strong.id,
          cheapModelKey: policy.models.cheap.id,
        })
      : new RulesEngine({
          strongModelKey: policy.models.strong.id,
          cheapModelKey: policy.models.cheap.id,
          stepUp: policy.step_up,
          stepDown: policy.step_down,
        });

  const defaultTracePath = fs.existsSync("/logs/agent")
    ? "/logs/agent/routed-traces.jsonl"
    : path.join(os.tmpdir(), "routed-traces.jsonl");
  const tracePath = process.env.ROUTED_TRACE_PATH || defaultTracePath;
  const receiptPath =
    process.env.ROUTED_RECEIPT_PATH ||
    path.join(path.dirname(tracePath), "routed-receipt.txt");
  const traces = new TraceWriter(tracePath);

  const taskId = process.env.ROUTED_TASK_ID || path.basename(process.cwd()) || "unknown-task";
  const runId = process.env.ROUTED_RUN_ID || `run-${Date.now()}`;
  const configName = process.env.ROUTED_CONFIG || "best";

  const signals = new SignalTracker();
  const cache = new CacheTracker();

  let turn = 0;
  let taskTextLength = 0;
  let taskCostUsd = 0;
  let lastLatencyMs = 0;
  let lastPrefixTokens = 0;
  let turnStartMs = Date.now();
  let routerDisabled = process.env.ROUTED_DISABLED === "1";
  let pinnedModelKey: string | undefined;
  let pendingCall: PendingCallMeta | undefined;

  const currentModelKey = (ctxModel?: { provider: string; id: string } | null): string =>
    ctxModel ? `${ctxModel.provider}/${ctxModel.id}` : policy.models.strong.id;

  const toEffort = (lvl: string): EffortLevel =>
    lvl === "low" || lvl === "high" ? lvl : "medium";

  pi.on("before_agent_start", async (event, ctx) => {
    if (event.messageType === "user" && typeof event.prompt === "string") {
      taskTextLength = event.prompt.length;
    }
    const curKey = currentModelKey(ctx.model);
    const curEffort = toEffort(pi.getThinkingLevel());
    const initFeatures: SessionFeatures = {
      turn: 1,
      currentModelKey: curKey,
      currentEffort: curEffort,
      prefixTokens: 0,
      taskTextLength,
      touchedPaths: signals.touchedPaths,
      failedCommandStreak: 0,
      failingTestsAfterEdit: false,
      sameRegionEdits: 0,
      turnsWithoutProgress: 0,
      cleanTurnsWithPassingTests: 0,
      taskCostUsd,
      lastLatencyMs,
      hasPriorToolCalls: false,
    };
    const initSuggestion = routerDisabled
      ? { model: curKey, effort: curEffort, confidence: 1.0 }
      : await engine.suggest(initFeatures);
    const initDecision = applyPolicy(policy, priceTable, {
      features: initFeatures,
      suggestion: initSuggestion,
      secondsSinceLastCall: cache.secondsSinceLastCall(),
      cacheMarkedCold: cache.cacheMarkedCold,
      projectedRemainingCalls: 20,
      routerDisabled,
      pinnedModelKey,
    });

    if (initDecision.effort !== curEffort) {
      pi.setThinkingLevel(initDecision.effort);
    }
    if (initDecision.switched) {
      const slash = initDecision.model.indexOf("/");
      const provider = slash > 0 ? initDecision.model.slice(0, slash) : "openrouter";
      const modelId = slash > 0 ? initDecision.model.slice(slash + 1) : initDecision.model;
      const target = ctx.modelRegistry.find(provider, modelId);
      if (target) {
        const ok = await pi.setModel(target);
        if (ok) cache.recordModelSwitch();
      }
    }

    pendingCall = {
      turn: 1,
      engineName: routerDisabled ? "pinned" : engine.name,
      engineInputs: { turn: 1, taskTextLength, prefixTokens: 0 },
      engineOutput: {
        model: initSuggestion.model,
        effort: initSuggestion.effort,
        confidence: initSuggestion.confidence,
      },
      decision: initDecision,
      prefixTokens: 0,
    };
  });

  pi.on("turn_start", async (_event, ctx) => {
    turn += 1;
    turnStartMs = Date.now();
    if (!pendingCall) {
      const curKey = currentModelKey(ctx.model);
      const curEffort = toEffort(pi.getThinkingLevel());
      const initSuggestion = { model: curKey, effort: curEffort, confidence: 1.0 };
      const initDecision = applyPolicy(policy, priceTable, {
        features: {
          turn,
          currentModelKey: curKey,
          currentEffort: curEffort,
          prefixTokens: 0,
          taskTextLength,
          touchedPaths: signals.touchedPaths,
          failedCommandStreak: 0,
          failingTestsAfterEdit: false,
          sameRegionEdits: 0,
          turnsWithoutProgress: 0,
          cleanTurnsWithPassingTests: 0,
          taskCostUsd,
          lastLatencyMs,
          hasPriorToolCalls: false,
        },
        suggestion: initSuggestion,
        secondsSinceLastCall: cache.secondsSinceLastCall(),
        cacheMarkedCold: cache.cacheMarkedCold,
        projectedRemainingCalls: 20,
        routerDisabled,
        pinnedModelKey,
      });
      pendingCall = {
        turn,
        engineName: "initial",
        engineInputs: { turn, taskTextLength, prefixTokens: 0 },
        engineOutput: initSuggestion,
        decision: initDecision,
        prefixTokens: 0,
      };
    }
  });

  pi.on("tool_execution_end", async (event) => {
    const args = (event as { args?: Record<string, unknown> }).args;
    signals.recordToolExecution(event.toolName, args, !!event.isError);
  });

  pi.on("session_compact", async () => {
    cache.recordCompaction();
  });

  pi.on("message_end", async (event) => {
    const msg = event.message as Record<string, unknown>;
    if (msg?.role !== "assistant") return;

    const usage = msg.usage as Record<string, unknown> | undefined;
    const cost = usage?.cost as Record<string, number> | undefined;
    const latencyMs = Date.now() - turnStartMs;
    lastLatencyMs = latencyMs;
    if (typeof cost?.total === "number") {
      taskCostUsd += cost.total;
    }

    const callUsage = {
      cached_in: Number(usage?.cacheRead ?? 0),
      uncached_in: Number(usage?.input ?? 0),
      cache_write: Number(usage?.cacheWrite ?? 0),
      out: Number(usage?.output ?? 0),
      latency_ms: latencyMs,
    };
    lastPrefixTokens = callUsage.cached_in + callUsage.uncached_in + callUsage.out;
    const servedModel = `${String(msg.provider ?? "unknown")}/${String(msg.model ?? "unknown")}`;

    if (pendingCall) {
      const record: TraceRecord = {
        ts: new Date().toISOString(),
        task_id: taskId,
        run_id: runId,
        config: configName,
        policy_version: policy.version,
        level: "call",
        turn: pendingCall.turn,
        engine: {
          name: pendingCall.engineName,
          inputs: pendingCall.engineInputs,
          output: pendingCall.engineOutput,
        },
        floor_applied: pendingCall.decision.floorApplied,
        rule_fired: pendingCall.decision.ruleFired,
        estimate: {
          stay_cost: pendingCall.decision.estimate.stayCostUsd,
          switch_cost: pendingCall.decision.estimate.switchCostUsd,
          prefix_tokens: pendingCall.prefixTokens,
          cache_warm: pendingCall.decision.estimate.cacheWarm,
          prices_source: pendingCall.decision.estimate.pricesSource,
        },
        decision: {
          model: pendingCall.decision.model,
          effort: pendingCall.decision.effort,
          switched: pendingCall.decision.switched,
        },
        served_model: servedModel,
        usage: callUsage,
        outcome: null,
      };
      traces.append(record);
      pendingCall = undefined;
    }

    cache.recordCallComplete();
  });

  pi.on("turn_end", async (_event, ctx) => {
    signals.endTurn();
    const curKey = currentModelKey(ctx.model);
    const curEffort = toEffort(pi.getThinkingLevel());
    const nextTurn = turn + 1;

    const features: SessionFeatures = {
      turn: nextTurn,
      currentModelKey: curKey,
      currentEffort: curEffort,
      prefixTokens: lastPrefixTokens,
      taskTextLength,
      touchedPaths: signals.touchedPaths,
      failedCommandStreak: signals.failedCommandStreak,
      failingTestsAfterEdit: signals.failingTestsAfterEdit,
      sameRegionEdits: signals.sameRegionEdits,
      turnsWithoutProgress: signals.turnsWithoutProgress,
      cleanTurnsWithPassingTests: signals.cleanTurnsWithPassingTests,
      taskCostUsd,
      lastLatencyMs,
      hasPriorToolCalls: signals.hasPriorToolCalls,
    };

    const suggestion = await engine.suggest(features);
    const engineInputs = {
      turn: features.turn,
      prefixTokens: features.prefixTokens,
      touchedPaths: features.touchedPaths,
      failedCommandStreak: features.failedCommandStreak,
      failingTestsAfterEdit: features.failingTestsAfterEdit,
      sameRegionEdits: features.sameRegionEdits,
      turnsWithoutProgress: features.turnsWithoutProgress,
      cleanTurnsWithPassingTests: features.cleanTurnsWithPassingTests,
      compactionCount: cache.compactionCount,
      cacheMarkedCold: cache.cacheMarkedCold,
    };

    const decision = applyPolicy(policy, priceTable, {
      features,
      suggestion,
      secondsSinceLastCall: cache.secondsSinceLastCall(),
      cacheMarkedCold: cache.cacheMarkedCold,
      projectedRemainingCalls: Math.max(1, 20 - nextTurn),
      routerDisabled,
      pinnedModelKey,
    });

    if (decision.delegateRequired) {
      ctx.ui.notify(
        `Floor requires ${policy.models.strong.id} on ${signals.touchedPaths.join(", ")}, ` +
          `but cross-provider history blocks in-session switch; use delegate tool on Strong.`,
        "warning"
      );
    }

    if (decision.effort !== curEffort) {
      pi.setThinkingLevel(decision.effort);
    }
    if (decision.switched) {
      const slash = decision.model.indexOf("/");
      const provider = slash > 0 ? decision.model.slice(0, slash) : "openrouter";
      const modelId = slash > 0 ? decision.model.slice(slash + 1) : decision.model;
      const target = ctx.modelRegistry.find(provider, modelId);
      if (target) {
        const ok = await pi.setModel(target);
        if (ok) cache.recordModelSwitch();
      }
    }

    pendingCall = {
      turn: nextTurn,
      engineName: engine.name,
      engineInputs,
      engineOutput: {
        model: suggestion.model,
        effort: suggestion.effort,
        confidence: suggestion.confidence,
      },
      decision,
      prefixTokens: lastPrefixTokens,
    };
  });

  pi.on("agent_end", async () => {
    traces.finalizeOutcome("completed");
    try {
      const receipt = formatTaskReceipt(traces.records, priceTable, policy.models.strong.id);
      fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
      fs.writeFileSync(receiptPath, receipt + "\n", "utf-8");
    } catch {
      // ignore receipt write failure on read-only paths
    }
  });

  pi.registerCommand("route", {
    description: "Inspect routing decisions (/route), receipt (/route receipt), or toggle (/route off|on)",
    handler: async (args, ctx) => {
      const arg = (args || "").trim().toLowerCase();
      if (arg === "off" || arg.startsWith("off ")) {
        routerDisabled = true;
        const explicit = arg.slice(3).trim();
        pinnedModelKey = explicit || currentModelKey(ctx.model);
        ctx.ui.notify(`Router OFF — pinned to ${pinnedModelKey}`, "info");
        return;
      }
      if (arg === "on") {
        routerDisabled = false;
        pinnedModelKey = undefined;
        ctx.ui.notify("Router ON", "info");
        return;
      }
      if (arg === "receipt") {
        ctx.ui.notify(formatTaskReceipt(traces.records, priceTable, policy.models.strong.id), "info");
        return;
      }
      ctx.ui.notify(formatRouteExplanation(traces.records, routerDisabled, pinnedModelKey), "info");
    },
  });

  pi.registerTool({
    name: "delegate",
    label: "Delegate Sub-Task",
    description:
      "Delegate a focused sub-task to a fresh Pi context with ONLY a written spec (no parent history). " +
      "Use this when escalating to a different provider or isolating a self-contained sub-problem.",
    parameters: Type.Object({
      goal: Type.String({ description: "Clear goal for the sub-task" }),
      relevant_paths: Type.Array(Type.String(), { description: "Relevant file paths" }),
      parent_learned: Type.String({ description: "Key facts the parent already learned" }),
      constraints: Type.String({ description: "Constraints and boundaries" }),
      done_criterion: Type.String({ description: "Exact criterion for completion" }),
      model: Type.Optional(Type.String({ description: "Optional provider/model override" })),
    }),
    async execute(_toolCallId, params) {
      const res = runIsolatedSubtask(params, {
        defaultModel: policy.models.strong.id,
        taskId,
        runId,
        policyVersion: policy.version,
        turn,
        traceWriter: traces,
      });
      return {
        content: [
          {
            type: "text",
            text: `Sub-task (${res.modelUsed}, exit=${res.exitCode}, spec=${res.specChars} chars):\n${res.output}`,
          },
        ],
        details: { usage: res.usage, specChars: res.specChars, modelUsed: res.modelUsed },
      };
    },
  });
}
