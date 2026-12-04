import assert from "node:assert/strict";
import test from "node:test";
import { AgentMode } from "@hashgraph/hedera-agent-kit";
import { decodePaymentSignatureHeader } from "@x402/core/http";
import {
  createParityPlugin,
  PARITY_CHECK_SWAP_SAFETY_TOOL,
  ParityClient,
  ParityError,
  ParitySpendCapError,
  summarizePaymentChallenge,
} from "../dist/index.js";
import { GATEWAY, json, mockFetch, PARITY_ACCOUNT, payer, paywall, settled } from "./helpers.ts";

const quoteBody = {
  provider: "parity.eth",
  quote: {
    pair: "HBAR-USDC",
    poolId: "saucerswap-v2-hbar-usdc",
    timestampMs: 1,
    ewmaAnnualizedVolPct: 55,
    crossVenueSkewBps: 4,
    toxicityScore: 22,
    regime: "CALM",
    recommendedDynamicFeeBps: 30,
    recommendedTickHalfWidth: 120,
    maxSafeSlippageBps: 60,
    recommendedSplitCount: 1,
    estimated24hLvrUsd: 0.4,
  },
};

test("refuses a 402 priced above maxPaymentUsd before signing anything", async () => {
  // $0.30 challenge vs the default $0.25 cap.
  const { fetch, calls } = mockFetch(paywall("300000", () => json(quoteBody)));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), fetch });

  await assert.rejects(parity.getToxicityQuote(), (err: unknown) => {
    assert.ok(err instanceof ParitySpendCapError);
    assert.equal(err.code, "SPEND_CAP_EXCEEDED");
    assert.equal(err.priceUsd, 0.3);
    assert.equal(err.maxPaymentUsd, 0.25);
    // Enforcement comes from @x402/core SpendControls, not just our own check.
    assert.match(String((err.cause as Error)?.message), /spendControls\.maxAmountPerPayment/);
    return true;
  });
  assert.equal(calls.length, 1, "only the unpaid probe was sent");
  assert.ok(!calls[0].headers.has("PAYMENT-SIGNATURE"));
});

test("a custom cap is honoured exactly at the boundary", async () => {
  const atCap = mockFetch(paywall("50000", () => json(quoteBody)));
  const ok = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), maxPaymentUsd: 0.05, fetch: atCap.fetch });
  const res = await ok.getToxicityQuote();
  assert.equal(res.payment.priceUsd, 0.05);

  const overCap = mockFetch(paywall("50001", () => json(quoteBody)));
  const refused = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), maxPaymentUsd: 0.05, fetch: overCap.fetch });
  await assert.rejects(refused.getToxicityQuote(), ParitySpendCapError);
  assert.equal(overCap.calls.length, 1);
});

test("maxPaymentUsd: 0 refuses every paid call", async () => {
  const { fetch, calls } = mockFetch(paywall("1", () => json(quoteBody)));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), maxPaymentUsd: 0, fetch });
  await assert.rejects(parity.getToxicityQuote(), ParitySpendCapError);
  assert.equal(calls.length, 1);
});

test("pays a challenge within the cap with a signed Hedera USDC transfer", async () => {
  const { fetch, calls } = mockFetch(paywall("10000", () => settled(quoteBody)));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), fetch });

  const { data, payment } = await parity.getToxicityQuote("HBAR-USDC");
  assert.equal(data.quote.toxicityScore, 22);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, `${GATEWAY}/x402/toxicity-quote?pair=HBAR-USDC`);

  const signed = decodePaymentSignatureHeader(calls[1].headers.get("PAYMENT-SIGNATURE")!);
  assert.equal(signed.x402Version, 2);
  assert.equal(signed.accepted.amount, "10000");
  assert.equal(signed.accepted.payTo, PARITY_ACCOUNT);
  assert.equal(signed.accepted.asset, "0.0.456858");

  assert.equal(payment.settled, true);
  assert.equal(payment.priceUsd, 0.01);
  assert.equal(payment.transaction, "0.0.9999@1796412000.000000001");
  assert.equal(payment.payer, "0.0.4242");
});

