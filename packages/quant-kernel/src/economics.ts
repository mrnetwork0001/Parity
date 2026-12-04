import { clamp } from "./microstructure.js";
import type {
  EndpointPricing,
  LedgerCategory,
  LedgerEntry,
  PaidEndpoint,
  ReasoningMode,
  SurvivalMode,
  TreasuryState,
  TrackRecordSummary,
  UnitEconomicsSnapshot,
  VolatilityRegime,
} from "./types.js";

/**
 * Aggregates unit economics. Revenue from builder-owned wallets is excluded (Hedera prize rule),
 * guarantee refunds are a cost, and conservation mode kicks in when margin tightens.
 */
export function computeUnitEconomics(
  entries: readonly LedgerEntry[],
  baseQuoteFeeUsd = 0.01
): UnitEconomicsSnapshot {
  let externalX402RevenueUsd = 0;
  let lpYieldRevenueUsd = 0;
  let totalCostUsd = 0;
  let onChainCostUsd = 0;
  let excludedBuilderRevenueUsd = 0;
  const payers = new Set<string>();
  const costByCategory: Partial<Record<LedgerCategory, number>> = {};

  for (const entry of entries) {
    if (entry.kind === "REVENUE") {
      if (entry.isBuilderWallet) {
        excludedBuilderRevenueUsd += entry.amountUsd;
        continue;
      }
      if (entry.category === "X402_FEE") {
        externalX402RevenueUsd += entry.amountUsd;
        payers.add(entry.counterparty);
      } else {
        lpYieldRevenueUsd += entry.amountUsd;
      }
    } else {
      totalCostUsd += entry.amountUsd;
      if (entry.onChain) onChainCostUsd += entry.amountUsd;
      costByCategory[entry.category] = Number(
        ((costByCategory[entry.category] ?? 0) + entry.amountUsd).toFixed(6)
      );
    }
  }

  const totalRevenueUsd = Number((externalX402RevenueUsd + lpYieldRevenueUsd).toFixed(6));
  const roundedCost = Number(totalCostUsd.toFixed(6));
  const netProfitUsd = Number((totalRevenueUsd - roundedCost).toFixed(6));
  const operatingMarginPct =
    totalRevenueUsd > 0
      ? Number(((netProfitUsd / totalRevenueUsd) * 100).toFixed(2))
      : roundedCost > 0
        ? -100
        : 0;

  const isConstrained = netProfitUsd < 0 || operatingMarginPct < 15;
  const reasoningMode: ReasoningMode =
    entries.length > 0 && isConstrained ? "QUANT_ONLY_CONSERVATION" : "LLM_STRATEGIST";

  const adaptiveQuoteFeeUsd =
    entries.length > 0 && isConstrained
      ? Number((baseQuoteFeeUsd * 1.5).toFixed(4))
      : Number(baseQuoteFeeUsd.toFixed(4));

  return {
    totalRevenueUsd,
    externalX402RevenueUsd: Number(externalX402RevenueUsd.toFixed(6)),
    lpYieldRevenueUsd: Number(lpYieldRevenueUsd.toFixed(6)),
    totalCostUsd: roundedCost,
    onChainCostUsd: Number(onChainCostUsd.toFixed(6)),
    netProfitUsd,
    operatingMarginPct,
    reasoningMode,
    adaptiveQuoteFeeUsd,
    entryCount: entries.length,
    excludedBuilderRevenueUsd: Number(excludedBuilderRevenueUsd.toFixed(6)),
    uniqueExternalPayers: payers.size,
    costByCategory,
  };
}

const ENDPOINT_WEIGHTS: Record<PaidEndpoint, number> = {
  "toxicity-quote": 1,
  "rebalance-plan": 2,
  "protected-execute": 2.5,
};

const RISK_MULTIPLIER: Record<VolatilityRegime, number> = {
  CALM: 1,
  ELEVATED: 1.5,
  TOXIC: 2.5,
};

const SURVIVAL_MULTIPLIER: Record<SurvivalMode, number> = {
  THRIVING: 1,
  CONSERVING: 1.1,
  SURVIVAL: 1.25,
  SHUTDOWN: 1.25,
};

/**
 * Value-based x402 pricing: advice costs more when it is worth more (toxic markets), when the
 * desk's margin is thin, when its runway is short, and when its on-chain track record is better.
 */
