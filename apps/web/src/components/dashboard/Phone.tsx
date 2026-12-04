"use client";

/**
 * The phone-only screens (below 900 px): Today, which leads with exactly one action card chosen
 * by a priority ladder, and More, a list of rows carrying every link the sidebar and its footer had.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import { DOCS_URL, GATEWAY_URL, POLL_MS, type LiveState, type NetworkInfo } from "@/lib/config";
import { ChecksTable, Proof, Verdict } from "./DecisionPanel";
import { NetworkChip } from "./chips";
import { NA, arr, fmtAgo, fmtBps, fmtNum, fmtPct, fmtPrice, fmtSignedBps, humanize, num, str } from "./fmt";
import { Icon, type IconName } from "./icons";
import { marketPrices } from "./MarketPanel";
import { NAV_GROUPS, MORE_IDS, countText, viewHref, type NavCounts } from "./nav";
import { mandateState } from "./OpsPanels";
import { Mark } from "../brand/Mark";
import { Status, regimeMark, type PanelProps } from "./shared";

type Tone = "act" | "danger" | "done" | "quiet" | "warn";

interface Btn {
  label: string;
  href?: string;
  external?: boolean;
  onClick?: () => void;
}

interface ActionCard {
  tone: Tone;
  kicker: string;
  title: ReactNode;
  body: ReactNode;
  /** One sentence for the header. */
  status: string;
  primary?: Btn;
  secondary?: Btn;
}

/**
 * The priority ladder. The first rung that applies wins:
 * gateway unreachable → agent has not run its first cycle → agent offline → mandate paused →
 * toxic flow → all clear.
 */
export function todayCard(s: PanelProps["s"], live: LiveState, now: number | null, error: string | null, refresh: () => void): ActionCard {
  const d = s?.latestDecision;
  const q = d?.quote;
  if (live === "loading")
    return { tone: "quiet", kicker: "Gateway", title: "Connecting to the gateway", body: `Reading ${GATEWAY_URL}/status.`, status: "Reading the desk's state." };
  if (live === "unreachable")
    return {
      tone: "danger",
      kicker: "Gateway unreachable",
      title: "Start the gateway",
      body: (
        <>
          Nothing answers at <span className="mono">{GATEWAY_URL}</span>
          {error ? <> ({error})</> : null}. From the repository root, run:
          <code className="act__cmd">pnpm dev:gateway</code>
          This page retries every {POLL_MS / 1000}s.
        </>
      ),
      status: "The desk cannot be read right now.",
      primary: { label: "Try again", onClick: refresh },
      secondary: { label: "Read the docs", href: DOCS_URL },
    };
  if (live === "placeholder")
    return {
      tone: "quiet",
      kicker: "Agent",
      title: "Waiting for the agent's first cycle",
      body:
        s?.bootstrap === true
          ? "The gateway is up, but the risk agent has not pushed a real snapshot yet. Market, decision, treasury and pricing figures read n/a until it does."
          : "This gateway does not report whether the agent is alive, so its figures cannot be shown as live.",
      status: "Nothing is live yet.",
      primary: { label: "Open agent status", href: viewHref("agent") },
    };
  if (live === "offline")
    return {
      tone: "warn",
      kicker: "Agent offline",
      title: "The agent stopped reporting",
      body: `Last heartbeat ${fmtAgo(s?.agentHeartbeatMs, now)}. Every figure is the agent's last report, not a live reading.`,
      status: "The figures are last known, not live.",
      primary: { label: "Open agent status", href: viewHref("agent") },
    };
  const m = mandateState(s);
  if (m === "revoked" || m === "inactive" || d?.finalAction === "PAUSE_ON_MANDATE")
    return {
      tone: "danger",
      kicker: m === "revoked" ? "Kill switch" : "ENS mandate",
      title: "Desk paused by its ENS mandate",
      body:
        m === "revoked"
          ? "The mandate was revoked in ENS. The kernel's first check fails, so every action becomes a pause until the record is restored."
          : "The mandate in ENS is not active. The kernel's first check fails, so the desk holds still and trades nothing.",
      status: "The desk is paused.",
      primary: { label: "Open the mandate", href: viewHref("identity") },
      secondary: { label: "See the verdict", href: viewHref("decisions") },
    };
  if (q?.regime === "TOXIC")
    return {
      tone: "act",
      kicker: `Toxicity ${fmtNum(q?.toxicityScore, 1)} / 100`,
      title: "Flow is toxic: the desk is defending",
      body: (
        <>
          Order flow looks informed. The hook fee is <span className="mono">{fmtBps(q?.recommendedDynamicFeeBps, 0)}</span> and safe slippage is capped at <span className="mono">{fmtBps(q?.maxSafeSlippageBps, 0)}</span>, in{" "}
          <span className="mono">{num(q?.recommendedSplitCount) === null ? NA : fmtNum(q?.recommendedSplitCount, 0)}</span> clips.
        </>
      ),
      status: "Flow is toxic.",
      primary: { label: "Open the market", href: viewHref("market") },
      secondary: { label: "See the verdict", href: viewHref("decisions") },
    };
  const checks = arr(d?.checks);
  const passed = checks.filter((c) => c?.passed === true).length;
  return {
    tone: "done",
    kicker: "All clear",
    title: "Desk is live",
    body: d ? (
      <>
        Latest verdict: <b>{str(d.finalAction) ? humanize(d.finalAction) : NA}</b>, {d.approved === true ? "approved" : d.approved === false ? "vetoed" : "not reported"}
        {checks.length ? `, ${passed} of ${checks.length} checks passed` : ""}, {fmtAgo(d.evaluatedAtMs, now)}. Flow is {humanize(q?.regime).toLowerCase()}.
      </>
    ) : (
      "No decision reported yet."
    ),
    status: "Nothing needs you right now.",
    secondary: { label: "Open decisions", href: viewHref("decisions") },
  };
}

