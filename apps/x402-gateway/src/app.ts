import { createHash } from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  HTTPFacilitatorClient,
  x402ResourceServer,
  type FacilitatorClient,
  type RoutesConfig,
} from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { paymentMiddleware } from "@x402/hono";
import {
  PAYMENT_IDENTIFIER,
  PAYMENT_ID_MAX_LENGTH,
  PAYMENT_ID_MIN_LENGTH,
  PAYMENT_ID_PATTERN,
  declarePaymentIdentifierExtension,
  extractPaymentIdentifier,
  paymentIdentifierResourceServerExtension,
} from "@x402/extensions/payment-identifier";
import type { Network } from "@x402/core/types";
import { z } from "zod";
import {
  HEDERA_PRESETS,
  buildRebalancePlan,
  evaluateGuaranteeClaim,
  resolveHederaNetwork,
  scorePoolToxicity,
  viewHbarPool,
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
  type DecisionAnchor,
  type GatewayState,
  type HookStatus,
} from "./state.js";

export interface GatewayOptions {
  /** Offer native HBAR (asset 0.0.0) on Hedera next to USDC, priced from the live pool. Default on (X402_ACCEPT_HBAR=false to disable). */
  acceptHbar?: boolean;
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
  /** A toxicity quote older than this is not sold (the buyer is not charged). */
  quoteMaxAgeMs?: number;
  /**
   * Optional second payment rail for EVM-only agent wallets: x402 "exact" in USDC on an EVM network
   * (default Base, eip155:8453) through an EVM facilitator (default PayAI). Off unless evmPayTo is set.
   */
  evmPayTo?: string;
  evmNetwork?: Network;
  evmFacilitatorUrl?: string;
  evmFacilitatorClient?: FacilitatorClient;
}

/** Snapshot inputs a toxicity quote is computed from; desk-internal ones (inventory, range) are not sold. */
const QUOTE_INPUTS: Record<string, string> = {
  saucerSwapPrice: "venuePrice",
  referencePrice: "referencePrice",
  volatility: "volatility",
  orderFlow: "orderFlow",
  feeApr: "feeApr",
};

