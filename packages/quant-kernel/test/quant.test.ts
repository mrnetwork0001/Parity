import assert from "node:assert/strict";
import test from "node:test";
import {
  computeUnitEconomics,
  evaluateDecision,
  scorePoolToxicity,
  type EnsMandate,
  type MarketSnapshot,
  type StrategistProposal,
} from "../dist/index.js";

const baseSnapshot: MarketSnapshot = {
  poolId: "saucerswap-hbar-usdc-v2",
  pair: "HBAR-USDC",
  timestampMs: 1_796_412_000_000,
  saucerSwapPrice: 0.245,
  referencePrice: 0.2448,
  recentLogReturns: [0.001, -0.0012, 0.0008, -0.0006, 0.0011],
  orderFlowImbalance: 0.12,
  poolLiquidityUsd: 250_000,
  positionNotionalUsd: 500,
  positionDeltaRatio: 0.05,
  bonzoCollateralUsd: 500,
  bonzoDebtUsd: 100,
  bonzoBorrowAprBps: 450,
  projected24hFeeAprBps: 4200,
  estimatedGasUsd: 0.002,
  currentTick: 1200,
  currentTickLower: 1300,
  currentTickUpper: 1500,
};

const activeMandate: EnsMandate = {
  ensName: "desk.parity-vault.eth",
  agentId: "1",
  erc8004Registry: "0x0000000000000000000000000000000000008004",
  hederaAccountId: "0.0.123456",
  active: true,
  revoked: false,
  maxLtvBps: 6500,
  maxNotionalUsd: 1000,
  maxSlippageBps: 50,
  minRebalanceEvUsd: 0.01,
  allowedPools: ["saucerswap-hbar-usdc-v2"],
  updatedAtBlock: 7_500_001,
};

const healthyEconomics = computeUnitEconomics([
  {
    id: "rev-1",
    timestampMs: 1_796_411_000_000,
    kind: "REVENUE",
    category: "X402_FEE",
    amountUsd: 0.05,
    counterparty: "0.0.999111",
    txRef: "0.0.123456@1796411000.0",
  },
  {
    id: "cost-1",
    timestampMs: 1_796_411_100_000,
    kind: "COST",
    category: "LLM_INFERENCE",
    amountUsd: 0.005,
    counterparty: "openai",
    txRef: "llm-1",
  },
]);

test("scores toxic regime when cross-venue skew and flow imbalance spike", () => {
  const quote = scorePoolToxicity({
    ...baseSnapshot,
    saucerSwapPrice: 0.252,
    referencePrice: 0.244,
    recentLogReturns: [0.02, -0.025, 0.03, -0.018, 0.022],
    orderFlowImbalance: 0.88,
  });

  assert.equal(quote.regime, "TOXIC");
  assert.ok(quote.toxicityScore >= 65);
  assert.ok(quote.recommendedDynamicFeeBps >= 60);
  assert.equal(quote.recommendedSplitCount, 4);
});

test("halts execution immediately when ENSv2 EAC mandate is revoked", () => {
  const proposal: StrategistProposal = {
    source: "LLM_STRATEGIST",
    action: "REBALANCE_RANGE",
    notionalUsd: 400,
    targetTickLower: 1080,
    targetTickUpper: 1320,
    hedgeDeltaUsd: 0,
    slippageBps: 20,
    confidence: 0.91,
    rationale: "Re-center out-of-range CLMM position",
  };

  const decision = evaluateDecision({
    snapshot: baseSnapshot,
    proposal,
    mandate: { ...activeMandate, revoked: true },
    economics: healthyEconomics,
  });

  assert.equal(decision.approved, false);
  assert.equal(decision.finalAction, "PAUSE_ON_MANDATE");
  assert.equal(decision.overriddenFromProposal, true);
});

