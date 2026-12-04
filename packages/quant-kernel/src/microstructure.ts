import type {
  MarketSnapshot,
  RangeCandidate,
  RebalancePlan,
  ToxicityQuote,
  VolatilityRegime,
} from "./types.js";
import { normalCdf } from "./stats.js";

const MS_PER_YEAR = 365 * 24 * 60 * 60 * 1000;
const DEFAULT_SAMPLE_INTERVAL_MS = 5 * 60 * 1000;
const LN_TICK = Math.log(1.0001);

/** Candidate half-widths (ticks) the range optimiser evaluates; multiples of SaucerSwap's 60-tick spacing. */
export const RANGE_CANDIDATES_TICKS = [60, 120, 240, 480, 960, 1920, 3840] as const;

/** Upper bound on capital-efficiency amplification, to keep ultra-narrow ranges numerically sane. */
const MAX_CONCENTRATION = 400;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function periodsPerYear(sampleIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS): number {
  return MS_PER_YEAR / Math.max(1, sampleIntervalMs);
}

/**
 * Annualised EWMA (RiskMetrics) volatility in percent from periodic log returns.
 * `periodsPerYearValue` MUST match the sampling interval of the returns.
 */
export function computeEwmaVolatilityPct(
  recentLogReturns: readonly number[],
  lambda = 0.94,
  periodsPerYearValue = periodsPerYear()
): number {
  if (recentLogReturns.length === 0) return 25;

  let variance = recentLogReturns[0] ** 2;
  for (let i = 1; i < recentLogReturns.length; i += 1) {
    variance = lambda * variance + (1 - lambda) * recentLogReturns[i] ** 2;
  }

  const annualizedVol = Math.sqrt(Math.max(variance, 1e-12) * periodsPerYearValue);
  return Number((annualizedVol * 100).toFixed(2));
}

export function computeCrossVenueSkewBps(venuePrice: number, referencePrice: number): number {
  if (venuePrice <= 0 || referencePrice <= 0) {
    throw new Error("Prices must be positive to compute cross-venue skew.");
  }
  const diffRatio = Math.abs(venuePrice - referencePrice) / referencePrice;
  return Number((diffRatio * 10_000).toFixed(2));
}

/**
 * Volume-weighted tick-rule order-flow imbalance in [-1, 1]:
 * sum(sign(r_i) * v_i) / sum(v_i). Values near +/-1 mean one-sided flow.
 */
export function computeOrderFlowImbalance(
  logReturns: readonly number[],
  volumes: readonly number[]
): number {
  const n = Math.min(logReturns.length, volumes.length);
  let signed = 0;
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const v = Math.max(0, volumes[i]);
    signed += Math.sign(logReturns[i]) * v;
    total += v;
  }
  if (total <= 0) return 0;
  return Number(clamp(signed / total, -1, 1).toFixed(4));
}

export function classifyVolatilityRegime(toxicityScore: number): VolatilityRegime {
  if (toxicityScore >= 65) return "TOXIC";
  if (toxicityScore >= 35) return "ELEVATED";
  return "CALM";
}

/**
 * Capital-efficiency amplification of a symmetric concentrated range [P/r, P*r] (r = 1.0001^w)
 * versus a full-range position of the same value: 1 / (1 - r^-1/2).
 */
export function rangeConcentration(halfWidthTicks: number): number {
  if (halfWidthTicks <= 0) return MAX_CONCENTRATION;
  const r = Math.exp(halfWidthTicks * LN_TICK);
  return clamp(1 / (1 - r ** -0.5), 1, MAX_CONCENTRATION);
}

/** Probability that a driftless log-price stays within +/- w ticks over `days`. */
export function probabilityInRange(halfWidthTicks: number, sigmaAnnual: number, days = 1): number {
  const sigma = sigmaAnnual * Math.sqrt(days / 365);
  if (sigma <= 0) return 1;
  const z = (halfWidthTicks * LN_TICK) / sigma;
  return clamp(2 * normalCdf(z) - 1, 0, 1);
}

