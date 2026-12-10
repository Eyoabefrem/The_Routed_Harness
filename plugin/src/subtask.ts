import { spawnSync } from "node:child_process";
import type { TraceWriter } from "./trace.ts";

export interface SubtaskSpec {
  goal: string;
  relevant_paths: string[];
  parent_learned: string;
  constraints: string;
  done_criterion: string;
  model?: string;
}

export function formatSubtaskSpec(spec: SubtaskSpec): string {
  return [
    "# Delegated Sub-Task Specification",
    `## Goal\n${spec.goal}`,
    `## Relevant File Paths\n${spec.relevant_paths.map((p) => `- ${p}`).join("\n") || "- (none specified)"}`,
    `## What Parent Already Learned\n${spec.parent_learned}`,
    `## Constraints\n${spec.constraints}`,
    `## Done Criterion\n${spec.done_criterion}`,
  ].join("\n\n");
}

export interface SubtaskResult {
  output: string;
  exitCode: number;
  specChars: number;
  modelUsed: string;
  usage: { cached_in: number; uncached_in: number; out: number };
}

/**
 * Runs a fresh Pi child context with ONLY the written spec (never full parent history).
 */
export function runIsolatedSubtask(
  spec: SubtaskSpec,
  opts: {
    defaultModel: string;
    taskId: string;
    runId: string;
    policyVersion: string;
    turn: number;
    traceWriter?: TraceWriter;
  }
): SubtaskResult {
  const prompt = formatSubtaskSpec(spec);
  const modelKey = spec.model || opts.defaultModel;
  const slashIdx = modelKey.indexOf("/");
  const provider = slashIdx > 0 ? modelKey.slice(0, slashIdx) : "openrouter";
  const modelId = slashIdx > 0 ? modelKey.slice(slashIdx + 1) : modelKey;

  const start = Date.now();
  const res = spawnSync(
    "pi",
    ["--print", "--mode", "json", "--no-session", "--provider", provider, "--model", modelId],
    { input: prompt, encoding: "utf-8", maxBuffer: 5 * 1024 * 1024 }
  );
  const latencyMs = Date.now() - start;

  let cachedIn = 0;
  let uncachedIn = 0;
  let outTokens = 0;
  let finalText = res.stdout || "";

  for (const line of (res.stdout || "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line) as Record<string, unknown>;
      if (ev.type === "message_end") {
        const msg = ev.message as Record<string, unknown> | undefined;
        const usage = msg?.usage as Record<string, number> | undefined;
        if (usage) {
          cachedIn += usage.cacheRead ?? 0;
          uncachedIn += usage.input ?? 0;
          outTokens += usage.output ?? 0;
        }
        const content = msg?.content as Array<{ type?: string; text?: string }> | undefined;
        const text = content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
        if (text) finalText = text;
      }
    } catch {
      // ignore non-JSON lines
    }
  }

  opts.traceWriter?.append({
    ts: new Date().toISOString(),
    task_id: opts.taskId,
    run_id: opts.runId,
    config: process.env.ROUTED_CONFIG || "best",
    policy_version: opts.policyVersion,
    level: "subtask",
    turn: opts.turn,
    engine: {
      name: "delegate",
      inputs: { relevant_paths: spec.relevant_paths, spec_chars: prompt.length },
      output: { model: modelKey, effort: "medium", confidence: 1.0 },
    },
    floor_applied: false,
    rule_fired: "subtask_isolated_spec",
    estimate: {
      stay_cost: 0,
      switch_cost: 0,
      prefix_tokens: 0,
      cache_warm: false,
      prices_source: "delegate",
    },
    decision: { model: modelKey, effort: "medium", switched: true },
    served_model: modelKey,
    usage: {
      cached_in: cachedIn,
      uncached_in: uncachedIn,
      cache_write: 0,
      out: outTokens,
      latency_ms: latencyMs,
    },
    outcome: null,
    subtask_spec_chars: prompt.length,
  });

  return {
    output: finalText,
    exitCode: res.status ?? 1,
    specChars: prompt.length,
    modelUsed: modelKey,
    usage: { cached_in: cachedIn, uncached_in: uncachedIn, out: outTokens },
  };
}
