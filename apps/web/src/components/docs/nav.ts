/**
 * The one source for the docs navigation. The sidebar, the mobile drawer, the pager, the eyebrow
 * numbers and the reading order on /docs all derive from DOC_GROUPS. Adding a page is one line here
 * plus its route in src/app/docs/<slug>/page.tsx.
 */

export interface DocItem {
  href: string;
  title: string;
  blurb: string;
}

export interface DocGroup {
  label: string;
  items: DocItem[];
}

export const DOC_GROUPS: DocGroup[] = [
  {
    label: "Getting started",
    items: [
      { href: "/docs", title: "Overview", blurb: "what it is and where everything lives" },
      { href: "/docs/how-it-works", title: "How it works", blurb: "one agent cycle, end to end" },
    ],
  },
  {
    label: "The desk",
    items: [
      { href: "/docs/risk-kernel", title: "Risk kernel", blurb: "eight guardrails and a SHA-256 proof" },
      { href: "/docs/quant-model", title: "The quant model", blurb: "EWMA volatility, LVR and the range optimiser" },
      { href: "/docs/track-record", title: "Track record", blurb: "forecasts on HCS, scored and priced" },
      { href: "/docs/survival", title: "Survival economics", blurb: "runway, modes and the unified books" },
    ],
  },
  {
    label: "Selling advice",
    items: [
      { href: "/docs/x402", title: "x402 endpoints and pricing", blurb: "three paid routes and the price formula" },
      { href: "/docs/guarantee", title: "Slippage guarantee", blurb: "clearances, claims and on-chain refunds" },
    ],
  },
  {
    label: "On-chain controls",
    items: [
      { href: "/docs/ens", title: "ENS identity and mandate", blurb: "ENSIP-25/26/28/31, ERC-8004, the kill-switch" },
      { href: "/docs/uniswap-hook", title: "Uniswap v4 LVR Shield", blurb: "a dynamic-fee hook driven by the toxicity score" },
    ],
  },
  {
    label: "Integrate",
    items: [
      { href: "/docs/plugin", title: "Hedera Agent Kit plugin", blurb: "four tools and a client-side spend cap" },
      { href: "/docs/agents", title: "Agents and integrations", blurb: "agent cards, discovery and buyer tools" },
      { href: "/docs/api", title: "HTTP API", blurb: "every gateway route with examples" },
    ],
  },
  {
    label: "Build",
    items: [{ href: "/docs/self-hosting", title: "Self-hosting", blurb: "commands, env vars and what will bite you" }],
  },
  {
    label: "Trust",
    items: [{ href: "/docs/limits", title: "Limits and FAQ", blurb: "what is real, what is preview, and why" }],
  },
];

/** Flat page order: drives the pager and the eyebrow numbers. */
export const DOC_ORDER: DocItem[] = DOC_GROUPS.flatMap((g) => g.items);

/** The suggested first read, each with the reason to open it. Titles come from DOC_ORDER. */
export const READING_ORDER: { href: string; why: string }[] = [
  { href: "/docs/how-it-works", why: "the loop in five stages and the life of one decision" },
  { href: "/docs/risk-kernel", why: "why an LLM can propose a trade but never force one" },
  { href: "/docs/guarantee", why: "what a paying agent gets, and when the fee comes back" },
  { href: "/docs/track-record", why: "how to recompute the forecasts yourself from HCS" },
  { href: "/docs/api", why: "every route, price and payload in one place" },
  { href: "/docs/limits", why: "what is live, what is preview, and what is not built" },
];

export function normalizePath(pathname: string | null | undefined): string {
  if (!pathname) return "/docs";
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function findDoc(href: string): { item: DocItem; group: DocGroup; index: number } | null {
  const index = DOC_ORDER.findIndex((d) => d.href === href);
  if (index < 0) return null;
  const item = DOC_ORDER[index];
  const group = DOC_GROUPS.find((g) => g.items.includes(item))!;
  return { item, group, index };
}

export function docNeighbours(href: string): { prev?: DocItem; next?: DocItem } {
  const i = DOC_ORDER.findIndex((d) => d.href === href);
  if (i < 0) return {};
  return { prev: DOC_ORDER[i - 1], next: DOC_ORDER[i + 1] };
}
