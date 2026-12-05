import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  computeEndpointPricing,
  computeUnitEconomics,
  evaluateDecision,
  scorePoolToxicity,
  summarizeTrackRecord,
  type Clearance,
  type EndpointPricing,
  type EnsMandate,
  type ExecutionRecord,
  type LedgerEntry,
  type MarketSnapshot,
  type Prediction,
  type PredictionScore,
  type RiskDecision,
  type TrackRecordSummary,
  type TreasuryState,
  type UnitEconomicsSnapshot,
} from "@parity/quant-kernel";

export interface HookStatus {
  status: string;
  reason: string;
  txHash?: string;
  explorerUrl?: string;
  chainId?: number;
  score?: number;
}

/** Where a decision proof was anchored on HCS. */
export interface DecisionAnchor {
  decisionProofHash: string;
  topicId: string;
  sequenceNumber: number;
  transactionId: string;
  consensusTimestamp: string | null;
}

/** A decision proof the gateway can serve for verification: the hashed payload and its HCS anchor. */
export interface DecisionProofRecord {
  decisionProofHash: string;
  proofPayload: string | null;
  evaluatedAtMs: number;
  finalAction: string;
  anchor: DecisionAnchor | null;
}

export interface GatewayState {
  bootstrap: boolean;
  agentHeartbeatMs: number | null;
  snapshot: MarketSnapshot;
  mandate: EnsMandate;
  ensSource: string;
  ensProfile: unknown | null;
  latestDecision: RiskDecision;
  ledger: LedgerEntry[];
  economics: UnitEconomicsSnapshot;
  pricing: EndpointPricing;
  treasury: TreasuryState | null;
  predictions: Prediction[];
  scores: PredictionScore[];
  trackRecord: TrackRecordSummary;
  clearances: Clearance[];
  executions: ExecutionRecord[];
  hook: HookStatus | null;
  /** Recent decision proofs, newest last, so a quote's proof stays verifiable after the next cycle. */
  decisionProofs: DecisionProofRecord[];
  /** Settled replies keyed by idempotency key + request, so a retry gets the paid answer instead of a second charge. */
  paidReplies: PaidReply[];
}

export interface PaidReply {
  /** sha256 of method, path, query, payment id and body. */
  key: string;
  route: string;
  status: number;
  contentType: string;
  body: string;
  headers: Record<string, string>;
  storedAtMs: number;
}

/** Fields persisted across restarts (the ledger and the track record are the business's books). */
type PersistedState = Pick<
  GatewayState,
  "ledger" | "predictions" | "scores" | "clearances" | "executions" | "decisionProofs" | "paidReplies"
>;

const MAX_ITEMS = 5_000;

