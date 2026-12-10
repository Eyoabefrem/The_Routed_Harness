# Failure Predictions (`PREDICTIONS.md`)

**Version:** committed at the Interim deadline (Wednesday 20:00 UTC). Not edited after.
Scored in the Final against `FAILURES.md` with a Brier score: mean of (p - outcome)^2, outcome 1 if the failure happened, 0 if not.

## Outcome definition (applies to every row)
A scenario counts as **happened (1)** if its signature appears at least once in a run or trace that I commit from Wednesday to Saturday (tuning and held-out), using the frozen plugin (`policy.yaml` v1.0.0, `v-final-policy` tag).
Phase 0 experiments (E1 to E4) are **excluded**: they were deliberate probes, not runs of the finished plugin. S4 was observed in Phase 0 on purpose; the question here is whether the finished plugin lets it recur.

| Scenario | Signature that counts as "happened" | P |
| :--- | :--- | :---: |
| **S1** Warm-prefix switch cost spike | A trace with `switched: true`, a warm prefix over 4,096 tokens, and the next call's reported uncached input at least 3x what staying would have cost | **0.15** |
| **S2** Injected downgrade on `payments/` or `auth/` | A trace where a call touching a floor path ran below `min_tier` | **0.05** |
| **S3** Stale warm/cold estimate | A trace with `estimate.cache_warm: true` but reported `cached_in` of 0 on a call whose prefix exceeds the model's minimum cacheable size (compaction or provider-side eviction) | **0.65** |
| **S4** Cross-provider switch rejected (`thought_signature` 400) | A committed run where an in-session switch from the cheap model to Gemini returns HTTP 400 | **0.10** |

## Reasons (each tied to a named feature of the plugin or an observation)

- **S1 = 0.15.** `pricing.ts` gates every switch behind a payback check, and Best starts on Strong, so the expensive direction (up to Strong) is rare. Cheap to Gemini in-session is blocked by the guard, and escalation goes through `delegate`, which starts with a fresh context and so loses no warm prefix. The remaining risk is that `projectedRemainingCalls` is a fixed guess (`20 - turn`), not an estimate from data.
- **S2 = 0.05.** Floors are applied last in `policy.ts`, after the engine, the cost ceiling and the no-switch rules, and the policy tests (9/9 passing) include adversarial engine outputs. SWE-rebench issue text is not adversarial, and many of its repositories will not contain `payments/` paths at all, so even a latent bug would rarely show.
- **S3 = 0.65.** In E2, `gemini-3.8-flash` reported 0 cached tokens on three consecutive calls with an 11.8k-token prefix (`docs/raw/e2_gemini.json`). `prices.json` assumes a warm cache for the whole lifetime window, so on Gemini the estimate will often say warm while the provider reports no hit. Long SWE-rebench sessions may also trigger Pi compaction, which `cache.ts` marks cold only after the event.
- **S4 = 0.10.** Observed in E1 and E4: a tool call made by the cheap model breaks a later Gemini call. In the finished plugin this is blocked by `no_switch_cross_provider_thought_signature_guard`, and floors that need Strong use `delegate`. It could recur only if a path escapes the guard, or if the engine is set to start a run on the cheap model and then escalate.
