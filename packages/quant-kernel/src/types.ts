export type ActionType =
  | "REBALANCE_RANGE"
  | "DELTA_HEDGE"
  | "HOLD"
  | "PAUSE_ON_MANDATE";

export type VolatilityRegime = "CALM" | "ELEVATED" | "TOXIC";

export type ReasoningMode = "LLM_STRATEGIST" | "QUANT_ONLY_CONSERVATION";

/** Where each input of a snapshot came from, so nothing on the dashboard is silently simulated. */
export type DataProvenance = Record<string, string>;

export interface MarketSnapshot {
  poolId: string;
  pair: string;
  timestampMs: number;
  /** Mid price of the SaucerSwap V2 pool used for signals (derived from tickCurrent). */
  saucerSwapPrice: number;
  /** Independent off-chain reference price (e.g. Kraken / CoinGecko median). */
  referencePrice: number;
  referenceSource?: string;
  /** Log returns sampled every `sampleIntervalMs`. */
  recentLogReturns: number[];
  /** Sampling interval of `recentLogReturns`; drives volatility annualisation. Defaults to 5 minutes. */
  sampleIntervalMs?: number;
  /** Signed volume-weighted order-flow imbalance in [-1, 1]; |x| -> 1 means one-sided (toxic) flow. */
  orderFlowImbalance: number;
  poolLiquidityUsd: number;
  positionNotionalUsd: number;
  /** Net HBAR exposure of the desk inventory: (hbarUsd - usdcUsd) / total, 0 = delta-neutral. */
  positionDeltaRatio: number;
  bonzoCollateralUsd: number;
  bonzoDebtUsd: number;
  bonzoBorrowAprBps: number;
  /** Full-range-equivalent fee APR of the pool in bps (fees / TVL annualised). */
  projected24hFeeAprBps: number;
  estimatedGasUsd: number;
  currentTick: number;
  currentTickLower: number;
  currentTickUpper: number;
  provenance?: DataProvenance;
}

