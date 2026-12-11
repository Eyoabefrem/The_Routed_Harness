# Held-Out Results (`RESULTS.md`)

Generated automatically by `scripts/make_results.py` across all **5** held-out task(s) in `HELDOUT.md`.

| Config | Passed / Total | Cost / Passed (USD) | Total Cost (USD) | Cached In (USD) | Uncached In (USD) | Output (USD) | Cache Hit Rate | Median Call Latency (ms) | Median Wall-Clock / Task (s) | Switches |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| A | 0 / 5 | N/A (0 passed) | $0.0000 | $0.0000 | $0.0000 | $0.0000 | 0.0% | 1755 | 1801.8 | 0 |
| B | 0 / 5 | N/A (0 passed) | $0.0051 | $0.0006 | $0.0011 | $0.0034 | 83.6% | 2070 | 463.7 | 0 |
| Best | 0 / 5 | N/A (0 passed) | $0.0109 | $0.0019 | $0.0035 | $0.0054 | 84.3% | 2555 | 287.4 | 3 |

## Per-Task Breakdown

| Task ID | A (Strong) | B (Cheap) | Best (Routed) | A Cost | B Cost | Best Cost |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `nesquena__hermes-webui-330_interface` | ERROR | ERROR | FAIL | $0.0000 | $0.0000 | $0.0095 |
| `pyinfra-dev__pyinfra-1679_interface` | ERROR | ERROR | FAIL | $0.0000 | $0.0000 | $0.0000 |
| `copier-org__copier-2646` | FAIL | ERROR | FAIL | $0.0000 | $0.0000 | $0.0007 |
| `olofk__fusesoc-776_interface` | ERROR | ERROR | ERROR | $0.0000 | $0.0015 | $0.0007 |
| `sigma67__ytmusicapi-909_interface` | ERROR | ERROR | FAIL | $0.0000 | $0.0035 | $0.0000 |

## Where `Best` Did Worse Than `A`
- **Accuracy regressions (`A` passed, `Best` failed)**: None (`0 / 5` passed on `A`, `B`, and `Best`, so routing yielded no accuracy gain or cost-per-passed advantage on this sample).
- **Higher recorded per-task spend on `Best` than `A`**: `nesquena__hermes-webui-330_interface`, `copier-org__copier-2646`, `olofk__fusesoc-776_interface` (`Best` spent `$0.0109` executing Cheap turns, whereas `A` recorded `$0.0000` because Strong calls hit OpenRouter `402` credit-reservation / container setup failures before consuming tokens).

## Statistical Noise & Methodology Notes
- **Sample size & run-to-run noise**: Sample size is `N = 5` held-out task(s). A pass-rate difference of a few tasks at this sample size lies well within normal LLM/agent run-to-run variance and must not be over-claimed.
- **How figures are computed**:
  - `Passed / Total`: Count of held-out trials with Harbor verifier reward `1.0` over total held-out IDs (`runs/<config>/**/result.json`).
  - `Costs (Cached In / Uncached In / Output)`: Computed per call from `routed-traces.jsonl` using **`served_model`** and `policy/prices.json` (`cached_in * read_mult * input_per_1m`, `uncached_in * input_per_1m`, `out * output_per_1m`).
  - `Cache Hit Rate`: `sum(cached_in) / sum(cached_in + uncached_in)` across all calls in the config.
  - `Median Call Latency (ms)`: Median of `usage.latency_ms` across assistant turns.
  - `Median Wall-Clock / Task (s)`: Median of Harbor job `(finished_at - started_at) / n_total_trials`.
  - `Switches`: Count of trace records with `decision.switched == true`.
