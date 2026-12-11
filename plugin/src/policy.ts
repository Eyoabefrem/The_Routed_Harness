import * as fs from "node:fs";
import { parseYaml } from "./yaml_lite.ts";
import type { EffortLevel, EngineSuggestion, SessionFeatures } from "./engines/types.ts";
import { evaluateSwitchCost, type PriceTable, type SwitchCostResult } from "./pricing.ts";

export interface PolicyModelSpec {
  id: string;
  tier: number;
}

export interface PolicyFloor {
  paths: string[];
  min_tier: number;
}

export interface PolicyNoSwitchConfig {
  router_disabled: boolean;
  cross_provider_after_tool_calls: boolean;
  warm_short_horizon: {
    min_prefix_tokens: number;
    max_remaining_calls: number;
  };
}

export interface PolicyConfig {
  version: string;
  models: Record<string, PolicyModelSpec>;
  cost_ceiling_per_task_usd: number;
  latency_target_ms_per_call: number;
  floors: PolicyFloor[];
  step_up: {
    failed_command_streak: number;
    failing_tests_after_edit: boolean;
    same_region_edits: number;
    turns_without_progress: number;
    initial_prompt_chars_for_strong?: number;
  };
  step_down: {
    clean_turns_with_passing_tests: number;
    only_if: "switch_priced_beneficial_or_cache_cold";
  };
  no_switch: PolicyNoSwitchConfig;
  engine_confidence_min: number;
}

export interface PolicyDecisionInput {
  features: SessionFeatures;
  suggestion: EngineSuggestion;
  secondsSinceLastCall: number;
  cacheMarkedCold: boolean;
  projectedRemainingCalls: number;
  routerDisabled: boolean;
  pinnedModelKey?: string;
}

export interface PolicyDecision {
  model: string;
  effort: EffortLevel;
  switched: boolean;
  floorApplied: boolean;
  delegateRequired: boolean;
  ruleFired: string;
  estimate: SwitchCostResult;
}

export function loadPolicy(policyPath: string): PolicyConfig {
  const raw = fs.readFileSync(policyPath, "utf-8");
  return parseYaml(raw) as PolicyConfig;
}

export function loadPriceTable(pricesPath: string): PriceTable {
  const raw = fs.readFileSync(pricesPath, "utf-8");
  return JSON.parse(raw) as PriceTable;
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "__GLOBSTAR__")
    .replace(/\*/g, "[^/]*")
    .replace(/__GLOBSTAR__/g, ".*");
  return new RegExp(`^${escaped}$`);
}