function sigmaAnnualFromSnapshot(snapshot: MarketSnapshot): number {
  return (
    computeEwmaVolatilityPct(
      snapshot.recentLogReturns,
      0.94,
      periodsPerYear(snapshot.sampleIntervalMs)
    ) / 100
  );
}

/**
 * Scores pool toxicity (0-100) from EWMA volatility, SaucerSwap-vs-reference divergence and
 * signed order-flow imbalance, and estimates 24h LVR for the *current* position.
 */
export function scorePoolToxicity(snapshot: MarketSnapshot): ToxicityQuote {
  const sigmaAnnual = sigmaAnnualFromSnapshot(snapshot);
  const ewmaAnnualizedVolPct = Number((sigmaAnnual * 100).toFixed(2));
  const crossVenueSkewBps = computeCrossVenueSkewBps(
    snapshot.saucerSwapPrice,
    snapshot.referencePrice
  );

  const volComponent = clamp((ewmaAnnualizedVolPct / 150) * 40, 0, 40);
  const skewComponent = clamp((crossVenueSkewBps / 80) * 35, 0, 35);
  const flowComponent = clamp(Math.abs(snapshot.orderFlowImbalance) * 25, 0, 25);

  const toxicityScore = Number(
    clamp(volComponent + skewComponent + flowComponent, 0, 100).toFixed(2)
  );
  const regime = classifyVolatilityRegime(toxicityScore);

  // Mirrors the Uniswap v4 LVR-Shield hook curve: 500 + score*95 (hundredths of a bip) = 5..100 bps.
  const recommendedDynamicFeeBps = Math.round(clamp(5 + (toxicityScore / 100) * 95, 5, 100));
  const maxSafeSlippageBps = Math.round(clamp(15 + toxicityScore * 0.45, 15, 75));
  const recommendedSplitCount = toxicityScore >= 65 ? 4 : toxicityScore >= 35 ? 2 : 1;

  const ranges = evaluateRangeCandidates(snapshot, sigmaAnnual, maxSafeSlippageBps);
  const best = ranges.reduce((a, b) => (b.netEvUsd > a.netEvUsd ? b : a));

  const currentHalfWidth = Math.max(
    1,
    Math.round((snapshot.currentTickUpper - snapshot.currentTickLower) / 2)
  );
  const estimated24hLvrUsd = estimatePositionLvrUsd(
    snapshot,
    sigmaAnnual,
    currentHalfWidth,
    crossVenueSkewBps
  );

  return {
    pair: snapshot.pair,
    poolId: snapshot.poolId,
    timestampMs: snapshot.timestampMs,
    ewmaAnnualizedVolPct,
    crossVenueSkewBps,
    toxicityScore,
    regime,
    recommendedDynamicFeeBps,
    recommendedTickHalfWidth: best.halfWidthTicks,
    maxSafeSlippageBps,
    recommendedSplitCount,
    estimated24hLvrUsd,
  };
}

/**
 * Milionis et al. (2022): instantaneous LVR of a CPMM is sigma^2/8 of pool value per unit time.
 * A concentrated position earns (and loses) that rate amplified by its concentration while in range.
 * A standing cross-venue mispricing of d (log) is additionally arbitraged away at ~ d^2/8 * V * conc.
 */
export function estimatePositionLvrUsd(
  snapshot: MarketSnapshot,
  sigmaAnnual: number,
  halfWidthTicks: number,
  crossVenueSkewBps: number
): number {
  const inRange =
    snapshot.currentTick > snapshot.currentTickLower &&
    snapshot.currentTick < snapshot.currentTickUpper;
  if (!inRange) return 0;
  const notional = Math.max(snapshot.positionNotionalUsd, 0);
  const conc = rangeConcentration(halfWidthTicks);
  const pIn = probabilityInRange(halfWidthTicks, sigmaAnnual);
  const streaming = ((sigmaAnnual ** 2) / 365 / 8) * notional * conc * pIn;
  const skew = crossVenueSkewBps / 10_000;
  const immediate = ((skew ** 2) / 8) * notional * conc;
  return Number((streaming + immediate).toFixed(4));
}

