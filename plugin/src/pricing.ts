/**
 * Pure switch-vs-stay pricing calculator (no I/O).
 * All multipliers, rates, and cache lifetimes come from the passed PriceTable.
 */

export interface ModelPriceEntry {
  provider: string;
  model_id: string;
  input_per_1m_usd: number;
  output_per_1m_usd: number;
  read_mult: number;
  write_mult: number;
  cache_lifetime_sec: number;
  min_cache_tokens: number;
  source_url: string;
  source_date: string;
}

export interface PriceTable {
  version: string;
  updated_at: string;
  models: Record<string, ModelPriceEntry>;
}

export interface SwitchCostInput {
  prefixTokens: number;
  newInputTokens: number;
  expectedOutputTokens: number;
  secondsSinceLastCall: number;
  cacheMarkedCold: boolean;
  currentModelKey: string;
  targetModelKey: string;
  projectedRemainingCalls: number;
  priceTable: PriceTable;
}

export interface SwitchCostResult {
  cacheWarm: boolean;
  stayPrefixTokenEq: number;
  switchPrefixTokenEq: number;
  stayCostUsd: number;
  switchCostUsd: number;
  oneTimeExtraUsd: number;
  perCallSavingUsd: number;
  projectedTotalSavingUsd: number;
  /** Minimum total remaining calls (including the switch call) for net dollar savings > 0, or null if never. */
  breakEvenCalls: number | null;
  beneficial: boolean;
  pricesSource: string;
}

function usdPerToken(per1m: number): number {
  return per1m / 1_000_000;
}

/**
 * Computes whether a cache is still warm given elapsed time and model lifetime,
 * and compares staying on currentModel vs switching to targetModel.
 */
export function evaluateSwitchCost(input: SwitchCostInput): SwitchCostResult {
  const cur = input.priceTable.models[input.currentModelKey];
  const next = input.priceTable.models[input.targetModelKey];
  if (!cur) throw new Error(`Unknown current model in price table: ${input.currentModelKey}`);
  if (!next) throw new Error(`Unknown target model in price table: ${input.targetModelKey}`);

  const cacheWarm =
    !input.cacheMarkedCold &&
    input.prefixTokens >= cur.min_cache_tokens &&
    input.secondsSinceLastCall <= cur.cache_lifetime_sec;

  const sameModel = input.currentModelKey === input.targetModelKey;
  const curMult = cacheWarm ? cur.read_mult : cur.write_mult;

  // Token-equivalents normalized to current model's base input price = 1.0
  const priceRatio = cur.input_per_1m_usd > 0 ? next.input_per_1m_usd / cur.input_per_1m_usd : 1;
  const stayPrefixTokenEq = input.prefixTokens * curMult;
  const switchPrefixTokenEq = sameModel
    ? stayPrefixTokenEq
    : input.prefixTokens * next.write_mult * priceRatio;

  // Dollar costs for the next call
  const stayPrefixUsd = stayPrefixTokenEq * usdPerToken(cur.input_per_1m_usd);
  const stayNewUsd =
    input.newInputTokens * usdPerToken(cur.input_per_1m_usd) +
    input.expectedOutputTokens * usdPerToken(cur.output_per_1m_usd);
  const stayCostUsd = stayPrefixUsd + stayNewUsd;

  const switchPrefixUsd = sameModel
    ? stayPrefixUsd
    : input.prefixTokens * next.write_mult * usdPerToken(next.input_per_1m_usd);
  const switchNewUsd =
    input.newInputTokens * usdPerToken(next.input_per_1m_usd) +
    input.expectedOutputTokens * usdPerToken(next.output_per_1m_usd);
  const switchCostUsd = switchPrefixUsd + switchNewUsd;

  if (sameModel) {
    return {
      cacheWarm,
      stayPrefixTokenEq,
      switchPrefixTokenEq,
      stayCostUsd,
      switchCostUsd: stayCostUsd,
      oneTimeExtraUsd: 0,
      perCallSavingUsd: 0,
      projectedTotalSavingUsd: 0,
      breakEvenCalls: null,
      beneficial: false,
      pricesSource: `${cur.source_url} (${cur.source_date})`,
    };
  }

  // Subsequent warm-cache per-call cost on target vs current
  const steadyStayUsd =
    input.prefixTokens * cur.read_mult * usdPerToken(cur.input_per_1m_usd) + stayNewUsd;
  const steadyNextUsd =
    input.prefixTokens * next.read_mult * usdPerToken(next.input_per_1m_usd) + switchNewUsd;

  const perCallSavingUsd = steadyStayUsd - steadyNextUsd;
  const switchDeltaUsd = switchCostUsd - stayCostUsd;
  const oneTimeExtraUsd = Math.max(0, switchPrefixUsd - stayPrefixUsd);
  const remainingAfterThis = Math.max(0, input.projectedRemainingCalls - 1);
  const projectedTotalSavingUsd = remainingAfterThis * perCallSavingUsd - switchDeltaUsd;

  let breakEvenCalls: number | null = null;
  if (switchDeltaUsd < 0) {
    // Switching is already cheaper on the switch call itself (H* = 1)
    breakEvenCalls = perCallSavingUsd >= 0 ? 1 : null;
  } else if (perCallSavingUsd > 0) {
    // Need (H - 1) * perCallSavingUsd > switchDeltaUsd  =>  H > 1 + switchDeltaUsd / perCallSavingUsd
    const exactAdditional = switchDeltaUsd / perCallSavingUsd;
    breakEvenCalls = 1 + Math.floor(exactAdditional + 1e-12) + 1;
  }

  const beneficial = projectedTotalSavingUsd > 0;

  return {
    cacheWarm,
    stayPrefixTokenEq,
    switchPrefixTokenEq,
    stayCostUsd,
    switchCostUsd,
    oneTimeExtraUsd,
    perCallSavingUsd,
    projectedTotalSavingUsd,
    breakEvenCalls,
    beneficial,
    pricesSource: `${cur.source_url}; ${next.source_url} (${next.source_date})`,
  };
}
