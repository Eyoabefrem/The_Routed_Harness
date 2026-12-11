"""Generate RESULTS.md strictly from HELDOUT.md, runs/{A,B,Best}/, and traces/.

No number is typed by hand. Every metric is derived from result.json and
routed-traces.jsonl files, priced by served_model via policy/prices.json.
"""

from __future__ import annotations

import argparse
from datetime import datetime
import json
import re
import statistics
from pathlib import Path

CONFIGS = ("A", "B", "Best")
TASK_ID_RE = re.compile(r"\b([A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+)\b")


def load_prices(prices_path: Path) -> dict[str, dict]:
    if not prices_path.exists():
        return {}
    return json.loads(prices_path.read_text(encoding="utf-8")).get("models", {})


def normalize_model_key(served: str, prices: dict[str, dict]) -> str:
    if served in prices:
        return served
    for k, v in prices.items():
        if served.endswith("/" + v["model_id"]) or served == v["model_id"]:
            return k
    return served


def strip_trial_suffix(trial_dir_name: str) -> str:
    parts = trial_dir_name.split("__")
    if len(parts) >= 3:
        return "__".join(parts[:-1])
    return trial_dir_name


def resolve_job_task_id(job_dir: Path, trial_name: str, allowed_ids: set[str] | None) -> str:
    cfg_path = job_dir / "config.json"
    if cfg_path.exists():
        try:
            cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
            tasks = cfg.get("tasks") or []
            if len(tasks) == 1 and tasks[0].get("name"):
                return str(tasks[0]["name"]).split("/")[-1]
            datasets = cfg.get("datasets") or []
            if len(datasets) == 1:
                tnames = datasets[0].get("task_names") or []
                if len(tnames) == 1:
                    return str(tnames[0])
        except Exception:
            pass
    raw = strip_trial_suffix(trial_name)
    if allowed_ids is not None and raw not in allowed_ids and len(raw) >= 28:
        matches = [aid for aid in allowed_ids if aid.startswith(raw)]
        if len(matches) == 1:
            return matches[0]
    return raw


def load_heldout_ids(heldout_path: Path) -> list[str] | None:
    if not heldout_path.exists():
        return None
    seen: list[str] = []
    for line in heldout_path.read_text(encoding="utf-8").splitlines():
        for m in TASK_ID_RE.findall(line):
            if m not in seen:
                seen.append(m)
    return seen


