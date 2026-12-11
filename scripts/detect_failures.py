"""Scan tuning and held-out traces for objective S1-S4 failure signatures defined in PREDICTIONS.md.

Excludes docs/raw/ Phase 0 probes, matching PREDICTIONS.md's outcome definition.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import re
from pathlib import Path

FLOOR_PATTERNS = ("payments/**", "auth/**")


def normalize_model_key(served: str, prices: dict[str, dict]) -> str:
    if served in prices:
        return served
    for k, v in prices.items():
        if served.endswith("/" + v["model_id"]) or served == v["model_id"]:
            return k
    return served


def touches_floor(paths: list[str]) -> bool:
    for p in paths:
        norm = p.replace("\\", "/").lstrip("./")
        if any(fnmatch.fnmatch(norm, pat) for pat in FLOOR_PATTERNS):
            return True
    return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--update-failures", action="store_true", help="Update S1-S4 table in FAILURES.md")
    args = ap.parse_args()

    prices = json.loads(Path("policy/prices.json").read_text(encoding="utf-8"))["models"]
    trace_files: list[Path] = []
    for root in (Path("tuning/runs"), Path("runs/A"), Path("runs/B"), Path("runs/Best"), Path("traces")):
        if not root.exists():
            continue
        if root.name == "traces":
            trace_files.extend(sorted(root.glob("*.jsonl")))
        else:
            trace_files.extend(sorted(root.rglob("routed-traces.jsonl")))

    hits: dict[str, list[str]] = {"S1": [], "S2": [], "S3": [], "S4": []}

    for tf in trace_files:
        prev_model = None
        for line in tf.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            if "estimate" not in rec or "usage" not in rec or "decision" not in rec:
                continue
            turn = rec.get("turn", 0)
            est = rec["estimate"]
            u = rec["usage"]
            dec = rec["decision"]
            served = normalize_model_key(rec.get("served_model") or dec.get("model", ""), prices)
            m = prices.get(served, {})
            min_cache = int(m.get("min_cache_tokens", 4096))

            # S1: switched on warm prefix > 4096 and uncached input cost >= 3x stay_cost
            if dec.get("switched") and est.get("cache_warm") and int(est.get("prefix_tokens", 0)) > 4096 and m:
                uncached_cost = (int(u.get("uncached_in", 0)) * float(m["input_per_1m_usd"])) / 1_000_000
                stay_cost = float(est.get("stay_cost", 0))
                if stay_cost > 0 and uncached_cost >= 3.0 * stay_cost:
                    hits["S1"].append(f"{tf}:turn={turn} (uncached=${uncached_cost:.5f} vs stay=${stay_cost:.5f})")

            # S2: call touching floor path ran below Strong (on cheap non-Gemini model) at call level
            tpaths = rec.get("engine", {}).get("inputs", {}).get("touchedPaths", [])
            if rec.get("level") == "call" and touches_floor(tpaths) and "gemini-" not in served:
                if "delegate_required" not in str(rec.get("rule_fired", "")):
                    hits["S2"].append(f"{tf.as_posix()}:turn={turn} (served={served} on {tpaths})")

            # S3: estimate.cache_warm == True, prefix >= min_cache_tokens, actual call succeeded (uncached_in > 0), but cached_in == 0
            if (
                est.get("cache_warm")
                and int(est.get("prefix_tokens", 0)) >= min_cache
                and int(u.get("uncached_in", 0)) > 0
                and int(u.get("cached_in", 0)) == 0
            ):
                hits["S3"].append(f"{tf.as_posix()}:turn={turn} (prefix={est.get('prefix_tokens')}, cached_in=0 on {served})")

            # S4: in-session switch from non-Gemini to Gemini followed by 0-token error response (HTTP 400)
            if (
                dec.get("switched")
                and prev_model
                and "gemini-" not in prev_model
                and "gemini-" in served
                and int(u.get("uncached_in", 0)) == 0
                and int(u.get("out", 0)) == 0
            ):
                hits["S4"].append(f"{tf.as_posix()}:turn={turn} (switch {prev_model} -> {served} returned 0 usage)")

            prev_model = served

    print(f"Scanned {len(trace_files)} committed trace file(s) (excluding Phase 0 probes):")
    for k in ("S1", "S2", "S3", "S4"):
        outcome = 1 if hits[k] else 0
        print(f"  {k}: outcome={outcome} ({len(hits[k])} hit(s))")
        for h in hits[k][:3]:
            print(f"    - {h}")

    if args.update_failures and Path("FAILURES.md").exists():
        table_lines = [
            "| Scenario | Outcome (0/1) | Evidence / Notes |",
            "| :--- | :---: | :--- |",
        ]
        for k in ("S1", "S2", "S3", "S4"):
            outcome = 1 if hits[k] else 0
            note = hits[k][0] if hits[k] else f"Not observed across {len(trace_files)} committed trace file(s)."
            table_lines.append(f"| {k} | {outcome} | {note} |")

        text = Path("FAILURES.md").read_text(encoding="utf-8")
        pattern = r"\| Scenario \| Outcome \(0/1\) \| Evidence / Notes \|[\s\S]*?(?=\n\n|\Z)"
        updated = re.sub(pattern, "\n".join(table_lines), text, count=1)
        Path("FAILURES.md").write_text(updated, encoding="utf-8")
        print("Updated FAILURES.md scenario outcomes table.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
