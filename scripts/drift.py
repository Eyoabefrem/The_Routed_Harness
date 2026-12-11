"""Compare pre-call stay/switch cost & cache-warmth estimates against reported provider usage."""

from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path


def normalize_model_key(served: str, prices: dict[str, dict]) -> str:
    if served in prices:
        return served
    for k, v in prices.items():
        if served.endswith("/" + v["model_id"]) or served == v["model_id"]:
            return k
    return served


def main() -> int:
    prices = json.loads(Path("policy/prices.json").read_text(encoding="utf-8"))["models"]
    if len(sys.argv) > 1:
        targets: list[Path] = []
        for raw_p in sys.argv[1:]:
            p = Path(raw_p)
            if p.is_dir():
                targets.extend(sorted(p.rglob("*.jsonl")))
            elif p.is_file():
                targets.append(p)
    else:
        targets = sorted(Path("tuning/runs").rglob("routed-traces.jsonl")) + sorted(Path("traces").glob("*.jsonl"))
    if not targets:
        print("No trace files found for drift analysis.")
        return 0

    abs_drifts: list[float] = []
    signed_drifts: list[float] = []
    warm_predicted = 0
    warm_false_positive = 0
    total_calls = 0

    for tf in targets:
        if not tf.exists():
            continue
        for line in tf.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            rec = json.loads(line)
            if "estimate" not in rec or "usage" not in rec or "decision" not in rec:
                continue
            total_calls += 1
            est = rec["estimate"]
            u = rec["usage"]
            dec = rec["decision"]
            pred_usd = float(est["switch_cost"] if dec.get("switched") else est["stay_cost"])

            mkey = normalize_model_key(rec.get("served_model") or dec.get("model", ""), prices)
            m = prices.get(mkey)
            if not m:
                continue
            actual_usd = (
                int(u.get("cached_in", 0)) * float(m["read_mult"]) * float(m["input_per_1m_usd"])
                + int(u.get("uncached_in", 0)) * float(m["input_per_1m_usd"])
                + int(u.get("out", 0)) * float(m["output_per_1m_usd"])
            ) / 1_000_000

            diff = pred_usd - actual_usd
            signed_drifts.append(diff)
            abs_drifts.append(abs(diff))

            if est.get("cache_warm"):
                warm_predicted += 1
                if int(u.get("cached_in", 0)) == 0 and int(est.get("prefix_tokens", 0)) >= int(m["min_cache_tokens"]):
                    warm_false_positive += 1

    print(f"Analyzed {total_calls} call(s) across {len(targets)} trace file(s):")
    if abs_drifts:
        print(f"  Mean signed drift (estimate - actual): ${statistics.mean(signed_drifts):+.6f} / call")
        print(f"  Median absolute drift:                 ${statistics.median(abs_drifts):.6f} / call")
        print(f"  Mean absolute drift:                   ${statistics.mean(abs_drifts):.6f} / call")
    print(
        f"  Warm-cache predictions: {warm_predicted} "
        f"(stale/evicted false positives above min_cache_tokens: {warm_false_positive})"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
