/**
 * Numbers the docs quote, imported from the code that uses them wherever that code has no side effects,
 * so the docs cannot drift from it. Values that live inside modules with I/O or Node-only imports are
 * restated below with the file they come from; check them there when they change.
 */
import { HEDERA_PRESETS } from "../../../../../packages/quant-kernel/src/networks";
import { GATEWAY_URL, POLL_MS } from "@/lib/config";

export { GATEWAY_URL, POLL_MS };

export const MAINNET = HEDERA_PRESETS.mainnet;
export const TESTNET = HEDERA_PRESETS.testnet;

/** Rendered only when set at build time (NEXT_PUBLIC_* is inlined by Next.js). */
export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL || null;

export const ENV_TOPICS = {
  decision: process.env.NEXT_PUBLIC_HCS_DECISION_TOPIC_ID || null,
  pnl: process.env.NEXT_PUBLIC_HCS_PNL_TOPIC_ID || null,
  track: process.env.NEXT_PUBLIC_HCS_TRACK_TOPIC_ID || null,
};

/** packages/quant-kernel/src/economics.ts (computeEndpointPricing). */
export const PRICING = {
  baseUsd: 0.01,
  weights: { "toxicity-quote": 1, "rebalance-plan": 2, "protected-execute": 2.5 },
  risk: { CALM: 1, ELEVATED: 1.5, TOXIC: 2.5 },
  survival: { THRIVING: 1, CONSERVING: 1.1, SURVIVAL: 1.25, SHUTDOWN: 1.25 },
  margin: 1.5,
} as const;

/** Same formula as computeEndpointPricing, for the worked examples. */
export function examplePrice(
  weight: number,
  opts: { margin?: number; risk?: number; survival?: number; credibility?: number } = {}
): string {
  const cred = Math.min(100, Math.max(0, opts.credibility ?? 50));
  const unit =
    PRICING.baseUsd * (opts.margin ?? 1) * (opts.risk ?? 1) * (opts.survival ?? 1) * (0.8 + (0.4 * cred) / 100);
  return `$${Math.max(0.001, unit * weight).toFixed(4)}`;
}

/** packages/quant-kernel/src/microstructure.ts (RANGE_CANDIDATES_TICKS). */
export const RANGE_CANDIDATES_TICKS = [60, 120, 240, 480, 960, 1920, 3840] as const;

/** contracts/ens/src/constants.ts */
export const ENS_ADDRESSES = {
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
  erc8004Mainnet: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  erc8004Sepolia: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
} as const;

/** apps/agent/src/hookOracle.ts (UNISWAP_V4_POOL_MANAGERS). */
export const POOL_MANAGERS = [
  { chain: "Unichain", id: 130, address: "0x1F98400000000000000000000000000000000004", note: "default" },
  { chain: "Ethereum", id: 1, address: "0x000000000004444c5dc75cB358380D2e3dE08A90", note: "" },
  { chain: "Unichain Sepolia", id: 1301, address: "0x00B036B58a818B1BC34d502D3fE730Db729e62AC", note: "" },
  { chain: "Sepolia", id: 11155111, address: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543", note: "" },
] as const;

export const hashscan = (path: string) => `${MAINNET.hashscanBase}/${path}`;
