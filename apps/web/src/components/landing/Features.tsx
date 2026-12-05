"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Frame, RdLine } from "./frames";
import { Readout, Strip } from "./Readout";

interface Feature {
  tag: string;
  title: string;
  body: string;
  href: string;
  hdr: [string, string];
  lines: RdLine[];
  ftr: [string, string];
}

const FEATURES: Feature[] = [
  {
    tag: "HCS",
    title: "A track record you can recompute",
    body: "Every 15 minutes the desk posts an 80% one-hour price band to HCS before the outcome exists, then scores it. Once 10 are scored, the band width comes from how far price really moved, not a normal curve. The desk page recomputes the hit rate from the Mirror Node in your browser, so the gateway is not trusted.",
    href: "/app#track",
    hdr: ["FORECAST  parity.track.v1", "80% BAND"],
    lines: [
      { t: "HORIZON   1h      BAND  ±281 bp", l: 4 },
      { t: "SCORED    25      HITS  17   68.0%", l: 4 },
      { t: "TARGET    80%     CREDIBILITY 60/100", l: 3 },
    ],
    ftr: ["posted before the outcome", "scored after"],
  },
  {
    tag: "Mirror Node",
    title: "A slippage guarantee, refunded on-chain",
    body: "protected-execute clears a swap and promises a maximum slippage. If the paying account's swap slips further, the gateway reads the fill from the Mirror Node and refunds the fee in USDC, without anyone's say-so.",
    href: "/app#guarantees",
    hdr: ["GUARANTEE  CLEARANCE", "SELL_HBAR 500"],
    lines: [
      { t: "CLEARED   yes     GUARANTEE 46 bp", l: 4 },
      { t: "FILL      0.04671 SLIPPED   61 bp", l: 4 },
      { t: "CLAIM     REFUNDED  0.0390 USDC", l: 3 },
    ],
    ftr: ["verified on the mirror node", "refund on HashScan"],
  },
  {
    tag: "x402",
    title: "Advice priced by risk",
    body: "Quotes cost more when they are worth more. Price = base × margin × regime risk × survival × credibility × endpoint weight, paid per call in USDC or HBAR on Hedera, or USDC on Base. A retry with the same key is never charged twice. No keys, no accounts.",
    href: "/app#pricing",
    hdr: ["PRICING  x402 USD", "ELEVATED x1.5"],
    lines: [
      { t: "QUOTE     $0.0156   weight 1", l: 4 },
      { t: "PLAN      $0.0312   weight 2", l: 4 },
      { t: "EXECUTE   $0.0390   weight 2.5", l: 3 },
    ],
    ftr: ["base $0.01", "credibility x1.04"],
  },
  {
    tag: "Treasury",
    title: "It runs on its own money",
    body: "Every fee earned and every cost paid, every LLM call it pays for and HCS gas included, goes to an HCS ledger. Runway drives the mode: as it shrinks the desk drops the LLM, slows down and stops trading, and it keeps selling quotes.",
    href: "/app#treasury",
    hdr: ["TREASURY  parity.pnl.v1", "THRIVING"],
    lines: [
      { t: "RUNWAY    41.2 days   CADENCE x1", l: 4 },
      { t: "REVENUE   x402, external payers only", l: 4 },
      { t: "BUILDER   wallets excluded", l: 3 },
    ],
    ftr: ["< 14 d conserve", "< 3 d survive"],
  },
  {
    tag: "ENS",
    title: "A mandate and a kill switch in ENS",
    body: "Limits and a revoke flag live in ENS text records next to an ERC-8004 registration (ENSIP-25, 26, 28, 31). The agent reads them back from chain and fails closed: if it cannot read the mandate, it pauses.",
    href: "/app#identity",
    hdr: ["MANDATE  desk.parity-vault.eth", "ACTIVE"],
    lines: [
      { t: "NOTIONAL  $20     SLIPPAGE 60 bp", l: 4 },
      { t: "LTV       65%     MIN EV   $0.01", l: 4 },
      { t: "REVOKED   no      ENSIP-25 verified", l: 3 },
    ],
    ftr: ["read from chain", "fail closed"],
  },
  {
    tag: "Uniswap v4",
    title: "An LVR shield for v4 pools",
    body: "A dynamic-fee hook whose beforeSwap fee follows the desk's toxicity score, so LPs charge more when the flow is most likely informed. If the oracle goes quiet, the hook charges a safe fixed fee.",
    href: "/app#hook",
    hdr: ["HOOK  ParityLvrShield", "UNICHAIN"],
    lines: [
      { t: "SCORE     47      FEE    49 bp", l: 4 },
      { t: "STALE     no      MAX AGE 1800 blocks", l: 4 },
      { t: "FALLBACK  100 bp when stale", l: 3 },
    ],
    ftr: ["beforeSwap override", "owner + oracle"],
  },
  {
    tag: "Agent Kit",
    title: "One plugin for any Hedera agent",
    body: "createParityPlugin() adds three tools to a Hedera Agent Kit agent: check swap safety, get a toxicity quote, claim a guarantee. Payment is handled for it, under a hard per-call spend cap.",
    href: "#agents",
    hdr: ["PLUGIN  hedera-agent-kit", "3 TOOLS"],
    lines: [
      { t: "parity_check_swap_safety", l: 4 },
      { t: "parity_get_toxicity_quote", l: 4 },
      { t: "parity_claim_guarantee", l: 3 },
    ],
    ftr: ["x402 paid for you", "cap $0.25/call"],
  },
];

