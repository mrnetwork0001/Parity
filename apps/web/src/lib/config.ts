import type { LooseStatus } from "./types";
import { str } from "./format";

export const GATEWAY_URL = (process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:4020").replace(/\/$/, "");
export const POLL_MS = 8000;

/** In-app documentation (src/app/docs). */
export const DOCS_URL = "/docs";
/** Public repository, once published (NEXT_PUBLIC_REPO_URL). */
export const REPO_URL = process.env.NEXT_PUBLIC_REPO_URL || null;

const ENV_MIRROR = process.env.NEXT_PUBLIC_MIRROR_URL;
const ENV_TOPICS = {
  decision: process.env.NEXT_PUBLIC_HCS_DECISION_TOPIC_ID || null,
  pnl: process.env.NEXT_PUBLIC_HCS_PNL_TOPIC_ID || null,
  track: process.env.NEXT_PUBLIC_HCS_TRACK_TOPIC_ID || null,
};

export interface NetworkInfo {
  network: string;
  isMainnet: boolean;
  label: string;
  hashscanBase: string;
  mirrorNodeUrl: string;
  topics: { decision: string | null; pnl: string | null; track: string | null };
}

/** Resolves explorer/mirror endpoints from /status, falling back to env, then to network defaults. */
export function resolveNetwork(status: LooseStatus | null): NetworkInfo {
  const network = str(status?.network) ?? "hedera:mainnet";
  const isMainnet = !network.includes("testnet") && !network.includes("previewnet");
  const slug = isMainnet ? "mainnet" : network.split(":")[1] ?? "testnet";
  const hashscanBase = (str(status?.hashscanBase) ?? `https://hashscan.io/${slug}`).replace(/\/$/, "");
  const mirrorNodeUrl = (
    str(status?.mirrorNodeUrl) ??
    ENV_MIRROR ??
    (isMainnet ? "https://mainnet-public.mirrornode.hedera.com" : `https://${slug}.mirrornode.hedera.com`)
  ).replace(/\/$/, "");
  return {
    network,
    isMainnet,
    label: `Hedera ${slug}`,
    hashscanBase,
    mirrorNodeUrl,
    topics: {
      decision: str(status?.topics?.decision) ?? ENV_TOPICS.decision,
      pnl: str(status?.topics?.pnl) ?? ENV_TOPICS.pnl,
      track: str(status?.topics?.track) ?? ENV_TOPICS.track,
    },
  };
}

/** A Hedera tx id like `0.0.123@1700000000.123456789` (or the mirror form `0.0.123-1700000000-123456789`). */
export function isHederaTxId(v: unknown): v is string {
  return typeof v === "string" && /^\d+\.\d+\.\d+[@-]\d+[.-]\d+$/.test(v.trim());
}

export function isHederaEntityId(v: unknown): v is string {
  return typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v.trim());
}

export const hashscan = {
  account: (base: string, id: string) => `${base}/account/${id}`,
  tx: (base: string, id: string) => `${base}/transaction/${id}`,
  topic: (base: string, id: string) => `${base}/topic/${id}`,
};

export type LiveState = "loading" | "unreachable" | "live" | "offline" | "placeholder";

/**
 * - live: agent pushed a snapshot recently and data is real.
 * - offline: agent is not heartbeating; numbers are the last real snapshot.
 * - placeholder: `bootstrap: true`, or a legacy gateway that cannot prove liveness.
 */
export function liveStateOf(status: LooseStatus | null, error: string | null, loaded: boolean): LiveState {
  if (!loaded) return "loading";
  if (!status) return error ? "unreachable" : "loading";
  if (status.bootstrap === true) return "placeholder";
  if (status.agentOnline === true) return "live";
  if (status.agentOnline === false) return "offline";
  return "placeholder";
}
