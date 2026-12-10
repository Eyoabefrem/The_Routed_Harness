import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSwitchCost, type PriceTable } from "../src/pricing.ts";

const briefTable: PriceTable = {
  version: "test",
  updated_at: "2026-12-08",
  models: {
    strong: {
      provider: "test",
      model_id: "strong",
      input_per_1m_usd: 5.0,
      output_per_1m_usd: 25.0,
      read_mult: 0.05,
      write_mult: 1.25,
      cache_lifetime_sec: 300,
      min_cache_tokens: 1024,
      source_url: "https://example.com/strong",
      source_date: "2026-12-08",
    },
    cheap: {
      provider: "test",
      model_id: "cheap",
      input_per_1m_usd: 1.0, // 1/5 price of strong
      output_per_1m_usd: 5.0,
      read_mult: 0.05,
      write_mult: 1.25,
      cache_lifetime_sec: 300,
      min_cache_tokens: 1024,
      source_url: "https://example.com/cheap",
      source_date: "2026-12-08",
    },
  },
};

test("brief worked check: 60k warm prefix -> stay 3,000 vs switch 15,000 token-equivalents", () => {
  const res = evaluateSwitchCost({
    prefixTokens: 60_000,
    newInputTokens: 0,
    expectedOutputTokens: 0,
    secondsSinceLastCall: 10,
    cacheMarkedCold: false,
    currentModelKey: "strong",
    targetModelKey: "cheap",
    projectedRemainingCalls: 1,
    priceTable: briefTable,
  });

  assert.equal(res.cacheWarm, true);
  assert.equal(res.stayPrefixTokenEq, 3_000);
  assert.equal(res.switchPrefixTokenEq, 15_000);
  assert.equal(res.beneficial, false);
});

test("cold cache makes switching to cheaper model beneficial even with short horizon", () => {
  const res = evaluateSwitchCost({
    prefixTokens: 60_000,
    newInputTokens: 500,
    expectedOutputTokens: 200,
    secondsSinceLastCall: 400, // past 300s TTL -> cold
    cacheMarkedCold: false,
    currentModelKey: "strong",
    targetModelKey: "cheap",
    projectedRemainingCalls: 3,
    priceTable: briefTable,
  });

  assert.equal(res.cacheWarm, false);
  assert.equal(res.stayPrefixTokenEq, 75_000);
  assert.equal(res.switchPrefixTokenEq, 15_000);
  assert.equal(res.beneficial, true);
});