const MAX_DECISION_PROOFS = 2_000;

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
  decisionAnchor?: DecisionAnchor | null;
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
  // EVM addresses compare case-insensitively.
  const accountKey = (a: string) => (a.startsWith("0x") ? a.toLowerCase() : a);
  const builderAccounts = new Set(
    [
      operatorAccountId,
      ...(options.builderAccountIds ??
        (process.env.BUILDER_ACCOUNT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)),
    ]
      .filter(Boolean)
      .map(accountKey)
  );
  const evmPayTo = (options.evmPayTo ?? process.env.X402_EVM_PAY_TO ?? "").trim() || null;
  const acceptHbar = options.acceptHbar ?? process.env.X402_ACCEPT_HBAR !== "false";
  if (evmPayTo && !/^0x[0-9a-fA-F]{40}$/.test(evmPayTo)) throw new Error("X402_EVM_PAY_TO must be a 0x address");
  const evmNetwork = (options.evmNetwork ?? process.env.X402_EVM_NETWORK ?? "eip155:8453") as Network;
  const evmFacilitatorUrl = options.evmFacilitatorUrl ?? process.env.X402_EVM_FACILITATOR_URL ?? "https://facilitator.payai.network";
  const clearanceTtlMs = options.clearanceTtlMs ?? Number(process.env.CLEARANCE_TTL_MS ?? 120_000);
  const maxClearanceNotionalUsd =
    options.maxClearanceNotionalUsd ?? Number(process.env.CLEARANCE_MAX_NOTIONAL_USD ?? 1_000);
  const agentPollIntervalMs =
    options.agentPollIntervalMs ?? Number(process.env.POLL_INTERVAL_MS ?? 60_000);
  const gasFlushIntervalMs = options.gasFlushIntervalMs ?? 10 * 60_000;
  // The agent rescores every poll interval and a cycle takes a while: allow two cycles plus slack.
  const quoteMaxAgeMs =
    options.quoteMaxAgeMs ?? Number(process.env.QUOTE_MAX_AGE_MS ?? agentPollIntervalMs * 2 + 60_000);
  const publicBase = (process.env.X402_GATEWAY_URL ?? "").replace(/\/$/, "");
  /** Display metadata for the asset, so generic x402 wallets can show "0.0247 USDC" instead of atomic units. */
  const assetMeta = { name: "USD Coin", symbol: "USDC", decimals: 6, tokenId: preset.x402UsdcTokenId };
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

  // Each network settles through the facilitator that supports it: Blocky402 for Hedera, an EVM facilitator for Base.
  const evmFacilitator = evmPayTo ? options.evmFacilitatorClient ?? new HTTPFacilitatorClient({ url: evmFacilitatorUrl }) : null;
  const resourceServer = new x402ResourceServer(evmFacilitator ? [facilitator, evmFacilitator] : facilitator).register(
    network,
    new ExactHederaScheme()
  );
  if (evmPayTo) resourceServer.register(evmNetwork, new ExactEvmScheme());
  resourceServer.registerExtension(paymentIdentifierResourceServerExtension);

  resourceServer.onAfterSettle(async (ctx) => {
    if (!ctx.result.success) return;
    const payer = ctx.result.payer ?? "unknown";
    const isBuilderWallet = builderAccounts.has(accountKey(payer));
    const paidOn = String(ctx.requirements.network ?? network);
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
    const quoteId = headers?.["x-parity-quote-id"];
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
      note: `${route}${quoteId ? ` ${quoteId}` : ""}${paidOn !== network ? ` via ${paidOn}` : ""}${isBuilderWallet ? " (builder wallet, excluded)" : ""}`,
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

  const hederaOption = (key: keyof GatewayState["pricing"]["pricesUsd"]) => ({
    scheme: "exact", payTo: operatorAccountId, price: priceOf(key), network, extra: assetMeta,
  });
  /** The same USD price in native HBAR, converted at the desk's latest SaucerSwap mid and rounded up to the tinybar. */
  const hbarPriceUsd = () => (state.snapshot.saucerSwapPrice > 0 ? state.snapshot.saucerSwapPrice : 0);
  const tinybarFor = (usd: number) => {
    const px = hbarPriceUsd();
    // During bootstrap there is no price yet; every paid route answers 503 then, which cancels settlement.
    return px > 0 ? Math.ceil((usd / px) * 1e8) : Math.ceil(usd * 1e10);
  };
  const hbarOption = (key: keyof GatewayState["pricing"]["pricesUsd"]) => ({
    scheme: "exact",
    payTo: operatorAccountId,
    network,
    price: () => ({
      asset: "0.0.0",
      amount: String(tinybarFor(state.pricing.pricesUsd[key])),
      extra: { name: "HBAR", symbol: "HBAR", decimals: 8, usdPrice: state.pricing.pricesUsd[key], hbarUsd: hbarPriceUsd(), priceSource: "SaucerSwap V2 HBAR/USDC mid" },
    }),
  });
  // Hedera USDC first, then native HBAR for agents that hold no USDC, then USDC on Base for EVM wallets.
  // protected-execute stays USDC on Hedera only: its guarantee is refunded in the asset it was paid in, on Hedera.
  const accepts = (key: keyof GatewayState["pricing"]["pricesUsd"]) => [
    hederaOption(key),
    ...(acceptHbar ? [hbarOption(key)] : []),
    ...(evmPayTo ? [{ scheme: "exact", payTo: evmPayTo, price: priceOf(key), network: evmNetwork }] : []),
  ];
  // Retry-safe: a buyer that repeats a paid request with the same payment id gets the paid answer back, not a new charge.
  const retrySafe = { [PAYMENT_IDENTIFIER]: declarePaymentIdentifierExtension(false) };

  const routes: RoutesConfig = {
    "GET /x402/toxicity-quote": {
      accepts: accepts("toxicity-quote"),
      extensions: retrySafe,
      description:
        "Live SaucerSwap V2 LVR toxicity score, safe slippage, split count and dynamic fee for HBAR/USDC, with its age, validity window and the HCS anchor of the decision proof.",
      mimeType: "application/json",
    },
    "POST /x402/rebalance-plan": {
      accepts: accepts("rebalance-plan"),
      extensions: retrySafe,
      description: "EV-optimal concentrated-liquidity range (Milionis LVR model), delta-hedge sizing and expected 24h net EV.",
      mimeType: "application/json",
    },
    "POST /x402/protected-execute": {
      accepts: hederaOption("protected-execute"),
      extensions: retrySafe,
      description: "Pre-trade clearance for an HBAR/USDC SaucerSwap swap with a slippage guarantee refunded on-chain if breached.",
      mimeType: "application/json",
    },
  };

  const app = new Hono();
  app.use("*", cors({ origin: "*", exposeHeaders: ["payment-required", "payment-response", "x-parity-quote-id", "x-parity-quote-valid-until", "x-parity-clearance-id", "x-parity-idempotent-replay", "idempotency-key"] }));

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
      assetMeta,
      // Every way to pay: Hedera USDC on every route, native HBAR and USDC on an EVM network where enabled.
      rails: [
        { network, asset: preset.x402UsdcTokenId, payTo: operatorAccountId, facilitatorUrl, routes: ["toxicity-quote", "rebalance-plan", "protected-execute"] },
        ...(acceptHbar ? [{ network, asset: "0.0.0", symbol: "HBAR", payTo: operatorAccountId, facilitatorUrl, pricedAt: "SaucerSwap V2 HBAR/USDC mid, rounded up to the tinybar", routes: ["toxicity-quote", "rebalance-plan"] }] : []),
        ...(evmPayTo ? [{ network: evmNetwork, asset: "USDC", payTo: evmPayTo, facilitatorUrl: evmFacilitatorUrl, routes: ["toxicity-quote", "rebalance-plan"] }] : []),
      ],
      verifyUrl: "/verify/decision/{decisionProofHash}",
      retries: {
        safe: true,
        how: "Send the same Idempotency-Key header (or x402 payment-identifier id), 16-128 chars of [A-Za-z0-9_-], with the same request. A retry returns the paid reply and its original PAYMENT-RESPONSE with x-parity-idempotent-replay: true, and nothing is settled again. The same key on a different request gets 422. Replies are kept 24h.",
        extension: PAYMENT_IDENTIFIER,
      },
      endpoints: [
        { method: "GET", path: "/x402/toxicity-quote", priceUsd: state.pricing.pricesUsd["toxicity-quote"], description: "LVR toxicity score (0-100), regime, safe slippage, split count, freshness and proof anchor.", responseHeaders: ["payment-response", "x-parity-quote-id"] },
        { method: "POST", path: "/x402/rebalance-plan", priceUsd: state.pricing.pricesUsd["rebalance-plan"], description: "EV-optimal CLMM range + delta-hedge plan.", responseHeaders: ["payment-response"] },
        { method: "POST", path: "/x402/protected-execute", priceUsd: state.pricing.pricesUsd["protected-execute"], description: "Guaranteed pre-trade clearance for HBAR/USDC on SaucerSwap V2.", responseHeaders: ["payment-response", "x-parity-clearance-id"] },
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

  // --- decision proof verification --------------------------------------------------------------
  const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
  const anchorLinks = (a: DecisionAnchor) => ({
    ...a,
    mirrorMessageUrl: `${preset.mirrorNodeUrl}/api/v1/topics/${a.topicId}/messages/${a.sequenceNumber}`,
    hashscanUrl: a.consensusTimestamp ? `${preset.hashscanBase}/transaction/${a.consensusTimestamp}` : null,
  });
  /** Everything a buyer needs to check a decision proof without trusting this server. */
  const verificationFor = (hash: string) => {
    const rec = state.decisionProofs.find((p) => p.decisionProofHash === hash);
    return {
      decisionProofHash: hash,
      algorithm: "sha256(proofPayload as UTF-8), hex",
      proofPayload: rec?.proofPayload ?? null,
      hcsAnchor: rec?.anchor ? anchorLinks(rec.anchor) : null,
      howToVerify: [
        "Recompute sha256 over proofPayload exactly as given; it must equal decisionProofHash.",
        "Fetch hcsAnchor.mirrorMessageUrl, base64-decode .message: its decisionProofHash must match, and its consensus_timestamp proves when it was published.",
        "The predictions behind trackRecord are published to trackRecord.topicId; trackRecord.url lists them with their scores.",
      ],
      verifyUrl: `${publicBase}/verify/decision/${hash}`,
      trackRecord: {
        topicId: topics.track,
        url: `${publicBase}/track-record`,
        mirrorUrl: topics.track ? `${preset.mirrorNodeUrl}/api/v1/topics/${topics.track}/messages?order=desc&limit=100` : null,
      },
    };
  };

  /** Compares the numbers sold in a quote with the `sold` block the decision proof hashed (and HCS anchored). */
  const SOLD_KEYS = ["regime", "recommendedDynamicFeeBps", "maxSafeSlippageBps", "recommendedSplitCount", "recommendedTickHalfWidth"] as const;
  const soldParamsCheck = (quote: ReturnType<typeof scorePoolToxicity>, proofPayload: string | undefined) => {
    let committed: Record<string, unknown> | undefined;
    try {
      committed = proofPayload ? (JSON.parse(proofPayload) as { sold?: Record<string, unknown> }).sold : undefined;
    } catch {
      committed = undefined;
    }
    if (!committed) return { committed: false, matches: null, fields: SOLD_KEYS };
    const mismatched = SOLD_KEYS.filter((k) => committed![k] !== quote[k]);
    return { committed: true, matches: mismatched.length === 0, fields: SOLD_KEYS, mismatched };
  };

  app.get("/verify/decision", (c) => c.json(verificationFor(state.latestDecision.decisionProofHash)));
  app.get("/verify/decision/:hash", (c) => {
    const hash = c.req.param("hash").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash)) return c.json({ error: "Expected a 64-character hex sha256" }, 400);
    const v = verificationFor(hash);
    if (!v.proofPayload && !v.hcsAnchor) {
      return c.json(
        {
          error: "This gateway no longer holds that proof (it keeps the most recent ones). Search the decisions topic instead.",
          decisionsTopicId: topics.decision,
          mirrorUrl: topics.decision ? `${preset.mirrorNodeUrl}/api/v1/topics/${topics.decision}/messages?order=desc&limit=100` : null,
        },
        404
      );
    }
    return c.json({ ...v, recomputedHash: v.proofPayload ? sha256(v.proofPayload) : null, matches: v.proofPayload ? sha256(v.proofPayload) === hash : null });
  });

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
    if (body.latestDecision) {
      state.latestDecision = body.latestDecision;
      const d = body.latestDecision;
      const anchor = body.decisionAnchor?.decisionProofHash === d.decisionProofHash ? body.decisionAnchor : null;
      const prev = state.decisionProofs.find((p) => p.decisionProofHash === d.decisionProofHash);
      state.decisionProofs = mergeById(
        state.decisionProofs,
        [
          {
            decisionProofHash: d.decisionProofHash,
            proofPayload: d.proofPayload ?? prev?.proofPayload ?? null,
            evaluatedAtMs: d.evaluatedAtMs,
            finalAction: d.finalAction,
            anchor: anchor ?? prev?.anchor ?? null,
          },
        ],
        (p) => p.decisionProofHash
      ).slice(-MAX_DECISION_PROOFS);
    }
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

  /**
   * Idempotent retries. The payment id comes from the Idempotency-Key header or from the x402 payment-identifier
   * extension inside the signed payment. A paid reply is stored under (method, path, query, id, body); a retry of the
   * same request gets that reply and its original PAYMENT-RESPONSE receipt back before any payment is asked for or
   * settled. Reusing an id for a different request is refused with 422 and the original receipt. Nothing is charged
   * on any of these paths.
   */
  const REPLY_TTL_MS = 24 * 60 * 60 * 1000;
  const MAX_REPLIES = 2_000;
  const inFlight = new Set<string>();
  const paymentIdOf = (header: (name: string) => string | undefined): string | null => {
    const explicit = header("idempotency-key") ?? header("x-idempotency-key");
    if (explicit !== undefined) return explicit.trim();
    const signed = header("payment-signature") ?? header("x-payment");
    if (!signed) return null;
    try {
      return extractPaymentIdentifier(JSON.parse(Buffer.from(signed, "base64").toString("utf8")), false);
    } catch {
      return null;
    }
  };
  const receiptTx = (paymentResponse: string | undefined) => {
    if (!paymentResponse) return null;
    try {
      return (JSON.parse(Buffer.from(paymentResponse, "base64").toString("utf8")) as { transaction?: string }).transaction ?? null;
    } catch {
      return null;
    }
  };
  // The quote id changes only when the desk rescores. It rides on the free 402, so a buyer holding
  // that id already has this data and need not pay again.
  const currentQuoteId = () =>
    `q_${sha256(`${state.snapshot.poolId}|${state.snapshot.timestampMs}|${state.latestDecision.decisionProofHash}`).slice(0, 16)}`;
  app.use("/x402/toxicity-quote", async (c, next) => {
    await next();
    if (c.res.status === 402 && !state.bootstrap) {
      c.res.headers.set("x-parity-quote-id", currentQuoteId());
      c.res.headers.set("x-parity-quote-valid-until", String(state.snapshot.timestampMs + quoteMaxAgeMs));
    }
  });
  app.use("/x402/*", async (c, next) => {
    const id = paymentIdOf((n) => c.req.header(n));
    if (id === null) return next();
    if (id.length < PAYMENT_ID_MIN_LENGTH || id.length > PAYMENT_ID_MAX_LENGTH || !PAYMENT_ID_PATTERN.test(id)) {
      return c.json(
        { error: `Idempotency-Key must be ${PAYMENT_ID_MIN_LENGTH}-${PAYMENT_ID_MAX_LENGTH} characters of A-Z, a-z, 0-9, _ or -. You were not charged.` },
        400
      );
    }
    const url = new URL(c.req.url);
    const body = c.req.method === "GET" || c.req.method === "HEAD" ? "" : await c.req.raw.clone().text();
    const key = sha256(`${c.req.method}|${url.pathname}|${url.search}|${id}|${body}`);
    const idKey = sha256(`${url.pathname}|${id}`);
    const now = Date.now();
    state.paidReplies = state.paidReplies.filter((r) => now - r.storedAtMs < REPLY_TTL_MS).slice(-MAX_REPLIES);

    const hit = state.paidReplies.find((r) => r.key === key);
    if (hit) {
      const { "x-parity-id-key": _internal, ...replayHeaders } = hit.headers;
      return new Response(hit.body, {
        status: hit.status,
        headers: { ...replayHeaders, "content-type": hit.contentType, "x-parity-idempotent-replay": "true", "idempotency-key": id },
      });
    }
    const conflict = state.paidReplies.find((r) => r.headers["x-parity-id-key"] === idKey);
    if (conflict) {
      return c.json(
        {
          error: "This Idempotency-Key was already used for a different request to this route. You were not charged; use a new key.",
          originalPaymentTx: receiptTx(conflict.headers["payment-response"]),
          originalStoredAtMs: conflict.storedAtMs,
        },
        422
      );
    }
    if (inFlight.has(key)) {
      return c.json({ error: "A request with this Idempotency-Key is still being processed. You were not charged; retry in a moment." }, 409);
    }
    inFlight.add(key);
    try {
      await next();
    } finally {
      inFlight.delete(key);
    }
    const paymentResponse = c.res.headers.get("payment-response") ?? undefined;
    if (c.res.status < 400 && paymentResponse) {
      const headers: Record<string, string> = { "payment-response": paymentResponse, "x-parity-id-key": idKey };
      for (const h of ["x-parity-quote-id", "x-parity-quote-valid-until", "x-parity-clearance-id", "x-parity-route"]) {
        const v = c.res.headers.get(h);
        if (v) headers[h] = v;
      }
      state.paidReplies.push({
        key,
        route: url.pathname,
        status: c.res.status,
        contentType: c.res.headers.get("content-type") ?? "application/json",
        body: await c.res.clone().text(),
        headers,
        storedAtMs: Date.now(),
      });
      store.scheduleSave(state);
    }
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

  /** Live venue mid from the execution pool, to show how far the market moved since the quote was scored. */
  const liveVenueCheck = async (scoredPrice: number) => {
    try {
      const pool = await Promise.race([
        poolFetcher(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2_000)),
      ]);
      const price = viewHbarPool(pool, preset.whbarTokenId).midUsdPerHbar;
      return {
        venuePrice: Number(price.toPrecision(8)),
        driftBps: Number((((price - scoredPrice) / scoredPrice) * 10_000).toFixed(1)),
        checkedAtMs: Date.now(),
      };
    } catch {
      return null;
    }
  };

  app.get("/x402/toxicity-quote", async (c) => {
    if (state.bootstrap) return c.json({ error: "Risk agent warming up; you were not charged." }, 503);
    const snapshot = state.snapshot;
    const servedAtMs = Date.now();
    const ageMs = servedAtMs - snapshot.timestampMs;
    if (ageMs > quoteMaxAgeMs) {
      // >= 400 cancels settlement: a stale quote is never sold.
      return c.json(
        { error: `No fresh quote: the desk last scored the pool ${Math.round(ageMs / 1000)}s ago. You were not charged; retry shortly.` },
        503
      );
    }
    const quote = scorePoolToxicity(snapshot);
    const decision = state.latestDecision;
    const quoteId = currentQuoteId();
    const provenance = Object.fromEntries(
      Object.entries(snapshot.provenance ?? {})
        .filter(([k]) => k in QUOTE_INPUTS)
        .map(([k, v]) => [QUOTE_INPUTS[k], v])
    );
    c.header("x-parity-route", "toxicity-quote");
    c.header("x-parity-quote-id", quoteId);
    c.header("x-parity-quote-valid-until", String(snapshot.timestampMs + quoteMaxAgeMs));
    return c.json({
      quoteId,
      provider: state.mandate.ensName,
      hederaAccountId: operatorAccountId,
      quote,
      freshness: {
        scoredAtMs: snapshot.timestampMs,
        servedAtMs,
        ageMs,
        validUntilMs: snapshot.timestampMs + quoteMaxAgeMs,
        maxAgeMs: quoteMaxAgeMs,
        rescoreIntervalMs: agentPollIntervalMs,
        // null when the pool API did not answer in time; the quote itself is unaffected.
        liveVenueCheck: await liveVenueCheck(snapshot.saucerSwapPrice),
      },
      referencePrice: snapshot.referencePrice,
      venuePrice: snapshot.saucerSwapPrice,
      provenance,
      trackRecord: state.trackRecord,
      pricing: state.pricing,
      decisionProofHash: decision.decisionProofHash,
      verification: { ...verificationFor(decision.decisionProofHash), soldParams: soldParamsCheck(quote, decision.proofPayload) },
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
