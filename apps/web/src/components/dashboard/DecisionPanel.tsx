"use client";

import { RangeEvChart, type RangePoint } from "../charts";
import { hashscan, type NetworkInfo } from "@/lib/config";
import type { LooseStatus } from "@/lib/types";
import { NA, arr, fmtAgo, fmtBps, fmtNum, fmtPct, fmtSignedPct, fmtSignedUsd, fmtUsd, humanize, num, str } from "./fmt";
import { ExecutionsPanel } from "./OpsPanels";
import { Callout, Cell, Cells, CopyButton, Empty, ExtLink, Spec, Status, Sub, TableWrap, Tag, VHead, type PanelProps } from "./shared";

export const GUARDRAIL_LABEL: Record<string, string> = {
  ENS_MANDATE_ACTIVE: "ENS mandate and kill switch",
  POOL_ALLOWLIST: "Pool allowlist",
  NOTIONAL_CAP: "Notional cap",
  LTV_CAP: "LTV cap",
  SLIPPAGE_CEILING: "Slippage cap",
  QUANT_AGREEMENT: "Quant agreement",
  POSITIVE_EV_GATE: "Positive-EV gate",
  TREASURY_SURVIVAL: "Treasury survival",
};

export function sourceLabel(src: unknown): string {
  if (src === "LLM_STRATEGIST") return "LLM strategist";
  if (src === "QUANT_ONLY_CONSERVATION") return "Quant kernel (LLM off)";
  return str(src) ? humanize(src) : "Unknown";
}

type Decision = NonNullable<LooseStatus["latestDecision"]>;

/** The verdict line: the action, approved or vetoed, and the count of checks passed. */
export function Verdict({ d }: { d: Decision }) {
  const checks = arr(d.checks);
  const passed = checks.filter((c) => c?.passed === true).length;
  const approved = d.approved;
  const cls = approved === true ? "verdict--pass" : approved === false ? "verdict--fail" : "verdict--none";
  return (
    <p className={`verdict ${cls}`}>
      <span className={`mk ${approved === true ? "mk--ok" : approved === false ? "mk--bad" : "mk--idle"}`} aria-hidden="true" />
      <span className="verdict__action">{str(d.finalAction) ? humanize(d.finalAction) : NA}</span>
      <span className="verdict__word">{approved === true ? "approved by the kernel" : approved === false ? "vetoed by the kernel" : "verdict not reported"}</span>
      <span className="verdict__count">{checks.length ? `${passed} of ${checks.length} checks passed` : "checks n/a"}</span>
    </p>
  );
}

