"""Verify JSONL trace files in traces/ (or given paths) match the required schema."""

from __future__ import annotations

import json
import sys
from pathlib import Path

REQUIRED_TOP_KEYS = {
    "ts",
    "task_id",
    "run_id",
    "config",
    "policy_version",
    "level",
    "turn",
    "engine",
    "floor_applied",
    "rule_fired",
    "estimate",
    "decision",
    "served_model",
    "usage",
    "outcome",
}


def check_file(path: Path) -> list[str]:
    errors: list[str] = []
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    if not lines:
        return [f"{path}: empty trace file"]

    for idx, line in enumerate(lines, start=1):
        try:
            rec = json.loads(line)
        except json.JSONDecodeError as exc:
            errors.append(f"{path}:{idx}: invalid JSON ({exc})")
            continue

        missing = REQUIRED_TOP_KEYS - set(rec.keys())
        if missing:
            errors.append(f"{path}:{idx}: missing keys {sorted(missing)}")
        if rec.get("level") not in ("call", "subtask"):
            errors.append(f"{path}:{idx}: invalid level {rec.get('level')!r}")
        if rec.get("outcome") is None:
            errors.append(f"{path}:{idx}: outcome is null (not finalized)")

    return errors


def main() -> int:
    targets = [Path(p) for p in sys.argv[1:]] if len(sys.argv) > 1 else sorted(Path("traces").glob("*.jsonl"))
    if not targets:
        print("No trace files found to check.", file=sys.stderr)
        return 1

    all_errors: list[str] = []
    for t in targets:
        all_errors.extend(check_file(t))

    if all_errors:
        for err in all_errors:
            print("ERROR:", err, file=sys.stderr)
        return 1

    print(f"OK: verified {len(targets)} trace file(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
