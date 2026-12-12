# Observed Failures & Brier Score Evaluation (`FAILURES.md`)

## 1. Interim Scenario Outcomes (`PREDICTIONS.md` vs. Committed Runs)
Evaluated automatically by `scripts/detect_failures.py` across all **36** committed trace files in `tuning/runs/`, `runs/{A,B,Best}/`, and `traces/` (excluding `docs/raw/` Phase 0 probes, per `PREDICTIONS.md`):

| Scenario | Outcome (0/1) | Evidence / Notes |
| :--- | :---: | :--- |
| S1 | 0 | Not observed across 47 committed trace file(s). |
| S2 | 0 | Not observed across 47 committed trace file(s). |
| S3 | 1 | tuning/runs/A/2026-12-11__11-55-02/100phlecs__tailwind_formatter-22__tLQkUxN/agent/routed-traces.jsonl:turn=8 (prefix=12168, cached_in=0 on google/gemini-4-hydrogen) |
| S4 | 0 | Not observed across 47 committed trace file(s). |

### Brier Score (`python scripts/brier.py`)
- **S1** (`p = 0.15`, `outcome = 0`): $(0.15 - 0)^2 = 0.0225$
- **S2** (`p = 0.05`, `outcome = 0`): $(0.05 - 0)^2 = 0.0025$
- **S3** (`p = 0.65`, `outcome = 1`): $(0.65 - 1)^2 = 0.1225$
- **S4** (`p = 0.10`, `outcome = 0`): $(0.10 - 0)^2 = 0.0100$
- **Mean Brier Score**: **`0.0394`** (vs. `0.2500` for uninformative `0.50` predictions).

### Why `S3` Happened and Why `S1`, `S2`, and `S4` Did Not
- **Why `S3` happened (`14` hits across tuning & held-out, incl. `traces/nesquena__hermes-webui-330_interface.jsonl` Turn 5)**: Our highest-probability prediction (`p = 0.65`) fired in both providers. In `tuning/runs/`, Google Gemini's opportunistic implicit cache dropped `cached_in` to `0` on `12` warm calls above `4,096` tokens (including `rules` `2026-12-11__03-41-37` Turn 5 when effort stepped up `medium -> high` on a `10,411`-token prefix). In held-out `Best` (`traces/nesquena__hermes-webui-330_interface.jsonl` Turn 5, prefix `14,824` tokens), stepping reasoning effort up from `low -> high` on `openrouter/openai/gpt-5-nano` during a live tool-calling session also produced a 1-turn cache miss (`cached_in = 0, uncached_in = 14,845`) before recovering to `14,848`–`55,168` cached tokens on Turns 6–16.
- **Why `S1` did not happen (`0` hits, `p = 0.15`)**: All `3` model switches in held-out `Best` occurred on **Turn 1** (`prefix_tokens = 0, cache_warm = false`), where cold-prefix write cost is zero. On warm mid-session prefixes (`Turns 5–16` of `nesquena__hermes-webui-330_interface`, `14.8k–55.3k` tokens), `no_switch_cross_provider_thought_signature_guard` and `no_switch_warm_short_horizon` prevented warm-prefix model switches.
- **Why `S2` did not happen (`0` hits, `p = 0.05`)**: Path floors (`payments/**`, `auth/**`) are enforced deterministically **last** in `applyPolicy()` (verified across all 128 rule combinations in `plugin/test/policy_and_engines.test.ts`), and `LlmEngine` never receives raw task text. None of the SWE-rebench tasks touched `payments/**` or `auth/**`.
- **Why `S4` did not happen (`0` hits, `p = 0.10`)**: After observing the cross-provider `thought_signature` HTTP 400 in Phase 0 E1 and E4 (`docs/raw/e4_probe.jsonl`), `policy.ts` blocked in-session non-Gemini -> Gemini switches whenever `hasPriorToolCalls == true` (`no_switch_cross_provider_thought_signature_guard`), firing `12` times cleanly on Turns 5–16 of `traces/nesquena__hermes-webui-330_interface.jsonl` instead of crashing the session with HTTP 400.

---