export function evaluateRangeCandidates(
  snapshot: MarketSnapshot,
  sigmaAnnual: number,
  slippageBps: number
): RangeCandidate[] {
  const notional = Math.max(snapshot.positionNotionalUsd, 0);
  const feeDaily = snapshot.projected24hFeeAprBps / 10_000 / 365;
  const lvrDaily = (sigmaAnnual ** 2) / 365 / 8;
  // Re-centring a range swaps ~half the inventory.
  const rebalanceCostUsd = snapshot.estimatedGasUsd + notional * 0.5 * (slippageBps / 10_000);

  return RANGE_CANDIDATES_TICKS.map((w) => {
    const concentration = rangeConcentration(w);
    const probInRange24h = probabilityInRange(w, sigmaAnnual);
    const feeUsd = notional * feeDaily * concentration * probInRange24h;
    const lvrUsd = notional * lvrDaily * concentration * probInRange24h;
    const churnCostUsd = (1 - probInRange24h) * rebalanceCostUsd;
    return {
      halfWidthTicks: w,
      concentration: Number(concentration.toFixed(2)),
      probInRange24h: Number(probInRange24h.toFixed(4)),
      feeUsd: Number(feeUsd.toFixed(4)),
      lvrUsd: Number(lvrUsd.toFixed(4)),
      churnCostUsd: Number(churnCostUsd.toFixed(4)),
      netEvUsd: Number((feeUsd - lvrUsd - churnCostUsd).toFixed(4)),
    };
  });
}

/**
 * Turns a toxicity quote into an action:
 *  - LP edge (fee yield - sigma^2/8) <= 0  -> stay out of the pool (HOLD), hedge inventory if delta is large.
 *  - out of range or a materially better width exists -> REBALANCE_RANGE to the EV-maximising width.
 *  - large inventory delta in a toxic regime -> DELTA_HEDGE via spot swap back to 50/50.
 */
