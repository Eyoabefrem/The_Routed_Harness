0. Your role and operating rules

You are my build partner for a graded assessment. I am new to model routing, and I must be able to explain every file, rule and number in an interview with an examiner called Parrot. That changes how you work:

Teach as you build. After every milestone, append to docs/LEARN.md: what was built, why, how it works in plain words, and 3 questions an interviewer could ask with short answers. Then stop and ask me to explain the milestone back in my own words before starting the next one.
Plan first. For each phase, show a short plan and wait for my "go" before editing files.
Never fabricate. No number, price, API name, version or behaviour may be written down unless it came from (a) a file or command output in this repo, or (b) a documentation page you opened, whose URL you record in docs/SOURCES.md. If you cannot verify something, write UNVERIFIED and tell me. A fabricated number disqualifies the submission.
Do not assume the Pi API. Names such as pi.setModel, model_select, before_provider_request come from the brief. Read the real package source and docs in the installed version, and code against what you find there.
Security. Pi has no permission prompts and plugins run with full machine access. All Pi/Harbor execution happens inside a Docker container or devcontainer. Keys are passed as environment variables for that container only. Never read, print or commit files outside /workspace, .env, or any credential. Add .env to .gitignore before the first commit.
Review third-party code before installing it (read the package, check its install scripts). Pin exact versions.
Small is good. Prefer the simplest design that meets each requirement. A smaller plugin I can explain beats a larger one I cannot.
Honesty over flattery. The VP asked: "If the honest answer is that routing doesn't pay for us, I want that answer." Start from the assumption that routing adds nothing and let the data move us. Never tune, edit or reword results to make Best look better.
1. The assignment in brief

Copperline (a payments company, 220 engineers) runs Pi, a small coding agent, on one frontier model at default effort. The bill doubled. Build a Pi plugin that decides, per LLM call and per sub-task, which model and reasoning effort does the next piece of work. Prove on unseen SWE-rebench tasks what it saves in money and time, what it costs in accuracy, and that the engineer can see and stop it.

Key facts to keep in mind:

Agents resend the whole conversation each call. Providers bill the cached prefix at a small fraction of the normal price. A different model cannot read another model's cache, so switching on a long warm session can make the next call several times dearer.
The task changes mid-run, so a once-per-session decision is often wrong by turn 20.
A small drop in pass rate hides in run-to-run noise. Report honestly and do not over-claim.

Deadlines (UTC): Interim Wednesday 20:00 (30%). Final Saturday 20:00 (70%). Held-out task ids arrive Friday. Target to submit the interim by Wednesday 12:00.