const AUTO_MS = 6000;

export function Features() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [seen, setSeen] = useState(false);
  const [stamp, setStamp] = useState(0);
  const deck = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) setAuto(false);
    const el = deck.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setSeen(Boolean(e?.isIntersecting)), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || !seen) return;
    const t = setTimeout(() => {
      setI((n) => (n + 1) % FEATURES.length);
      setStamp((n) => n + 1);
    }, AUTO_MS);
    return () => clearTimeout(t);
  }, [auto, seen, i]);

  const f = FEATURES[i] ?? FEATURES[0]!;
  const frame: Frame = { id: "read", hdr: f.hdr, lines: f.lines, ftr: f.ftr };

  const choose = (n: number) => {
    setI(n);
    setStamp((s) => s + 1);
    setAuto(false);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const n = (i + (e.key === "ArrowDown" ? 1 : -1) + FEATURES.length) % FEATURES.length;
    choose(n);
    deck.current?.querySelector<HTMLButtonElement>(`#feat-tab-${n}`)?.focus();
  };

  return (
    <div className="feat" data-auto={auto ? "on" : "off"}>
      <div className="feat__deck" ref={deck}>
        <div className="feat__list" role="tablist" aria-label="Features" aria-orientation="vertical" onKeyDown={onKey}>
          {FEATURES.map((x, n) => (
            <button
              key={x.title}
              id={`feat-tab-${n}`}
              className="feat__tab"
              role="tab"
              type="button"
              aria-selected={n === i}
              aria-controls="feat-panel"
              tabIndex={n === i ? 0 : -1}
              onClick={() => choose(n)}
            >
              <span className="feat__n">{String(n + 1).padStart(2, "0")}</span>
              <span className="feat__tab-t">{x.title}</span>
              <span className="feat__tab-tag">{x.tag}</span>
              <span className="feat__prog" key={n === i ? stamp : "off"} aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="feat__stage" id="feat-panel" role="tabpanel" aria-labelledby={`feat-tab-${i}`}>
          <div className="feat__bar">
            <span className="feat__count">
              {String(i + 1).padStart(2, "0")} / {String(FEATURES.length).padStart(2, "0")}
            </span>
            <span className="feat__segs" aria-hidden="true">
              {FEATURES.map((_, n) => (
                <span key={n} className="feat__seg" data-state={n === i ? "on" : n < i ? "done" : "off"} />
              ))}
            </span>
          </div>
          <div className="feat__housing">
            <Readout frame={frame} stamp={`f-${i}-${stamp}`} />
          </div>
          <div className="feat__readout">
            <div className="feat__readout-in" key={`r-${i}-${stamp}`}>
              <p className="feat__readout-meta">
                <span className="tag">{f.tag}</span>
                <span className="feat__count">Sample values</span>
              </p>
              <h3 className="feat__readout-t">{f.title}</h3>
              <p className="feat__readout-b">{f.body}</p>
              <Link className="feat__more" href={f.href}>
                {f.href.startsWith("/app") ? "See it live on the desk" : "See the code"}
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Narrow screens: the same copy as a stacked list, a strip under each. */}
      <ol className="feat__stack">
        {FEATURES.map((x, n) => (
          <li key={x.title} className="feat__item">
            <p className="feat__item-meta">
              <span className="feat__n">{String(n + 1).padStart(2, "0")}</span>
              <span className="tag">{x.tag}</span>
            </p>
            <h3 className="feat__item-t">{x.title}</h3>
            <p className="feat__item-b">{x.body}</p>
            <Strip lines={x.lines.slice(0, 2)} />
          </li>
        ))}
      </ol>
    </div>
  );
}
