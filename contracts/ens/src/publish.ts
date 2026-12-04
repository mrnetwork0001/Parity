import {
  encodeFunctionData,
  getAddress,
  namehash,
  parseAbi,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { normalize, packetToBytes, toCoinType } from "viem/ens";
import {
  ERC8004_IDENTITY_REGISTRIES,
  HEDERA_USDC_TOKEN_IDS,
  PERMISSIONED_RESOLVER_INTERFACE_ID,
  type HederaNetwork,
} from "./constants.js";
import { encodePaymentPreferences, PAYMENT_PREFERENCE_KEY, type PaymentPreferenceInput } from "./ensip31.js";
import { ACCOUNTS_CHAINS_KEY, accountsKey, encodeAccountList, encodeAccountsChains } from "./ensip28.js";
import { hederaEntityIdToEvmAddress, hederaEvmChainId, hederaNetworkFromEnv } from "./hedera.js";
import { formatEnsip25Key, formatErc8004AgentRegistry } from "./mandate.js";
import { AGENT_CONTEXT_KEY, agentEndpointKey, PARITY_KEYS } from "./profile.js";

/** Text, ENSIP-24 data and ENSIP-9/11 address records to write on one name. */
export interface EnsRecordSet {
  texts: Array<[key: string, value: string]>;
  datas: Array<[key: string, value: Hex]>;
  addrs: Array<[coinType: bigint, addressBytes: Hex]>;
}

export interface OwnedAccountProof {
  chainId: number;
  account: Address;
  /** abi.encode(uint256 expiresAt, bytes signature) */
  proof: Hex;
}

export interface MandateInput {
  paused?: boolean;
  revoked?: boolean;
  maxLtvBps?: number;
  maxNotionalUsd?: number;
  maxSlippageBps?: number;
  minRebalanceEvUsd?: number;
  allowedPools?: string[];
}

export interface AgentProfileInput {
  ensName: string;
  ensChainId: number;
  name?: string;
  description?: string;
  url?: string;
  avatar?: string;
  /** Overrides the generated agent-context JSON. */
  agentContext?: string;
  /** ENSIP-26 endpoints (protocol -> URL). Empty values are skipped. */
  endpoints?: Record<string, string | undefined>;
  ensip25?: { chainId: number; registry: string; agentId: string } | null;
  /** ENSIP-1 ETH address (coinType 60). */
  address?: Address;
  hederaAccountId?: string;
  hederaNetwork: HederaNetwork;
  /** ENSIP-11 address on the Hedera EVM chain; defaults to the long-zero address of hederaAccountId. */
  hederaEvmAddress?: Address;
  ownedAccounts?: OwnedAccountProof[];
  paymentPreferences?: PaymentPreferenceInput[];
  mandate?: MandateInput;
  fleet?: string[];
  role?: string;
}

/** Build the full ENSIP-5/25/26/28/31 + parity.* record set. Pure; no network. */
export function buildAgentProfileRecords(input: AgentProfileInput): EnsRecordSet {
  const texts: Array<[string, string]> = [];
  const datas: Array<[string, Hex]> = [];
  const addrs: Array<[bigint, Hex]> = [];
  const t = (k: string, v: string | undefined | null) => {
    if (v !== undefined && v !== null && v !== "") texts.push([k, v]);
  };

  // ENSIP-5
  t("description", input.description);
  t("url", input.url);
  t("avatar", input.avatar);

  // ENSIP-25
  let ensip25Key: string | null = null;
  if (input.ensip25) {
    ensip25Key = formatEnsip25Key(input.ensip25.chainId, input.ensip25.registry, input.ensip25.agentId);
    t(ensip25Key, "1"); // spec: SHOULD be "1"
  }

  // ENSIP-26
  const endpoints = Object.fromEntries(Object.entries(input.endpoints ?? {}).filter(([, v]) => !!v)) as Record<string, string>;
  for (const [proto, url] of Object.entries(endpoints)) t(agentEndpointKey(proto), url);

  const hederaChainId = hederaEvmChainId(input.hederaNetwork);
  const hederaEvm =
    input.hederaEvmAddress ?? (input.hederaAccountId ? hederaEntityIdToEvmAddress(input.hederaAccountId) : undefined);

  const pay = input.paymentPreferences ?? [];
  const context =
    input.agentContext ??
    JSON.stringify({
      name: input.name ?? "Parity",
      ens: input.ensName,
      description: input.description,
      role: input.role,
      erc8004: input.ensip25
        ? {
            agentRegistry: formatErc8004AgentRegistry(input.ensip25.chainId, input.ensip25.registry),
            agentId: input.ensip25.agentId,
            ensip25Key,
          }
        : undefined,
      endpoints,
      payments: pay.length
        ? { protocol: "x402", preferenceRecord: PAYMENT_PREFERENCE_KEY, hederaNetwork: input.hederaNetwork, payTo: input.hederaAccountId }
        : undefined,
      mandate: input.mandate ? { killSwitch: PARITY_KEYS.paused, revoke: PARITY_KEYS.revoked, limits: "parity.*" } : undefined,
      hedera: input.hederaAccountId ? { accountId: input.hederaAccountId, network: input.hederaNetwork, evmChainId: hederaChainId } : undefined,
      fleet: input.fleet?.length ? input.fleet : undefined,
    });
  t(AGENT_CONTEXT_KEY, context);

  // parity.* identity/fleet
  t(PARITY_KEYS.hederaAccount, input.hederaAccountId);
  if (input.fleet?.length) t(PARITY_KEYS.fleet, input.fleet.join(","));
  t(PARITY_KEYS.role, input.role);

  // parity.* mandate
  if (input.mandate) texts.push(...mandateTextRecords(input.mandate));

  // ENSIP-1 / ENSIP-11 addresses
  if (input.address) addrs.push([60n, getAddress(input.address).toLowerCase() as Hex]);
  if (hederaEvm) addrs.push([BigInt(toCoinType(hederaChainId)), getAddress(hederaEvm).toLowerCase() as Hex]);

  // ENSIP-28 (data records)
  const owned = input.ownedAccounts ?? [];
  if (owned.length) {
    const byChain = new Map<number, OwnedAccountProof[]>();
    for (const o of owned) byChain.set(o.chainId, [...(byChain.get(o.chainId) ?? []), o]);
    for (const [chainId, list] of byChain) {
      datas.push([accountsKey(chainId), encodeAccountList(list.map((o) => o.account))]);
      for (const o of list) datas.push([`accounts[${chainId}][${getAddress(o.account).toLowerCase()}]`, o.proof]);
    }
    datas.push([ACCOUNTS_CHAINS_KEY, encodeAccountsChains([...byChain.keys()])]);
  }

  // ENSIP-31 (data record)
  if (pay.length) datas.push([PAYMENT_PREFERENCE_KEY, encodePaymentPreferences(pay)]);

  return { texts, datas, addrs };
}

export function mandateTextRecords(m: MandateInput): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  if (m.paused !== undefined) out.push([PARITY_KEYS.paused, String(m.paused)]);
  if (m.revoked !== undefined) out.push([PARITY_KEYS.revoked, String(m.revoked)]);
  if (m.maxLtvBps !== undefined) out.push([PARITY_KEYS.maxLtvBps, String(m.maxLtvBps)]);
  if (m.maxNotionalUsd !== undefined) out.push([PARITY_KEYS.maxNotionalUsd, String(m.maxNotionalUsd)]);
  if (m.maxSlippageBps !== undefined) out.push([PARITY_KEYS.maxSlippageBps, String(m.maxSlippageBps)]);
  if (m.minRebalanceEvUsd !== undefined) out.push([PARITY_KEYS.minRebalanceEvUsd, String(m.minRebalanceEvUsd)]);
  if (m.allowedPools !== undefined) out.push([PARITY_KEYS.allowedPools, m.allowedPools.join(",")]);
  return out;
}

