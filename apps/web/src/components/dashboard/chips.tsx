"use client";

import type { LiveState, NetworkInfo } from "@/lib/config";

/**
 * The network chip of the sidebar footer, the phone top bar and the More page.
 * Live data on mainnet reads "Hedera mainnet"; anything that is not live is a dashed chip that
 * says so (placeholder, offline), and a gateway that does not answer is drawn in the danger colour.
 */
export function chipState(live: LiveState, net: NetworkInfo): { cls: string; mark: string; long: string; short: string; tip: string } {
  switch (live) {
    case "live":
      return net.isMainnet
        ? { cls: "", mark: "ok", long: net.label, short: "Live", tip: `${net.label} · live data` }
        : { cls: "chip--warn", mark: "warn", long: net.label, short: "Test", tip: `${net.label} · live data, not mainnet` };
    case "offline":
      return { cls: "chip--off", mark: "warn", long: "Offline", short: "Off", tip: `Agent offline · ${net.label} · last known figures` };
    case "placeholder":
      return { cls: "chip--off", mark: "idle", long: "Placeholder", short: "Boot", tip: `Placeholder data · waiting for the agent's first cycle` };
    case "unreachable":
      return { cls: "chip--bad", mark: "bad", long: "No gateway", short: "Down", tip: "Gateway unreachable · nothing is live" };
    default:
      return { cls: "", mark: "idle", long: "Connecting", short: "…", tip: "Connecting to the gateway" };
  }
}

export function NetworkChip({ live, net }: { live: LiveState; net: NetworkInfo }) {
  const c = chipState(live, net);
  return (
    <span className={`chip${c.cls ? ` ${c.cls}` : ""}`} data-tip={c.tip} title={c.tip}>
      <span className={`mk mk--${c.mark}`} aria-hidden="true" />
      <span className="chip__long">{c.long}</span>
      <span className="chip__short" aria-hidden="true">
        {c.short}
      </span>
    </span>
  );
}
