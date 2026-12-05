"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FRAME_META, FRAME_ORDER, type FrameId } from "./frames";
import { useLanding } from "./LandingLive";
import { Readout } from "./Readout";

const STEP_MS = 5200;

const BODY: Record<FrameId, ReactNode> = {
  read: (
    <p>
      Each cycle the agent reads the SaucerSwap V2 HBAR/USDC pool (<code>0.0.3964804</code>) from the SaucerSwap API and the pool&apos;s
      own sqrt price, then sets it against the median of Kraken and CoinGecko. Every field carries its provenance, so a value
      that is not live is shown as <code>n/a</code>, never guessed.
    </p>
  ),
  score: (
    <p>
      EWMA volatility (λ 0.94), cross-venue skew and order-flow imbalance give a toxicity score from 0 to 100 and a regime:
      calm, elevated or toxic. Liquidity only pays when fee yield beats the arbitrage loss, σ²/8 per day, scaled by how
      concentrated the range is.
    </p>
  ),
  propose: (
    <p>
      An LLM proposes one action (hold, rebalance the range, hedge the delta, pause) with a rationale. While the quant engine says hold, the model is asked at most every 10 minutes. When the treasury is short,
      the desk skips the LLM and the deterministic quant engine proposes instead. Either way the proposal is only a suggestion.
    </p>
  ),
  check: (
    <p>
      Eight pure-function checks run against the live market, the ENS mandate and the treasury: mandate active, pool allowlist,
      notional, loan-to-value, slippage, quant agreement, positive EV, treasury survival. One failure vetoes the action.
    </p>
  ),
  anchor: (
    <p>
      The verdict and every input are hashed (SHA-256) and written to an HCS topic before any order is sent. Only then does an
      approved trade execute, capped by the mandate, and its fee is booked to the public P&amp;L topic.
    </p>
  ),
};

export function HowItWorks() {
  const { set } = useLanding();
  const [active, setActive] = useState<FrameId>("read");
  const [auto, setAuto] = useState(true);
  const [seen, setSeen] = useState(false);
  const [run, setRun] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) setAuto(false);
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || !seen) return;
    const t = setTimeout(() => {
      setActive((a) => FRAME_ORDER[(FRAME_ORDER.indexOf(a) + 1) % FRAME_ORDER.length] ?? "read");
      setRun((n) => n + 1);
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [auto, seen, active, run]);

  return (
    <div className="how" ref={root}>
      <ol className="how__steps">
        {FRAME_ORDER.map((id) => {
          const on = id === active;
          return (
            <li key={id} className="how__step" data-active={on ? "" : undefined}>
              <h3>
                <button
                  className="how__tab"
                  type="button"
                  aria-expanded={on}
                  aria-controls={`how-${id}`}
                  onClick={() => {
                    setActive(id);
                    setAuto(false);
                  }}
                >
                  <span className="how__n">{FRAME_META[id].n}</span>
                  {FRAME_META[id].label}
                  <span className="how__input">{FRAME_META[id].input}</span>
                </button>
              </h3>
              <div className="how__body" id={`how-${id}`} hidden={!on}>
                {BODY[id]}
              </div>
              {on && auto && seen ? <span className="how__prog is-run" key={run} aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>
      <figure className="how__fig">
        <Readout frame={set.frames[active]} stamp={`${active}-${run}`} />
        <figcaption className="figcap">
          {set.live
            ? "Each frame is drawn from the gateway's live /status: the same fields the agent anchors to HCS."
            : "Each frame is drawn with sample values until the agent reports; the layout is the live one."}
        </figcaption>
      </figure>
    </div>
  );
}
