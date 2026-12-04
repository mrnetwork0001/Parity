import { getAddress, type Address } from "viem";
import { HEDERA_EVM_CHAIN_IDS, type HederaNetwork } from "./constants.js";

const ENTITY_ID_RE = /^(\d{1,19})\.(\d{1,19})\.(\d{1,19})$/;

/**
 * Convert a Hedera entity id (`shard.realm.num`) to its "long-zero" EVM address
 * (4-byte shard | 8-byte realm | 8-byte num), as used by the Hedera EVM for HTS tokens
 * and accounts without an ECDSA alias.
 */
export function hederaEntityIdToEvmAddress(entityId: string): Address {
  const m = ENTITY_ID_RE.exec(entityId.trim());
  if (!m) throw new Error(`Invalid Hedera entity id: ${entityId}`);
  const [shard, realm, num] = [BigInt(m[1]), BigInt(m[2]), BigInt(m[3])];
  const hex =
    shard.toString(16).padStart(8, "0") +
    realm.toString(16).padStart(16, "0") +
    num.toString(16).padStart(16, "0");
  if (hex.length !== 40) throw new Error(`Hedera entity id out of range: ${entityId}`);
  return getAddress(`0x${hex}`);
}

/** Inverse of hederaEntityIdToEvmAddress. Returns null when the address is not long-zero. */
export function evmAddressToHederaEntityId(address: string): string | null {
  const hex = address.toLowerCase().replace(/^0x/, "");
  if (hex.length !== 40) return null;
  const shard = BigInt(`0x${hex.slice(0, 8)}`);
  const realm = BigInt(`0x${hex.slice(8, 24)}`);
  const num = BigInt(`0x${hex.slice(24)}`);
  // Long-zero addresses keep shard/realm tiny; anything else is an ECDSA alias / regular EVM address.
  if (shard > 0xffffn || realm > 0xffffn || num === 0n) return null;
  return `${shard}.${realm}.${num}`;
}

export function hederaNetworkFromEvmChainId(chainId: number): HederaNetwork | null {
  for (const [net, id] of Object.entries(HEDERA_EVM_CHAIN_IDS)) {
    if (id === chainId) return net as HederaNetwork;
  }
  return null;
}

export function hederaEvmChainId(network: string): number {
  const id = (HEDERA_EVM_CHAIN_IDS as Record<string, number>)[network];
  if (!id) throw new Error(`Unknown Hedera network "${network}" (expected hedera:mainnet|hedera:testnet|hedera:previewnet)`);
  return id;
}

/** ENS_HEDERA_NETWORK (default hedera:mainnet); accepts "mainnet" or "hedera:mainnet". */
export function hederaNetworkFromEnv(env: NodeJS.ProcessEnv = process.env): HederaNetwork {
  const raw = (env.ENS_HEDERA_NETWORK ?? "hedera:mainnet").trim();
  const net = raw.startsWith("hedera:") ? raw : `hedera:${raw}`;
  if (!(net in HEDERA_EVM_CHAIN_IDS)) throw new Error(`Unsupported ENS_HEDERA_NETWORK "${raw}"`);
  return net as HederaNetwork;
}
