"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useNow, useStatus, type StatusState } from "@/lib/useStatus";
import { buildFrames, type FrameSet } from "./frames";

interface LandingLive extends StatusState {
  /** Real numbers exist: the agent is live, or this is its last real report (offline). */
  real: boolean;
  set: FrameSet;
  now: number | null;
}

const Ctx = createContext<LandingLive | null>(null);

/** One poller for the whole landing page. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const st = useStatus();
  const now = useNow(1000);
  const real = st.live === "live" || st.live === "offline";
  const set = useMemo(() => buildFrames(st.status, real), [st.status, real]);
  return <Ctx.Provider value={{ ...st, real, set, now }}>{children}</Ctx.Provider>;
}

export function useLanding(): LandingLive {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLanding outside LiveProvider");
  return v;
}