test("refuses assets it cannot price in USD (e.g. HBAR) even if cheap", async () => {
  const { fetch, calls } = mockFetch(paywall("1", () => json(quoteBody), "0.0.0"));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, payer: payer(), fetch });
  await assert.rejects(parity.getToxicityQuote(), (err: unknown) => {
    assert.ok(err instanceof ParityError);
    assert.equal(err.code, "UNSUPPORTED_PAYMENT");
    return true;
  });
  assert.equal(calls.length, 1);
});

test("without a payer, paid calls report the price and pay nothing", async () => {
  const { fetch, calls } = mockFetch(paywall("25000", () => json({})));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, fetch });
  await assert.rejects(parity.checkSwapSafety({ side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 100 }), (err: unknown) => {
    assert.ok(err instanceof ParityError);
    assert.equal(err.code, "PAYER_REQUIRED");
    assert.match(err.message, /\$0\.025/);
    return true;
  });
  assert.equal(calls.length, 1);
});

test("getPrice reads the 402 challenge without paying", async () => {
  const { fetch } = mockFetch(paywall("25000", () => json({})));
  const parity = new ParityClient({ gatewayUrl: GATEWAY, fetch });
  const quote = await parity.getPrice("/x402/protected-execute", { method: "POST", body: "{}" });
  assert.deepEqual(quote, {
    priceUsd: 0.025,
    amountAtomic: "25000",
    asset: "0.0.456858",
    network: "hedera:mainnet",
    payTo: PARITY_ACCOUNT,
    scheme: "exact",
  });
});

test("summarizePaymentChallenge picks the cheapest option on the configured network", () => {
  const base = { scheme: "exact", payTo: PARITY_ACCOUNT, maxTimeoutSeconds: 60, extra: {} };
  const quote = summarizePaymentChallenge(
    {
      x402Version: 2,
      resource: { url: "x" },
      accepts: [
        { ...base, network: "hedera:testnet", asset: "0.0.429274", amount: "1" },
        { ...base, network: "hedera:mainnet", asset: "0.0.456858", amount: "40000" },
        { ...base, network: "hedera:mainnet", asset: "0.0.456858", amount: "30000" },
      ],
    } as never,
    "hedera:mainnet"
  );
  assert.equal(quote?.priceUsd, 0.03);
});

test("the plugin tool surfaces a spend-cap refusal as a structured error", async () => {
  const { fetch, calls } = mockFetch(paywall("900000", () => json({})));
  const plugin = createParityPlugin({ gatewayUrl: GATEWAY, payer: payer(), fetch });
  const context = { accountId: "0.0.4242", mode: AgentMode.AUTONOMOUS };
  const tool = plugin.tools(context).find((t) => t.method === PARITY_CHECK_SWAP_SAFETY_TOOL)!;

  const out = await tool.execute({} as never, context, { side: "SELL_HBAR", amountIn: 1, maxSlippageBps: 100 });
  assert.equal(out.raw.status, "ERROR");
  assert.equal(out.raw.code, "SPEND_CAP_EXCEEDED");
  assert.equal(out.raw.details.priceUsd, 0.9);
  assert.match(out.humanMessage, /Nothing was paid/);
  assert.match(out.humanMessage, /Do not retry/);
  assert.equal(calls.length, 1);
});

test("rejects a nonsensical spend cap at construction", () => {
  assert.throws(() => new ParityClient({ gatewayUrl: GATEWAY, maxPaymentUsd: -1 }));
  assert.throws(() => new ParityClient({ gatewayUrl: GATEWAY, maxPaymentUsd: Number.NaN }));
  assert.throws(() => new ParityClient({ gatewayUrl: "" }));
});
