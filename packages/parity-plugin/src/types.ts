/**
 * Wire types for the Parity gateway (see docs/API.md in the Parity repo).
 *
 * These mirror `@parity/quant-kernel` but are declared locally so this package can be installed
 * on its own by other teams' agents. Fields the plugin does not rely on are kept loose.
 */

export type HederaNetwork = `hedera:${"mainnet" | "testnet"}`;
export type SwapSide = "SELL_HBAR" | "BUY_HBAR";
export type VolatilityRegime = "CALM" | "ELEVATED" | "TOXIC";
export type PaidEndpoint = "toxicity-quote" | "rebalance-plan" | "protected-execute";

export interface TrackRecordSummary {
  predictions: number;
  scored: number;
  pending: number;
  hits: number;
  hitRatePct: number | null;
  targetCoveragePct: number;
  calibrationGapPct: number | null;
  meanAbsMoveBps: number | null;
  meanBandBps: number | null;
  meanZScore: number | null;
  /** 0..100 credibility score used for pricing and shown to buyers. */
  credibility: number;
  lastScoredAtMs: number | null;
}

export interface AgentCardEndpoint {
  method: string;
  path: string;
  priceUsd: number;
  description?: string;
}

export interface ParityAgentCard {
  schema: string;
  name: string;
  description?: string;
  identity?: {
    ensName?: string;
    erc8004Registry?: string;
    erc8004AgentId?: string | number;
    hederaAccountId?: string;
    network?: string;
  };
  auditTopics?: { decisionsTopicId?: string | null; pnlTopicId?: string | null; trackTopicId?: string | null };
  x402?: {
    facilitatorUrl?: string;
    network?: string;
    asset?: string;
    endpoints?: AgentCardEndpoint[];
  };
  guarantee?: { policy?: string; claimUrl?: string };
  trackRecord?: TrackRecordSummary;
  plugin?: { package?: string; tools?: string[] };
  [key: string]: unknown;
}

export interface ToxicityQuote {
  pair: string;
  poolId: string;
  timestampMs: number;
  ewmaAnnualizedVolPct: number;
  crossVenueSkewBps: number;
  toxicityScore: number;
  regime: VolatilityRegime;
  recommendedDynamicFeeBps: number;
  recommendedTickHalfWidth: number;
  maxSafeSlippageBps: number;
  recommendedSplitCount: number;
  estimated24hLvrUsd: number;
}

export interface EndpointPricing {
  baseUsd: number;
  marginMultiplier: number;
  riskMultiplier: number;
  survivalMultiplier: number;
  pricesUsd: Record<PaidEndpoint, number>;
  rationale: string;
}

export interface QuoteFreshness {
  /** When the desk scored the snapshot this quote is computed from. */
  scoredAtMs: number;
  servedAtMs: number;
  ageMs: number;
  /** After this the gateway stops selling the snapshot; act on the quote before then. */
  validUntilMs: number;
  maxAgeMs: number;
  rescoreIntervalMs: number;
  /** Live venue mid read at serve time, and its drift from the scored price; null if the pool API did not answer. */
  liveVenueCheck: { venuePrice: number; driftBps: number; checkedAtMs: number } | null;
}

export interface DecisionAnchor {
  decisionProofHash: string;
  topicId: string;
  sequenceNumber: number;
  transactionId: string;
  consensusTimestamp: string | null;
  mirrorMessageUrl: string;
  hashscanUrl: string | null;
}

export interface DecisionVerification {
  decisionProofHash: string;
  algorithm: string;
  /** The exact UTF-8 JSON whose sha256 is decisionProofHash. */
  proofPayload: string | null;
  hcsAnchor: DecisionAnchor | null;
  howToVerify: string[];
  verifyUrl: string;
  trackRecord: { topicId: string | null; url: string; mirrorUrl: string | null };
}

