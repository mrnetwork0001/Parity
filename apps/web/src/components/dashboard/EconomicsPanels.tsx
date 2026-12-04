"use client";

import { useState } from "react";
import { BarList, type BarRow } from "../charts";
import { GATEWAY_URL, hashscan } from "@/lib/config";
import { NA, arr, fmtAgo, fmtNum, fmtPct, fmtSignedUsd, fmtTime, fmtUsd, humanize, num, str } from "./fmt";
import { sourceLabel } from "./DecisionPanel";
import { AccountRef, Cell, Cells, Empty, ExtLink, Hint, ShowMore, Spec, Status, Sub, TableWrap, Tag, TxRef, VHead, modeMark, type DataState, type PanelProps } from "./shared";

/**
 * The Business view: unit economics, then the three sections the landing page links to
 * (#pricing, #treasury, #ledger).
 */
export function EconomicsView({ s, net, now, agentData, booksData }: Omit<PanelProps, "data"> & { agentData: DataState; booksData: DataState }) {
  const e = s?.economics;
  const netPnl = num(e?.netProfitUsd);
  const costs: BarRow[] = Object.entries(e?.costByCategory ?? {})
    .map(([k, v]) => ({ key: k, label: humanize(k), value: num(v), display: fmtUsd(v), color: "var(--series-2)" }))
    .filter((r) => r.value !== null)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const rv: BarRow[] = [
    { key: "x402", label: "External x402 revenue", value: num(e?.externalX402RevenueUsd), display: fmtUsd(e?.externalX402RevenueUsd), color: "var(--series-1)" },
    { key: "lp", label: "LP yield", value: num(e?.lpYieldRevenueUsd), display: fmtUsd(e?.lpYieldRevenueUsd), color: "var(--series-1)" },
    { key: "cost", label: "Total cost", value: num(e?.totalCostUsd), display: fmtUsd(e?.totalCostUsd), color: "var(--series-2)" },
  ];

  return (
    <>
      <VHead
        view="economics"
        title={
          <>
            A desk that <em>pays</em> its way
          </>
        }
        data={booksData}
        meta={
          net.topics.pnl ? (
            <ExtLink className="mono" href={hashscan.topic(net.hashscanBase, net.topics.pnl)}>
              P&amp;L topic {net.topics.pnl}
            </ExtLink>
          ) : (
            <span className="tag tag--off">No P&amp;L topic</span>
          )
        }
        lede="Every fee earned and every cost paid goes into a ledger anchored to HCS. Prices follow risk, survival and the track record; the treasury decides how much the desk may spend."
      />
      <nav className="jump" aria-label="Sections">
        <a href="#pricing">Pricing</a>
        <a href="#treasury">Treasury</a>
        <a href="#ledger">Ledger</a>
      </nav>

      <Cells className="cells--4">
        <Cell title="Net P&L">
          <p className={`cell__figure mono${netPnl === null ? "" : netPnl > 0 ? " pos" : netPnl < 0 ? " neg" : ""}`}>{fmtSignedUsd(netPnl)}</p>
          <p className="cell__note">margin {fmtPct(e?.operatingMarginPct, 1)}</p>
        </Cell>
        <Cell title="Total revenue">
          <p className="cell__figure mono">{fmtUsd(e?.totalRevenueUsd)}</p>
          <p className="cell__note">external x402 {fmtUsd(e?.externalX402RevenueUsd)}</p>
        </Cell>
        <Cell title="Total cost">
          <p className="cell__figure mono">{fmtUsd(e?.totalCostUsd)}</p>
          <p className="cell__note">on-chain {fmtUsd(e?.onChainCostUsd)}</p>
        </Cell>
        <Cell title="External payers">
          <p className="cell__figure mono">{fmtNum(e?.uniqueExternalPayers, 0)}</p>
          <p className="cell__note">unique paying accounts</p>
        </Cell>
      </Cells>
      <Hint>
        <b>Builder exclusion.</b> {fmtUsd(e?.excludedBuilderRevenueUsd)} paid from the builder&apos;s own wallets is left out of revenue, so paying the agent from its own side cannot inflate its P&amp;L. {fmtNum(e?.entryCount, 0)} ledger entries · reasoning {str(e?.reasoningMode) ? sourceLabel(e?.reasoningMode) : NA}.
      </Hint>

      <Cells>
        <Cell title="Revenue against cost">
          <BarList rows={rv} />
        </Cell>
        <Cell title="Cost by category">{costs.length ? <BarList rows={costs} /> : <p className="cell__note">No costs booked yet.</p>}</Cell>
      </Cells>

      <PricingSection s={s} data={agentData} />
      <TreasurySection s={s} net={net} now={now} data={agentData} />
      <LedgerSection s={s} net={net} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------

const ENDPOINTS = [
  { key: "toxicity-quote", method: "GET", path: "/x402/toxicity-quote", what: "Toxicity score, regime, safe slippage" },
  { key: "rebalance-plan", method: "POST", path: "/x402/rebalance-plan", what: "EV-optimal range and hedge plan" },
  { key: "protected-execute", method: "POST", path: "/x402/protected-execute", what: "Pre-trade clearance with a slippage guarantee" },
] as const;

function PricingSection({ s, data }: { s: PanelProps["s"]; data: DataState }) {
  const p = s?.pricing;
  const cred = num(s?.trackRecord?.credibility);
  const credMult = cred === null ? null : 0.8 + (0.4 * Math.min(100, Math.max(0, cred))) / 100;
  const base = num(p?.baseUsd);
  const parts: Array<[string, number | null, string]> = [
    ["base", base, "USD"],
    ["margin", num(p?.marginMultiplier), "×"],
    ["risk", num(p?.riskMultiplier), "×"],
    ["survival", num(p?.survivalMultiplier), "×"],
    ["credibility", credMult, "×"],
  ];
  const unit = parts.every(([, v]) => v !== null) ? parts.reduce((acc, [, v]) => acc * (v as number), 1) : null;
  return (
    <>
      <Sub id="pricing" meta={<>x402 · USDC via Blocky402 {data !== "live" && <Tag tone={data === "stale" ? "warn" : "off"}>{data === "stale" ? "Last known" : "Placeholder"}</Tag>}</>}>
        Pricing
      </Sub>
      {!p ? (
        <Empty>Pricing is not reported by this gateway.</Empty>
      ) : (
        <>
          <div className="formula" role="group" aria-label="Pricing formula">
            {parts.map(([k, v, u], i) => (
              <div key={k} className="formula__term">
                {i > 0 && (
                  <span className="formula__op" aria-hidden="true">
                    ×
                  </span>
                )}
                <span className="formula__k">{k}</span>
                <span className="formula__v mono">{v === null ? NA : u === "USD" ? `$${fmtNum(v, 4)}` : fmtNum(v, 2)}</span>
              </div>
            ))}
            <div className="formula__term formula__term--result">
              <span className="formula__op" aria-hidden="true">
                =
              </span>
              <span className="formula__k">unit price</span>
              <span className="formula__v mono">{unit === null ? NA : `$${fmtNum(unit, 4)}`}</span>
            </div>
          </div>
          <Hint>
            The credibility multiplier is 0.8 + 0.4 × credibility / 100 (credibility {fmtNum(cred, 1)}). {str(p.rationale) ?? ""}
          </Hint>
          <TableWrap caption="Paid endpoints">
            <table className="ledger ledger--price">
              <thead>
                <tr>
                  <th scope="col">Endpoint</th>
                  <th scope="col">What it returns</th>
                  <th scope="col" className="num">
                    Price now
                  </th>
                </tr>
              </thead>
              <tbody>
                {ENDPOINTS.map((ep) => (
                  <tr key={ep.key}>
                    <th scope="row" className="ledger__what mono">
                      <span className="method">{ep.method}</span> {ep.path}
                    </th>
                    <td className="ledger__detail">{ep.what}</td>
                    <td className="num mono">{fmtUsd(p.pricesUsd?.[ep.key])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="hint">
            <ExtLink href={`${GATEWAY_URL}/ucp.json`}>Agent card with live prices</ExtLink>
          </p>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Treasury and survival
// ---------------------------------------------------------------------------

const MODES = [
  { id: "THRIVING", text: "Revenue covers burn or runway is 14 days or more. LLM strategist on, trading on, normal cadence." },
  { id: "CONSERVING", text: "Runway under 14 days. Quant-only reasoning (no LLM spend), cadence twice as slow." },
  { id: "SURVIVAL", text: "Runway under 3 days. No LLM, no trading, cadence four times as slow. Still sells quotes." },
  { id: "SHUTDOWN", text: "Treasury below its floor. All spending stops; the desk keeps selling quotes to recover." },
] as const;

function TreasurySection({ s, net, now, data }: { s: PanelProps["s"]; net: PanelProps["net"]; now: number | null; data: DataState }) {
  const t = s?.treasury;
  const mode = str(t?.mode);
  const runway = num(t?.runwayDays);
  const burn = num(t?.burnRateUsdPerDay);
  const rev = num(t?.revenueRateUsdPerDay);
  return (
    <>
      <Sub id="treasury" meta={t ? <>self-funding · {fmtAgo(t.asOfMs, now)} {data !== "live" && <Tag tone={data === "stale" ? "warn" : "off"}>{data === "stale" ? "Last known" : "Placeholder"}</Tag>}</> : "self-funding"}>
        Treasury and survival
      </Sub>
      {!t ? (
        <Empty>Treasury state is not reported yet. It needs an operator account on the agent.</Empty>
      ) : (
        <>
          <p className={`verdict ${modeMark(mode) === "ok" ? "verdict--pass" : modeMark(mode) === "bad" ? "verdict--fail" : "verdict--none"}`}>
            <Status mark={modeMark(mode)}>{mode ? humanize(mode) : "Unknown mode"}</Status>
            <span className="verdict__word">{str(t.reason) ?? ""}</span>
            <span className="verdict__count">runway {runway === null ? (t.runwayDays === null ? "∞" : NA) : `${fmtNum(runway, 1)} d`}</span>
          </p>
          <div className="table-wrap">
            <table className="ladder">
              <caption>Survival modes, from the best down</caption>
              <tbody>
                {MODES.map((m) => (
                  <tr key={m.id} className={m.id === mode ? "is-current" : ""} aria-current={m.id === mode ? "step" : undefined}>
                    <th scope="row">
                      {m.id === mode ? <Status mark={modeMark(m.id)}>{humanize(m.id)}</Status> : <span className="muted">{humanize(m.id)}</span>}
                    </th>
                    <td>{m.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Cells className="cells--4">
            <Cell title="Treasury">
              <p className="cell__figure mono">{fmtUsd(t.totalUsd, 2)}</p>
              <p className="cell__note">
                <AccountRef base={net.hashscanBase} id={t.accountId} />
              </p>
            </Cell>
            <Cell title="HBAR">
              <p className="cell__figure mono">{fmtNum(t.hbarBalance, 2)}</p>
              <p className="cell__note">at {fmtUsd(t.hbarUsd, 5)}</p>
            </Cell>
            <Cell title="USDC">
              <p className="cell__figure mono">{fmtNum(t.usdcBalance, 2)}</p>
              <p className="cell__note">HTS 0.0.456858</p>
            </Cell>
            <Cell title="Cadence">
              <p className="cell__figure mono">{num(t.cadenceMultiplier) === null ? NA : `${fmtNum(t.cadenceMultiplier, 0)}×`}</p>
              <p className="cell__note">spend interval multiplier</p>
            </Cell>
          </Cells>
          <BarList
            rows={[
              { key: "rev", label: "Revenue per day", value: rev, display: fmtUsd(rev), color: "var(--series-1)" },
              { key: "burn", label: "Burn per day", value: burn, display: fmtUsd(burn), color: "var(--series-2)" },
            ]}
          />
          <p className="tagrow">
            <Status mark={t.llmAllowed ? "ok" : "bad"}>LLM {t.llmAllowed ? "allowed" : "off"}</Status>
            <Status mark={t.tradingAllowed ? "ok" : "bad"}>Trading {t.tradingAllowed ? "allowed" : "off"}</Status>
            <span className="muted mono">source: {str(t.source) ?? NA}</span>
          </p>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

function LedgerSection({ s, net }: { s: PanelProps["s"]; net: PanelProps["net"] }) {
  const [limit, setLimit] = useState(15);
  const ledger = arr(s?.ledger)
    .filter(Boolean)
    .slice()
    .sort((a, b) => (num(b?.timestampMs) ?? 0) - (num(a?.timestampMs) ?? 0));
  return (
    <>
      <Sub id="ledger" meta={`${ledger.length} entries`}>
        Ledger
      </Sub>
      {ledger.length === 0 ? (
        <Empty>No ledger entries yet. Revenue appears here when another agent pays an x402 endpoint.</Empty>
      ) : (
        <>
          <TableWrap caption="Ledger">
            <table className="ledger ledger--books">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="num">Amount</th>
                  <th scope="col">Counterparty</th>
                  <th scope="col">Tx</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {ledger.slice(0, limit).map((l, i) => (
                  <tr key={str(l?.id) ?? i} className={l?.isBuilderWallet ? "is-muted" : ""}>
                    <td className="ledger__time mono">{fmtTime(l?.timestampMs)}</td>
                    <td className="ledger__status">
                      {l?.kind === "REVENUE" ? <Tag tone="ok">Revenue</Tag> : l?.kind === "COST" ? <Tag>Cost</Tag> : <Tag tone="off">n/a</Tag>}
                    </td>
                    <td className="nowrap">{humanize(l?.category)}</td>
                    <td className={`num mono ${l?.kind === "COST" ? "neg" : l?.kind === "REVENUE" ? "pos" : ""}`}>
                      {l?.kind === "COST" ? "−" : "+"}
                      {fmtUsd(Math.abs(num(l?.amountUsd) ?? NaN))}
                    </td>
                    <td>
                      <AccountRef base={net.hashscanBase} id={l?.counterparty} />
                    </td>
                    <td>
                      <TxRef base={net.hashscanBase} tx={l?.txRef} onChain={l?.onChain === true} />
                      {l?.onChain !== true && str(l?.txRef) && <span className="ledger__sub">off-chain</span>}
                    </td>
                    <td className="ledger__detail">
                      {l?.isBuilderWallet && <Tag tone="off">builder · excluded</Tag>} <span className="muted">{str(l?.note) ?? ""}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <ShowMore total={ledger.length} shown={limit} onMore={() => setLimit(ledger.length)} />
        </>
      )}
    </>
  );
}
