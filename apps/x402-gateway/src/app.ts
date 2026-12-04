import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  HTTPFacilitatorClient,
  x402ResourceServer,
  type FacilitatorClient,
  type RoutesConfig,
} from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { paymentMiddleware } from "@x402/hono";
import type { Network } from "@x402/core/types";
import { z } from "zod";
import {
  HEDERA_PRESETS,
  buildRebalancePlan,
  evaluateGuaranteeClaim,
  resolveHederaNetwork,
  scorePoolToxicity,
  type Clearance,
  type EnsMandate,
  type ExecutionRecord,
  type LedgerEntry,
  type MarketSnapshot,
  type Prediction,
  type PredictionScore,
  type RiskDecision,
  type TreasuryState,
} from "@parity/quant-kernel";
import { ERC8004_IDENTITY_REGISTRIES, buildErc8004Registration } from "@parity/ens";
import { buildClearance } from "./clearance.js";

/** True for requests from this machine. In-process requests (tests, app.request) carry no socket and count as local. */
function isLoopbackCaller(env: unknown): boolean {
  const addr = (env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
  if (addr === undefined) return true;
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}
import { HcsPublisher } from "./hcs.js";
import {
  createMirrorTxFetcher,
  createSaucerSwapPoolFetcher,
  type MirrorTxFetcher,
  type PoolFetcher,
} from "./mirror.js";
import {
  StateStore,
  createInitialState,
  mergeById,
  recomputeDerived,
  type GatewayState,
  type HookStatus,
} from "./state.js";

export interface GatewayOptions {
  network?: Network;
  operatorAccountId?: string;
  facilitatorUrl?: string;
  blockyApiKey?: string;
  facilitatorClient?: FacilitatorClient;
  syncFacilitatorOnStart?: boolean;
  hcsDecisionTopicId?: string;
  hcsPnlTopicId?: string;
  hcsTrackTopicId?: string;
  hcsPublisher?: HcsPublisher;
  internalSecret?: string;
  baseQuoteFeeUsd?: number;
  poolFetcher?: PoolFetcher;
  mirrorTxFetcher?: MirrorTxFetcher;
  /** JSON file the books are persisted to; null disables persistence. */
  statePath?: string | null;
  /** Additional builder-owned accounts whose payments are excluded from revenue. */
  builderAccountIds?: string[];
  clearanceTtlMs?: number;
  maxClearanceNotionalUsd?: number;
  agentPollIntervalMs?: number;
  gasFlushIntervalMs?: number;
}

const RebalancePlanBodySchema = z.object({
  positionNotionalUsd: z.number().positive().max(10_000_000).optional(),
  positionDeltaRatio: z.number().min(-1).max(1).optional(),
  currentTick: z.number().int().optional(),
  currentTickLower: z.number().int().optional(),
  currentTickUpper: z.number().int().optional(),
});

const ProtectedExecuteBodySchema = z.object({
  pair: z.literal("HBAR-USDC").default("HBAR-USDC"),
  side: z.enum(["SELL_HBAR", "BUY_HBAR"]),
  amountIn: z.number().positive(),
  maxSlippageBps: z.number().positive().max(2_000),
  callerAgentId: z.string().max(200).optional(),
});

const ClaimBodySchema = z.object({
  clearanceId: z.string().min(1).max(64),
  transactionId: z.string().regex(/^\d+\.\d+\.\d+[@-]\d+[.-]\d+$/, "Hedera transaction id"),
});

interface AgentPush {
  snapshot?: MarketSnapshot;
  mandate?: EnsMandate;
  ensSource?: string;
  ensProfile?: unknown;
  latestDecision?: RiskDecision;
  ledgerEntries?: LedgerEntry[];
  treasury?: TreasuryState;
  predictions?: Prediction[];
  scores?: PredictionScore[];
  executions?: ExecutionRecord[];
  hook?: HookStatus | null;
}

export function createGatewayApp(options: GatewayOptions = {}): {
  app: Hono;
  state: GatewayState;
  flush: () => Promise<void>;
} {
  const network = (options.network ?? process.env.X402_NETWORK ?? "hedera:mainnet") as Network;
  const preset = HEDERA_PRESETS[resolveHederaNetwork(network)];
  const operatorAccountId = options.operatorAccountId ?? process.env.HEDERA_OPERATOR_ID ?? "0.0.0";
  const facilitatorUrl =
    options.facilitatorUrl ??
    process.env.BLOCKY402_FACILITATOR_URL ??
    (preset.name === "mainnet" ? "https://api.blocky402.com" : "https://api.testnet.blocky402.com");
  const blockyApiKey = options.blockyApiKey ?? process.env.BLOCKY402_API_KEY;
  const topics = {
    decision: options.hcsDecisionTopicId ?? process.env.HCS_DECISION_TOPIC_ID ?? null,
    pnl: options.hcsPnlTopicId ?? process.env.HCS_PNL_TOPIC_ID ?? null,
    track:
      options.hcsTrackTopicId ??
      process.env.HCS_TRACK_TOPIC_ID ??
      process.env.HCS_DECISION_TOPIC_ID ??
      null,
  };
  const internalSecret = options.internalSecret ?? process.env.INTERNAL_SYNC_SECRET;
  const baseQuoteFeeUsd = options.baseQuoteFeeUsd ?? Number(process.env.X402_BASE_PRICE_USD ?? 0.01);
  const builderAccounts = new Set(
    [
      operatorAccountId,
      ...(options.builderAccountIds ??
        (process.env.BUILDER_ACCOUNT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)),
    ].filter(Boolean)
  );
  const clearanceTtlMs = options.clearanceTtlMs ?? Number(process.env.CLEARANCE_TTL_MS ?? 120_000);
  const maxClearanceNotionalUsd =
    options.maxClearanceNotionalUsd ?? Number(process.env.CLEARANCE_MAX_NOTIONAL_USD ?? 1_000);
  const agentPollIntervalMs =
    options.agentPollIntervalMs ?? Number(process.env.POLL_INTERVAL_MS ?? 60_000);
  const gasFlushIntervalMs = options.gasFlushIntervalMs ?? 10 * 60_000;
  const poolFetcher = options.poolFetcher ?? createSaucerSwapPoolFetcher(preset);
  const mirrorTxFetcher = options.mirrorTxFetcher ?? createMirrorTxFetcher(preset);

  const state = createInitialState(operatorAccountId, baseQuoteFeeUsd);
  const store = new StateStore(
    options.statePath === undefined ? process.env.GATEWAY_STATE_FILE ?? ".parity/gateway-state.json" : options.statePath
  );
  store.load(state);
  recomputeDerived(state, baseQuoteFeeUsd);

  const hcs =
    options.hcsPublisher ??
    new HcsPublisher(network, operatorAccountId, process.env.HEDERA_OPERATOR_KEY);

  const agentOnline = () =>
    state.agentHeartbeatMs !== null && Date.now() - state.agentHeartbeatMs < agentPollIntervalMs * 3 + 30_000;

  // --- on-chain cost accounting -------------------------------------------------------------
  // HCS fees are batched into one ledger entry per interval (publishing every fee individually
  // would itself cost a fee, forever).
  let pendingGas = { hbar: 0, count: 0, lastTx: "" };
  const recordFee = (txId: string, feeHbar: number) => {
    pendingGas.hbar += feeHbar;
    pendingGas.count += 1;
    pendingGas.lastTx = txId;
  };
  const pushLedger = (entry: LedgerEntry) => {
    state.ledger = mergeById(state.ledger, [entry], (e) => e.id);
    recomputeDerived(state, baseQuoteFeeUsd);
    store.scheduleSave(state);
  };
  const publish = async (topicId: string | null, payload: object) => {
    if (!topicId) return null;
    try {
      const res = await hcs.publish(topicId, payload);
      if (res) recordFee(res.transactionId, res.feeHbar);
      return res;
    } catch (err) {
      console.error("[x402-gateway] HCS publish failed:", err);
      return null;
    }
  };
  const flushGas = async () => {
    if (pendingGas.count === 0) return;
    const batch = pendingGas;
    pendingGas = { hbar: 0, count: 0, lastTx: "" };
    const entry: LedgerEntry = {
      id: `gw-gas-${Date.now()}`,
      timestampMs: Date.now(),
      kind: "COST",
      category: "HEDERA_GAS",
      amountUsd: Number((batch.hbar * state.snapshot.saucerSwapPrice).toFixed(6)),
      counterparty: "hedera-network",
      txRef: batch.lastTx,
      onChain: true,
      note: `${batch.count} gateway HCS/transfer fees (${batch.hbar.toFixed(6)} HBAR)`,
    };
    pushLedger(entry);
    await publish(topics.pnl, { schema: "parity.pnl.v1", ...entry });
  };
  const gasTimer = setInterval(() => void flushGas(), gasFlushIntervalMs);
  gasTimer.unref?.();

  // --- x402 --------------------------------------------------------------------------------------
  const facilitator =
    options.facilitatorClient ??
    new HTTPFacilitatorClient({
      url: facilitatorUrl,
      ...(blockyApiKey
        ? {
            createAuthHeaders: async () => {
              const auth = { "X-Api-Key": blockyApiKey };
              return { verify: auth, settle: auth, supported: auth };
            },
          }
        : {}),
    });

  const resourceServer = new x402ResourceServer(facilitator).register(network, new ExactHederaScheme());

  resourceServer.onAfterSettle(async (ctx) => {
    if (!ctx.result.success) return;
    const payer = ctx.result.payer ?? "unknown";
    const isBuilderWallet = builderAccounts.has(payer);
    const asset = String(ctx.requirements.asset ?? preset.x402UsdcTokenId);
    const amountAtomic = String(ctx.requirements.amount ?? "0");
    const rawAmount = Number(amountAtomic);
    const amountUsd =
      asset === "0.0.0"
        ? (rawAmount / 1e8) * state.snapshot.saucerSwapPrice
        : rawAmount / 1e6; // Hedera USDC has 6 decimals
    const headers = (ctx.transportContext as { responseHeaders?: Record<string, string> } | undefined)
      ?.responseHeaders;
    const clearanceId = headers?.["x-parity-clearance-id"];
    const route = headers?.["x-parity-route"] ?? "x402";

    const entry: LedgerEntry = {
      id: `x402-${ctx.result.transaction}`,
      timestampMs: Date.now(),
      kind: "REVENUE",
      category: "X402_FEE",
      amountUsd: Number(amountUsd.toFixed(6)),
      counterparty: payer,
      txRef: ctx.result.transaction,
      isBuilderWallet,
      onChain: true,
      note: `${route}${isBuilderWallet ? " (builder wallet, excluded)" : ""}`,
    };
    pushLedger(entry);

    if (clearanceId) {
      const clearance = state.clearances.find((c) => c.id === clearanceId);
      if (clearance) {
        clearance.payer = payer;
        clearance.paymentTx = ctx.result.transaction;
        clearance.feeAsset = asset;
        clearance.feeAmountAtomic = amountAtomic;
        clearance.feePaidUsd = entry.amountUsd;
        store.scheduleSave(state);
        void publish(topics.pnl, {
          schema: "parity.clearance.v1",
          id: clearance.id,
          payer,
          cleared: clearance.cleared,
          mid: clearance.poolMidPrice,
          guaranteedBps: clearance.guaranteedMaxSlippageBps,
          notionalUsd: clearance.notionalUsd,
          feeUsd: clearance.feePaidUsd,
          paymentTx: clearance.paymentTx,
          expiresAtMs: clearance.expiresAtMs,
          proof: clearance.decisionProofHash,
        });
      }
    }
    void publish(topics.pnl, { schema: "parity.pnl.v1", ...entry });
  });

  const priceOf = (key: keyof GatewayState["pricing"]["pricesUsd"]) => () =>
    `$${state.pricing.pricesUsd[key].toFixed(4)}`;

  const routes: RoutesConfig = {
    "GET /x402/toxicity-quote": {
      accepts: { scheme: "exact", payTo: operatorAccountId, price: priceOf("toxicity-quote"), network },
      description: "Live SaucerSwap V2 LVR toxicity score, safe slippage and dynamic fee, with an on-chain verifiable track record.",
      mimeType: "application/json",
    },
    "POST /x402/rebalance-plan": {
      accepts: { scheme: "exact", payTo: operatorAccountId, price: priceOf("rebalance-plan"), network },
      description: "EV-optimal concentrated-liquidity range (Milionis LVR model), delta-hedge sizing and expected 24h net EV.",
      mimeType: "application/json",
    },
    "POST /x402/protected-execute": {
      accepts: { scheme: "exact", payTo: operatorAccountId, price: priceOf("protected-execute"), network },
      description: "Pre-trade clearance for an HBAR/USDC SaucerSwap swap with a slippage guarantee refunded on-chain if breached.",
      mimeType: "application/json",
    },
  };

  const app = new Hono();
  app.use("*", cors({ origin: "*", exposeHeaders: ["payment-required", "payment-response", "x-parity-clearance-id"] }));

  const guaranteeStats = () => {
    const c = state.clearances;
    const claimed = c.filter((x) => x.claim);
    return {
      issued: c.length,
      cleared: c.filter((x) => x.cleared).length,
      claimed: claimed.length,
      honored: c.filter((x) => x.status === "HONORED").length,
      refunded: c.filter((x) => x.status === "REFUNDED").length,
      refundedUsd: Number(
        c.reduce((s, x) => s + (x.status === "REFUNDED" ? x.claim?.refundAmountUsd ?? 0 : 0), 0).toFixed(6)
      ),
      feesUsd: Number(c.reduce((s, x) => s + (x.payer !== "pending" ? x.feePaidUsd : 0), 0).toFixed(6)),
    };
  };

  app.get("/health", (c) =>
    c.json({
      ok: true,
      service: "parity-x402-gateway",
      network,
      operatorAccountId,
      facilitatorUrl,
      hcsPublisherEnabled: hcs.enabled,
      agentOnline: agentOnline(),
      agentHeartbeatMs: state.agentHeartbeatMs,
    })
  );

  const discoveryCard = () => ({
    schema: "ucp.agent-card.v1",
    name: "Parity",
    description:
      "Autonomous LVR-aware liquidity risk desk on Hedera. Sells toxicity quotes, EV-optimal range plans and guaranteed pre-trade clearances over x402; every decision, forecast and P&L event is anchored to HCS.",
    url: process.env.X402_GATEWAY_URL ?? null,
    identity: {
      ensName: state.mandate.ensName,
      erc8004Registry: state.mandate.erc8004Registry,
      erc8004AgentId: state.mandate.agentId,
      hederaAccountId: operatorAccountId,
      network,
    },
    auditTopics: { decisionsTopicId: topics.decision, pnlTopicId: topics.pnl, trackTopicId: topics.track },
    x402: {
      facilitatorUrl,
      network,
      asset: preset.x402UsdcTokenId,
      endpoints: [
        { method: "GET", path: "/x402/toxicity-quote", priceUsd: state.pricing.pricesUsd["toxicity-quote"], description: "LVR toxicity score (0-100), regime, safe slippage, split count." },
        { method: "POST", path: "/x402/rebalance-plan", priceUsd: state.pricing.pricesUsd["rebalance-plan"], description: "EV-optimal CLMM range + delta-hedge plan." },
        { method: "POST", path: "/x402/protected-execute", priceUsd: state.pricing.pricesUsd["protected-execute"], description: "Guaranteed pre-trade clearance for HBAR/USDC on SaucerSwap V2." },
      ],
      pricing: state.pricing,
    },
    guarantee: {
      policy: "Fee refunded on-chain if a cleared swap by the paying account slips more than guaranteed.",
      claimUrl: "/guarantee/claim",
    },
    trackRecord: state.trackRecord,
    plugin: {
      package: "@parity/hedera-agent-kit-plugin",
      tools: ["parity_check_swap_safety", "parity_get_toxicity_quote", "parity_claim_guarantee"],
    },
  });

  // ERC-8004 registration file (the agent URI registered in the Identity Registry), linking the ENS name,
  // the x402 endpoints and the UCP card. The richer UCP card stays at /.well-known/ucp.
  const registrationFile = () => {
    const base = (process.env.X402_GATEWAY_URL ?? "").replace(/\/$/, "");
    const chainId = Number(process.env.ERC8004_CHAIN_ID ?? 1);
    const registry = process.env.ERC8004_REGISTRY_ADDRESS || ERC8004_IDENTITY_REGISTRIES[chainId];
    const agentId = process.env.ERC8004_AGENT_ID;
    const doc = buildErc8004Registration({
      name: process.env.PARITY_AGENT_NAME ?? "Parity",
      description: discoveryCard().description,
      image: process.env.PARITY_AVATAR_URL || undefined,
      ensName: state.mandate.ensName !== "unconfigured" ? state.mandate.ensName : process.env.ENS_SUBNAME,
      webUrl: process.env.PARITY_WEB_URL || undefined,
      mcpUrl: process.env.PARITY_MCP_URL || undefined,
      a2aUrl: process.env.PARITY_A2A_URL || undefined,
      x402Url: base ? `${base}/x402` : undefined,
      active: !state.bootstrap && state.mandate.active,
      registration: registry && agentId ? { chainId, registry, agentId } : null,
    });
    return {
      ...doc,
      services: [
        ...doc.services,
        ...(base ? [{ name: "UCP", endpoint: `${base}/.well-known/ucp` }] : []),
        { name: "hedera", endpoint: `${network}:${operatorAccountId}` },
      ],
    };
  };

  app.get("/agent.json", (c) => c.json(registrationFile()));
  app.get("/.well-known/agent-registration.json", (c) => c.json(registrationFile()));
  app.get("/.well-known/ucp", (c) => c.json(discoveryCard()));
  app.get("/ucp.json", (c) => c.json(discoveryCard()));

  app.get("/status", (c) =>
    c.json({
      network,
      operatorAccountId,
      hashscanBase: preset.hashscanBase,
      mirrorNodeUrl: preset.mirrorNodeUrl,
      topics,
      agentOnline: agentOnline(),
      agentHeartbeatMs: state.agentHeartbeatMs,
      bootstrap: state.bootstrap,
      snapshot: state.snapshot,
      mandate: state.mandate,
      ensSource: state.ensSource,
      ensProfile: state.ensProfile,
      latestDecision: state.latestDecision,
      economics: state.economics,
      pricing: state.pricing,
      treasury: state.treasury,
      trackRecord: state.trackRecord,
      guarantees: guaranteeStats(),
      predictions: state.predictions.slice(-50),
      scores: state.scores.slice(-50),
      clearances: state.clearances.slice(-50),
      executions: state.executions.slice(-50),
      ledger: state.ledger.slice(-100),
      hook: state.hook,
    })
  );

  app.get("/track-record", (c) =>
    c.json({
      summary: state.trackRecord,
      predictions: state.predictions.slice(-500),
      scores: state.scores.slice(-500),
      topicId: topics.track,
      verifyHint: topics.track
        ? `${preset.mirrorNodeUrl}/api/v1/topics/${topics.track}/messages?order=desc&limit=100`
        : null,
    })
  );

  app.get("/guarantees", (c) => c.json({ clearances: state.clearances.slice(-200), stats: guaranteeStats() }));
  app.get("/guarantees/:id", (c) => {
    const found = state.clearances.find((x) => x.id === c.req.param("id"));
    return found ? c.json(found) : c.json({ error: "Unknown clearance" }, 404);
  });

  const claimsInFlight = new Set<string>();
  app.post("/guarantee/claim", async (c) => {
    const parsed = ClaimBodySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: z.treeifyError(parsed.error) }, 400);
    const clearance = state.clearances.find((x) => x.id === parsed.data.clearanceId);
    if (!clearance) return c.json({ error: "Unknown clearance" }, 404);
    if (clearance.payer === "pending") return c.json({ error: "Clearance payment not settled" }, 409);
    if (claimsInFlight.has(clearance.id)) return c.json({ error: "Claim already in progress" }, 409);

    claimsInFlight.add(clearance.id);
    try {
      const transactions = await mirrorTxFetcher(parsed.data.transactionId);
      const result = evaluateGuaranteeClaim({
        clearance,
        transactionId: parsed.data.transactionId,
        transactions,
        usdTokenId: preset.poolUsdTokenId,
        usdDecimals: preset.poolUsdDecimals,
        whbarTokenId: preset.whbarTokenId,
        nowMs: Date.now(),
      });

      if (result.status === "REJECTED") {
        // Rejections don't consume the clearance unless it was already final.
        return c.json(result, 422);
      }

      if (result.status === "REFUNDED") {
        try {
          const refund = await hcs.refund(
            clearance.payer,
            clearance.feeAsset,
            clearance.feeAmountAtomic,
            `Parity guarantee refund ${clearance.id}`
          );
          recordFee(refund.transactionId, refund.feeHbar);
          result.refundTx = refund.transactionId;
          pushLedger({
            id: `refund-${clearance.id}`,
            timestampMs: Date.now(),
            kind: "COST",
            category: "GUARANTEE_REFUND",
            amountUsd: clearance.feePaidUsd,
            counterparty: clearance.payer,
            txRef: refund.transactionId,
            onChain: true,
            note: `Slippage ${result.realizedSlippageBps} bps > ${clearance.guaranteedMaxSlippageBps} bps`,
          });
        } catch (err) {
          return c.json({ ...result, status: "REFUNDED", error: `Refund owed but transfer failed: ${(err as Error).message}` }, 502);
        }
      }

      clearance.status = result.status;
      clearance.claim = result;
      store.scheduleSave(state);
      void publish(topics.pnl, {
        schema: "parity.refund.v1",
        clearanceId: clearance.id,
        payer: clearance.payer,
        status: result.status,
        swapTx: result.transactionId,
        realizedSlippageBps: result.realizedSlippageBps,
        guaranteedMaxSlippageBps: clearance.guaranteedMaxSlippageBps,
        refundTx: result.refundTx ?? null,
        refundAmountUsd: result.refundAmountUsd ?? 0,
      });
      return c.json(result);
    } finally {
      claimsInFlight.delete(clearance.id);
    }
  });

  app.post("/internal/snapshot", async (c) => {
    if (internalSecret) {
      if (c.req.header("x-parity-secret") !== internalSecret) return c.json({ error: "Unauthorized" }, 401);
    } else if (!isLoopbackCaller(c.env)) {
      // Without a shared secret only the local agent may replace the state the gateway sells.
      return c.json({ error: "Set INTERNAL_SYNC_SECRET to accept snapshots from another host" }, 403);
    }
    const body = (await c.req.json()) as AgentPush;

    if (body.snapshot) state.snapshot = body.snapshot;
    if (body.mandate) state.mandate = body.mandate;
    if (body.ensSource) state.ensSource = body.ensSource;
    if (body.ensProfile !== undefined) state.ensProfile = body.ensProfile;
    if (body.latestDecision) state.latestDecision = body.latestDecision;
    if (body.treasury) state.treasury = body.treasury;
    if (body.hook !== undefined) state.hook = body.hook;
    state.ledger = mergeById(state.ledger, body.ledgerEntries, (e) => e.id);
    state.predictions = mergeById(state.predictions, body.predictions, (p) => p.id);
    state.scores = mergeById(state.scores, body.scores, (s) => s.predictionId);
    state.executions = mergeById(state.executions, body.executions, (e) => e.id);
    state.bootstrap = false;
    state.agentHeartbeatMs = Date.now();
    recomputeDerived(state, baseQuoteFeeUsd);
    store.scheduleSave(state);

    // The agent runs on the unified books (its costs + the gateway's revenue).
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    return c.json({
      ok: true,
      economics: state.economics,
      trackRecord: state.trackRecord,
      pricing: state.pricing,
      // Revenue (and gateway-side costs) the agent cannot see itself, for its runway estimate.
      recentRevenue: state.ledger.filter(
        (e) => e.timestampMs >= dayAgo && (e.kind === "REVENUE" || e.category === "GUARANTEE_REFUND" || e.id.startsWith("gw-gas-"))
      ),
    });
  });

  app.use(
    "/x402/*",
    paymentMiddleware(
      routes,
      resourceServer,
      undefined,
      undefined,
      // Always sync: the middleware initialises lazily on the first paid request and retries until the
      // facilitator answers. (Disabling it leaves the server without supported kinds => HTTP 500.)
      options.syncFacilitatorOnStart ?? true
    )
  );

  app.get("/x402/toxicity-quote", (c) => {
    if (state.bootstrap) return c.json({ error: "Risk agent warming up; you were not charged." }, 503);
    const quote = scorePoolToxicity(state.snapshot);
    c.header("x-parity-route", "toxicity-quote");
    return c.json({
      provider: state.mandate.ensName,
      hederaAccountId: operatorAccountId,
      quote,
      referencePrice: state.snapshot.referencePrice,
      venuePrice: state.snapshot.saucerSwapPrice,
      provenance: state.snapshot.provenance,
      trackRecord: state.trackRecord,
      pricing: state.pricing,
      decisionProofHash: state.latestDecision.decisionProofHash,
    });
  });

  app.post("/x402/rebalance-plan", async (c) => {
    if (state.bootstrap) return c.json({ error: "Risk agent warming up; you were not charged." }, 503);
    const parsed = RebalancePlanBodySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: z.treeifyError(parsed.error) }, 400);
    const snapshot: MarketSnapshot = { ...state.snapshot, ...parsed.data };
    const quote = scorePoolToxicity(snapshot);
    const plan = buildRebalancePlan(snapshot, quote);
    c.header("x-parity-route", "rebalance-plan");
    return c.json({ provider: state.mandate.ensName, quote, plan });
  });

  app.post("/x402/protected-execute", async (c) => {
    if (state.bootstrap) return c.json({ error: "Risk agent warming up; you were not charged." }, 503);
    const parsed = ProtectedExecuteBodySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: z.treeifyError(parsed.error) }, 400);

    let pool;
    try {
      pool = await poolFetcher();
    } catch (err) {
      // >= 400 cancels settlement: the caller is not charged when we cannot price the trade.
      return c.json({ error: `Execution pool unavailable: ${(err as Error).message}` }, 503);
    }

    const outcome = buildClearance(parsed.data, {
      pool,
      whbarTokenId: preset.whbarTokenId,
      network,
      quote: scorePoolToxicity(state.snapshot),
      mandate: state.mandate,
      agentOnline: agentOnline(),
      nowMs: Date.now(),
      ttlMs: clearanceTtlMs,
      maxClearanceNotionalUsd,
      feeUsd: state.pricing.pricesUsd["protected-execute"],
    });
    state.clearances = mergeById(state.clearances, [outcome.clearance], (x) => x.id);
    store.scheduleSave(state);

    c.header("x-parity-clearance-id", outcome.clearance.id);
    c.header("x-parity-route", "protected-execute");
    const quote = scorePoolToxicity(state.snapshot);
    return c.json({
      cleared: outcome.cleared,
      reasons: outcome.reasons,
      clearance: outcome.clearance,
      expectedCost: outcome.expectedCost,
      toxicity: { score: quote.toxicityScore, regime: quote.regime },
      recommendedSplitCount: quote.recommendedSplitCount,
      guarantee: {
        maxSlippageBps: outcome.clearance.guaranteedMaxSlippageBps,
        validUntilMs: outcome.clearance.expiresAtMs,
        claimUrl: "/guarantee/claim",
        policy: outcome.guaranteePolicy,
      },
    });
  });

  const flush = async () => {
    await flushGas();
    store.saveNow(state);
  };

  return { app, state, flush };
}