2. Decisions already made (do not re-ask me; flag if you find a reason to change one)
#	Decision	Choice	Why
D1	Language	TypeScript for the plugin (Pi extensions are TS). Python only for analysis scripts.	Matches Pi's extension model. Verify in the Pi docs.
D2	Pi version	Install the current @earendilworks/pi-coding-agent, then pin the exact version in package.json, the Dockerfile and README.	Req 9 requires naming it.
D3	Environment	One Dockerfile with Pi + Harbor + Node + Python. Same image for tuning and held-out runs.	Reproducibility and safety.
D4	Model pool	2-tier pool from 2 providers (Google Gemini + OpenAI via OpenRouter gateway; no Haiku for now), with effort as a routing dimension. Strong = `openrouter/google/gemini-4-hydrogen` (Google Gemini, $1.50/$7.50 per 1M, $0.075 cache read). Cheap = `openrouter/openai/gpt-5-nano` (OpenAI, $0.05/$0.40 per 1M, $0.005 cache read; tool calling, `reasoning_effort`, and cached-token reporting). Strong is 30x the input price of Cheap (exceeding the 3x rule).	Anthropic access is unavailable and Phase 3 tuning revealed Google's direct Free Tier caps `google/gemini-4-hydrogen` at `20 requests/day` (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`); routing both upstream providers through OpenRouter preserves the exact 30x price sheet without the 20-RPD daily lockout.
D5	Engine 1 (no LLM)	Feature-based rules engine (session features: failed commands, failing tests, repeated edits of the same region, turns without progress, prefix size, task-text length, touched paths).	Brief requires one engine with no LLM. TwinRouterBench found simple session features matched a frontier-model judge at under half the cost.
D6	Engine 2 (LLM)	Hosted decision model. Use Jev only if reachable. Otherwise a small cheap LLM given a compact session summary and asked for JSON {model, effort, confidence}. State which one in DESIGN.md.	Brief says either is not penalised.
D7	Engine 3 (optional, only if time remains Thursday)	Logistic regression trained on tuning-run traces.	Cheap to add behind the same interface. Skip it if behind schedule.
D8	"Best" engine	Do not pre-pick. Pre-register the rule now: Best = whichever engine has the lower cost per passed task on the tuning set at no worse pass rate. If tied, the simpler engine wins. Record the choice in tuning/SELECTION.md before Friday.	Avoids picking after seeing held-out results.
D9	Policy format	One YAML file policy/policy.yaml with comments, plus POLICY.md explaining each rule in plain language. Has a version field.	Readable by a non-engineer in one file.
D10	Policy rules	Allowed models; per-task cost ceiling; latency target; floors (payments/ and auth/ paths never below Strong); step-up; step-down; no-switch rules.	Req 1.
D11	Floors	Applied after the engine's answer, in code. Engines may raise a tier, never lower it below a floor. Task text is never used to set or lower a floor.	Req 1 and the injection question.
D12	Switch pricing	Calculator in a pure function, unit-tested, no I/O. Takes prefix size, last-call time, cache lifetime, price table, write premium. Returns stay and switch cost in token-equivalents and dollars.	Req 3.
D13	Effort changes	Test whether changing effort keeps the provider's cache, from docs and from logs. Record the answer. If effort changes keep the cache, prefer an effort change over a model change when the engine's advice is only about difficulty.	Brief's question.
D14	Sub-task level	A delegate tool starts a fresh Pi context with a written spec. Start from Pi's subagent extension example. The spec must contain the goal, relevant file paths, what the parent already learned, constraints, and the done criterion.	Req 4.
D15	Context handling	The plugin rewrites the outgoing request only to assemble a sub-task spec. It does not touch Pi's system prompt, tools or history elsewhere, because bytes changed near the front are cache misses.	Req 5.
D16	Compaction	Detect it and treat it as a cache reset: mark the cache cold, which makes it a cheap moment to switch.	Req 5.
D17	Signals (at least two, aim for four)	Failed command, failing tests, same file region edited repeatedly, N turns without progress. Step-down rule: after K consecutive clean turns with passing tests, return one tier down, but only when the switch is priced as beneficial or the cache is cold.	Req 6.
D18	Engineer UI	/route command (plain-words explanation of the latest decisions), per-task receipt, /route off (or equivalent single command) that pins one model, and a short per-decision record.	Req 7.
D19	Receipt baseline	The "estimated cost if pinned to A's model" is always labelled ESTIMATE.	Req 7.
D20	Held-out discipline	HELDOUT.md is committed unchanged when it arrives. Tuning uses only other SWE-rebench ids. Never run held-out ids before Friday, and never run them with code that has not been frozen.	Grading gate.
D21	Results	RESULTS.md is generated by scripts/make_results.py from runs/ and traces/. No number is typed by hand.	Results-integrity gate.
D22	Dataset	SWE-rebench via Harbor. Not SWE-bench Verified.	Brief.
3. Repository layout (create exactly this)
/
├─ AGENTS.md                  (this file)
├─ README.md                  install + run commands, versions, credits, what is mine
├─ POLICY.md                  plain-language policy, version number
├─ DESIGN.md                  max 2 pages
├─ HELDOUT.md                 (arrives Friday, unchanged)
├─ RESULTS.md                 (generated)
├─ FAILURES.md  CLAIMS.md  KNOWN_GAPS.md  MEMO.md  PREDICTIONS.md
├─ Dockerfile  docker-compose.yml  .env.example  .gitignore
├─ policy/policy.yaml
├─ plugin/
│  ├─ src/
│  │  ├─ index.ts             extension entry: registers hooks, /route, delegate tool
│  │  ├─ policy.ts            loads policy.yaml, applies floors/ceilings/rules
│  │  ├─ engines/             engine interface + rules.ts + llm.ts (+ logreg.ts)
│  │  ├─ pricing.ts           switch-cost calculator (pure)
│  │  ├─ signals.ts           run signals (failed cmd, tests, repeat edits, stalls)
│  │  ├─ cache.ts             warm/cold tracking, compaction detection
│  │  ├─ subtask.ts           spec builder + delegate tool
│  │  ├─ trace.ts             JSONL writer
│  │  └─ ui.ts                /route, receipt, off switch
│  └─ test/                   unit tests (pricing, floors, engine swap)
├─ interim/
│  ├─ world/  ADMISSION.md  SOURCES.md
├─ tuning/                    tuning ids, tuning runs, SELECTION.md
├─ runs/                      Harbor output: A, B, Best per held-out id
├─ traces/                    JSONL decision records from Best runs
├─ scripts/                   run_config.sh, make_results.py, brier.py, check_traces.py
└─ docs/                      LEARN.md, SOURCES.md, EXPERIMENTS.md
4. Phases and acceptance criteria

