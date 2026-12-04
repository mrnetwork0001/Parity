/**
 * Hedera network presets. Mainnet is the default deployment target; testnet stays selectable.
 * Pool / token ids verified against the SaucerSwap V2 REST API (`/v2/pools`).
 */
export type HederaNetworkName = "mainnet" | "testnet";

export interface HederaNetworkPreset {
  name: HederaNetworkName;
  caip2: `hedera:${HederaNetworkName}`;
  mirrorNodeUrl: string;
  hashscanBase: string;
  saucerSwapApi: string;
  /** WHBAR HTS token id (SaucerSwap routes native HBAR through it). */
  whbarTokenId: string;
  /** USD stablecoin paired with WHBAR in the execution pool. */
  poolUsdTokenId: string;
  poolUsdDecimals: number;
  /** SaucerSwap V2 HBAR/USDC pool the desk trades and clears against. */
  executionPoolContractId: string;
  /** Default USDC used by x402 (`@x402/hedera` default asset). */
  x402UsdcTokenId: string;
  saucerSwapRouterId: string;
}

export const HEDERA_PRESETS: Record<HederaNetworkName, HederaNetworkPreset> = {
  mainnet: {
    name: "mainnet",
    caip2: "hedera:mainnet",
    mirrorNodeUrl: "https://mainnet.mirrornode.hedera.com",
    hashscanBase: "https://hashscan.io/mainnet",
    saucerSwapApi: "https://api.saucerswap.finance",
    whbarTokenId: "0.0.1456986",
    poolUsdTokenId: "0.0.456858",
    poolUsdDecimals: 6,
    executionPoolContractId: "0.0.3964804",
    x402UsdcTokenId: "0.0.456858",
    saucerSwapRouterId: "0.0.3949434",
  },
  testnet: {
    name: "testnet",
    caip2: "hedera:testnet",
    mirrorNodeUrl: "https://testnet.mirrornode.hedera.com",
    hashscanBase: "https://hashscan.io/testnet",
    saucerSwapApi: "https://test-api.saucerswap.finance",
    whbarTokenId: "0.0.15058",
    poolUsdTokenId: "0.0.5449",
    poolUsdDecimals: 6,
    executionPoolContractId: "0.0.9283328",
    x402UsdcTokenId: "0.0.429274",
    saucerSwapRouterId: "0.0.1414040",
  },
};

export function resolveHederaNetwork(raw?: string): HederaNetworkName {
  if (!raw) return "mainnet";
  return raw.includes("testnet") ? "testnet" : "mainnet";
}

export function hashscanTxUrl(preset: HederaNetworkPreset, txId: string): string {
  return `${preset.hashscanBase}/transaction/${txId}`;
}
