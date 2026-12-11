# Sources and Verified Pricing / Cache Rules

All numbers, model IDs, cache multipliers, TTLs, and minimum prefix lengths below were retrieved directly from live official documentation or live APIs on **2026-12-07 / 2026-12-08** unless marked **UNVERIFIED**.

---

## 1. Pi Coding Agent Package & Harbor Adapter

- **Brief spelling vs npm**:
  - `@earendilworks/pi-coding-agent` (no hyphen): **404 Not Found** on npm (`npm view` on 2026-12-08).
  - `@earendil-works/pi-coding-agent` (with hyphen): **Real package**, version `1.8.0`.
  - **Publishers / Maintainers**: `mitsuhiko <armin.ronacher@active-4.com>`, `badlogic <mario@badlogicgames.com>`, `rwachtler <r.wachtler@outlook.com>`.
  - **Repository**: https://github.com/earendil-works/pi.git (`packages/coding-agent`)
  - **npm**: https://www.npmjs.com/package/@earendil-works/pi-coding-agent
- **Harbor Adapter (`harbor==0.28.0`)**:
  - `harbor/agents/installed/pi.py` line 46 sets `_CURRENT_PI_PACKAGE = "@earendil-works/pi-coding-agent"`.
  - Version pinning inside Harbor task containers: `Pi.install()` runs `npm install -g --ignore-scripts {package_name}{version_spec}`, where `version_spec` comes from `--agent-kwarg version=1.8.0` (or `version=PINNED_PI_VERSION` in `scripts/harbor_pi_routed.py`).

---

## 2. Provider 1: Google Gemini (Strong Tier)

- **Pricing page**: https://ai.google.dev/gemini-api/docs/pricing (fetched 2026-12-07)
- **Context caching docs**: https://ai.google.dev/gemini-api/docs/caching (fetched 2026-12-07)
- **Rate limits docs**: https://ai.google.dev/gemini-api/docs/rate-limits (fetched 2026-12-08)

### Models Accessible With `GEMINI_API_KEY` (`v1beta/models`, queried 2026-12-08)
Key `generateContent` + `thinking=True` models returned by `https://generativelanguage.googleapis.com/v1beta/models`:
- `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen`, `gemini-4-argon` (deprecated 2026-12-15 -> routes to `gemini-4-carbon`)
- `gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-3.6-flash`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`
- `gemini-3.1-pro-preview`, `gemini-3.1-pro-preview-customtools`, `gemini-3-flash-preview`, `gemini-3.1-flash-lite`
- `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`

### Strong Tier Candidates (Paid Tier, per 1M tokens in USD)
| Model ID | Input / 1M | Output / 1M (incl. thinking) | Cache Read / 1M | Min Prefix | Cache Mode & TTL |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `gemini-4-carbon` *(Most capable)* | **$4.00** | **$20.00** | **$0.20** (`0.05x`) | **4,096 tokens** | Implicit only (RAM best-effort up to 24h + SSD up to 12h; no storage fee). Not on Free Tier. |
| `gemini-4-neon` | **$3.00** | **$15.00** | **$0.15** (`0.05x`) | **4,096 tokens** | Implicit only (RAM + SSD). Not on Free Tier. |
| `gemini-4-hydrogen` | **$1.50** | **$7.50** | **$0.075** (`0.05x`) | **4,096 tokens** | Implicit only (RAM + SSD). Available on Free Tier. |

### Gemini Rate Limits
- **Spend limits** (`ai.google.dev/gemini-api/docs/rate-limits`): Free = N/A (`gemini-4-carbon` and `gemini-4-neon` are Paid Tier only); Tier 1 = **$10 / 10 minutes**; Tier 2 / Tier 3 = **$200 / 10 minutes**. Cached input tokens count at discounted rate toward spend limit, and 1:1 toward TPM.
- **Per-model RPM / RPD**: Dynamically shown per project in AI Studio (`https://aistudio.google.com/rate-limit`). **Observed live in Phase 3 tuning** (`tuning/runs/rules/2026-12-11__13-25-03/.../agent/pi.txt` line 8): Google's direct Free Tier enforces `GenerateRequestsPerDayPerProjectPerModel-FreeTier = 20` (**20 requests/day**) on `gemini-4-hydrogen`. Consequently, Policy `v1.1.0` accesses `google/gemini-4-hydrogen` via OpenRouter (`openrouter/google/gemini-4-hydrogen`, verified in `@earendil-works/pi-ai@1.8.0` `openrouter.json` at the identical `$1.50 / $7.50 / $0.075` per 1M rates).

---

## 3. Provider 2: OpenRouter (Cheap Tier Candidates)

- **Live models API**: https://openrouter.ai/api/v1/models (queried 2026-12-08)
- **Rate limits docs**: https://openrouter.ai/docs/api-reference/limits (via web search 2026-12-08)

All candidates below support **`tools`**, **`reasoning` (`thinking`/effort)**, and **`input_cache_read`** (cached-token reporting), with `per_request_limits: null`:

| OpenRouter Model ID | Input / 1M | Output / 1M | Cache Read / 1M | Cache Write / 1M | Context | Ratio vs `gemini-4-carbon` ($4 / $20) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `qwen/qwen3.7-flash` *(<=32k)* | **$0.0300** | **$0.1300** | **$0.0060** | **$0.0380** | 1,000,000 | **133x** input / **154x** output *(note: tiers up at >32k to $0.10/$0.40)* |
| `openai/gpt-5-nano` | **$0.0500** | **$0.4000** | **$0.0050** (`0.1x`) | N/A | 400,000 | **80x** input / **50x** output *(supports `reasoning_effort`)* |
| `deepseek/deepseek-v4.1-flash` | **$0.0503** | **$0.4800** | **$0.0180** | N/A | 1,048,576 | **79.5x** input / **41.7x** output *(supports `reasoning_effort`)* |
| `qwen/qwen4-35b-a3b` | **$0.0600** | **$0.3600** | **$0.0030** (`0.05x`) | N/A | 1,048,576 | **66.7x** input / **55.6x** output *(supports `reasoning_effort`)* |
| `z-ai/glm-5.3-flash` | **$0.0399** | **$0.0784** | **$0.0300** | N/A | 1,048,576 | **100x** input / **255x** output *(supports `reasoning_effort`)* |

- **OpenRouter Rate Limits**:
  - **Paid models**: No OpenRouter plan-based RPM/RPD limit; limits come from upstream providers (OpenRouter retries/falls back on `429`), subject only to DDoS burst protection.
  - **Free models (`:free`)**: 20 RPM; 50 RPD (<$10 lifetime credits) or 1,000 RPD (>=$10 lifetime credits).

---

## 4. Gemini Thought Signatures (`thought-signatures` docs)

- **Source**: https://ai.google.dev/gemini-api/docs/thought-signatures (retrieved via search_web 2026-12-08)
- **Documented Cross-Model History Handling**: When replaying `functionCall` parts from another model (that did not emit a Gemini `thoughtSignature`), Google documents placing the dummy bypass string **`skip_thought_signature_validator`** (supported on both Gemini API and Vertex AI) or `context_engineering_is_the_way_to_go` in the `thoughtSignature` field to avoid `400 INVALID_ARGUMENT`. Google notes this is a migration/replay fallback and can degrade multi-step reasoning context; Pi 1.8.0's `google-generative-ai` provider does not inject it automatically.
