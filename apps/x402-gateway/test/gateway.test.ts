import assert from "node:assert/strict";
import test from "node:test";
import type { FacilitatorClient } from "@x402/core/server";
import { createGatewayApp } from "../dist/app.js";
import { buildClearance } from "../dist/clearance.js";
import type { HcsPublisher } from "../dist/hcs.js";
import {
  scorePoolToxicity,
  type EnsMandate,
  type MarketSnapshot,
  type MirrorTransactionLike,
} from "@parity/quant-kernel";

const mockFacilitator: FacilitatorClient = {
  verify: async () => ({ isValid: true }),
  settle: async () => ({
    success: true,
    transaction: "0.0.100000@1796412000.0",
    network: "hedera:mainnet",
    payer: "0.0.888888",
  }),
  getSupported: async () => ({
    kinds: [{ x402Version: 2, scheme: "exact", network: "hedera:mainnet", extra: { feePayer: "0.0.555555" } }],
    extensions: [],
    signers: {},
  }),
};

// Real SaucerSwap V2 mainnet pool 9 state (USDC token0 / WHBAR token1).
const pool = {
  id: 9,
  contractId: "0.0.3964804",
  tokenA: { id: "0.0.456858", symbol: "USDC", decimals: 6 },
  tokenB: { id: "0.0.1456986", symbol: "HBAR", decimals: 8 },
  fee: 1500,
  tickCurrent: 76649,
  liquidity: "394780424949425",
  sqrtRatioX96: "3657713736028631356978378059196",
};

const mandate: EnsMandate = {
  ensName: "desk.parity.eth",
  agentId: "1",
  erc8004Registry: "0x8004",
  hederaAccountId: "0.0.100000",
  active: true,
  revoked: false,
  maxLtvBps: 6500,
  maxNotionalUsd: 100,
  maxSlippageBps: 60,
  minRebalanceEvUsd: 0.01,
  allowedPools: ["saucerswap-hbar-usdc-v2"],
  updatedAtBlock: 1,
};

const snapshot: MarketSnapshot = {
  poolId: "saucerswap-hbar-usdc-v2",
  pair: "HBAR-USDC",
  timestampMs: Date.now(),
  saucerSwapPrice: 0.04691,
  referencePrice: 0.0469,
  referenceSource: "kraken",
  recentLogReturns: Array.from({ length: 50 }, (_, i) => (i % 2 ? 0.001 : -0.001)),
  sampleIntervalMs: 300_000,
  orderFlowImbalance: 0.1,
  poolLiquidityUsd: 2_700_000,
  positionNotionalUsd: 50,
  positionDeltaRatio: 0,
  bonzoCollateralUsd: 0,
  bonzoDebtUsd: 0,
  bonzoBorrowAprBps: 0,
  projected24hFeeAprBps: 2000,
  estimatedGasUsd: 0.002,
  currentTick: 76649,
  currentTickLower: 76500,
  currentTickUpper: 76800,
};

function fakeHcs(): HcsPublisher & { refunds: unknown[]; published: unknown[] } {
  const refunds: unknown[] = [];
  const published: unknown[] = [];
  return {
    enabled: true,
    refunds,
    published,
    publish: async (_topic: string, payload: object) => {
      published.push(payload);
      return { transactionId: "0.0.100000@1.1", feeHbar: 0.002 };
    },
    publishLedgerEntry: async () => null,
    refund: async (...args: unknown[]) => {
      refunds.push(args);
      return { transactionId: "0.0.100000@1796400300.000000001", feeHbar: 0.001 };
    },
  } as unknown as HcsPublisher & { refunds: unknown[]; published: unknown[] };
}

function makeApp(extra: Parameters<typeof createGatewayApp>[0] = {}) {
  return createGatewayApp({
    network: "hedera:mainnet",
    operatorAccountId: "0.0.100000",
    facilitatorClient: mockFacilitator,
    syncFacilitatorOnStart: true,
    statePath: null,
    hcsPublisher: fakeHcs(),
    poolFetcher: async () => pool,
    hcsPnlTopicId: "0.0.2",
    ...extra,
  });
}

