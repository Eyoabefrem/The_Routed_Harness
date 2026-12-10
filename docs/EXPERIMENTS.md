# Phase 0 Experiments (E1, E2, E3)

All experiments were executed inside the pinned Docker container (`@earendil-works/pi-coding-agent@1.8.0`, Node `v24.19.0`) on **2026-12-07 / 2026-12-08**. All raw provider responses and probe logs are preserved in `docs/raw/`.

---

## Experiment E1: Mid-run model switch via `pi.setModel()`

- **Question**: Does changing the model during an active Pi agent run take effect at the very next LLM call?
- **Method**: Ran `pi --print --mode json` with `plugin/src/phase0_probe.ts`, which calls `await pi.setModel(target)` inside the `turn_end` hook after Turn 1. Tested in both directions:
  1. Forward (`openrouter-capped/openai/gpt-5-nano` -> `google/gemini-3.8-flash`): `scripts/run_e1_e2_e3.mjs`
  2. Reverse (`google/gemini-3.8-flash` -> `openrouter-capped/openai/gpt-5-nano`): `PHASE0_DIRECTION=reverse`
- **Expected**: `pi.setModel()` updates `agent.state.model` and emits `model_select`, and Turn 2 immediately sends its request to the new provider/model.
- **Observed**:
  - **Confirmed**: In both runs, `model_select` fired in `turn_end` of Turn 1 and **Turn 2 immediately dispatched to the new model**.
  - **Forward (`docs/raw/e1_probe.jsonl`, `docs/raw/e1_pi_stdout.jsonl`)**:
    - Turn 1: `provider: "openrouter-capped"`, `model: "openai/gpt-5-nano"`, `status: 200`, `input: 6112, output: 423, cost: $0.0004748`.
    - Turn 2: `provider: "google"`, `model: "gemini-3.8-flash"`, `api: "google-generative-ai"` — **failed with HTTP 400 `INVALID_ARGUMENT`** (see E3 below).
  - **Reverse (`docs/raw/e1_reverse_probe.jsonl`, `docs/raw/e1_reverse_stdout.jsonl`)**:
    - Turn 1: `google/gemini-3.8-flash` returned `status: 503` (transient high demand). `turn_end` called `pi.setModel(openrouter-capped/openai/gpt-5-nano)`.
    - Turn 2: `openai/gpt-5-nano` (`status: 200`, `input: 6112, cacheRead: 0, cost: $0.0003776`).
    - Turn 3: `openai/gpt-5-nano` (`status: 200`, `input: 34, cacheRead: 6272, cost: $0.00004986` — **99.5% cache hit**).
    - Turn 4: `openai/gpt-5-nano` (`status: 200`, `input: 90, cacheRead: 6272, cost: $0.00008466`).
- **Raw logs**:
  - [docs/raw/e1_probe.jsonl](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e1_probe.jsonl)
  - [docs/raw/e1_pi_stdout.jsonl](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e1_pi_stdout.jsonl)
  - [docs/raw/e1_reverse_probe.jsonl](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e1_reverse_probe.jsonl)

---

## Experiment E2: Does changing reasoning effort preserve the provider cache?

- **Question**: When sending consecutive requests with an identical long prefix (>4,096 tokens, clearing the highest minimum cache floor) and changing *only* the reasoning effort, does the provider preserve the prompt cache?
- **Method**: Sent 3 consecutive requests with a ~11.8k-token static system prompt (`420` ledger rules): Call 1 (`low`), Call 2 (`low`, same effort baseline), Call 3 (`high`, effort changed), 1.5s apart.
- **Observed**:
  1. **OpenRouter `openai/gpt-5-nano` (`docs/raw/e2_openrouter_gpt5nano.json`)**:
     - Call 1 (`effort: "low"`): `prompt_tokens: 11780`, `cached_tokens: 11648`, `reasoning_tokens: 0`, `cost: $0.00007684`
     - Call 2 (`effort: "low"`): `prompt_tokens: 11780`, `cached_tokens: 11648`, `reasoning_tokens: 96`, `cost: $0.00008204`
     - Call 3 (`effort: "high"`): `prompt_tokens: 11780`, **`cached_tokens: 11648`**, `reasoning_tokens: 128`, `cost: $0.00011604`
     - **Result**: **Cache preserved (98.9% hit)** across `low -> high` effort change on `openai/gpt-5-nano`.
  2. **OpenRouter `deepseek/deepseek-v4.1-flash` (`docs/raw/e2_openrouter.json`)**:
     - Call 1 (`low`), Call 2 (`low`), Call 3 (`high`): all 3 reported `prompt_tokens: 11800`, **`cached_tokens: 0`** (`upstream_inference_prompt_cost: $0.001416` each).
     - **Result**: No cache hits observed even with identical effort (`low -> low`), making `openai/gpt-5-nano` strongly preferred over `deepseek/deepseek-v4.1-flash` for cached sessions.
  3. **Google Gemini `gemini-3.8-flash` (`docs/raw/e2_gemini.json`)**:
     - Call 1 (`thinkingBudget: 128`): `promptTokenCount: 11832`, `thoughtsTokenCount: 49`, no `cachedContentTokenCount`.
     - Call 2 (`thinkingBudget: 128`): `promptTokenCount: 11832`, `thoughtsTokenCount: 42`, no `cachedContentTokenCount`.
     - Call 3 (`thinkingBudget: 2048`): `promptTokenCount: 11832`, `thoughtsTokenCount: 69`, no `cachedContentTokenCount`.
     - **Result**: Implicit caching is opportunistic on Gemini; none of the 3 calls (1.5s apart) triggered an implicit cache hit, so effort-change cache preservation on Gemini remains **unobserved** at ~11.8k tokens.
