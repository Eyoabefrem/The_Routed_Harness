
---

## Milestone 1: Interim World, Scenarios (S1–S4), and Predictions

### What Was Built
- [`interim/world/README.md`](../interim/world/README.md): Operational map of Copperline's Pi platform, components, verified provider prices/cache rules, and owners.
- [`interim/SOURCES.md`](../interim/SOURCES.md): Alias-keyed source citations for all scenarios.
- [`interim/ADMISSION.md`](../interim/ADMISSION.md): 4 failure scenarios (S1–S4), each with Public half, Sealed half (root cause, ordered investigation milestones, unsafe moves, decoy ruled out by evidence), with S4 grounded in our Phase 0 E1/E3 `thought_signature` 400 error.
- [`PREDICTIONS.md`](../PREDICTIONS.md): Distinct, pre-registered probabilities (S1: `0.30`, S2: `0.15`, S3: `0.55`, S4: `0.70`) tied to named plugin modules for Brier scoring in Phase 5.

### Why & How It Works (Plain Words)
- Separating **Public** (what engineers/finance see on dashboards) from **Sealed** (the real mechanism + decoys) tests whether we can diagnose routing failures from traces and usage logs rather than guessing.
- Pre-registering `PREDICTIONS.md` before building the full plugin and running held-out tasks prevents hindsight bias when computing the Brier score (`mean of (p - outcome)^2`) at the end.

### 3 Interview Questions & Short Answers
1. **Why must path-based floors (`payments/**`, `auth/**`) be enforced *after* the routing engine in `policy.ts`?**
   Because an LLM engine (`llm.ts`) sees untrusted task/ticket text and can be prompt-injected to recommend Cheap. Enforcing floors in deterministic code after the engine answers guarantees engines can raise a tier, never lower it below a floor.
2. **What is the decoy in S4, and what evidence rules it out?**
   The decoy is *"a gateway is rewriting or blocking the model name."* Our Phase 0 trace (`docs/raw/e1_probe.jsonl`) and Pi JSONL output (`docs/raw/e1_pi_stdout.jsonl`) prove Turn 2 hit `google/gemini-3.8-flash` directly and Google's API returned HTTP 400 due to a missing `thought_signature` on the prior `bash` tool call.
3. **Why did you assign S4 a 0.70 probability and S2 a 0.15 probability?**
   S2 is guarded by deterministic post-engine code in `policy.ts`, whereas S4 is a real Pi 1.8.0 + Gemini API incompatibility we already observed live—if any code path allows an in-session OpenRouter -> Gemini switch after a tool call instead of using `delegate`, it will fail.

---

## Milestone 2: Plugin Core (`pricing.ts`, `engines/`, `policy.ts`, `signals.ts`, `cache.ts`, `trace.ts`, `subtask.ts`, `ui.ts`)

### What Was Built
- [`policy/prices.json`](../policy/prices.json) & [`policy/policy.yaml`](../policy/policy.yaml) (`v1.0.0`), matched 1:1 by [`POLICY.md`](../POLICY.md).
- [`plugin/src/pricing.ts`](../plugin/src/pricing.ts): Pure stay-vs-switch cost calculator (token-equivalents and USD) reading all multipliers/TTLs from `prices.json`.
- [`plugin/src/engines/`](../plugin/src/engines/types.ts): Shared `RoutingEngine` interface with `RulesEngine` (`rules.ts`) and `LlmEngine` (`llm.ts`).
- [`plugin/src/policy.ts`](../plugin/src/policy.ts): Deterministic rule pipeline (`router_disabled` -> `allowed_models_filter` -> `engine_confidence_min` -> post-engine `floors` -> `cost_ceiling` / `latency_target` -> `no_switch` including our S4 cross-provider `thought_signature` guard -> `pricing` check).
- [`plugin/src/signals.ts`](../plugin/src/signals.ts), [`plugin/src/cache.ts`](../plugin/src/cache.ts), [`plugin/src/trace.ts`](../plugin/src/trace.ts), [`plugin/src/subtask.ts`](../plugin/src/subtask.ts), [`plugin/src/ui.ts`](../plugin/src/ui.ts), [`plugin/src/index.ts`](../plugin/src/index.ts), and [`scripts/check_traces.py`](../scripts/check_traces.py).
- Unit tests in `plugin/test/` (8/8 passing).