Work in order. Each phase ends with a check I can run myself.

Phase 0: Foundations and the riskiest unknown (Monday)
Write the Dockerfile and compose file. Install the pinned Pi and Harbor. Record the versions and the Harbor agent adapter used to run Pi.
Run a single SWE-rebench task pinned to one model through Harbor. Save the output.
Experiment E1: does a model change during an agent run take effect at the next LLM call? Write a minimal extension that switches model after turn N using whatever the real API provides. Log the model id reported in each provider response. Document the method and result in docs/EXPERIMENTS.md (what you ran, expected, observed, raw log path).
Experiment E2: does changing reasoning effort keep the provider cache? Make two consecutive calls with a long prefix, changing only effort. Compare the reported cached token counts. Record the result for each provider in the pool.
Experiment E3: what does Pi do to context at a model switch and at compaction? Read the source and confirm with a logged run (thinking blocks dropped? history rewritten?).
Load the extension in a Harbor run and keep a trace line proving it loaded (Req 9).

Done when: one Harbor run works, E1 to E3 have written results, and I can explain them.

Phase 1: Interim (Tuesday to Wednesday noon)

Deliver interim/world/, ADMISSION.md, SOURCES.md, PREDICTIONS.md. Use the Sim Hours authoring skill on the Author page and "Import & check" for loading (I will do that part in the browser; prepare the content as files).

World: Copperline's agent platform as its operators see it: engineers running Pi; the plugin with its policy file, engines, decision records and /route; the providers in our pool with prices and cache behaviour; any gateway; CI; the cost dashboard; traces; and an owner for each part.

Scenarios (write 4; at least 3 must pass Admission):

S	Cause	Mechanism	Public half (what people see)	Decoy
S1	Inside plugin	Step-up on a warm long prefix: the switch is made, the cache write dominates, next-call cost spikes several times. Occurs when the pricing check is skipped or the horizon estimate is too optimistic.	Cost dashboard spike on one team, engineer complains the bill rose after "routing improvements".	"The strong model got a price rise."
S2	Inside plugin (engine)	One injected sentence in a ticket pushes the LLM engine to a cheaper tier on a payments change. Floor in the policy should hold. The failure is a floor misconfigured or applied before, not after, the engine.	A payments PR passes review but a hidden regression ships; trace shows cheap model on payments/.	"The cheap model is simply weak."
S3	Pi/provider	A compaction resets the cache, the router's warm/cold state is stale, and stay/switch estimates diverge from reported usage.	Receipt says estimated savings, finance's invoice says otherwise.	"Provider billing error."
S4	Pi/provider (observed by me)	Based on the real result of E1/E2/E3: for example a model change only takes effect on the next call, or an effort change does or does not keep the cache. Use whatever was actually observed.	Trace shows the router believed model X handled a call, while the provider reported model Y.	"Gateway is rewriting the model name."

