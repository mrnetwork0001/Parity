import { x402Client } from "@x402/core/client";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";
import type { Network, PaymentRequired, SettleResponse } from "@x402/core/types";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, findDefaultAsset, PrivateKey } from "@x402/hedera";
import { ParityError, ParitySpendCapError } from "./errors.js";
import type {
  Clearance,
  GuaranteeClaimRequest,
  GuaranteeClaimResponse,
  GuaranteeStats,
  HederaNetwork,
  PaidResult,
  ParityAgentCard,
  PaymentQuote,
  PaymentReceipt,
  ProtectedExecuteRequest,
  ProtectedExecuteResponse,
  RebalancePlanRequest,
  RebalancePlanResponse,
  ToxicityQuoteResponse,
  TrackRecordSummary,
} from "./types.js";

export const DEFAULT_MAX_PAYMENT_USD = 0.25;
export const DEFAULT_NETWORK: HederaNetwork = "hedera:mainnet";
export const CLEARANCE_ID_HEADER = "x-parity-clearance-id";

export interface ParityPayer {
  /** Hedera account that pays the x402 fee. The slippage guarantee only covers swaps signed by this account. */
  accountId: string;
  /** DER-encoded key, or 64-hex (optionally 0x-prefixed). Bare hex is treated as ECDSA unless `keyType` says otherwise. */
  privateKey: string;
  keyType?: "ECDSA" | "ED25519";
}

export interface ParityClientOptions {
  /** Parity gateway base URL, e.g. `https://parity.example.com` or `http://localhost:4020`. */
  gatewayUrl: string;
  /** Required for paid endpoints. Without it, paid calls fail with `PAYER_REQUIRED` and report the price. */
  payer?: ParityPayer;
  /** x402 settlement network. Default `hedera:mainnet`. */
  network?: HederaNetwork;
  /** Hard per-call spend cap in USD, enforced client-side before anything is signed. Default 0.25. */
  maxPaymentUsd?: number;
  /** Custom fetch (tests, proxies, instrumentation). Defaults to the global fetch. */
  fetch?: typeof globalThis.fetch;
  /** Per-request timeout. Default 30 s. */
  timeoutMs?: number;
}

/** Parses a Hedera private key string into the SDK instance used by `@x402/hedera`. */
export function parseHederaPrivateKey(raw: string, keyType?: "ECDSA" | "ED25519"): PrivateKey {
  const trimmed = raw.trim();
  const hex = trimmed.replace(/^0x/, "");
  const isBareHex = /^[0-9a-fA-F]{64}$/.test(hex);
  if (keyType === "ED25519") return isBareHex ? PrivateKey.fromStringED25519(hex) : PrivateKey.fromStringDer(hex);
  if (keyType === "ECDSA" || trimmed.startsWith("0x") || isBareHex) {
    return isBareHex ? PrivateKey.fromStringECDSA(hex) : PrivateKey.fromStringDer(hex);
  }
  return PrivateKey.fromStringDer(trimmed);
}

/** Formats a USD amount as an x402 `Money` string with USDC precision. */
export function toMoney(usd: number): `$${string}` {
  return `$${usd.toFixed(6)}`;
}

/**
 * Builds the x402 client Parity's paid calls go through. The spend cap is enforced by
 * `@x402/core`'s own `SpendControls` (`maxAmountPerPayment`), which runs before the payment
 * scheme signs anything. Spend controls also refuse any asset that `@x402/hedera` does not
 * recognize as a USD stablecoin (only USDC on Hedera), so an unpriceable challenge is never paid.
 */
export function createParityPaymentClient(payer: ParityPayer, network: HederaNetwork, maxPaymentUsd: number): x402Client {
  const signer = createClientHederaSigner(payer.accountId, parseHederaPrivateKey(payer.privateKey, payer.keyType), {
    network,
  });
  return new x402Client()
    .register(network as Network, new ExactHederaScheme(signer))
    .setSpendControls({ maxAmountPerPayment: toMoney(maxPaymentUsd) });
}