test("overrides negative-EV rebalance proposal to HOLD", () => {
  const proposal: StrategistProposal = {
    source: "LLM_STRATEGIST",
    action: "REBALANCE_RANGE",
    notionalUsd: 500,
    targetTickLower: 1100,
    targetTickUpper: 1300,
    hedgeDeltaUsd: 0,
    slippageBps: 20,
    confidence: 0.85,
    rationale: "Aggressive rebalance during tiny fee environment",
  };

  const decision = evaluateDecision({
    snapshot: { ...baseSnapshot, projected24hFeeAprBps: 10, estimatedGasUsd: 0.5 },
    proposal,
    mandate: activeMandate,
    economics: healthyEconomics,
  });

  assert.equal(decision.approved, false);
  assert.equal(decision.finalAction, "HOLD");
  assert.match(decision.overrideReason ?? "", /EV|quant/i);
});

test("excludes builder self-payments and activates conservation pricing when margin drops", () => {
  const eco = computeUnitEconomics([
    {
      id: "self-pay",
      timestampMs: 1,
      kind: "REVENUE",
      category: "X402_FEE",
      amountUsd: 10,
      counterparty: "0.0.123456",
      txRef: "self",
      isBuilderWallet: true,
    },
    {
      id: "ext-rev",
      timestampMs: 2,
      kind: "REVENUE",
      category: "X402_FEE",
      amountUsd: 0.01,
      counterparty: "0.0.888888",
      txRef: "ext",
    },
    {
      id: "llm-cost",
      timestampMs: 3,
      kind: "COST",
      category: "LLM_INFERENCE",
      amountUsd: 0.02,
      counterparty: "openai",
      txRef: "llm",
    },
  ]);

  assert.equal(eco.totalRevenueUsd, 0.01);
  assert.equal(eco.netProfitUsd, -0.01);
  assert.equal(eco.reasoningMode, "QUANT_ONLY_CONSERVATION");
  assert.equal(eco.adaptiveQuoteFeeUsd, 0.015);
});

// ---------------------------------------------------------------------------
// New: volatility annualisation, LVR model, range optimiser
// ---------------------------------------------------------------------------
import {
  buildPrediction,
  conformalMultiplier,
  computeEndpointPricing,
  computeOrderFlowImbalance,
  computeTreasuryState,
  estimateSwapImpact,
  evaluateGuaranteeClaim,
  normalCdf,
  normalInv,
  predictionsDueForScoring,
  rangeConcentration,
  scorePrediction,
  summarizeTrackRecord,
  viewHbarPool,
  type Clearance,
  type MirrorTransactionLike,
  type Prediction,
  type PredictionScore,
} from "../dist/index.js";

test("annualises volatility with the snapshot sampling interval", () => {
  const returns = [0.001, -0.001, 0.001, -0.001, 0.001, -0.001];
  const fiveMin = scorePoolToxicity({ ...baseSnapshot, recentLogReturns: returns, sampleIntervalMs: 300_000 });
  const thirtySec = scorePoolToxicity({ ...baseSnapshot, recentLogReturns: returns, sampleIntervalMs: 30_000 });
  const ratio = thirtySec.ewmaAnnualizedVolPct / fiveMin.ewmaAnnualizedVolPct;
  assert.ok(Math.abs(ratio - Math.sqrt(10)) < 0.01, `expected sqrt(10) scaling, got ${ratio}`);
});

test("normal cdf / inverse are consistent", () => {
  assert.ok(Math.abs(normalCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normalInv(0.9) - 1.2816) < 1e-3);
  assert.ok(Math.abs(normalCdf(normalInv(0.975)) - 0.975) < 1e-6);
});

test("concentration grows as the range narrows", () => {
  assert.ok(rangeConcentration(60) > rangeConcentration(600));
  assert.ok(rangeConcentration(600) > rangeConcentration(6000));
  assert.ok(rangeConcentration(887_272) < 1.01);
});

