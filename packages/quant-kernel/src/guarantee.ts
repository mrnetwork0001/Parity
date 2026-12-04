import type { Clearance, ExecutionFill, GuaranteeClaimResult } from "./types.js";

/** Minimal subset of a Hedera Mirror Node `/api/v1/transactions/{id}` entry. */
export interface MirrorTransactionLike {
  transaction_id: string;
  consensus_timestamp: string;
  result: string;
  charged_tx_fee?: number;
  nonce?: number;
  name?: string;
  transfers?: Array<{ account: string; amount: number }>;
  token_transfers?: Array<{ token_id: string; account: string; amount: number }>;
}

export interface FillExtractionInput {
  payer: string;
  transactions: readonly MirrorTransactionLike[];
  usdTokenId: string;
  usdDecimals?: number;
  /** WHBAR token id; WHBAR legs are treated as HBAR. */
  whbarTokenId?: string;
}

/** "0.0.123@1700000000.000000001" or "0.0.123-1700000000-000000001" -> payer account. */
export function transactionPayer(transactionId: string): string {
  return transactionId.split(/[@-]/)[0];
}

/** Mirror-node style transaction id: 0.0.123-1700000000-000000001 */
export function toMirrorTransactionId(transactionId: string): string {
  if (!transactionId.includes("@")) return transactionId;
  const [account, ts] = transactionId.split("@");
  const [secs, nanos = "0"] = ts.split(".");
  return `${account}-${secs}-${nanos.padEnd(9, "0")}`;
}

export function consensusTimestampToMs(ts: string): number {
  const [secs, nanos = "0"] = ts.split(".");
  return Number(secs) * 1000 + Math.floor(Number(nanos.padEnd(9, "0")) / 1e6);
}

/**
 * Reconstructs the caller's swap fill from a mirror-node record (parent + child records),
 * netting out the network fee the payer was charged.
 */
export function extractFillFromMirror({
  payer,
  transactions,
  usdTokenId,
  usdDecimals = 6,
  whbarTokenId,
}: FillExtractionInput): ExecutionFill | null {
  let tinybar = 0;
  let usdRaw = 0;
  let whbarRaw = 0;

  for (const tx of transactions) {
    if (tx.result !== "SUCCESS") return null;
    for (const t of tx.transfers ?? []) {
      if (t.account === payer) tinybar += t.amount;
    }
    if ((tx.nonce ?? 0) === 0 && transactionPayer(tx.transaction_id) === payer) {
      tinybar += tx.charged_tx_fee ?? 0;
    }
    for (const t of tx.token_transfers ?? []) {
      if (t.account !== payer) continue;
      if (t.token_id === usdTokenId) usdRaw += t.amount;
      else if (whbarTokenId && t.token_id === whbarTokenId) whbarRaw += t.amount;
    }
  }

  const hbar = (tinybar + whbarRaw) / 1e8;
  const usd = usdRaw / 10 ** usdDecimals;
  if (hbar === 0 || usd === 0 || Math.sign(hbar) === Math.sign(usd)) return null;

  const side: ExecutionFill["side"] = hbar < 0 ? "SELL_HBAR" : "BUY_HBAR";
  return {
    side,
    hbarAmount: Math.abs(hbar),
    usdcAmount: Math.abs(usd),
    executionPrice: Math.abs(usd) / Math.abs(hbar),
  };
}

/** Positive = worse than the pool mid at clearance time (all-in: LP fee + impact + drift). */
export function realizedSlippageBps(fill: ExecutionFill, poolMidPrice: number): number {
  const rel =
    fill.side === "SELL_HBAR"
      ? (poolMidPrice - fill.executionPrice) / poolMidPrice
      : (fill.executionPrice - poolMidPrice) / poolMidPrice;
  return Number((rel * 10_000).toFixed(2));
}

export interface ClaimEvaluationInput {
  clearance: Clearance;
  transactionId: string;
  transactions: readonly MirrorTransactionLike[];
  usdTokenId: string;
  usdDecimals?: number;
  whbarTokenId?: string;
  nowMs: number;
}

/**
 * Pure adjudication of a slippage-guarantee claim. The caller's swap must be:
 * paid by the same account that bought the clearance, executed inside the clearance window,
 * successful, and an HBAR<->USD swap. If realized slippage exceeds the guarantee -> REFUNDED.
 */
export function evaluateGuaranteeClaim({
  clearance,
  transactionId,
  transactions,
  usdTokenId,
  usdDecimals = 6,
  whbarTokenId,
  nowMs,
}: ClaimEvaluationInput): GuaranteeClaimResult {
  const reject = (reason: string): GuaranteeClaimResult => ({
    status: "REJECTED",
    reason,
    transactionId,
    evaluatedAtMs: nowMs,
  });

  if (clearance.status !== "OPEN") return reject(`Clearance already ${clearance.status}`);
  if (!clearance.cleared) return reject("Trade was not cleared; guarantee only covers cleared trades");
  if (transactions.length === 0) return reject("Transaction not found on mirror node");

  const txPayer = transactionPayer(transactionId);
  if (txPayer !== clearance.payer) {
    return reject(`Swap payer ${txPayer} is not the clearance holder ${clearance.payer}`);
  }

  const parent = transactions.find((t) => (t.nonce ?? 0) === 0) ?? transactions[0];
  const tsMs = consensusTimestampToMs(parent.consensus_timestamp);
  if (tsMs < clearance.issuedAtMs || tsMs > clearance.expiresAtMs) {
    return reject("Swap executed outside the clearance validity window");
  }

  const fill = extractFillFromMirror({
    payer: clearance.payer,
    transactions,
    usdTokenId,
    usdDecimals,
    whbarTokenId,
  });
  if (!fill) return reject("No successful HBAR<->USD swap found for the clearance holder in this transaction");

  const slippage = realizedSlippageBps(fill, clearance.poolMidPrice);
  const breached = slippage > clearance.guaranteedMaxSlippageBps;
  return {
    status: breached ? "REFUNDED" : "HONORED",
    reason: breached
      ? `Realized ${slippage} bps > guaranteed ${clearance.guaranteedMaxSlippageBps} bps: fee refunded`
      : `Realized ${slippage} bps within guaranteed ${clearance.guaranteedMaxSlippageBps} bps`,
    transactionId,
    fill,
    realizedSlippageBps: slippage,
    guaranteedMaxSlippageBps: clearance.guaranteedMaxSlippageBps,
    refundAmountUsd: breached ? clearance.feePaidUsd : 0,
    evaluatedAtMs: nowMs,
  };
}