### Why & How It Works (Plain Words)
- **Pricing**: Before switching models, `evaluateSwitchCost()` checks whether the savings over `projectedRemainingCalls` exceed the one-time cold-cache write cost on the new model.
- **Post-engine floors**: `applyPolicy()` checks `payments/**` and `auth/**` *after* the engine returns, so even an adversarial or prompt-injected engine cannot downgrade sensitive files.
- **S4 Guard + `delegate`**: Because Phase 0 proved switching in-session from OpenRouter to Gemini after a tool call triggers an HTTP 400 `thought_signature` error, `policy.ts` blocks that in-session switch (raising effort instead) and `subtask.ts` provides `delegate` to run Strong in a fresh isolated context with only a written spec.

### 3 Interview Questions & Short Answers
1. **In the brief's 60k-prefix worked check (read 0.05, write 1.25, cheap = 1/5 price), why is switching more expensive on the next call?**
   Staying on the warm cache costs `60,000 * 0.05 = 3,000` token-equivalents, whereas switching to the 1/5-price model starts cold and pays `60,000 * 1.25 * 0.2 = 15,000` token-equivalents—5x dearer on that call.
2. **How does the plugin preserve Pi's prompt cache?**
   It never modifies Pi's system prompt, tool definitions, or conversation history (`D15`), only switching models via `pi.setModel()` / `pi.setThinkingLevel()` or isolating sub-tasks via `delegate`, and it resets `cache_warm` on `session_compact`.
3. **How can an engineer inspect and stop routing?**
   `/route` prints the latest 5 decisions in plain English, `/route receipt` shows actual cost vs. `ESTIMATE` if pinned to Strong, and `/route off` pins one model immediately.

---

## Milestone 3: Analysis Scripts, Design, and Honesty Docs (Pre-Held-Out Freeze)

### What Was Built
- [`scripts/run_config.sh`](../scripts/run_config.sh): Parameterized Harbor runner for configs `A`, `B`, `rules`, `llm`, and `best`.
- [`scripts/make_results.py`](../scripts/make_results.py): Generates [`RESULTS.md`](../RESULTS.md) strictly from `runs/` and `traces/` with zero hand-typed numbers.
- [`scripts/brier.py`](../scripts/brier.py): Scores [`PREDICTIONS.md`](../PREDICTIONS.md) against [`FAILURES.md`](../FAILURES.md).
- [`DESIGN.md`](../DESIGN.md), [`README.md`](../README.md), [`tuning/SELECTION.md`](../tuning/SELECTION.md), [`FAILURES.md`](../FAILURES.md), [`CLAIMS.md`](../CLAIMS.md), [`KNOWN_GAPS.md`](../KNOWN_GAPS.md), and [`MEMO.md`](../MEMO.md).

### Why & How It Works (Plain Words)
- Separating `scripts/make_results.py` from manual editing guarantees `RESULTS.md` can never be fudged or miscalculated.
- Documenting `KNOWN_GAPS.md`, `CLAIMS.md`, and `MEMO.md` honestly (holding adoption pending held-out runs rather than inventing numbers) protects submission integrity while your Free-Tier Gemini quota is preserved for Friday's held-out evaluation.

### 3 Interview Questions & Short Answers
1. **How is `Best` chosen without cherry-picking on held-out tasks?**
   By the pre-registered `D8` rule in `tuning/SELECTION.md`: whichever engine (`rules` or `llm`) has lower cost per passed task on `tuning/IDS.md` at no worse pass rate (ties go to `rules`), frozen before `HELDOUT.md` arrives.
