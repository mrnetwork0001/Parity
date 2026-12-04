"use client";

import type { ReactNode } from "react";
import type { LiveState } from "@/lib/config";
import { ToxicityGauge } from "../charts";
import { VerdictStatus, sourceLabel } from "./DecisionPanel";
import { NA, arr, fmtAgo, fmtNum, fmtPct, fmtPrice, fmtSignedBps, fmtSignedUsd, fmtTime, fmtUsd, humanize, num, plural, str } from "./fmt";
import { marketPrices } from "./MarketPanel";
import { MandateStatus, hookState, mandateState } from "./OpsPanels";
import { Cell, Cells, Line, Status, regimeMark, modeMark, type PanelProps } from "./shared";

/** The overview's large title (one accent word) and its one line, from the desk's state. */
export function headline(s: PanelProps["s"], live: LiveState, now: number | null): { title: ReactNode; lede: string } {
  const d = s?.latestDecision;
  const regime = str(d?.quote?.regime);
  const checks = arr(d?.checks);
  const passed = checks.filter((c) => c?.passed === true).length;
  if (live === "loading") return { title: <>Connecting to the <em>gateway</em>.</>, lede: "Reading the desk's state." };
  if (live === "unreachable")
    return { title: <>The gateway is <em>not reachable</em>.</>, lede: "Start it with pnpm dev:gateway. Nothing on this page is live until it answers." };
  if (live === "placeholder")
    return { title: <>Waiting for the agent&apos;s <em>first</em> cycle.</>, lede: "The gateway is up, but the risk agent has not pushed a real snapshot yet. Agent figures read n/a until it does." };
  const m = mandateState(s);
  if (m === "revoked" || m === "inactive" || d?.finalAction === "PAUSE_ON_MANDATE")
    return { title: <>The desk is <em>paused</em> by its mandate.</>, lede: m === "revoked" ? "The ENS mandate was revoked: the kill switch is on and every action becomes a pause." : "The ENS mandate is not active, so the kernel's first check fails and the desk holds still." };
  if (live === "offline")
    return { title: <>The agent is <em>offline</em>.</>, lede: `Last heartbeat ${fmtAgo(s?.agentHeartbeatMs, now)}. The figures are its last report, not live readings.` };
  if (regime === "TOXIC")
    return { title: <>Flow is <em>toxic</em>. The desk is defending.</>, lede: `Toxicity ${fmtNum(d?.quote?.toxicityScore, 1)} of 100. The hook fee is ${fmtNum(d?.quote?.recommendedDynamicFeeBps, 0)} bps and safe slippage is capped at ${fmtNum(d?.quote?.maxSafeSlippageBps, 0)} bps.` };
  const action = str(d?.finalAction) ? humanize(d?.finalAction).toLowerCase() : null;
  return {
    title: regime ? (
      <>
        Flow is <em>{humanize(regime).toLowerCase()}</em>.{action ? ` The desk says ${action}.` : ""}
      </>
    ) : (
      <>
        The desk is <em>live</em>.
      </>
    ),
    lede: d
      ? `${d.approved === true ? "Approved" : d.approved === false ? "Vetoed" : "Verdict"} by the kernel ${fmtAgo(d.evaluatedAtMs, now)}, ${checks.length ? `${passed} of ${checks.length} checks passed` : "no checks reported"}. Proposed by the ${(() => { const l = sourceLabel(d.proposalSource); return l.charAt(0).toLowerCase() + l.slice(1); })()}.`
      : "No decision reported yet.",
  };
}

