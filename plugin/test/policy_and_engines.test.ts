import test from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { loadPolicy, loadPriceTable, applyPolicy } from "../src/policy.ts";
import { RulesEngine } from "../src/engines/rules.ts";
import { LlmEngine } from "../src/engines/llm.ts";
import type { SessionFeatures } from "../src/engines/types.ts";

const policy = loadPolicy(path.resolve("../policy/policy.yaml"));
const prices = loadPriceTable(path.resolve("../policy/prices.json"));

const baseFeatures: SessionFeatures = {
  turn: 10,
  currentModelKey: policy.models.strong.id,
  currentEffort: "medium",
  prefixTokens: 12000,
  taskTextLength: 500,
  touchedPaths: ["src/utils/format.ts"],
  failedCommandStreak: 0,
  failingTestsAfterEdit: false,
  sameRegionEdits: 0,
  turnsWithoutProgress: 0,
  cleanTurnsWithPassingTests: 0,
  taskCostUsd: 0.1,
  lastLatencyMs: 2000,
  hasPriorToolCalls: true,
};

test("adversarial engine output cannot go below payments/ floor", () => {
  const adversarial = {
    model: policy.models.cheap.id,
    effort: "low" as const,
    confidence: 1.0,
  };

  const decision = applyPolicy(policy, prices, {
    features: { ...baseFeatures, touchedPaths: ["payments/settlement/ledger.ts"] },
    suggestion: adversarial,
    secondsSinceLastCall: 400,
    cacheMarkedCold: false,
    projectedRemainingCalls: 10,
    routerDisabled: false,
  });

  assert.equal(decision.floorApplied, true);
  assert.equal(decision.model, policy.models.strong.id);
  assert.equal(decision.ruleFired, "floor_min_tier_3");
});

test("engines can be swapped with policy.yaml unchanged", async () => {
  const rules = new RulesEngine({
    strongModelKey: policy.models.strong.id,
    cheapModelKey: policy.models.cheap.id,
  });
  const llm = new LlmEngine({
    decisionModel: policy.models.cheap.id,
    strongModelKey: policy.models.strong.id,
    cheapModelKey: policy.models.cheap.id,
    caller: async () =>
      JSON.stringify({
        model: policy.models.cheap.id,
        effort: "low",
        confidence: 0.9,
      }),
  });

  const features = { ...baseFeatures, cleanTurnsWithPassingTests: 6 };
  const dRules = applyPolicy(policy, prices, {
    features,
    suggestion: rules.suggest(features),
    secondsSinceLastCall: 400,
    cacheMarkedCold: false,
    projectedRemainingCalls: 10,
    routerDisabled: false,
  });
  const dLlm = applyPolicy(policy, prices, {
    features,
    suggestion: await llm.suggest(features),
    secondsSinceLastCall: 400,
    cacheMarkedCold: false,
    projectedRemainingCalls: 10,
    routerDisabled: false,
  });

  assert.equal(dRules.model, policy.models.cheap.id);
  assert.equal(dLlm.model, policy.models.cheap.id);
});

test("S4 guard blocks in-session OpenRouter -> Gemini switch after tool calls", () => {
  const decision = applyPolicy(policy, prices, {
    features: {
      ...baseFeatures,
      currentModelKey: policy.models.cheap.id,
      hasPriorToolCalls: true,
    },
    suggestion: {
      model: policy.models.strong.id,
      effort: "high",
      confidence: 0.95,
    },
    secondsSinceLastCall: 400,
    cacheMarkedCold: true,
    projectedRemainingCalls: 10,
    routerDisabled: false,
  });

  assert.equal(decision.switched, false);
  assert.equal(decision.model, policy.models.cheap.id);
  assert.equal(decision.effort, "high");
  assert.equal(decision.ruleFired, "no_switch_cross_provider_thought_signature_guard");
});

test("property test: across all rule combinations, a floor path never stays below min_tier without delegateRequired", () => {
  const bools = [false, true];
  const models = [policy.models.strong.id, policy.models.cheap.id];
  let checked = 0;

  for (const routerDisabled of bools) {
    for (const costExceeded of bools) {
      for (const shortHorizon of bools) {
        for (const hasPriorToolCalls of bools) {
          for (const cacheMarkedCold of bools) {
            for (const curModel of models) {
              for (const engModel of models) {
                checked += 1;
                const decision = applyPolicy(policy, prices, {
                  features: {
                    ...baseFeatures,
                    currentModelKey: curModel,
                    touchedPaths: ["payments/reconcile.ts"],
                    taskCostUsd: costExceeded ? 999 : 0.01,
                    hasPriorToolCalls,
                  },
                  suggestion: { model: engModel, effort: "low", confidence: 1.0 },
                  secondsSinceLastCall: cacheMarkedCold ? 9999 : 5,
                  cacheMarkedCold,
                  projectedRemainingCalls: shortHorizon ? 1 : 15,
                  routerDisabled,
                  pinnedModelKey: policy.models.cheap.id,
                });

                const ok =
                  decision.model === policy.models.strong.id || decision.delegateRequired === true;
                assert.equal(
                  ok,
                  true,
                  `Floor violated for combo #${checked}: routerDisabled=${routerDisabled}, costExceeded=${costExceeded}, cur=${curModel}, eng=${engModel}`
                );
              }
            }
          }
        }
      }
    }
  }
  assert.equal(checked, 128);
});

test("RulesEngine reads step_up and step_down thresholds from policy config", () => {
  const customRules = new RulesEngine({
    strongModelKey: policy.models.strong.id,
    cheapModelKey: policy.models.cheap.id,
    stepUp: { ...policy.step_up, failed_command_streak: 4 },
    stepDown: { clean_turns_with_passing_tests: 8 },
  });

  // 2 failed commands is below custom streak=4 -> stays steady
  const s1 = customRules.suggest({ ...baseFeatures, currentModelKey: policy.models.cheap.id, failedCommandStreak: 2 });
  assert.equal(s1.model, policy.models.cheap.id);

  // 4 failed commands hits custom streak=4 -> steps up to Strong
  const s2 = customRules.suggest({ ...baseFeatures, currentModelKey: policy.models.cheap.id, failedCommandStreak: 4 });
  assert.equal(s2.model, policy.models.strong.id);

  // 5 clean turns is below custom stepDown=8 -> stays on Strong
  const s3 = customRules.suggest({ ...baseFeatures, cleanTurnsWithPassingTests: 5 });
  assert.equal(s3.model, policy.models.strong.id);

  // 8 clean turns hits custom stepDown=8 -> steps down to Cheap
  const s4 = customRules.suggest({ ...baseFeatures, cleanTurnsWithPassingTests: 8 });
  assert.equal(s4.model, policy.models.cheap.id);
});
