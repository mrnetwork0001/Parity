import { keccak256, stringToHex, type Address, type PublicClient } from "viem";
import { normalize } from "viem/ens";
import type { EnsMandate } from "@parity/quant-kernel";
import {
  ENS_CHAINS,
  ERC8004_IDENTITY_REGISTRIES,
  HEDERA_EVM_CHAIN_IDS,
  RESOLVER_ROLES,
  resolveEnsChainName,
  type EnsChainName,
  type HederaNetwork,
} from "./constants.js";
import { encodeEip155InteropAddress } from "./erc7930.js";
import { hederaNetworkFromEnv } from "./hedera.js";
import { createAccountClients, createEnsPublicClient, createViemEnsReader, type EnsRecordReader } from "./reader.js";
import { PARITY_KEYS, PARITY_MANDATE_KEYS, readEnsAgentProfile, type EnsAgentProfile } from "./profile.js";

export type EnsMandateReadMode = "live" | "fallback";
export type EnsMandateSource = "mainnet-live" | "sepolia-live" | "cached" | "unavailable" | "local-fallback";

export interface EnsReadOptions {
  ensName?: string;
  /** "mainnet" (default) | "sepolia". Env: ENS_CHAIN. */
  chain?: EnsChainName;
  /** Env: ENS_RPC_URL (SEPOLIA_RPC_URL is still honoured when chain = sepolia). */
  rpcUrl?: string;
  agentId?: string;
  /** ERC-8004 IdentityRegistry address. Env: ERC8004_REGISTRY_ADDRESS (defaults per ERC8004_CHAIN_ID). */
  erc8004Registry?: string;
  /** Chain where the ERC-8004 registry lives (ENSIP-25 key uses it). Env: ERC8004_CHAIN_ID, default 1. */
  erc8004ChainId?: number;
  hederaAccountId?: string;
  /** Env: ENS_HEDERA_NETWORK, default hedera:mainnet. Selects the ENSIP-11/28 Hedera EVM chain. */
  hederaNetwork?: HederaNetwork;
  /** Env: ENS_MANDATE_READ_MODE. "fallback" = local dev only, always-active mandate. */
  mode?: EnsMandateReadMode;
  /** @deprecated use mode: "fallback". */
  fallbackMode?: boolean;
  /** Env: ENS_MANDATE_MAX_STALENESS_MS, default 300000. */
  maxStalenessMs?: number;
  /** Skip the ENSIP-26/28/31 profile read (mandate only). Default false. */
  skipProfile?: boolean;
  /**
   * If set (env ENS_AGENT_ADDRESS + ENS_REQUIRE_EAC_DELEGATION=true), the mandate is only active
   * while this address still holds ROLE_SET_TEXT for every parity.* key on the name's ENSv2
   * PermissionedResolver. Revoking the delegation then acts as a kill-switch.
   */
  requireEacDelegate?: Address;
  /** Injected record reader (tests). */
  reader?: EnsRecordReader;
  /** Injected viem client (used to build the reader when `reader` is not given). */
  client?: PublicClient;
  /** Injected clock (tests). */
  now?: () => number;
  /** Injected cache (tests). Defaults to a module-level cache. */
  cache?: Map<string, EnsMandateReadResult>;
  env?: NodeJS.ProcessEnv;
}

export interface EnsMandateReadResult {
  mandate: EnsMandate;
  ensip25Key: string;
  ensip25Value: string | null;
  source: EnsMandateSource;
  profile: EnsAgentProfile | null;
  /** Wall-clock ms of the successful chain read this result is based on (cached: the original read). */
  readAtMs: number;
  /** Human-readable reasons when mandate.active is false (or warnings). */
  reasons: string[];
}

export const DEFAULT_MAX_STALENESS_MS = 300_000;

/**
 * ENSIP-25 key: `agent-registration[<ERC-7930 registry>][<agentId>]`
 * (https://docs.ens.domains/ensip/25). The registry is the ERC-7930 interoperable address
 * (eip155 chain of the registry + 20-byte address), lowercase hex.
 * Example (spec): chain 1, 0x8004A169...a432, agent 167 =>
 *   agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]
 */
export function formatEnsip25Key(chainId: number, registryAddress: string, agentId: string): string {
  if (!agentId || /[[\]]/.test(agentId)) throw new Error(`ENSIP-25 agentId must be non-empty and contain no brackets: "${agentId}"`);
  return `agent-registration[${encodeEip155InteropAddress(chainId, registryAddress)}][${agentId}]`;
}

