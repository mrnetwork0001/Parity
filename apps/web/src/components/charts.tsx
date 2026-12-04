"use client";

/*
 * Hand-written SVG and CSS charts for the console. No chart library.
 * Drawn in the dark-glass system: hairline axes, mono tick labels, the accent (--series-1) for the
 * main series, info blue (--series-2) for the reference or second series, bone (--series-3) for a
 * target. Square marks, no gradients, no fills beyond the flat --accent-wash.
 * Styles live in src/styles/console.css under `.console`.
 */

import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { num } from "@/lib/format";
import { fmtNum, fmtPct, fmtPrice, fmtUsd, NA } from "./dashboard/fmt";

// ---------------------------------------------------------------------------
// plumbing
// ---------------------------------------------------------------------------

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.floor(el.getBoundingClientRect().width));
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) setW(Math.floor(e.contentRect.width));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

interface Tip {
  x: number;
  y: number;
  content: ReactNode;
}

function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = Math.min(Math.max(tip.x, 90), Math.max(90, width - 90));
  return (
    <div className="chart__tip" role="status" style={{ left, top: tip.y }}>
      {tip.content}
    </div>
  );
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) || 1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

export function Legend({ items }: { items: Array<{ key: string; label: ReactNode; kind: "line" | "dash" | "bar" | "dot" | "ring" | "rule" | "diamond"; color: string }> }) {
  return (
    <div className="legend">
      {items.map((it) => (
        <span key={it.key} className="legend__item">
          <i className={`key key--${it.kind}`} style={{ color: it.color }} aria-hidden="true" />
          {it.label}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toxicity meter: 0-100 on one hairline track, the three regimes marked
// ---------------------------------------------------------------------------

export function ToxicityGauge({ score, regime }: { score: unknown; regime: unknown }) {
  const v = num(score);
  const pct = v === null ? 0 : Math.min(100, Math.max(0, v));
  return (
    <div className="tox" role="img" aria-label={`Toxicity score ${v === null ? "not available" : fmtNum(v, 1)} of 100, regime ${String(regime ?? "unknown")}`}>
      <div className={`tox__track${v === null ? " tox__track--na" : ""}`}>
        {v !== null && <span className="tox__fill" style={{ width: `${pct}%` }} />}
        <span className="tox__tick" style={{ left: "35%" }} />
        <span className="tox__tick" style={{ left: "65%" }} />
        {v !== null && <span className="tox__pin" style={{ left: `${pct}%` }} />}
      </div>
      <div className="tox__scale" aria-hidden="true">
        <span style={{ width: "35%" }} className={regime === "CALM" ? "is-on" : ""}>Calm</span>
        <span style={{ width: "30%" }} className={regime === "ELEVATED" ? "is-on" : ""}>Elevated</span>
        <span style={{ width: "35%" }} className={regime === "TOXIC" ? "is-on" : ""}>Toxic</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diverging meter (skew, order flow): a signed value around a neutral midpoint
// ---------------------------------------------------------------------------

export function DivergingMeter({
  value,
  max,
  leftLabel,
  rightLabel,
  format,
}: {
  value: unknown;
  max: number;
  leftLabel: string;
  rightLabel: string;
  format: (v: number) => string;
}) {
  const v = num(value);
  const pct = v === null ? 0 : (Math.min(Math.abs(v), max) / max) * 50;
  const neg = v !== null && v < 0;
  return (
    <div className="dmeter" title={v === null ? NA : format(v)}>
      <div className={`dmeter__track${v === null ? " dmeter__track--na" : ""}`}>
        <span className="dmeter__mid" />
        {v !== null && <span className="dmeter__bar" style={neg ? { right: "50%", width: `${pct}%` } : { left: "50%", width: `${pct}%` }} />}
      </div>
      <div className="dmeter__labels">
        <span>{leftLabel}</span>
        <span className="mono">{v === null ? NA : format(v)}</span>
        <span>{rightLabel}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horizontal bar list (magnitude by category)
// ---------------------------------------------------------------------------

export interface BarRow {
  key: string;
  label: ReactNode;
  value: number | null;
  display: string;
  color?: string;
  note?: string;
}

export function BarList({ rows, max }: { rows: BarRow[]; max?: number }) {
  const m = max ?? Math.max(0, ...rows.map((r) => Math.abs(r.value ?? 0)));
  return (
    <ul className="barlist">
      {rows.map((r) => {
        const w = m > 0 && r.value !== null ? Math.max(0.6, (Math.abs(r.value) / m) * 100) : 0;
        return (
          <li key={r.key} className="barlist__row" title={r.note ? `${r.display} · ${r.note}` : r.display}>
            <span className="barlist__label">{r.label}</span>
            <span className="barlist__track">
              {r.value !== null && r.value !== 0 && <span className="barlist__bar" style={{ width: `${w}%`, background: r.color ?? "var(--series-1)" }} />}
            </span>
            <span className="barlist__value mono">{r.display}</span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Coverage bullet: hit rate against the 80% target, plus the HCS recomputed marker
// ---------------------------------------------------------------------------

export function CoverageBullet({ hitRatePct, targetPct, verifiedPct }: { hitRatePct: unknown; targetPct: unknown; verifiedPct?: number | null }) {
  const h = num(hitRatePct);
  const t = num(targetPct) ?? 80;
  const vp = verifiedPct ?? null;
  return (
    <div className="bullet" role="img" aria-label={`Hit rate ${h === null ? "not available" : fmtPct(h)} against a ${fmtPct(t, 0)} target`}>
      <div className={`bullet__track${h === null ? " bullet__track--na" : ""}`}>
        {h !== null && <span className="bullet__bar" style={{ width: `${Math.min(100, Math.max(0, h))}%` }} />}
        <span className="bullet__target" style={{ left: `${t}%` }} title={`Target ${fmtPct(t, 0)}`} />
        {vp !== null && <span className="bullet__verified" style={{ left: `${Math.min(100, Math.max(0, vp))}%` }} title={`Recomputed from HCS: ${fmtPct(vp)}`} />}
      </div>
      <div className="bullet__scale mono" aria-hidden="true">
        <span>0%</span>
        <span className="bullet__scale-target" style={{ left: `${t}%` }}>
          {fmtPct(t, 0)}
        </span>
        <span>100%</span>
      </div>
      <Legend
        items={[
          { key: "bar", label: "Gateway hit rate", kind: "bar", color: "var(--series-1)" },
          { key: "rule", label: `Target coverage (${fmtPct(t, 0)})`, kind: "rule", color: "var(--series-3)" },
          ...(vp !== null ? [{ key: "v", label: "Recomputed from HCS", kind: "diamond" as const, color: "var(--series-2)" }] : []),
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Price path rebuilt from recent log returns, with the reference price as a level
// ---------------------------------------------------------------------------

export function PricePath({ returns, endPrice, refPrice, intervalMs }: { returns: unknown[]; endPrice: unknown; refPrice?: unknown; intervalMs: unknown }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const end = num(endPrice);
  const refP = num(refPrice);
  const rets = returns.map(num).filter((x): x is number => x !== null);
  const step = num(intervalMs) ?? 5 * 60_000;
  const H = 220;
  const pad = { l: 8, r: 64, t: 14, b: 24 };

  if (end === null || rets.length < 2) {
    return (
      <div ref={ref} className="chart chart--empty" style={{ height: 120 }}>
        No return series yet
      </div>
    );
  }
  // Rebuild the price path backwards from the current mid.
  const cum: number[] = [0];
  for (const r of rets) cum.push(cum[cum.length - 1] + r);
  const last = cum[cum.length - 1];
  const prices = cum.map((c) => end * Math.exp(c - last));
  const all = refP !== null ? [...prices, refP] : prices;
  const ticks = niceTicks(Math.min(...all), Math.max(...all), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const span = hi - lo || hi * 0.001 || 1;
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (i / (prices.length - 1)) * iw;
  const y = (p: number) => pad.t + (1 - (p - lo) / span) * ih;
  const line = prices.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const area = `${line} L${x(prices.length - 1).toFixed(1)},${pad.t + ih} L${pad.l},${pad.t + ih} Z`;
  const minsBack = (i: number) => Math.round(((prices.length - 1 - i) * step) / 60_000);
  const span0 = minsBack(0);
  const spanLabel = span0 >= 120 ? `−${Math.round(span0 / 60)}h` : `−${span0}m`;
  const digits = Math.min(6, Math.max(3, -Math.floor(Math.log10(Math.abs(ticks[1] - ticks[0]) || 1)) + 1));

  const onMove = (e: RPointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.round(Math.min(1, Math.max(0, rel)) * (prices.length - 1)));
  };

  return (
    <div className="chart-wrap">
      <div ref={ref} className="chart" style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label={`Pool price over the last ${span0} minutes, now ${fmtPrice(end)}${refP !== null ? `, reference ${fmtPrice(refP)}` : ""}`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} className="svg-grid" />
                <text x={pad.l + iw + 8} y={y(t) + 3.5} className="svg-axis">
                  {t.toFixed(digits)}
                </text>
              </g>
            ))}
            <line x1={pad.l} x2={pad.l + iw} y1={pad.t + ih} y2={pad.t + ih} className="svg-base" />
            <path d={area} fill="var(--accent-wash)" />
            {refP !== null && <line x1={pad.l} x2={pad.l + iw} y1={y(refP)} y2={y(refP)} className="svg-ref" />}
            <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            <rect x={x(prices.length - 1) - 3} y={y(end) - 3} width={6} height={6} fill="var(--series-1)" />
            <text x={pad.l} y={H - 6} className="svg-axis">
              {spanLabel}
            </text>
            <text x={pad.l + iw} y={H - 6} className="svg-axis" textAnchor="end">
              now
            </text>
            {hover !== null && (
              <g pointerEvents="none">
                <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} className="svg-crosshair" />
                <rect x={x(hover) - 3} y={y(prices[hover]) - 3} width={6} height={6} fill="var(--series-1)" />
              </g>
            )}
            <rect x={pad.l} y={0} width={iw} height={H} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        )}
        <Tooltip
          width={width}
          tip={
            hover === null
              ? null
              : {
                  x: x(hover),
                  y: y(prices[hover]) - 10,
                  content: (
                    <>
                      <b className="mono">{fmtPrice(prices[hover])}</b>
                      <span>{minsBack(hover) === 0 ? "now" : `${minsBack(hover)}m ago`}</span>
                    </>
                  ),
                }
          }
        />
      </div>
      <Legend
        items={[
          { key: "pool", label: "SaucerSwap V2 mid", kind: "line", color: "var(--series-1)" },
          ...(refP !== null ? [{ key: "ref", label: "Reference price (now)", kind: "dash" as const, color: "var(--series-2)" }] : []),
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Range candidates: net EV per half-width; the best one in the accent
// ---------------------------------------------------------------------------

export interface RangePoint {
  halfWidthTicks: number | null;
  concentration: number | null;
  probInRange24h: number | null;
  feeUsd: number | null;
  lvrUsd: number | null;
  churnCostUsd: number | null;
  netEvUsd: number | null;
}

export function RangeEvChart({ points, bestIndex }: { points: RangePoint[]; bestIndex: number | null }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 210;
  const pad = { l: 60, r: 8, t: 22, b: 30 };
  const vals = points.map((p) => p.netEvUsd);
  const finite = vals.filter((v): v is number => v !== null);

  if (points.length === 0 || finite.length === 0) {
    return (
      <div ref={ref} className="chart chart--empty" style={{ height: 120 }}>
        {points.length === 0 ? "No range candidates in the latest plan" : "Net EV not reported for these candidates"}
      </div>
    );
  }

  const ticks = niceTicks(Math.min(0, ...finite), Math.max(0, ...finite), 4);
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * ih;
  const band = iw / points.length;
  const bw = Math.min(24, band * 0.6);
  const y0 = y(0);
  const tickStep = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const tickDigits = Math.min(6, Math.max(0, -Math.floor(Math.log10(tickStep))));
  const fmtTick = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}$${Math.abs(v).toFixed(tickDigits)}`;

  return (
    <div className="chart-wrap">
      <div ref={ref} className="chart" style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label="Expected 24 hour net EV per candidate range width">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} className={t === 0 ? "svg-zero" : "svg-grid"} />
                <text x={pad.l - 8} y={y(t) + 3.5} className="svg-axis" textAnchor="end">
                  {fmtTick(t)}
                </text>
              </g>
            ))}
            {points.map((p, i) => {
              const cx = pad.l + band * i + band / 2;
              const v = p.netEvUsd;
              const isBest = i === bestIndex;
              const top = v === null ? y0 : Math.min(y0, y(v));
              const h = v === null ? 0 : Math.max(1, Math.abs(y(v) - y0));
              return (
                <g key={i}>
                  {v !== null &&
                    (isBest ? (
                      <rect x={cx - bw / 2} y={top} width={bw} height={h} fill="var(--series-1)" />
                    ) : (
                      <rect
                        x={cx - bw / 2 + 0.5}
                        y={top + 0.5}
                        width={bw - 1}
                        height={Math.max(0, h - 1)}
                        fill={hover === i ? "var(--surface-raised-2)" : "none"}
                        stroke="var(--series-2)"
                        strokeWidth={1}
                      />
                    ))}
                  {isBest && v !== null && (
                    <text x={cx} y={v >= 0 ? y(v) - 7 : y(v) + 15} className="svg-label" textAnchor="middle">
                      best
                    </text>
                  )}
                  <text x={cx} y={H - 10} className={`svg-axis${isBest ? " is-strong" : ""}`} textAnchor="middle">
                    ±{p.halfWidthTicks ?? "?"}
                  </text>
                  <rect x={cx - band / 2} y={pad.t} width={band} height={ih} fill="transparent" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
                </g>
              );
            })}
          </svg>
        )}
        <Tooltip
          width={width}
          tip={
            hover === null
              ? null
              : {
                  x: pad.l + band * hover + band / 2,
                  y: pad.t,
                  content: (
                    <>
                      <b>
                        ±{points[hover].halfWidthTicks ?? "?"} ticks{hover === bestIndex ? " · best" : ""}
                      </b>
                      <span>Net EV {fmtUsd(points[hover].netEvUsd)}</span>
                      <span>
                        Fee {fmtUsd(points[hover].feeUsd)} · LVR {fmtUsd(points[hover].lvrUsd)}
                      </span>
                      <span>
                        Churn {fmtUsd(points[hover].churnCostUsd)} · P(in) {points[hover].probInRange24h === null ? NA : fmtPct((points[hover].probInRange24h ?? 0) * 100, 0)}
                      </span>
                      <span>Concentration {fmtNum(points[hover].concentration, 1)}×</span>
                    </>
                  ),
                }
          }
        />
      </div>
      <Legend
        items={[
          { key: "best", label: "Best net EV", kind: "bar", color: "var(--series-1)" },
          { key: "other", label: "Other widths", kind: "ring", color: "var(--series-2)" },
        ]}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Calibration strip: |realised move| / band per scored forecast (1.0 = band edge)
// ---------------------------------------------------------------------------

export interface CalPoint {
  id: string;
  t: number | null;
  ratio: number | null;
  hit: boolean | null;
  moveBps: number | null;
  bandBps: number | null;
}

export function CalibrationStrip({ points }: { points: CalPoint[] }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pts = points.filter((p) => p.ratio !== null);
  const H = 160;
  const pad = { l: 36, r: 10, t: 12, b: 24 };
  if (pts.length === 0) {
    return (
      <div ref={ref} className="chart chart--empty" style={{ height: 100 }}>
        No scored forecasts yet. Each forecast is scored once its horizon has passed.
      </div>
    );
  }
  const cap = 2.5;
  const iw = Math.max(10, width - pad.l - pad.r);
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (pts.length === 1 ? iw / 2 : (i / (pts.length - 1)) * iw);
  const y = (r: number) => pad.t + (1 - Math.min(r, cap) / cap) * ih;
  return (
    <div className="chart-wrap">
      <div ref={ref} className="chart" style={{ height: H }}>
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label="Realised move as a multiple of the forecast band, per scored forecast">
            {[0, 1, 2].map((t) => (
              <g key={t}>
                <line x1={pad.l} x2={pad.l + iw} y1={y(t)} y2={y(t)} className={t === 1 ? "svg-edge" : t === 0 ? "svg-base" : "svg-grid"} />
                <text x={pad.l - 8} y={y(t) + 3.5} className="svg-axis" textAnchor="end">
                  {t}×
                </text>
              </g>
            ))}
            <text x={pad.l + iw} y={y(1) - 6} className="svg-axis" textAnchor="end">
              band edge
            </text>
            <text x={pad.l} y={H - 6} className="svg-axis">
              oldest
            </text>
            <text x={pad.l + iw} y={H - 6} className="svg-axis" textAnchor="end">
              latest
            </text>
            {pts.map((p, i) => {
              const r = hover === i ? 5.5 : 4;
              return p.hit === false ? (
                <circle key={p.id + i} cx={x(i)} cy={y(p.ratio!)} r={r} fill="var(--surface-page)" stroke="var(--series-2)" strokeWidth={1.5} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
              ) : (
                <circle key={p.id + i} cx={x(i)} cy={y(p.ratio!)} r={r} fill="var(--series-1)" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
              );
            })}
          </svg>
        )}
        <Tooltip
          width={width}
          tip={
            hover === null
              ? null
              : {
                  x: x(hover),
                  y: y(pts[hover].ratio!) - 10,
                  content: (
                    <>
                      <b>{pts[hover].hit ? "Inside band (hit)" : "Outside band (miss)"}</b>
                      <span>
                        Move {fmtNum(pts[hover].moveBps, 1)} bps vs ±{fmtNum(pts[hover].bandBps, 1)} bps
                      </span>
                      <span className="mono">{pts[hover].id.slice(0, 16)}</span>
                    </>
                  ),
                }
          }
        />
      </div>
      <Legend
        items={[
          { key: "hit", label: "Inside the 80% band (hit)", kind: "dot", color: "var(--series-1)" },
          { key: "miss", label: "Outside the band (miss)", kind: "ring", color: "var(--series-2)" },
        ]}
      />
    </div>
  );
}