/** Summarizes a decoded 402 challenge into the cheapest option on `network` (or overall). */
export function summarizePaymentChallenge(challenge: PaymentRequired, network: string): PaymentQuote | null {
  const accepts = Array.isArray(challenge.accepts) ? challenge.accepts : [];
  const onNetwork = accepts.filter((a) => a.network === network);
  let best: PaymentQuote | null = null;
  for (const req of onNetwork.length ? onNetwork : accepts) {
    const amountAtomic = String(req.amount ?? (req as { maxAmountRequired?: string }).maxAmountRequired ?? "0");
    const asset = findDefaultAsset(req.asset, req.network);
    const priceUsd = asset ? Number(amountAtomic) / 10 ** asset.decimals : null;
    const quote: PaymentQuote = {
      priceUsd,
      amountAtomic,
      asset: req.asset,
      network: req.network,
      payTo: req.payTo,
      scheme: req.scheme,
    };
    if (!best || (priceUsd !== null && (best.priceUsd === null || priceUsd < best.priceUsd))) best = quote;
  }
  return best;
}

function decodeChallenge(headers: Headers): PaymentRequired | undefined {
  const raw = headers.get("PAYMENT-REQUIRED");
  if (!raw) return undefined;
  try {
    return decodePaymentRequiredHeader(raw);
  } catch {
    return undefined;
  }
}

function decodeSettlement(headers: Headers): SettleResponse | undefined {
  const raw = headers.get("PAYMENT-RESPONSE") ?? headers.get("X-PAYMENT-RESPONSE");
  if (!raw) return undefined;
  try {
    return decodePaymentResponseHeader(raw);
  } catch {
    return undefined;
  }
}

const EMPTY_QUOTE: PaymentQuote = { priceUsd: 0, amountAtomic: "0", asset: "", network: "", payTo: "", scheme: "" };

/**
 * Typed client for the Parity gateway, for agents that do not use Hedera Agent Kit.
 *
 * ```ts
 * const parity = new ParityClient({ gatewayUrl, payer: { accountId, privateKey } });
 * const { data } = await parity.checkSwapSafety({ side: "SELL_HBAR", amountIn: 10, maxSlippageBps: 80 });
 * ```
 */
export class ParityClient {
  readonly gatewayUrl: string;
  readonly network: HederaNetwork;
  readonly maxPaymentUsd: number;
  readonly payerAccountId: string | undefined;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly timeoutMs: number;
  private readonly payer: ParityPayer | undefined;
  private paymentClient: x402Client | undefined;

