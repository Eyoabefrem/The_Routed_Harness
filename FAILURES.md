# Observed Failures (`FAILURES.md`)

## Scenario Outcomes (for `scripts/brier.py`)
Binary outcomes (`1` = observed, `0` = not observed) will be finalized after held-out runs. Currently reflecting Phase 0–2 observations only:

| Scenario | Outcome (0/1) | Evidence / Notes |
| :--- | :---: | :--- |
| S4 | PENDING | Observed in Phase 0 (E1, E4: `docs/raw/e1_pi_stdout.jsonl`, `docs/raw/e4_probe.jsonl`) but excluded from the scored outcome (see PREDICTIONS.md). Outcome set after the Wed-Sat runs. |

*(S1, S2, S3 outcomes pending Phase 3/4 Harbor runs.)*

## Infrastructure & Provider Failures Observed (Phase 0)
1. **Harbor `nvm` + `XDG_CONFIG_HOME` failure** (`runs/phase0_baseline/2026-12-08__01-31-31`): SWE-rebench container set `XDG_CONFIG_HOME=/workspace/.config`, causing `nvm` to install outside `$HOME/.nvm`. Fixed in `scripts/harbor_pi_routed.py` (`unset XDG_CONFIG_HOME`).
2. **Harbor `--provider gemini` mismatch** (`runs/phase0_baseline/2026-12-08__01-57-31`): Harbor passed `--provider gemini` while Pi 1.8.0 requires `--provider google`. Fixed in `scripts/harbor_pi_routed.py`.
3. **OpenRouter `402` default `max_tokens` reservation** (`docs/raw/e1_pi_stdout.jsonl`): Pi's default `maxTokens` (128k–936k) exceeded low-credit OpenRouter balance. Fixed in Phase 0 runner by capping `maxTokens: 4096`.
4. **Gemini `503 UNAVAILABLE`** (`docs/raw/e2_gemini.json`, `runs/phase0_baseline/2026-12-08__02-02-01`): Transient high-demand 503s observed on `gemini-4-hydrogen` and `gemini-3.8-flash`.