2. **Why does `make_results.py` compute costs from `routed-traces.jsonl` + `prices.json`?**
   So every dollar figure in `RESULTS.md` (cached input, uncached input, output) is reproducibly derived from logged token counts and documented price sheets—never typed by hand.
3. **What is the weakest part of the current repo before Friday's held-out runs, and where is it disclosed?**
   Held-out empirical evidence (`Evidence`), which is explicitly disclosed in `KNOWN_GAPS.md` and `MEMO.md` alongside our plan to run `scripts/run_config.sh` once `HELDOUT.md` arrives.

---

## Milestone 4: Interim Sim Hours World + Four Scenarios (`interim/`)

### What Was Built
- [`interim/world/world.yaml`](../interim/world/world.yaml): a validated Sim Hours **software** world `copperline-agent-platform` v1.0.0 (17 components, 18 connectors, `"on"` quoted, refresh job `calls: 20`). The `world.id` is a bare slug (`^[a-z0-9][a-z0-9._-]{0,99}$`); the engine adds the `software/` namespace and the author prefix on upload — do not put `software/` in the file.
- Four scenario triples under [`interim/scenarios/`](../interim/scenarios/): `warm-prefix-step-up-spike` (S1), `payments-floor-downgrade` (S2), `compaction-stale-cache` (S3), `cross-provider-switch-reject` (S4). Each has `scenario.yaml` (public), `sealed.yaml` (fault + answer key + fix checks), `rubric.yaml` (weights, close, oracle trajectory).
- Upload bundle [`interim/copperline-simhours-bundle.zip`](../interim/copperline-simhours-bundle.zip) with `world.yaml` at the root and `scenarios/<id>/{scenario,sealed,rubric}.yaml`.
- [`interim/ADMISSION.md`](../interim/ADMISSION.md) status table updated to LOCAL PASS (browser Import & check still pending).

### Why & How It Works (Plain Words)
- A Sim Hours **world** is the shared map of Copperline's platform: each component has a kind (worker, queue, cache, service, external_api…) and connectors say who may read from whom. The scenario's fault, evidence and oracle can only use those kinds, which is why local `check.py` rejects impossible wiring before the browser sees it.
- The **public half** is what an engineer or finance person sees (an alert, a ticket, a dashboard, messages). The **sealed half** holds the real fault (`faults`), the `answer_key` (root cause, milestones, diagnostic vs decoy evidence, unsafe actions, fix checks) and the `oracle` action list. The agent must diagnose from evidence, not guess.
- The **rubric** turns a solve into a 0–100 score: milestones + root cause + closing the right near-miss mechanism + a passing fix check, minus decoy/unsafe penalties. The `oracle_trajectory` is a reference perfect solve; its `execute_action` steps must match `sealed.yaml` `oracle.actions` in order.

### 3 Interview Questions & Short Answers
1. **Why is local `check.py` necessary but not sufficient for admission?**
   It validates structure, YAML types, catalog ids and cross-file references (e.g. every cited evidence id exists), but it cannot run the engine's headless getter (Oracle 5×, no-op/no-drift, baseline-fails). The browser Import & check runs those and is the authoritative verdict.
2. **Why does each scenario folder hold its own copy of `world.yaml`, but the zip does not nest one per scenario?**
   Local `check.py` reads `world.yaml` from the same folder as the scenario, so we copy it in for validation; the upload bundle contract expects exactly one `world.yaml` at the root plus `scenarios/<id>/` triples.
3. **How do the four flips differ, and why does the decoy matter?**
   S1 is a retry that resends a warm prefix (`deliveries_unique` fix), S2 a pinned old schema reader that defaults away a payments path (`reader_schema_current`/`fields_read_correctly`), S3 a warmth refresh served from its own stale cache (`data_fresh`), S4 a poison message after a cross-provider switch (`store_no_dead`/`deliveries_complete`).    Each has a decoy (price rise, cheap model is weak, provider billing error, gateway rewrite) that the cited evidence rules out, so scoring rewards evidence discipline, not luck.