test("serves UCP discovery card and enforces x402 payment challenges", async () => {
  const { app } = makeApp();
  const ucp = (await (await app.request("/.well-known/ucp")).json()) as {
    name: string;
    x402: { endpoints: unknown[]; asset: string };
    guarantee: unknown;
  };
  assert.equal(ucp.name, "Parity");
  assert.equal(ucp.x402.endpoints.length, 3);
  assert.equal(ucp.x402.asset, "0.0.456858");
  assert.ok(ucp.guarantee);

  const reg = (await (await app.request("/agent.json")).json()) as { type: string; services: Array<{ name: string }> };
  assert.match(reg.type, /eip-8004|erc-8004|registration/i);
  assert.ok(reg.services.some((s) => s.name === "hedera"));

  const quote = await app.request("/x402/toxicity-quote?pair=HBAR-USDC");
  assert.equal(quote.status, 402);
  assert.ok(quote.headers.get("payment-required"));

  const exec = await app.request("/x402/protected-execute", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ side: "SELL_HBAR", amountIn: 10, maxSlippageBps: 50 }),
  });
  assert.equal(exec.status, 402);
});

test("status reports bootstrap until the agent pushes, then unified economics", async () => {
  const { app } = makeApp();
  const before = (await (await app.request("/status")).json()) as { bootstrap: boolean; agentOnline: boolean; mandate: EnsMandate };
  assert.equal(before.bootstrap, true);
  assert.equal(before.agentOnline, false);
  assert.equal(before.mandate.active, false, "fails closed before the agent reads ENS");

  const push = await app.request("/internal/snapshot", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      snapshot,
      mandate,
      ensSource: "live",
      ledgerEntries: [
        { id: "c1", timestampMs: Date.now(), kind: "COST", category: "HEDERA_GAS", amountUsd: 0.001, counterparty: "hedera", txRef: "0.0.1@1.1", onChain: true },
      ],
      predictions: [],
      scores: [],
    }),
  });
  const pushed = (await push.json()) as { economics: { totalCostUsd: number } };
  assert.equal(pushed.economics.totalCostUsd, 0.001);
  const after = (await (await app.request("/status")).json()) as { bootstrap: boolean; agentOnline: boolean; hashscanBase: string };
  assert.equal(after.bootstrap, false);
  assert.equal(after.agentOnline, true);
  assert.equal(after.hashscanBase, "https://hashscan.io/mainnet");
});

test("clearance prices the swap on the live pool and refuses toxic or oversized orders", () => {
  const base = {
    pool,
    whbarTokenId: "0.0.1456986",
    network: "hedera:mainnet",
    quote: scorePoolToxicity(snapshot),
    mandate,
    agentOnline: true,
    nowMs: 1_000,
    ttlMs: 120_000,
    maxClearanceNotionalUsd: 1_000,
    feeUsd: 0.025,
  };
  const ok = buildClearance({ side: "SELL_HBAR", amountIn: 100, maxSlippageBps: 50, pair: "HBAR-USDC" }, base);
  assert.equal(ok.cleared, true, ok.reasons.join("; "));
  assert.equal(ok.expectedCost.feeBps, 15);
  assert.ok(ok.clearance.guaranteedMaxSlippageBps >= ok.expectedCost.allInCostBps);
  assert.ok(ok.clearance.guaranteedMaxSlippageBps <= 50);
  assert.ok(Math.abs(ok.clearance.poolMidPrice - 0.04691) < 0.0001);

  const tight = buildClearance({ side: "SELL_HBAR", amountIn: 100, maxSlippageBps: 5, pair: "HBAR-USDC" }, base);
  assert.equal(tight.cleared, false);
  assert.match(tight.reasons.join(" "), /tolerance/);

  const toxic = buildClearance(
    { side: "SELL_HBAR", amountIn: 100, maxSlippageBps: 50, pair: "HBAR-USDC" },
    { ...base, quote: { ...base.quote, regime: "TOXIC", toxicityScore: 80 } }
  );
  assert.equal(toxic.cleared, false);

  const big = buildClearance({ side: "BUY_HBAR", amountIn: 5_000, maxSlippageBps: 50, pair: "HBAR-USDC" }, base);
  assert.equal(big.cleared, false);
  assert.match(big.reasons.join(" "), /cap/);
});

