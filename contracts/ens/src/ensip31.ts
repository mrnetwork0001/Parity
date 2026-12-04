import type { Address, Hex } from "viem";
import { concat } from "viem";
import { decodeInteropAddressList, encodeEip155InteropAddress, CHAIN_TYPE_EIP155 } from "./erc7930.js";
import { evmAddressToHederaEntityId, hederaNetworkFromEvmChainId } from "./hedera.js";

/**
 * ENSIP-31 Payment Preferences (draft): https://docs.ens.domains/ensip/31
 *
 * - Record: ENSIP-24 data record (`data(bytes32,string)`), key `payment-preference`.
 * - Value: zero or more ERC-7930 v1 Interoperable Addresses concatenated without delimiters.
 *   Token = Interoperable Address of the token contract; native asset = Chain Identifier
 *   (zero-length address).
 * - For the same asset, earlier entries = higher chain preference.
 * - If any entry is malformed the WHOLE record MUST be ignored.
 *
 * The spec does not use CAIP-2/CAIP-19 strings. We derive them for convenience only
 * (`caip2`, `caip19`, and for Hedera the native `hedera:<net>` / `token:0.0.x` forms).
 */
export const PAYMENT_PREFERENCE_KEY = "payment-preference";

/** SLIP-44 coin types of native assets, for the derived CAIP-19 strings only. */
const NATIVE_SLIP44: Record<number, number> = { 1: 60, 11155111: 60, 295: 3030, 296: 3030, 297: 3030 };

export interface PaymentPreferenceInput {
  chainId: number;
  /** Token contract; omit for the chain's native asset. */
  token?: Address;
}

export interface PaymentPreferenceEntry {
  interopAddress: Hex;
  chainType: number;
  chainId: number | null;
  /** "native" for a Chain Identifier entry. */
  asset: Address | "native";
  caip2: string | null;
  caip19: string | null;
  /** Hedera-native view when the chain is a Hedera EVM chain (295/296/297). */
  hedera: { network: string; caip2: string; tokenId: string | null; caip19: string | null } | null;
}

export interface PaymentPreferences {
  raw: Hex | null;
  /** false => record present but malformed; entries is then [] per spec. */
  valid: boolean;
  entries: PaymentPreferenceEntry[];
  error?: string;
}

export function encodePaymentPreferences(entries: PaymentPreferenceInput[]): Hex {
  if (entries.length === 0) return "0x";
  return concat(entries.map((e) => encodeEip155InteropAddress(e.chainId, e.token)));
}

export function decodePaymentPreferences(raw: Hex | null | undefined): PaymentPreferences {
  if (!raw || raw === "0x") return { raw: raw ?? null, valid: true, entries: [] };
  try {
    const list = decodeInteropAddressList(raw);
    const entries = list.map<PaymentPreferenceEntry>((ia) => {
      const chainId = ia.evmChainId ?? null;
      const isEvm = ia.chainType === CHAIN_TYPE_EIP155;
      const asset: Address | "native" = ia.evmAddress ?? "native";
      const caip2 = isEvm && chainId !== null ? `eip155:${chainId}` : null;
      const nativeSlip44 = chainId !== null ? NATIVE_SLIP44[chainId] : undefined;
      const caip19 =
        caip2 === null
          ? null
          : asset === "native"
            ? nativeSlip44 !== undefined
              ? `${caip2}/slip44:${nativeSlip44}`
              : null
            : `${caip2}/erc20:${asset.toLowerCase()}`;
      const hNet = chainId !== null ? hederaNetworkFromEvmChainId(chainId) : null;
      let hedera: PaymentPreferenceEntry["hedera"] = null;
      if (hNet) {
        const tokenId = asset === "native" ? null : evmAddressToHederaEntityId(asset);
        hedera = {
          network: hNet,
          caip2: hNet,
          tokenId,
          caip19: tokenId ? `${hNet}/token:${tokenId}` : null,
        };
      }
      return { interopAddress: ia.raw, chainType: ia.chainType, chainId, asset, caip2, caip19, hedera };
    });
    return { raw, valid: true, entries };
  } catch (err) {
    return { raw, valid: false, entries: [], error: (err as Error).message };
  }
}