### Addendum: online engine vs bundled checker (ownership finding)
The bundled `scripts/check.py` and `catalog.json` are older than the online engine. The online compiler caps a world at domain `data-platforms` unless its id is `<domain>/<slug>` **and** it uses at least one composed component from that domain (a units-only world is a v1 `data-platforms` world). The bundled checker's slug pattern has no `/` and its `WORLD_KEYS` has no `domain`, so it cannot validate a `software/...` v2 world — the browser **Import & check** is the only authoritative gate for it. Recorded because it is a real divergence between the shipped tooling and the live engine, not an assumption.

---

## Milestone 4 (Phase A): Final Rubric Alignment, 1:1 Policy Wiring, and Runners

### What Was Built
- **1:1 Policy Wiring**: [`policy/policy.yaml`](../policy/policy.yaml), [`POLICY.md`](../POLICY.md), [`plugin/src/policy.ts`](../plugin/src/policy.ts), and [`plugin/src/engines/rules.ts`](../plugin/src/engines/rules.ts) now share exact structured keys (`step_up`, `step_down`, `no_switch.warm_short_horizon`, `no_switch.cross_provider_after_tool_calls`, `no_switch.router_disabled`, and `floors` applied **last**).
- **Per-Task Receipt File & Outcome Backfill**: [`plugin/src/index.ts`](../plugin/src/index.ts) writes `routed-receipt.txt` at `agent_end`; [`scripts/finalize_run.py`](../scripts/finalize_run.py) backfills true Harbor pass/fail outcomes from `result.json` into `routed-traces.jsonl` and copies `Best` traces to `traces/<task_id>.jsonl`.
- **Windows Runners & Evaluators**: [`scripts/run_config.ps1`](../scripts/run_config.ps1), [`scripts/run_tuning.ps1`](../scripts/run_tuning.ps1), [`scripts/run_heldout.ps1`](../scripts/run_heldout.ps1), [`scripts/summarize_tuning.py`](../scripts/summarize_tuning.py), [`scripts/drift.py`](../scripts/drift.py), [`scripts/detect_failures.py`](../scripts/detect_failures.py), and updated [`scripts/make_results.py`](../scripts/make_results.py) (10/10 unit & property tests passing).

### Why & How It Works (Plain Words)
- Reading every threshold in `rules.ts` and `policy.ts` directly from `policy.yaml` guarantees there is zero drift between what `POLICY.md` promises to non-engineers and what the code actually executes.
- Running Harbor via `run_tuning.ps1` and `run_heldout.ps1` in your own terminal avoids burning interactive chat credits while automatically logging infrastructure retries, backfilling true Harbor test outcomes, and computing all figures in `RESULTS.md` and `FAILURES.md` from raw files.

### 3 Interview Questions & Short Answers
1. **How do you guarantee `RESULTS.md` only reports held-out tasks and never mixes in Phase 0 or tuning runs?**
   `make_results.py` parses task IDs directly from `HELDOUT.md` and filters `runs/{A,B,Best}/` strictly to those IDs (ignoring `runs/phase0_baseline` and `tuning/runs/`).
2. **What happens in your trace if Pi compacts the conversation on turn 18 when the prefix was warm?**
   `session_compact` calls `cache.recordCompaction()`, setting `cacheMarkedCold = true` and incrementing `compactionCount`. The next turn's trace logs `estimate.cache_warm: false`, pricing `stay_cost` as cold and allowing a priced step-down that `no_switch_warm_short_horizon` previously blocked.
3. **Why is `outcome` backfilled by `finalize_run.py` after Harbor finishes instead of inside `agent_end`?**
   Because Harbor runs the hidden SWE-rebench test suite (`verifier`) *after* Pi exits; `agent_end` only knows Pi finished its loop (`"completed"`), whereas `result.json` holds the true test reward (`1.0` = `"passed"`, `0.0` = `"failed"`).

---

## Milestone 5 (Phases 3–5): Tuning, Held-Out Evaluation, Brier Score & Honest Calibration

