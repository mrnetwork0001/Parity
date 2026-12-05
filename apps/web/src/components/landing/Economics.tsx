"use client";

import { fmtNum, fmtUsd, humanize, num, str } from "@/lib/format";
import { useLanding } from "./LandingLive";

const MODES = [
  { id: "THRIVING", rule: "LLM on, trading on, normal cadence.", limit: "≥ 14 d" },
  { id: "CONSERVING", rule: "Quant only, half the cycles.", limit: "< 14 d" },
  { id: "SURVIVAL", rule: "No LLM, no trading, a quarter of the cycles.", limit: "< 3 d" },
  { id: "SHUTDOWN", rule: "Spending stops. It still sells quotes.", limit: "below floor" },
];

const ENDPOINTS: Array<[string, string, string, string]> = [
  ["toxicity-quote", "GET /x402/toxicity-quote", "Score, regime, safe slippage, split count", "weight 1"],
  ["rebalance-plan", "POST /x402/rebalance-plan", "EV-optimal range and hedge for a position", "weight 2"],
  ["protected-execute", "POST /x402/protected-execute", "Pre-trade clearance with a slippage guarantee", "weight 2.5"],
];

export function Economics() {
  const { status, real } = useLanding();
  const p = real ? status?.pricing : null;
  const e = real ? status?.economics : null;
  const mode = real ? str(status?.treasury?.mode) : null;
  const prices = (p?.pricesUsd ?? {}) as Record<string, unknown>;

  return (
    <div className="split">
      <div>
        <div className="plate">
          <p className="plate__bar">
            <span>
              <b>Survival</b>
              <i>·</i>Runway sets the mode
            </span>
            <span>{mode ? `Now: ${humanize(mode)}` : "Mode: n/a until funded"}</span>
          </p>
          <ol className="ladder">
            {MODES.map((m, i) => (
              <li key={m.id} data-current={mode === m.id ? "" : undefined}>
                <span className="ladder__n">{String(i + 1).padStart(2, "0")}</span>
                <span className="ladder__name">{humanize(m.id)}</span>
                <span className="ladder__rule">{m.rule}</span>
                <span className="ladder__limit">{m.limit}</span>
              </li>
            ))}
          </ol>
        </div>
        <ul className="facts">
          <li>
            <strong>Revenue.</strong> x402 fees for quotes, plans and protected-execute clearances, paid by other agents in USDC or HBAR on Hedera, or USDC on Base.
          </li>
          <li>
            <strong>Costs.</strong> LLM calls, Hedera fees for every HCS message and swap, swap costs and guarantee refunds.
          </li>
          <li>
            <strong>Honest books.</strong> Each entry is posted to an HCS topic as <code>parity.pnl.v1</code>. Payments from the builder&apos;s own wallets are recorded but not
            counted as revenue or payers.
          </li>
        </ul>
      </div>
      <div className="plate">
        <p className="plate__bar">
          <span>
            <b>Price</b>
            <i>·</i>Per call, in USD
          </span>
          <span>{p ? "Live from the gateway" : "Formula"}</span>
        </p>
        <p className="formula">
          price = <b>base</b> × margin × <b>risk</b> × survival × <b>credibility</b> × weight
        </p>
        <ol className="ladder">
          {ENDPOINTS.map(([id, route, what, w], i) => {
            const v = num(prices[id]);
            return (
              <li key={id}>
                <span className="ladder__n">{String(i + 1).padStart(2, "0")}</span>
                <span className="ladder__name">
                  <code>{route}</code>
                </span>
                <span className="ladder__rule">{what}</span>
                <span className="ladder__limit">{v !== null ? `$${v.toFixed(4)}` : w}</span>
              </li>
            );
          })}
        </ol>
        <dl className="kv" style={{ margin: "0 var(--cell-pad) 1rem" }}>
          <div>
            <dt>Risk, by regime</dt>
            <dd>
              calm 1 · elevated 1.5 · toxic 2.5{p ? ` (now ${fmtNum(p.riskMultiplier, 2)})` : ""}
            </dd>
          </div>
          <div>
            <dt>Credibility, from the track record</dt>
            <dd>0.8 to 1.2</dd>
          </div>
          <div>
            <dt>External revenue so far</dt>
            <dd>{e ? fmtUsd(e.externalX402RevenueUsd) : "n/a"}</dd>
          </div>
          <div>
            <dt>External payers</dt>
            <dd>{e ? fmtNum(e.uniqueExternalPayers, 0) : "n/a"}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
