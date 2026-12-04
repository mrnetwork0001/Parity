import { getAddress, namehash, type Address, type Hex } from "viem";
import { normalize, toCoinType } from "viem/ens";
import { decodePaymentPreferences, PAYMENT_PREFERENCE_KEY, type PaymentPreferences } from "./ensip31.js";
import {
  ACCOUNTS_CHAINS_KEY,
  accountProofKey,
  accountsKey,
  decodeAccountList,
  decodeAccountsChains,
  verifyOwnedAccount,
  type OwnedAccountVerification,
} from "./ensip28.js";
import { decodeInteropAddress } from "./erc7930.js";
import type { EnsRecordReader } from "./reader.js";

/**
 * ENSIP-26 Agent Text Records (draft): https://docs.ens.domains/ensip/26
 *   agent-context            free-form (we publish JSON)
 *   agent-endpoint[<proto>]  URL. Standard protocols: mcp, a2a, web.
 * The spec allows additional protocol values ("MAY be used as the ecosystem evolves"). Parity
 * also publishes `x402` (paid HTTP API base URL) and `ucp` (/.well-known/ucp card); these two
 * are NOT standardized by ENSIP-26.
 */
export const AGENT_CONTEXT_KEY = "agent-context";
export const STANDARD_ENDPOINT_PROTOCOLS = ["mcp", "a2a", "web"] as const;
export const EXTENSION_ENDPOINT_PROTOCOLS = ["x402", "ucp"] as const;
export const agentEndpointKey = (protocol: string): string => `agent-endpoint[${protocol}]`;

/** ENSIP-5 global keys we read. */
export const ENSIP5_KEYS = ["description", "url", "avatar"] as const;

/** Parity-specific (non-standard) text records. */
export const PARITY_KEYS = {
  revoked: "parity.revoked",
  paused: "parity.paused",
  maxLtvBps: "parity.maxLtvBps",
  maxNotionalUsd: "parity.maxNotionalUsd",
  maxSlippageBps: "parity.maxSlippageBps",
  minRebalanceEvUsd: "parity.minRebalanceEvUsd",
  allowedPools: "parity.allowedPools",
  hederaAccount: "parity.hederaAccount",
  fleet: "parity.fleet",
  role: "parity.role",
} as const;

/** The parity.* keys that make up the risk mandate (delegable to the agent via ENSv2 EAC). */
export const PARITY_MANDATE_KEYS = [
  PARITY_KEYS.revoked,
  PARITY_KEYS.paused,
  PARITY_KEYS.maxLtvBps,
  PARITY_KEYS.maxNotionalUsd,
  PARITY_KEYS.maxSlippageBps,
  PARITY_KEYS.minRebalanceEvUsd,
  PARITY_KEYS.allowedPools,
  PARITY_KEYS.hederaAccount,
] as const;

export interface EnsAgentRegistrationRef {
  key: string;
  registryInterop: Hex;
  registryChainId: number | null;
  registryAddress: Address | null;
  agentId: string;
  value: string | null;
  verified: boolean;
}

export interface EnsOwnedAccount extends OwnedAccountVerification {
  proofKey: string;
}

export interface EnsAgentProfile {
  ensName: string;
  node: Hex;
  ensChainId: number;
  resolverAddress: Address | null;
  /** ENSIP-1 ETH address record. */
  address: Address | null;
  /** Raw ENSIP-5 `avatar` record (URI / NFT ref), unresolved. */
  avatar: string | null;
  description: string | null;
  url: string | null;
  /** ENSIP-26 agent-context, raw. */
  agentContext: string | null;
  /** agent-context parsed as JSON when it is JSON, else null. */
  agentContextJson: Record<string, unknown> | null;
  /** ENSIP-26 agent-endpoint[<protocol>] -> URL (only set ones). */
  endpoints: Record<string, string>;
  /** ENSIP-25 registration this profile was checked against. */
  registration: EnsAgentRegistrationRef | null;
  /** ENSIP-28 listed accounts with per-account consent verification. */
  ownedAccounts: EnsOwnedAccount[];
  /** Hedera account id, from parity.hederaAccount (ENSIP-28 cannot carry native 0.0.x ids). */
  hederaAccountId: string | null;
  /** ENSIP-11 address record for the Hedera EVM chain (coinType = 0x80000000 | 295/296). */
  hederaEvmAddress: Address | null;
  hederaEvmChainId: number;
  /** ENSIP-31 payment-preference. */
  paymentPreferences: PaymentPreferences;
  /** Fleet subnames advertised by the parent desk (parity.fleet). */
  fleet: string[];
  role: string | null;
}

/**
 * Parse an ENSIP-25 key `agent-registration[<erc7930 registry>][<agentId>]`.
 */
export function parseEnsip25Key(key: string): { registryInterop: Hex; agentId: string } | null {
  const m = /^agent-registration\[(0x[0-9a-fA-F]+)\]\[([^[\]]+)\]$/.exec(key);
  if (!m) return null;
  return { registryInterop: m[1].toLowerCase() as Hex, agentId: m[2] };
}

