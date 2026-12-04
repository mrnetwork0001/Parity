import { getAddress, type Address, type Hex } from "viem";

/**
 * ERC-7930 Interoperable Addresses (version 1), binary form:
 *
 *   Version(2) | ChainType(2) | ChainReferenceLength(1) | ChainReference | AddressLength(1) | Address
 *
 * Spec: https://eips.ethereum.org/EIPS/eip-7930
 * ChainType values come from CAIP-350 profiles. Only `eip155` (0x0000) is implemented here:
 * https://github.com/ChainAgnostic/namespaces/blob/main/eip155/caip350.md
 * (chain reference = chainId as minimal big-endian bytes, no leading zeros; address = 20 raw bytes).
 *
 * NOTE: there is no CAIP-350 profile for the `hedera` namespace (checked 2026-12-04:
 * ChainAgnostic/namespaces/hedera only has caip2/caip10/caip19), so `hedera:mainnet` cannot be
 * expressed natively in ERC-7930. Hedera assets are therefore encoded through Hedera's EVM
 * chain ids (295 mainnet / 296 testnet) and the HTS token's long-zero EVM address.
 */

export const ERC7930_VERSION = 1;
export const CHAIN_TYPE_EIP155 = 0x0000;

export interface InteropAddress {
  /** The exact bytes of this Interoperable Address. */
  raw: Hex;
  version: number;
  chainType: number;
  /** Raw chain reference bytes (hex, no 0x), "" if absent. */
  chainReference: Hex;
  /** Raw address bytes, "0x" for a Chain Identifier. */
  address: Hex;
  /** Parsed EVM chain id when chainType is eip155 and a reference is present. */
  evmChainId?: number;
  /** Checksummed EVM address when chainType is eip155 and address is 20 bytes. */
  evmAddress?: Address;
}

function bigintToMinimalBytes(value: bigint): string {
  if (value <= 0n) throw new Error("chain id must be positive");
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  return hex;
}

const byte = (n: number): string => n.toString(16).padStart(2, "0");

/** Encode an eip155 Interoperable Address. Omit `address` for a Chain Identifier (native asset). */
export function encodeEip155InteropAddress(chainId: number | bigint, address?: string): Hex {
  const ref = bigintToMinimalBytes(BigInt(chainId));
  const addr = address ? address.toLowerCase().replace(/^0x/, "") : "";
  if (addr && addr.length !== 40) throw new Error(`EVM address must be 20 bytes: ${address}`);
  return `0x${byte(0)}${byte(ERC7930_VERSION)}${byte(0)}${byte(CHAIN_TYPE_EIP155)}${byte(ref.length / 2)}${ref}${byte(addr.length / 2)}${addr}` as Hex;
}

/**
 * Parse one Interoperable Address starting at byte `offset` of `hex` (no 0x).
 * Returns the parsed address and the next offset, or throws on malformed input.
 */
function parseOne(hex: string, offset: number): { value: InteropAddress; next: number } {
  const start = offset;
  const take = (n: number): string => {
    if (offset * 2 + n * 2 > hex.length) throw new Error("ERC-7930: truncated input");
    const s = hex.slice(offset * 2, offset * 2 + n * 2);
    offset += n;
    return s;
  };
  const version = parseInt(take(2), 16);
  if (version !== ERC7930_VERSION) throw new Error(`ERC-7930: unsupported version ${version}`);
  const chainType = parseInt(take(2), 16);
  const refLen = parseInt(take(1), 16);
  const ref = take(refLen);
  const addrLen = parseInt(take(1), 16);
  if (refLen === 0 && addrLen === 0) throw new Error("ERC-7930: empty chain reference and address");
  const addr = take(addrLen);
  const value: InteropAddress = {
    raw: `0x${hex.slice(start * 2, offset * 2)}` as Hex,
    version,
    chainType,
    chainReference: `0x${ref}` as Hex,
    address: `0x${addr}` as Hex,
  };
  if (chainType === CHAIN_TYPE_EIP155) {
    if (refLen > 0) {
      if (ref.startsWith("00")) throw new Error("ERC-7930: eip155 chain reference has leading zero");
      const id = BigInt(`0x${ref}`);
      if (id > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("ERC-7930: chain id too large");
      value.evmChainId = Number(id);
    }
    if (addrLen !== 0 && addrLen !== 20) throw new Error("ERC-7930: eip155 address must be 20 bytes");
    if (addrLen === 20) value.evmAddress = getAddress(`0x${addr}`);
  }
  return { value, next: offset };
}

/** Decode a single Interoperable Address (must consume the whole input). */
export function decodeInteropAddress(input: Hex): InteropAddress {
  const hex = input.replace(/^0x/, "").toLowerCase();
  const { value, next } = parseOne(hex, 0);
  if (next * 2 !== hex.length) throw new Error("ERC-7930: trailing bytes");
  return value;
}

/** Decode zero or more directly concatenated Interoperable Addresses (ENSIP-31 framing). */
export function decodeInteropAddressList(input: Hex): InteropAddress[] {
  const hex = input.replace(/^0x/, "").toLowerCase();
  if (hex.length % 2) throw new Error("ERC-7930: odd-length hex");
  const out: InteropAddress[] = [];
  let offset = 0;
  while (offset * 2 < hex.length) {
    const { value, next } = parseOne(hex, offset);
    out.push(value);
    offset = next;
  }
  return out;
}
