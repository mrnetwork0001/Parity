import assert from "node:assert/strict";
import test from "node:test";
import { AgentMode } from "@hashgraph/hedera-agent-kit";
import {
  createParityPlugin,
  PARITY_CHECK_SWAP_SAFETY_TOOL,
  PARITY_CLAIM_GUARANTEE_TOOL,
  PARITY_GET_AGENT_CARD_TOOL,
  PARITY_GET_TOXICITY_QUOTE_TOOL,
  ParityClient,
} from "../dist/index.js";
import { fakeClient, GATEWAY, json, mockFetch, payer, PAYER_ACCOUNT, paywall, sampleClearanceResponse, settled } from "./helpers.ts";

const context = { accountId: PAYER_ACCOUNT, mode: AgentMode.AUTONOMOUS };

const card = {
  schema: "ucp.agent-card.v1",
  name: "Parity",
  description: "Autonomous LP risk desk",
  identity: { ensName: "parity.eth", hederaAccountId: "0.0.7777", network: "hedera:mainnet" },
  x402: {
    network: "hedera:mainnet",
    asset: "0.0.456858",
    endpoints: [
      { method: "GET", path: "/x402/toxicity-quote", priceUsd: 0.01 },
      { method: "POST", path: "/x402/protected-execute", priceUsd: 0.025, description: "Guaranteed clearance" },
    ],
  },
  guarantee: { policy: "Fee refunded on breach", claimUrl: "/guarantee/claim" },
  trackRecord: { credibility: 72, scored: 40, hitRatePct: 82.5, targetCoveragePct: 80 },
};

function toolFor(method: string, fetch: typeof globalThis.fetch, withPayer = false) {
  const plugin = createParityPlugin({ gatewayUrl: `${GATEWAY}/`, fetch, ...(withPayer ? { payer: payer() } : {}), callerAgentId: "test-agent" });
  return plugin.tools(context).find((t) => t.method === method)!;
}

test("parity_get_agent_card: free GET /ucp.json, summarized for an LLM", async () => {
  const { fetch, calls } = mockFetch(() => json(card));
  const out = await toolFor(PARITY_GET_AGENT_CARD_TOOL, fetch).execute(fakeClient(), context, {});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${GATEWAY}/ucp.json`, "trailing slash on gatewayUrl is normalized");
  assert.equal(calls[0].method, "GET");
  assert.equal(out.raw.status, "SUCCESS");
  assert.equal(out.raw.card.name, "Parity");
  assert.equal(out.raw.payerConfigured, false);
  assert.match(out.humanMessage, /parity\.eth/);
  assert.match(out.humanMessage, /POST \/x402\/protected-execute: \$0\.0250/);
  assert.match(out.humanMessage, /credibility 72\/100/);
  assert.match(out.humanMessage, /No payer is configured/);
});

test("parity_claim_guarantee: free POST /guarantee/claim with the exact body", async () => {
  const { fetch, calls } = mockFetch(() =>
    json({
      status: "REFUNDED",
      reason: "Realized 140 bps > guaranteed 100 bps: fee refunded",
      realizedSlippageBps: 140,
      guaranteedMaxSlippageBps: 100,
      refundAmountUsd: 0.025,
      refundTx: "0.0.7777@1796412100.000000002",
      evaluatedAtMs: 1,
    })
  );
  const out = await toolFor(PARITY_CLAIM_GUARANTEE_TOOL, fetch).execute(fakeClient(), context, {
    clearanceId: "clr_123",
    transactionId: " 0.0.4242@1796412050.000000001 ",
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${GATEWAY}/guarantee/claim`);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].headers.get("content-type"), "application/json");
  assert.deepEqual(JSON.parse(calls[0].body), { clearanceId: "clr_123", transactionId: "0.0.4242@1796412050.000000001" });
  assert.ok(!calls[0].headers.has("PAYMENT-SIGNATURE"), "claims are never paid");
  assert.equal(out.raw.claim.status, "REFUNDED");
  assert.match(out.humanMessage, /^REFUNDED/);
  assert.match(out.humanMessage, /0\.0\.7777@1796412100\.000000002/);
  assert.match(out.humanMessage, /140 bps/);
});

test("parity_claim_guarantee: HONORED and REJECTED are phrased distinctly", async () => {
  for (const [status, pattern] of [
    ["HONORED", /^HONORED: .*no refund is due/],
    ["REJECTED", /^REJECTED: .*Swap payer 0\.0\.1 is not the clearance holder/],
  ] as const) {
    const { fetch } = mockFetch(() =>
      json({ status, reason: status === "REJECTED" ? "Swap payer 0.0.1 is not the clearance holder 0.0.4242" : "within", evaluatedAtMs: 1 })
    );
    const out = await toolFor(PARITY_CLAIM_GUARANTEE_TOOL, fetch).execute(fakeClient(), context, {
      clearanceId: "clr_123",
      transactionId: "0.0.4242-1796412050-000000001",
    });
    assert.match(out.humanMessage, pattern);
  }
});

test("parity_claim_guarantee: gateway errors become structured tool errors", async () => {
  const { fetch } = mockFetch(() => json({ error: "Unknown clearance clr_x" }, 404));
  const out = await toolFor(PARITY_CLAIM_GUARANTEE_TOOL, fetch).execute(fakeClient(), context, {
    clearanceId: "clr_x",
    transactionId: "0.0.4242@1796412050.000000001",
  });
  assert.equal(out.raw.status, "ERROR");
  assert.equal(out.raw.code, "HTTP_ERROR");
  assert.equal(out.raw.httpStatus, 404);
  assert.match(out.humanMessage, /Unknown clearance clr_x/);
});

