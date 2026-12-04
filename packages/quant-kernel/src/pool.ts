/**
 * Concentrated-liquidity (Uniswap v3 / SaucerSwap V2) pool math on the compact pool state returned
 * by the SaucerSwap REST API. tokenA is token0 (lower token id), tokenB is token1.
 */
export interface PoolTokenLike {
  id: string;
  symbol: string;
  decimals: number;
}

export interface PoolStateLike {
  id?: number;
  contractId?: string;
  tokenA: PoolTokenLike;
  tokenB: PoolTokenLike;
  /** Fee tier in hundredths of a bip (3000 = 0.30%). */
  fee: number;
  tickCurrent: number;
  liquidity: string;
  sqrtRatioX96?: string;
}

export interface HbarPoolView {
  poolId: string;
  contractId?: string;
  hbarIsToken0: boolean;
  hbarTokenId: string;
  usdTokenId: string;
  usdDecimals: number;
  /** USD-token per HBAR at the pool mid. */
  midUsdPerHbar: number;
  feeBps: number;
  tickCurrent: number;
  liquidityRaw: number;
  sqrtPriceRaw: number;
}

const Q96 = 2 ** 96;

export function sqrtPriceRawFromPool(pool: PoolStateLike): number {
  if (pool.sqrtRatioX96 && pool.sqrtRatioX96 !== "0") {
    // BigInt -> Number keeps ~15 significant digits, plenty for pricing.
    return Number(BigInt(pool.sqrtRatioX96)) / Q96;
  }
  return Math.sqrt(1.0001 ** pool.tickCurrent);
}

/** Builds an HBAR/stable view of a pool. `hbarTokenId` is WHBAR on the pool's network. */
export function viewHbarPool(pool: PoolStateLike, hbarTokenId: string): HbarPoolView {
  const hbarIsToken0 = pool.tokenA.id === hbarTokenId;
  if (!hbarIsToken0 && pool.tokenB.id !== hbarTokenId) {
    throw new Error(`Pool ${pool.contractId ?? pool.id} does not contain ${hbarTokenId}`);
  }
  const t0 = pool.tokenA;
  const t1 = pool.tokenB;
  const sqrtPriceRaw = sqrtPriceRawFromPool(pool);
  // price of token0 expressed in token1, in display units
  const price0In1 = sqrtPriceRaw ** 2 * 10 ** (t0.decimals - t1.decimals);
  const midUsdPerHbar = hbarIsToken0 ? price0In1 : 1 / price0In1;
  const usd = hbarIsToken0 ? t1 : t0;
  return {
    poolId: String(pool.id ?? pool.contractId ?? "unknown"),
    contractId: pool.contractId,
    hbarIsToken0,
    hbarTokenId,
    usdTokenId: usd.id,
    usdDecimals: usd.decimals,
    midUsdPerHbar,
    feeBps: pool.fee / 100,
    tickCurrent: pool.tickCurrent,
    liquidityRaw: Number(pool.liquidity),
    sqrtPriceRaw,
  };
}

export interface ImpactEstimate {
  side: "SELL_HBAR" | "BUY_HBAR";
  amountIn: number;
  feeBps: number;
  /** Average-execution price impact excluding the LP fee (single-range approximation). */
  priceImpactBps: number;
  /** fee + impact: expected all-in cost versus the pool mid. */
  allInCostBps: number;
  withinSingleRange: boolean;
}

/**
 * Average-price impact of swapping `amountIn` (display units of the input token) through the active
 * liquidity range. Exact within one initialized range: avg price = sqrt(P * P'), so impact = sqrt(P'/P) - 1.
 * Larger trades that cross ticks are flagged (`withinSingleRange=false`) and should be split.
 */
export function estimateSwapImpact(
  pool: PoolStateLike,
  hbarTokenId: string,
  side: "SELL_HBAR" | "BUY_HBAR",
  amountIn: number
): ImpactEstimate {
  const view = viewHbarPool(pool, hbarTokenId);
  const L = view.liquidityRaw;
  const s = view.sqrtPriceRaw;
  const feeFrac = pool.fee / 1_000_000;
  const inputIsToken0 = side === "SELL_HBAR" ? view.hbarIsToken0 : !view.hbarIsToken0;
  const inputDecimals = inputIsToken0 ? pool.tokenA.decimals : pool.tokenB.decimals;
  const rawIn = Math.max(0, amountIn) * 10 ** inputDecimals * (1 - feeFrac);

  let impact: number;
  let sNext: number;
  if (L <= 0) {
    impact = 1;
    sNext = s;
  } else if (inputIsToken0) {
    // 1/sqrt(P') = 1/sqrt(P) + dx/L
    sNext = 1 / (1 / s + rawIn / L);
    impact = s / sNext - 1;
  } else {
    // sqrt(P') = sqrt(P) + dy/L
    sNext = s + rawIn / L;
    impact = sNext / s - 1;
  }

  const tickMove = Math.abs(Math.log((sNext * sNext) / (s * s)) / Math.log(1.0001));
  const priceImpactBps = Number((Math.max(0, impact) * 10_000).toFixed(2));
  const feeBps = pool.fee / 100;
  return {
    side,
    amountIn,
    feeBps,
    priceImpactBps,
    allInCostBps: Number((feeBps + priceImpactBps).toFixed(2)),
    // a conservative proxy: one tick-spacing (60) of travel
    withinSingleRange: tickMove <= 60,
  };
}
