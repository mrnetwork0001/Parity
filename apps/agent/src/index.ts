import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { readEnsMandate } from "@parity/ens";
import {
  buildPrediction,
  computeTreasuryState,
  computeUnitEconomics,
  evaluateDecision,
  predictionsDueForScoring,
  scorePrediction,
  type EnsMandate,
  type ExecutionRecord,
  type LedgerEntry,
  type Prediction,
  type PredictionScore,
  type RiskDecision,
  type TreasuryState,
  type UnitEconomicsSnapshot,
} from "@parity/quant-kernel";
import { loadAgentConfig, type AgentConfig } from "./config.js";
import { ParityHederaExecutor, type PublishResult } from "./executor.js";
import { collectMarketContext, type DeskRange, type MarketContext } from "./feeds.js";
import { HookOraclePublisher, loadHookOracleConfig } from "./hookOracle.js";
import { generateStrategistProposal } from "./strategist.js";

export interface AgentMemory {
  ledger: LedgerEntry[];
  predictions: Prediction[];
  scores: PredictionScore[];
  executions: ExecutionRecord[];
  range: DeskRange | null;
  lastPredictionMs: number;
  pendingGas: { hbar: number; count: number; lastTx: string; lastFlushMs: number };
  /** Revenue entries the gateway reports (so runway accounts for income). */
  externalRevenue: LedgerEntry[];
  gatewayEconomics: UnitEconomicsSnapshot | null;
  lastMode: TreasuryState["mode"] | null;
}

export function createMemory(): AgentMemory {
  return {
    ledger: [],
    predictions: [],
    scores: [],
    executions: [],
    range: null,
    lastPredictionMs: 0,
    pendingGas: { hbar: 0, count: 0, lastTx: "", lastFlushMs: Date.now() },
    externalRevenue: [],
    gatewayEconomics: null,
    lastMode: null,
  };
}

export interface CycleDeps {
  collect?: (config: AgentConfig, range: DeskRange | null) => Promise<MarketContext>;
  readMandate?: () => Promise<{ mandate: EnsMandate; source: string; profile?: unknown }>;
  hook?: Pick<HookOraclePublisher, "maybePublish" | "enabled">;
  now?: () => number;
}

export interface CycleResult {
  decision: RiskDecision;
  economics: UnitEconomicsSnapshot;
  treasury: TreasuryState | null;
  ensSource: string;
  executionDetail: string;
  newPrediction?: Prediction;
  newScores: PredictionScore[];
  warnings: string[];
}

const MAX_MEMORY = 2_000;
function trim<T>(arr: T[]): void {
  if (arr.length > MAX_MEMORY) arr.splice(0, arr.length - MAX_MEMORY);
}

