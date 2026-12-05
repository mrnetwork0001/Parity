"use client";

import type { DAppConnector } from "@hashgraph/hedera-wallet-connect";
import type { PaymentRequirements } from "@x402/core/types";

/**
 * Pay-per-call from the browser: connect HashPack over WalletConnect, then pay an x402 endpoint in USDC.
 *
 * The x402 Hedera "exact" scheme wants a partially signed TransferTransaction: buyer -> desk in the
 * asset the 402 names, with the facilitator (Blocky402) as the transaction payer, so the buyer needs
 * USDC but no HBAR. The wallet signs it and the facilitator adds its signature and submits.
 *
 * HashPack signs the body of the transaction's FIRST node only (hedera-wallet-connect copies that one
 * signature onto every node body), so each payment is pinned to a single consensus node.
 *
 * Heavy libraries load on first use, never with the landing page.
 */

const PROJECT_ID = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";
const NETWORK = "hedera:mainnet";
const MIRROR = "https://mainnet-public.mirrornode.hedera.com/api/v1";
const USDC = "0.0.456858";
/** Long-standing mainnet consensus nodes; one is picked per payment. */
const NODES = ["0.0.3", "0.0.4", "0.0.5", "0.0.6", "0.0.7", "0.0.8", "0.0.9"];

export interface Settlement {
  success: boolean;
  payer: string;
  transaction: string;
  network: string;
}

export interface PaidResponse<T> {
  status: number;
  data: T;
  settlement: Settlement | null;
}

export function walletPayConfigured(): boolean {
  return PROJECT_ID.length > 0;
}

let connectorPromise: Promise<DAppConnector> | null = null;

async function connector(): Promise<DAppConnector> {
  connectorPromise ??= (async () => {
    const [wc, sdk] = await Promise.all([import("@hashgraph/hedera-wallet-connect"), import("@hiero-ledger/sdk")]);
    const origin = window.location.origin;
    const c = new wc.DAppConnector(
      {
        name: "Parity",
        description: "Autonomous LP risk desk on Hedera: pay per quote in USDC.",
        url: origin,
        icons: [`${origin}/icon.svg`],
      },
      sdk.LedgerId.MAINNET,
      PROJECT_ID,
      Object.values(wc.HederaJsonRpcMethod),
      [wc.HederaSessionEvent.ChainChanged, wc.HederaSessionEvent.AccountsChanged],
      [wc.HederaChainId.Mainnet]
    );
    await c.init({ logger: "error" });
    return c;
  })();
  try {
    return await connectorPromise;
  } catch (err) {
    connectorPromise = null;
    throw err;
  }
}

/** The account of a session restored from an earlier visit, if any. */
export async function restoredAccount(): Promise<string | null> {
  if (!walletPayConfigured()) return null;
  const c = await connector();
  return c.signers[0]?.getAccountId().toString() ?? null;
}

/** Opens the HashPack extension when it is installed, otherwise the WalletConnect QR modal. */
export async function connectWallet(): Promise<string> {
  if (!walletPayConfigured()) throw new Error("Wallet payments are not configured on this deployment.");
  const c = await connector();
  if (c.signers.length === 0) {
    const ext = c.extensions?.find((e) => e.available && /hashpack/i.test(e.name ?? ""));
    if (ext) await c.connectExtension(ext.id);
    else await c.openModal();
  }
  const signer = c.signers[0];
  if (!signer) throw new Error("The wallet did not share an account.");
  return signer.getAccountId().toString();
}

export async function disconnectWallet(): Promise<void> {
  if (!connectorPromise) return;
  const c = await connector();
  await c.disconnectAll().catch(() => undefined);
}

/** USDC balance in whole units, or null if the account holds no USDC association. */
export async function usdcBalance(accountId: string): Promise<number | null> {
  const res = await fetch(`${MIRROR}/accounts/${accountId}/tokens?token.id=${USDC}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { tokens?: { balance: number; decimals?: number }[] };
  const row = body.tokens?.[0];
  return row ? row.balance / 10 ** (row.decimals ?? 6) : null;
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** GET a paid x402 endpoint, paying with the connected wallet when the server answers 402. */
export async function payAndFetch<T>(url: string): Promise<PaidResponse<T>> {
  const c = await connector();
  const walletSigner = c.signers[0];
  if (!walletSigner) throw new Error("Connect HashPack first.");
  const [{ x402Client }, { wrapFetchWithPayment }, { ExactHederaScheme }, sdk] = await Promise.all([
    import("@x402/core/client"),
    import("@x402/fetch"),
    import("@x402/hedera/exact/client"),
    import("@hiero-ledger/sdk"),
  ]);
  const accountId = walletSigner.getAccountId().toString();

  const signer = {
    accountId,
    async createPartiallySignedTransferTransaction(req: PaymentRequirements): Promise<string> {
      const feePayer = (req.extra as { feePayer?: unknown } | undefined)?.feePayer;
      if (typeof feePayer !== "string") throw new Error("The 402 did not name a fee payer.");
      const amount = Number(req.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error(`Unexpected amount ${req.amount}`);
      const tx = new sdk.TransferTransaction();
      if (req.asset === "0.0.0") {
        tx.addHbarTransfer(accountId, sdk.Hbar.fromTinybars(-amount)).addHbarTransfer(req.payTo, sdk.Hbar.fromTinybars(amount));
      } else {
        const token = sdk.TokenId.fromString(req.asset);
        tx.addTokenTransfer(token, accountId, -amount).addTokenTransfer(token, req.payTo, amount);
      }
      tx.setTransactionId(sdk.TransactionId.generate(sdk.AccountId.fromString(feePayer)))
        .setNodeAccountIds([sdk.AccountId.fromString(NODES[Math.floor(Math.random() * NODES.length)])])
        .setTransactionMemo("Parity x402 quote")
        .freeze();
      const signed = await walletSigner.signTransaction(tx);
      return toBase64(signed.toBytes());
    },
  };

  const client = new x402Client().register(NETWORK, new ExactHederaScheme(signer));
  const res = await wrapFetchWithPayment(fetch, client)(url, { method: "GET" });
  const header = res.headers.get("payment-response");
  const settlement = header ? (JSON.parse(atob(header)) as Settlement) : null;
  const text = await res.text();
  let data: T;
  try {
    data = JSON.parse(text) as T;
  } catch {
    throw new Error(`The gateway answered ${res.status} with a non-JSON body.`);
  }
  if (!res.ok) {
    const reason = (data as { error?: string } | null)?.error;
    throw new Error(reason ? `Payment failed: ${reason}` : `The gateway answered ${res.status}.`);
  }
  return { status: res.status, data, settlement };
}