export interface EnsMandate {
  ensName: string;
  agentId: string;
  erc8004Registry: string;
  hederaAccountId: string;
  active: boolean;
  revoked: boolean;
  maxLtvBps: number;
  maxNotionalUsd: number;
  maxSlippageBps: number;
  minRebalanceEvUsd: number;
  allowedPools: string[];
  updatedAtBlock: number;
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

export interface RangeCandidate {
  halfWidthTicks: number;
  concentration: number;
  probInRange24h: number;
  feeUsd: number;
  lvrUsd: number;
  churnCostUsd: number;
  netEvUsd: number;
}

export interface RebalancePlan {
  recommendedAction: Exclude<ActionType, "PAUSE_ON_MANDATE">;
  tickLower: number;
  tickUpper: number;
  hedgeDeltaUsd: number;
  projected24hFeeUsd: number;
  estimatedFrictionUsd: number;
  estimatedLvrUsd: number;
  expectedNetEvUsd: number;
  /** Fee yield minus sigma^2/8 (full-range, percent per day). Negative => LPing loses to arbitrageurs. */
  lpEdgeDailyPct: number;
  rangeCandidates: RangeCandidate[];
  rationale: string;
}

export interface StrategistProposal {
  source: ReasoningMode;
  action: ActionType;
  notionalUsd: number;
  targetTickLower: number;
  targetTickUpper: number;
  hedgeDeltaUsd: number;
  slippageBps: number;
  confidence: number;
  rationale: string;
}

export interface GuardrailCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface RiskDecision {
  approved: boolean;
  finalAction: ActionType;
  overriddenFromProposal: boolean;
  overrideReason?: string;
  proposalSource?: ReasoningMode;
  proposalRationale?: string;
  quote: ToxicityQuote;
  plan: RebalancePlan;
  projectedLtvBps: number;
  checks: GuardrailCheck[];
  decisionProofHash: string;
  /** The exact UTF-8 JSON the proof hash is the sha256 of, so anyone can recompute it. */
  proofPayload?: string;
  evaluatedAtMs: number;
}

export type LedgerCategory =
  | "X402_FEE"
  | "LP_YIELD"
  | "LLM_INFERENCE"
  | "ORACLE_DATA"
  | "HEDERA_GAS"
  | "BORROW_INTEREST"
  | "SWAP_COST"
  | "GUARANTEE_REFUND";

export interface LedgerEntry {
  id: string;
  timestampMs: number;
  kind: "REVENUE" | "COST";
  category: LedgerCategory;
  amountUsd: number;
  counterparty: string;
  txRef: string;
  isBuilderWallet?: boolean;
  /** True when txRef is a Hedera transaction id viewable on HashScan. */
  onChain?: boolean;
  note?: string;
}

export interface UnitEconomicsSnapshot {
  totalRevenueUsd: number;
  externalX402RevenueUsd: number;
  lpYieldRevenueUsd: number;
  totalCostUsd: number;
  onChainCostUsd: number;
  netProfitUsd: number;
  operatingMarginPct: number;
  reasoningMode: ReasoningMode;
  adaptiveQuoteFeeUsd: number;
  entryCount: number;
  excludedBuilderRevenueUsd: number;
  uniqueExternalPayers: number;
  costByCategory: Partial<Record<LedgerCategory, number>>;
}

// ---------------------------------------------------------------------------
// Survival / treasury
// ---------------------------------------------------------------------------

export type SurvivalMode = "THRIVING" | "CONSERVING" | "SURVIVAL" | "SHUTDOWN";

export interface TreasuryState {
  accountId: string;
  hbarBalance: number;
  usdcBalance: number;
  hbarUsd: number;
  totalUsd: number;
  burnRateUsdPerDay: number;
  revenueRateUsdPerDay: number;
  runwayDays: number | null;
  mode: SurvivalMode;
  /** Multiplier the agent applies to its own spend cadence (1 = normal). */
  cadenceMultiplier: number;
  llmAllowed: boolean;
  tradingAllowed: boolean;
  reason: string;
  asOfMs: number;
  source: string;
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

export type PaidEndpoint = "toxicity-quote" | "rebalance-plan" | "protected-execute";

export interface EndpointPricing {
  baseUsd: number;
  marginMultiplier: number;
  riskMultiplier: number;
  survivalMultiplier: number;
  pricesUsd: Record<PaidEndpoint, number>;
  rationale: string;
}

// ---------------------------------------------------------------------------
// Verifiable track record (HCS)
// ---------------------------------------------------------------------------

export interface Prediction {
  schema: "parity.prediction.v1";
  id: string;
  pair: string;
  poolId: string;
  issuedAtMs: number;
  horizonMs: number;
  referencePrice: number;
  referenceSource: string;
  /** Forecast 1-sigma move over the horizon, in bps of log-price. */
  sigmaHorizonBps: number;
  /** Two-sided band the price is predicted to stay within, at `bandConfidence`. */
  bandBps: number;
  bandConfidence: number;
  /** How the band was sized: the normal quantile, or conformal from past scored forecasts (band = multiplier x sigma). */
  calibration?: { method: "normal" | "conformal"; multiplier: number; samples: number };
  predictedRegime: VolatilityRegime;
  toxicityScore: number;
  maxSafeSlippageBps: number;
  decisionProofHash: string;
}

export interface PredictionScore {
  schema: "parity.score.v1";
  predictionId: string;
  scoredAtMs: number;
  issuedAtMs: number;
  referencePrice: number;
  realizedPrice: number;
  realizedMoveBps: number;
  bandBps: number;
  hit: boolean;
  /** |realized move| / forecast sigma. ~0.8 on average if calibrated. */
  zScore: number;
}

export interface TrackRecordSummary {
  predictions: number;
  scored: number;
  pending: number;
  hits: number;
  hitRatePct: number | null;
  targetCoveragePct: number;
  /** hitRate - target. Near 0 = calibrated; strongly negative = overconfident. */
  calibrationGapPct: number | null;
  meanAbsMoveBps: number | null;
  meanBandBps: number | null;
  meanZScore: number | null;
  /** 0..100 credibility score used for pricing and shown to buyers. */
  credibility: number;
  lastScoredAtMs: number | null;
}

// ---------------------------------------------------------------------------
// Slippage guarantee
// ---------------------------------------------------------------------------

export type ClearanceStatus = "OPEN" | "HONORED" | "REFUNDED" | "EXPIRED" | "REJECTED";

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

export interface TokenTransferLike {
  account: string;
  amount: number;
  token_id?: string;
}

export interface ExecutionFill {
  side: "SELL_HBAR" | "BUY_HBAR";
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

// ---------------------------------------------------------------------------
// Execution log
// ---------------------------------------------------------------------------

export interface ExecutionRecord {
  id: string;
  timestampMs: number;
  action: ActionType;
  mode: "live-hedera" | "dry-run" | "blocked";
  detail: string;
  transactionId?: string;
  tokenIn?: string;
  tokenOut?: string;
  amountIn?: number;
  quotedOut?: number;
  priceImpactBps?: number;
  decisionProofHash: string;
}