test("parity_check_swap_safety: cleared result carries clearance id, swap params and claim instructions", async () => {
  const { fetch, calls } = mockFetch(
    paywall("25000", () => settled(sampleClearanceResponse(true), { "x-parity-clearance-id": "clr_header" }))
  );
  const out = await toolFor(PARITY_CHECK_SWAP_SAFETY_TOOL, fetch, true).execute(fakeClient(PAYER_ACCOUNT), context, {
    side: "SELL_HBAR",
    amountIn: 1,
    maxSlippageBps: 100,
  });
  assert.equal(out.raw.status, "SUCCESS");
  assert.deepEqual(JSON.parse(calls[1].body), {
    side: "SELL_HBAR",
    amountIn: 1,
    maxSlippageBps: 100,
    pair: "HBAR-USDC",
    callerAgentId: "test-agent",
  });
  assert.equal(out.raw.cleared, true);
  assert.equal(out.raw.clearanceId, "clr_header", "header wins over body");
  assert.deepEqual(out.raw.executeWith, { tool: "swap_v2_tool", params: { tokenIn: "HBAR", tokenOut: "0.0.456858", amountIn: 1 } });
  assert.equal(out.raw.claimWith.tool, "parity_claim_guarantee");
  assert.deepEqual(out.raw.warnings, []);
  assert.equal(out.raw.payment.priceUsd, 0.025);
  assert.match(out.humanMessage, /^CLEARED/);
  assert.match(out.humanMessage, /clr_header/);
  assert.match(out.humanMessage, /exceeds 100 bps/);
  assert.match(out.humanMessage, /Expected all-in cost 32 bps/);
  assert.match(out.humanMessage, /Paid \$0\.0250 USDC/);
});

test("parity_check_swap_safety: BUY_HBAR maps to a USDC-in swap", async () => {
  const { fetch } = mockFetch(paywall("25000", () => settled(sampleClearanceResponse(true))));
  const out = await toolFor(PARITY_CHECK_SWAP_SAFETY_TOOL, fetch, true).execute(fakeClient(PAYER_ACCOUNT), context, {
    side: "BUY_HBAR",
    amountIn: 2.5,
    maxSlippageBps: 80,
    callerAgentId: "explicit-id",
  });
  assert.equal(out.raw.clearanceId, "clr_123", "falls back to clearance.id from the body");
  assert.deepEqual(out.raw.executeWith.params, { tokenIn: "0.0.456858", tokenOut: "HBAR", amountIn: 2.5 });
});

test("parity_check_swap_safety: not cleared means no swap suggestion", async () => {
  const { fetch } = mockFetch(paywall("25000", () => settled(sampleClearanceResponse(false))));
  const out = await toolFor(PARITY_CHECK_SWAP_SAFETY_TOOL, fetch, true).execute(fakeClient(PAYER_ACCOUNT), context, {
    side: "SELL_HBAR",
    amountIn: 1000,
    maxSlippageBps: 20,
  });
  assert.equal(out.raw.cleared, false);
  assert.equal(out.raw.executeWith, null);
  assert.equal(out.raw.claimWith, null);
  assert.match(out.humanMessage, /^NOT CLEARED: do not execute/);
  assert.match(out.humanMessage, /Regime TOXIC/);
});

test("parity_check_swap_safety: warns when the agent's operator is not the payer", async () => {
  const { fetch } = mockFetch(paywall("25000", () => settled(sampleClearanceResponse(true))));
  const out = await toolFor(PARITY_CHECK_SWAP_SAFETY_TOOL, fetch, true).execute(fakeClient("0.0.31337"), context, {
    side: "SELL_HBAR",
    amountIn: 1,
    maxSlippageBps: 100,
  });
  assert.equal(out.raw.warnings.length, 1);
  assert.match(out.humanMessage, /Warning: .*0\.0\.31337.*0\.0\.4242/);
});

test("parity_get_toxicity_quote: paid GET, summarized", async () => {
  const { fetch, calls } = mockFetch(
    paywall("10000", () =>
      settled({
        quote: {
          pair: "HBAR-USDC",
          poolId: "pool",
          toxicityScore: 91,
          regime: "TOXIC",
          maxSafeSlippageBps: 25,
          recommendedSplitCount: 4,
          recommendedDynamicFeeBps: 100,
          ewmaAnnualizedVolPct: 140,
          crossVenueSkewBps: 60,
          estimated24hLvrUsd: 12.5,
        },
      })
    )
  );
  const out = await toolFor(PARITY_GET_TOXICITY_QUOTE_TOOL, fetch, true).execute(fakeClient(), context, { pair: "hbar-usdc" });
  assert.equal(calls[0].url, `${GATEWAY}/x402/toxicity-quote?pair=HBAR-USDC`);
  assert.equal(out.raw.quote.regime, "TOXIC");
  assert.match(out.humanMessage, /Toxicity 91\/100, regime TOXIC/);
  assert.match(out.humanMessage, /avoid trading/);
});

test("ParityClient free helpers hit the documented paths", async () => {
  const { fetch, calls } = mockFetch((req) => json(req.url.endsWith("/guarantees") ? { clearances: [], stats: {} } : { ok: true }));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, fetch });
  await parity.getHealth();
  await parity.getTrackRecord();
  await parity.listGuarantees();
  await parity.getClearance("clr/1");
  assert.deepEqual(
    calls.map((c) => c.url),
    [`${GATEWAY}/health`, `${GATEWAY}/track-record`, `${GATEWAY}/guarantees`, `${GATEWAY}/guarantees/clr%2F1`]
  );
});