function CardButton({ b, kind }: { b: Btn; kind: "solid" | "outline" }) {
  const cls = `pill pill--${kind}`;
  if (b.onClick)
    return (
      <button type="button" className={cls} onClick={b.onClick}>
        {b.label}
      </button>
    );
  if (b.href?.startsWith("/"))
    return (
      <Link className={cls} href={b.href}>
        {b.label}
      </Link>
    );
  return (
    <a className={cls} href={b.href} {...(b.external ? { target: "_blank", rel: "noreferrer noopener" } : {})}>
      {b.label}
    </a>
  );
}

function greeting(now: number): string {
  const h = new Date(now).getHours();
  return h >= 5 && h < 12 ? "Good morning" : h >= 12 && h < 18 ? "Good afternoon" : "Good evening";
}

export function Today({ s, net, now, live, error, refresh }: PanelProps & { live: LiveState; error: string | null; refresh: () => void }) {
  const card = todayCard(s, live, now, error, refresh);
  const d = s?.latestDecision;
  const ens = str(s?.mandate?.ensName);
  const { pool, ref, skew } = marketPrices(s);
  const regime = str(d?.quote?.regime);
  const tr = s?.trackRecord;
  const buttons = card.primary || card.secondary;
  const showData = live !== "unreachable" && live !== "loading";

  return (
    <>
      <header className="home__head">
        <div className="home__hello">
          <p className="eyebrow">{now ? new Date(now).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "Today"}</p>
          <h1 className="home__greet" id="today-title">
            {now ? greeting(now) : "Hello"}
            <span className="home__name">{ens && ens !== "unconfigured" ? ens : "Parity risk desk"}</span>
          </h1>
          <p className="home__status">{card.status}</p>
        </div>
        <span className="home__mark" aria-hidden="true">
          <Mark size={24} />
        </span>
      </header>

      <section className={`act act--${card.tone}`} aria-labelledby="act-title">
        <p className="eyebrow act__kicker">{card.kicker}</p>
        <h2 className="act__title" id="act-title">
          {card.title}
        </h2>
        <div className="act__body">{card.body}</div>
        {buttons && (
          <div className="act__btns">
            {card.primary && <CardButton b={card.primary} kind="solid" />}
            {card.secondary && <CardButton b={card.secondary} kind="outline" />}
          </div>
        )}
      </section>

      {showData && d && (
        <section className="home__block" aria-labelledby="home-decision">
          <h2 className="sub" id="home-decision">
            <span>Latest decision</span>
            <a className="sub__meta home__all" href={viewHref("decisions")}>
              See all
            </a>
          </h2>
          <Verdict d={d} />
          <ChecksTable d={d} caption="The 8 kernel checks" />
          <h2 className="sub sub--gap">
            <span>Proof</span>
          </h2>
          <Proof d={d} net={net} />
        </section>
      )}

      {showData && (
        <div className="home__cards">
          {pool !== null && (
            <a className="home-card" href={viewHref("market")}>
              <span className="eyebrow">Price</span>
              <span className="home-card__figure mono">{fmtPrice(pool)}</span>
              <span className="home-card__lines">
                <span>
                  reference <span className="mono">{fmtPrice(ref)}</span> · skew <span className="mono">{fmtSignedBps(skew)}</span>
                </span>
                {regime && (
                  <span>
                    <Status mark={regimeMark(regime)}>{humanize(regime)}</Status> · toxicity <span className="mono">{fmtNum(d?.quote?.toxicityScore, 1)}</span>
                  </span>
                )}
              </span>
            </a>
          )}
          {num(tr?.scored) ? (
            <a className="home-card" href={viewHref("track")}>
              <span className="eyebrow">Track record</span>
              <span className="home-card__figure mono">{fmtPct(tr?.hitRatePct, 1)}</span>
              <span className="home-card__lines">
                <span>
                  hit rate against {fmtPct(tr?.targetCoveragePct ?? 80, 0)} · credibility <span className="mono">{fmtNum(tr?.credibility, 0)}</span>
                </span>
                <span>{fmtNum(tr?.pending, 0)} forecasts pending</span>
              </span>
            </a>
          ) : null}
        </div>
      )}
    </>
  );
}

