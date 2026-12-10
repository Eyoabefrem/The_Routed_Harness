# Calibrated Claims (`CLAIMS.md`) — DRAFT

> **DRAFT**: Unit-level and Phase 0 claims are verified; held-out accuracy and savings claims await Phase 4 (`HELDOUT.md`).

| Claim | Confidence | Backing Evidence |
| :--- | :---: | :--- |
| `pi.setModel()` in `turn_end` takes effect on the very next turn (`Turn 2`). | **High** | `docs/raw/e1_probe.jsonl`, `docs/raw/e1_reverse_probe.jsonl` |
| Changing `reasoning.effort` (`low` -> `high`) on `openai/gpt-5-nano` via OpenRouter preserves the prompt cache (98.9% hit). | **High** | `docs/raw/e2_openrouter_gpt5nano.json` (`11,648 / 11,780` cached) |
| Switching in-session from OpenRouter (`openai/gpt-5-nano`) to Google Gemini after a tool call fails with HTTP 400 (`missing thought_signature`). | **High** | `docs/raw/e1_pi_stdout.jsonl` |
| Policy floors (`payments/**`, `auth/**`) cannot be lowered by adversarial or prompt-injected engine outputs, and engines swap cleanly with `policy.yaml` unchanged. | **High** | `plugin/test/policy_and_engines.test.ts` (8/8 unit tests pass) |
| `plugin/src/index.ts` loads in `pi@1.8.0` inside Docker and writes schema-valid JSONL traces. | **High** | `docs/raw/phase2_plugin_trace.jsonl`, `scripts/check_traces.py` |
| End-to-end cost savings and pass-rate impact on unseen SWE-rebench tasks. | **Unverified (Pending)** | Awaiting Phase 3 tuning and Phase 4 `HELDOUT.md` Harbor runs. |