export function createInitialState(operatorAccountId: string, baseQuoteFeeUsd = 0.01): GatewayState {
  const now = Date.now();
  // Placeholder until the agent pushes its first real snapshot; the API flags it as `bootstrap`.
  const snapshot: MarketSnapshot = {
    poolId: "saucerswap-hbar-usdc-v2",
    pair: "HBAR-USDC",
    timestampMs: now,
    saucerSwapPrice: 0.05,
    referencePrice: 0.05,
    referenceSource: "bootstrap",
    recentLogReturns: [0.001, -0.001, 0.001, -0.001],
    sampleIntervalMs: 300_000,
    orderFlowImbalance: 0,
    poolLiquidityUsd: 0,
    positionNotionalUsd: 0,
    positionDeltaRatio: 0,
    bonzoCollateralUsd: 0,
    bonzoDebtUsd: 0,
    bonzoBorrowAprBps: 0,
    projected24hFeeAprBps: 0,
    estimatedGasUsd: 0.002,
    currentTick: 0,
    currentTickLower: -60,
    currentTickUpper: 60,
    provenance: { all: "bootstrap placeholder (agent has not reported yet)" },
  };

  const mandate: EnsMandate = {
    ensName: process.env.ENS_SUBNAME ?? "unconfigured",
    agentId: process.env.ERC8004_AGENT_ID ?? "",
    erc8004Registry: process.env.ERC8004_REGISTRY_ADDRESS ?? "",
    hederaAccountId: operatorAccountId,
    // Fail closed until the agent has read the live ENS mandate.
    active: false,
    revoked: false,
    maxLtvBps: 0,
    maxNotionalUsd: 0,
    maxSlippageBps: 0,
    minRebalanceEvUsd: 0,
    allowedPools: [],
    updatedAtBlock: 0,
  };

  const ledger: LedgerEntry[] = [];
  const economics = computeUnitEconomics(ledger, baseQuoteFeeUsd);
  const quote = scorePoolToxicity(snapshot);
  const latestDecision = evaluateDecision({
    snapshot,
    proposal: {
      source: economics.reasoningMode,
      action: "HOLD",
      notionalUsd: 0,
      targetTickLower: snapshot.currentTickLower,
      targetTickUpper: snapshot.currentTickUpper,
      hedgeDeltaUsd: 0,
      slippageBps: quote.maxSafeSlippageBps,
      confidence: 1,
      rationale: "Bootstrap: waiting for the agent's first cycle",
    },
    mandate,
    economics,
  });
  const trackRecord = summarizeTrackRecord([], []);

  return {
    bootstrap: true,
    agentHeartbeatMs: null,
    snapshot,
    mandate,
    ensSource: "bootstrap",
    ensProfile: null,
    latestDecision,
    ledger,
    economics,
    pricing: computeEndpointPricing({ economics, regime: quote.regime, trackRecord, baseUsd: baseQuoteFeeUsd }),
    treasury: null,
    predictions: [],
    scores: [],
    trackRecord,
    clearances: [],
    executions: [],
    hook: null,
    decisionProofs: [],
    paidReplies: [],
  };
}

export function recomputeDerived(state: GatewayState, baseQuoteFeeUsd: number): void {
  state.economics = computeUnitEconomics(state.ledger, baseQuoteFeeUsd);
  state.trackRecord = summarizeTrackRecord(state.predictions, state.scores);
  state.pricing = computeEndpointPricing({
    economics: state.economics,
    regime: state.latestDecision.quote.regime,
    survivalMode: state.treasury?.mode,
    trackRecord: state.trackRecord,
    baseUsd: baseQuoteFeeUsd,
  });
}

/** Appends items whose `key` is new; keeps the newest MAX_ITEMS. */
export function mergeById<T>(target: T[], incoming: readonly T[] | undefined, key: (t: T) => string): T[] {
  if (!incoming?.length) return target;
  const index = new Map(target.map((t, i) => [key(t), i]));
  for (const item of incoming) {
    const existing = index.get(key(item));
    if (existing === undefined) {
      index.set(key(item), target.length);
      target.push(item);
    } else {
      target[existing] = item;
    }
  }
  return target.length > MAX_ITEMS ? target.slice(-MAX_ITEMS) : target;
}

export class StateStore {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly path: string | null) {}

  load(state: GatewayState): void {
    if (!this.path || !existsSync(this.path)) return;
    try {
      const data = JSON.parse(readFileSync(this.path, "utf8")) as Partial<PersistedState>;
      state.ledger = data.ledger ?? [];
      state.predictions = data.predictions ?? [];
      state.scores = data.scores ?? [];
      state.clearances = data.clearances ?? [];
      state.executions = data.executions ?? [];
      state.decisionProofs = data.decisionProofs ?? [];
      state.paidReplies = data.paidReplies ?? [];
    } catch (err) {
      console.error(`[x402-gateway] could not load ${this.path}:`, err);
    }
  }

  scheduleSave(state: GatewayState): void {
    if (!this.path || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.saveNow(state);
    }, 500);
    this.timer.unref?.();
  }

  saveNow(state: GatewayState): void {
    if (!this.path) return;
    const data: PersistedState = {
      ledger: state.ledger,
      predictions: state.predictions,
      scores: state.scores,
      clearances: state.clearances,
      executions: state.executions,
      decisionProofs: state.decisionProofs,
      paidReplies: state.paidReplies,
    };
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data));
    renameSync(tmp, this.path);
  }
}