export async function runAgentCycle(
  config: AgentConfig,
  executor: ParityHederaExecutor,
  memory: AgentMemory,
  deps: CycleDeps = {}
): Promise<CycleResult> {
  const now = deps.now ?? Date.now;
  const collect = deps.collect ?? collectMarketContext;
  const readMandate =
    deps.readMandate ??
    (async () => {
      const r = (await readEnsMandate({ hederaAccountId: config.operatorId || undefined })) as {
        mandate: EnsMandate;
        source: string;
        profile?: unknown;
      };
      return r;
    });

  const [ctx, ens] = await Promise.all([collect(config, memory.range), readMandate()]);
  const { snapshot, inventory, pool } = ctx;
  const warnings = [...ctx.warnings];
  const newLedger: LedgerEntry[] = [];

  const mid = snapshot.saucerSwapPrice;
  const unifiedLedger = [...memory.ledger, ...memory.externalRevenue];
  const treasury = inventory
    ? computeTreasuryState({
        accountId: config.operatorId,
        hbarBalance: inventory.hbar,
        usdcBalance: inventory.usd,
        hbarUsd: mid,
        ledger: unifiedLedger,
        nowMs: now(),
        source: inventory.source,
        shutdownFloorUsd: config.shutdownFloorUsd,
      })
    : null;
  const spendingAllowed = !treasury || treasury.mode !== "SHUTDOWN";

  let economics = memory.gatewayEconomics ?? computeUnitEconomics(memory.ledger);
  const { proposal, inferenceCostUsd, inference, skippedReason } = await generateStrategistProposal(
    config,
    snapshot,
    economics,
    treasury,
    warnings,
    { maxNotionalUsd: ens.mandate.maxNotionalUsd, maxSlippageBps: ens.mandate.maxSlippageBps }
  );
  if (skippedReason) warnings.push(`strategist: ${skippedReason}`);
  if (inferenceCostUsd > 0) {
    const ref = inference?.requestId ?? `llm-${now()}`;
    newLedger.push({
      id: `llm-${ref}`,
      timestampMs: now(),
      kind: "COST",
      category: "LLM_INFERENCE",
      amountUsd: inferenceCostUsd,
      counterparty: `${inference?.provider ?? config.llmProvider} · ${config.openAiModel}`,
      txRef: ref,
      // Billed by the provider, not a Hedera transaction.
      onChain: false,
      note: inference
        ? `${inference.provider} ${inference.model}: ${inference.promptTokens}+${inference.completionTokens} tokens` +
          (inference.estimated ? ", provider reported no usage (fallback estimate)" : inference.billedByProvider ? ", USD as billed by the provider" : ", priced at the provider's published USD rate") +
          (inference.costNative ? `; 0G receipt ${inference.costNative} neuron` : "") +
          (inference.providerAddress ? ` via ${inference.providerAddress}` : "")
        : "inference, estimated per call",
    });
  }

  const decision = evaluateDecision({ snapshot, proposal, mandate: ens.mandate, economics, treasury: treasury ?? undefined });

  const track = (res: { transactionId: string; feeHbar: number } | null) => {
    if (!res) return;
    memory.pendingGas.hbar += res.feeHbar;
    memory.pendingGas.count += 1;
    memory.pendingGas.lastTx = res.transactionId;
  };
  const safePublish = async (fn: () => Promise<PublishResult | null>): Promise<PublishResult | null> => {
    if (!spendingAllowed) return null;
    try {
      const res = await fn();
      track(res);
      return res;
    } catch (err) {
      warnings.push(`hcs: ${(err as Error).message}`);
      return null;
    }
  };

  const anchored = await safePublish(() => executor.anchorDecision(decision, snapshot));
  // Where the decision proof lives on HCS, so a buyer can fetch the message and compare hashes.
  const decisionAnchor =
    anchored?.topicId && anchored.sequenceNumber !== undefined
      ? {
          decisionProofHash: decision.decisionProofHash,
          topicId: anchored.topicId,
          sequenceNumber: anchored.sequenceNumber,
          transactionId: anchored.transactionId,
          consensusTimestamp: anchored.consensusTimestamp ?? null,
        }
      : null;

  // Survival-mode transitions are announced on-chain once.
  if (treasury && treasury.mode !== memory.lastMode) {
    if (memory.lastMode !== null) {
      await safePublish(() =>
        executor.publish(config.hcsDecisionTopicId, {
          schema: "parity.mode.v1",
          from: memory.lastMode,
          to: treasury.mode,
          reason: treasury.reason,
          runwayDays: treasury.runwayDays,
          ts: now(),
        })
      );
    }
    memory.lastMode = treasury.mode;
  }

  const exec = await executor.executeApprovedAction({
    decision,
    snapshot,
    mandate: ens.mandate,
    inventory,
    pool,
    tradingAllowed: spendingAllowed && (treasury?.tradingAllowed ?? true),
  });
  newLedger.push(...exec.ledger);
  memory.executions.push(exec.record);
  if (exec.record.mode === "live-hedera" && decision.finalAction === "REBALANCE_RANGE") {
    memory.range = { lower: decision.plan.tickLower, upper: decision.plan.tickUpper };
  }
  if (!memory.range) memory.range = { lower: snapshot.currentTickLower, upper: snapshot.currentTickUpper };

  // --- verifiable track record -------------------------------------------------------------
  const newScores: PredictionScore[] = [];
  for (const due of predictionsDueForScoring(memory.predictions, memory.scores, now())) {
    const score = scorePrediction(due, ctx.referencePrice, now());
    newScores.push(score);
    memory.scores.push(score);
    await safePublish(() => executor.publish(config.hcsTrackTopicId, score));
  }
  let newPrediction: Prediction | undefined;
  if (now() - memory.lastPredictionMs >= config.predictionIntervalMs && snapshot.recentLogReturns.length > 10) {
    newPrediction = buildPrediction({
      quote: decision.quote,
      referencePrice: ctx.referencePrice,
      referenceSource: ctx.referenceSource,
      decisionProofHash: decision.decisionProofHash,
      issuedAtMs: now(),
      horizonMs: config.predictionHorizonMs,
      pastScores: memory.scores,
    });
    memory.predictions.push(newPrediction);
    memory.lastPredictionMs = now();
    await safePublish(() => executor.publish(config.hcsTrackTopicId, newPrediction!));
  }

  // --- Uniswap v4 LVR Shield hook ----------------------------------------------------------
  let hookStatus: Record<string, unknown> | null = null;
  {
    const hook = deps.hook ?? hookPublisherSingleton();
    if (hook.enabled && spendingAllowed) {
      const r = await hook.maybePublish(
        decision.quote.toxicityScore,
        !ens.mandate.active || ens.mandate.revoked
      );
      hookStatus = { ...r, score: Math.round(decision.quote.toxicityScore) };
    } else {
      hookStatus = { status: "disabled", reason: hook.enabled ? "treasury shutdown" : "hook not configured" };
    }
  }

  // --- batched on-chain fee accounting -----------------------------------------------------
  if (memory.pendingGas.count > 0 && now() - memory.pendingGas.lastFlushMs >= config.gasFlushIntervalMs) {
    const g = memory.pendingGas;
    const entry: LedgerEntry = {
      id: `agent-gas-${now()}`,
      timestampMs: now(),
      kind: "COST",
      category: "HEDERA_GAS",
      amountUsd: Number((g.hbar * mid).toFixed(6)),
      counterparty: "hedera-network",
      txRef: g.lastTx,
      onChain: true,
      note: `${g.count} agent HCS fees (${g.hbar.toFixed(6)} HBAR)`,
    };
    newLedger.push(entry);
    memory.pendingGas = { hbar: 0, count: 0, lastTx: "", lastFlushMs: now() };
  }
  for (const entry of newLedger) {
    memory.ledger.push(entry);
    await safePublish(() => executor.publish(config.hcsPnlTopicId, { schema: "parity.pnl.v1", ...entry }));
  }
  trim(memory.ledger);
  trim(memory.predictions);
  trim(memory.scores);
  trim(memory.executions);

  const gateway = await executor.pushToGateway({
    snapshot,
    mandate: ens.mandate,
    ensSource: ens.source,
    ensProfile: ens.profile ?? null,
    latestDecision: decision,
    decisionAnchor,
    ledgerEntries: memory.ledger.slice(-200),
    treasury,
    predictions: memory.predictions.slice(-200),
    scores: memory.scores.slice(-200),
    executions: memory.executions.slice(-100),
    hook: hookStatus,
  });
  if (gateway?.economics) memory.gatewayEconomics = gateway.economics;
  const revenue = (gateway as { recentRevenue?: LedgerEntry[] } | null)?.recentRevenue;
  if (revenue) memory.externalRevenue = revenue;
  economics = memory.gatewayEconomics ?? computeUnitEconomics(memory.ledger);

  return {
    decision,
    economics,
    treasury,
    ensSource: ens.source,
    executionDetail: exec.record.detail,
    newPrediction,
    newScores,
    warnings,
  };
}

