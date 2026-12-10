# Held-Out Results (`RESULTS.md`) — DRAFT

> **DRAFT**: Awaiting complete Phase 4 held-out Harbor runs (`HELDOUT.md`). All figures below are computed strictly from `runs/{A,B,Best}/` and `traces/` with zero hand-typed numbers.

| Config | Passed / Total | Cost / Passed (USD) | Total Cost (USD) | Cached In (USD) | Uncached In (USD) | Output (USD) | Cache Hit Rate | Median Call Latency (ms) | Median Wall-Clock / Task (s) | Switches |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| A | 0 / 0 | N/A (0 passed) | $0.0000 | $0.0000 | $0.0000 | $0.0000 | 0.0% | 0 | 0.0 | 0 |
| B | 0 / 0 | N/A (0 passed) | $0.0000 | $0.0000 | $0.0000 | $0.0000 | 0.0% | 0 | 0.0 | 0 |
| Best | 0 / 0 | N/A (0 passed) | $0.0000 | $0.0000 | $0.0000 | $0.0000 | 0.0% | 0 | 0.0 | 0 |

## Where `Best` Did Worse Than `A`
- No held-out runs recorded yet.

## Statistical Noise & Methodology Notes
- **Sample size & run-to-run noise**: Sample size is `N = 0` held-out task(s). A pass-rate difference of a few tasks at this sample size lies well within normal LLM/agent run-to-run variance and must not be over-claimed.
- **How figures are computed**:
  - `Passed / Total`: Count of held-out trials with Harbor verifier reward `1.0` over total held-out IDs (`runs/<config>/**/result.json`).
  - `Costs (Cached In / Uncached In / Output)`: Computed per call from `routed-traces.jsonl` using **`served_model`** and `policy/prices.json` (`cached_in * read_mult * input_per_1m`, `uncached_in * input_per_1m`, `out * output_per_1m`).
  - `Cache Hit Rate`: `sum(cached_in) / sum(cached_in + uncached_in)` across all calls in the config.
  - `Median Call Latency (ms)`: Median of `usage.latency_ms` across assistant turns.
  - `Median Wall-Clock / Task (s)`: Median of Harbor job `(finished_at - started_at) / n_total_trials`.
  - `Switches`: Count of trace records with `decision.switched == true`.
