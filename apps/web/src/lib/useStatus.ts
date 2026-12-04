"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { GATEWAY_URL, POLL_MS, liveStateOf, resolveNetwork, type LiveState, type NetworkInfo } from "./config";
import type { LooseStatus } from "./types";

export interface StatusState {
  status: LooseStatus | null;
  error: string | null;
  loaded: boolean;
  fetchedAtMs: number | null;
  live: LiveState;
  net: NetworkInfo;
  refresh: () => void;
}

/** Polls `GET {gateway}/status`. Keeps the last good payload when a poll fails. */
export function useStatus(intervalMs = POLL_MS): StatusState {
  const [status, setStatus] = useState<LooseStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [fetchedAtMs, setFetchedAtMs] = useState<number | null>(null);
  const inflight = useRef(false);

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const res = await fetch(`${GATEWAY_URL}/status`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: unknown = await res.json();
      if (!data || typeof data !== "object") throw new Error("malformed payload");
      setStatus(data as LooseStatus);
      setError(null);
      setFetchedAtMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : "unreachable");
    } finally {
      inflight.current = false;
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), intervalMs);
    return () => clearInterval(t);
  }, [load, intervalMs]);

  return {
    status,
    error,
    loaded,
    fetchedAtMs,
    live: liveStateOf(status, error, loaded),
    net: resolveNetwork(status),
    refresh: () => void load(),
  };
}

/** Wall clock that only exists after mount (never read during SSR / prerender). */
export function useNow(tickMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), tickMs);
    return () => clearInterval(t);
  }, [tickMs]);
  return now;
}