test("guarantee claim refunds on-chain when realized slippage breaches the guarantee", async () => {
  const swap = (usdRaw: number): MirrorTransactionLike[] => [
    {
      transaction_id: "0.0.888888-1796400100-000000000",
      consensus_timestamp: "1796400100.000000001",
      result: "SUCCESS",
      charged_tx_fee: 400_000,
      nonce: 0,
      transfers: [
        { account: "0.0.888888", amount: -1000_00000000 - 400_000 },
        { account: "0.0.3949434", amount: 1000_00000000 },
      ],
      token_transfers: [{ token_id: "0.0.456858", account: "0.0.888888", amount: usdRaw }],
    },
  ];
  let mirrorResponse = swap(46_000_000); // 46 USDC for 1000 HBAR at mid ~0.04691 => ~194 bps
  const hcs = fakeHcs();
  const { app, state } = makeApp({ hcsPublisher: hcs, mirrorTxFetcher: async () => mirrorResponse });
  const base = {
    schema: "parity.clearance.v1" as const,
    issuedAtMs: 1_796_400_000_000,
    expiresAtMs: 1_796_400_600_000,
    payer: "0.0.888888",
    pair: "HBAR-USDC",
    executionNetwork: "hedera:mainnet",
    executionPoolId: "0.0.3964804",
    poolMidPrice: 0.04691,
    guaranteedMaxSlippageBps: 40,
    notionalUsd: 46.9,
    feePaidUsd: 0.025,
    feeAsset: "0.0.456858",
    feeAmountAtomic: "25000",
    paymentTx: "0.0.888888@1796399990.1",
    cleared: true,
    status: "OPEN" as const,
    decisionProofHash: "ff",
  };
  state.clearances.push({ ...base, id: "clr_breach" }, { ...base, id: "clr_ok" }, { ...base, id: "clr_pending", payer: "pending" });

  const claim = (clearanceId: string, transactionId = "0.0.888888@1796400100.0") =>
    app.request("/guarantee/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clearanceId, transactionId }),
    });

  const res = await claim("clr_breach");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; refundTx: string; realizedSlippageBps: number };
  assert.equal(body.status, "REFUNDED");
  assert.ok(body.realizedSlippageBps > 40);
  assert.equal(body.refundTx, "0.0.100000@1796400300.000000001");
  assert.deepEqual(hcs.refunds[0], ["0.0.888888", "0.0.456858", "25000", "Parity guarantee refund clr_breach"]);
  assert.ok(state.ledger.some((e) => e.category === "GUARANTEE_REFUND" && e.onChain));

  const again = await claim("clr_breach");
  assert.equal(again.status, 422, "a clearance can only be claimed once");

  mirrorResponse = swap(46_850_000); // ~13 bps: within guarantee
  const honored = (await (await claim("clr_ok")).json()) as { status: string };
  assert.equal(honored.status, "HONORED");
  assert.equal(hcs.refunds.length, 1);

  assert.equal((await claim("clr_pending")).status, 409);
  assert.equal((await claim("nope")).status, 404);
  assert.equal((await claim("clr_ok", "not-a-tx")).status, 400);
});

test("builder-wallet payments are excluded from revenue", async () => {
  const { state } = makeApp({ builderAccountIds: ["0.0.777"] });
  const { computeUnitEconomics } = await import("@parity/quant-kernel");
  state.ledger.push(
    { id: "a", timestampMs: 1, kind: "REVENUE", category: "X402_FEE", amountUsd: 1, counterparty: "0.0.777", txRef: "x", isBuilderWallet: true },
    { id: "b", timestampMs: 2, kind: "REVENUE", category: "X402_FEE", amountUsd: 0.02, counterparty: "0.0.999", txRef: "y" }
  );
  const eco = computeUnitEconomics(state.ledger);
  assert.equal(eco.externalX402RevenueUsd, 0.02);
  assert.equal(eco.excludedBuilderRevenueUsd, 1);
  assert.equal(eco.uniqueExternalPayers, 1);
});

