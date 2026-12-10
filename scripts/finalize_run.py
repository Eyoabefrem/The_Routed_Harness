"""Backfill true Harbor trial outcome (passed/failed/errored) and task_id into routed-traces.jsonl,
and optionally copy Best traces into traces/<task_id>.jsonl.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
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


def process_job_dir(job_dir: Path, copy_traces_dir: Path | None) -> int:
    outcomes = extract_trial_outcomes(job_dir)
    updated_count = 0

    for trace_file in job_dir.rglob("routed-traces.jsonl"):
        trial_dir = trace_file.parent.parent
        trial_name = trial_dir.name
        task_id = strip_trial_suffix(trial_name)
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
            if copy_traces_dir is not None:
                copy_traces_dir.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(trace_file, copy_traces_dir / f"{task_id}.jsonl")

    return updated_count


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("paths", nargs="+", help="Harbor job or config directories to finalize")
    ap.add_argument("--copy-traces-dir", type=Path, default=None, help="Copy finalized traces into this dir")
    args = ap.parse_args()

    total = 0
    for p in [Path(x) for x in args.paths]:
        if not p.exists():
            continue
        if (p / "result.json").exists():
            total += process_job_dir(p, args.copy_traces_dir)
        else:
            for res in sorted(p.glob("*/result.json")):
                total += process_job_dir(res.parent, args.copy_traces_dir)

    print(f"Finalized {total} trace file(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
