import type { EffortLevel, EngineSuggestion, RoutingEngine, SessionFeatures } from "./types.ts";

export interface RulesStepUpThresholds {
  failed_command_streak: number;
  failing_tests_after_edit: boolean;
  same_region_edits: number;
  turns_without_progress: number;
  initial_prompt_chars_for_strong?: number;
}

export interface RulesStepDownThresholds {
  clean_turns_with_passing_tests: number;
}

export interface RulesEngineConfig {
  strongModelKey: string;
  cheapModelKey: string;
  stepUp?: RulesStepUpThresholds;
  stepDown?: RulesStepDownThresholds;
}

const DEFAULT_STEP_UP: Required<RulesStepUpThresholds> = {
  failed_command_streak: 2,
  failing_tests_after_edit: true,
  same_region_edits: 3,
  turns_without_progress: 4,
  initial_prompt_chars_for_strong: 2000,
};

const DEFAULT_STEP_DOWN: RulesStepDownThresholds = {
  clean_turns_with_passing_tests: 5,
};

/**
 * Zero-LLM feature-based routing engine (D5).
 * All thresholds come from policy/policy.yaml when passed via RulesEngineConfig.
 */
export class RulesEngine implements RoutingEngine {
  readonly name = "rules";
  private readonly cfg: RulesEngineConfig;
  private readonly stepUp: Required<RulesStepUpThresholds>;
  private readonly stepDown: RulesStepDownThresholds;

  constructor(cfg: RulesEngineConfig) {
    this.cfg = cfg;
    this.stepUp = { ...DEFAULT_STEP_UP, ...(cfg.stepUp ?? {}) };
    this.stepDown = { ...DEFAULT_STEP_DOWN, ...(cfg.stepDown ?? {}) };
  }

  suggest(f: SessionFeatures): EngineSuggestion {
    const troubled =
      f.failedCommandStreak >= this.stepUp.failed_command_streak ||
      (this.stepUp.failing_tests_after_edit && f.failingTestsAfterEdit) ||
      f.sameRegionEdits >= this.stepUp.same_region_edits ||
      f.turnsWithoutProgress >= this.stepUp.turns_without_progress;

    if (troubled) {
      const effort: EffortLevel =
        f.turnsWithoutProgress >= this.stepUp.turns_without_progress ||
        f.sameRegionEdits >= this.stepUp.same_region_edits
          ? "high"
          : "medium";
      return {
        model: this.cfg.strongModelKey,
        effort,
        confidence: 0.85,
        reason: "step-up signal triggered",
      };
    }

    if (f.cleanTurnsWithPassingTests >= this.stepDown.clean_turns_with_passing_tests) {
      return {
        model: this.cfg.cheapModelKey,
        effort: "low",
        confidence: 0.85,
        reason: "clean streak step-down",
      };
    }

    if (f.turn <= 1) {
      if (f.taskTextLength > this.stepUp.initial_prompt_chars_for_strong) {
        return {
          model: this.cfg.strongModelKey,
          effort: "medium",
          confidence: 0.7,
          reason: "long initial task prompt",
        };
      }
      return {
        model: this.cfg.cheapModelKey,
        effort: "low",
        confidence: 0.75,
        reason: "compact initial task",
      };
    }

    return {
      model: f.currentModelKey,
      effort: f.currentEffort,
      confidence: 0.65,
      reason: "steady state",
    };
  }
}