test("paid toxicity quote carries freshness, a quote id and a verifiable, HCS-anchored proof", async () => {
  const { app } = makeApp({ hcsDecisionTopicId: "0.0.7", hcsTrackTopicId: "0.0.9" });
  const { evaluateDecision, computeUnitEconomics } = await import("@parity/quant-kernel");
  const fresh = {
    ...snapshot,
    timestampMs: Date.now() - 30_000,
    provenance: {
      saucerSwapPrice: "SaucerSwap V2 pool",
      referencePrice: "median(kraken,coingecko)",
      inventory: "mirror node balances",
      range: "desk range",
    },
  };
  const decision = evaluateDecision({
    snapshot: fresh,
    mandate,
    economics: computeUnitEconomics([], 0.01),
    proposal: {
      source: "QUANT_ONLY_CONSERVATION",
      action: "HOLD",
      notionalUsd: 0,
      targetTickLower: fresh.currentTickLower,
      targetTickUpper: fresh.currentTickUpper,
      hedgeDeltaUsd: 0,
      slippageBps: 20,
      confidence: 1,
      rationale: "test",
    },
  });
  const anchor = {
    decisionProofHash: decision.decisionProofHash,
    topicId: "0.0.7",
    sequenceNumber: 42,
    transactionId: "0.0.100000@1796412000.000000001",
    consensusTimestamp: "1796412001.123456789",
  };
  await app.request("/internal/snapshot", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ snapshot: fresh, mandate, latestDecision: decision, decisionAnchor: anchor }),
  });

  const challenge = await app.request("/x402/toxicity-quote?pair=HBAR-USDC");
  assert.equal(challenge.status, 402);
  const required = JSON.parse(Buffer.from(challenge.headers.get("payment-required")!, "base64").toString()) as {
    accepts: Array<{ extra: Record<string, unknown> }>;
    resource: unknown;
  };
  const accepted = required.accepts[0];
  assert.equal(accepted.extra.symbol, "USDC");
  assert.equal(accepted.extra.decimals, 6);
  assert.equal(accepted.extra.feePayer, "0.0.555555", "facilitator fee payer still merged in");

  const signature = Buffer.from(
    JSON.stringify({ x402Version: 2, accepted, resource: required.resource, payload: { transaction: "AA==" } })
  ).toString("base64");
  const paid = await app.request("/x402/toxicity-quote?pair=HBAR-USDC", { headers: { "payment-signature": signature } });
  assert.equal(paid.status, 200, await paid.clone().text());
  const body = (await paid.json()) as {
    quoteId: string;
    freshness: { ageMs: number; validUntilMs: number; scoredAtMs: number; liveVenueCheck: { driftBps: number } | null };
    provenance: Record<string, string>;
    verification: { proofPayload: string; hcsAnchor: { sequenceNumber: number; mirrorMessageUrl: string } };
  };
  assert.equal(paid.headers.get("x-parity-quote-id"), body.quoteId);
  assert.match(body.quoteId, /^q_[0-9a-f]{16}$/);
  assert.ok(body.freshness.ageMs >= 30_000 && body.freshness.ageMs < 40_000);
  assert.ok(body.freshness.validUntilMs > Date.now());
  assert.ok(body.freshness.liveVenueCheck, "live venue drift reported");
  assert.deepEqual(Object.keys(body.provenance).sort(), ["referencePrice", "venuePrice"], "desk-internal inputs not sold");
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(body.verification.proofPayload).digest("hex"), decision.decisionProofHash);
  assert.equal(body.verification.hcsAnchor.sequenceNumber, 42);
  assert.match(body.verification.hcsAnchor.mirrorMessageUrl, /\/topics\/0\.0\.7\/messages\/42$/);

  const verify = (await (await app.request(`/verify/decision/${decision.decisionProofHash}`)).json()) as { matches: boolean };
  assert.equal(verify.matches, true);
  assert.equal((await app.request(`/verify/decision/${"0".repeat(64)}`)).status, 404);
});

test("a stale toxicity quote is refused before settlement", async () => {
  const { app } = makeApp({ quoteMaxAgeMs: 60_000 });
  await app.request("/internal/snapshot", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ snapshot: { ...snapshot, timestampMs: Date.now() - 120_000 }, mandate }),
  });
  const challenge = await app.request("/x402/toxicity-quote");
  const required = JSON.parse(Buffer.from(challenge.headers.get("payment-required")!, "base64").toString()) as {
    accepts: unknown[];
    resource: unknown;
  };
  const signature = Buffer.from(
    JSON.stringify({ x402Version: 2, accepted: required.accepts[0], resource: required.resource, payload: { transaction: "AA==" } })
  ).toString("base64");
  const res = await app.request("/x402/toxicity-quote", { headers: { "payment-signature": signature } });
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("payment-response"), null, "nothing settled");
});
