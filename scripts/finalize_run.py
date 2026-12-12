"""Backfill true Harbor trial outcome (passed/failed/errored) and task_id into routed-traces.jsonl,
and optionally copy Best traces into traces/<task_id>.jsonl.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
from pathlib import Path


def strip_trial_suffix(trial_dir_name: str) -> str:
    # Harbor names trial dirs `<task_id>__<7charHash>`; strip trailing `__<hash>` when task_id itself has one `__`
    parts = trial_dir_name.split("__")
    if len(parts) >= 3:
        return "__".join(parts[:-1])
    return trial_dir_name


def extract_trial_outcomes(job_dir: Path) -> dict[str, str]:
    outcomes: dict[str, str] = {}
    res_path = job_dir / "result.json"
    if not res_path.exists():
        return outcomes
    data = json.loads(res_path.read_text(encoding="utf-8"))
    for ev in data.get("stats", {}).get("evals", {}).values():
        rewards = ev.get("reward_stats", {}).get("reward", {})
        for reward_val, trial_names in rewards.items():
            label = "passed" if str(reward_val) in ("1", "1.0") else "failed"
            for tname in trial_names:
                outcomes[tname] = label
        for _exc_name, trial_names in ev.get("exception_stats", {}).items():
            if isinstance(trial_names, list):
                for tname in trial_names:
                    outcomes.setdefault(tname, "errored")
    return outcomes


def resolve_full_task_id(job_dir: Path, trial_dir_name: str) -> str:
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
    return strip_trial_suffix(trial_dir_name)


def process_job_dir(job_dir: Path, best_traces: dict[str, tuple[int, Path]] | None) -> int:
    outcomes = extract_trial_outcomes(job_dir)
    updated_count = 0

    for trace_file in job_dir.rglob("routed-traces.jsonl"):
        trial_dir = trace_file.parent.parent
        trial_name = trial_dir.name
        task_id = resolve_full_task_id(job_dir, trial_name)
        outcome = outcomes.get(trial_name, "failed" if (job_dir / "result.json").exists() else "completed")

        lines = [ln for ln in trace_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
        new_lines: list[str] = []
        for ln in lines:
            rec = json.loads(ln)
            rec["task_id"] = task_id
            rec["outcome"] = outcome
            new_lines.append(json.dumps(rec))

        if new_lines:
            trace_file.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
            updated_count += 1
            if best_traces is not None:
                # Prefer non-errored or richer trace when an infra retry produced multiple jobs
                rank = (1 if outcome != "errored" else 0) * 10000 + len(new_lines)
                prev = best_traces.get(task_id)
                if prev is None or rank >= prev[0]:
                    best_traces[task_id] = (rank, trace_file)

    return updated_count


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("paths", nargs="+", help="Harbor job or config directories to finalize")
    ap.add_argument("--copy-traces-dir", type=Path, default=None, help="Copy finalized traces into this dir")
    args = ap.parse_args()

    total = 0
    best_traces: dict[str, tuple[int, Path]] | None = {} if args.copy_traces_dir is not None else None
    for p in [Path(x) for x in args.paths]:
        if not p.exists():
            continue
        if (p / "result.json").exists():
            total += process_job_dir(p, best_traces)
        else:
            for res in sorted(p.glob("*/result.json")):
                total += process_job_dir(res.parent, best_traces)

    if args.copy_traces_dir is not None and best_traces is not None:
        args.copy_traces_dir.mkdir(parents=True, exist_ok=True)
        for existing in args.copy_traces_dir.glob("*.jsonl"):
            existing.unlink()
        for task_id, (_rank, src_trace) in sorted(best_traces.items()):
            shutil.copyfile(src_trace, args.copy_traces_dir / f"{task_id}.jsonl")

    if Path("scripts/refresh_receipts.mjs").exists():
        subprocess.run(["node", "scripts/refresh_receipts.mjs", *args.paths], check=False)

    print(f"Finalized {total} trace file(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
