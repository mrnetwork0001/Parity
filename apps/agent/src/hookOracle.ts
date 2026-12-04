/**
 * Publishes Parity's LVR toxicity score to the Uniswap v4 ParityLvrShieldHook
 * (contracts/uniswap-v4/src/ParityLvrShieldHook.sol) via `setToxicityOracle(uint8,bool)`.
 *
 * Writes are rate-limited: a tx is sent only when the score moved by >= minScoreDelta, the pause flag flipped,
 * or the heartbeat elapsed. The heartbeat keeps the hook's `lastUpdatedBlock` fresh; it MUST be shorter than the
 * hook's `maxStalenessBlocks` window (in wall-clock time), otherwise swaps fall back to the 100 bps fail-safe fee.
 * Defaults: heartbeat 10 min vs. a 30 min staleness window (1800 blocks on Unichain, 150 blocks on Ethereum).
 */
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  isAddress,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
  type WalletClient,
  type Account,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mainnet, sepolia, unichain, unichainSepolia } from "viem/chains";

export const parityLvrShieldHookAbi = [
  {
    type: "function",
    name: "setToxicityOracle",
    stateMutability: "nonpayable",
    inputs: [
      { name: "newScore", type: "uint8" },
      { name: "pauseExecution", type: "bool" },
    ],
    outputs: [],
  },
  { type: "function", name: "toxicityScore", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
  { type: "function", name: "paused", stateMutability: "view", inputs: [], outputs: [{ type: "bool" }] },
  { type: "function", name: "lastUpdatedBlock", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "currentFee", stateMutability: "view", inputs: [], outputs: [{ type: "uint24" }] },
  { type: "function", name: "maxStalenessBlocks", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "error", name: "OnlyAuthorizedOracle", inputs: [] },
  { type: "error", name: "OnlyOwner", inputs: [] },
  { type: "error", name: "InvalidToxicityScore", inputs: [] },
] as const;

/** Unichain mainnet is the default target (cheap L2, Uniswap-native). */
export const DEFAULT_HOOK_CHAIN_ID = 130;
export const DEFAULT_MIN_SCORE_DELTA = 5;
export const DEFAULT_HEARTBEAT_MS = 600_000;
const RECEIPT_TIMEOUT_MS = 90_000;

/** Chains the publisher knows natively (explorer + default RPC come from viem). */
export const SUPPORTED_HOOK_CHAINS: Readonly<Record<number, Chain>> = {
  130: unichain,
  1: mainnet,
  1301: unichainSepolia,
  11155111: sepolia,
};

/** Official v4 PoolManager per chain, from https://developers.uniswap.org/docs/protocols/v4/deployments */
export const UNISWAP_V4_POOL_MANAGERS: Readonly<Record<number, Address>> = {
  130: "0x1F98400000000000000000000000000000000004",
  1: "0x000000000004444c5dc75cB358380D2e3dE08A90",
  1301: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC",
  11155111: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543",
};

export interface HookOracleConfig {
  rpcUrl?: string;
  chainId?: number;
  hookAddress?: `0x${string}`;
  privateKey?: `0x${string}`;
  minScoreDelta: number;
  heartbeatMs: number;
}

export type HookPublishStatus = "published" | "skipped" | "disabled" | "error";

export interface HookPublishResult {
  status: HookPublishStatus;
  txHash?: string;
  reason: string;
  chainId?: number;
  explorerUrl?: string;
}

export interface HookOnchainState {
  toxicityScore: number;
  paused: boolean;
  lastUpdatedBlock: bigint;
  currentFee: number;
}

/** What was last successfully written on-chain by this publisher. */
export interface PublishedHookState {
  score: number;
  paused: boolean;
  publishedAtMs: number;
}

export interface PublishDecision {
  publish: boolean;
  reason: string;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function parseChainId(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_HOOK_CHAIN_ID;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_HOOK_CHAIN_ID;
}

function parsePrivateKey(raw: string | undefined): `0x${string}` | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const prefixed = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
  return /^0x[0-9a-fA-F]{64}$/.test(prefixed) ? (prefixed as `0x${string}`) : undefined;
}

function parseAddress(raw: string | undefined): `0x${string}` | undefined {
  const trimmed = raw?.trim();
  return trimmed && isAddress(trimmed, { strict: false }) ? (trimmed as `0x${string}`) : undefined;
}

/**
 * Env:
 *   HOOK_RPC_URL              RPC endpoint (optional for chains in SUPPORTED_HOOK_CHAINS; viem's default RPC is used)
 *   HOOK_CHAIN_ID             default 130 (Unichain mainnet); also 1, 1301 (Unichain Sepolia), 11155111 (Sepolia)
 *   UNISWAP_V4_HOOK_ADDRESS   deployed ParityLvrShieldHook
 *   HOOK_ORACLE_PRIVATE_KEY   key of the hook's guardianOracle (or owner)
 *   HOOK_MIN_SCORE_DELTA      default 5
 *   HOOK_HEARTBEAT_MS         default 600000 (10 min); must be shorter than the hook's staleness window
 */
export function loadHookOracleConfig(env: NodeJS.ProcessEnv = process.env): HookOracleConfig {
  const rpcUrl = env.HOOK_RPC_URL?.trim();
  return {
    rpcUrl: rpcUrl ? rpcUrl : undefined,
    chainId: parseChainId(env.HOOK_CHAIN_ID),
    hookAddress: parseAddress(env.UNISWAP_V4_HOOK_ADDRESS),
    privateKey: parsePrivateKey(env.HOOK_ORACLE_PRIVATE_KEY),
    minScoreDelta: parsePositiveNumber(env.HOOK_MIN_SCORE_DELTA, DEFAULT_MIN_SCORE_DELTA),
    heartbeatMs: parsePositiveNumber(env.HOOK_HEARTBEAT_MS, DEFAULT_HEARTBEAT_MS),
  };
}

/** Rounds to an integer and clamps to 0..100. Returns null for NaN/Infinity. */
export function normalizeScore(score: number): number | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  return Math.min(100, Math.max(0, Math.round(score)));
}