export function buildRebalancePlan(snapshot: MarketSnapshot, quote: ToxicityQuote): RebalancePlan {
  const sigmaAnnual = quote.ewmaAnnualizedVolPct / 100;
  const sigmaDaily = sigmaAnnual / Math.sqrt(365);
  const notional = Math.max(snapshot.positionNotionalUsd, 0);
  const ranges = evaluateRangeCandidates(snapshot, sigmaAnnual, quote.maxSafeSlippageBps);
  const best = ranges.reduce((a, b) => (b.netEvUsd > a.netEvUsd ? b : a));

  const tickLower = snapshot.currentTick - best.halfWidthTicks;
  const tickUpper = snapshot.currentTick + best.halfWidthTicks;

  const outOfRange =
    snapshot.currentTick <= snapshot.currentTickLower ||
    snapshot.currentTick >= snapshot.currentTickUpper;
  const currentHalfWidth = Math.max(
    1,
    Math.round((snapshot.currentTickUpper - snapshot.currentTickLower) / 2)
  );
  // The desk can only earn LP fees with inventory near the range's required 50/50 value split;
  // a lopsided inventory earns nothing until it is rebalanced.
  const inventoryReady = Math.abs(snapshot.positionDeltaRatio) < 0.12;
  const current = outOfRange || !inventoryReady
    ? { netEvUsd: 0, feeUsd: 0 }
    : ranges.reduce((a, b) =>
        Math.abs(b.halfWidthTicks - currentHalfWidth) < Math.abs(a.halfWidthTicks - currentHalfWidth) ? b : a
      );

  const feeDaily = snapshot.projected24hFeeAprBps / 10_000 / 365;
  const lvrDaily = (sigmaAnnual ** 2) / 365 / 8;
  const lpEdgeDailyPct = Number(((feeDaily - lvrDaily) * 100).toFixed(6));

  const swapFraction = outOfRange ? 0.5 : 0.25;
  const swapFrictionUsd = notional * swapFraction * (quote.maxSafeSlippageBps / 10_000);
  const estimatedFrictionUsd = Number((snapshot.estimatedGasUsd + swapFrictionUsd).toFixed(4));

  // Inventory delta: swap half the imbalance to return to 50/50 (negative = sell HBAR).
  const netDeltaUsd = notional * snapshot.positionDeltaRatio;
  const hedgeSwapUsd = netDeltaUsd / 2;
  const needsDeltaHedge = Math.abs(snapshot.positionDeltaRatio) >= 0.12;
  // Value of hedging = 1-day 95% VaR removed, charged at a 50% risk-aversion weight.
  const hedgeValueUsd = Math.abs(hedgeSwapUsd) * sigmaDaily * 1.645 * 0.5;
  const hedgeFrictionUsd =
    snapshot.estimatedGasUsd + Math.abs(hedgeSwapUsd) * (quote.maxSafeSlippageBps / 10_000);

  let recommendedAction: RebalancePlan["recommendedAction"] = "HOLD";
  let expectedNetEvUsd = 0;
  let rationale: string;

  if (needsDeltaHedge && (quote.regime === "TOXIC" || lpEdgeDailyPct <= 0) && hedgeValueUsd > hedgeFrictionUsd) {
    recommendedAction = "DELTA_HEDGE";
    expectedNetEvUsd = Number((hedgeValueUsd - hedgeFrictionUsd).toFixed(4));
    rationale = `Inventory delta ${(snapshot.positionDeltaRatio * 100).toFixed(1)}% in ${quote.regime} regime; swapping $${Math.abs(hedgeSwapUsd).toFixed(2)} removes $${hedgeValueUsd.toFixed(4)} risk-weighted VaR for $${hedgeFrictionUsd.toFixed(4)} friction.`;
  } else if (lpEdgeDailyPct <= 0) {
    expectedNetEvUsd = 0;
    rationale = `Fee yield ${(feeDaily * 100).toFixed(4)}%/day < LVR ${(lvrDaily * 100).toFixed(4)}%/day (sigma ${quote.ewmaAnnualizedVolPct}%): providing liquidity loses to arbitrageurs, stay out.`;
  } else {
    const improvement = best.netEvUsd - current.netEvUsd;
    expectedNetEvUsd = Number((improvement - estimatedFrictionUsd).toFixed(4));
    if ((outOfRange || !inventoryReady || quote.regime !== "TOXIC") && expectedNetEvUsd > 0) {
      recommendedAction = "REBALANCE_RANGE";
      rationale = `${outOfRange ? "Position out of range; " : ""}${!inventoryReady ? `inventory ${(snapshot.positionDeltaRatio * 100).toFixed(0)}% off 50/50; ` : ""}+/-${best.halfWidthTicks} ticks maximises 24h EV ($${best.netEvUsd.toFixed(4)} vs $${current.netEvUsd.toFixed(4)} now) net of $${estimatedFrictionUsd.toFixed(4)} friction.`;
    } else {
      rationale = `Best width +/-${best.halfWidthTicks} improves EV by $${improvement.toFixed(4)}, below $${estimatedFrictionUsd.toFixed(4)} friction${quote.regime === "TOXIC" ? " (toxic regime)" : ""}; hold.`;
    }
  }

  return {
    recommendedAction,
    tickLower,
    tickUpper,
    hedgeDeltaUsd: needsDeltaHedge ? Number((-hedgeSwapUsd).toFixed(2)) : 0,
    projected24hFeeUsd: best.feeUsd,
    estimatedFrictionUsd,
    estimatedLvrUsd: quote.estimated24hLvrUsd,
    expectedNetEvUsd,
    lpEdgeDailyPct,
    rangeCandidates: ranges,
    rationale,
  };
}