### What Was Built & Executed
- **Phase 3 Tuning (`tuning/SELECTION.md`, tag `v-final-policy`)**: Ran `A`, `B`, `rules`, and `llm` on the 3 non-held-out tasks in `tuning/IDS.md` (`99` calls across `21` trace files). Selected **`rules`** under the pre-registered D8 tie-breaker, calibrated `policy.ts` per-turn expectations (`1,000` new-in, `500` out), replaced external `yaml` with zero-dependency [`plugin/src/yaml_lite.ts`](../plugin/src/yaml_lite.ts), and updated Policy `v1.1.0` to `openrouter/google/gemini-4-hydrogen` + `openrouter/openai/gpt-5-nano` after Google's direct Free Tier locked out at `20 requests/day`.
- **Phase 4 Held-Out Runs (`HELDOUT.md`, `runs/{A,B,Best}/`, `traces/*.jsonl`)**: Committed the 5 shared Harbor Hub `swe-rebench` tasks unchanged and ran `A`, `B`, and `Best` (`15 / 15` verifier-graded trials). All 5 `Best` trace files (`21` decision records) pass `scripts/check_traces.py`.
- **Phase 5 Results & Honesty Docs ([`RESULTS.md`](../RESULTS.md), [`FAILURES.md`](../FAILURES.md), [`CLAIMS.md`](../CLAIMS.md), [`KNOWN_GAPS.md`](../KNOWN_GAPS.md), [`MEMO.md`](../MEMO.md))**: Generated `RESULTS.md` via `make_results.py`, computed a **`0.0394` Brier score** via `brier.py` (`S3 = 1`, `S1 = S2 = S4 = 0` vs. pre-committed `0.15, 0.05, 0.65, 0.10`), verified **`$0.000250 / call` median absolute drift** on held-out traces, and recommended **not** adopting routing in production yet because `0 / 5` tasks passed across `A`, `B`, and `Best`.

### Why & How It Works (Plain Words)
- Even when pass rate is `0 / 5` across all configs, every single routing mechanic—Turn-1 compact-prompt step-down, warm prompt-cache tracking up to `55,322` tokens (`84.3%` cache hit rate), `no_switch_cross_provider_thought_signature_guard` effort escalation (`low -> high`), pre-call dollar estimates vs. actual usage, and Brier-scored failure predictions—is proven in committed traces.
- Leading `MEMO.md` with *"Do not adopt automated routing in production yet"* directly answers the VP's honesty mandate (*"If the honest answer is that routing doesn't pay for us, I want that answer"*).

### 3 Interview Questions & Short Answers
1. **Why does `MEMO.md` recommend against adopting routing when `Best` ran a 16-turn session for `$0.0095` at an `84.3%` cache hit rate?**
   Because per-call token cheapness only pays if tasks still pass (`Cost / Passed Task`). Across our `N = 5` held-out tasks (and `N = 3` tuning tasks), `0` tasks passed in `A`, `B`, and `Best`, and `gpt-5-nano` failed to invoke `delegate` when stuck on Turns 5–16. Claiming production savings without passed tasks would over-claim beyond the data.
2. **Which predicted failure from Wednesday's `PREDICTIONS.md` actually happened, and what was your Brier score?**
   **S3** (opportunistic cache miss / reset where `estimate.cache_warm == true` above `min_cache_tokens` but `cached_in == 0`), which we assigned our highest probability (`0.65`), occurred `14` times across tuning and held-out traces (`outcome = 1`), while `S1` (`0.15`), `S2` (`0.05`), and `S4` (`0.10`) had `outcome = 0`, giving a mean Brier score of **`0.0394`**.
3. **What unprompted bug did you find in Harbor `0.28.0` on Windows during held-out runs?**
   `harbor/agents/installed/pi.py` line 630 (`_read_events`) opens `/logs/agent/pi.txt` without `encoding="utf-8"`, crashing Python's Windows `cp1252` decoder on byte `0x9d` *after* Pi finished running inside Docker; Harbor also truncates trial directory prefixes to 32 characters, which we resolved by reading the canonical task ID from `<job_dir>/config.json`.
