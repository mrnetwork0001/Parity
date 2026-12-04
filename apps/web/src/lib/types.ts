/**
 * Dashboard data contract.
 *
 * The canonical types live in `@parity/quant-kernel` and are imported type-only (erased at build
 * time, zero runtime cost). Everything the gateway returns is wrapped in `Loose<>` because the
 * gateway may be older/newer than this UI: every field can be missing, null, or (for numbers that
 * were NaN server-side) null. Components must read through the helpers in `./format`.
 */
import type {
  Clearance,
  EndpointPricing,
  EnsMandate,
  ExecutionRecord,
  GuaranteeClaimResult,
  LedgerCategory,
  LedgerEntry,
  MarketSnapshot,
  PaidEndpoint,
  Prediction,
  PredictionScore,
  RangeCandidate,
  RiskDecision,
  SurvivalMode,
  TrackRecordSummary,
  TreasuryState,
  UnitEconomicsSnapshot,
  VolatilityRegime,
} from "../../../../packages/quant-kernel/src/types";

export type {
  Clearance,
  EndpointPricing,
  EnsMandate,
  ExecutionRecord,
  GuaranteeClaimResult,
  LedgerCategory,
  LedgerEntry,
  MarketSnapshot,
  PaidEndpoint,
  Prediction,
  PredictionScore,
  RangeCandidate,
  RiskDecision,
  SurvivalMode,
  TrackRecordSummary,
  TreasuryState,
  UnitEconomicsSnapshot,
  VolatilityRegime,
};

/** Deep-partial + nullable: models a payload we do not control. */
export type Loose<T> = T extends readonly (infer U)[]
  ? Loose<U>[]
  : T extends object
    ? { [K in keyof T]?: Loose<T[K]> | null }
    : T;

export interface GuaranteeStats {
  issued: number;
  cleared: number;
  claimed: number;
  honored: number;
  refunded: number;
  refundedUsd: number;
  feesUsd: number;
}

export interface HookStatus {
  status: string;
  reason: string;
  txHash?: string;
  explorerUrl?: string;
  chainId?: number;
  score?: number;
}

/** `GET /status`, as documented in docs/API.md. */
export interface StatusResponse {
  network: string;
  operatorAccountId: string;
  hashscanBase: string;
  mirrorNodeUrl: string;
  topics: { decision: string | null; pnl: string | null; track: string | null };
  agentOnline: boolean;
  agentHeartbeatMs: number | null;
  snapshot: MarketSnapshot & {
    /** Legacy gateways called the reference price this. */
    uniswapBenchmarkPrice?: number;
  };
  mandate: EnsMandate;
  ensSource: string;
  ensProfile: unknown;
  latestDecision: RiskDecision;
  economics: UnitEconomicsSnapshot;
  pricing: EndpointPricing;
  treasury: TreasuryState | null;
  trackRecord: TrackRecordSummary;
  guarantees: GuaranteeStats;
  predictions: Prediction[];
  scores: PredictionScore[];
  clearances: Clearance[];
  executions: ExecutionRecord[];
  ledger: LedgerEntry[];
  hook: HookStatus | null;
  bootstrap: boolean;
}

export type LooseStatus = Loose<StatusResponse>;