function Row({ href, icon, title, sub, badge, external = false, off = false }: { href: string; icon: IconName; title: ReactNode; sub: ReactNode; badge?: ReactNode; external?: boolean; off?: boolean }) {
  const inner = (
    <>
      <span className="row__icon">
        <Icon name={icon} />
      </span>
      <span className="row__body">
        <span className="row__title">
          {title}
          {badge}
        </span>
        <span className="row__sub">{sub}</span>
      </span>
      <Icon name={external ? "external" : "chevron"} className="row__chev" />
    </>
  );
  if (href.startsWith("/"))
    return (
      <Link className="row" href={href} data-off={off || undefined}>
        {inner}
      </Link>
    );
  return (
    <a className="row" href={href} data-off={off || undefined} {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}>
      {inner}
    </a>
  );
}

export function More({ s, net, now, live, error, counts, fetchedAtMs }: PanelProps & { live: LiveState; error: string | null; counts: NavCounts; fetchedAtMs: number | null }) {
  const ens = str(s?.mandate?.ensName);
  const operator = str(s?.operatorAccountId) ?? str(s?.mandate?.hederaAccountId);
  return (
    <>
      <header className="vhead">
        <p className="eyebrow">
          <b>00</b>
          <i aria-hidden="true">·</i>Console
        </p>
        <div className="vhead__row">
          <h1 className="vhead__title" id="more-title">
            More
          </h1>
        </div>
      </header>

      <ul className="rows">
        <li>
          <Row
            href={viewHref("identity")}
            icon="identity"
            title={ens && ens !== "unconfigured" ? <span className="mono">{ens}</span> : "Parity risk desk"}
            sub={
              <>
                {operator ? <>operator <span className="mono">{operator}</span> · </> : null}
                {net.label}
              </>
            }
            off={live !== "live"}
          />
        </li>
      </ul>

      {NAV_GROUPS.map((g) => {
        const items = g.items.filter((i) => MORE_IDS.includes(i.id));
        if (!items.length) return null;
        return (
          <section className="list-group" key={g.label} aria-label={g.label}>
            <p className="nav__heading nav__heading--more">
              <span className="nav__heading-t">{g.label}</span>
              <span className="nav__rule" aria-hidden="true" />
            </p>
            <ul className="rows">
              {items.map((it) => {
                const c = counts[it.id];
                const n = c?.urgent || c?.count || 0;
                const extra = countText(it, c);
                return (
                  <li key={it.id}>
                    <Row
                      href={viewHref(it.id)}
                      icon={it.icon}
                      title={it.label}
                      sub={it.about}
                      badge={
                        n ? (
                          <span className={`nav__badge${c?.urgent ? " nav__badge--urgent" : ""}`} aria-label={extra}>
                            {n}
                          </span>
                        ) : c?.flag ? (
                          <span className={`nav__flag${c.flagTone === "danger" ? " nav__flag--danger" : ""}`}>{c.flag}</span>
                        ) : undefined
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <section className="list-group" aria-label="Links">
        <p className="nav__heading nav__heading--more">
          <span className="nav__heading-t">Links</span>
          <span className="nav__rule" aria-hidden="true" />
        </p>
        <ul className="rows">
          <li>
            <Row href="/" icon="home" title="Home" sub="What Parity is and how the desk works" />
          </li>
          <li>
            <Row href={DOCS_URL} icon="docs" title="Docs" sub="The API, the kernel's checks and how to run the desk" />
          </li>
          <li>
            <Row href={`${GATEWAY_URL}/ucp.json`} icon="card" title="Agent card" sub="The machine-readable card with live x402 prices" external />
          </li>
        </ul>
      </section>

      <div className="more__foot" role="status" aria-label="Connection and data">
        <p className="more__chips">
          <NetworkChip live={live} net={net} />
        </p>
        <p>
          Gateway <span className="mono">{GATEWAY_URL.replace(/^https?:\/\//, "")}</span>{" "}
          {live === "unreachable" ? <>not reachable{error ? ` (${error})` : ""}</> : live === "loading" ? "checking" : <>reachable · updated {fmtAgo(fetchedAtMs, now)}</>}
        </p>
        <p>Polling every {POLL_MS / 1000}s. Values that are not live read n/a.</p>
      </div>
    </>
  );
}
