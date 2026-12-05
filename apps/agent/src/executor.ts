import { Client, HbarUnit, PrivateKey, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { AgentMode, HederaAgentAPI, HederaMirrornodeServiceDefaultImpl, ToolDiscovery } from "@hashgraph/hedera-agent-kit";
import {
  coreAccountPlugin,
  coreConsensusPlugin,
  coreTokenPlugin,
} from "@hashgraph/hedera-agent-kit/plugins";
import { saucerSwapPlugin, saucerSwapPluginToolNames } from "saucer-swap-plugin";
import {
  estimateSwapImpact,
  toMirrorTransactionId,
  type EnsMandate,
  type ExecutionRecord,
  type LedgerEntry,
  type MarketSnapshot,
  type PoolStateLike,
  type RiskDecision,
} from "@parity/quant-kernel";
import type { AgentConfig } from "./config.js";
import type { Inventory } from "./feeds.js";
import { createHederaClient } from "./hederaClient.js";

export function parseHieroKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (trimmed.startsWith("0x") || /^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return PrivateKey.fromStringECDSA(trimmed.replace(/^0x/, ""));
  }
  return PrivateKey.fromStringDer(trimmed);
}

/**
 * The Agent Kit and saucer-swap-plugin talk to the Mirror Node for account reads and, before every
 * swap, for the QuoterV2 contract call. Their default is the public mainnet node, which throttles
 * contract calls hard (HTTP 429), so swaps would fail at the quote step. When AGENT_KIT_MIRROR_URL points
 * elsewhere (e.g. a keyed Hgraph endpoint), every one of those calls goes there instead.
 */
function mirrornodeServiceFor(client: Client, mirrorUrl: string): HederaMirrornodeServiceDefaultImpl | undefined {
  if (!client.ledgerId || !mirrorUrl) return undefined;
  const service = new HederaMirrornodeServiceDefaultImpl(client.ledgerId);
  const base = `${mirrorUrl.replace(/\/+$/, "").replace(/\/api\/v1$/, "")}/api/v1`;
  if (service.getBaseUrl() === base) return undefined;
  // The class keeps its base URL in a field set from the ledger id; every request reads it.
  (service as unknown as { baseUrl: string }).baseUrl = base;
  return service;
}

export interface PublishResult {
  transactionId: string;
  feeHbar: number;
  topicId?: string;
  /** Position of the message in its topic: the mirror node serves it at /topics/{topicId}/messages/{n}. */
  sequenceNumber?: number;
  /** Consensus timestamp, "seconds.nanos". */
  consensusTimestamp?: string;
}

export interface TradeIntent {
  side: "SELL_HBAR" | "BUY_HBAR";
  /** display units of the input token */
  amountIn: number;
  notionalUsd: number;
}

export interface ExecutionOutcome {
  record: ExecutionRecord;
  ledger: LedgerEntry[];
}

/**
 * Sizes the inventory swap that brings the desk back toward 50/50 value (the ratio a symmetric
 * range needs, and zero net HBAR delta), capped by the ENS mandate and the local hard cap.
 */
export function sizeRebalanceTrade(
  inventory: Inventory,
  midUsdPerHbar: number,
  mandate: EnsMandate,
  config: Pick<AgentConfig, "maxTradeUsd" | "minTradeUsd" | "hbarFeeReserve">
): TradeIntent | { skip: string } {
  const hbarUsd = inventory.hbar * midUsdPerHbar;
  const imbalanceUsd = (hbarUsd - inventory.usd) / 2;
  const cap = Math.min(config.maxTradeUsd, mandate.maxNotionalUsd);
  let notionalUsd = Math.min(Math.abs(imbalanceUsd), cap);
  if (imbalanceUsd > 0) {
    const sellableHbar = Math.max(0, inventory.hbar - config.hbarFeeReserve);
    notionalUsd = Math.min(notionalUsd, sellableHbar * midUsdPerHbar);
  }
  if (notionalUsd < config.minTradeUsd) {
    return { skip: `Imbalance $${Math.abs(imbalanceUsd).toFixed(2)} below $${config.minTradeUsd} minimum or no sellable inventory` };
  }
  return imbalanceUsd > 0
    ? { side: "SELL_HBAR", amountIn: Number((notionalUsd / midUsdPerHbar).toFixed(6)), notionalUsd }
    : { side: "BUY_HBAR", amountIn: Number(notionalUsd.toFixed(6)), notionalUsd };
}

export class ParityHederaExecutor {
  private readonly api: HederaAgentAPI | null = null;
  private readonly client: Client | null = null;
  private readonly config: AgentConfig;