export function computeEndpointPricing(input: {
  economics: UnitEconomicsSnapshot;
  regime: VolatilityRegime;
  survivalMode?: SurvivalMode;
  trackRecord?: TrackRecordSummary;
  baseUsd?: number;
}): EndpointPricing {
  const baseUsd = input.baseUsd ?? 0.01;
  const marginMultiplier = input.economics.reasoningMode === "QUANT_ONLY_CONSERVATION" && input.economics.entryCount > 0 ? 1.5 : 1;
  const riskMultiplier = RISK_MULTIPLIER[input.regime];
  const survivalMultiplier = SURVIVAL_MULTIPLIER[input.survivalMode ?? "THRIVING"];
  const credibility = input.trackRecord?.credibility ?? 50;
  const credibilityMultiplier = 0.8 + 0.4 * clamp(credibility, 0, 100) / 100;
  const unit = baseUsd * marginMultiplier * riskMultiplier * survivalMultiplier * credibilityMultiplier;

  const pricesUsd = Object.fromEntries(
    (Object.keys(ENDPOINT_WEIGHTS) as PaidEndpoint[]).map((k) => [
      k,
      Math.max(0.001, Number((unit * ENDPOINT_WEIGHTS[k]).toFixed(4))),
    ])
  ) as Record<PaidEndpoint, number>;

  return {
    baseUsd,
    marginMultiplier,
    riskMultiplier,
    survivalMultiplier,
    pricesUsd,
    rationale: `base $${baseUsd} x margin ${marginMultiplier} x risk(${input.regime}) ${riskMultiplier} x survival ${survivalMultiplier} x credibility(${credibility}) ${credibilityMultiplier.toFixed(2)}`,
  };
}

export interface TreasuryInput {
  accountId: string;
  hbarBalance: number;
  usdcBalance: number;
  hbarUsd: number;
  ledger: readonly LedgerEntry[];
  nowMs: number;
  source: string;
  /** Below this USD balance the agent stops spending entirely. */
  shutdownFloorUsd?: number;
  survivalRunwayDays?: number;
  conservingRunwayDays?: number;
}

/**
 * Turns on-chain balances + the ledger into a runway and an operating mode, so the agent can
 * keep itself alive without being topped up: it slows down, stops paying for an LLM, stops trading,
 * and finally shuts spending down while continuing to sell quotes.
 */
export function computeTreasuryState(input: TreasuryInput): TreasuryState {
  const totalUsd = input.hbarBalance * input.hbarUsd + input.usdcBalance;
  const windowMs = 24 * 60 * 60 * 1000;
  const recent = input.ledger.filter((e) => e.timestampMs >= input.nowMs - windowMs);
  const first = recent.length ? Math.min(...recent.map((e) => e.timestampMs)) : input.nowMs;
  // Extrapolate from at least one hour of observations to avoid wild early estimates.
  const observedDays = Math.max(input.nowMs - first, 60 * 60 * 1000) / windowMs;
  const cost = recent.filter((e) => e.kind === "COST").reduce((s, e) => s + e.amountUsd, 0);
  const revenue = recent
    .filter((e) => e.kind === "REVENUE" && !e.isBuilderWallet)
    .reduce((s, e) => s + e.amountUsd, 0);
  const burnRateUsdPerDay = cost / observedDays;
  const revenueRateUsdPerDay = revenue / observedDays;
  const netBurn = burnRateUsdPerDay - revenueRateUsdPerDay;
  const runwayDays = netBurn > 1e-9 ? totalUsd / netBurn : null;

  const floor = input.shutdownFloorUsd ?? 1;
  const survivalDays = input.survivalRunwayDays ?? 3;
  const conservingDays = input.conservingRunwayDays ?? 14;

  let mode: SurvivalMode = "THRIVING";
  let reason = runwayDays === null ? "Revenue covers burn: self-sustaining" : `Runway ${runwayDays.toFixed(1)} days`;
  if (totalUsd < floor) {
    mode = "SHUTDOWN";
    reason = `Treasury $${totalUsd.toFixed(2)} below $${floor} floor: spending halted, still selling quotes`;
  } else if (runwayDays !== null && runwayDays < survivalDays) {
    mode = "SURVIVAL";
    reason = `Runway ${runwayDays.toFixed(1)}d < ${survivalDays}d: no LLM, no trading, 4x slower cadence`;
  } else if (runwayDays !== null && runwayDays < conservingDays) {
    mode = "CONSERVING";
    reason = `Runway ${runwayDays.toFixed(1)}d < ${conservingDays}d: quant-only reasoning, 2x slower cadence`;
  }

  return {
    accountId: input.accountId,
    hbarBalance: Number(input.hbarBalance.toFixed(8)),
    usdcBalance: Number(input.usdcBalance.toFixed(6)),
    hbarUsd: input.hbarUsd,
    totalUsd: Number(totalUsd.toFixed(4)),
    burnRateUsdPerDay: Number(burnRateUsdPerDay.toFixed(6)),
    revenueRateUsdPerDay: Number(revenueRateUsdPerDay.toFixed(6)),
    runwayDays: runwayDays === null ? null : Number(runwayDays.toFixed(2)),
    mode,
    cadenceMultiplier: mode === "THRIVING" ? 1 : mode === "CONSERVING" ? 2 : mode === "SURVIVAL" ? 4 : 8,
    llmAllowed: mode === "THRIVING",
    tradingAllowed: mode === "THRIVING" || mode === "CONSERVING",
    reason,
    asOfMs: input.nowMs,
    source: input.source,
  };
}
