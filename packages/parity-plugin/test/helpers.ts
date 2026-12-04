import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from "@x402/core/http";
import { PrivateKey } from "@x402/hedera";

export const GATEWAY = "http://parity.test";
export const MAINNET_USDC = "0.0.456858";
export const PAYER_ACCOUNT = "0.0.4242";
export const PARITY_ACCOUNT = "0.0.7777";

/** Throwaway key, generated per test run. Signing is offline; nothing is ever broadcast. */
export const payer = () => ({ accountId: PAYER_ACCOUNT, privateKey: PrivateKey.generateECDSA().toStringDer() });

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

export type Handler = (req: RecordedRequest) => Response | Promise<Response>;

/** A fetch double that records every request and answers from `handler`. */
export function mockFetch(handler: Handler) {
  const calls: RecordedRequest[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const recorded: RecordedRequest = {
      url: request.url,
      method: request.method,
      headers: request.headers,
      body: request.method === "GET" || request.method === "HEAD" ? "" : await request.text(),
    };
    calls.push(recorded);
    return handler(recorded);
  }) as typeof globalThis.fetch;
  return { fetch: fetchImpl, calls };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** A v2 x402 402 challenge priced in atomic units of `asset` (USDC has 6 decimals). */
export function challenge(url: string, amountAtomic: string, asset = MAINNET_USDC, network = "hedera:mainnet"): Response {
  const header = encodePaymentRequiredHeader({
    x402Version: 2,
    error: "Payment required",
    resource: { url, description: "parity test", mimeType: "application/json" },
    accepts: [
      {
        scheme: "exact",
        network: network as `${string}:${string}`,
        asset,
        amount: amountAtomic,
        payTo: PARITY_ACCOUNT,
        maxTimeoutSeconds: 120,
        extra: { feePayer: "0.0.9999" },
      },
    ],
  });
  return new Response("{}", { status: 402, headers: { "content-type": "application/json", "PAYMENT-REQUIRED": header } });
}

export function settled(body: unknown, extraHeaders: Record<string, string> = {}): Response {
  const header = encodePaymentResponseHeader({
    success: true,
    transaction: "0.0.9999@1796412000.000000001",
    network: "hedera:mainnet",
    payer: PAYER_ACCOUNT,
  });
  return json(body, 200, { "PAYMENT-RESPONSE": header, ...extraHeaders });
}

/** Handler for a paid endpoint: 402 until a PAYMENT-SIGNATURE header shows up, then `onPaid`. */
export function paywall(amountAtomic: string, onPaid: (req: RecordedRequest) => Response, asset = MAINNET_USDC): Handler {
  return (req) => (req.headers.has("PAYMENT-SIGNATURE") ? onPaid(req) : challenge(req.url, amountAtomic, asset));
}

export const sampleClearanceResponse = (cleared = true) => ({
  cleared,
  reasons: cleared ? ["Regime CALM", "Expected cost 32 bps <= 100 bps"] : ["Regime TOXIC"],
  clearance: {
    schema: "parity.clearance.v1",
    id: "clr_123",
    issuedAtMs: 1_796_412_000_000,
    expiresAtMs: 1_796_412_300_000,
    payer: PAYER_ACCOUNT,
    pair: "HBAR-USDC",
    executionNetwork: "hedera:mainnet",
    executionPoolId: "saucerswap-v2-hbar-usdc",
    poolMidPrice: 0.245,
    guaranteedMaxSlippageBps: 100,
    notionalUsd: 0.245,
    feePaidUsd: 0.025,
    feeAsset: MAINNET_USDC,
    feeAmountAtomic: "25000",
    paymentTx: "",
    cleared,
    status: "OPEN",
    decisionProofHash: "0xabc",
  },
  expectedCost: { side: "SELL_HBAR", amountIn: 1, feeBps: 30, priceImpactBps: 2, allInCostBps: 32, withinSingleRange: true },
  toxicity: { score: cleared ? 22 : 91, regime: cleared ? "CALM" : "TOXIC" },
  recommendedSplitCount: 1,
  guarantee: { maxSlippageBps: 100, validUntilMs: 1_796_412_300_000, claimUrl: "/guarantee/claim", policy: "refund on breach" },
});

/** Minimal stand-in for the Hiero `Client` the Agent Kit passes to tools. */
export const fakeClient = (operator?: string) => ({ operatorAccountId: operator ? { toString: () => operator } : null }) as never;
