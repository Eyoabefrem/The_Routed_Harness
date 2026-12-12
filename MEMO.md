# Memo: Evaluation of Per-Call Model Routing for Pi (`MEMO.md`)

**To:** VP of Engineering, Copperline  
**From:** Agent Platform Engineering  
**Date:** 2026-12-12  
**Subject:** SWE-rebench Held-Out Evaluation of The Routed Harness (`Policy v1.1.0`)

## 1. Recommendation: Do Not Adopt Automated Routing in Production Yet
**Keep Copperline's 220 engineers pinned to our Strong baseline model (`A`) for active coding, and deploy the routing plugin only in shadow/receipt mode (`/route off`) until paid-tier quota headroom and non-inferior pass rates are demonstrated on a larger benchmark.** You asked for the honest answer if routing does not yet pay for us; on this week's unseen held-out tasks (`N = 5`), automated routing demonstrated real per-call token savings and high prompt-cache retention (`84.3%`), **but solved `0 / 5` tasks across all configurations (`A`, `B`, and `Best`)** and exposed concrete cross-provider escalation limits.

## 2. What Routing Saved and Cost on the Held-Out Tasks (`RESULTS.md`)
We evaluated pinned Strong (`A`: `openrouter/google/gemini-4-hydrogen`, \$1.50/\$7.50 per 1M), pinned Cheap (`B`: `openrouter/openai/gpt-5-nano`, \$0.05/\$0.40 per 1M — `30x` cheaper input), and our pre-registered D8 winner (`Best`: zero-LLM `RulesEngine` + `Policy v1.1.0`) across the 5 shared SWE-rebench tasks (`HELDOUT.md`):
- **Accuracy (`Passed / Total`)**: `0 / 5` across `A`, `B`, and `Best` (matching `0 / 3` in tuning). Because zero tasks passed, **Cost per Passed Task is undefined (`N/A`)**—we cannot claim net productivity savings today.
- **Dollar Spend & Cache Economics**:
  - On compact tasks (`<= 2,000` chars, `3 / 5` held-out tasks), `Best` routed Turn 1 to Cheap (`low` effort). On `nesquena__hermes-webui-330_interface`, `Best` ran a full **16-turn** coding session up to a `55,322`-token prefix for just **`$0.0095` total** (`84.3%` cache hit rate, `2,537 ms` median call latency), compared with `$0.14–$0.30` per task on Strong during tuning (`$0.4439` across 2 Strong tasks).
  - **Numeric break-even (`pricing.ts`)**: Because warm Strong cache reads (`0.05 * $1.50 = $0.075/1M`) still exceed cold Cheap uncached writes (`$0.050/1M`), stepping **down** (`Strong -> Cheap`) breaks even immediately on **call 1 ($H^* = 1$)** at any prefix size (unlike a `5x` pool with `1.25x` cache-write premium on a `60k` warm prefix, which needs **$H^* = 7$ pure-prefix calls** or **$3$ full coding turns** to break even). Conversely, stepping **up** (`Cheap -> Strong`) on a warm `14.8k` prefix (`nesquena` Turn 5) jumps single-call cost **`84.8x`** (`$0.00032` -> `$0.0275`, `+$0.0061/call` thereafter, $H^* = \infty$ in token dollars)—meaning step-ups pay back only when they flip a failed task to passing ($\Delta p_{\text{pass}} > 0.17\%$ at \$50/engineer-hour over 10 turns) or enforce a safety floor.
  - Pre-call switch/stay cost estimates tracked actual provider billing within a **median absolute drift of `$0.000250 / call`** (`scripts/drift.py`), and our pre-committed failure predictions achieved a **Brier score of `0.0394`** (`FAILURES.md`), accurately predicting opportunistic prompt-cache misses (`S3`, `p = 0.65`, observed) while avoiding warm-prefix cost spikes (`S1`) and cross-provider HTTP 400 crashes (`S4`).
- **What Went Wrong**:
  1. **Mid-session escalation friction**: Once tool calls exist in history, Google Gemini rejects non-Gemini tool history (`HTTP 400: missing thought_signature`). Our policy guard (`no_switch_cross_provider_thought_signature_guard`) prevented the crash on Turns 5–16 and raised Cheap to `high` effort, but `gpt-5-nano` failed to voluntarily invoke our isolated `delegate` sub-task tool to bring in Strong.
  2. **Quota & harness limits**: Google's direct Free Tier capped Strong at `20 requests/day` in tuning, OpenRouter's `$0.0307/call` reservation blocked Strong (`402`) on `A` and the 2 long-prompt `Best` tasks under micro-credit limits, and Harbor `0.28.0` on Windows hit a `cp1252` `UnicodeDecodeError` (`pi.py:630`) on UTF-8 logs.

## 3. What an Engineer Sees & How to Turn It Off
- **Visibility (`/route` & `/route receipt`)**: At any point, `/route` prints a plain-English explanation of the last 5 routing decisions (which model and effort ran, which policy rule fired, cache warmth/hit rate, and stay vs. switch cost). At task completion, Pi writes `routed-receipt.txt` reporting **task model mix** (per-model call share, effort distribution, and spend), **task cache hit rate** (cached vs. total input tokens), and actual spend vs. the clearly labelled **`ESTIMATE`** if pinned to Strong (`A`).
- **Safety Floors**: Edits touching `payments/**` or `auth/**` are locked to Strong (`min_tier: 3`) **last** in code—after the engine, cost ceiling, and no-switch rules—so prompt text in a ticket can never downgrade payment or auth work.
- **One-Command Kill Switch**: Any engineer can immediately stop routing and pin a single model for the rest of their session by typing:
  ```text
  /route off
  ```
  (or `/route off openrouter/google/gemini-4-hydrogen`, and `ROUTED_DISABLED=1` disables routing fleet-wide in CI).
