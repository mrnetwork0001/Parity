/**
 * Console views, the sidebar groups and hash routing.
 *
 * One view at a time, addressed as `#market`. The landing page links straight into sections
 * (`#pricing`, `#treasury`, `#executions`), so a hash can also name an anchor inside a view:
 * the view opens and the anchor scrolls into sight. `today` and `more` exist on phones only;
 * a wide window shows the overview in their place.
 */
import type { IconName } from "./icons";

export const VIEW_IDS = [
  "overview",
  "market",
  "decisions",
  "track",
  "hcs",
  "guarantees",
  "economics",
  "identity",
  "hook",
  "agent",
  "today",
  "more",
] as const;

export type ViewId = (typeof VIEW_IDS)[number];

export interface NavItem {
  id: ViewId;
  label: string;
  /** Short label for the phone tab bar. */
  short?: string;
  /** What the neutral count counts ("3 pending"), for the tooltip and the accessible name. */
  unit?: string;
  /** What the view is for, in one line (the phone "More" list). */
  about: string;
  icon: IconName;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Desk",
    items: [
      { id: "overview", label: "Overview", about: "Every view in one screen, each cell links on", icon: "overview" },
      { id: "market", label: "Market", about: "Pool price against the reference, toxicity and flow", icon: "market" },
      { id: "decisions", label: "Decisions", unit: "failed", about: "The latest verdict, its 8 checks and what the desk did", icon: "decisions" },
    ],
  },
  {
    label: "Proof",
    items: [
      { id: "track", label: "Track record", short: "Track", unit: "pending", about: "Forecasts posted before the outcome, and their scores", icon: "track" },
      { id: "hcs", label: "HCS feed", about: "Raw consensus messages, read from the Mirror Node", icon: "hcs" },
      { id: "guarantees", label: "Guarantees", unit: "open", about: "Paid clearances with a slippage guarantee, and claims", icon: "guarantees" },
    ],
  },
  {
    label: "Business",
    items: [{ id: "economics", label: "Economics", about: "Pricing, treasury and the revenue and cost ledger", icon: "economics" }],
  },
  {
    label: "Identity and ops",
    items: [
      { id: "identity", label: "ENS mandate", short: "Mandate", about: "Limits and the kill switch, read from ENS", icon: "identity" },
      { id: "hook", label: "Uniswap hook", short: "Hook", about: "The v4 dynamic fee that follows toxicity", icon: "hook" },
      { id: "agent", label: "Agent", about: "Heartbeat, gateway, topics and the agent card", icon: "agent" },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/** The phone tab bar: the phone home, the three views used most, and More. */
export const TAB_IDS: ViewId[] = ["today", "market", "decisions", "track", "more"];

/** Views the phone More page lists: everything the tab bar has no room for. */
export const MORE_IDS: ViewId[] = NAV_ITEMS.filter((i) => !TAB_IDS.includes(i.id)).map((i) => i.id);

/** Group label and position of a view, for its eyebrow ("02 · Desk"). */
export function navMeta(view: ViewId): { index: number; group: string; item: NavItem | null } {
  const index = NAV_ITEMS.findIndex((i) => i.id === view);
  const group = NAV_GROUPS.find((g) => g.items.some((i) => i.id === view))?.label ?? "";
  return { index, group, item: NAV_ITEMS[index] ?? null };
}

export interface Route {
  view: ViewId;
  /** Element id inside the view to bring into sight. */
  anchor?: string;
}

/** Hashes the landing page and older builds used, mapped onto the views. */
const ALIASES: Record<string, Route> = {
  decision: { view: "decisions" },
  executions: { view: "decisions", anchor: "executions" },
  checks: { view: "decisions", anchor: "checks" },
  pricing: { view: "economics", anchor: "pricing" },
  treasury: { view: "economics", anchor: "treasury" },
  ledger: { view: "economics", anchor: "ledger" },
  ens: { view: "identity" },
  mandate: { view: "identity" },
  verify: { view: "track", anchor: "verify" },
  claim: { view: "guarantees", anchor: "claim" },
};

export function isViewId(v: string): v is ViewId {
  return (VIEW_IDS as readonly string[]).includes(v);
}

/** The route a hash names, or null for anything else. Accepts `#market` and Glint's `#/market`. */
export function routeFromHash(hash: string): Route | null {
  const key = hash.replace(/^#\/?/, "").toLowerCase();
  if (!key) return null;
  if (isViewId(key)) return { view: key };
  return ALIASES[key] ?? null;
}

export function viewHref(view: ViewId): string {
  return `#${view}`;
}

export interface NavCount {
  /** Neutral count. */
  count?: number;
  /** Count of things that need someone now, drawn in the danger colour. */
  urgent?: number;
  /** A quiet word next to the label, e.g. "toxic". */
  flag?: string;
  flagTone?: "signal" | "danger";
}

export type NavCounts = Partial<Record<ViewId, NavCount>>;

/** "Track record · 3 pending", for the tooltip and the accessible name. */
export function countText(it: NavItem, c: NavCount | undefined): string {
  if (!c) return "";
  const parts: string[] = [];
  if (c.urgent) parts.push(`${c.urgent} ${it.unit ?? "urgent"}`);
  else if (c.count) parts.push(`${c.count}${it.unit ? ` ${it.unit}` : ""}`);
  if (c.flag) parts.push(c.flag);
  return parts.join(" · ");
}

export const SIDE_STORE_KEY = "parity.sidebar";
export const WIDE_QUERY = "(min-width: 1100px)";
export const PHONE_QUERY = "(max-width: 899.98px)";
