import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  namehash,
  parseAbi,
  toHex,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { mainnet, sepolia } from "viem/chains";
import { normalize, packetToBytes, toCoinType } from "viem/ens";
import { DEFAULT_RPC_URLS, ENS_CHAINS, type EnsChainName } from "./constants.js";

/**
 * Minimal read interface used by readEnsMandate/readEnsAgentProfile. Inject a fake in tests;
 * use createViemEnsReader() in production. Implementations MUST:
 * - return null for "record not set / no resolver / resolver does not support the profile";
 * - THROW for transport failures (timeouts, HTTP errors, RPC errors), so callers can fail closed.
 */
export interface EnsRecordReader {
  chainId: number;
  getBlockNumber(): Promise<bigint>;
  getText(name: string, key: string): Promise<string | null>;
  /** ENSIP-24 data(bytes32,string). */
  getData(name: string, key: string): Promise<Hex | null>;
  /** ENSIP-1/9/11 address; coinType defaults to 60 (ETH). EVM coin types only. */
  getAddress(name: string, coinType?: bigint): Promise<Address | null>;
  getResolver(name: string): Promise<Address | null>;
  /** EAC hasRoles(resource, roleBitmap, account) on `contract`; false if the contract lacks EAC. */
  hasRoles?(contract: Address, resource: bigint, roleBitmap: bigint, account: Address): Promise<boolean>;
  /** Account code on an arbitrary chain (ENSIP-28). Return undefined if that chain is not configured. */
  getCode?(chainId: number, address: Address): Promise<Hex | undefined | null>;
  isValidSignature?(chainId: number, account: Address, hash: Hex, signature: Hex): Promise<Hex>;
}

const UR_ABI = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes, address)",
  "error ResolverNotFound(bytes name)",
  "error ResolverNotContract(bytes name, address resolver)",
  "error UnsupportedResolverProfile(bytes4 selector)",
  "error ResolverError(bytes errorData)",
  "error HttpError(uint16 status, string message)",
]);
const V1_RESOLVER_ABI = parseAbi(["function resolver(bytes32 node) view returns (address)"]);
const DATA_ABI = parseAbi(["function data(bytes32 node, string key) view returns (bytes)"]);
const EAC_ABI = parseAbi(["function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)"]);
const ERC1271_ABI = parseAbi(["function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)"]);

/** True when `err` is an on-chain revert (the RPC answered), as opposed to a transport failure. */
export function isRevertError(err: unknown): boolean {
  if (!(err instanceof BaseError)) return false;
  return err.walk((e) => e instanceof ContractFunctionRevertedError) instanceof ContractFunctionRevertedError;
}

export function viemChainFor(name: EnsChainName): Chain {
  return name === "mainnet" ? mainnet : sepolia;
}

export function createEnsPublicClient(chain: EnsChainName, rpcUrl?: string, timeoutMs = 6_000): PublicClient {
  return createPublicClient({
    chain: viemChainFor(chain),
    transport: http(rpcUrl ?? ENS_CHAINS[chain].defaultRpcUrl, { timeout: timeoutMs, batch: true, retryCount: 1 }),
  }) as PublicClient;
}

export interface ViemReaderOptions {
  /** Clients for other chains (e.g. Hedera 295) used for ENSIP-28 code / ERC-1271 checks. */
  accountClients?: Record<number, PublicClient>;
  universalResolver?: Address;
}

export function createViemEnsReader(client: PublicClient, opts: ViemReaderOptions = {}): EnsRecordReader {
  const chainId = client.chain?.id;
  if (!chainId) throw new Error("ENS client needs a chain");
  const ensChain = ENS_CHAINS[chainId === 1 ? "mainnet" : "sepolia"];
  const ur = opts.universalResolver ?? ensChain.v2.universalResolver;
  const clientFor = (id: number): PublicClient | undefined => (id === chainId ? client : opts.accountClients?.[id]);

  return {
    chainId,
    getBlockNumber: () => client.getBlockNumber(),
    getText: (name, key) => client.getEnsText({ name: normalize(name), key }),
    getAddress: (name, coinType) =>
      client.getEnsAddress({ name: normalize(name), ...(coinType !== undefined ? { coinType } : {}) }),
    async getResolver(name) {
      try {
        const n = normalize(name);
        const r = await client.getEnsResolver({ name: n });
        if (!r || r === "0x0000000000000000000000000000000000000000") return null;
        // Unmigrated (ENSv1) names report the ENSV1Resolver mirror; return the real v1 resolver.
        if (getAddress(r) === getAddress(ensChain.v2.ensV1Resolver)) {
          const v1 = await client.readContract({ address: ensChain.v1.registry, abi: V1_RESOLVER_ABI, functionName: "resolver", args: [namehash(n)] });
          return v1 && v1 !== "0x0000000000000000000000000000000000000000" ? getAddress(v1) : getAddress(r);
        }
        return getAddress(r);
      } catch (err) {
        if (isRevertError(err)) return null;
        throw err;
      }
    },
    async getData(name, key) {
      const n = normalize(name);
      try {
        const [res] = await client.readContract({
          address: ur,
          abi: UR_ABI,
          functionName: "resolve",
          args: [toHex(packetToBytes(n)), encodeFunctionData({ abi: DATA_ABI, functionName: "data", args: [namehash(n), key] })],
        });
        if (res === "0x") return null;
        const value = decodeFunctionResult({ abi: DATA_ABI, functionName: "data", data: res });
        return value === "0x" ? null : value;
      } catch (err) {
        if (isRevertError(err)) return null; // no resolver / profile unsupported / not set
        throw err;
      }
    },
    async hasRoles(contract, resource, roleBitmap, account) {
      try {
        return await client.readContract({ address: contract, abi: EAC_ABI, functionName: "hasRoles", args: [resource, roleBitmap, account] });
      } catch (err) {
        if (isRevertError(err)) return false;
        throw err;
      }
    },
    async getCode(id, address) {
      const c = clientFor(id);
      if (!c) return undefined;
      return (await c.getCode({ address })) ?? "0x";
    },
    async isValidSignature(id, account, hash, signature) {
      const c = clientFor(id);
      if (!c) throw new Error(`no client for chain ${id}`);
      return c.readContract({ address: account, abi: ERC1271_ABI, functionName: "isValidSignature", args: [hash, signature] });
    },
  };
}

/** Build JSON-RPC clients for Hedera EVM chains so ENSIP-28 proofs on 295/296 can be fully checked. */
export function createAccountClients(chainIds: number[], env: NodeJS.ProcessEnv = process.env): Record<number, PublicClient> {
  const out: Record<number, PublicClient> = {};
  for (const id of chainIds) {
    const url = env[`EVM_RPC_URL_${id}`] ?? DEFAULT_RPC_URLS[id];
    if (!url) continue;
    out[id] = createPublicClient({
      chain: { id, name: `evm-${id}`, nativeCurrency: { name: "native", symbol: "NATIVE", decimals: 18 }, rpcUrls: { default: { http: [url] } } },
      transport: http(url, { timeout: 6_000 }),
    }) as PublicClient;
  }
  return out;
}

export { toCoinType };
