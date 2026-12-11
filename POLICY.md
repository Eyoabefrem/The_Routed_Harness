# Copperline Routing Policy (`POLICY.md`)

**Policy Version:** `1.1.0` (matches [`policy/policy.yaml`](policy/policy.yaml), [`plugin/src/policy.ts`](plugin/src/policy.ts), and [`plugin/src/engines/rules.ts`](plugin/src/engines/rules.ts) 1:1)

This document explains every routing rule in plain language so a non-engineer can audit what the router is allowed to do. Every key in `policy/policy.yaml` is read directly by code—nothing is hardcoded.

---

## 1. Allowed Models (`models`)
- **Strong (`tier: 3`)**: `openrouter/google/gemini-4-hydrogen` (Google Gemini provider via OpenRouter gateway; \$1.50 / 1M input, \$7.50 / 1M output, \$0.075 / 1M cache read; routed through OpenRouter after Phase 3 tuning showed Google's direct Free Tier caps `gemini-4-hydrogen` at 20 requests/day).
- **Cheap (`tier: 1`)**: `openrouter/openai/gpt-5-nano` (OpenAI provider via OpenRouter gateway; \$0.05 / 1M input, \$0.40 / 1M output, \$0.005 / 1M cache read; 30x cheaper input than Strong).
- Any engine suggestion outside this pool is rejected by `allowed_models_filter` and stays on the current model.

## 2. Engine Confidence Minimum (`engine_confidence_min: 0.6`)
- If the active routing engine (`rules` or `llm`) returns `confidence < 0.6`, `applyPolicy()` ignores the suggestion and keeps the current model and effort (`engine_confidence_min`).

## 3. Guardrails (`cost_ceiling_per_task_usd`, `latency_target_ms_per_call`)
- **Cost ceiling (`$1.50` per task)**: Once cumulative task spend reaches `$1.50`, `applyPolicy()` steps down to `cheap` at `low` effort (`cost_ceiling_per_task_usd`), unless overridden by a path floor.
- **Latency target (`15,000 ms` per call)**: If the previous call exceeded `15,000 ms` and target effort is `high`, `applyPolicy()` lowers effort to `medium` (`latency_target_effort_step_down`), keeping the prompt cache intact.

## 4. Step-Up Thresholds (`step_up` — read directly by `RulesEngine`)
Any one of these session signals causes `RulesEngine` to recommend Strong (`tier: 3`):
- `failed_command_streak: 2` — 2 or more consecutive failed `bash` commands.
- `failing_tests_after_edit: true` — a test command failed after an `edit` or `write`.
- `same_region_edits: 3` — the same file path was edited 3 or more times (raises effort to `high`).
- `turns_without_progress: 4` — 4 consecutive turns without a clean edit or passing test (raises effort to `high`).
- `initial_prompt_chars_for_strong: 2000` — on Turn 1, task prompts longer than 2,000 characters start on Strong (`medium` effort); shorter prompts recommend Cheap (`low` effort).

## 5. Step-Down Rule (`step_down`)
- `clean_turns_with_passing_tests: 5` — after 5 consecutive clean turns with passing tests, `RulesEngine` recommends stepping down to Cheap (`low` effort).
- `only_if: "switch_priced_beneficial_or_cache_cold"` — `applyPolicy()` permits the step-down **only** when `pricing.ts` projects positive net savings over remaining calls or when the cache is already cold (e.g., right after compaction). Otherwise it stays on the warm cache (`step_down_blocked_by_pricing`).

## 6. No-Switch Guards (`no_switch`)
- `router_disabled: true` — when an engineer runs `/route off` (or `ROUTED_DISABLED=1` for baselines A and B), the router pins one model and stops switching (`router_disabled`).
- `cross_provider_after_tool_calls: true` — blocks in-session switches from OpenRouter to Google Gemini once tool calls exist in history (`no_switch_cross_provider_thought_signature_guard`), raising effort to `high` instead, because Gemini rejects historical non-Gemini `functionCall` parts that lack a `thought_signature` (HTTP 400).
- `warm_short_horizon` (`min_prefix_tokens: 4096`, `max_remaining_calls: 4`) — blocks model switches when the cache is warm on a prefix above 4,096 tokens with fewer than 4 projected remaining calls (`no_switch_warm_short_horizon`), since a cold-cache write cannot pay back in time.

## 7. Path-Based Floors (`floors`) — Enforced **Last**
- **Rule**: Any session touching `payments/**` or `auth/**` requires `min_tier: 3` (Strong).
- **Enforcement**: Applied **last** in `applyPolicy()`—after the engine, cost ceiling, latency target, and no-switch guards—and verified across all 128 rule combinations in unit tests. Untrusted task/ticket text is never used to set or lower a floor.
- **Cross-provider escalation**: If a session on Cheap with prior tool calls touches `payments/**` or `auth/**` (where an in-session switch to Gemini would 400), `applyPolicy()` sets `delegateRequired: true` (`floor_min_tier_3_delegate_required`) and notifies the agent/engineer to run the sensitive work in an isolated `delegate` sub-task on Strong.