/** Hedera USDC by default (mainnet 0.0.456858 / testnet 0.0.429274), overridable via env. */
export function paymentPreferencesFromEnv(env: NodeJS.ProcessEnv, defaultNetwork: HederaNetwork): PaymentPreferenceInput[] {
  if (env.PARITY_PAYMENT_PREFERENCES === "none") return [];
  const network = (env.PARITY_PAYMENT_NETWORK ?? defaultNetwork) as HederaNetwork;
  const chainId = hederaEvmChainId(network);
  const tokenIds = (env.PARITY_PAYMENT_HTS_TOKEN_IDS ?? HEDERA_USDC_TOKEN_IDS[network] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const entries: PaymentPreferenceInput[] = tokenIds.map((id) => ({ chainId, token: hederaEntityIdToEvmAddress(id) }));
  if (env.PARITY_PAYMENT_ACCEPT_NATIVE === "true") entries.push({ chainId });
  return entries;
}

export function mandateFromEnv(env: NodeJS.ProcessEnv): MandateInput {
  const num = (k: string, d: number): number => {
    const v = env[k];
    if (v === undefined || v === "") return d;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${k} must be a non-negative number`);
    return n;
  };
  return {
    maxLtvBps: num("PARITY_MAX_LTV_BPS", 6500),
    maxNotionalUsd: num("PARITY_MAX_NOTIONAL_USD", 1000),
    maxSlippageBps: num("PARITY_MAX_SLIPPAGE_BPS", 60),
    minRebalanceEvUsd: num("PARITY_MIN_REBALANCE_EV_USD", 0.01),
    allowedPools: (env.PARITY_ALLOWED_POOLS ?? "saucerswap-hbar-usdc-v2").split(",").map((s) => s.trim()).filter(Boolean),
  };
}

export function endpointsFromEnv(env: NodeJS.ProcessEnv): Record<string, string | undefined> {
  const gw = env.X402_GATEWAY_URL?.replace(/\/+$/, "");
  return {
    x402: env.PARITY_X402_ENDPOINT ?? gw,
    ucp: gw ? `${gw}/.well-known/ucp` : undefined,
    web: env.PARITY_WEB_URL ?? gw,
    mcp: env.PARITY_MCP_URL,
    a2a: env.PARITY_A2A_URL,
  };
}

export function ensip25FromEnv(env: NodeJS.ProcessEnv): AgentProfileInput["ensip25"] {
  const agentId = env.ERC8004_AGENT_ID;
  if (!agentId) return null;
  const chainId = Number(env.ERC8004_CHAIN_ID ?? 1);
  const registry = env.ERC8004_REGISTRY_ADDRESS || ERC8004_IDENTITY_REGISTRIES[chainId];
  if (!registry) throw new Error(`No ERC-8004 registry known for chain ${chainId}; set ERC8004_REGISTRY_ADDRESS`);
  return { chainId, registry, agentId };
}

// ---------------------------------------------------------------------------
// Resolver call encoding
// ---------------------------------------------------------------------------

/**
 * - permissioned: ENSv2 PermissionedResolver: setters take the DNS-encoded name (bytes), EAC-gated.
 * - node-data:    PublicResolverV2-style: setters take bytes32 node and support setData (ENSIP-24).
 * - node:         legacy ENSv1 PublicResolver: bytes32 node, NO setData (ENSIP-28/31 cannot be written).
 */
export type ResolverKind = "permissioned" | "node-data" | "node";

export const PERMISSIONED_RESOLVER_ABI = parseAbi([
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function multicall(bytes[] calls) returns (bytes[])",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
]);

export const NODE_RESOLVER_ABI = parseAbi([
  "function setText(bytes32 node, string key, string value)",
  "function setData(bytes32 node, string key, bytes value)",
  "function setAddr(bytes32 node, uint256 coinType, bytes a)",
  "function multicall(bytes[] data) returns (bytes[])",
]);

export function dnsEncodeName(name: string): Hex {
  return toHex(packetToBytes(normalize(name)));
}

export async function detectResolverKind(client: PublicClient, resolver: Address): Promise<ResolverKind> {
  const isPermissioned = await client
    .readContract({ address: resolver, abi: PERMISSIONED_RESOLVER_ABI, functionName: "supportsInterface", args: [PERMISSIONED_RESOLVER_INTERFACE_ID] })
    .catch(() => false);
  if (isPermissioned) return "permissioned";
  const code = (await client.getCode({ address: resolver })) ?? "0x";
  if (code === "0x") throw new Error(`Resolver ${resolver} has no code`);
  // Proxies hide selectors; treat a delegating proxy conservatively as node-data only if the selector is visible.
  return code.includes(toFunctionSelector("setData(bytes32,string,bytes)").slice(2)) ? "node-data" : "node";
}

export interface EncodedRecordCalls {
  calls: Hex[];
  skipped: string[];
}

export function encodeRecordCalls(kind: ResolverKind, ensName: string, set: EnsRecordSet): EncodedRecordCalls {
  const calls: Hex[] = [];
  const skipped: string[] = [];
  if (kind === "permissioned") {
    const name = dnsEncodeName(ensName);
    for (const [k, v] of set.texts) calls.push(encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "setText", args: [name, k, v] }));
    for (const [k, v] of set.datas) calls.push(encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "setData", args: [name, k, v] }));
    for (const [c, a] of set.addrs) calls.push(encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "setAddress", args: [name, c, a] }));
  } else {
    const node = namehash(normalize(ensName));
    for (const [k, v] of set.texts) calls.push(encodeFunctionData({ abi: NODE_RESOLVER_ABI, functionName: "setText", args: [node, k, v] }));
    if (kind === "node-data") {
      for (const [k, v] of set.datas) calls.push(encodeFunctionData({ abi: NODE_RESOLVER_ABI, functionName: "setData", args: [node, k, v] }));
    } else {
      skipped.push(...set.datas.map(([k]) => `${k} (resolver has no ENSIP-24 setData)`));
    }
    for (const [c, a] of set.addrs) calls.push(encodeFunctionData({ abi: NODE_RESOLVER_ABI, functionName: "setAddr", args: [node, c, a] }));
  }
  return { calls, skipped };
}

/** Wrap calls into a single resolver multicall (one L1 transaction). */
export function encodeMulticall(calls: Hex[]): Hex {
  return encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "multicall", args: [calls] });
}

/** ENSv2 EAC: calldata granting `account` ROLE_SET_TEXT for one text key on a PermissionedResolver. */
export function encodeGrantTextSetter(ensName: string, key: string, account: Address): Hex {
  const setter = encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "setText", args: [dnsEncodeName(ensName), key, ""] });
  return encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: "grantSetterRoles", args: [setter, account] });
}

/**
 * Assemble the desk's AgentProfileInput from env (no hard-coded identity; safe defaults only).
 * ENSIP-28 proofs must be signed separately (see signAccountConsent) and passed in.
 */
export function profileInputFromEnv(
  env: NodeJS.ProcessEnv,
  ensName: string,
  ensChainId: number,
  extras: { ownedAccounts?: OwnedAccountProof[]; agentAddress?: Address; includeMandate?: boolean } = {}
): AgentProfileInput {
  const hederaNetwork = hederaNetworkFromEnv(env);
  return {
    ensName,
    ensChainId,
    name: env.PARITY_AGENT_NAME ?? "Parity",
    description:
      env.PARITY_AGENT_DESCRIPTION ??
      "Parity: autonomous LP risk agent on Hedera. Sells LVR/toxicity risk quotes and rebalance plans to other agents over x402; risk limits and kill-switch live in this ENS name.",
    url: env.PARITY_WEB_URL ?? env.X402_GATEWAY_URL,
    avatar: env.PARITY_AVATAR_URL,
    agentContext: env.PARITY_AGENT_CONTEXT,
    endpoints: endpointsFromEnv(env),
    ensip25: ensip25FromEnv(env),
    address: extras.agentAddress ?? (env.ENS_AGENT_ADDRESS ? getAddress(env.ENS_AGENT_ADDRESS) : undefined),
    hederaAccountId: env.HEDERA_OPERATOR_ID && env.HEDERA_OPERATOR_ID !== "0.0.xxxxx" ? env.HEDERA_OPERATOR_ID : undefined,
    hederaNetwork,
    hederaEvmAddress: env.HEDERA_OPERATOR_EVM_ADDRESS ? getAddress(env.HEDERA_OPERATOR_EVM_ADDRESS) : undefined,
    ownedAccounts: extras.ownedAccounts,
    paymentPreferences: paymentPreferencesFromEnv(env, hederaNetwork),
    mandate: extras.includeMandate === false ? undefined : { ...mandateFromEnv(env), paused: false, revoked: false },
    fleet: (env.PARITY_FLEET ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    role: env.PARITY_ROLE ?? "desk",
  };
}