## 2. Other Plugin, Provider & Harness Failures Seen in Runs
1. **Model Did Not Voluntarily Invoke `delegate` When `no_switch` Blocked Escalation (`traces/nesquena__hermes-webui-330_interface.jsonl`, Turns 5–16)**: When `turnsWithoutProgress` reached `4`..`15`, `RulesEngine` recommended Strong (`gemini-4-hydrogen`) and `policy.ts` blocked the unsafe in-session cross-provider switch while raising `openai/gpt-5-nano` effort to `high`. However, `gpt-5-nano` never chose to call the `delegate` tool to offload the sub-problem to Strong, continuing on Cheap (`high` effort) until Turn 16 (`outcome: failed`).
2. **Google Gemini Free-Tier `20 requests/day` Lockout (`tuning/runs/rules/2026-12-11__13-25-03/.../agent/pi.txt`)**: Direct `google/gemini-4-hydrogen` failed on Turn 1 with HTTP `429 RESOURCE_EXHAUSTED` (`GenerateRequestsPerDayPerProjectPerModel-FreeTier = 20`) after `A` consumed 20 calls across 2 tuning tasks.
3. **OpenRouter HTTP `402` Credit-Reservation Failure on Strong (`runs/A/2026-12-11__20-40-05/.../agent/pi.txt`, `traces/pyinfra-dev__pyinfra-1679_interface.jsonl`, `traces/sigma67__ytmusicapi-909_interface.jsonl`)**: Even with `maxTokens` capped to `4096` (`$0.0307` reservation at `$7.50/1M`), `openrouter/google/gemini-4-hydrogen` exceeded the remaining OpenRouter micro-balance (`< $0.03`), returning HTTP `402` (`0` tokens) on `A` and on Turn 1 of the two long-prompt (`> 2,000` chars) `Best` tasks, whereas `openai/gpt-5-nano` (`$0.0016` reservation) executed normally.
4. **Harbor `0.28.0` Windows `cp1252` `UnicodeDecodeError` (`runs/B/2026-12-12__01-01-31/.../exception.txt`, `runs/Best/2026-12-12__01-29-58`)**: On Windows, `harbor/agents/installed/pi.py:630` (`_read_events`) opens UTF-8 `/logs/agent/pi.txt` without `encoding="utf-8"`, crashing in Python's `cp1252` decoder on byte `0x9d` *after* Pi completed 4–11 turns inside Docker (`olofk__fusesoc-776_interface` and `sigma67__ytmusicapi-909_interface`). Mitigated for future runs via `$env:PYTHONUTF8 = "1"` in `scripts/run_config.ps1`.
5. **Infrastructure Setup Retries & Noted Re-Runs (`runs/infra_retries.jsonl`)**:
   - Initial automated pass logged `11` 1-shot retries across `A` (4), `B` (5), and `Best` (2) caused by Docker `EnvironmentStartTimeoutError`, `AgentSetupTimeoutError`, Harbor's Windows `cp1252` `UnicodeDecodeError`, and transient GitHub `curl 92 HTTP/2 stream 5 CANCEL` during `nvm` git clone (`runs/A/2026-12-11__19-29-32/.../exception.txt`).
   - Per Phase 4 rules (*"re-run only infrastructure failures, noting each re-run"*), after adding `$env:PYTHONUTF8 = "1"` (`scripts/run_config.ps1`) and `export METHOD=script` (`scripts/harbor_pi_routed.py`)—with `plugin/` and `policy/` untouched since `v-final-policy`—we re-ran the infrastructure-errored trials across `A` (`runs/A/2026-12-12__05-01-20` through `05-18-46`), `B` (`runs/B/2026-12-12__04-07-18` through `04-24-29`), and `Best` on `olofk__fusesoc-776_interface` (`runs/Best/2026-12-12__04-41-25`), resulting in **15 / 15** verifier-complete trials (`reward.txt`, `pi.txt`, `routed-traces.jsonl`, and `routed-receipt.txt` present on every held-out task across `A`, `B`, and `Best`).
6. **Phase 0 Setup Failures (`runs/phase0_baseline/`)**: `XDG_CONFIG_HOME=/workspace/.config` broke `nvm` path resolution, and Harbor passed `--provider gemini` instead of Pi 1.8.0's `--provider google` (both fixed in `scripts/harbor_pi_routed.py`).