  constructor(config: AgentConfig) {
    this.config = config;
    if (!config.operatorId || !config.operatorKey || config.operatorId === "0.0.xxxxx") return;

    const client = createHederaClient(config.hederaNetwork === "mainnet" ? "mainnet" : "testnet");
    client.setOperator(config.operatorId, parseHieroKey(config.operatorKey));
    this.client = client;

    const configuration = {
      plugins: [coreAccountPlugin, coreTokenPlugin, coreConsensusPlugin, saucerSwapPlugin],
      context: {
        accountId: config.operatorId,
        mode: AgentMode.AUTONOMOUS,
        mirrornodeService: mirrornodeServiceFor(client, config.agentKitMirrorUrl),
      },
    };
    const discovery = ToolDiscovery.createFromConfiguration(configuration);
    const tools = discovery.getAllTools(configuration.context, configuration);
    this.api = new HederaAgentAPI(client, configuration.context, tools);
  }

  get hederaConnected(): boolean {
    return this.api !== null;
  }

  get toolCount(): number {
    return this.api?.listTools().length ?? 0;
  }

  /** Submits one HCS message and reads the actual network fee back from the record. */
  async publish(topicId: string | undefined, payload: object): Promise<PublishResult | null> {
    if (!this.client || !topicId) return null;
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(topicId)
      .setMessage(JSON.stringify(payload))
      .execute(this.client);
    const record = await tx.getRecord(this.client);
    const seq = record.receipt.topicSequenceNumber;
    return {
      transactionId: tx.transactionId.toString(),
      feeHbar: record.transactionFee.to(HbarUnit.Hbar).toNumber(),
      topicId,
      sequenceNumber: seq ? Number(seq.toString()) : undefined,
      consensusTimestamp: record.consensusTimestamp?.toString(),
    };
  }

  async anchorDecision(decision: RiskDecision, snapshot: MarketSnapshot): Promise<PublishResult | null> {
    return this.publish(this.config.hcsDecisionTopicId, {
      schema: "parity.decision.v1",
      poolId: snapshot.poolId,
      finalAction: decision.finalAction,
      approved: decision.approved,
      proposalSource: decision.proposalSource,
      toxicityScore: decision.quote.toxicityScore,
      regime: decision.quote.regime,
      venuePx: snapshot.saucerSwapPrice,
      refPx: snapshot.referencePrice,
      expectedNetEvUsd: decision.plan.expectedNetEvUsd,
      lpEdgeDailyPct: decision.plan.lpEdgeDailyPct,
      failed: decision.checks.filter((c) => !c.passed).map((c) => c.name),
      decisionProofHash: decision.decisionProofHash,
      ts: decision.evaluatedAtMs,
    });
  }

  private async runTool(method: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (!this.api) throw new Error("Hedera Agent Kit not configured");
    const out = await this.api.run(method, args);
    const parsed = JSON.parse(out) as { raw?: Record<string, unknown>; humanMessage?: string };
    const raw = parsed.raw ?? {};
    if (raw.error) throw new Error(String(raw.error));
    return raw;
  }

