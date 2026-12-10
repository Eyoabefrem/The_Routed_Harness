import type { EffortLevel, EngineSuggestion, RoutingEngine, SessionFeatures } from "./types.ts";

export type LlmCaller = (prompt: string) => Promise<string>;

export interface LlmEngineConfig {
  decisionModel: string;
  strongModelKey: string;
  cheapModelKey: string;
  caller?: LlmCaller;
}

const VALID_EFFORTS = new Set<EffortLevel>(["low", "medium", "high"]);

/**
 * Cheap LLM decision engine (D6): sends a compact numeric/path summary (never raw task text)
 * and parses JSON { model, effort, confidence }.
 */
export class LlmEngine implements RoutingEngine {
  readonly name = "llm";
  private readonly cfg: LlmEngineConfig;

  constructor(cfg: LlmEngineConfig) {
    this.cfg = cfg;
  }

  async suggest(f: SessionFeatures): Promise<EngineSuggestion> {
    const summary = {
      turn: f.turn,
      currentModel: f.currentModelKey,
      currentEffort: f.currentEffort,
      prefixTokens: f.prefixTokens,
      touchedPathsCount: f.touchedPaths.length,
      failedCommandStreak: f.failedCommandStreak,
      failingTestsAfterEdit: f.failingTestsAfterEdit,
      sameRegionEdits: f.sameRegionEdits,
      turnsWithoutProgress: f.turnsWithoutProgress,
      cleanTurnsWithPassingTests: f.cleanTurnsWithPassingTests,
    };

    const prompt =
      `Choose next model (${this.cfg.strongModelKey} or ${this.cfg.cheapModelKey}) and effort (low|medium|high) ` +
      `for this coding session state. Reply ONLY with JSON {"model":string,"effort":"low"|"medium"|"high","confidence":number}.\n` +
      JSON.stringify(summary);

    try {
      const raw = this.cfg.caller ? await this.cfg.caller(prompt) : await this.callOpenRouter(prompt);
      const match = raw.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(match ? match[0] : raw) as Partial<EngineSuggestion>;
      const effort: EffortLevel = VALID_EFFORTS.has(parsed.effort as EffortLevel)
        ? (parsed.effort as EffortLevel)
        : f.currentEffort;
      const confidence = typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5;
      const model = typeof parsed.model === "string" && parsed.model ? parsed.model : f.currentModelKey;
      return { model, effort, confidence, reason: "llm decision" };
    } catch {
      return {
        model: f.currentModelKey,
        effort: f.currentEffort,
        confidence: 0.0,
        reason: "llm decision parse/call fallback",
      };
    }
  }

  private async callOpenRouter(prompt: string): Promise<string> {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error("OPENROUTER_API_KEY missing");
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.cfg.decisionModel,
        messages: [{ role: "user", content: prompt }],
        max_tokens: 120,
        temperature: 0,
      }),
    });
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? "{}";
  }
}