let hookSingleton: HookOraclePublisher | null = null;
function hookPublisherSingleton(): HookOraclePublisher {
  hookSingleton ??= new HookOraclePublisher(loadHookOracleConfig());
  return hookSingleton;
}

// --- persistence --------------------------------------------------------------------------------

function loadMemory(path: string): AgentMemory {
  const memory = createMemory();
  if (!existsSync(path)) return memory;
  try {
    const saved = JSON.parse(readFileSync(path, "utf8")) as Partial<AgentMemory>;
    return { ...memory, ...saved, pendingGas: { ...memory.pendingGas, ...(saved.pendingGas ?? {}) } };
  } catch {
    return memory;
  }
}

function saveMemory(path: string, memory: AgentMemory): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(memory));
  renameSync(`${path}.tmp`, path);
}

async function main(): Promise<void> {
  const config = loadAgentConfig();
  const executor = new ParityHederaExecutor(config);
  const statePath = process.env.AGENT_STATE_FILE ?? ".parity/agent-state.json";
  const memory = loadMemory(statePath);
  const runOnce = process.argv.includes("--once");

  console.log(
    `[parity-agent] network=${config.hederaNetwork} signals=${config.signalPreset.name} hederaConnected=${executor.hederaConnected} tools=${executor.toolCount} live=${config.liveExecution}`
  );

  if (executor.hederaConnected && config.hcsDecisionTopicId) {
    try {
      await executor.publish(config.hcsDecisionTopicId, {
        schema: "parity.agent-card.v1",
        name: "Parity",
        account: config.operatorId,
        ens: process.env.ENS_SUBNAME ?? null,
        erc8004: { registry: process.env.ERC8004_REGISTRY_ADDRESS ?? null, agentId: process.env.ERC8004_AGENT_ID ?? null },
        gateway: config.gatewayUrl,
        topics: { decision: config.hcsDecisionTopicId, pnl: config.hcsPnlTopicId, track: config.hcsTrackTopicId },
        ts: Date.now(),
      });
    } catch (err) {
      console.error("[parity-agent] agent-card announce failed:", (err as Error).message);
    }
  }

  let stopping = false;
  const step = async (): Promise<number> => {
    try {
      const res = await runAgentCycle(config, executor, memory);
      saveMemory(statePath, memory);
      console.log(
        JSON.stringify({
          action: res.decision.finalAction,
          approved: res.decision.approved,
          proposal: res.decision.proposalSource,
          toxicity: res.decision.quote.toxicityScore,
          regime: res.decision.quote.regime,
          lpEdgePctDay: res.decision.plan.lpEdgeDailyPct,
          evUsd: res.decision.plan.expectedNetEvUsd,
          ens: res.ensSource,
          treasury: res.treasury ? `${res.treasury.mode} $${res.treasury.totalUsd}` : "n/a",
          execution: res.executionDetail,
          prediction: res.newPrediction?.id,
          scored: res.newScores.length,
          warnings: res.warnings,
        })
      );
      return config.pollIntervalMs * (res.treasury?.cadenceMultiplier ?? 1);
    } catch (err) {
      console.error("[parity-agent] cycle error:", (err as Error).message);
      return config.pollIntervalMs;
    }
  };

  const shutdown = () => {
    stopping = true;
    saveMemory(statePath, memory);
    executor.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  let delay = await step();
  if (runOnce) return shutdown();
  while (!stopping) {
    await new Promise((r) => setTimeout(r, delay));
    delay = await step();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("[parity-agent] fatal:", err);
    process.exit(1);
  });
}
