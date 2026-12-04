import { createHash } from "node:crypto";
import {
  estimateSwapImpact,
  viewHbarPool,
  type Clearance,
  type EnsMandate,
  type ImpactEstimate,
  type PoolStateLike,
  type ToxicityQuote,
} from "@parity/quant-kernel";

export interface ClearanceRequest {
  side: "SELL_HBAR" | "BUY_HBAR";
  amountIn: number;
  maxSlippageBps: number;
  pair: string;
  callerAgentId?: string;
}

export interface ClearanceContext {
  pool: PoolStateLike;
  whbarTokenId: string;
  network: string;
  quote: ToxicityQuote;
  mandate: EnsMandate;
  agentOnline: boolean;
  nowMs: number;
  ttlMs: number;
  maxClearanceNotionalUsd: number;
  feeUsd: number;
}

export interface ClearanceOutcome {
  cleared: boolean;
  reasons: string[];
  clearance: Clearance;
  expectedCost: ImpactEstimate;
  guaranteePolicy: string;
}

/**
 * Pre-trade clearance: estimates the all-in cost (LP fee + price impact) of the caller's swap on the
 * live execution pool, checks toxicity / mandate / size, and fixes the slippage the desk guarantees.
 * Guarantee = min(caller tolerance, expected all-in cost + toxicity-scaled buffer).
 */
export function buildClearance(req: ClearanceRequest, ctx: ClearanceContext): ClearanceOutcome {
  const view = viewHbarPool(ctx.pool, ctx.whbarTokenId);
  const expectedCost = estimateSwapImpact(ctx.pool, ctx.whbarTokenId, req.side, req.amountIn);
  const notionalUsd = req.side === "SELL_HBAR" ? req.amountIn * view.midUsdPerHbar : req.amountIn;
  const bufferBps = ctx.quote.maxSafeSlippageBps;
  const guaranteedMaxSlippageBps = Math.ceil(
    Math.min(req.maxSlippageBps, expectedCost.allInCostBps + bufferBps)
  );

  const reasons: string[] = [];
  if (!ctx.agentOnline) reasons.push("Risk agent offline: no fresh toxicity read");
  if (!ctx.mandate.active || ctx.mandate.revoked) reasons.push(`Desk mandate inactive on ${ctx.mandate.ensName}`);
  if (ctx.quote.regime === "TOXIC") {
    reasons.push(
      `Toxic flow (score ${ctx.quote.toxicityScore}): wait or split into ${ctx.quote.recommendedSplitCount} clips`
    );
  }
  if (!expectedCost.withinSingleRange) {
    reasons.push("Order crosses multiple liquidity ranges: split the order");
  }
  if (expectedCost.allInCostBps > req.maxSlippageBps) {
    reasons.push(
      `Expected all-in cost ${expectedCost.allInCostBps} bps exceeds your ${req.maxSlippageBps} bps tolerance`
    );
  }
  if (notionalUsd > ctx.maxClearanceNotionalUsd) {
    reasons.push(`Notional $${notionalUsd.toFixed(2)} above guarantee cap $${ctx.maxClearanceNotionalUsd}`);
  }
  const cleared = reasons.length === 0;
  if (cleared) {
    reasons.push(
      `Cleared: expected ${expectedCost.allInCostBps} bps (fee ${expectedCost.feeBps} + impact ${expectedCost.priceImpactBps}), guaranteed <= ${guaranteedMaxSlippageBps} bps`
    );
  }

  const id = createHash("sha256")
    .update(`${req.side}|${req.amountIn}|${req.maxSlippageBps}|${ctx.nowMs}|${Math.random()}`)
    .digest("hex")
    .slice(0, 20);

  const clearance: Clearance = {
    schema: "parity.clearance.v1",
    id: `clr_${id}`,
    issuedAtMs: ctx.nowMs,
    expiresAtMs: ctx.nowMs + ctx.ttlMs,
    payer: "pending",
    pair: req.pair,
    executionNetwork: ctx.network,
    executionPoolId: view.contractId ?? view.poolId,
    poolMidPrice: Number(view.midUsdPerHbar.toPrecision(10)),
    guaranteedMaxSlippageBps,
    notionalUsd: Number(notionalUsd.toFixed(4)),
    feePaidUsd: ctx.feeUsd,
    feeAsset: "pending",
    feeAmountAtomic: "0",
    paymentTx: "pending",
    cleared,
    status: cleared ? "OPEN" : "REJECTED",
    decisionProofHash: createHash("sha256")
      .update(JSON.stringify({ req, quote: ctx.quote.toxicityScore, cost: expectedCost, mid: view.midUsdPerHbar }))
      .digest("hex"),
  };

  return {
    cleared,
    reasons,
    clearance,
    expectedCost,
    guaranteePolicy:
      "If this cleared swap, executed by the paying Hedera account before expiry, realizes worse slippage than guaranteedMaxSlippageBps versus poolMidPrice, POST /guarantee/claim refunds the clearance fee on-chain.",
  };
}
