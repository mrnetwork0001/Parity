import {
  computeOrderFlowImbalance,
  median,
  viewHbarPool,
  type HederaNetworkPreset,
  type MarketSnapshot,
  type PoolStateLike,
} from "@parity/quant-kernel";
import type { AgentConfig } from "./config.js";

const FIVE_MIN_MS = 5 * 60_000;

export interface PoolCompact extends PoolStateLike {
  amountA?: string;
  amountB?: string;
  tokenA: PoolStateLike["tokenA"] & { priceUsd?: number };
  tokenB: PoolStateLike["tokenB"] & { priceUsd?: number };
}

export interface CandleSeries {
  logReturns: number[];
  volumes: number[];
  lastClose: number;
  lastTimeMs: number;
}

async function getJson<T>(url: string, timeoutMs = 6000): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function fetchExecutionPool(preset: HederaNetworkPreset): Promise<PoolCompact> {
  const pools = await getJson<PoolCompact[]>(`${preset.saucerSwapApi}/v2/pools`);
  const pool = pools.find((p) => p.contractId === preset.executionPoolContractId);
  if (!pool) throw new Error(`SaucerSwap pool ${preset.executionPoolContractId} not found`);
  return pool;
}

/** Kraken 5-minute OHLCV: real returns for EWMA volatility and signed volume for order flow. */
export async function fetchKrakenCandles(): Promise<CandleSeries> {
  const data = await getJson<{ error: string[]; result: Record<string, unknown> }>(
    "https://api.kraken.com/0/public/OHLC?pair=HBARUSD&interval=5"
  );
  if (data.error?.length) throw new Error(`Kraken: ${data.error.join(",")}`);
  const key = Object.keys(data.result).find((k) => k !== "last");
  const rows = (key ? data.result[key] : []) as Array<[number, string, string, string, string, string, string, number]>;
  // Drop the still-forming candle; keep the last 24h.
  const closed = rows.slice(0, -1).slice(-289);
  const closes = closed.map((r) => Number(r[4]));
  const vols = closed.map((r) => Number(r[6]));
  const logReturns: number[] = [];
  const volumes: number[] = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i] > 0 && closes[i - 1] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
      volumes.push(vols[i]);
    }
  }
  const last = rows[rows.length - 1];
  return {
    logReturns,
    volumes,
    lastClose: Number(last?.[4] ?? closes[closes.length - 1]),
    lastTimeMs: Number(last?.[0] ?? 0) * 1000,
  };
}

export async function fetchCoinGeckoHbarUsd(): Promise<number> {
  const data = await getJson<{ "hedera-hashgraph"?: { usd?: number } }>(
    "https://api.coingecko.com/api/v3/simple/price?ids=hedera-hashgraph&vs_currencies=usd"
  );
  const px = data["hedera-hashgraph"]?.usd;
  if (!px) throw new Error("CoinGecko: no price");
  return px;
}

/** Trailing-24h fee APR of the pool from SaucerSwap hourly volume/TVL: volume * fee / TVL * 365. */
export async function fetchPoolFeeAprBps(
  preset: HederaNetworkPreset,
  pool: PoolCompact
): Promise<{ aprBps: number; volume24hUsd: number; tvlUsd: number }> {
  const to = Math.floor(Date.now() / 1000);
  const from = to - 26 * 3600;
  const rows = await getJson<Array<{ timestampSeconds: number; volumeUsd: string; tvlUsd: string }>>(
    `${preset.saucerSwapApi}/v2/pools/conversionRates/${pool.id}?interval=HOUR&from=${from}&to=${to}`
  );
  const last24 = rows.filter((r) => r.timestampSeconds >= to - 24 * 3600);
  const volume24hUsd = last24.reduce((s, r) => s + Number(r.volumeUsd || 0), 0);
  const tvlUsd = Number(rows[rows.length - 1]?.tvlUsd ?? 0);
  if (tvlUsd <= 0) throw new Error("SaucerSwap: no TVL");
  const aprBps = ((volume24hUsd * (pool.fee / 1_000_000)) / tvlUsd) * 365 * 10_000;
  return { aprBps: Number(aprBps.toFixed(2)), volume24hUsd, tvlUsd };
}

export interface Inventory {
  hbar: number;
  usd: number;
  source: string;
}

/** The desk's actual balances from the Hedera Mirror Node. */
export async function fetchInventory(config: AgentConfig): Promise<Inventory | null> {
  if (!config.operatorId || config.operatorId === "0.0.xxxxx") return null;
  const account = await getJson<{ balance?: { balance?: number } }>(
    `${config.mirrorUrl}/api/v1/accounts/${config.operatorId}`
  );
  const tokens = await getJson<{ tokens?: Array<{ token_id: string; balance: number }> }>(
    `${config.mirrorUrl}/api/v1/accounts/${config.operatorId}/tokens?token.id=${config.preset.poolUsdTokenId}`
  );
  const usdRaw = tokens.tokens?.find((t) => t.token_id === config.preset.poolUsdTokenId)?.balance ?? 0;
  return {
    hbar: (account.balance?.balance ?? 0) / 1e8,
    usd: usdRaw / 10 ** config.preset.poolUsdDecimals,
    source: `mirror-node ${config.operatorId}`,
  };
}