test("stays out of the pool when fee yield is below sigma^2/8 (LVR dominates)", () => {
  const snapshot: MarketSnapshot = {
    ...baseSnapshot,
    currentTickLower: 1100,
    currentTickUpper: 1300,
    recentLogReturns: Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.02 : -0.02)),
    projected24hFeeAprBps: 500,
    positionDeltaRatio: 0,
  };
  const quote = scorePoolToxicity(snapshot);
  const decision = evaluateDecision({
    snapshot,
    proposal: {
      source: "LLM_STRATEGIST",
      action: "REBALANCE_RANGE",
      notionalUsd: 500,
      targetTickLower: 1000,
      targetTickUpper: 1400,
      hedgeDeltaUsd: 0,
      slippageBps: 20,
      confidence: 0.9,
      rationale: "LLM wants to LP",
    },
    mandate: activeMandate,
    economics: healthyEconomics,
  });
  assert.ok(decision.plan.lpEdgeDailyPct < 0);
  assert.equal(decision.plan.recommendedAction, "HOLD");
  assert.equal(decision.finalAction, "HOLD");
  assert.equal(decision.overriddenFromProposal, true);
  assert.ok(quote.ewmaAnnualizedVolPct > 100);
});

test("recommends a profitable range when fees exceed LVR and position is out of range", () => {
  const snapshot: MarketSnapshot = {
    ...baseSnapshot,
    recentLogReturns: Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.0005 : -0.0005)),
    projected24hFeeAprBps: 4000,
    referencePrice: 0.245,
    orderFlowImbalance: 0.05,
    positionDeltaRatio: 0,
  };
  const plan = evaluateDecision({
    snapshot,
    proposal: {
      source: "QUANT_ONLY_CONSERVATION",
      action: "REBALANCE_RANGE",
      notionalUsd: 500,
      targetTickLower: 1000,
      targetTickUpper: 1400,
      hedgeDeltaUsd: 0,
      slippageBps: 20,
      confidence: 0.9,
      rationale: "quant",
    },
    mandate: activeMandate,
    economics: healthyEconomics,
  });
  assert.ok(plan.plan.lpEdgeDailyPct > 0);
  assert.equal(plan.plan.recommendedAction, "REBALANCE_RANGE");
  assert.equal(plan.finalAction, "REBALANCE_RANGE");
  assert.ok(plan.approved);
  assert.equal(plan.plan.rangeCandidates.length, 7);
});

test("order-flow imbalance is volume weighted and bounded", () => {
  assert.equal(computeOrderFlowImbalance([0.01, 0.01, -0.01], [1, 1, 2]), 0);
  assert.equal(computeOrderFlowImbalance([0.01, 0.02], [5, 5]), 1);
  assert.equal(computeOrderFlowImbalance([], []), 0);
});

// ---------------------------------------------------------------------------
// Track record
// ---------------------------------------------------------------------------

test("prediction band matches stated confidence and scores hits/misses", () => {
  const quote = scorePoolToxicity({ ...baseSnapshot, sampleIntervalMs: 300_000 });
  const p = buildPrediction({
    quote,
    referencePrice: 0.05,
    referenceSource: "kraken",
    decisionProofHash: "ab".repeat(32),
    issuedAtMs: 1_000,
    horizonMs: 3_600_000,
  });
  assert.ok(Math.abs(p.bandBps / p.sigmaHorizonBps - 1.2816) < 0.01);
  const inside = scorePrediction(p, 0.05 * Math.exp((p.bandBps * 0.5) / 10_000), 3_601_000);
  const outside = scorePrediction(p, 0.05 * Math.exp((p.bandBps * 1.5) / 10_000), 3_601_000);
  assert.equal(inside.hit, true);
  assert.equal(outside.hit, false);
  assert.equal(predictionsDueForScoring([p], [], 3_600_999).length, 0);
  assert.equal(predictionsDueForScoring([p], [], 3_601_000).length, 1);
  assert.equal(predictionsDueForScoring([p], [inside], 9_999_999).length, 0);
});

