#!/usr/bin/env node
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";

function parsePrivateKey(raw: string): PrivateKey {
  const trimmed = raw.trim();
  if (trimmed.startsWith("0x") || /^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return PrivateKey.fromStringECDSA(trimmed.replace(/^0x/, ""));
  }
  return PrivateKey.fromStringDer(trimmed);
}

async function main(): Promise<void> {
  const gatewayUrl = (process.env.X402_GATEWAY_URL ?? "http://localhost:4020").replace(/\/$/, "");
  const network = (process.env.X402_NETWORK ?? "hedera:testnet") as `${string}:${string}`;
  const accountId = process.env.X402_BUYER_ACCOUNT_ID ?? process.env.HEDERA_OPERATOR_ID;
  const rawKey = process.env.X402_BUYER_PRIVATE_KEY ?? process.env.HEDERA_OPERATOR_KEY;

  const pair = process.argv[2] ?? "HBAR-USDC";
  const endpoint = `${gatewayUrl}/x402/toxicity-quote?pair=${encodeURIComponent(pair)}`;

  if (!accountId || !rawKey) {
    // Discovery probe: still demonstrates the HTTP 402 Payment-Required challenge
    const probe = await fetch(endpoint);
    const body = await probe.text();
    console.log(
      JSON.stringify(
        {
          mode: "unauthenticated-probe",
          status: probe.status,
          paymentRequiredHeader: probe.headers.get("payment-required"),
          body: body ? JSON.parse(body) : null,
          hint: "Set X402_BUYER_ACCOUNT_ID and X402_BUYER_PRIVATE_KEY to execute an automatic x402 payment via Blocky402.",
        },
        null,
        2
      )
    );
    return;
  }

  const signer = createClientHederaSigner(accountId, parsePrivateKey(rawKey), { network });
  const client = new x402Client().register(network, new ExactHederaScheme(signer));
  const payAwareFetch = wrapFetchWithPayment(fetch, client);

  const response = await payAwareFetch(endpoint, { method: "GET" });
  const paymentResponse = response.headers.get("payment-response");
  const data = await response.json();

  console.log(
    JSON.stringify(
      {
        status: response.status,
        paymentResponse: paymentResponse ? JSON.parse(Buffer.from(paymentResponse, "base64").toString("utf8")) : null,
        data,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[parity-client-cli] error:", err);
  process.exit(1);
});