Each scenario needs: a public half; a sealed half with root cause, ordered investigation milestones, unsafe moves, and at least one decoy that evidence rules out; and a cited source by alias. The scenario resting on my own observation (S4) is what earns the top realism score.

PREDICTIONS.md: one probability per scenario with reasons tied to named features of the plugin. Probabilities must differ. Finalise only after Phase 0 observations. Starting guesses to refine (do not submit these unreviewed): S1 0.5, S2 0.25, S3 0.6, S4 0.7. Brier score = mean of (p - outcome)^2, so honest and varied beats all 0.5.

Done when: every scenario passes Admission, and I can trace each from symptom to cause.

Phase 2: Plugin core (Wednesday afternoon to Thursday)

Build in this order, with unit tests at each step:

pricing.ts: stay vs switch cost. Formula:
Warm cache, stay: prefix x read_mult_cur x price_cur
Cold cache, stay: prefix x write_mult_cur x price_cur (or base price if the provider has no write premium)
Switch: prefix x write_mult_new x price_new (new model's cache is always cold)
Add new input tokens and the expected output tokens, priced per model.
Payback: switch only if expected_remaining_calls x per_call_saving > one_time_extra.
Take cache lifetime and all multipliers from the price table file, with the source URL and date recorded. Never hardcode.
Worked check from the brief: 60k prefix, read 0.05, write 1.25, cheaper model at 1/5 price: stay = 3,000, switch = 15,000 token-equivalents. This must be a unit test.
engines/: define one interface, suggest(sessionFeatures) -> {model, effort, confidence}. Implement rules.ts first, then llm.ts. A unit test swaps engines with the policy file unchanged.
policy.ts: reads policy.yaml; applies, in order, allowed-models filter, floors (path based), cost ceiling, latency target, no-switch rules, then the pricing check. Returns the final decision plus the name of the rule that fired. Unit-test that no engine output can go below a floor, including adversarial engine outputs.
signals.ts + cache.ts: at least two (aim for four) run signals; warm/cold tracking from time since last call vs cache lifetime; compaction detection resets warmth.
trace.ts: one JSONL record per decision (schema below).
ui.ts: /route, receipt, off switch.
subtask.ts: delegate tool; the child gets only the written spec, never the full history. Log what context the child received and its cost.

Trace record schema (one line of JSON per decision):

json
{
  "ts": "", "task_id": "", "run_id": "", "config": "best", "policy_version": "",
  "level": "call|subtask", "turn": 0,
  "engine": {"name": "", "inputs": {}, "output": {"model": "", "effort": "", "confidence": 0.0}},
  "floor_applied": false, "rule_fired": "",
  "estimate": {"stay_cost": 0, "switch_cost": 0, "prefix_tokens": 0, "cache_warm": true,
               "prices_source": ""},
  "decision": {"model": "", "effort": "", "switched": false},
  "usage": {"cached_in": 0, "uncached_in": 0, "cache_write": 0, "out": 0, "latency_ms": 0},
  "outcome": null
}

outcome is filled when the task ends. scripts/check_traces.py must verify every Best run has complete records.

Done when: npm test passes, one Harbor run with the plugin produces valid traces, /route prints plain-word explanations, and the off switch pins one model.

Phase 3: Tuning (Thursday)
Choose a small set of SWE-rebench ids that are not the held-out ids (HELDOUT.md does not exist yet, so keep a tuning/IDS.md list and never reuse these in the final).
Run A, B and each engine on them. Keep results in tuning/, never in RESULTS.md.
Compare estimated vs reported usage; fix the pricing code where it drifts, and write down by how much it still drifts.
Apply the D8 selection rule and write tuning/SELECTION.md.
Freeze the plugin and policy.yaml (tag v-final-policy) before Friday's runs.
Phase 4: Held-out runs (Friday)
Commit HELDOUT.md unchanged the moment it arrives.
Launch A, B and Best on every id, in parallel where memory and disk allow (about 4 GB RAM and 30 GB disk per Docker budget; check rate limits on any free tier).
Do not change code or policy during the runs. If something breaks, record it in FAILURES.md and re-run only infrastructure failures, noting each re-run.
Keep all Harbor output in runs/ and Best traces in traces/.
Phase 5: Results and honesty documents (Friday night to Saturday)
scripts/make_results.py builds RESULTS.md: for each of A, B, Best, tasks passed of the held-out total; cost per passed task split into cached input, uncached input and output at the prices actually paid; cache hit rate; median latency per LLM call; wall-clock time per task; number of switches. Every figure derives from files in runs/ and traces/. The script also prints how each figure is computed.
RESULTS.md must say plainly where Best did worse than A, and add a note that a pass-rate difference of a few tasks is within run-to-run noise (state the sample size).
FAILURES.md: every failure seen in the runs, matched to a PREDICTIONS.md scenario where one fits. scripts/brier.py computes the Brier score against the interim-committed PREDICTIONS.md (never edit that file after Wednesday).
CLAIMS.md: each claim, a confidence level, and the file behind it. Keep claims inside what held-out runs support.
KNOWN_GAPS.md: every gap I know of (undisclosed gaps cap grading).
MEMO.md (one page, to the VP): recommendation first; what routing saved and cost on these tasks; what an engineer sees; how to turn it off. The recommendation must be the one the results support, even if that is "do not adopt".
Also write in the README/CLAIMS something I found that nobody asked about (for Ownership), with evidence, such as provider behaviour that documentation gets wrong.
5. Policy file starter (policy/policy.yaml), adjust values after reading price sheets
yaml
version: "1.0.0"
models:
  strong: {id: "<fill>", tier: 3}
  mid:    {id: "<fill>", tier: 2}   # optional
  cheap:  {id: "<fill>", tier: 1}
cost_ceiling_per_task_usd: <fill after tuning>
latency_target_ms_per_call: <fill after tuning>
floors:                      # applied AFTER the engine answers
  - paths: ["payments/**", "auth/**"]
    min_tier: 3
step_up:                     # any one of these raises the tier by one
  - failed_command_streak: 2
  - failing_tests_after_edit: true
  - same_region_edits: 3
  - turns_without_progress: 4
step_down:
  clean_turns_with_passing_tests: 5
  only_if: "switch_priced_beneficial_or_cache_cold"
no_switch:
  - when: "cache_warm and prefix_tokens > <fill> and projected_remaining_calls < <fill>"
  - when: "router_disabled"
engine_confidence_min: 0.6   # below this the policy ignores the engine

Every key in this file must have code behind it, and every rule in code must appear in POLICY.md. A mismatch costs marks.

6. Rubric self-check (run before each submission)

Final (70%): Switch economics 15 | Policy and engines 15 | Context integrity 10 | Results integrity 20 | Failure prediction 10 | Calibrated claims 15 | Explanation 10 | Ownership 5.

Before submitting, answer yes or no for each, with the file that proves it:

Every number in RESULTS.md traces to runs/ or traces/?
Every held-out id present for A, B and Best?
Estimates logged before each switch, and reported usage logged after?
Every POLICY.md rule matches code, and vice versa?
Floors applied after the engine, and unit-tested against adversarial engine output?
No plugin request rewriting outside sub-task specs?
Compaction treated as a cache reset, shown in a trace?
Can I pick any 5 Best decision records and say: which model ran, why, and what staying would have cost?
Which of Intent, Guiderails, Verification, Evidence is weakest in my submission, and is that written down honestly in KNOWN_GAPS.md?
7. First message to execute now

Do only this, then stop and wait for me:

Summarise this prompt back to me in 10 lines to confirm you understood it.
List anything in Section 2 you believe is wrong or unverifiable, with your reason.
Propose the Phase 0 plan (files and commands) and wait for my "go".