/** Pure rate-limit rule used by HookOraclePublisher.maybePublish. `next.score` must already be normalized. */
export function shouldPublish(
  prev: PublishedHookState | null,
  next: { score: number; paused: boolean },
  nowMs: number,
  cfg: Pick<HookOracleConfig, "minScoreDelta" | "heartbeatMs">,
): PublishDecision {
  if (!prev) return { publish: true, reason: "initial publish (no prior on-chain write from this process)" };
  if (prev.paused !== next.paused) {
    return { publish: true, reason: `pause flag changed ${prev.paused} -> ${next.paused}` };
  }
  const delta = Math.abs(next.score - prev.score);
  if (delta > 0 && delta >= cfg.minScoreDelta) {
    return { publish: true, reason: `score moved ${prev.score} -> ${next.score} (|delta| ${delta} >= ${cfg.minScoreDelta})` };
  }
  const elapsed = nowMs - prev.publishedAtMs;
  if (elapsed >= cfg.heartbeatMs) {
    return { publish: true, reason: `heartbeat: ${elapsed}ms since last publish >= ${cfg.heartbeatMs}ms` };
  }
  return {
    publish: false,
    reason: `score ${prev.score} -> ${next.score} (|delta| ${delta} < ${cfg.minScoreDelta}), pause unchanged, next heartbeat in ${cfg.heartbeatMs - elapsed}ms`,
  };
}

