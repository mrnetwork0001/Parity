/**
 * Readout frames: the lines the desk writes to HCS each cycle, laid out for the black readout plate.
 * Built from the live `/status` payload; when the agent has not reported yet, the same frames are
 * filled with sample values and the page says so ("Sample values"), never passing them off as live.
 */
import type { LooseStatus } from "@/lib/types";
import { humanize, num, str } from "@/lib/format";

export type Lvl = 1 | 2 | 3 | 4;
export interface RdLine {
  t: string;
  l?: Lvl;
}
export interface Frame {
  id: FrameId;
  hdr: [string, string];
  lines: RdLine[];
  ftr: [string, string];
}

export type FrameId = "read" | "score" | "propose" | "check" | "anchor";

export const FRAME_ORDER: FrameId[] = ["read", "score", "propose", "check", "anchor"];

export const FRAME_META: Record<FrameId, { n: string; label: string; caption: string; input: string }> = {
  read: {
    n: "01",
    label: "Read",
    caption: "The pool's own price, set against an independent reference: the gap is what arbitrageurs take from LPs.",
    input: "Mirror Node + Kraken + CoinGecko",
  },
  score: {
    n: "02",
    label: "Score",
    caption: "Volatility, skew and order flow become one toxicity score, a regime and the slippage that is still safe.",
    input: "Quant kernel",
  },
  propose: {
    n: "03",
    label: "Propose",
    caption: "An LLM, or the quant engine when money is tight, proposes one action. It can only propose.",
    input: "LLM or quant",
  },
  check: {
    n: "04",
    label: "Check",
    caption: "Eight deterministic checks run against the ENS mandate and the treasury. One failure vetoes the action.",
    input: "Risk kernel",
  },
  anchor: {
    n: "05",
    label: "Anchor",
    caption: "The verdict is hashed and written to Hedera Consensus Service before anything executes.",
    input: "HCS, then execute",
  },
};

/** Sample payload in the gateway's own shape; only used when no live snapshot exists. */
const SAMPLE = {
  snapshot: {
    saucerSwapPrice: 0.04684,
    referencePrice: 0.04671,
    referenceSource: "median(kraken,coingecko)",
    projected24hFeeAprBps: 3861,
    orderFlowImbalance: 0.12,
  },
  quote: {
    toxicityScore: 46.6,
    regime: "ELEVATED",
    ewmaAnnualizedVolPct: 189.8,
    crossVenueSkewBps: 11.7,
    maxSafeSlippageBps: 36,
    recommendedSplitCount: 2,
    recommendedDynamicFeeBps: 49,
    recommendedTickHalfWidth: 3840,
  },
  plan: { lpEdgeDailyPct: -0.0176, prob: 0.9999 },
  decision: {
    proposalSource: "QUANT_ONLY_CONSERVATION",
    finalAction: "HOLD",
    approved: true,
    notional: 0,
    rationale: "Fee yield < LVR: stay out of the pool",
    proof: "5bb127ef5ad56ce9a082ccac30c8e26ff6c682c0089ca30928141e1fc30ea6f0",
  },
};

// At most seven characters, so four checks fit on one 43-character readout line.
const CHECK_SHORT: Record<string, string> = {
  ENS_MANDATE_ACTIVE: "MANDATE",
  POOL_ALLOWLIST: "POOLS",
  NOTIONAL_CAP: "SIZE",
  LTV_CAP: "LTV",
  SLIPPAGE_CEILING: "SLIP",
  QUANT_AGREEMENT: "QUANT",
  POSITIVE_EV_GATE: "EV",
  TREASURY_SURVIVAL: "RUNWAY",
};
const CHECK_ORDER = Object.keys(CHECK_SHORT);

