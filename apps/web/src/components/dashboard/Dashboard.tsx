"use client";

/**
 * The Parity console, built on Glint's: a full-height sidebar that folds into an icon rail, one
 * view at a time, and on phones a top bar, a bottom tab bar, a Today screen and a More screen.
 *
 * - Routing is the hash (`#market`, `#pricing`). Deep links always win over the phone's Today.
 * - The sidebar's open or folded state is kept in localStorage; `[` toggles it (never while typing).
 *   Below 1100 px the rail is forced; below 900 px the sidebar gives way to the phone layout.
 * - Everything that depends on the window (phone or not, the remembered state) is decided after
 *   mount, so the server render and the first client render agree.
 */

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import { Wordmark } from "../brand/Mark";
import { GATEWAY_URL, POLL_MS, type LiveState } from "@/lib/config";
import { useNow, useStatus } from "@/lib/useStatus";
import { NetworkChip } from "./chips";
import { DecisionPanel } from "./DecisionPanel";
import { EconomicsView } from "./EconomicsPanels";
import { arr, fmtAgo, num, str } from "./fmt";
import { GuaranteesPanel } from "./GuaranteesPanel";
import { HcsFeedPanel } from "./HcsFeedPanel";
import { Icon } from "./icons";
import { BuyOverlay } from "./BuyOverlay";
import { openBuy } from "@/lib/buyEvents";
import { MarketPanel } from "./MarketPanel";
import {
  MORE_IDS,
  NAV_GROUPS,
  NAV_ITEMS,
  PHONE_QUERY,
  SIDE_STORE_KEY,
  TAB_IDS,
  WIDE_QUERY,
  countText,
  routeFromHash,
  viewHref,
  type NavCount,
  type NavCounts,
  type NavItem,
  type ViewId,
} from "./nav";
import { AgentPanel, HookPanel, IdentityPanel, mandateState, hookState } from "./OpsPanels";
import { Overview } from "./Overview";
import { More, Today } from "./Phone";
import type { DataState } from "./shared";
import { TrackRecordPanel } from "./TrackRecordPanel";

// ---------------------------------------------------------------------------
// Live counts for the badges
// ---------------------------------------------------------------------------

function navCounts(s: ReturnType<typeof useStatus>["status"], live: LiveState): NavCounts {
  const c: NavCounts = {};
  const d = s?.latestDecision;
  const regime = str(d?.quote?.regime);
  if (regime === "TOXIC") c.market = { flag: "toxic", flagTone: "danger" };
  const failed = arr(d?.checks).filter((x) => x?.passed === false).length;
  if (failed) c.decisions = { urgent: failed };
  else if (d?.approved === false) c.decisions = { flag: "vetoed", flagTone: "danger" };
  const pending = num(s?.trackRecord?.pending);
  if (pending) c.track = { count: pending };
  const open = arr(s?.clearances).filter((x) => x?.status === "OPEN").length;
  if (open) c.guarantees = { count: open };
  const m = mandateState(s);
  if (m === "revoked" || m === "inactive" || d?.finalAction === "PAUSE_ON_MANDATE") c.identity = { urgent: 1, flag: m === "revoked" ? "revoked" : "paused", flagTone: "danger" };
  const mode = str(s?.treasury?.mode);
  if (mode === "SURVIVAL" || mode === "SHUTDOWN") c.economics = { flag: mode.toLowerCase(), flagTone: "danger" };
  const hook = hookState(s);
  if (hook?.mark === "bad") c.hook = { flag: "failed", flagTone: "danger" };
  if (live === "unreachable") c.agent = { flag: "down", flagTone: "danger" };
  else if (live === "offline") c.agent = { flag: "offline", flagTone: "danger" };
  else if (live === "placeholder") c.agent = { flag: "boot", flagTone: "signal" };
  return c;
}

// ---------------------------------------------------------------------------
// Window state
// ---------------------------------------------------------------------------

