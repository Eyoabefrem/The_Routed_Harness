# The Routed Harness

A per-call and per-sub-task model & reasoning-effort routing plugin for **Pi** (`@earendil-works/pi-coding-agent@1.8.0`), evaluated on **SWE-rebench** (`swe-rebench` on Harbor Hub for held-out; `ibragim-bad/SWE-rebench-V2.1-harbor` for tuning) through **Harbor** (`harbor==0.28.0`).

## Pinned Versions & Adapter
- **Pi version**: `@earendil-works/pi-coding-agent@1.8.0`
- **Harbor version**: `harbor==0.28.0`
- **Harbor agent adapter**: `scripts.harbor_pi_routed:RoutedPi` (subclasses `harbor.agents.installed.pi.Pi` to pin Pi `1.8.0` inside task containers, upload `plugin/src/` and `policy/`, normalize `--provider gemini` -> `google` and `XDG_CONFIG_HOME` for `nvm`, and collect `/logs/agent/routed-traces.jsonl` + `/logs/agent/routed-receipt.txt`)
- **Runtime**: Node `v24.19.0`, Python `3.12.6`, Docker (Option A: Harbor orchestrator on host, Pi isolated inside per-task containers with no host Docker socket mounted)

## 1. Install the Plugin Into Pinned Pi (`1.8.0`)
Single command (installs pinned `@earendil-works/pi-coding-agent@1.8.0` into `plugin/` and verifies the extension + test suite):
```powershell
npm --prefix plugin install --save-exact --ignore-scripts "@earendil-works/pi-coding-agent@1.8.0"; npm --prefix plugin test
```
*(To run interactively in local Docker with the plugin loaded: `docker compose build` then `docker compose run --rm dev pi --extension /workspace/plugin/src/index.ts`.)*

## 2. Run a Configuration Through Harbor on a List of Task IDs
Single command (PowerShell on Windows; use `./scripts/run_config.sh <A|B|rules|llm|best> <task_id>` on Linux/macOS):
```powershell
.\scripts\run_config.ps1 -Config Best -TasksFile HELDOUT.md
```
*(Or pass explicit IDs: `.\scripts\run_config.ps1 -Config A -TaskIds "100phlecs__tailwind_formatter-22","0b01001001__spectree-64" -JobsDir "tuning/runs/A"`. Full batch helpers: `.\scripts\run_tuning.ps1` for Phase 3 tuning and `.\scripts\run_heldout.ps1 -BestEngine rules` for Phase 4 held-out evaluation.)*

## Engineer Controls Inside Pi
- `/route` — Plain-English explanation of the latest 5 routing decisions (`rule_fired`, stay vs. switch estimate, cache warmth and cache hit rate).
- `/route receipt` — Per-task cost receipt showing **model mix** (per-model call share, effort distribution, and cost), **task cache hit rate**, and actual routed spend against `ESTIMATE` if pinned to Strong (`A`); also saved automatically to `routed-receipt.txt` at task end.
- `/route off [provider/model]` — Immediately pins one model and disables switching (`/route on` re-enables).

## Verification & Results Scripts
- `python scripts/check_traces.py` — Verifies every JSONL record in `traces/` has complete schema fields, `served_model`, and finalized `outcome`.
- `python scripts/make_results.py` — Generates `RESULTS.md` strictly from `HELDOUT.md`, `runs/{A,B,Best}/`, and `traces/`.
- `python scripts/detect_failures.py --update-failures` & `python scripts/brier.py` — Evaluates objective S1–S4 failure signatures and computes the Brier score against `PREDICTIONS.md`.
- `python scripts/drift.py` — Reports pre-call cost & cache-warmth estimate drift against reported provider usage.