test("with enough scored forecasts the band is sized conformally from realised moves", () => {
  const quote = scorePoolToxicity({ ...baseSnapshot, sampleIntervalMs: 300_000 });
  const args = { quote, referencePrice: 0.05, referenceSource: "kraken", decisionProofHash: "ab".repeat(32), issuedAtMs: 1_000, horizonMs: 3_600_000 };
  const few = buildPrediction({ ...args, pastScores: Array.from({ length: 9 }, () => ({ zScore: 3 }) as PredictionScore) });
  assert.equal(few.calibration?.method, "normal");
  // Twenty past forecasts with |move|/sigma = 0.1, 0.2, ... 2.0: the 80% conformal quantile is the 17th, 1.7.
  const past = Array.from({ length: 20 }, (_, i) => ({ zScore: (i + 1) / 10 }) as PredictionScore);
  const p = buildPrediction({ ...args, pastScores: past });
  assert.deepEqual(p.calibration, { method: "conformal", multiplier: 1.7, samples: 20 });
  assert.ok(Math.abs(p.bandBps / p.sigmaHorizonBps - 1.7) < 0.01);
  assert.equal(conformalMultiplier(past, 0.8), 1.7);
});

test("the decision proof commits to the numbers a quote buyer acts on", () => {
  const quote = scorePoolToxicity(baseSnapshot);
  const decision = evaluateDecision({
    snapshot: baseSnapshot,
    proposal: { source: "QUANT_ONLY_CONSERVATION", action: "HOLD", notionalUsd: 0, targetTickLower: 1100, targetTickUpper: 1300, hedgeDeltaUsd: 0, slippageBps: 20, confidence: 1, rationale: "test" },
    mandate: activeMandate,
    economics: healthyEconomics,
  });
  const payload = JSON.parse(decision.proofPayload!) as { sold: Record<string, unknown> };
  for (const k of ["regime", "recommendedDynamicFeeBps", "maxSafeSlippageBps", "recommendedSplitCount", "recommendedTickHalfWidth"] as const) {
    assert.equal(payload.sold[k], quote[k], k);
  }
});

test("credibility rewards calibration and shrinks toward 50 with few samples", () => {
  const mk = (i: number, hit: boolean): [Prediction, PredictionScore] => {
    const pred = { id: `p${i}`, issuedAtMs: i } as Prediction;
    return [pred, { predictionId: `p${i}`, hit, realizedMoveBps: 10, bandBps: 20, zScore: 0.8, scoredAtMs: i } as PredictionScore];
  };
  const calibrated = Array.from({ length: 100 }, (_, i) => mk(i, i % 5 !== 0));
  const overconfident = Array.from({ length: 100 }, (_, i) => mk(i, i % 2 === 0));
  const few = Array.from({ length: 2 }, (_, i) => mk(i, false));
  const s1 = summarizeTrackRecord(calibrated.map((x) => x[0]), calibrated.map((x) => x[1]));
  const s2 = summarizeTrackRecord(overconfident.map((x) => x[0]), overconfident.map((x) => x[1]));
  const s3 = summarizeTrackRecord(few.map((x) => x[0]), few.map((x) => x[1]));
  assert.equal(s1.hitRatePct, 80);
  assert.ok(s1.credibility > 95);
  assert.ok(s2.credibility < 30);
  assert.ok(s3.credibility > 40 && s3.credibility <= 50);
});

// ---------------------------------------------------------------------------
// Pool math (real SaucerSwap mainnet pool 9 snapshot: USDC token0 / WHBAR token1)
// ---------------------------------------------------------------------------

const mainnetPool = {
  id: 9,
  contractId: "0.0.3964804",
  tokenA: { id: "0.0.456858", symbol: "USDC", decimals: 6 },
  tokenB: { id: "0.0.1456986", symbol: "HBAR", decimals: 8 },
  fee: 1500,
  tickCurrent: 76649,
  liquidity: "394780424949425",
  sqrtRatioX96: "3657713736028631356978378059196",
};

