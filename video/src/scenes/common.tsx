import React from "react";
import { useCurrentFrame } from "remotion";
import { scene, wordAt } from "../timing";
import onchain from "../../data/onchain.json";
import status from "../../data/status.json";
import hcsWindow from "../../data/hcs_window.json";

/** Scene-local frame and word cues: rel("word", n) is when the nth "word" is spoken, scene-local. */
export function useCue(id: string) {
  const s = scene(id);
  const f = useCurrentFrame();
  const rel = (w: string, n = 0) => wordAt(id, w, n) - s.from;
  return { s, f, rel, dur: s.durationInFrames };
}

export const OC = onchain as any;
export const ST = status as any;
export const HCSW = (hcsWindow as any).rows as { seq: number; ts: string; tox: number; regime: string; action: string; approved: boolean; hash: string }[];

/** "14:25:17 UTC" from an ISO time or a Hedera consensus timestamp. */
export const utc = (t: string) => {
  const iso = /^\d+\.\d+$/.test(t) ? new Date(Number(t.split(".")[0]) * 1000).toISOString() : t;
  return `${iso.slice(11, 19)} UTC`;
};
export const day = (t: string) => {
  const d = /^\d+\.\d+$/.test(t) ? new Date(Number(t.split(".")[0]) * 1000) : new Date(t);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
};
export const short = (h: string, a = 10, b = 6) => (h.length > a + b + 1 ? `${h.slice(0, a)}…${h.slice(-b)}` : h);
export const usd = (n: number, d = 4) => `$${n.toFixed(d)}`;

export const Dot: React.FC<{ c: string; s?: number }> = ({ c, s = 12 }) => <span style={{ width: s, height: s, background: c, display: "inline-block" }} />;