function useMedia(query: string): boolean | null {
  const [match, setMatch] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

/** The view and the in-view anchor the hash asks for. Phones open on Today unless a hash says otherwise. */
function useRoute(phone: boolean | null) {
  const [view, setView] = useState<ViewId>("overview");
  const [anchor, setAnchor] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const decided = useRef(false);

  useEffect(() => {
    const apply = () => {
      const r = routeFromHash(window.location.hash);
      if (!r) return false;
      setView(r.view);
      setAnchor(r.anchor ?? null);
      setNonce((n) => n + 1);
      return true;
    };
    const onHash = () => void apply();
    window.addEventListener("hashchange", onHash);
    if (!decided.current && phone !== null) {
      decided.current = true;
      if (!apply() && phone) setView("today");
    }
    return () => window.removeEventListener("hashchange", onHash);
  }, [phone]);

  return { view, anchor, nonce };
}

// ---------------------------------------------------------------------------
// The console
// ---------------------------------------------------------------------------

export function Dashboard() {
  const { status: s, error, live, net, fetchedAtMs, refresh } = useStatus();
  const now = useNow(1000);
  const phone = useMedia(PHONE_QUERY);
  const wide = useMedia(WIDE_QUERY);
  const { view, anchor, nonce } = useRoute(phone);

  // Agent-derived numbers (snapshot, decision, treasury, pricing, hook, mandate).
  const agentData: DataState = live === "live" ? "live" : live === "offline" ? "stale" : "placeholder";
  // The gateway's own books (ledger, forecasts, clearances, executions) persist across restarts and stay
  // real while the agent warms up; only a legacy gateway that cannot say so is treated as placeholder.
  const booksData: DataState = s && typeof s.bootstrap === "boolean" ? "live" : "placeholder";
  const counts = useMemo(() => navCounts(s, live), [s, live]);

  // Wide windows never show a phone screen.
  const shown: ViewId = phone === false && (view === "today" || view === "more") ? "overview" : view;

  // Changing view scrolls to the top; a deep link to a section scrolls to it.
  const first = useRef(true);
  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    if (anchor) {
      const t = window.setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }), 0);
      return () => window.clearTimeout(t);
    }
    if (!isFirst) window.scrollTo({ top: 0 });
  }, [shown, anchor, nonce]);

  // /app#buy (or ?buy) opens the quote purchase straight away: the link to share with buyers.
  useEffect(() => {
    if (window.location.hash === "#buy" || new URLSearchParams(window.location.search).has("buy")) openBuy();
  }, []);

  const props = { s, net, now };

  let body: ReactNode;
  switch (shown) {
    case "today":
      body = <Today {...props} data={agentData} live={live} error={error} refresh={refresh} />;
      break;
    case "more":
      body = <More {...props} data={agentData} live={live} error={error} counts={counts} fetchedAtMs={fetchedAtMs} />;
      break;
    case "market":
      body = <MarketPanel {...props} data={agentData} />;
      break;
    case "decisions":
      body = <DecisionPanel {...props} data={agentData} />;
      break;
    case "track":
      body = <TrackRecordPanel {...props} data={booksData} />;
      break;
    case "hcs":
      body = <HcsFeedPanel net={net} now={now} />;
      break;
    case "guarantees":
      body = <GuaranteesPanel {...props} data={booksData} />;
      break;
    case "economics":
      body = <EconomicsView {...props} agentData={agentData} booksData={booksData} />;
      break;
    case "identity":
      body = <IdentityPanel {...props} data={agentData} />;
      break;
    case "hook":
      body = <HookPanel {...props} data={agentData} />;
      break;
    case "agent":
      body = <AgentPanel {...props} data={agentData} live={live} error={error} fetchedAtMs={fetchedAtMs} />;
      break;
    default:
      body = <Overview {...props} data={agentData} live={live} />;
  }

  return (
    <div className="console">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="shell">
        <Sidebar active={shown} counts={counts} wide={wide} live={live} net={net} error={error} fetchedAtMs={fetchedAtMs} now={now} refresh={refresh} />

        <div className="shell__col">
          <header className="topbar">
            <Link href="/" className="brand brand--top" aria-label="Parity, back to the home page">
              <Wordmark size={24} />
              <span className="brand__doc">Desk</span>
            </Link>
            <div className="topbar__status" role="status" aria-label="Network and data">
              <NetworkChip live={live} net={net} />
              <button type="button" className="btn btn--primary btn--sm topbar__buy" onClick={openBuy}>
                <Icon name="wallet" size={16} />
                Buy quote
              </button>
            </div>
          </header>

          <Banner live={live} error={error} s={s} now={now} fetchedAtMs={fetchedAtMs} />

          <main className="views" id="main" tabIndex={-1}>
            <section key={shown} className={`view view--${shown}`} aria-labelledby={`${shown}-title`}>
              {body}
            </section>
          </main>

          <footer className="foot">
            <span>
              Polling <span className="mono">{GATEWAY_URL}/status</span> every {POLL_MS / 1000}s · last update {fmtAgo(fetchedAtMs, now)}
            </span>
            <span>
              Values that are not live read <span className="mono">n/a</span> or carry a dashed tag.
            </span>
          </footer>
        </div>
      </div>

      <TabBar active={shown} counts={counts} />
      <BuyOverlay />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Banner: the gateway or the agent is not live
// ---------------------------------------------------------------------------

function Banner({ live, error, s, now, fetchedAtMs }: { live: LiveState; error: string | null; s: ReturnType<typeof useStatus>["status"]; now: number | null; fetchedAtMs: number | null }) {
  let tone: "bad" | "warn" = "warn";
  let title: string;
  let detail: ReactNode;
  if (live === "unreachable") {
    tone = "bad";
    title = "Gateway unreachable";
    detail = (
      <>
        Could not reach <span className="mono">{GATEWAY_URL}/status</span> ({error}). Start it with <code>pnpm dev:gateway</code>. Retrying every {POLL_MS / 1000}s; nothing here is live.
      </>
    );
  } else if (live === "placeholder") {
    title = "Agent not live: placeholder data";
    detail =
      s?.bootstrap === true
        ? "The gateway is up, but the risk agent has not pushed a real snapshot yet. Market, decision, treasury and pricing figures are placeholders."
        : "This gateway does not report agent liveness, so its figures cannot be shown as live.";
  } else if (live === "offline") {
    title = "Agent offline";
    detail = <>Last heartbeat {fmtAgo(s?.agentHeartbeatMs, now)}. Figures tagged Last known are the agent&apos;s last report, not live readings.</>;
  } else if (live === "live" && error) {
    title = "Last poll failed";
    detail = (
      <>
        {error}. Showing data fetched {fmtAgo(fetchedAtMs, now)}.
      </>
    );
  } else {
    return null;
  }
  return (
    <div className={`warning warning--${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <svg className="warning__sign" viewBox="0 0 26 23" aria-hidden="true">
        <path className="warning__tri" d="M13 2 24 21H2z" />
        <path className="warning__bang" d="M13 9v5" />
        <circle className="warning__dot" cx="13" cy="17.6" r="1.4" />
      </svg>
      <div className="warning__body">
        <p className="warning__title">{title}</p>
        <p className="warning__detail">{detail}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

function NavLink({ it, active, c, tab = false }: { it: NavItem; active: boolean; c: NavCount | undefined; tab?: boolean }) {
  const extra = countText(it, c);
  const name = extra ? `${it.label} · ${extra}` : it.label;
  const n = c?.urgent || c?.count || 0;
  const dot = c?.urgent || c?.flagTone === "danger" ? "urgent" : c?.flag ? "signal" : c?.count ? "count" : "";
  if (tab) {
    const label = it.short ?? it.label;
    return (
      <a className="tabbar__item" href={viewHref(it.id)} aria-current={active ? "page" : undefined} aria-label={extra ? `${label} · ${extra}` : label}>
        <span className="tabbar__icon">
          <Icon name={it.icon} size={24} />
          {n ? <span className={`nav__badge tabbar__badge${c?.urgent ? " nav__badge--urgent" : ""}`}>{n}</span> : dot ? <span className={`nav__dot nav__dot--${dot}`} /> : null}
        </span>
        <span className="tabbar__label">{label}</span>
      </a>
    );
  }
  return (
    <a className="nav__item" href={viewHref(it.id)} aria-current={active ? "page" : undefined} aria-label={name} data-tip={name}>
      <span className="nav__icon">
        <Icon name={it.icon} />
        {dot && <span className={`nav__dot nav__dot--${dot}`} />}
      </span>
      <span className="nav__label">{it.label}</span>
      {c?.flag && <span className={`nav__flag${c.flagTone === "danger" ? " nav__flag--danger" : ""}`}>{c.flag}</span>}
      {n ? <span className={`nav__badge${c?.urgent ? " nav__badge--urgent" : ""}`}>{n}</span> : null}
    </a>
  );
}

function Sidebar({
  active,
  counts,
  wide,
  live,
  net,
  error,
  fetchedAtMs,
  now,
  refresh,
}: {
  active: ViewId;
  counts: NavCounts;
  wide: boolean | null;
  live: LiveState;
  net: ReturnType<typeof useStatus>["net"];
  error: string | null;
  fetchedAtMs: number | null;
  now: number | null;
  refresh: () => void;
}) {
  const [userCollapsed, setUserCollapsed] = useState(false);
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const sideRef = useRef<HTMLElement>(null);

  // Restore the remembered state before the first paint after hydration.
  useLayoutEffect(() => {
    try {
      setUserCollapsed(localStorage.getItem(SIDE_STORE_KEY) === "collapsed");
    } catch {
      // No storage: the sidebar simply starts open.
    }
  }, []);

  const forced = wide === false;
  const collapsed = userCollapsed || forced;

  const flip = useCallback(() => {
    if (forced) return;
    setUserCollapsed((c) => {
      try {
        localStorage.setItem(SIDE_STORE_KEY, c ? "open" : "collapsed");
      } catch {
        // Not remembered, still toggled.
      }
      return !c;
    });
  }, [forced]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;
      flip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flip]);

  useEffect(() => {
    if (!collapsed) setTip(null);
  }, [collapsed]);

  // Rail tooltips: one fixed element, because the scrolling nav would clip a tooltip of its own.
  const showTip = (target: EventTarget | null) => {
    const el = (target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
    if (!collapsed || !el || !el.dataset.tip || !sideRef.current) {
      setTip(null);
      return;
    }
    const box = el.getBoundingClientRect();
    setTip({ text: el.dataset.tip, top: Math.round(box.top + box.height / 2), left: Math.round(sideRef.current.getBoundingClientRect().right + 10) });
  };

  const gwState = live === "unreachable" ? "bad" : live === "loading" ? "idle" : error ? "warn" : "ok";
  const gwSub =
    live === "unreachable" ? `not reachable${error ? ` · ${error}` : ""}` : live === "loading" ? "checking" : error ? `last poll failed · ${error}` : `reachable · ${fmtAgo(fetchedAtMs, now)}`;
  const gwTip = `Gateway ${GATEWAY_URL.replace(/^https?:\/\//, "")} · ${gwSub}`;

  return (
    <>
      <aside
        ref={sideRef}
        className="side"
        id="side"
        aria-label="Console navigation"
        data-state={collapsed ? "collapsed" : "open"}
        suppressHydrationWarning
        onMouseOver={(e: MouseEvent) => showTip(e.target)}
        onMouseLeave={() => setTip(null)}
        onFocus={(e: FocusEvent) => showTip(e.target)}
        onBlur={() => setTip(null)}
      >
        <div className="side__top">
          <Link href="/" className="brand" aria-label="Parity, back to the home page" data-tip="Parity home">
            <Wordmark size={26} />
            <span className="brand__doc">Desk</span>
          </Link>
          <button
            type="button"
            className="side__toggle"
            onClick={flip}
            hidden={forced}
            aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
            aria-expanded={!collapsed}
            title={`${collapsed ? "Expand" : "Collapse"}  [`}
            data-tip={`${collapsed ? "Expand" : "Collapse"} the sidebar  [`}
          >
            <Icon name="panel-close" className="ico--close" />
            <Icon name="panel-open" className="ico--open" />
          </button>
        </div>

        <nav className="nav" aria-label="Views" onScroll={() => setTip(null)}>
          {NAV_GROUPS.map((g) => (
            <div className="nav__group" key={g.label}>
              <p className="nav__heading">
                <span className="nav__heading-t">{g.label}</span>
                <span className="nav__rule" aria-hidden="true" />
              </p>
              <ul>
                {g.items.map((it) => (
                  <li key={it.id}>
                    <NavLink it={it} active={active === it.id} c={counts[it.id]} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="side__buy">
          <button type="button" className="side__buy-btn" onClick={openBuy} aria-label="Buy a live quote with HashPack" data-tip="Buy a live quote with HashPack">
            <Icon name="wallet" />
            <span className="side__buy-t">
              Buy a live quote
              <small>Pay with HashPack · USDC</small>
            </span>
          </button>
        </div>

        <div className="side__foot">
          <div className="side__status" role="status" aria-label="Network and data">
            <NetworkChip live={live} net={net} />
          </div>
          <div className="side__person">
            <span className={`person__icon${gwState === "bad" ? " person__icon--bad" : gwState === "ok" ? "" : " person__icon--off"}`} data-tip={gwTip}>
              <Icon name="gateway" />
              <span className={`nav__dot nav__dot--${gwState === "ok" ? "ok" : gwState === "bad" ? "urgent" : "signal"}`} />
            </span>
            <span className="person__body">
              <span className="person__name">Gateway</span>
              <span className="person__sub">{gwSub}</span>
            </span>
            <button type="button" className="person__act" onClick={refresh} aria-label="Check the gateway now" data-tip="Check the gateway now">
              <Icon name="retry" />
              <span className="person__act-t">Retry</span>
            </button>
          </div>
        </div>
      </aside>
      <div className={`tip${tip ? " is-on" : ""}`} role="tooltip" style={tip ? { top: tip.top, left: tip.left } : undefined}>
        {tip?.text}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Phone tab bar
// ---------------------------------------------------------------------------

const TODAY_ITEM: NavItem = { id: "today", label: "Today", about: "", icon: "today" };
const MORE_ITEM: NavItem = { id: "more", label: "More", about: "", icon: "more" };

function TabBar({ active, counts }: { active: ViewId; counts: NavCounts }) {
  // More stands for the views it lists: their urgent count, or a dot when one of them has a flag.
  const moreUrgent = MORE_IDS.reduce((n, v) => n + (counts[v]?.urgent ?? 0), 0);
  const moreFlag = MORE_IDS.some((v) => counts[v]?.flag);
  const moreDanger = MORE_IDS.some((v) => counts[v]?.flagTone === "danger");
  const moreCount: NavCount = { urgent: moreUrgent, flag: moreFlag ? "news" : undefined, flagTone: moreDanger ? "danger" : "signal" };
  return (
    <nav className="tabbar" aria-label="Views">
      {TAB_IDS.map((id) => {
        const it = id === "today" ? TODAY_ITEM : id === "more" ? MORE_ITEM : NAV_ITEMS.find((i) => i.id === id)!;
        const isActive = id === active || (id === "more" && !TAB_IDS.includes(active));
        return <NavLink key={id} it={it} active={isActive} c={id === "more" ? moreCount : counts[id]} tab />;
      })}
    </nav>
  );
}
