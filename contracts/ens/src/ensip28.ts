import {
  concat,
  decodeAbiParameters,
  encodeAbiParameters,
  getAddress,
  hashTypedData,
  pad,
  recoverTypedDataAddress,
  size,
  slice,
  type Address,
  type Hex,
  type LocalAccount,
} from "viem";

/**
 * ENSIP-28 ENS Name Owned Accounts (draft): https://docs.ens.domains/ensip/28
 *
 * All records are ENSIP-24 data records on the name's own node:
 *   accounts[<chain-id>]              abi.encode(address, address, ...)   (consecutive 32-byte words)
 *   accounts[<chain-id>][<account>]   abi.encode(uint256 expiresAt, bytes signature)
 *   accounts-chains (optional)        abi.encode(uint256 chainId1, ...)
 * `<chain-id>` is an EVM chain id (base-10, no leading zeros); `<account>` is 0x + lowercase hex.
 *
 * The consent signature is EIP-712 over
 *   domain  { name: "ENS Name Owned Accounts", version: "1", chainId: <chain the name's records are on> }
 *   Consent { bytes32 node, uint256 accountChainId, address account, uint256 expiresAt }
 * verified with ERC-1271 if the account has code on <chain-id>, otherwise ecrecover.
 *
 * ENSIP-28 is EVM-only: a native Hedera account id (0.0.x) cannot be listed. We list the
 * Hedera account's EVM address under accounts[295] (mainnet) / accounts[296] (testnet).
 * Only accounts with a secp256k1 (ECDSA) key can sign the consent; Ed25519 Hedera accounts
 * cannot produce an ENSIP-28 proof.
 */

export const ACCOUNTS_CHAINS_KEY = "accounts-chains";
export const CONSENT_TYPEHASH = "0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d" as const;
export const ENSIP28_DOMAIN_NAME = "ENS Name Owned Accounts";
export const ENSIP28_MAX_VALIDITY_SECONDS = 2n * 365n * 24n * 60n * 60n; // "at most two years"
const ERC1271_MAGIC = "0x1626ba7e";