/** ERC-8004 `agentRegistry` string: {namespace}:{chainId}:{identityRegistry}. */
export function formatErc8004AgentRegistry(chainId: number, registryAddress: string): string {
  return `eip155:${chainId}:${registryAddress}`;
}

export function parseMandateTextRecords(
  records: Record<string, string | null | undefined>,
  defaults: {
    ensName: string;
    agentId: string;
    erc8004Registry: string;
    hederaAccountId: string;
    updatedAtBlock: number;
    ensip25Verified: boolean;
  }
): EnsMandate {
  const parseNum = (val: string | null | undefined, fallback: number): number => {
    if (!val) return fallback;
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };

  const poolsRaw = records[PARITY_KEYS.allowedPools];
  const allowedPools = poolsRaw
    ? poolsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : ["saucerswap-hbar-usdc-v2"];

  const revoked = records[PARITY_KEYS.revoked]?.toLowerCase() === "true";
  const paused = records[PARITY_KEYS.paused]?.toLowerCase() === "true";

  return {
    ensName: defaults.ensName,
    agentId: defaults.agentId,
    erc8004Registry: defaults.erc8004Registry,
    hederaAccountId: records[PARITY_KEYS.hederaAccount] || defaults.hederaAccountId,
    active: !revoked && !paused && defaults.ensip25Verified,
    revoked,
    maxLtvBps: parseNum(records[PARITY_KEYS.maxLtvBps], 6500),
    maxNotionalUsd: parseNum(records[PARITY_KEYS.maxNotionalUsd], 1000),
    maxSlippageBps: parseNum(records[PARITY_KEYS.maxSlippageBps], 60),
    minRebalanceEvUsd: parseNum(records[PARITY_KEYS.minRebalanceEvUsd], 0.01),
    allowedPools,
    updatedAtBlock: defaults.updatedAtBlock,
  };
}

/** Inactive, paused, zero-limit mandate used when ENS cannot be read (fail closed). */
export function inactiveMandate(d: { ensName: string; agentId: string; erc8004Registry: string; hederaAccountId: string }): EnsMandate {
  return {
    ensName: d.ensName,
    agentId: d.agentId,
    erc8004Registry: d.erc8004Registry,
    hederaAccountId: d.hederaAccountId,
    active: false,
    revoked: false,
    maxLtvBps: 0,
    maxNotionalUsd: 0,
    maxSlippageBps: 0,
    minRebalanceEvUsd: 0,
    allowedPools: [],
    updatedAtBlock: 0,
  };
}

/**
 * EAC check on an ENSv2 PermissionedResolver: does `delegate` hold ROLE_SET_TEXT for `key`?
 * Resource = uint256(keccak256(bytes(key))) (PermissionedResolverLib.resource(string)).
 * hasRoles() also honours roles granted on ROOT_RESOURCE (0).
 */
export async function checkEacRole(
  client: PublicClient,
  resolver: Address,
  key: string,
  delegate: Address,
  roleBitmap: bigint = RESOLVER_ROLES.ROLE_SET_TEXT
): Promise<boolean> {
  const reader = createViemEnsReader(client);
  return reader.hasRoles!(resolver, textRecordResource(key), roleBitmap, delegate);
}

export function textRecordResource(key: string): bigint {
  return BigInt(keccak256(stringToHex(key)));
}

const moduleCache = new Map<string, EnsMandateReadResult>();
export function clearEnsMandateCache(): void {
  moduleCache.clear();
}

export interface ResolvedEnsConfig {
  chain: EnsChainName;
  chainId: number;
  rpcUrl: string;
  ensName: string | null;
  agentId: string | null;
  erc8004ChainId: number;
  erc8004Registry: string | null;
  hederaAccountId: string;
  hederaNetwork: HederaNetwork;
  mode: EnsMandateReadMode;
  maxStalenessMs: number;
  requireEacDelegate: Address | null;
}