export function Overview({ s, now, live }: PanelProps & { live: LiveState }) {
  const head = headline(s, live, now);
  const q = s?.latestDecision?.quote;
  const d = s?.latestDecision;
  const { pool, ref, skew } = marketPrices(s);
  const regime = str(q?.regime);
  const score = num(q?.toxicityScore);
  const t = s?.treasury;
  const tr = s?.trackRecord;
  const e = s?.economics;
  const netPnl = num(e?.netProfitUsd);
  const checks = arr(d?.checks);
  const passed = checks.filter((c) => c?.passed === true).length;
  const openClearances = arr(s?.clearances).filter((c) => c?.status === "OPEN").length;
  const hook = hookState(s);
  const scoreById = new Map(arr(s?.scores).map((sc) => [String(sc?.predictionId), sc]));
  const forecasts = arr(s?.predictions)
    .filter(Boolean)
    .slice()
    .sort((a, b) => (num(b?.issuedAtMs) ?? 0) - (num(a?.issuedAtMs) ?? 0))
    .slice(0, 4);
  const quiet = (text: string) => <span className="muted">{text}</span>;

  return (
    <>
      <header className="vhead vhead--overview">
        <p className="eyebrow">
          <b>01</b>
          <i aria-hidden="true">·</i>Desk<i aria-hidden="true">·</i>
          {str(s?.snapshot?.pair) ?? "HBAR-USDC"} on SaucerSwap V2
        </p>
        <h1 className="vhead__title vhead__title--lg" id="overview-title">
          {head.title}
        </h1>
        <p className="vhead__lede">{head.lede}</p>
      </header>

      <Cells>
        <Cell title="Price" to="market">
          <p className="cell__figure mono">{fmtPrice(pool)}</p>
          <p className="cell__note">
            SaucerSwap V2 mid · reference <span className="mono">{fmtPrice(ref)}</span> · skew <span className="mono">{fmtSignedBps(skew)}</span>
          </p>
        </Cell>
        <Cell title="Toxicity" to="market">
          <p className="cell__figure mono">
            {score === null ? NA : fmtNum(score, 1)}
            <span className="muted"> / 100</span>
          </p>
          <ToxicityGauge score={score} regime={regime} />
          <p className="cell__note">{regime ? <Status mark={regimeMark(regime)}>{humanize(regime)}</Status> : <span className="tag tag--off">Regime n/a</span>}</p>
        </Cell>
        <Cell title="Latest verdict" to="decisions">
          <p className="cell__figure">
            <VerdictStatus d={d} />
          </p>
          <p className="cell__note">
            {d ? (
              <>
                {checks.length ? `${passed} of ${checks.length} checks passed` : "checks n/a"} · {fmtAgo(d.evaluatedAtMs, now)} · {sourceLabel(d.proposalSource)}
              </>
            ) : (
              "No decision reported yet."
            )}
          </p>
        </Cell>
        <Cell title="Treasury" href="#treasury">
          {t ? (
            <>
              <p className="cell__figure">
                <Status mark={modeMark(t.mode)}>{humanize(t.mode)}</Status>
              </p>
              <p className="cell__note">
                runway <span className="mono">{num(t.runwayDays) === null ? (t.runwayDays === null ? "∞" : NA) : `${fmtNum(t.runwayDays, 1)} d`}</span> · <span className="mono">{fmtUsd(t.totalUsd, 2)}</span> on hand
              </p>
            </>
          ) : (
            <>
              <p className="cell__figure">
                <span className="tag tag--off">n/a</span>
              </p>
              <p className="cell__note">Treasury not reported. It needs an operator account on the agent.</p>
            </>
          )}
        </Cell>
        <Cell title="Track record" to="track">
          <p className="cell__figure mono">
            {fmtNum(tr?.credibility, 0)}
            <span className="muted"> credibility</span>
          </p>
          <p className="cell__note">
            hit rate <span className="mono">{fmtPct(tr?.hitRatePct, 1)}</span> against <span className="mono">{fmtPct(tr?.targetCoveragePct ?? 80, 0)}</span> · {num(tr?.pending) === null ? "pending n/a" : `${fmtNum(tr?.pending, 0)} pending`}
          </p>
        </Cell>
        <Cell title="Revenue" to="economics">
          <p className={`cell__figure mono${netPnl === null ? "" : netPnl > 0 ? " pos" : netPnl < 0 ? " neg" : ""}`}>
            {fmtSignedUsd(netPnl)}
            <span className="muted"> net</span>
          </p>
          <p className="cell__note">
            revenue <span className="mono">{fmtUsd(e?.totalRevenueUsd)}</span> · cost <span className="mono">{fmtUsd(e?.totalCostUsd)}</span> · {num(e?.uniqueExternalPayers) === null ? "payers n/a" : plural(num(e?.uniqueExternalPayers) ?? 0, "external payer")}
          </p>
        </Cell>

        <Cell title="Proof and controls" full className="cell--lines">
          <ul className="lines lines--2">
            <Line to="identity" k="ENS mandate" v={<MandateStatus s={s} />} />
            <Line to="guarantees" k="Guarantees" v={openClearances ? <span><span className="mono">{openClearances}</span> open</span> : quiet(`${fmtNum(s?.guarantees?.issued, 0)} issued, none open`)} />
            <Line to="hook" k="Uniswap hook" v={hook ? <Status mark={hook.mark}>{hook.word}</Status> : quiet("Not reported")} />
            <Line to="agent" k="Agent heartbeat" v={<span className="mono">{fmtAgo(s?.agentHeartbeatMs, now)}</span>} />
            <Line to="hcs" k="Decision proof" v={str(d?.decisionProofHash) ? <span className="mono">{String(d?.decisionProofHash).slice(0, 12)}…</span> : quiet(NA)} />
            <Line to="decisions" k="Executions" v={<span><span className="mono">{arr(s?.executions).length}</span> recorded</span>} />
          </ul>
        </Cell>

        <Cell title="Newest forecasts" to="track" full>
          {forecasts.length === 0 ? (
            <p className="cell__note">No forecasts published yet.</p>
          ) : (
            <ol className="minifeed">
              {forecasts.map((p, i) => {
                const sc = scoreById.get(String(p?.id));
                return (
                  <li key={str(p?.id) ?? i}>
                    <span className="minifeed__who">
                      {!sc ? <Status mark="idle" muted>Pending</Status> : sc.hit ? <Status mark="ok">Hit</Status> : <Status mark="bad">Miss</Status>}
                    </span>
                    <span className="minifeed__text">
                      ±{fmtNum(p?.bandBps, 1)} bps band around <span className="mono">{fmtPrice(p?.referencePrice)}</span>, {humanize(p?.predictedRegime).toLowerCase()}
                    </span>
                    <span className="minifeed__px mono">{fmtTime(p?.issuedAtMs)}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </Cell>
      </Cells>
    </>
  );
}
