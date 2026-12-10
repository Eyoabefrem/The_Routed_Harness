import type { TraceRecord } from "./trace.ts";
import type { PriceTable } from "./pricing.ts";

export function formatRouteExplanation(records: TraceRecord[], routerDisabled: boolean, pinnedModel?: string): string {
  if (routerDisabled) {
    return `Router is OFF (pinned to ${pinnedModel ?? "current model"}). Run '/route on' to re-enable.`;
  }
  if (records.length === 0) {
    return "No routing decisions recorded yet in this session.";
  }
  const recent = records.slice(-5);
  const lines = recent.map((r) => {
    const sw = r.decision.switched ? "SWITCHED" : "STAYED";
    const floor = r.floor_applied ? " [FLOOR APPLIED]" : "";
    return (
      `Turn ${r.turn} (${r.level}): ${sw} -> ${r.decision.model} (effort=${r.decision.effort})${floor} ` +
      `via rule '${r.rule_fired}'. Stay est=$${r.estimate.stay_cost.toFixed(5)}, ` +
      `Switch est=$${r.estimate.switch_cost.toFixed(5)}, warm=${r.estimate.cache_warm}.`
    );
  });
  return ["Latest routing decisions:", ...lines].join("\n");
}

export function formatTaskReceipt(
  records: TraceRecord[],
  priceTable: PriceTable,
  strongModelKey: string
): string {
  let actualUsd = 0;
  let estStrongUsd = 0;
  const strongPrice = priceTable.models[strongModelKey];

  for (const r of records) {
    const mPrice = priceTable.models[r.decision.model];
    if (mPrice) {
      actualUsd +=
        (r.usage.cached_in * mPrice.read_mult * mPrice.input_per_1m_usd +
          r.usage.uncached_in * mPrice.input_per_1m_usd +
          r.usage.out * mPrice.output_per_1m_usd) /
        1_000_000;
    }
    if (strongPrice) {
      estStrongUsd +=
        (r.usage.cached_in * strongPrice.read_mult * strongPrice.input_per_1m_usd +
          r.usage.uncached_in * strongPrice.input_per_1m_usd +
          r.usage.out * strongPrice.output_per_1m_usd) /
        1_000_000;
    }
  }

  return (
    `Routing Receipt (${records.length} calls): ` +
    `Actual routed cost = $${actualUsd.toFixed(5)} | ` +
    `ESTIMATE if pinned to A (${strongModelKey}) = $${estStrongUsd.toFixed(5)} | ` +
    `ESTIMATE saved = $${(estStrongUsd - actualUsd).toFixed(5)}`
  );
}