export interface ToxicityQuoteResponse {
  /** Same value as the x-parity-quote-id header; stable for one snapshot. */
  quoteId?: string;
  provider?: string;
  quote: ToxicityQuote;
  freshness?: QuoteFreshness;
  trackRecord?: TrackRecordSummary;
  pricing?: EndpointPricing;
  decisionProofHash?: string;
  verification?: DecisionVerification;
  [key: string]: unknown;
}

export interface ImpactEstimate {
  side: SwapSide;
  amountIn: number;
  feeBps: number;
  priceImpactBps: number;
  allInCostBps: number;
  withinSingleRange: boolean;
}

export type ClearanceStatus = "OPEN" | "HONORED" | "REFUNDED" | "EXPIRED" | "REJECTED";

export interface ExecutionFill {
  side: SwapSide;
  hbarAmount: number;
  usdcAmount: number;
  executionPrice: number;
}

export interface GuaranteeClaimResult {
  status: "REFUNDED" | "HONORED" | "REJECTED";
  reason: string;
  transactionId?: string;
  fill?: ExecutionFill;
  realizedSlippageBps?: number;
  guaranteedMaxSlippageBps?: number;
  refundTx?: string;
  refundAmountUsd?: number;
  evaluatedAtMs: number;
}

export interface Clearance {
  schema: "parity.clearance.v1";
  id: string;
  issuedAtMs: number;
  expiresAtMs: number;
  payer: string;
  pair: string;
  executionNetwork: string;
  executionPoolId: string;
  /** Pool mid (USDC per HBAR) on the execution venue when the clearance was issued. */
  poolMidPrice: number;
  guaranteedMaxSlippageBps: number;
  notionalUsd: number;
  feePaidUsd: number;
  feeAsset: string;
  feeAmountAtomic: string;
  paymentTx: string;
  cleared: boolean;
  status: ClearanceStatus;
  decisionProofHash: string;
  claim?: GuaranteeClaimResult;
}

export interface ProtectedExecuteRequest {
  side: SwapSide;
  /** Display units of the input token: HBAR for SELL_HBAR, USDC for BUY_HBAR. */
  amountIn: number;
  maxSlippageBps: number;
  pair?: "HBAR-USDC";
  callerAgentId?: string;
}

export interface ProtectedExecuteResponse {
  cleared: boolean;
  reasons: string[];
  clearance: Clearance;
  expectedCost: ImpactEstimate;
  toxicity: { score: number; regime: VolatilityRegime };
  recommendedSplitCount: number;
  guarantee: { maxSlippageBps: number; validUntilMs: number; claimUrl: string; policy: string };
}

export interface GuaranteeClaimRequest {
  clearanceId: string;
  /** Hedera transaction id of the swap, either `0.0.x@secs.nanos` or mirror-node `0.0.x-secs-nanos`. */
  transactionId: string;
}

export type GuaranteeClaimResponse = GuaranteeClaimResult & { refundTx?: string };

export interface GuaranteeStats {
  issued: number;
  cleared: number;
  claimed: number;
  honored: number;
  refunded: number;
  refundedUsd: number;
  feesUsd: number;
}

export interface RebalancePlanRequest {
  positionNotionalUsd?: number;
  positionDeltaRatio?: number;
  currentTick?: number;
  currentTickLower?: number;
  currentTickUpper?: number;
}

export interface RebalancePlanResponse {
  provider?: string;
  quote: ToxicityQuote;
  plan: Record<string, unknown>;
  [key: string]: unknown;
}

/** What an x402 402-challenge asks for, summarized for the configured network. */
export interface PaymentQuote {
  /** Price in USD (USDC has 6 decimals). `null` when the asset is not a recognized stablecoin. */
  priceUsd: number | null;
  amountAtomic: string;
  asset: string;
  network: string;
  payTo: string;
  scheme: string;
}

/** Receipt for a settled x402 payment. */
export interface PaymentReceipt extends PaymentQuote {
  /** Facilitator settlement transaction id, when the gateway returned a PAYMENT-RESPONSE header. */
  transaction?: string;
  payer?: string;
  settled: boolean;
}

export interface PaidResult<T> {
  data: T;
  payment: PaymentReceipt;
}
