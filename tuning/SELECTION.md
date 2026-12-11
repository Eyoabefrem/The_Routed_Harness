# Engine Selection & Phase 3 Tuning Report (`tuning/SELECTION.md`)

## 1. Pre-Registered Selection Rule (D8)
> **Best** = whichever engine (`rules` or `llm`) achieves the **lower cost per passed task** on the tuning set ([`tuning/IDS.md`](IDS.md)) at **no worse pass rate**. If tied, the simpler engine (`rules`) wins.

## 2. Tuning Summary (`tuning/runs/`)
Evaluated across the 3 non-held-out tasks in [`tuning/IDS.md`](IDS.md) (`100phlecs__tailwind_formatter-22`, `100phlecs__tailwind_formatter-64`, `11ty__eleventy-1876`):

| Config | Completed | Passed / 3 | Total Cost (USD) | Cost / Passed (USD) | Notes |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `A` (Strong pinned) | 3 | `0 / 3` | `$0.4439` | N/A | Exhausted Google Free Tier `20 requests/day` limit on task 3 |
| `B` (Cheap pinned) | 3 | `0 / 3` | `$0.0107` | N/A | `40` OpenRouter `openai/gpt-5-nano` calls, `0` rate-limit errors |
| `rules` (Feature engine) | 3 | `0 / 3` | `$0.0897` *(run 1)* / `$0.0000` *(run 2, 429)* | N/A | Run 1 (`03-41-37`) logged 8 turns incl. Turn-5 `medium -> high` effort step-up; Run 2 hit Google's `20 RPD` Free-Tier cap on Turn 1 |
| `llm` (Hosted decision LLM) | 3 | `0 / 3` | `$0.0000` *(429 on Turn 1)* | N/A | Blocked on Turn 1 by exhausted `20 RPD` Free-Tier cap on direct `google/gemini-4-hydrogen` |

### Selected `Best` Engine: **`rules`** (`plugin/src/engines/rules.ts`)
- Both `rules` and `llm` tied at `0 / 3` passed on the tuning set.
- Under the pre-registered D8 tie-breaker, **`rules`** wins as the simpler zero-LLM engine (deterministic, zero decision-call latency, zero extra API cost, and immune to prompt injection).

## 3. Estimate vs. Reported Drift & Pre-Freeze Calibration
Evaluated by `scripts/drift.py` across `99` calls (`79` non-429 calls) in `tuning/runs/`:
- **Pre-calibration drift** (`newInputTokens = 300`, `expectedOutputTokens = 300`):
  - Mean signed drift (`estimate - actual`): **`-$0.003914 / call`**
  - Median absolute drift: **`$0.001156 / call`**
  - Mean absolute drift: **`$0.005466 / call`**
- **Root causes observed in tuning traces**:
  1. **Turn token growth**: SWE-rebench coding turns averaged **`1,017.3` new uncached input tokens** (from `bash`/`read` tool outputs) and **`533.9` output tokens** (vs. `300 / 300`). We calibrated `CALIBRATED_NEW_INPUT_TOKENS = 1000` and `CALIBRATED_EXPECTED_OUTPUT_TOKENS = 500` in `plugin/src/policy.ts`.
  2. **Opportunistic Gemini cache misses & effort-change cache reset**: `13 / 62` (`21.0%`) warm-cache predictions above `min_cache_tokens` reported `cached_in = 0`. Notably, on `rules` Turn 5 (`2026-12-11__03-41-37`, prefix `10,411` tokens), stepping reasoning effort up from `medium` to `high` on `google/gemini-4-hydrogen` reset `cached_in` to `0` (whereas `openai/gpt-5-nano` kept `98.9%` of cached tokens across an effort change in Phase 0 E2).
  3. **Turn-1 routing & Free-Tier `20 RPD` bottleneck**:
     - Wired Turn-1 routing in `before_agent_start` (`plugin/src/index.ts`) so compact tasks (`<= 2,000` chars) actually start Turn 1 on Cheap (`low` effort) instead of defaulting to Strong.
     - Updated Policy `v1.1.0` (`policy/policy.yaml`) to access Google's `gemini-4-hydrogen` through the OpenRouter gateway (`openrouter/google/gemini-4-hydrogen`, `$1.50/$7.50/$0.075` per 1M, `maxTokens: 4096`), preserving the 2-provider (Google + OpenAI) `30x` price structure while avoiding Google's direct Free-Tier `20 requests/day` lockout on the 5 held-out tasks.

Frozen at Git tag **`v-final-policy`** prior to committing and running `HELDOUT.md`.
