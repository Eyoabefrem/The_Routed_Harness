"""Summarize tuning/runs/{A,B,rules,llm} and apply the pre-registered D8 selection rule."""

from __future__ import annotations

from pathlib import Path
from make_results import collect_config_stats, load_prices

TUNING_IDS = {
    "100phlecs__tailwind_formatter-22",
    "100phlecs__tailwind_formatter-64",
    "0b01001001__spectree-64",
}


def main() -> int:
    prices = load_prices(Path("policy/prices.json"))
    runs_dir = Path("tuning/runs")
    configs = ("A", "B", "rules", "llm")
    rows = {
        c: collect_config_stats(c, runs_dir, Path("tuning/traces_unused"), prices, TUNING_IDS)
        for c in configs
    }

    print("| Config | Completed | Passed / 3 | Total Cost (USD) | Cost / Passed (USD) | Switches |")
    print("| :--- | :---: | :---: | :---: | :---: | :---: |")
    for c in configs:
        r = rows[c]
        cpp = f"${r['cost_per_passed_usd']:.4f}" if r["cost_per_passed_usd"] is not None else "N/A"
        print(
            f"| {c} | {r['completed_tasks']} | {r['passed_tasks']} / 3 | "
            f"${r['total_usd']:.4f} | {cpp} | {r['switches']} |"
        )

    rr = rows["rules"]
    rl = rows["llm"]
    # D8 rule: lower cost per passed task at no worse pass rate; ties go to simpler engine (rules)
    if rl["passed_tasks"] > rr["passed_tasks"]:
        winner = "llm"
    elif rr["passed_tasks"] > rl["passed_tasks"]:
        winner = "rules"
    else:
        c_rules = rr["cost_per_passed_usd"] if rr["cost_per_passed_usd"] is not None else rr["total_usd"]
        c_llm = rl["cost_per_passed_usd"] if rl["cost_per_passed_usd"] is not None else rl["total_usd"]
        winner = "llm" if (c_llm + 1e-9 < c_rules) else "rules"

    print(f"\nPre-registered D8 winner: {winner}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