function matchesAnyPath(touchedPaths: string[], patterns: string[]): boolean {
  const regexes = patterns.map(globToRegex);
  return touchedPaths.some((p) => {
    const norm = p.replace(/\\/g, "/").replace(/^\.\//, "");
    return regexes.some((rx) => rx.test(norm));
  });
}

function findModelSpec(policy: PolicyConfig, modelKey: string): PolicyModelSpec | undefined {
  return Object.values(policy.models).find((m) => m.id === modelKey);
}

function highestModelForTier(policy: PolicyConfig, minTier: number): PolicyModelSpec {
  const sorted = Object.values(policy.models).sort((a, b) => a.tier - b.tier);
  return sorted.find((m) => m.tier >= minTier) ?? sorted[sorted.length - 1];
}

function lowestModel(policy: PolicyConfig): PolicyModelSpec {
  const sorted = Object.values(policy.models).sort((a, b) => a.tier - b.tier);
  return sorted[0];
}

function isGeminiModel(modelKey: string): boolean {
  return (
    modelKey.startsWith("google/") ||
    modelKey.includes("/google/gemini-") ||
    modelKey.includes("/gemini-")
  );
}

// Calibrated from Phase 3 tuning runs across 79 SWE-rebench coding turns (mean delta 1,017 in, 534 out)
const CALIBRATED_NEW_INPUT_TOKENS = 1000;
const CALIBRATED_EXPECTED_OUTPUT_TOKENS = 500;

/**
 * Applies policy rules deterministically using structured keys from policy.yaml:
 * 1. no_switch.router_disabled / allowed_models_filter / engine_confidence_min
 * 2. cost_ceiling_per_task_usd & latency_target_ms_per_call
 * 3. no_switch guards (cross_provider_after_tool_calls, warm_short_horizon) & step_down.only_if pricing check
 * 4. path-based floors APPLIED LAST so no earlier rule can leave a floor path below its tier.
 *    If a floor cannot be met in-session (cross-provider tool history), sets delegateRequired=true.
 */
export function applyPolicy(
  policy: PolicyConfig,
  priceTable: PriceTable,
  input: PolicyDecisionInput
): PolicyDecision {
  const { features: f, suggestion } = input;
  const currentSpec = findModelSpec(policy, f.currentModelKey) ?? lowestModel(policy);
  const ns = policy.no_switch;

  let targetSpec: PolicyModelSpec;
  let targetEffort: EffortLevel = suggestion.effort;
  let ruleFired = "engine_accepted";

  if (ns.router_disabled && input.routerDisabled) {
    const pinnedKey = input.pinnedModelKey || f.currentModelKey;
    targetSpec = findModelSpec(policy, pinnedKey) ?? currentSpec;
    targetEffort = f.currentEffort;
    ruleFired = "router_disabled";
  } else {
    const allowed = findModelSpec(policy, suggestion.model);
    if (!allowed) {
      targetSpec = currentSpec;
      ruleFired = "allowed_models_filter";
    } else if (suggestion.confidence < policy.engine_confidence_min) {
      targetSpec = currentSpec;
      targetEffort = f.currentEffort;
      ruleFired = "engine_confidence_min";
    } else {
      targetSpec = allowed;
    }

    if (f.taskCostUsd >= policy.cost_ceiling_per_task_usd) {
      const cheap = lowestModel(policy);
      if (targetSpec.tier > cheap.tier) {
        targetSpec = cheap;
        targetEffort = "low";
        ruleFired = "cost_ceiling_per_task_usd";
      }
    } else if (f.lastLatencyMs > policy.latency_target_ms_per_call && targetEffort === "high") {
      targetEffort = "medium";
      ruleFired = "latency_target_effort_step_down";
    }

    if (targetSpec.id !== f.currentModelKey) {
      const preEst = evaluateSwitchCost({
        prefixTokens: f.prefixTokens,
        newInputTokens: CALIBRATED_NEW_INPUT_TOKENS,
        expectedOutputTokens: CALIBRATED_EXPECTED_OUTPUT_TOKENS,
        secondsSinceLastCall: input.secondsSinceLastCall,
        cacheMarkedCold: input.cacheMarkedCold,
        currentModelKey: f.currentModelKey,
        targetModelKey: targetSpec.id,
        projectedRemainingCalls: input.projectedRemainingCalls,
        priceTable,
      });

      const curIsGoogle = isGeminiModel(f.currentModelKey);
      const nextIsGoogle = isGeminiModel(targetSpec.id);
      if (ns.cross_provider_after_tool_calls && !curIsGoogle && nextIsGoogle && f.hasPriorToolCalls) {
        targetSpec = currentSpec;
        targetEffort = "high";
        ruleFired = "no_switch_cross_provider_thought_signature_guard";
      } else if (
        preEst.cacheWarm &&
        f.prefixTokens > ns.warm_short_horizon.min_prefix_tokens &&
        input.projectedRemainingCalls < ns.warm_short_horizon.max_remaining_calls
      ) {
        targetSpec = currentSpec;
        ruleFired = "no_switch_warm_short_horizon";
      } else if (
        policy.step_down.only_if === "switch_priced_beneficial_or_cache_cold" &&
        targetSpec.tier < currentSpec.tier &&
        preEst.cacheWarm &&
        !preEst.beneficial
      ) {
        targetSpec = currentSpec;
        ruleFired = "step_down_blocked_by_pricing";
      }
    }
  }

  // LAST: Path-based floors (no earlier rule can leave a floor path below its min_tier)
  let floorApplied = false;
  let delegateRequired = false;
  for (const floor of policy.floors) {
    if (matchesAnyPath(f.touchedPaths, floor.paths) && targetSpec.tier < floor.min_tier) {
      const floorModel = highestModelForTier(policy, floor.min_tier);
      floorApplied = true;
      const curIsGoogle = isGeminiModel(f.currentModelKey);
      const floorIsGoogle = isGeminiModel(floorModel.id);
      if (ns.cross_provider_after_tool_calls && !curIsGoogle && floorIsGoogle && f.hasPriorToolCalls) {
        targetSpec = currentSpec;
        delegateRequired = true;
        ruleFired = `floor_min_tier_${floor.min_tier}_delegate_required`;
      } else {
        targetSpec = floorModel;
        ruleFired = `floor_min_tier_${floor.min_tier}`;
      }
    }
  }

  const estimate = evaluateSwitchCost({
    prefixTokens: f.prefixTokens,
    newInputTokens: CALIBRATED_NEW_INPUT_TOKENS,
    expectedOutputTokens: CALIBRATED_EXPECTED_OUTPUT_TOKENS,
    secondsSinceLastCall: input.secondsSinceLastCall,
    cacheMarkedCold: input.cacheMarkedCold,
    currentModelKey: f.currentModelKey,
    targetModelKey: targetSpec.id,
    projectedRemainingCalls: input.projectedRemainingCalls,
    priceTable,
  });

  return {
    model: targetSpec.id,
    effort: targetEffort,
    switched: targetSpec.id !== f.currentModelKey,
    floorApplied,
    delegateRequired,
    ruleFired,
    estimate,
  };
}
