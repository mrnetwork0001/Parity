"use client";

import { DivergingMeter, PricePath, ToxicityGauge } from "../charts";
import { NA, arr, fmtAgo, fmtBps, fmtCompactUsd, fmtNum, fmtPct, fmtPrice, fmtSignedBps, fmtTime, humanize, num, str } from "./fmt";
import { Cell, Cells, Line, Spec, Status, Sub, VHead, regimeMark, type PanelProps } from "./shared";

/** Pool mid, reference price and the signed skew between them, in bps. */
export function marketPrices(s: PanelProps["s"]) {
  const snap = s?.snapshot;
  const q = s?.latestDecision?.quote;
  const pool = num(snap?.saucerSwapPrice);
  const ref = num(snap?.referencePrice) ?? num(snap?.uniswapBenchmarkPrice);
  const derivedSkew = pool !== null && ref !== null && ref > 0 && pool > 0 ? Math.log(pool / ref) * 10_000 : null;
  const skew = num(q?.crossVenueSkewBps) ?? derivedSkew;
  return { pool, ref, skew };
}

export function MarketPanel({ s, data, now }: PanelProps) {
  const snap = s?.snapshot;
  const q = s?.latestDecision?.quote;
  const { pool, ref, skew } = marketPrices(s);
  const vol = num(q?.ewmaAnnualizedVolPct);
  const flow = num(snap?.orderFlowImbalance);
  const regime = str(q?.regime);
  const score = num(q?.toxicityScore);
  const provenance = snap?.provenance && typeof snap.provenance === "object" ? Object.entries(snap.provenance) : [];
  const intervalMs = num(snap?.sampleIntervalMs) ?? 5 * 60_000;
  const returns = arr(snap?.recentLogReturns as unknown[] | null | undefined);
  const feeApr = num(snap?.projected24hFeeAprBps);
  const split = num(q?.recommendedSplitCount);

  return (
    <>
      <VHead
        view="market"
        title={
          <>
            Pool against the <em>reference</em>
          </>
        }
        data={data}
        meta={
          <>
            <span>
              {str(snap?.pair) ?? "HBAR-USDC"} · {str(snap?.poolId) ?? "SaucerSwap V2"}
            </span>
            <span>snapshot {fmtAgo(snap?.timestampMs, now)}</span>
          </>
        }
        lede="The SaucerSwap V2 pool price, the off-chain reference, and how informed the order flow looks. The toxicity score sets the hook fee and the safe slippage."
      />

      <Cells>
        <Cell title="Toxicity">
          <p className="cell__figure mono">
            {score === null ? NA : fmtNum(score, 1)}
            <span className="muted"> / 100</span>
          </p>
          <ToxicityGauge score={score} regime={regime} />
          <p className="cell__note">
            {regime ? <Status mark={regimeMark(regime)}>{humanize(regime)}</Status> : <span className="tag tag--off">Regime n/a</span>}
            <span className="mono muted"> calm &lt; 35 ≤ elevated &lt; 65 ≤ toxic</span>
          </p>
        </Cell>
        <Cell title="Prices" className="cell--lines">
          <ul className="lines">
            <Line k="SaucerSwap V2 mid" v={<span className="mono">{fmtPrice(pool)}</span>} />
            <Line k={<>Reference <span className="muted">· {str(snap?.referenceSource) ?? "off-chain median"}</span></>} v={<span className="mono">{fmtPrice(ref)}</span>} />
            <Line k="Pool vs reference" v={<span className="mono">{fmtSignedBps(skew)}</span>} />
            <Line k="EWMA volatility" v={<span className="mono">{fmtPct(vol, 1)} <span className="muted">annualised</span></span>} />
          </ul>
        </Cell>
      </Cells>

      <Sub meta={`${returns.length} samples × ${Math.round(intervalMs / 60000)}m`}>Pool price path</Sub>
      <PricePath returns={returns} endPrice={pool} refPrice={ref} intervalMs={intervalMs} />

      <Sub>Skew and flow</Sub>
      <Cells>
        <Cell title="Pool vs reference skew">
          <DivergingMeter value={skew} max={100} leftLabel="pool cheap" rightLabel="pool rich" format={(v) => fmtSignedBps(v)} />
        </Cell>
        <Cell title="Signed order flow">
          <DivergingMeter value={flow} max={1} leftLabel="sell HBAR" rightLabel="buy HBAR" format={(v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}`} />
        </Cell>
      </Cells>

      <Sub>What the score recommends</Sub>
      <Spec
        rows={[
          ["v4 hook fee", <span className="mono" key="f">{fmtBps(q?.recommendedDynamicFeeBps, 0)}</span>],
          ["Max safe slippage", <span className="mono" key="s">{fmtBps(q?.maxSafeSlippageBps, 0)}</span>],
          ["Split into", <span className="mono" key="c">{split === null ? NA : `${fmtNum(split, 0)} clips`}</span>],
          ["Est. 24h LVR", <span className="mono" key="l">{fmtCompactUsd(q?.estimated24hLvrUsd)}</span>],
          ["Range half-width", <span className="mono" key="h">{num(q?.recommendedTickHalfWidth) === null ? NA : `±${fmtNum(q?.recommendedTickHalfWidth, 0)} ticks`}</span>],
        ]}
      />

      <Sub>Pool and position</Sub>
      <Spec
        rows={[
          ["Pool liquidity", <span className="mono" key="l">{fmtCompactUsd(snap?.poolLiquidityUsd)}</span>],
          ["Fee APR", <span className="mono" key="a">{feeApr === null ? NA : fmtPct(feeApr / 100, 1)}</span>],
          ["Tick", <span className="mono" key="t">{fmtNum(snap?.currentTick, 0)}</span>],
          [
            "Position range",
            <span className="mono" key="r">
              {num(snap?.currentTickLower) === null && num(snap?.currentTickUpper) === null ? NA : `[${fmtNum(snap?.currentTickLower, 0)}, ${fmtNum(snap?.currentTickUpper, 0)}]`}
            </span>,
          ],
          ["Position notional", <span className="mono" key="n">{fmtCompactUsd(snap?.positionNotionalUsd)}</span>],
          ["Delta ratio", <span className="mono" key="d">{fmtNum(snap?.positionDeltaRatio, 3)}</span>],
          ["Gas estimate", <span className="mono" key="g">{fmtCompactUsd(snap?.estimatedGasUsd)}</span>],
        ]}
      />

      <Sub meta={fmtTime(snap?.timestampMs)}>Sources</Sub>
      {provenance.length === 0 ? (
        <p className="empty">No provenance reported for this snapshot.</p>
      ) : (
        <Spec rows={provenance.map(([k, v]) => [<span className="mono" key={k}>{k}</span>, <span key={`${k}-v`}>{String(v ?? NA)}</span>])} />
      )}
    </>
  );
}