/** The guardrails as a table, numbered, in the order the kernel runs them (Glint's `.checks`). */
export function ChecksTable({ d, caption = "In the order the kernel runs them" }: { d: Decision; caption?: string }) {
  const checks = arr(d.checks);
  if (checks.length === 0) return <Empty>No guardrail checks reported.</Empty>;
  return (
    <div className="table-wrap">
      <table className="checks">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">No.</th>
            <th scope="col">Check</th>
            <th scope="col" className="num">
              Result
            </th>
          </tr>
        </thead>
        <tbody>
          {checks.map((c, i) => {
            const r = c?.passed === true ? "pass" : c?.passed === false ? "fail" : "none";
            return (
              <tr key={`${c?.name}-${i}`} className={`checks__row checks__row--${r}`}>
                <td className="checks__n">{String(i + 1).padStart(2, "0")}</td>
                <th scope="row">
                  {GUARDRAIL_LABEL[String(c?.name)] ?? humanize(c?.name)}
                  <code>{str(c?.name) ?? NA}</code>
                  {str(c?.detail) && <span className="checks__detail">{c?.detail}</span>}
                </th>
                <td className="num">
                  <span className={`result result--${r}`}>
                    <span className={`mk mk--${r === "pass" ? "ok" : r === "fail" ? "bad" : "idle"}`} aria-hidden="true" />
                    {r === "pass" ? "Pass" : r === "fail" ? "Fail" : "Not run"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The decision proof hash, and where it is anchored on HCS when a decision topic exists. */
export function Proof({ d, net }: { d: Decision; net: NetworkInfo }) {
  const hash = str(d.decisionProofHash);
  const topic = net.topics.decision;
  return (
    <div className="proof">
      <div className="proof__row">
        <code className="proof__hash">{hash ?? NA}</code>
        <CopyButton value={hash} />
      </div>
      <p className="hint">
        SHA-256 of the decision, hashed by the kernel before anything executes
        {topic ? (
          <>
            {" "}
            and anchored to the HCS decision topic{" "}
            <ExtLink className="mono" href={hashscan.topic(net.hashscanBase, topic)}>
              {topic}
            </ExtLink>
            .
          </>
        ) : (
          <>. No decision topic is configured on the gateway, so there is no HashScan link yet.</>
        )}
      </p>
    </div>
  );
}

/** The latest decision on the black phosphor plate, as the HCS message would carry it. */
export function DecisionReadout({ d, now }: { d: Decision; now: number | null }) {
  const q = d.quote;
  const checks = arr(d.checks);
  const passed = checks.filter((c) => c?.passed === true).length;
  return (
    <div className="readout readout--decision" aria-label="Latest decision, as anchored">
      <p className="l2">PARITY · DECISION · {fmtAgo(d.evaluatedAtMs, now).toUpperCase()}</p>
      <p className="l4 readout__big">
        {str(d.finalAction) ?? NA} <span className="l3">{d.approved === true ? "APPROVED" : d.approved === false ? "VETOED" : "N/A"}</span>
      </p>
      <p className="l3">
        TOXICITY {fmtNum(q?.toxicityScore, 1)} · {str(q?.regime) ?? NA} · CHECKS {checks.length ? `${passed}/${checks.length}` : NA}
      </p>
      <p className="l3">
        EV {fmtSignedUsd(d.plan?.expectedNetEvUsd)} · FEE {fmtBps(q?.recommendedDynamicFeeBps, 0)} · SLIP {fmtBps(q?.maxSafeSlippageBps, 0)}
      </p>
      <p className="l1 readout__hash">{str(d.decisionProofHash) ?? "NO PROOF HASH"}</p>
    </div>
  );
}

export function DecisionPanel({ s, net, data, now }: PanelProps) {
  const d = s?.latestDecision;
  const plan = d?.plan;
  const points: RangePoint[] = arr(plan?.rangeCandidates).map((c) => ({
    halfWidthTicks: num(c?.halfWidthTicks),
    concentration: num(c?.concentration),
    probInRange24h: num(c?.probInRange24h),
    feeUsd: num(c?.feeUsd),
    lvrUsd: num(c?.lvrUsd),
    churnCostUsd: num(c?.churnCostUsd),
    netEvUsd: num(c?.netEvUsd),
  }));
  let best: number | null = null;
  let bestEv = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const ev = points[i].netEvUsd;
    if (ev !== null && ev > bestEv) {
      bestEv = ev;
      best = i;
    }
  }
  const lpEdge = num(plan?.lpEdgeDailyPct);
  const ev = num(plan?.expectedNetEvUsd);

  return (
    <>
      <VHead
        view="decisions"
        title={
          <>
            The kernel <em>decides</em>
          </>
        }
        data={data}
        meta={d ? <span>evaluated {fmtAgo(d.evaluatedAtMs, now)}</span> : undefined}
        lede="An LLM or the quant engine proposes an action. Eight deterministic checks decide, and the verdict is hashed and anchored to HCS before anything executes."
      />

      {!d ? (
        <Empty>No decision reported yet. The first one arrives after the agent&apos;s first cycle.</Empty>
      ) : (
        <>
          <Verdict d={d} />
          <p className="tagrow">
            {d.overriddenFromProposal === true ? <Tag tone="warn">Overrode proposal</Tag> : d.overriddenFromProposal === false ? <Tag>Proposal kept</Tag> : null}
            <Tag tone="info">{sourceLabel(d.proposalSource)}</Tag>
          </p>
          {str(d.overrideReason) && (
            <Callout tone="warn">
              <b>Kernel override.</b> {d.overrideReason}
            </Callout>
          )}

          <div className="split">
            <DecisionReadout d={d} now={now} />
            <Spec
              rows={[
                [<>Proposal <span className="muted">· {sourceLabel(d.proposalSource)}</span></>, str(d.proposalRationale) ?? <span className="muted">No rationale reported.</span>],
                [<>Plan <span className="muted">· quant kernel</span></>, str(plan?.rationale) ?? <span className="muted">No plan rationale reported.</span>],
              ]}
            />
          </div>

          <Sub id="checks" meta={(() => {
            const checks = arr(d.checks);
            return checks.length ? `${checks.filter((c) => c?.passed === true).length}/${checks.length} passed` : NA;
          })()}>
            Guardrails
          </Sub>
          <ChecksTable d={d} />

          <Sub>Decision proof</Sub>
          <Proof d={d} net={net} />

          <Sub>The plan</Sub>
          <Cells className="cells--3">
            <Cell title="Target range">
              <p className="cell__figure mono">
                [{num(plan?.tickLower) ?? NA}, {num(plan?.tickUpper) ?? NA}]
              </p>
              <p className="cell__note">ticks · {humanize(plan?.recommendedAction)}</p>
            </Cell>
            <Cell title="Expected net EV">
              <p className={`cell__figure mono${ev !== null && ev < 0 ? " neg" : ""}`}>{fmtSignedUsd(ev)}</p>
              <p className="cell__note">24h, after friction and LVR</p>
            </Cell>
            <Cell title="LP edge">
              <p className={`cell__figure mono${lpEdge !== null && lpEdge < 0 ? " neg" : lpEdge !== null ? " pos" : ""}`}>{lpEdge === null ? NA : `${fmtSignedPct(lpEdge, 3)}/d`}</p>
              <p className="cell__note">{lpEdge === null ? "fee yield − σ²/8" : lpEdge < 0 ? "fee yield < σ²/8, so stay out" : "fee yield − σ²/8 > 0"}</p>
            </Cell>
          </Cells>
          <Spec
            rows={[
              ["Fee 24h", <span className="mono" key="f">{fmtUsd(plan?.projected24hFeeUsd)}</span>],
              ["LVR 24h", <span className="mono" key="l">{fmtUsd(plan?.estimatedLvrUsd)}</span>],
              ["Friction", <span className="mono" key="x">{fmtUsd(plan?.estimatedFrictionUsd)}</span>],
              ["Hedge Δ", <span className="mono" key="h">{fmtSignedUsd(plan?.hedgeDeltaUsd)}</span>],
              ["Projected LTV", <span className="mono" key="t">{fmtBps(d.projectedLtvBps, 0)}</span>],
            ]}
          />

          <Sub meta="Milionis et al.: LVR ∝ σ²/8 × concentration">Range candidates · 24h net EV</Sub>
          <RangeEvChart points={points} bestIndex={best} />
          {points.length > 0 && (
            <TableWrap caption="Range candidates">
              <table className="ledger ledger--num">
                <thead>
                  <tr>
                    <th scope="col">Half-width</th>
                    <th scope="col" className="num">Conc.</th>
                    <th scope="col" className="num">P(in range)</th>
                    <th scope="col" className="num">Fee</th>
                    <th scope="col" className="num">LVR</th>
                    <th scope="col" className="num">Churn</th>
                    <th scope="col" className="num">Net EV</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((p, i) => (
                    <tr key={i} className={i === best ? "is-best" : ""}>
                      <th scope="row" className="mono">
                        ±{p.halfWidthTicks ?? "?"} {i === best && <Tag tone="signal">best</Tag>}
                      </th>
                      <td className="num mono">{fmtNum(p.concentration, 1)}×</td>
                      <td className="num mono">{p.probInRange24h === null ? NA : fmtPct(p.probInRange24h * 100, 1)}</td>
                      <td className="num mono">{fmtUsd(p.feeUsd)}</td>
                      <td className="num mono">{fmtUsd(p.lvrUsd)}</td>
                      <td className="num mono">{fmtUsd(p.churnCostUsd)}</td>
                      <td className={`num mono ${(p.netEvUsd ?? 0) < 0 ? "neg" : ""}`}>{fmtSignedUsd(p.netEvUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
        </>
      )}

      <ExecutionsPanel s={s} net={net} data={data} now={now} />
    </>
  );
}

/** "Hold, approved" in a mark and a word, for overview cells and the phone. */
export function VerdictStatus({ d }: { d: Decision | null | undefined }) {
  if (!d) return <span className="tag tag--off">No verdict</span>;
  const a = d.approved;
  return (
    <Status mark={a === true ? "ok" : a === false ? "bad" : "idle"}>
      {str(d.finalAction) ? humanize(d.finalAction) : NA}, {a === true ? "approved" : a === false ? "vetoed" : "not reported"}
    </Status>
  );
}