/** Resolve configuration from options + env. No network access. */
export function resolveEnsConfig(options: EnsReadOptions = {}): ResolvedEnsConfig {
  const env = options.env ?? process.env;
  const chain = options.chain ?? resolveEnsChainName(env.ENS_CHAIN);
  const rpcUrl =
    options.rpcUrl ??
    env.ENS_RPC_URL ??
    (chain === "sepolia" ? env.SEPOLIA_RPC_URL : undefined) ??
    ENS_CHAINS[chain].defaultRpcUrl;
  const erc8004ChainId = options.erc8004ChainId ?? Number(env.ERC8004_CHAIN_ID ?? 1);
  if (!Number.isSafeInteger(erc8004ChainId) || erc8004ChainId <= 0) throw new Error(`Invalid ERC8004_CHAIN_ID ${env.ERC8004_CHAIN_ID}`);
  const erc8004Registry =
    options.erc8004Registry ?? (env.ERC8004_REGISTRY_ADDRESS || undefined) ?? ERC8004_IDENTITY_REGISTRIES[erc8004ChainId] ?? null;
  const mode: EnsMandateReadMode =
    options.mode ?? (options.fallbackMode || env.ENS_MANDATE_READ_MODE === "fallback" ? "fallback" : "live");
  const maxStalenessMs = options.maxStalenessMs ?? Number(env.ENS_MANDATE_MAX_STALENESS_MS ?? DEFAULT_MAX_STALENESS_MS);
  const requireEac =
    options.requireEacDelegate ??
    (env.ENS_REQUIRE_EAC_DELEGATION === "true" && env.ENS_AGENT_ADDRESS ? (env.ENS_AGENT_ADDRESS as Address) : null);
  return {
    chain,
    chainId: ENS_CHAINS[chain].chainId,
    rpcUrl,
    ensName: options.ensName ?? env.ENS_NAME ?? env.ENS_SUBNAME ?? null,
    agentId: options.agentId ?? (env.ERC8004_AGENT_ID || null),
    erc8004ChainId,
    erc8004Registry,
    hederaAccountId: options.hederaAccountId ?? env.HEDERA_OPERATOR_ID ?? "",
    hederaNetwork: options.hederaNetwork ?? hederaNetworkFromEnv(env),
    mode,
    maxStalenessMs: Number.isFinite(maxStalenessMs) && maxStalenessMs >= 0 ? maxStalenessMs : DEFAULT_MAX_STALENESS_MS,
    requireEacDelegate: requireEac,
  };
}

/**
 * Read Parity's risk mandate + agent profile from ENS. FAIL-CLOSED:
 * - live (default): the mandate is active only if the ENSIP-25 record for the configured
 *   ERC-8004 registry/agent is non-empty AND parity.paused/parity.revoked are not "true"
 *   (AND, if required, the EAC delegation is still in place).
 * - on an RPC failure: reuse the last successful read if younger than maxStalenessMs
 *   (source "cached"), otherwise return an inactive, zero-limit mandate (source "unavailable").
 * - ENS_MANDATE_READ_MODE=fallback (explicit, local dev only): always-active defaults
 *   (source "local-fallback").
 */