  constructor(options: ParityClientOptions) {
    if (!options?.gatewayUrl) throw new Error("ParityClient: gatewayUrl is required");
    const maxPaymentUsd = options.maxPaymentUsd ?? DEFAULT_MAX_PAYMENT_USD;
    if (!Number.isFinite(maxPaymentUsd) || maxPaymentUsd < 0) {
      throw new Error("ParityClient: maxPaymentUsd must be a finite number >= 0");
    }
    this.gatewayUrl = options.gatewayUrl.replace(/\/+$/, "");
    this.network = options.network ?? DEFAULT_NETWORK;
    this.maxPaymentUsd = maxPaymentUsd;
    this.payer = options.payer;
    this.payerAccountId = options.payer?.accountId;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  get canPay(): boolean {
    return this.payer !== undefined;
  }

  // ---------------------------------------------------------------- free endpoints

  /** The UCP discovery card (prices, audit topics, guarantee policy, track record). `/agent.json` is the
   *  ERC-8004 registration file, which has none of those. */
  getAgentCard(): Promise<ParityAgentCard> {
    return this.getJson<ParityAgentCard>("/ucp.json");
  }

  getHealth(): Promise<Record<string, unknown>> {
    return this.getJson("/health");
  }

  getTrackRecord(): Promise<{ summary: TrackRecordSummary; [key: string]: unknown }> {
    return this.getJson("/track-record");
  }

  listGuarantees(): Promise<{ clearances: Clearance[]; stats: GuaranteeStats }> {
    return this.getJson("/guarantees");
  }

  getClearance(clearanceId: string): Promise<Clearance> {
    return this.getJson(`/guarantees/${encodeURIComponent(clearanceId)}`);
  }

  /** Asks Parity to verify a swap against a clearance and refund the fee on-chain if slippage breached the guarantee. */
  async claimGuarantee(request: GuaranteeClaimRequest): Promise<GuaranteeClaimResponse> {
    const res = await this.request("/guarantee/claim", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clearanceId: request.clearanceId, transactionId: request.transactionId }),
    });
    return this.readJson<GuaranteeClaimResponse>(res, "/guarantee/claim");
  }

  /** Reads the current price of a paid endpoint from its 402 challenge without paying. */
  async getPrice(path: string, init: RequestInit = { method: "GET" }): Promise<PaymentQuote | null> {
    const res = await this.request(path, init);
    if (res.status !== 402) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    const challenge = decodeChallenge(res.headers);
    await res.body?.cancel().catch(() => undefined);
    return challenge ? summarizePaymentChallenge(challenge, this.network) : null;
  }

  // ---------------------------------------------------------------- paid endpoints

  getToxicityQuote(pair = "HBAR-USDC"): Promise<PaidResult<ToxicityQuoteResponse>> {
    return this.paid(`/x402/toxicity-quote?pair=${encodeURIComponent(pair)}`, { method: "GET" });
  }

  getRebalancePlan(request: RebalancePlanRequest = {}): Promise<PaidResult<RebalancePlanResponse>> {
    return this.paid("/x402/rebalance-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(request),
    });
  }

  /**
   * Buys a pre-trade clearance (protected-execute). The returned `clearanceId` is what you pass to
   * `claimGuarantee` after executing the cleared swap from the payer account.
   */
  async checkSwapSafety(
    request: ProtectedExecuteRequest
  ): Promise<PaidResult<ProtectedExecuteResponse> & { clearanceId: string | undefined }> {
    const body: ProtectedExecuteRequest = { pair: "HBAR-USDC", ...request };
    const { data, payment, headers } = await this.paidWithHeaders<ProtectedExecuteResponse>("/x402/protected-execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const clearanceId = headers.get(CLEARANCE_ID_HEADER) ?? data?.clearance?.id ?? undefined;
    return { data, payment, clearanceId };
  }

  // ---------------------------------------------------------------- internals

  private url(path: string): string {
    return `${this.gatewayUrl}${path.startsWith("/") ? path : `/${path}`}`;
  }

  private withTimeout(init: RequestInit): RequestInit {
    return { ...init, signal: init.signal ?? AbortSignal.timeout(this.timeoutMs) };
  }

  private request(path: string, init: RequestInit): Promise<Response> {
    return this.fetchImpl(this.url(path), this.withTimeout(init));
  }

  private async getJson<T>(path: string): Promise<T> {
    return this.readJson<T>(await this.request(path, { method: "GET" }), path);
  }

  private async readJson<T>(res: Response, path: string): Promise<T> {
    const text = await res.text();
    let body: unknown = undefined;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        if (res.ok) throw new ParityError("INVALID_RESPONSE", `Parity ${path} returned non-JSON content`, { status: res.status, details: text.slice(0, 500) });
      }
    }
    if (!res.ok) {
      const message =
        (body && typeof body === "object" && "error" in body && typeof (body as { error: unknown }).error === "string"
          ? (body as { error: string }).error
          : undefined) ?? (text.slice(0, 300) || res.statusText);
      throw new ParityError("HTTP_ERROR", `Parity ${path} failed with HTTP ${res.status}: ${message}`, {
        status: res.status,
        details: body ?? text,
      });
    }
    return body as T;
  }

  private getPaymentClient(): x402Client {
    if (!this.payer) throw new Error("unreachable: no payer");
    this.paymentClient ??= createParityPaymentClient(this.payer, this.network, this.maxPaymentUsd);
    return this.paymentClient;
  }

  private async paid<T>(path: string, init: RequestInit): Promise<PaidResult<T>> {
    const { data, payment } = await this.paidWithHeaders<T>(path, init);
    return { data, payment };
  }

  private async paidWithHeaders<T>(path: string, init: RequestInit): Promise<PaidResult<T> & { headers: Headers }> {
    if (!this.payer) {
      // No payer: probe the endpoint so the caller (often an LLM) learns the price and what to configure.
      const res = await this.request(path, init);
      if (res.status === 402) {
        const challenge = decodeChallenge(res.headers);
        await res.body?.cancel().catch(() => undefined);
        const quote = challenge ? summarizePaymentChallenge(challenge, this.network) : null;
        throw new ParityError(
          "PAYER_REQUIRED",
          `Parity ${path} is a paid x402 endpoint${quote?.priceUsd != null ? ` ($${quote.priceUsd} USDC per call)` : ""}, but no payer account is configured. Nothing was paid.`,
          { status: 402, details: { path, quote } }
        );
      }
      const data = await this.readJson<T>(res, path);
      return { data, payment: { ...EMPTY_QUOTE, settled: false }, headers: res.headers };
    }

    let challenge: PaymentRequired | undefined;
    const observingFetch: typeof globalThis.fetch = async (input, reqInit) => {
      const res = await this.fetchImpl(input, reqInit);
      if (res.status === 402 && !challenge) challenge = decodeChallenge(res.headers);
      return res;
    };
    const payFetch = wrapFetchWithPayment(observingFetch, this.getPaymentClient());

    let res: Response;
    try {
      res = await payFetch(this.url(path), this.withTimeout(init));
    } catch (err) {
      const quote = challenge ? summarizePaymentChallenge(challenge, this.network) : null;
      const message = err instanceof Error ? err.message : String(err);
      if (/spendControls\.maxAmountPerPayment/.test(message) || (quote?.priceUsd != null && quote.priceUsd > this.maxPaymentUsd)) {
        throw new ParitySpendCapError(path, quote?.priceUsd ?? null, this.maxPaymentUsd, err);
      }
      if (/spendControls|No network\/scheme registered|filtered out by policies|missing asset|paymentFlow/.test(message)) {
        throw new ParityError("UNSUPPORTED_PAYMENT", `Refused to pay for ${path}: ${message}`, { details: { path, quote }, cause: err });
      }
      throw new ParityError("PAYMENT_FAILED", `Paid request to ${path} failed: ${message}`, { details: { path, quote }, cause: err });
    }

    const quote = challenge ? summarizePaymentChallenge(challenge, this.network) : null;
    const settlement = decodeSettlement(res.headers);

    if (res.status === 402) {
      const rejection = decodeChallenge(res.headers);
      await res.body?.cancel().catch(() => undefined);
      throw new ParityError(
        "PAYMENT_FAILED",
        `Parity rejected the x402 payment for ${path}${rejection?.error ? `: ${rejection.error}` : ""}. Check that ${this.payer.accountId} holds enough USDC on ${this.network} and is associated with it.`,
        { status: 402, details: { path, quote, settlement } }
      );
    }

    const data = await this.readJson<T>(res, path);
    const payment: PaymentReceipt = {
      ...(quote ?? EMPTY_QUOTE),
      transaction: settlement?.transaction,
      payer: settlement?.payer ?? (challenge ? this.payer.accountId : undefined),
      settled: Boolean(challenge) && (settlement ? settlement.success : true),
    };
    return { data, payment, headers: res.headers };
  }
}