export function parseAgentContext(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const splitList = (raw: string | null | undefined): string[] =>
  raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : [];

export interface ReadProfileOptions {
  ensName: string;
  ensip25Key?: string | null;
  /** Pre-read ENSIP-25 value (avoids a second lookup). */
  ensip25Value?: string | null;
  hederaEvmChainId: number;
  /** Extra ENSIP-28 chains to check if `accounts-chains` is not published. */
  accountChainIds?: number[];
  endpointProtocols?: string[];
  nowMs?: number;
}

/**
 * Read the full ENSIP-25/26/28/31 agent profile. Throws on transport failures (see EnsRecordReader).
 */
export async function readEnsAgentProfile(reader: EnsRecordReader, opts: ReadProfileOptions): Promise<EnsAgentProfile> {
  const name = normalize(opts.ensName);
  const node = namehash(name);
  const protocols = opts.endpointProtocols ?? [...STANDARD_ENDPOINT_PROTOCOLS, ...EXTENSION_ENDPOINT_PROTOCOLS];
  const hederaCoinType = toCoinType(opts.hederaEvmChainId);

  const [resolverAddress, address, hederaEvmAddress, payRaw, chainsRaw, description, url, avatar, agentContext, hederaAccountId, fleetRaw, role, ...endpointValues] =
    await Promise.all([
      reader.getResolver(name),
      reader.getAddress(name),
      reader.getAddress(name, hederaCoinType),
      reader.getData(name, PAYMENT_PREFERENCE_KEY),
      reader.getData(name, ACCOUNTS_CHAINS_KEY),
      reader.getText(name, "description"),
      reader.getText(name, "url"),
      reader.getText(name, "avatar"),
      reader.getText(name, AGENT_CONTEXT_KEY),
      reader.getText(name, PARITY_KEYS.hederaAccount),
      reader.getText(name, PARITY_KEYS.fleet),
      reader.getText(name, PARITY_KEYS.role),
      ...protocols.map((p) => reader.getText(name, agentEndpointKey(p))),
    ]);

  const endpoints: Record<string, string> = {};
  protocols.forEach((p, i) => {
    const v = endpointValues[i];
    if (v) endpoints[p] = v;
  });

  // ENSIP-25 registration reference.
  let registration: EnsAgentRegistrationRef | null = null;
  if (opts.ensip25Key) {
    const parsed = parseEnsip25Key(opts.ensip25Key);
    const value = opts.ensip25Value !== undefined ? opts.ensip25Value : await reader.getText(name, opts.ensip25Key);
    let registryChainId: number | null = null;
    let registryAddress: Address | null = null;
    if (parsed) {
      try {
        const ia = decodeInteropAddress(parsed.registryInterop);
        registryChainId = ia.evmChainId ?? null;
        registryAddress = ia.evmAddress ?? null;
      } catch {
        /* leave nulls */
      }
    }
    registration = {
      key: opts.ensip25Key,
      registryInterop: parsed?.registryInterop ?? ("0x" as Hex),
      registryChainId,
      registryAddress,
      agentId: parsed?.agentId ?? "",
      value: value ?? null,
      verified: typeof value === "string" && value.length > 0,
    };
  }

  // ENSIP-28 owned accounts.
  let chainIds: number[] = [];
  try {
    chainIds = decodeAccountsChains(chainsRaw);
  } catch {
    chainIds = [];
  }
  if (chainIds.length === 0) chainIds = [...new Set([reader.chainId, opts.hederaEvmChainId, ...(opts.accountChainIds ?? [])])];
  const lists = await Promise.all(chainIds.map((id) => reader.getData(name, accountsKey(id))));
  const pairs: Array<{ chainId: number; account: Address }> = [];
  lists.forEach((raw, i) => {
    try {
      for (const account of decodeAccountList(raw)) pairs.push({ chainId: chainIds[i], account });
    } catch {
      /* malformed list => no accounts on that chain */
    }
  });
  const proofs = await Promise.all(pairs.map((p) => reader.getData(name, accountProofKey(p.chainId, p.account))));
  const nowSec = BigInt(Math.floor((opts.nowMs ?? Date.now()) / 1000));
  const ownedAccounts: EnsOwnedAccount[] = await Promise.all(
    pairs.map(async (p, i) => ({
      proofKey: accountProofKey(p.chainId, p.account),
      ...(await verifyOwnedAccount(
        { node, ensChainId: reader.chainId, accountChainId: p.chainId, account: p.account, proof: proofs[i], nowSec },
        {
          getCode: reader.getCode?.bind(reader),
          isValidSignature: reader.isValidSignature?.bind(reader),
        }
      )),
    }))
  );

  return {
    ensName: name,
    node,
    ensChainId: reader.chainId,
    resolverAddress,
    address: address ? getAddress(address) : null,
    avatar,
    description,
    url,
    agentContext,
    agentContextJson: parseAgentContext(agentContext),
    endpoints,
    registration,
    ownedAccounts,
    hederaAccountId,
    hederaEvmAddress: hederaEvmAddress ? getAddress(hederaEvmAddress) : null,
    hederaEvmChainId: opts.hederaEvmChainId,
    paymentPreferences: decodePaymentPreferences(payRaw),
    fleet: splitList(fleetRaw),
    role,
  };
}
