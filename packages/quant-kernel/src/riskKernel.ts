import { createHash } from "node:crypto";
import { buildRebalancePlan, scorePoolToxicity } from "./microstructure.js";
import type {
  ActionType,
  EnsMandate,
  GuardrailCheck,
  MarketSnapshot,
  RiskDecision,
  StrategistProposal,
  TreasuryState,
  UnitEconomicsSnapshot,
} from "./types.js";

export interface EvaluateDecisionInput {
  snapshot: MarketSnapshot;
  proposal: StrategistProposal;
  mandate: EnsMandate;
  economics: UnitEconomicsSnapshot;
  treasury?: TreasuryState;
}

export function computeProjectedLtvBps(
  collateralUsd: number,
  currentDebtUsd: number,
  hedgeDeltaUsd: number
): number {
  if (collateralUsd <= 0) return currentDebtUsd > 0 ? 10_000 : 0;
  // Positive hedgeDeltaUsd increases borrow exposure; negative (spot sell) does not add debt.
  const nextDebtUsd = Math.max(0, currentDebtUsd + Math.max(0, hedgeDeltaUsd));
  return Math.round((nextDebtUsd / collateralUsd) * 10_000);
}

const TRADING_ACTIONS: ReadonlySet<ActionType> = new Set(["REBALANCE_RANGE", "DELTA_HEDGE"]);

/**
 * Deterministic risk kernel ("LLM proposes, deterministic code disposes").
 * Enforces the ENS mandate (kill-switch, allowlist, caps), slippage ceilings, positive-EV
 * invariants and treasury survival limits, and emits a SHA-256 proof of the verdict.
 */
export function evaluateDecision({
  snapshot,
  proposal,
  mandate,
  economics,
  treasury,
}: EvaluateDecisionInput): RiskDecision {
  const quote = scorePoolToxicity(snapshot);
  const plan = buildRebalancePlan(snapshot, quote);
  const projectedLtvBps = computeProjectedLtvBps(
    snapshot.bonzoCollateralUsd,
    snapshot.bonzoDebtUsd,
    proposal.action === "DELTA_HEDGE" ? proposal.hedgeDeltaUsd : 0
  );
  const isTrade = TRADING_ACTIONS.has(proposal.action);
  const tradeNotional =
    proposal.action === "DELTA_HEDGE" ? Math.abs(proposal.hedgeDeltaUsd) : proposal.notionalUsd;

  const checks: GuardrailCheck[] = [
    {
      name: "ENS_MANDATE_ACTIVE",
      passed: mandate.active && !mandate.revoked,
      detail: mandate.revoked
        ? `Kill-switch: mandate revoked on ${mandate.ensName}`
        : mandate.active
          ? `Mandate active for ${mandate.ensName} (block ${mandate.updatedAtBlock})`
          : `Mandate inactive/unverified on ${mandate.ensName}`,
    },
    {
      name: "POOL_ALLOWLIST",
      passed: mandate.allowedPools.includes(snapshot.poolId),
      detail: mandate.allowedPools.includes(snapshot.poolId)
        ? `Pool ${snapshot.poolId} authorized`
        : `Pool ${snapshot.poolId} outside ENS allowlist`,
    },
    {
      name: "NOTIONAL_CAP",
      passed: tradeNotional <= mandate.maxNotionalUsd,
      detail: `Trade notional $${tradeNotional.toFixed(2)} vs cap $${mandate.maxNotionalUsd.toFixed(2)}`,
    },
    {
      name: "LTV_CAP",
      passed: projectedLtvBps <= mandate.maxLtvBps,
      detail: `Projected LTV ${projectedLtvBps} bps vs cap ${mandate.maxLtvBps} bps`,
    },
    {
      name: "SLIPPAGE_CEILING",
      passed: proposal.slippageBps <= mandate.maxSlippageBps,
      detail: `Proposed slippage ${proposal.slippageBps} bps vs cap ${mandate.maxSlippageBps} bps`,
    },
    {
      name: "QUANT_AGREEMENT",
      // An LLM may only choose a trade the quant model also finds worthwhile (or HOLD/PAUSE).
      passed: !isTrade || plan.recommendedAction === proposal.action,
      detail: isTrade
        ? `Proposal ${proposal.action} vs quant ${plan.recommendedAction}`
        : `No trade proposed`,
    },
    {
      name: "POSITIVE_EV_GATE",
      passed: !isTrade || plan.expectedNetEvUsd >= mandate.minRebalanceEvUsd,
      detail: `Expected 24h EV $${plan.expectedNetEvUsd.toFixed(4)} vs floor $${mandate.minRebalanceEvUsd.toFixed(4)}`,
    },
    {
      name: "TREASURY_SURVIVAL",
      passed: !isTrade || !treasury || treasury.tradingAllowed,
      detail: treasury
        ? `Treasury ${treasury.mode}: ${treasury.reason}`
        : `Treasury state unknown; margin ${economics.operatingMarginPct.toFixed(1)}%`,
    },
  ];

  let finalAction: ActionType = proposal.action;
  let approved = true;
  let overriddenFromProposal = false;
  let overrideReason: string | undefined;

  const mandateBlocked = checks.slice(0, 2).find((c) => !c.passed);
  const firstFailure = checks.slice(2).find((c) => !c.passed);

  if (mandateBlocked) {
    finalAction = "PAUSE_ON_MANDATE";
    approved = false;
    overriddenFromProposal = proposal.action !== "PAUSE_ON_MANDATE";
    overrideReason = mandateBlocked.detail;
  } else if (firstFailure) {
    finalAction = "HOLD";
    approved = false;
    overriddenFromProposal = proposal.action !== "HOLD";
    overrideReason =
      firstFailure.name === "POSITIVE_EV_GATE"
        ? `Insufficient EV ($${plan.expectedNetEvUsd.toFixed(4)}); refusing churn`
        : firstFailure.detail;
  }

  const canonicalPayload = JSON.stringify({
    poolId: snapshot.poolId,
    timestampMs: snapshot.timestampMs,
    saucerSwapPrice: snapshot.saucerSwapPrice,
    referencePrice: snapshot.referencePrice,
    proposalSource: proposal.source,
    proposalAction: proposal.action,
    finalAction,
    toxicityScore: quote.toxicityScore,
    // The numbers a buyer of the quote acts on, so the HCS anchor commits to what was sold.
    sold: {
      regime: quote.regime,
      recommendedDynamicFeeBps: quote.recommendedDynamicFeeBps,
      maxSafeSlippageBps: quote.maxSafeSlippageBps,
      recommendedSplitCount: quote.recommendedSplitCount,
      recommendedTickHalfWidth: quote.recommendedTickHalfWidth,
    },
    expectedNetEvUsd: plan.expectedNetEvUsd,
    projectedLtvBps,
    mandateBlock: mandate.updatedAtBlock,
    checks: checks.map((c) => `${c.name}:${c.passed ? 1 : 0}`),
  });

  const decisionProofHash = createHash("sha256").update(canonicalPayload).digest("hex");

  return {
    approved,
    finalAction,
    overriddenFromProposal,
    overrideReason,
    proposalSource: proposal.source,
    proposalRationale: proposal.rationale,
    quote,
    plan,
    projectedLtvBps,
    checks,
    decisionProofHash,
    proofPayload: canonicalPayload,
    evaluatedAtMs: snapshot.timestampMs,
  };
}