/** Resolves a viem Chain for the configured chain id; unknown ids need an explicit RPC URL. */
export function resolveHookChain(chainId: number, rpcUrl?: string): Chain | undefined {
  const known = SUPPORTED_HOOK_CHAINS[chainId];
  if (known) return known;
  if (!rpcUrl) return undefined;
  return defineChain({
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

export function explorerTxUrl(chainId: number, txHash: string): string | undefined {
  const base = SUPPORTED_HOOK_CHAINS[chainId]?.blockExplorers?.default.url;
  return base ? `${base.replace(/\/$/, "")}/tx/${txHash}` : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof BaseError) {
    const reverted = error.walk((e) => e instanceof ContractFunctionRevertedError);
    const errorName = reverted instanceof ContractFunctionRevertedError ? reverted.data?.errorName : undefined;
    const message = error.shortMessage || error.message;
    return errorName ? `${message} (${errorName})` : message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export class HookOraclePublisher {
  private readonly config: HookOracleConfig;
  private readonly chain: Chain | undefined;
  private readonly now: () => number;
  private publicClient: PublicClient<Transport, Chain> | undefined;
  private walletClient: WalletClient<Transport, Chain, Account> | undefined;
  private last: PublishedHookState | null = null;
  private inFlight = false;

  constructor(config: HookOracleConfig, options: { now?: () => number } = {}) {
    this.config = config;
    this.chain = resolveHookChain(config.chainId ?? DEFAULT_HOOK_CHAIN_ID, config.rpcUrl);
    this.now = options.now ?? Date.now;
  }

  get enabled(): boolean {
    return Boolean(this.config.hookAddress && this.config.privateKey && this.chain);
  }

  get chainId(): number {
    return this.config.chainId ?? DEFAULT_HOOK_CHAIN_ID;
  }

  /** Last state this process successfully wrote on-chain (null until the first publish). */
  get lastPublished(): PublishedHookState | null {
    return this.last ? { ...this.last } : null;
  }

  private missingConfig(): string {
    const missing: string[] = [];
    if (!this.config.hookAddress) missing.push("UNISWAP_V4_HOOK_ADDRESS");
    if (!this.config.privateKey) missing.push("HOOK_ORACLE_PRIVATE_KEY");
    if (!this.chain) missing.push(`HOOK_RPC_URL (chain ${this.chainId} is not built in)`);
    return missing.join(", ");
  }

  private getPublicClient(): PublicClient<Transport, Chain> | undefined {
    if (!this.chain) return undefined;
    this.publicClient ??= createPublicClient({ chain: this.chain, transport: http(this.config.rpcUrl) });
    return this.publicClient;
  }

  private getWalletClient(): WalletClient<Transport, Chain, Account> | undefined {
    if (!this.chain || !this.config.privateKey) return undefined;
    this.walletClient ??= createWalletClient({
      account: privateKeyToAccount(this.config.privateKey),
      chain: this.chain,
      transport: http(this.config.rpcUrl),
    });
    return this.walletClient;
  }

  async maybePublish(score: number, paused: boolean): Promise<HookPublishResult> {
    const chainId = this.chainId;
    if (!this.enabled) {
      return { status: "disabled", reason: `hook oracle publisher not configured: missing ${this.missingConfig()}`, chainId };
    }
    const normalized = normalizeScore(score);
    if (normalized === null) {
      return { status: "error", reason: `invalid toxicity score: ${String(score)}`, chainId };
    }
    const next = { score: normalized, paused: Boolean(paused) };
    const decision = shouldPublish(this.last, next, this.now(), this.config);
    if (!decision.publish) return { status: "skipped", reason: decision.reason, chainId };
    if (this.inFlight) return { status: "skipped", reason: "a previous setToxicityOracle tx is still in flight", chainId };

    this.inFlight = true;
    let txHash: Hex | undefined;
    try {
      const wallet = this.getWalletClient();
      const reader = this.getPublicClient();
      if (!wallet || !reader) {
        return { status: "disabled", reason: `hook oracle publisher not configured: missing ${this.missingConfig()}`, chainId };
      }
      txHash = await wallet.writeContract({
        address: this.config.hookAddress as Address,
        abi: parityLvrShieldHookAbi,
        functionName: "setToxicityOracle",
        args: [next.score, next.paused],
      });
      const explorerUrl = explorerTxUrl(chainId, txHash);
      const receipt = await reader.waitForTransactionReceipt({ hash: txHash, timeout: RECEIPT_TIMEOUT_MS });
      if (receipt.status !== "success") {
        return { status: "error", txHash, reason: `setToxicityOracle reverted (${decision.reason})`, chainId, explorerUrl };
      }
      this.last = { ...next, publishedAtMs: this.now() };
      return {
        status: "published",
        txHash,
        reason: `setToxicityOracle(${next.score}, ${next.paused}) in block ${receipt.blockNumber}: ${decision.reason}`,
        chainId,
        explorerUrl,
      };
    } catch (error) {
      return {
        status: "error",
        txHash,
        reason: `setToxicityOracle failed: ${errorMessage(error)}`,
        chainId,
        explorerUrl: txHash ? explorerTxUrl(chainId, txHash) : undefined,
      };
    } finally {
      this.inFlight = false;
    }
  }

  async readState(): Promise<HookOnchainState | null> {
    const client = this.getPublicClient();
    const address = this.config.hookAddress;
    if (!client || !address) return null;
    try {
      const read = <F extends "toxicityScore" | "paused" | "lastUpdatedBlock" | "currentFee">(functionName: F) =>
        client.readContract({ address, abi: parityLvrShieldHookAbi, functionName });
      const [toxicityScore, paused, lastUpdatedBlock, currentFee] = await Promise.all([
        read("toxicityScore"),
        read("paused"),
        read("lastUpdatedBlock"),
        read("currentFee"),
      ]);
      return {
        toxicityScore: Number(toxicityScore),
        paused: Boolean(paused),
        lastUpdatedBlock: BigInt(lastUpdatedBlock),
        currentFee: Number(currentFee),
      };
    } catch {
      return null;
    }
  }
}