const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length));
const f = (v: number | null, d: number) => (v === null ? "n/a" : v.toFixed(d));
const signed = (v: number | null, d: number) => (v === null ? "n/a" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`);
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

export interface FrameSet {
  frames: Record<FrameId, Frame>;
  live: boolean;
  checks: Array<{ name: string; short: string; passed: boolean | null; detail: string | null }>;
}

export function buildFrames(s: LooseStatus | null, useLive: boolean): FrameSet {
  const snap = useLive ? s?.snapshot : null;
  const d = useLive ? s?.latestDecision : null;
  const q = d?.quote;
  const live = Boolean(useLive && snap && d);

  const mid = live ? num(snap?.saucerSwapPrice) : SAMPLE.snapshot.saucerSwapPrice;
  const ref = live ? num(snap?.referencePrice) : SAMPLE.snapshot.referencePrice;
  const refSrc = (live ? str(snap?.referenceSource) : SAMPLE.snapshot.referenceSource) ?? "reference";
  const feeApr = live ? num(snap?.projected24hFeeAprBps) : SAMPLE.snapshot.projected24hFeeAprBps;
  const ofi = live ? num(snap?.orderFlowImbalance) : SAMPLE.snapshot.orderFlowImbalance;
  const tox = live ? num(q?.toxicityScore) : SAMPLE.quote.toxicityScore;
  const regime = (live ? str(q?.regime) : SAMPLE.quote.regime) ?? "n/a";
  const vol = live ? num(q?.ewmaAnnualizedVolPct) : SAMPLE.quote.ewmaAnnualizedVolPct;
  const skew = live ? num(q?.crossVenueSkewBps) : SAMPLE.quote.crossVenueSkewBps;
  const safeSlip = live ? num(q?.maxSafeSlippageBps) : SAMPLE.quote.maxSafeSlippageBps;
  const split = live ? num(q?.recommendedSplitCount) : SAMPLE.quote.recommendedSplitCount;
  const dynFee = live ? num(q?.recommendedDynamicFeeBps) : SAMPLE.quote.recommendedDynamicFeeBps;
  const half = live ? num(q?.recommendedTickHalfWidth) : SAMPLE.quote.recommendedTickHalfWidth;
  const edge = live ? num(d?.plan?.lpEdgeDailyPct) : SAMPLE.plan.lpEdgeDailyPct;
  const cand = live ? (d?.plan?.rangeCandidates ?? []).find((c) => num(c?.halfWidthTicks) === half) : null;
  const pIn = live ? num(cand?.probInRange24h) : SAMPLE.plan.prob;
  const source = (live ? str(d?.proposalSource) : SAMPLE.decision.proposalSource) ?? "n/a";
  const action = (live ? str(d?.finalAction) : SAMPLE.decision.finalAction) ?? "n/a";
  const approved = live ? d?.approved === true : SAMPLE.decision.approved;
  const notional = live ? (num(d?.plan?.hedgeDeltaUsd) ?? 0) : SAMPLE.decision.notional;
  const rationaleRaw = (live ? str(d?.proposalRationale) : SAMPLE.decision.rationale) ?? "";
  const rationale = rationaleRaw.replace(/^Quant kernel:\s*/i, "").split(/[:;(]/)[0]?.trim() || "n/a";
  const proof = (live ? str(d?.decisionProofHash) : SAMPLE.decision.proof) ?? "";
  const topic = useLive ? str(s?.topics?.decision) : null;

  const skewSigned = mid !== null && ref !== null && ref > 0 ? ((mid - ref) / ref) * 10_000 : skew;

  const rawChecks = live ? (d?.checks ?? []) : [];
  const checks = CHECK_ORDER.map((name) => {
    const c = rawChecks.find((x) => str(x?.name) === name);
    return {
      name,
      short: CHECK_SHORT[name] ?? name,
      passed: live ? (c ? c.passed === true : null) : true,
      detail: c ? str(c.detail) : null,
    };
  });
  const passed = checks.filter((c) => c.passed === true).length;
  const mark = (p: boolean | null) => (p === null ? "--" : p ? "ok" : "NO");
  const ckLine = (from: number) =>
    checks
      .slice(from, from + 4)
      .map((c) => `${pad(c.short, 8)}${mark(c.passed)}`)
      .join(" ");

  const frames: Record<FrameId, Frame> = {
    read: {
      id: "read",
      hdr: ["READ  SAUCERSWAP V2", "HBAR/USDC"],
      lines: [
        { t: `MID   ${pad(f(mid, 6), 12)}REF   ${f(ref, 6)}`, l: 4 },
        { t: `SKEW  ${pad(`${signed(skewSigned, 1)} bp`, 12)}VOL   ${f(vol, 1)}% ann.`, l: 4 },
        { t: `FEES  ${pad(`${f(feeApr === null ? null : feeApr / 100, 1)}% APR`, 12)}FLOW  ${signed(ofi, 2)}`, l: 3 },
      ],
      ftr: [`ref ${clip(refSrc, 26)}`, "pool 0.0.3964804"],
    },
    score: {
      id: "score",
      hdr: ["SCORE  TOXICITY", regime.toUpperCase()],
      lines: [
        { t: `TOXICITY  ${tox === null ? "n/a" : Math.round(tox)}/100   ${regime.toUpperCase()}`, l: 4 },
        { t: `LP EDGE   ${signed(edge, 4)}%/day  ${edge !== null && edge < 0 ? "fees < σ²/8" : "fees > σ²/8"}`, l: 4 },
        { t: `SAFE SLIP ${pad(`${f(safeSlip, 0)} bp`, 8)}SPLIT x${f(split, 0)}`, l: 3 },
      ],
      ftr: [`hook fee ${f(dynFee, 0)} bp`, "x402 quote"],
    },
    propose: {
      id: "propose",
      hdr: ["PROPOSE", humanize(source).toUpperCase().slice(0, 22)],
      lines: [
        { t: `ACTION    ${pad(action, 12)}SIZE $${f(notional, 2)}`, l: 4 },
        { t: `RANGE     ±${f(half, 0)} ticks  P(in) ${pIn === null ? "n/a" : `${(pIn * 100).toFixed(1)}%`}`, l: 4 },
        { t: clip(rationale, 40), l: 2 },
      ],
      ftr: ["the model proposes", "code decides"],
    },
    check: {
      id: "check",
      hdr: ["CHECK  RISK KERNEL", `${live ? passed : 8}/8 PASS`],
      lines: [
        { t: ckLine(0), l: 3 },
        { t: ckLine(4), l: 3 },
        { t: `VERDICT   ${pad(action, 12)}${approved ? "APPROVED" : "VETOED"}`, l: 4 },
      ],
      ftr: ["pure functions", "same in, same hash"],
    },
    anchor: {
      id: "anchor",
      hdr: ["ANCHOR  HCS", "parity.decision.v1"],
      lines: [
        { t: `SHA-256 ${proof ? `${proof.slice(0, 12)}…${proof.slice(-8)}` : "n/a"}`, l: 4 },
        { t: `TOPIC   ${topic ?? "set HCS_DECISION_TOPIC_ID"}`, l: topic ? 4 : 2 },
        { t: "THEN    execute, book the fee as P&L", l: 3 },
      ],
      ftr: ["verify on HashScan", "mirror node"],
    },
  };

  return { frames, live, checks };
}

/** One station of the hero trace: what the desk did at that step, the value, and where it came from. */
export interface TraceStep {
  id: FrameId;
  n: string;
  label: string;
  value: string;
  note: string;
  hit?: boolean;
}
export interface Trace {
  live: boolean;
  no: string;
  when: string | null;
  steps: TraceStep[];
  tox: number | null;
  checks: Array<{ short: string; passed: boolean | null }>;
  verdict: string;
  vetoed: boolean;
  edge: string;
  edgeHit: boolean;
  proof: string;
  topic: string | null;
}

/**
 * The hero trace: the desk's latest decision followed through its five steps, one line each,
 * ending in the verdict. Live values when the agent has reported, labelled samples otherwise.
 */
export function buildTrace(s: LooseStatus | null, useLive: boolean): Trace {
  const set = buildFrames(s, useLive);
  const live = set.live;
  const snap = live ? s?.snapshot : null;
  const d = live ? s?.latestDecision : null;
  const q = d?.quote;

  const mid = live ? num(snap?.saucerSwapPrice) : SAMPLE.snapshot.saucerSwapPrice;
  const ref = live ? num(snap?.referencePrice) : SAMPLE.snapshot.referencePrice;
  const refSrc = (live ? str(snap?.referenceSource) : SAMPLE.snapshot.referenceSource) ?? "reference";
  const tox = live ? num(q?.toxicityScore) : SAMPLE.quote.toxicityScore;
  const regime = (live ? str(q?.regime) : SAMPLE.quote.regime) ?? "n/a";
  const vol = live ? num(q?.ewmaAnnualizedVolPct) : SAMPLE.quote.ewmaAnnualizedVolPct;
  const edge = live ? num(d?.plan?.lpEdgeDailyPct) : SAMPLE.plan.lpEdgeDailyPct;
  const source = (live ? str(d?.proposalSource) : SAMPLE.decision.proposalSource) ?? "n/a";
  const action = (live ? str(d?.finalAction) : SAMPLE.decision.finalAction) ?? "n/a";
  const approved = live ? d?.approved === true : SAMPLE.decision.approved;
  const rationaleRaw = (live ? str(d?.proposalRationale) : SAMPLE.decision.rationale) ?? "";
  const proof = (live ? str(d?.decisionProofHash) : SAMPLE.decision.proof) ?? "";
  const at = live ? num(d?.evaluatedAtMs) : null;
  const topic = useLive ? str(s?.topics?.decision) : null;

  const skew = mid !== null && ref !== null && ref > 0 ? ((mid - ref) / ref) * 10_000 : null;
  const passed = set.checks.filter((c) => c.passed === true).length;
  const failed = set.checks.filter((c) => c.passed === false).map((c) => c.short);
  // The rationale reads "Quant kernel: <numbers>: <plain verdict>"; the trace keeps the plain part.
  const plain = rationaleRaw.split(/:\s+/).pop()?.replace(/\.$/, "").trim() || "n/a";
  const date = at === null ? null : new Date(at);
  const meta = FRAME_META;

  return {
    live,
    no: proof ? proof.slice(0, 8).toUpperCase() : "n/a",
    when: date ? `${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC` : null,
    steps: [
      {
        id: "read",
        n: meta.read.n,
        label: meta.read.label,
        value: `${mid === null ? "n/a" : `$${mid.toFixed(6)}`}  vs  ${ref === null ? "n/a" : `$${ref.toFixed(6)}`}`,
        note: `pool vs ${clip(refSrc, 28)} · ${signed(skew, 0)} bp`,
        hit: skew !== null && Math.abs(skew) > 50,
      },
      {
        id: "score",
        n: meta.score.n,
        label: meta.score.label,
        value: `${tox === null ? "n/a" : Math.round(tox)}/100 ${humanize(regime).toLowerCase()}`,
        note: `quant kernel · vol ${f(vol, 0)}% a year`,
        hit: regime.toUpperCase() === "TOXIC",
      },
      { id: "propose", n: meta.propose.n, label: meta.propose.label, value: action, note: `${humanize(source).toLowerCase()} · ${clip(plain, 58)}` },
      {
        id: "check",
        n: meta.check.n,
        label: meta.check.label,
        value: failed.length ? `${passed}/8 · ${failed.join(", ")} failed` : `${passed}/8 pass`,
        note: "risk kernel against the ENS mandate",
        hit: failed.length > 0,
      },
      {
        id: "anchor",
        n: meta.anchor.n,
        label: meta.anchor.label,
        value: proof ? `${proof.slice(0, 10)}…${proof.slice(-6)}` : "n/a",
        note: topic ? `sha-256 to HCS topic ${topic}` : "sha-256 to Hedera Consensus Service",
      },
    ],
    tox,
    checks: set.checks.map((c) => ({ short: c.short, passed: c.passed })),
    verdict: approved ? action : "Vetoed",
    vetoed: !approved,
    edge: `LP edge ${signed(edge, 3)}% a day${edge !== null && edge < 0 ? ": fees lose to LVR" : ""}`,
    edgeHit: edge !== null && edge < 0,
    proof,
    topic,
  };
}
