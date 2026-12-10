export type EffortLevel = "low" | "medium" | "high";

export interface SessionFeatures {
  turn: number;
  currentModelKey: string;
  currentEffort: EffortLevel;
  prefixTokens: number;
  taskTextLength: number;
  touchedPaths: string[];
  failedCommandStreak: number;
  failingTestsAfterEdit: boolean;
  sameRegionEdits: number;
  turnsWithoutProgress: number;
  cleanTurnsWithPassingTests: number;
  taskCostUsd: number;
  lastLatencyMs: number;
  hasPriorToolCalls: boolean;
}

export interface EngineSuggestion {
  model: string;
  effort: EffortLevel;
  confidence: number;
  reason?: string;
}

export interface RoutingEngine {
  readonly name: string;
  suggest(features: SessionFeatures): Promise<EngineSuggestion> | EngineSuggestion;
}
