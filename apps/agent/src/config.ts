import { HEDERA_PRESETS, resolveHederaNetwork, type HederaNetworkPreset } from "@parity/quant-kernel";

export interface AgentConfig {
  hederaNetwork: "testnet" | "mainnet";
  preset: HederaNetworkPreset;
  /** Market signals always come from a liquid venue (mainnet SaucerSwap by default). */
  signalPreset: HederaNetworkPreset;
  operatorId: string;
  operatorKey: string;
  mirrorUrl: string;
  /** Mirror Node for the Agent Kit and SaucerSwap plugin (swap quotes are contract calls). Defaults to mirrorUrl. */
  agentKitMirrorUrl: string;
  hcsDecisionTopicId?: string;
  hcsPnlTopicId?: string;
  hcsTrackTopicId?: string;
  gatewayUrl: string;
  internalSecret?: string;
  openAiApiKey?: string;
  openAiBaseUrl: string;
  openAiModel: string;
  /** Estimated USD cost per LLM call (card-billed, recorded off-chain and labelled as such). */
  llmCallCostUsd: number;
  liveExecution: boolean;
  /** Hard per-trade cap applied on top of the ENS mandate (defence in depth). */
  maxTradeUsd: number;
  /** Minimum trade size; smaller rebalances are skipped as dust. */
  minTradeUsd: number;
  /** HBAR kept untouched for fees. */
  hbarFeeReserve: number;
  pollIntervalMs: number;
  predictionHorizonMs: number;
  predictionIntervalMs: number;
  gasFlushIntervalMs: number;
  shutdownFloorUsd: number;
  poolId: string;
  initialRangeHalfWidthTicks: number;
  saucerSwapApiKey?: string;
}

const num = (v: string | undefined, d: number) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : d);

export function loadAgentConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const hederaNetwork = resolveHederaNetwork(env.HEDERA_NETWORK);
  const preset = HEDERA_PRESETS[hederaNetwork];
  const signalPreset = HEDERA_PRESETS[resolveHederaNetwork(env.SIGNAL_NETWORK ?? "mainnet")];
  return {
    hederaNetwork,
    preset,
    signalPreset,
    operatorId: env.HEDERA_OPERATOR_ID ?? "",
    operatorKey: env.HEDERA_OPERATOR_KEY ?? "",
    mirrorUrl: env.HEDERA_MIRROR_URL || preset.mirrorNodeUrl,
    agentKitMirrorUrl: env.AGENT_KIT_MIRROR_URL || env.HEDERA_MIRROR_URL || preset.mirrorNodeUrl,
    hcsDecisionTopicId: env.HCS_DECISION_TOPIC_ID || undefined,
    hcsPnlTopicId: env.HCS_PNL_TOPIC_ID || undefined,
    hcsTrackTopicId: env.HCS_TRACK_TOPIC_ID || env.HCS_DECISION_TOPIC_ID || undefined,
    gatewayUrl: (env.X402_GATEWAY_URL ?? "http://localhost:4020").replace(/\/$/, ""),
    internalSecret: env.INTERNAL_SYNC_SECRET || undefined,
    openAiApiKey: env.OPENAI_API_KEY || undefined,
    openAiBaseUrl: (env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, ""),
    openAiModel: env.OPENAI_MODEL ?? "gpt-4o-mini",
    llmCallCostUsd: num(env.LLM_CALL_COST_USD, 0.0025),
    liveExecution: env.LIVE_EXECUTION === "true",
    maxTradeUsd: num(env.MAX_TRADE_USD, 5),
    minTradeUsd: num(env.MIN_TRADE_USD, 0.5),
    hbarFeeReserve: num(env.HBAR_FEE_RESERVE, 5),
    pollIntervalMs: num(env.POLL_INTERVAL_MS, 60_000),
    predictionHorizonMs: num(env.PREDICTION_HORIZON_MS, 60 * 60_000),
    predictionIntervalMs: num(env.PREDICTION_INTERVAL_MS, 15 * 60_000),
    gasFlushIntervalMs: num(env.GAS_FLUSH_INTERVAL_MS, 10 * 60_000),
    shutdownFloorUsd: num(env.SHUTDOWN_FLOOR_USD, 1),
    poolId: env.PARITY_POOL_ID ?? "saucerswap-hbar-usdc-v2",
    initialRangeHalfWidthTicks: num(env.INITIAL_RANGE_HALF_WIDTH_TICKS, 480),
    saucerSwapApiKey: env.SAUCERSWAP_API_KEY || undefined,
  };
}
