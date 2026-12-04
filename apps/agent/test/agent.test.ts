import assert from "node:assert/strict";
import test from "node:test";
import type { EnsMandate, MarketSnapshot } from "@parity/quant-kernel";
import { loadAgentConfig } from "../dist/config.js";
import { ParityHederaExecutor, sizeRebalanceTrade } from "../dist/executor.js";
import { createMemory, runAgentCycle } from "../dist/index.js";

const pool = {
  id: 9,
  contractId: "0.0.3964804",
  tokenA: { id: "0.0.456858", symbol: "USDC", decimals: 6 },
  tokenB: { id: "0.0.1456986", symbol: "HBAR", decimals: 8 },
  fee: 1500,
  tickCurrent: 76649,
  liquidity: "394780424949425",
  sqrtRatioX96: "3657713736028631356978378059196",
};

const mandate: EnsMandate = {
  ensName: "desk.parity.eth",
  agentId: "1",
  erc8004Registry: "0x8004",
  hederaAccountId: "0.0.100000",
  active: true,
  revoked: false,
  maxLtvBps: 6500,
  maxNotionalUsd: 20,
  maxSlippageBps: 60,
  minRebalanceEvUsd: 0.01,
  allowedPools: ["saucerswap-hbar-usdc-v2"],
  updatedAtBlock: 1,
};

function snapshot(overrides: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    poolId: "saucerswap-hbar-usdc-v2",
    pair: "HBAR-USDC",
    timestampMs: 1_796_400_000_000,
    saucerSwapPrice: 0.04691,
    referencePrice: 0.0469,
    referenceSource: "median(kraken,coingecko)",
    recentLogReturns: Array.from({ length: 100 }, (_, i) => (i % 2 ? 0.0006 : -0.0006)),
    sampleIntervalMs: 300_000,
    orderFlowImbalance: 0.05,
    poolLiquidityUsd: 2_800_000,
    positionNotionalUsd: 100,
    positionDeltaRatio: 0.9,
    bonzoCollateralUsd: 0,
    bonzoDebtUsd: 0,
    bonzoBorrowAprBps: 0,
    projected24hFeeAprBps: 3900,
    estimatedGasUsd: 0.05,
    currentTick: 76649,
    currentTickLower: 76169,
    currentTickUpper: 77129,
    provenance: { test: "fixture" },
    ...overrides,
  };
}

function deps(snap: MarketSnapshot, m: EnsMandate = mandate, clock = { t: 1_796_400_000_000 }) {
  const published: Array<[number, boolean]> = [];
  return {
    published,
    clock,
    deps: {
      now: () => clock.t,
      collect: async () => ({
        snapshot: snap,
        pool,
        inventory: { hbar: 2000, usd: 5, source: "fixture" },
        referencePrice: snap.referencePrice,
        referenceSource: "fixture",
        warnings: [],
      }),
      readMandate: async () => ({ mandate: m, source: "mainnet-live", profile: { description: "test" } }),
      hook: {
        enabled: true,
        maybePublish: async (score: number, paused: boolean) => {
          published.push([score, paused]);
          return { status: "published" as const, reason: "test" };
        },
      },
    },
  };
}

function offlineConfig() {
  return loadAgentConfig({
    HEDERA_NETWORK: "mainnet",
    X402_GATEWAY_URL: "http://127.0.0.1:9", // nothing listens: push fails quietly
    PREDICTION_INTERVAL_MS: "0",
    PREDICTION_HORIZON_MS: "60000",
  });
}

test("a full cycle decides, prepares a trade, commits a forecast and drives the hook (offline)", async () => {
  const config = offlineConfig();
  const executor = new ParityHederaExecutor(config);
  const memory = createMemory();
  const d = deps(snapshot());
  const res = await runAgentCycle(config, executor, memory, d.deps);

  assert.equal(res.ensSource, "mainnet-live");
  assert.equal(res.decision.decisionProofHash.length, 64);
  assert.equal(res.decision.finalAction, "REBALANCE_RANGE", res.decision.overrideReason ?? res.decision.plan.rationale);
  assert.match(res.executionDetail, /Prepared SELL_HBAR/); // dry run without keys
  assert.ok(res.newPrediction, "commits a forecast");
  assert.equal(d.published.length, 1);
  assert.equal(d.published[0][1], false);
  assert.equal(res.treasury?.mode, "THRIVING");

  // After the horizon, the next cycle scores the forecast.
  d.clock.t += 61_000;
  const res2 = await runAgentCycle(config, executor, memory, d.deps);
  assert.equal(res2.newScores.length, 1);
  assert.equal(memory.scores.length, 1);
});

test("a revoked ENS mandate pauses the desk and the hook", async () => {
  const config = offlineConfig();
  const executor = new ParityHederaExecutor(config);
  const d = deps(snapshot(), { ...mandate, revoked: true, active: false });
  const res = await runAgentCycle(config, executor, createMemory(), d.deps);
  assert.equal(res.decision.finalAction, "PAUSE_ON_MANDATE");
  assert.equal(d.published[0][1], true, "hook paused");
});

test("sizes trades toward 50/50, capped by mandate and fee reserve, skipping dust", () => {
  const cfg = { maxTradeUsd: 5, minTradeUsd: 0.5, hbarFeeReserve: 5 };
  const sell = sizeRebalanceTrade({ hbar: 2000, usd: 5, source: "t" }, 0.05, mandate, cfg);
  assert.ok(!("skip" in sell));
  if (!("skip" in sell)) {
    assert.equal(sell.side, "SELL_HBAR");
    assert.equal(sell.notionalUsd, 5);
    assert.equal(sell.amountIn, 100);
  }
  const buy = sizeRebalanceTrade({ hbar: 10, usd: 50, source: "t" }, 0.05, mandate, cfg);
  assert.ok(!("skip" in buy) && buy.side === "BUY_HBAR");
  const dust = sizeRebalanceTrade({ hbar: 100, usd: 5, source: "t" }, 0.05, mandate, cfg);
  assert.ok("skip" in dust);
  const reserve = sizeRebalanceTrade({ hbar: 6, usd: 0, source: "t" }, 0.05, mandate, cfg);
  assert.ok("skip" in reserve, "never sells into the HBAR fee reserve");
});