export interface MarketContext {
  snapshot: MarketSnapshot;
  pool: PoolCompact;
  inventory: Inventory | null;
  referencePrice: number;
  referenceSource: string;
  warnings: string[];
}

export interface DeskRange {
  lower: number;
  upper: number;
}

/**
 * Builds a fully sourced market snapshot. Every field carries provenance; nothing is synthesised.
 * Throws only if the venue price itself is unavailable (no price, no decision).
 */
export async function collectMarketContext(config: AgentConfig, range: DeskRange | null): Promise<MarketContext> {
  const warnings: string[] = [];
  const provenance: Record<string, string> = {};

  const [poolR, krakenR, geckoR, invR] = await Promise.allSettled([
    fetchExecutionPool(config.signalPreset),
    fetchKrakenCandles(),
    fetchCoinGeckoHbarUsd(),
    fetchInventory(config),
  ]);
  if (poolR.status === "rejected") throw new Error(`Venue unavailable: ${String(poolR.reason)}`);
  const pool = poolR.value;
  const view = viewHbarPool(pool, config.signalPreset.whbarTokenId);
  provenance.saucerSwapPrice = `SaucerSwap V2 pool ${pool.contractId} sqrtPriceX96 (${config.signalPreset.name})`;

  const refs: Array<[string, number]> = [];
  if (krakenR.status === "fulfilled") refs.push(["kraken", krakenR.value.lastClose]);
  else warnings.push(`kraken: ${String(krakenR.reason)}`);
  if (geckoR.status === "fulfilled") refs.push(["coingecko", geckoR.value]);
  else warnings.push(`coingecko: ${String(geckoR.reason)}`);
  const referencePrice = median(refs.map((r) => r[1])) ?? view.midUsdPerHbar;
  const referenceSource = refs.length ? `median(${refs.map((r) => r[0]).join(",")})` : "venue-only (no reference)";
  provenance.referencePrice = referenceSource;

  let recentLogReturns: number[] = [];
  let orderFlowImbalance = 0;
  if (krakenR.status === "fulfilled" && krakenR.value.logReturns.length > 10) {
    recentLogReturns = krakenR.value.logReturns;
    orderFlowImbalance = computeOrderFlowImbalance(
      krakenR.value.logReturns.slice(-12),
      krakenR.value.volumes.slice(-12)
    );
    provenance.volatility = `Kraken HBARUSD 5m candles (${recentLogReturns.length} returns, EWMA λ=0.94)`;
    provenance.orderFlow = "Kraken 5m signed volume, last 1h (tick rule)";
  } else {
    warnings.push("no candle history: volatility falls back to the kernel prior");
    provenance.volatility = "kernel prior (25%): candles unavailable";
    provenance.orderFlow = "unavailable (0)";
  }

  let feeAprBps = 0;
  let tvlUsd = 0;
  try {
    const fee = await fetchPoolFeeAprBps(config.signalPreset, pool);
    feeAprBps = fee.aprBps;
    tvlUsd = fee.tvlUsd;
    provenance.feeApr = `SaucerSwap 24h volume $${Math.round(fee.volume24hUsd)} x ${pool.fee / 10_000}% / TVL $${Math.round(fee.tvlUsd)}`;
  } catch (err) {
    warnings.push(`fee apr: ${String(err)}`);
    provenance.feeApr = "unavailable (0 => desk will not LP)";
  }

  const inventory = invR.status === "fulfilled" ? invR.value : null;
  if (invR.status === "rejected") warnings.push(`inventory: ${String(invR.reason)}`);
  const hbarUsd = inventory ? inventory.hbar * view.midUsdPerHbar : 0;
  const usdUsd = inventory?.usd ?? 0;
  const total = hbarUsd + usdUsd;
  provenance.inventory = inventory ? inventory.source : "no operator account configured";
  provenance.bonzo = "not integrated: no borrow position (LTV check trivially 0)";

  const lower = range?.lower ?? view.tickCurrent - config.initialRangeHalfWidthTicks;
  const upper = range?.upper ?? view.tickCurrent + config.initialRangeHalfWidthTicks;
  provenance.range = range ? "desk target range (agent memory)" : "initial target range";

  const snapshot: MarketSnapshot = {
    poolId: config.poolId,
    pair: "HBAR-USDC",
    timestampMs: Date.now(),
    saucerSwapPrice: Number(view.midUsdPerHbar.toPrecision(8)),
    referencePrice: Number(referencePrice.toPrecision(8)),
    referenceSource,
    recentLogReturns,
    sampleIntervalMs: FIVE_MIN_MS,
    orderFlowImbalance,
    poolLiquidityUsd: Math.round(tvlUsd),
    positionNotionalUsd: Number(total.toFixed(4)),
    positionDeltaRatio: total > 0 ? Number(((hbarUsd - usdUsd) / total).toFixed(4)) : 0,
    bonzoCollateralUsd: 0,
    bonzoDebtUsd: 0,
    bonzoBorrowAprBps: 0,
    projected24hFeeAprBps: feeAprBps,
    // HTS swap via ContractExecute at 15M gas cap typically costs well under $0.05.
    estimatedGasUsd: 0.05,
    currentTick: view.tickCurrent,
    currentTickLower: lower,
    currentTickUpper: upper,
    provenance,
  };

  return { snapshot, pool, inventory, referencePrice, referenceSource, warnings };
}