  /**
   * Executes an approved trade on SaucerSwap V2 via Hedera Agent Kit. The plugin's swap has no
   * slippage limit, so the desk quotes first and refuses if quoted all-in cost exceeds the
   * ENS mandate's slippage ceiling.
   */
  async executeApprovedAction(input: {
    decision: RiskDecision;
    snapshot: MarketSnapshot;
    mandate: EnsMandate;
    inventory: Inventory | null;
    pool: PoolStateLike;
    tradingAllowed: boolean;
  }): Promise<ExecutionOutcome> {
    const { decision, snapshot, mandate, inventory, pool } = input;
    const base = {
      id: `exec-${decision.decisionProofHash.slice(0, 16)}`,
      timestampMs: Date.now(),
      action: decision.finalAction,
      decisionProofHash: decision.decisionProofHash,
    };
    const done = (mode: ExecutionRecord["mode"], detail: string, extra: Partial<ExecutionRecord> = {}, ledger: LedgerEntry[] = []) => ({
      record: { ...base, mode, detail, ...extra },
      ledger,
    });

    if (!decision.approved || (decision.finalAction !== "REBALANCE_RANGE" && decision.finalAction !== "DELTA_HEDGE")) {
      return done("dry-run", `No trade for verdict ${decision.finalAction}`);
    }
    if (!input.tradingAllowed) return done("blocked", "Treasury survival mode forbids trading");
    if (!inventory) return done("blocked", "No inventory read: refusing to trade blind");

    const intent = sizeRebalanceTrade(inventory, snapshot.saucerSwapPrice, mandate, this.config);
    if ("skip" in intent) return done("dry-run", intent.skip);

    const usdToken = this.config.preset.poolUsdTokenId;
    const tokenIn = intent.side === "SELL_HBAR" ? "HBAR" : usdToken;
    const tokenOut = intent.side === "SELL_HBAR" ? usdToken : "HBAR";
    const modelled = estimateSwapImpact(pool, this.config.preset.whbarTokenId, intent.side, intent.amountIn);
    const tradeFields = { tokenIn, tokenOut, amountIn: intent.amountIn };

    if (!this.config.liveExecution || !this.api) {
      return done(
        "dry-run",
        `Prepared ${intent.side} ${intent.amountIn} ($${intent.notionalUsd.toFixed(2)}), modelled cost ${modelled.allInCostBps} bps. Set LIVE_EXECUTION=true with Hedera credentials to broadcast.`,
        { ...tradeFields, priceImpactBps: modelled.allInCostBps }
      );
    }
    if (!this.config.saucerSwapApiKey) {
      return done("blocked", "SAUCERSWAP_API_KEY missing: the SaucerSwap plugin needs it to resolve tokens", tradeFields);
    }

    try {
      const quote = await this.runTool(saucerSwapPluginToolNames.GET_SWAP_QUOTE_V2_TOOL, {
        tokenIn,
        tokenOut,
        amountIn: intent.amountIn,
      });
      const quotedOut = Number(quote.amountOut);
      const execPx = intent.side === "SELL_HBAR" ? quotedOut / intent.amountIn : intent.amountIn / quotedOut;
      const mid = snapshot.saucerSwapPrice;
      const quotedCostBps = Number(
        ((intent.side === "SELL_HBAR" ? (mid - execPx) / mid : (execPx - mid) / mid) * 10_000).toFixed(2)
      );

      if (!Number.isFinite(quotedCostBps) || quotedCostBps > mandate.maxSlippageBps) {
        return done(
          "blocked",
          `Quoted all-in cost ${quotedCostBps} bps exceeds mandate ceiling ${mandate.maxSlippageBps} bps (model ${modelled.allInCostBps} bps)`,
          { ...tradeFields, quotedOut, priceImpactBps: quotedCostBps }
        );
      }

      const swap = await this.runTool(saucerSwapPluginToolNames.SWAP_V2_TOOL, tradeFields);
      const transactionId = String(swap.transactionId ?? "");
      const feeUsd = await this.lookupFeeUsd(transactionId, mid);
      const costUsd = intent.notionalUsd * (quotedCostBps / 10_000);

      const ledger: LedgerEntry[] = [
        {
          id: `swap-${transactionId}`,
          timestampMs: Date.now(),
          kind: "COST",
          category: "SWAP_COST",
          amountUsd: Number((Math.max(0, costUsd) + feeUsd).toFixed(6)),
          counterparty: `saucerswap-v2:${pool.contractId}`,
          txRef: transactionId,
          onChain: true,
          note: `${intent.side} ${intent.amountIn}: ${quotedCostBps} bps LP fee+impact + $${feeUsd.toFixed(4)} network fee`,
        },
      ];
      const record: Partial<ExecutionRecord> = { ...tradeFields, quotedOut, priceImpactBps: quotedCostBps, transactionId };
      await this.publish(this.config.hcsDecisionTopicId, {
        schema: "parity.execution.v1",
        action: decision.finalAction,
        side: intent.side,
        amountIn: intent.amountIn,
        quotedOut,
        costBps: quotedCostBps,
        tx: transactionId,
        proof: decision.decisionProofHash,
      }).catch(() => null);
      return done(
        "live-hedera",
        `${decision.finalAction}: ${intent.side} ${intent.amountIn} ${tokenIn} -> ~${quotedOut} ${tokenOut} (${quotedCostBps} bps)`,
        record,
        ledger
      );
    } catch (err) {
      return done("blocked", `Execution failed: ${(err as Error).message}`.slice(0, 400), tradeFields);
    }
  }

  /** Network fee actually charged for a transaction, from the mirror node (best effort). */
  async lookupFeeUsd(transactionId: string, hbarUsd: number): Promise<number> {
    if (!transactionId) return 0;
    for (let i = 0; i < 4; i += 1) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const res = await fetch(
          `${this.config.mirrorUrl}/api/v1/transactions/${toMirrorTransactionId(transactionId)}`,
          { signal: AbortSignal.timeout(5000) }
        );
        if (!res.ok) continue;
        const data = (await res.json()) as { transactions?: Array<{ charged_tx_fee?: number }> };
        const tinybar = (data.transactions ?? []).reduce((s, t) => s + (t.charged_tx_fee ?? 0), 0);
        if (tinybar > 0) return (tinybar / 1e8) * hbarUsd;
      } catch {
        // retry
      }
    }
    return 0;
  }

  async pushToGateway(payload: object): Promise<{
    economics?: import("@parity/quant-kernel").UnitEconomicsSnapshot;
    trackRecord?: import("@parity/quant-kernel").TrackRecordSummary;
  } | null> {
    try {
      const res = await fetch(`${this.config.gatewayUrl}/internal/snapshot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.config.internalSecret ? { "x-parity-secret": this.config.internalSecret } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return null;
      return (await res.json()) as {
        economics?: import("@parity/quant-kernel").UnitEconomicsSnapshot;
        trackRecord?: import("@parity/quant-kernel").TrackRecordSummary;
      };
    } catch {
      return null;
    }
  }

  close(): void {
    this.client?.close();
  }
}