## Credits & Authorship
- **Third-party packages & datasets (not mine)**:
  - `@earendil-works/pi-coding-agent@1.8.0` ([earendil-works/pi](https://github.com/earendil-works/pi)) — Pi CLI harness and extension API.
  - `harbor==0.28.0` ([Laude Institute / Harbor](https://github.com/laude-institute/harbor)) — Sandboxed benchmark runner and base `Pi` adapter (`harbor.agents.installed.pi.Pi`), which `scripts/harbor_pi_routed.py` subclasses.
  - `ibragim-bad/SWE-rebench-V2.1-harbor` — Harbor-formatted SWE-rebench V2.1 dataset.
- **My own work (authored for this submission)**:
  - Plugin (`plugin/src/index.ts`, `policy.ts`, `yaml_lite.ts`, `pricing.ts`, `signals.ts`, `cache.ts`, `subtask.ts`, `trace.ts`, `ui.ts`, `engines/{types,rules,llm}.ts`) and unit/property test suite (`plugin/test/*.test.ts`).
  - Policy & verified price table (`policy/policy.yaml`, `policy/prices.json`, `POLICY.md`).
  - Harbor subclass adapter & runners/analysis scripts (`scripts/harbor_pi_routed.py`, `run_config.ps1`, `run_config.sh`, `run_tuning.ps1`, `run_heldout.ps1`, `finalize_run.py`, `make_results.py`, `detect_failures.py`, `brier.py`, `drift.py`, `check_traces.py`).
  - Interim Sim Hours world & scenarios (`interim/`) and engineering/honesty documents (`DESIGN.md`, `PREDICTIONS.md`, `FAILURES.md`, `CLAIMS.md`, `KNOWN_GAPS.md`, `MEMO.md`, `docs/`).
- **Unprompted Findings With Evidence (Ownership)**:
  1. **Cross-provider `thought_signature` HTTP 400 (`docs/raw/e1_pi_stdout.jsonl`, `docs/raw/e4_probe.jsonl`)**: Switching mid-session in Pi 1.8.0 from OpenRouter (`openai/gpt-5-nano`) to Google Gemini (`gemini-3.8-flash`) after any tool call fails with `400 INVALID_ARGUMENT` because Pi strips `thinking` blocks on `!isSameModel` (`transform-messages.js`) but replays historical `functionCall` parts without a Google `thoughtSignature`.
  2. **Opportunistic cache gap & mid-session effort-change miss (`docs/raw/e2_gemini.json`, `docs/raw/e2_openrouter_gpt5nano.json`, `traces/nesquena__hermes-webui-330_interface.jsonl`)**: `openai/gpt-5-nano` preserved **98.9%** cached tokens (`11,648 / 11,780`) across a 2-call `low -> high` effort probe, whereas in live multi-turn tool sessions stepping effort up (`low -> high` on Turn 5 of `nesquena__hermes-webui-330_interface`, and `medium -> high` on Turn 5 of `gemini-4-hydrogen` in `tuning/runs/rules/2026-12-11__03-41-37`) triggered a 1-turn cache miss (`cached_in = 0`) before cache hits resumed on Turn 6 (`98.3%`).
  3. **Harbor `0.28.0` Windows `cp1252` `UnicodeDecodeError` & 32-char directory truncation (`runs/B/2026-12-12__01-01-31/.../exception.txt`, `scripts/finalize_run.py`)**: On Windows, `harbor/agents/installed/pi.py:630` (`_read_events`) opens UTF-8 `/logs/agent/pi.txt` without `encoding="utf-8"`, crashing in Python's `cp1252` decoder on byte `0x9d` after Pi completes its turns; Harbor also truncates trial folder prefixes to 32 chars (`nesquena__hermes-webui-330_inter__...`), requiring `config.json` task-ID resolution.
  4. **Harbor + SWE-rebench container bugs (`scripts/harbor_pi_routed.py`)**: SWE-rebench containers set `XDG_CONFIG_HOME=/workspace/.config` (breaking Harbor's `$HOME/.nvm` assumption), Harbor passes `--provider gemini` where Pi 1.8.0 requires `--provider google`, and out-of-tree `/tmp` extensions only resolve modules aliased by Pi's `jiti` loader (`@earendil-works/pi-*`, `typebox`), motivating our zero-dependency `yaml_lite.ts`.