test("derives the HBAR mid price from sqrtRatioX96", () => {
  const view = viewHbarPool(mainnetPool, "0.0.1456986");
  assert.equal(view.hbarIsToken0, false);
  assert.ok(Math.abs(view.midUsdPerHbar - 0.04691) < 0.0001, `mid=${view.midUsdPerHbar}`);
  assert.equal(view.feeBps, 15);
});

test("price impact grows with size and both sides are symmetric-ish", () => {
  const small = estimateSwapImpact(mainnetPool, "0.0.1456986", "SELL_HBAR", 100);
  const large = estimateSwapImpact(mainnetPool, "0.0.1456986", "SELL_HBAR", 1_000_000);
  const buy = estimateSwapImpact(mainnetPool, "0.0.1456986", "BUY_HBAR", 4.69);
  assert.ok(small.priceImpactBps < 0.1);
  assert.ok(large.priceImpactBps > small.priceImpactBps);
  assert.ok(Math.abs(buy.priceImpactBps - small.priceImpactBps) < 0.05);
  assert.equal(small.allInCostBps, Number((15 + small.priceImpactBps).toFixed(2)));
});

// ---------------------------------------------------------------------------
// Slippage guarantee
// ---------------------------------------------------------------------------

const clearance: Clearance = {
  schema: "parity.clearance.v1",
  id: "clr-1",
  issuedAtMs: 1_796_400_000_000,
  expiresAtMs: 1_796_400_600_000,
  payer: "0.0.7777",
  pair: "HBAR-USDC",
  executionNetwork: "hedera:mainnet",
  executionPoolId: "0.0.3964804",
  poolMidPrice: 0.05,
  guaranteedMaxSlippageBps: 40,
  notionalUsd: 5,
  feePaidUsd: 0.025,
  feeAsset: "0.0.456858",
  feeAmountAtomic: "25000",
  paymentTx: "0.0.7777@1796399990.1",
  cleared: true,
  status: "OPEN",
  decisionProofHash: "ff",
};

function swapTx(usdReceivedRaw: number): MirrorTransactionLike[] {
  return [
    {
      transaction_id: "0.0.7777-1796400100-000000000",
      consensus_timestamp: "1796400100.000000001",
      result: "SUCCESS",
      charged_tx_fee: 500_000,
      nonce: 0,
      transfers: [
        { account: "0.0.7777", amount: -100_00000000 - 500_000 },
        { account: "0.0.3949434", amount: 100_00000000 },
      ],
      token_transfers: [{ token_id: "0.0.456858", account: "0.0.7777", amount: usdReceivedRaw }],
    },
  ];
}

test("honors a guarantee when realized slippage is within the bound", () => {
  // sold 100 HBAR for 4.99 USDC at mid 0.05 => 20 bps
  const res = evaluateGuaranteeClaim({
    clearance,
    transactionId: "0.0.7777@1796400100.0",
    transactions: swapTx(4_990_000),
    usdTokenId: "0.0.456858",
    nowMs: 1_796_400_200_000,
  });
  assert.equal(res.status, "HONORED");
  assert.equal(res.fill?.side, "SELL_HBAR");
  assert.ok(Math.abs((res.realizedSlippageBps ?? 0) - 20) < 0.01);
});

test("refunds when realized slippage breaches the guarantee", () => {
  // 4.95 USDC => 100 bps > 40
  const res = evaluateGuaranteeClaim({
    clearance,
    transactionId: "0.0.7777@1796400100.0",
    transactions: swapTx(4_950_000),
    usdTokenId: "0.0.456858",
    nowMs: 1_796_400_200_000,
  });
  assert.equal(res.status, "REFUNDED");
  assert.equal(res.refundAmountUsd, 0.025);
});

