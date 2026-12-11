# Design Document (`DESIGN.md`)

## 1. Overview & Model Pool
Copperline runs **Pi** (`@earendil-works/pi-coding-agent@1.8.0`) across engineering tasks. Because Pi resends the entire conversation transcript on every turn, switching models mid-session invalidates the provider's prompt cache and bills the whole prefix at full uncached rates. Our plugin routes per LLM call and per sub-task across two upstream model providers (Google Gemini + OpenAI via OpenRouter gateway) while pricing cache loss, preserving context integrity, and enforcing deterministic path floors:
- **Strong (`tier: 3`)**: `openrouter/google/gemini-4-hydrogen` (\$1.50 / 1M input, \$7.50 / 1M output, \$0.075 / 1M cache read = `0.05x`; switched from direct `google/gemini-4-hydrogen` in Policy `v1.1.0` after Phase 3 tuning revealed Google's direct Free Tier enforces a 20-requests/day cap).
- **Cheap (`tier: 1`)**: `openrouter/openai/gpt-5-nano` (\$0.05 / 1M input, \$0.40 / 1M output, \$0.005 / 1M cache read = `0.1x`; 30x cheaper input than Strong).
All prices, cache multipliers, minimum cacheable tokens, and source URLs live in `policy/prices.json`.

## 2. Engines & Shared Interface (`plugin/src/engines/`)
Both engines implement one pure interface (`types.ts`), swappable via `ROUTED_ENGINE=rules|llm` without changing `policy/policy.yaml`:
```ts
suggest(features: SessionFeatures): Promise<EngineSuggestion> | EngineSuggestion
// returns { model: string, effort: "low" | "medium" | "high", confidence: number }
```
1. **`RulesEngine` (`rules.ts`, zero-LLM)**: Reads `step_up` and `step_down` thresholds directly from `policy.yaml`. Recommends Strong (`medium`/`high` effort) on `failedCommandStreak >= 2`, `failingTestsAfterEdit`, `sameRegionEdits >= 3`, or `turnsWithoutProgress >= 4`; recommends Cheap (`low` effort) after `cleanTurnsWithPassingTests >= 5` or short initial prompts (`<= 2000` chars).
2. **`LlmEngine` (`llm.ts`, hosted decision model)**: Sends a compact JSON summary of numeric/count session features (never raw ticket/task text, preventing prompt injection) to `openai/gpt-5-nano` via OpenRouter (`max_tokens: 120, temperature: 0`) and parses `{model, effort, confidence}`.

Neither engine enforces policy; `applyPolicy()` (`policy.ts`) runs deterministically after `engine.suggest()`, applying `no_switch.router_disabled`, `allowed_models_filter`, `engine_confidence_min`, `cost_ceiling_per_task_usd`, `latency_target_ms_per_call`, `no_switch` guards, the `pricing.ts` payback check, and **last of all** `floors` (`payments/**`, `auth/**` -> `min_tier: 3`).

## 3. Routing Levels & Context Integrity
- **Level 1 — Per-call routing (`index.ts`)**: Runs on `before_agent_start` (Turn 1) and `turn_end` (Turns 2+) to select the model (`pi.setModel()`) and reasoning effort (`pi.setThinkingLevel()`) for the next turn. **Never rewrites Pi's system prompt, tool declarations, or message history** (`D15`), avoiding accidental prefix cache invalidation.
- **Level 2 — Sub-task routing (`subtask.ts`, `delegate` tool)**: Spawns an isolated `pi --print --mode json --no-session` child process that receives **only** a structured 5-part written specification (`Goal`, `Relevant File Paths`, `What Parent Already Learned`, `Constraints`, `Done Criterion`), never the parent's full conversation history. Logged at `level: "subtask"` with `subtask_spec_chars` and child token usage.

## 4. Switch-Cost Model (`plugin/src/pricing.ts`)
`evaluateSwitchCost()` is a pure function with zero I/O:
- **Cache warmth**: `cacheWarm = !cacheMarkedCold && prefixTokens >= min_cache_tokens && secondsSinceLastCall <= cache_lifetime_sec`.
- **Next-call cost**:
  - $\text{Stay} = P \cdot m_{\text{cur}} \cdot p_{\text{in,cur}} + I_{\text{new}} \cdot p_{\text{in,cur}} + O_{\text{exp}} \cdot p_{\text{out,cur}}$, where $m_{\text{cur}} = \text{read\_mult}$ if warm else $\text{write\_mult}$.
  - $\text{Switch} = P \cdot \text{write\_mult}_{\text{new}} \cdot p_{\text{in,new}} + I_{\text{new}} \cdot p_{\text{in,new}} + O_{\text{exp}} \cdot p_{\text{out,new}}$ (new model's cache is always cold).
- **Payback condition**: A switch is `beneficial` iff $(H - 1) \cdot (\text{SteadyStay} - \text{SteadySwitch}) > (\text{Switch} - \text{Stay})$ over projected remaining calls $H = \max(1, 20 - \text{turn})$. Verified on the brief's 60k-prefix check (`stay = 3,000` vs `switch = 15,000` token-equivalents).
- **Effort vs. model switch**: Phase 0 E2 (`docs/raw/e2_openrouter_gpt5nano.json`) proved changing `reasoning.effort` (`low -> high`) on `openai/gpt-5-nano` preserved **98.9%** of cached tokens (`11,648 / 11,780`), so the router adjusts effort freely without resetting cache warmth.

## 5. What Each Switch Loses & How Compaction Is Handled
1. **Prompt cache warmth**: Switching models discards the warm KV prefix on the current provider; `cache.recordModelSwitch()` marks the new model cold.
2. **Prior `thinking` blocks**: Inspected in `@earendil-works/pi-ai/dist/api/transform-messages.js` (lines 87–96): whenever `!isSameModel`, Pi strips all prior assistant `thinking` blocks because cryptographic thinking signatures are model-specific.
3. **Cross-provider `thought_signature` on tool calls**: Observed live in Phase 0 E1 and E4 (`docs/raw/e1_pi_stdout.jsonl`, `e4_probe.jsonl`): switching in-session from OpenRouter to Google Gemini after any `bash` tool call fails with **HTTP 400 `INVALID_ARGUMENT`** because Gemini requires a `thought_signature` on historical `functionCall` parts. `policy.ts` blocks that in-session switch (`no_switch_cross_provider_thought_signature_guard`) and routes mid-session escalations through `delegate`.
4. **Compaction (`cache.ts`)**: Pi's `session_compact` summarizes older turns into a new prefix (`branch-summarization.js`), invalidating the provider cache. `index.ts` subscribes to `session_compact` and calls `cache.recordCompaction()`, setting `cacheMarkedCold = true` so the next turn prices stay as cold and treats post-compaction as a low-penalty switch point.

## 6. Next-Call Model Switch Verification (Experiment E1)
Tested in Phase 0 inside Docker (`scripts/run_e1_e2_e3.mjs` + `plugin/src/phase0_probe.ts`): calling `await pi.setModel(target)` inside `turn_end` of Turn 1 emitted `model_select` immediately and dispatched **Turn 2** to the new provider and model in both directions (`openrouter -> google` in `docs/raw/e1_probe.jsonl` and `google -> openrouter` in `docs/raw/e1_reverse_probe.jsonl`).