export async function readEnsMandate(options: EnsReadOptions = {}): Promise<EnsMandateReadResult> {
  const now = options.now ?? Date.now;
  const cache = options.cache ?? moduleCache;
  let cfg: ResolvedEnsConfig;
  try {
    cfg = resolveEnsConfig(options);
  } catch (err) {
    // Misconfiguration fails closed too.
    return {
      mandate: inactiveMandate({ ensName: options.ensName ?? "", agentId: options.agentId ?? "", erc8004Registry: options.erc8004Registry ?? "", hederaAccountId: options.hederaAccountId ?? "" }),
      ensip25Key: "",
      ensip25Value: null,
      source: "unavailable",
      profile: null,
      readAtMs: now(),
      reasons: [`ENS config error: ${(err as Error).message}`],
    };
  }
  const ensName = cfg.ensName ?? "";
  const agentId = cfg.agentId ?? "";
  const erc8004Registry = cfg.erc8004Registry ?? "";
  const reasons: string[] = [];

  let ensip25Key = "";
  if (cfg.agentId && cfg.erc8004Registry) {
    try {
      ensip25Key = formatEnsip25Key(cfg.erc8004ChainId, cfg.erc8004Registry, cfg.agentId);
    } catch (err) {
      reasons.push((err as Error).message);
    }
  }
  const identity = { ensName, agentId, erc8004Registry, hederaAccountId: cfg.hederaAccountId };

  if (cfg.mode === "fallback") {
    return {
      mandate: parseMandateTextRecords({}, { ...identity, updatedAtBlock: 0, ensip25Verified: true }),
      ensip25Key,
      ensip25Value: null,
      source: "local-fallback",
      profile: null,
      readAtMs: now(),
      reasons: ["ENS_MANDATE_READ_MODE=fallback: local-dev mandate, NOT read from ENS"],
    };
  }

  if (!cfg.ensName) reasons.push("ENS name not configured (ENS_NAME / ENS_SUBNAME)");
  if (!cfg.agentId) reasons.push("ERC8004_AGENT_ID not configured: cannot verify ENSIP-25");
  if (!cfg.erc8004Registry) reasons.push(`No ERC-8004 registry known for chain ${cfg.erc8004ChainId}; set ERC8004_REGISTRY_ADDRESS`);
  if (!cfg.ensName) {
    return { mandate: inactiveMandate(identity), ensip25Key, ensip25Value: null, source: "unavailable", profile: null, readAtMs: now(), reasons };
  }

  const cacheKey = `${cfg.chainId}:${ensName}:${ensip25Key}`;
  let name: string;
  try {
    name = normalize(ensName);
  } catch (err) {
    reasons.push(`Invalid ENS name: ${(err as Error).message}`);
    return { mandate: inactiveMandate(identity), ensip25Key, ensip25Value: null, source: "unavailable", profile: null, readAtMs: now(), reasons };
  }

  try {
    const reader =
      options.reader ??
      createViemEnsReader(options.client ?? createEnsPublicClient(cfg.chain, cfg.rpcUrl), {
        accountClients: createAccountClients([HEDERA_EVM_CHAIN_IDS[cfg.hederaNetwork]], options.env ?? process.env),
      });

    const keys = [...PARITY_MANDATE_KEYS];
    const [blockNumber, ensip25Value, ...values] = await Promise.all([
      reader.getBlockNumber(),
      ensip25Key ? reader.getText(name, ensip25Key) : Promise.resolve(null),
      ...keys.map((k) => reader.getText(name, k)),
    ]);
    const recordMap: Record<string, string | null> = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
    const ensip25Verified = typeof ensip25Value === "string" && ensip25Value.length > 0;
    if (ensip25Key && !ensip25Verified) reasons.push(`ENSIP-25 record ${ensip25Key} is missing or empty: agent identity NOT verified`);

    const mandate = parseMandateTextRecords(recordMap, {
      ...identity,
      updatedAtBlock: Number(blockNumber),
      ensip25Verified,
    });
    if (recordMap[PARITY_KEYS.paused]?.toLowerCase() === "true") reasons.push("parity.paused=true");
    if (mandate.revoked) reasons.push("parity.revoked=true");

    let profile: EnsAgentProfile | null = null;
    if (!options.skipProfile) {
      try {
        profile = await readEnsAgentProfile(reader, {
          ensName: name,
          ensip25Key: ensip25Key || null,
          ensip25Value: ensip25Value ?? null,
          hederaEvmChainId: HEDERA_EVM_CHAIN_IDS[cfg.hederaNetwork],
          nowMs: now(),
        });
      } catch (err) {
        reasons.push(`profile read failed: ${(err as Error).message.split("\n")[0]}`);
      }
    }

    if (cfg.requireEacDelegate) {
      const resolver = profile?.resolverAddress ?? (await reader.getResolver(name));
      if (!resolver || !reader.hasRoles) {
        mandate.active = false;
        reasons.push("EAC delegation required but resolver/EAC unavailable");
      } else {
        const checks = await Promise.all(
          keys.map((k) => reader.hasRoles!(resolver, textRecordResource(k), RESOLVER_ROLES.ROLE_SET_TEXT, cfg.requireEacDelegate!))
        );
        const missing = keys.filter((_, i) => !checks[i]);
        if (missing.length) {
          mandate.active = false;
          reasons.push(`EAC delegation to ${cfg.requireEacDelegate} missing for: ${missing.join(", ")}`);
        }
      }
    }

    const result: EnsMandateReadResult = {
      mandate,
      ensip25Key,
      ensip25Value: ensip25Value ?? null,
      source: cfg.chain === "mainnet" ? "mainnet-live" : "sepolia-live",
      profile,
      readAtMs: now(),
      reasons,
    };
    cache.set(cacheKey, result);
    return result;
  } catch (err) {
    const message = (err as Error)?.message?.split("\n")[0] ?? String(err);
    const cached = cache.get(cacheKey);
    if (cached && now() - cached.readAtMs <= cfg.maxStalenessMs) {
      return {
        ...cached,
        source: "cached",
        reasons: [...cached.reasons, `ENS RPC failed (${message}); using read from ${now() - cached.readAtMs}ms ago`],
      };
    }
    reasons.push(`ENS RPC failed (${message}); no fresh cache: failing closed`);
    return {
      mandate: inactiveMandate(identity),
      ensip25Key,
      ensip25Value: null,
      source: "unavailable",
      profile: null,
      readAtMs: now(),
      reasons,
    };
  }
}