test("rejects claims from a different payer or outside the window", () => {
  const wrongPayer = evaluateGuaranteeClaim({
    clearance,
    transactionId: "0.0.9999@1796400100.0",
    transactions: swapTx(4_950_000),
    usdTokenId: "0.0.456858",
    nowMs: 1_796_400_200_000,
  });
  assert.equal(wrongPayer.status, "REJECTED");
  const late = evaluateGuaranteeClaim({
    clearance: { ...clearance, expiresAtMs: 1_796_400_050_000 },
    transactionId: "0.0.7777@1796400100.0",
    transactions: swapTx(4_950_000),
    usdTokenId: "0.0.456858",
    nowMs: 1_796_400_200_000,
  });
  assert.equal(late.status, "REJECTED");
  const reused = evaluateGuaranteeClaim({
    clearance: { ...clearance, status: "REFUNDED" },
    transactionId: "0.0.7777@1796400100.0",
    transactions: swapTx(4_950_000),
    usdTokenId: "0.0.456858",
    nowMs: 1_796_400_200_000,
  });
  assert.equal(reused.status, "REJECTED");
});

// ---------------------------------------------------------------------------
// Pricing & treasury
// ---------------------------------------------------------------------------

test("prices advice higher in toxic regimes and for credible track records", () => {
  const calm = computeEndpointPricing({ economics: healthyEconomics, regime: "CALM" });
  const toxic = computeEndpointPricing({ economics: healthyEconomics, regime: "TOXIC" });
  assert.ok(toxic.pricesUsd["toxicity-quote"] > calm.pricesUsd["toxicity-quote"]);
  assert.ok(calm.pricesUsd["protected-execute"] > calm.pricesUsd["toxicity-quote"]);
  const credible = computeEndpointPricing({
    economics: healthyEconomics,
    regime: "CALM",
    trackRecord: { credibility: 100 } as never,
  });
  assert.ok(credible.pricesUsd["toxicity-quote"] > calm.pricesUsd["toxicity-quote"]);
});

test("treasury drops into survival and shutdown as runway shrinks", () => {
  const now = 1_796_400_000_000;
  const burn = (usd: number) => [
    { id: "c", timestampMs: now - 12 * 3600_000, kind: "COST" as const, category: "HEDERA_GAS" as const, amountUsd: usd, counterparty: "x", txRef: "x" },
  ];
  const healthy = computeTreasuryState({ accountId: "0.0.1", hbarBalance: 1000, usdcBalance: 50, hbarUsd: 0.05, ledger: burn(0.5), nowMs: now, source: "test" });
  const survival = computeTreasuryState({ accountId: "0.0.1", hbarBalance: 10, usdcBalance: 2, hbarUsd: 0.05, ledger: burn(1), nowMs: now, source: "test" });
  const dead = computeTreasuryState({ accountId: "0.0.1", hbarBalance: 1, usdcBalance: 0.1, hbarUsd: 0.05, ledger: burn(1), nowMs: now, source: "test" });
  assert.equal(healthy.mode, "THRIVING");
  assert.equal(survival.mode, "SURVIVAL");
  assert.equal(survival.tradingAllowed, false);
  assert.equal(dead.mode, "SHUTDOWN");
});

test("rebalances a lopsided inventory when LPing has positive edge", () => {
  const snapshot: MarketSnapshot = {
    ...baseSnapshot,
    recentLogReturns: Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.0005 : -0.0005)),
    projected24hFeeAprBps: 4000,
    referencePrice: 0.245,
    orderFlowImbalance: 0.05,
    currentTickLower: 1000,
    currentTickUpper: 1400,
    positionDeltaRatio: 0.9,
  };
  const quote = scorePoolToxicity(snapshot);
  const plan = evaluateDecision({
    snapshot,
    proposal: { source: "QUANT_ONLY_CONSERVATION", action: "REBALANCE_RANGE", notionalUsd: 500, targetTickLower: 1000, targetTickUpper: 1400, hedgeDeltaUsd: 0, slippageBps: 20, confidence: 0.9, rationale: "q" },
    mandate: activeMandate,
    economics: healthyEconomics,
  });
  assert.ok(quote.regime !== "TOXIC");
  assert.equal(plan.plan.recommendedAction, "REBALANCE_RANGE");
  assert.match(plan.plan.rationale, /off 50\/50/);
});
