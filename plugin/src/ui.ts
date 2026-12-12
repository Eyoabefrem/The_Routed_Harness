import type { TraceRecord } from "./trace.ts";
import type { ModelPriceEntry, PriceTable } from "./pricing.ts";

function resolveModelPrice(modelKey: string, priceTable: PriceTable): ModelPriceEntry | undefined {
  if (priceTable.models[modelKey]) return priceTable.models[modelKey];
  for (const [k, v] of Object.entries(priceTable.models)) {
    if (modelKey.endsWith(`/${v.model_id}`) || modelKey === v.model_id || k.endsWith(`/${modelKey}`)) {
      return v;
    }
  }
  return undefined;
}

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
    const totIn = r.usage.cached_in + r.usage.uncached_in;
    const hitPct = totIn > 0 ? ((r.usage.cached_in / totIn) * 100).toFixed(1) : "0.0";
    return (
      `Turn ${r.turn} (${r.level}): ${sw} -> ${r.served_model || r.decision.model} (effort=${r.decision.effort})${floor} ` +
      `via rule '${r.rule_fired}'. Stay est=$${r.estimate.stay_cost.toFixed(5)}, ` +
      `Switch est=$${r.estimate.switch_cost.toFixed(5)}, warm=${r.estimate.cache_warm}, cache_hit=${hitPct}%.`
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
  let totalCachedIn = 0;
  let totalUncachedIn = 0;
  let totalOut = 0;
  let switches = 0;

  const strongPrice = resolveModelPrice(strongModelKey, priceTable);
  const byModel = new Map<
    string,
    { calls: number; costUsd: number; cachedIn: number; uncachedIn: number; out: number; efforts: Record<string, number> }
  >();

  for (const r of records) {
    if (r.decision.switched) switches += 1;
    const servedKey = r.served_model && !r.served_model.startsWith("unknown/") ? r.served_model : r.decision.model;
    const mPrice = resolveModelPrice(servedKey, priceTable);

    const cIn = r.usage.cached_in;
    const uIn = r.usage.uncached_in;
    const out = r.usage.out;
    totalCachedIn += cIn;
    totalUncachedIn += uIn;
    totalOut += out;

    let callUsd = 0;
    if (mPrice) {
      callUsd =
        (cIn * mPrice.read_mult * mPrice.input_per_1m_usd +
          uIn * mPrice.input_per_1m_usd +
          out * mPrice.output_per_1m_usd) /
        1_000_000;
      actualUsd += callUsd;
    }
    if (strongPrice) {
      estStrongUsd +=
        (cIn * strongPrice.read_mult * strongPrice.input_per_1m_usd +
          uIn * strongPrice.input_per_1m_usd +
          out * strongPrice.output_per_1m_usd) /
        1_000_000;
    }

    const bucket = byModel.get(servedKey) ?? {
      calls: 0,
      costUsd: 0,
      cachedIn: 0,
      uncachedIn: 0,
      out: 0,
      efforts: {},
    };
    bucket.calls += 1;
    bucket.costUsd += callUsd;
    bucket.cachedIn += cIn;
    bucket.uncachedIn += uIn;
    bucket.out += out;
    const eff = r.decision.effort || "medium";
    bucket.efforts[eff] = (bucket.efforts[eff] ?? 0) + 1;
    byModel.set(servedKey, bucket);
  }

  const totalIn = totalCachedIn + totalUncachedIn;
  const cacheHitPct = totalIn > 0 ? ((totalCachedIn / totalIn) * 100).toFixed(1) : "0.0";

  const mixParts = [...byModel.entries()]
    .sort((a, b) => b[1].calls - a[1].calls)
    .map(([mKey, b]) => {
      const sharePct = records.length > 0 ? ((b.calls / records.length) * 100).toFixed(1) : "0.0";
      const effSummary = Object.entries(b.efforts)
        .map(([e, cnt]) => `${e}=${cnt}`)
        .join(",");
      const mTotIn = b.cachedIn + b.uncachedIn;
      const mHitPct = mTotIn > 0 ? ((b.cachedIn / mTotIn) * 100).toFixed(1) : "0.0";
      return `${mKey}: ${b.calls}/${records.length} calls (${sharePct}%, effort: ${effSummary}, cache_hit=${mHitPct}%, cost=$${b.costUsd.toFixed(5)})`;
    });
  const mixSummary = mixParts.length > 0 ? mixParts.join("; ") : "none (0 calls)";

  return [
    `Routing Receipt (${records.length} call(s), ${switches} switch(es)):`,
    `  Costs: Actual routed cost = $${actualUsd.toFixed(5)} | ESTIMATE if pinned to A (${strongModelKey}) = $${estStrongUsd.toFixed(5)} | ESTIMATE saved = $${(estStrongUsd - actualUsd).toFixed(5)}`,
    `  Cache hit rate: ${cacheHitPct}% (${totalCachedIn} cached / ${totalIn} total input tokens; ${totalOut} output tokens)`,
    `  Model mix: ${mixSummary}`,
  ].join("\n");
}