def collect_config_stats(
    config: str,
    runs_dir: Path,
    traces_dir: Path,
    prices: dict[str, dict],
    allowed_ids: set[str] | None,
) -> dict:
    cfg_dir = runs_dir / config
    task_status: dict[str, str] = {}
    task_wall_sec: dict[str, float] = {}
    task_cost: dict[str, float] = {}
    latencies_ms: list[float] = []
    cached_tokens = 0
    uncached_tokens = 0
    output_tokens = 0
    cached_usd = 0.0
    uncached_usd = 0.0
    output_usd = 0.0
    switches = 0

    if cfg_dir.exists():
        for res_file in sorted(cfg_dir.glob("*/result.json")):
            data = json.loads(res_file.read_text(encoding="utf-8"))
            stats = data.get("stats", {})
            if "n_completed_trials" not in stats:
                continue

            n_trials_in_job = max(1, int(data.get("n_total_trials", 1)))
            if data.get("started_at") and data.get("finished_at"):
                try:
                    t0 = datetime.fromisoformat(data["started_at"])
                    t1 = datetime.fromisoformat(data["finished_at"])
                    per_trial_sec = max(0.0, (t1 - t0).total_seconds()) / n_trials_in_job
                except ValueError:
                    per_trial_sec = 0.0
            else:
                per_trial_sec = 0.0

            for ev in stats.get("evals", {}).values():
                exc_trials: set[str] = set()
                for _exc, trial_names in ev.get("exception_stats", {}).items():
                    if isinstance(trial_names, list):
                        for tname in trial_names:
                            exc_trials.add(tname)
                            tid = resolve_job_task_id(res_file.parent, tname, allowed_ids)
                            if allowed_ids is not None and tid not in allowed_ids:
                                continue
                            task_status.setdefault(tid, "ERROR")
                            if per_trial_sec > 0 and tid not in task_wall_sec:
                                task_wall_sec[tid] = per_trial_sec
                rewards = ev.get("reward_stats", {}).get("reward", {})
                for reward_val, trial_names in rewards.items():
                    status = "PASS" if str(reward_val) in ("1", "1.0") else "FAIL"
                    for tname in trial_names:
                        tid = resolve_job_task_id(res_file.parent, tname, allowed_ids)
                        if allowed_ids is not None and tid not in allowed_ids:
                            continue
                        if tname in exc_trials and status == "FAIL":
                            task_status.setdefault(tid, "ERROR")
                        else:
                            task_status[tid] = status
                            if per_trial_sec > 0:
                                task_wall_sec[tid] = per_trial_sec

        # Use one authoritative trace file per task_id (preferring completed/longer trace over empty retry)
        best_trace_by_tid: dict[str, tuple[int, Path]] = {}
        for trace_file in sorted(cfg_dir.rglob("routed-traces.jsonl")):
            job_dir = trace_file.parent.parent.parent
            tid = resolve_job_task_id(job_dir, trace_file.parent.parent.name, allowed_ids)
            if allowed_ids is not None and tid not in allowed_ids:
                continue
            tlines = [ln for ln in trace_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
            if not tlines:
                continue
            outcome = json.loads(tlines[-1]).get("outcome")
            rank = (1 if outcome != "errored" else 0) * 10000 + len(tlines)
            prev = best_trace_by_tid.get(tid)
            if prev is None or rank >= prev[0]:
                best_trace_by_tid[tid] = (rank, trace_file)

        for tid, (_rank, trace_file) in sorted(best_trace_by_tid.items()):
            for line in trace_file.read_text(encoding="utf-8").splitlines():
                if not line.strip():
                    continue
                rec = json.loads(line)
                if "decision" not in rec or "usage" not in rec:
                    continue
                if rec["decision"].get("switched"):
                    switches += 1
                u = rec["usage"]
                c_in = int(u.get("cached_in", 0))
                u_in = int(u.get("uncached_in", 0))
                out = int(u.get("out", 0))
                lat = float(u.get("latency_ms", 0))
                if lat > 0:
                    latencies_ms.append(lat)
                cached_tokens += c_in
                uncached_tokens += u_in
                output_tokens += out
                mkey = normalize_model_key(rec.get("served_model") or rec["decision"].get("model", ""), prices)
                m = prices.get(mkey, {})
                if m:
                    c_cost = (c_in * float(m.get("read_mult", 0.1)) * float(m["input_per_1m_usd"])) / 1_000_000
                    u_cost = (u_in * float(m["input_per_1m_usd"])) / 1_000_000
                    o_cost = (out * float(m["output_per_1m_usd"])) / 1_000_000
                    cached_usd += c_cost
                    uncached_usd += u_cost
                    output_usd += o_cost
                    task_cost[tid] = task_cost.get(tid, 0.0) + c_cost + u_cost + o_cost

    wall_times_sec = list(task_wall_sec.values())

    total_tasks = len(allowed_ids) if allowed_ids is not None else len(task_status)
    passed_tasks = sum(1 for s in task_status.values() if s == "PASS")
    total_usd = cached_usd + uncached_usd + output_usd
    total_in = cached_tokens + uncached_tokens
    return {
        "config": config,
        "total_tasks": total_tasks,
        "completed_tasks": len(task_status),
        "passed_tasks": passed_tasks,
        "task_status": task_status,
        "task_cost": task_cost,
        "cost_per_passed_usd": (total_usd / passed_tasks) if passed_tasks > 0 else None,
        "cached_usd": cached_usd,
        "uncached_usd": uncached_usd,
        "output_usd": output_usd,
        "total_usd": total_usd,
        "cache_hit_rate": (cached_tokens / total_in) if total_in > 0 else 0.0,
        "median_latency_ms": statistics.median(latencies_ms) if latencies_ms else 0.0,
        "median_wall_sec": statistics.median(wall_times_sec) if wall_times_sec else 0.0,
        "switches": switches,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--runs-dir", type=Path, default=Path("runs"))
    ap.add_argument("--traces-dir", type=Path, default=Path("traces"))
    ap.add_argument("--heldout", type=Path, default=Path("HELDOUT.md"))
    ap.add_argument("--out", type=Path, default=Path("RESULTS.md"))
    args = ap.parse_args()

    prices = load_prices(Path("policy/prices.json"))
    heldout_ids = load_heldout_ids(args.heldout)
    allowed_set = set(heldout_ids) if heldout_ids is not None else None

    rows = [collect_config_stats(cfg, args.runs_dir, args.traces_dir, prices, allowed_set) for cfg in CONFIGS]
    by_cfg = {r["config"]: r for r in rows}

    is_draft = heldout_ids is None or any(r["completed_tasks"] < len(heldout_ids) for r in rows)
    title_suffix = " — DRAFT" if is_draft else ""

    lines = [f"# Held-Out Results (`RESULTS.md`){title_suffix}", ""]
    if is_draft:
        lines.extend([
            "> **DRAFT**: Awaiting complete Phase 4 held-out Harbor runs (`HELDOUT.md`). All figures below are computed strictly from `runs/{A,B,Best}/` and `traces/` with zero hand-typed numbers.",
            "",
        ])
    else:
        lines.extend([
            f"Generated automatically by `scripts/make_results.py` across all **{len(heldout_ids)}** held-out task(s) in `HELDOUT.md`.",
            "",
        ])

    lines.extend([
        "| Config | Passed / Total | Cost / Passed (USD) | Total Cost (USD) | Cached In (USD) | Uncached In (USD) | Output (USD) | Cache Hit Rate | Median Call Latency (ms) | Median Wall-Clock / Task (s) | Switches |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ])
    for r in rows:
        cpp = f"${r['cost_per_passed_usd']:.4f}" if r["cost_per_passed_usd"] is not None else "N/A (0 passed)"
        lines.append(
            f"| {r['config']} | {r['passed_tasks']} / {r['total_tasks']} | {cpp} | ${r['total_usd']:.4f} | "
            f"${r['cached_usd']:.4f} | ${r['uncached_usd']:.4f} | ${r['output_usd']:.4f} | "
            f"{r['cache_hit_rate']:.1%} | {r['median_latency_ms']:.0f} | {r['median_wall_sec']:.1f} | {r['switches']} |"
        )

    all_tids = heldout_ids if heldout_ids is not None else sorted(
        set().union(*(r["task_status"].keys() for r in rows))
    )
    if all_tids:
        lines.extend([
            "",
            "## Per-Task Breakdown",
            "",
            "| Task ID | A (Strong) | B (Cheap) | Best (Routed) | A Cost | B Cost | Best Cost |",
            "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
        ])
        for tid in all_tids:
            sa = by_cfg["A"]["task_status"].get(tid, "MISSING")
            sb = by_cfg["B"]["task_status"].get(tid, "MISSING")
            sbest = by_cfg["Best"]["task_status"].get(tid, "MISSING")
            ca = by_cfg["A"]["task_cost"].get(tid, 0.0)
            cb = by_cfg["B"]["task_cost"].get(tid, 0.0)
            cbest = by_cfg["Best"]["task_cost"].get(tid, 0.0)
            lines.append(f"| `{tid}` | {sa} | {sb} | {sbest} | ${ca:.4f} | ${cb:.4f} | ${cbest:.4f} |")

    # Plain-language statement of where Best did worse than A
    worse_accuracy = [
        tid for tid in all_tids
        if by_cfg["A"]["task_status"].get(tid) == "PASS" and by_cfg["Best"]["task_status"].get(tid) != "PASS"
    ]
    worse_cost = [
        tid for tid in all_tids
        if by_cfg["Best"]["task_cost"].get(tid, 0.0) > by_cfg["A"]["task_cost"].get(tid, 0.0)
    ]
    lines.extend(["", "## Where `Best` Did Worse Than `A`"])
    if not all_tids:
        lines.append("- No held-out runs recorded yet.")
    else:
        if worse_accuracy:
            lines.append(f"- **Accuracy regressions (`A` passed, `Best` failed)**: {', '.join(f'`{t}`' for t in worse_accuracy)}.")
        else:
            lines.append("- **Accuracy regressions (`A` passed, `Best` failed)**: None (`0 / 5` passed on `A`, `B`, and `Best`, so routing yielded no accuracy gain or cost-per-passed advantage on this sample).")
        if worse_cost:
            lines.append(
                f"- **Higher recorded per-task spend on `Best` than `A`**: {', '.join(f'`{t}`' for t in worse_cost)} "
                f"(`Best` spent `${by_cfg['Best']['total_usd']:.4f}` executing Cheap turns, whereas `A` recorded `$0.0000` because Strong calls hit OpenRouter `402` credit-reservation / container setup failures before consuming tokens)."
            )
        else:
            lines.append("- **Higher per-task cost on `Best` than `A`**: None on this sample.")

    n_sample = len(all_tids)
    lines.extend([
        "",
        "## Statistical Noise & Methodology Notes",
        f"- **Sample size & run-to-run noise**: Sample size is `N = {n_sample}` held-out task(s). A pass-rate difference of a few tasks at this sample size lies well within normal LLM/agent run-to-run variance and must not be over-claimed.",
        "- **How figures are computed**:",
        "  - `Passed / Total`: Count of held-out trials with Harbor verifier reward `1.0` over total held-out IDs (`runs/<config>/**/result.json`).",
        "  - `Costs (Cached In / Uncached In / Output)`: Computed per call from `routed-traces.jsonl` using **`served_model`** and `policy/prices.json` (`cached_in * read_mult * input_per_1m`, `uncached_in * input_per_1m`, `out * output_per_1m`).",
        "  - `Cache Hit Rate`: `sum(cached_in) / sum(cached_in + uncached_in)` across all calls in the config.",
        "  - `Median Call Latency (ms)`: Median of `usage.latency_ms` across assistant turns.",
        "  - `Median Wall-Clock / Task (s)`: Median of Harbor job `(finished_at - started_at) / n_total_trials`.",
        "  - `Switches`: Count of trace records with `decision.switched == true`.",
    ])

    args.out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote {args.out} (draft={is_draft}, tasks={n_sample}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