- **Raw logs**:
  - [docs/raw/e2_openrouter_gpt5nano.json](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e2_openrouter_gpt5nano.json)
  - [docs/raw/e2_openrouter.json](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e2_openrouter.json)
  - [docs/raw/e2_gemini.json](file:///c:/Users/Eyoab/Desktop/work%20documentations/10%20academy/week%201/The_Routed_Harness/docs/raw/e2_gemini.json)

---

## Experiment E3: What does Pi do to context at a model switch and at compaction?

- **Source Inspection**:
  - `plugin/node_modules/@earendil-works/pi-ai/dist/api/transform-messages.js` (lines 87–96): On a model switch (`!isSameModel`, i.e., `provider`, `api`, or `model.id` differs), `transformMessages()` **drops all `thinking` blocks** from prior assistant turns (since thinking signatures are model-specific), downgrades images if the target model lacks vision, and normalizes tool call IDs across providers.
  - `plugin/node_modules/@earendil-works/pi-coding-agent/dist/core/compaction/branch-summarization.js`: Compaction summarizes prior turns into a `compaction` entry (`createCompactionSummaryMessage`), replacing the prefix and effectively resetting the provider prompt cache.
- **Critical Live Discovery (`docs/raw/e1_pi_stdout.jsonl`)**:
  - When switching **from OpenRouter (`openai/gpt-5-nano`) to Google (`gemini-3.8-flash`)** *after* a `bash` tool call in Turn 1, Turn 2 failed with **HTTP 400 `INVALID_ARGUMENT`**:
    `"Function call is missing a thought_signature in functionCall parts. This is required for tools to work correctly... Additional data, function call default_api:bash , position 2."`
  - **Implication for our router**: Pi 1.8.0 replays prior `toolCall` blocks from non-Gemini models without a `thought_signature`, so **mid-session switching from OpenRouter -> Gemini after any tool call is rejected by Gemini's API**. Escalating to Strong mid-session must either use a **fresh `delegate` sub-task context** (no prior non-Gemini `toolCall` history) or start the session on Gemini and only step down in-session (or via `delegate`).

---

## Baseline Harbor Run & Extension Trace Proof

- **Exact Harbor Command**:
  ```powershell
  $env:SSL_CERT_FILE = (python -c "import certifi; print(certifi.where())")
  $env:PYTHONPATH = "."
  harbor run --repo https://huggingface.co/datasets/ibragim-bad/SWE-rebench-V2.1-harbor `
    --dataset swe-rebench-v2.1 `
    --include-task-name 100phlecs__tailwind_formatter-19 `
    --agent "scripts.harbor_pi_routed:RoutedPi" `
    --ak "extension_dir=plugin/src" `
    --ak "extension_entry=phase0_probe.ts" `
    --model "gemini/gemini-3.8-flash" `
    --jobs-dir "runs/phase0_baseline" `
    --env-file ".env" `
    --n-concurrent 1
  ```
- **Observed**:
  - `harbor==0.28.0` installed `@earendil-works/pi-coding-agent@1.8.0` inside the isolated `100phlecs__tailwind_formatter-19` container, loaded `phase0_probe.ts` via `--extension`, and completed with `n_completed_trials: 1, n_errored_trials: 0` (`n_input_tokens: 24088`, `n_cache_tokens: 3804`, `n_output_tokens: 298`, `cost_usd: 0.0166158`).
  - Extension trace landed in Harbor's output directory at:
    `runs/phase0_baseline/2026-12-08__02-02-01/100phlecs__tailwind_formatter-19__i9NmhSF/agent/routed-traces.jsonl` (42 lines, starting with `{"event":"extension_loaded"}`).
  - Two real Harbor/Pi adapter quirks were discovered and fixed in `scripts/harbor_pi_routed.py`:
    1. `swe-rebench` containers set `XDG_CONFIG_HOME=/workspace/.config`, causing `nvm` to install outside `$HOME/.nvm` (`unset XDG_CONFIG_HOME` fixes it).
    2. Harbor's `Pi` adapter passes `--provider gemini` to `pi`, whereas Pi 1.8.0 expects `--provider google`.

---

## Experiment E4: 3 Gemini Turns -> Cheap -> Back to Gemini

- **Method**: Ran `scripts/run_e4.mjs` with `plugin/src/e4_probe.ts` inside Docker (`pi@1.8.0`), starting on `google/gemini-3.8-flash`, switching to `openrouter-capped/openai/gpt-5-nano` after Turn 3, and switching back to `google/gemini-3.8-flash` after Turn 4.
- **Observed (`docs/raw/e4_probe.jsonl`)**:
  - Turns 1–3 (`google/gemini-3.8-flash`): Returned `503 UNAVAILABLE` (Free-Tier high demand), `usage: 0`.
  - Turn 4 (`openrouter-capped/openai/gpt-5-nano`): `status: 200`, `stopReason: "toolUse"` (`bash`), `input: 6138`, `cacheRead: 0`, `output: 425`, `reasoning: 384`, `cost: $0.0004769`.
  - Turn 5 (`google/gemini-3.8-flash`): **HTTP `400 INVALID_ARGUMENT`** (`Function call is missing a thought_signature in functionCall parts... default_api:bash , position 2`).
- **Documented Mitigation (`thought-signatures` docs)**: Google documents placing `"skip_thought_signature_validator"` in `thoughtSignature` for `functionCall` parts originating from other models (`https://ai.google.dev/gemini-api/docs/thought-signatures`), though Google warns it can degrade reasoning context and Pi 1.8.0 does not inject it automatically.
