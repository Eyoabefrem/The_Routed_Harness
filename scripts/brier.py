"""Compute Brier score from interim-committed PREDICTIONS.md and observed FAILURES.md."""

from __future__ import annotations

import re
import sys
from pathlib import Path


def parse_predictions(path: Path) -> dict[str, float]:
    preds: dict[str, float] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\|\s*\*\*(S[1-4])\*\*.*?\|\s*\*\*([0-9.]+)\*\*\s*\|", line)
        if m:
            preds[m.group(1)] = float(m.group(2))
    return preds


def parse_outcomes(path: Path) -> dict[str, int]:
    outcomes: dict[str, int] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^\|\s*(S[1-4])\s*\|\s*([01])\s*\|", line)
        if m:
            outcomes[m.group(1)] = int(m.group(2))
    return outcomes


def main() -> int:
    pred_path = Path("PREDICTIONS.md")
    fail_path = Path("FAILURES.md")
    if not pred_path.exists() or not fail_path.exists():
        print("Missing PREDICTIONS.md or FAILURES.md", file=sys.stderr)
        return 1

    preds = parse_predictions(pred_path)
    outcomes = parse_outcomes(fail_path)
    keys = sorted(set(preds) & set(outcomes))
    if not keys:
        print(f"Parsed predictions {preds}, awaiting S1-S4 outcomes in FAILURES.md.")
        return 0

    sq_errors = [(preds[k] - outcomes[k]) ** 2 for k in keys]
    brier = sum(sq_errors) / len(sq_errors)
    for k in keys:
        print(f"{k}: p={preds[k]:.2f}, outcome={outcomes[k]}, sq_err={(preds[k]-outcomes[k])**2:.4f}")
    print(f"Brier score ({len(keys)} scenario(s)): {brier:.4f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
