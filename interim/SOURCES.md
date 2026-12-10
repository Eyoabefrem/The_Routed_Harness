# Interim Sources (`interim/SOURCES.md`)

Alias-keyed references for `interim/ADMISSION.md` scenarios, matching `docs/SOURCES.md` and `docs/EXPERIMENTS.md`.

- **`[SRC-GEMINI-PRICE]`**: Google Gemini Developer API Pricing — https://ai.google.dev/gemini-api/docs/pricing (retrieved 2026-12-07). Documents `gemini-4-carbon` (\$4.00/1M in, \$20.00/1M out, \$0.20/1M cache read) and `gemini-3.8-flash` (\$0.75/1M in, \$3.75/1M out, \$0.075/1M cache read).
- **`[SRC-GEMINI-CACHE]`**: Google Gemini Context Caching — https://ai.google.dev/gemini-api/docs/caching (retrieved 2026-12-07). Documents 4,096-token minimum for implicit caching, opportunistic RAM/SSD retention, and no write surcharge.
- **`[SRC-GEMINI-THOUGHT]`**: Google AI Studio Thought Signatures — https://aistudio.google.com/docs/thought-signatures (referenced in Gemini HTTP 400 error observed in `docs/raw/e1_pi_stdout.jsonl` on 2026-12-08).
- **`[SRC-OPENROUTER-MODELS]`**: OpenRouter Live Models API — https://openrouter.ai/api/v1/models (queried 2026-12-08). Documents `openai/gpt-5-nano` (\$0.05/1M in, \$0.40/1M out, \$0.005/1M cache read, `tools`, `reasoning_effort`).
- **`[SRC-PI-SRC]`**: Installed Pi source (`@earendil-works/pi-coding-agent@1.8.0`, `pi-ai/dist/api/transform-messages.js` lines 87–96, `pi-coding-agent/dist/core/compaction/branch-summarization.js`) and repo https://github.com/earendil-works/pi.git.
- **`[SRC-E1-E3]`**: Phase 0 Experiments & Raw Logs (`docs/EXPERIMENTS.md`, `docs/raw/e1_probe.jsonl`, `docs/raw/e1_pi_stdout.jsonl`, `docs/raw/e1_reverse_probe.jsonl`, `docs/raw/e4_probe.jsonl`, `docs/raw/e2_openrouter_gpt5nano.json`, `docs/raw/e2_gemini.json`).
