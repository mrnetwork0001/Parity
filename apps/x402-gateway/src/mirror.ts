import {
  toMirrorTransactionId,
  type HederaNetworkPreset,
  type MirrorTransactionLike,
  type PoolStateLike,
} from "@parity/quant-kernel";

export type PoolFetcher = () => Promise<PoolStateLike>;
export type MirrorTxFetcher = (transactionId: string) => Promise<MirrorTransactionLike[]>;

/** Live SaucerSwap V2 pool state for the execution pool, cached briefly. */
export function createSaucerSwapPoolFetcher(preset: HederaNetworkPreset, ttlMs = 10_000): PoolFetcher {
  let cache: { at: number; pool: PoolStateLike } | null = null;
  return async () => {
    if (cache && Date.now() - cache.at < ttlMs) return cache.pool;
    const res = await fetch(`${preset.saucerSwapApi}/v2/pools`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) throw new Error(`SaucerSwap API ${res.status}`);
    const pools = (await res.json()) as PoolStateLike[];
    const pool = pools.find((p) => p.contractId === preset.executionPoolContractId);
    if (!pool) throw new Error(`Execution pool ${preset.executionPoolContractId} not found`);
    cache = { at: Date.now(), pool };
    return pool;
  };
}

/** Mirror-node transaction lookup (parent + child records), retried for indexing lag. */
export function createMirrorTxFetcher(preset: HederaNetworkPreset, attempts = 4): MirrorTxFetcher {
  return async (transactionId: string) => {
    const id = toMirrorTransactionId(transactionId);
    for (let i = 0; i < attempts; i += 1) {
      const res = await fetch(`${preset.mirrorNodeUrl}/api/v1/transactions/${id}`, {
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = (await res.json()) as { transactions?: MirrorTransactionLike[] };
        if (data.transactions?.length) return data.transactions;
      }
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
    return [];
  };
}