export const CONSENT_TYPES = {
  Consent: [
    { name: "node", type: "bytes32" },
    { name: "accountChainId", type: "uint256" },
    { name: "account", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

export function accountsKey(chainId: number): string {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error(`invalid chain id ${chainId}`);
  return `accounts[${chainId}]`;
}

export function accountProofKey(chainId: number, account: string): string {
  return `accounts[${chainId}][${getAddress(account).toLowerCase()}]`;
}

export function encodeAccountList(accounts: Address[]): Hex {
  if (accounts.length === 0) return "0x";
  return concat(accounts.map((a) => pad(getAddress(a), { size: 32 })));
}

export function decodeAccountList(raw: Hex | null | undefined): Address[] {
  if (!raw || raw === "0x") return [];
  const len = size(raw);
  if (len % 32 !== 0) throw new Error("ENSIP-28: account list length is not a multiple of 32");
  const out: Address[] = [];
  for (let i = 0; i < len; i += 32) out.push(getAddress(slice(raw, i + 12, i + 32)));
  return out;
}

export function encodeAccountsChains(chainIds: number[]): Hex {
  if (chainIds.length === 0) return "0x";
  return concat(chainIds.map((id) => pad(`0x${BigInt(id).toString(16)}`, { size: 32 })));
}

export function decodeAccountsChains(raw: Hex | null | undefined): number[] {
  if (!raw || raw === "0x") return [];
  const len = size(raw);
  if (len % 32 !== 0) throw new Error("ENSIP-28: accounts-chains length is not a multiple of 32");
  const out: number[] = [];
  for (let i = 0; i < len; i += 32) out.push(Number(BigInt(slice(raw, i, i + 32))));
  return out;
}

export function encodeAccountProof(expiresAt: bigint, signature: Hex): Hex {
  return encodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], [expiresAt, signature]);
}

export function decodeAccountProof(raw: Hex): { expiresAt: bigint; signature: Hex } {
  const [expiresAt, signature] = decodeAbiParameters([{ type: "uint256" }, { type: "bytes" }], raw);
  return { expiresAt, signature };
}

export interface ConsentParams {
  /** namehash of the listing ENS name. */
  node: Hex;
  /** Chain the name's records are on (EIP-712 domain chainId). */
  ensChainId: number;
  accountChainId: number;
  account: Address;
  expiresAt: bigint;
}

export function consentTypedData(p: ConsentParams) {
  return {
    domain: { name: ENSIP28_DOMAIN_NAME, version: "1", chainId: BigInt(p.ensChainId) },
    types: CONSENT_TYPES,
    primaryType: "Consent" as const,
    message: {
      node: p.node,
      accountChainId: BigInt(p.accountChainId),
      account: getAddress(p.account),
      expiresAt: p.expiresAt,
    },
  };
}

export function consentDigest(p: ConsentParams): Hex {
  return hashTypedData(consentTypedData(p));
}

/** Sign a consent with a local (secp256k1) account and return the encoded proof record value. */
export async function signAccountConsent(
  signer: LocalAccount,
  p: Omit<ConsentParams, "account">
): Promise<{ key: string; value: Hex; signature: Hex }> {
  const params: ConsentParams = { ...p, account: signer.address };
  if (!signer.signTypedData) throw new Error("signer cannot sign typed data");
  const signature = await signer.signTypedData(consentTypedData(params));
  return {
    key: accountProofKey(p.accountChainId, signer.address),
    value: encodeAccountProof(p.expiresAt, signature),
    signature,
  };
}

export interface OwnedAccountCheckers {
  /** Return the account's code on `chainId`, or undefined when no client is configured for it. */
  getCode?: (chainId: number, account: Address) => Promise<Hex | undefined | null>;
  /** ERC-1271 `isValidSignature(hash, sig)` on `chainId`; return the 4-byte magic value. */
  isValidSignature?: (chainId: number, account: Address, hash: Hex, signature: Hex) => Promise<Hex>;
}

export interface OwnedAccountVerification {
  chainId: number;
  account: Address;
  verified: boolean;
  method: "ecrecover" | "erc1271" | null;
  expiresAt: number | null;
  /** false when no RPC for `chainId` was available, so the "has code?" check was skipped. */
  codeChecked: boolean;
  reason?: string;
}

export async function verifyOwnedAccount(
  args: {
    node: Hex;
    ensChainId: number;
    accountChainId: number;
    account: Address;
    proof: Hex | null | undefined;
    nowSec: bigint;
  },
  checkers: OwnedAccountCheckers = {}
): Promise<OwnedAccountVerification> {
  const base = {
    chainId: args.accountChainId,
    account: getAddress(args.account),
    verified: false,
    method: null,
    expiresAt: null,
    codeChecked: false,
  } satisfies OwnedAccountVerification;
  if (!args.proof || args.proof === "0x") return { ...base, reason: "missing proof record" };
  let expiresAt: bigint;
  let signature: Hex;
  try {
    ({ expiresAt, signature } = decodeAccountProof(args.proof));
  } catch {
    return { ...base, reason: "malformed proof record" };
  }
  const withExp = { ...base, expiresAt: Number(expiresAt) };
  if (expiresAt === 0n) return { ...withExp, reason: "expiresAt is zero" };
  if (signature === "0x" || size(signature) === 0) return { ...withExp, reason: "empty signature" };
  if (args.nowSec >= expiresAt) return { ...withExp, reason: "proof expired" };
  if (expiresAt - args.nowSec > ENSIP28_MAX_VALIDITY_SECONDS) return { ...withExp, reason: "expiresAt more than two years ahead" };

  const params: ConsentParams = {
    node: args.node,
    ensChainId: args.ensChainId,
    accountChainId: args.accountChainId,
    account: base.account,
    expiresAt,
  };

  let code: Hex | undefined | null;
  let codeChecked = false;
  if (checkers.getCode) {
    try {
      code = await checkers.getCode(args.accountChainId, base.account);
      codeChecked = code !== undefined;
    } catch {
      return { ...withExp, reason: "could not read account code" };
    }
  }
  if (code && code !== "0x") {
    if (!checkers.isValidSignature) return { ...withExp, codeChecked, reason: "account has code but no ERC-1271 checker" };
    try {
      const magic = await checkers.isValidSignature(args.accountChainId, base.account, consentDigest(params), signature);
      const ok = magic.toLowerCase().startsWith(ERC1271_MAGIC);
      return { ...withExp, codeChecked, method: "erc1271", verified: ok, reason: ok ? undefined : "ERC-1271 rejected" };
    } catch {
      return { ...withExp, codeChecked, method: "erc1271", reason: "ERC-1271 call reverted" };
    }
  }
  try {
    const recovered = await recoverTypedDataAddress({ ...consentTypedData(params), signature });
    const ok = recovered !== "0x0000000000000000000000000000000000000000" && getAddress(recovered) === base.account;
    return { ...withExp, codeChecked, method: "ecrecover", verified: ok, reason: ok ? undefined : "signer mismatch" };
  } catch {
    return { ...withExp, codeChecked, method: "ecrecover", reason: "invalid signature" };
  }
}
