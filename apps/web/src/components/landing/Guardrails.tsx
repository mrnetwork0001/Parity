"use client";

import { useEffect, useRef, useState } from "react";
import { fmtNum, num, shortHash, str } from "@/lib/format";
import { useLanding } from "./LandingLive";

type Mandate = Record<string, unknown> | null;

const RULES: Array<{ name: string; title: string; rule: string; limit: (m: Mandate) => string }> = [
  { name: "ENS_MANDATE_ACTIVE", title: "ENS mandate active", rule: "Read from chain, not revoked, ENSIP-25 link verified. Unreadable means paused.", limit: () => "fail closed" },
  {
    name: "POOL_ALLOWLIST",
    title: "Pool allowlist",
    rule: "Only pools listed in the mandate can be touched.",
    limit: (m) => (Array.isArray(m?.allowedPools) ? `${m.allowedPools.length} pool${m.allowedPools.length === 1 ? "" : "s"}` : "mandate"),
  },
  { name: "NOTIONAL_CAP", title: "Notional cap", rule: "The trade or hedge size, never the whole position.", limit: (m) => (num(m?.maxNotionalUsd) !== null ? `≤ $${fmtNum(m?.maxNotionalUsd, 0)}` : "mandate") },
  { name: "LTV_CAP", title: "Loan-to-value", rule: "Projected after any hedge.", limit: (m) => (num(m?.maxLtvBps) !== null ? `≤ ${fmtNum((num(m?.maxLtvBps) ?? 0) / 100, 0)}%` : "mandate") },
  {
    name: "SLIPPAGE_CEILING",
    title: "Slippage ceiling",
    rule: "Proposed slippage within the mandate; the executor also refuses a worse quote.",
    limit: (m) => (num(m?.maxSlippageBps) !== null ? `≤ ${fmtNum(m?.maxSlippageBps, 0)} bp` : "mandate"),
  },
  { name: "QUANT_AGREEMENT", title: "Quant agreement", rule: "An LLM may only pick a trade the quant model also recommends, or hold.", limit: () => "LLM ⊆ quant" },
  {
    name: "POSITIVE_EV_GATE",
    title: "Positive EV",
    rule: "Expected 24 h net value after friction and LVR clears the floor.",
    limit: (m) => (num(m?.minRebalanceEvUsd) !== null ? `≥ $${fmtNum(m?.minRebalanceEvUsd, 2)}` : "mandate"),
  },
  { name: "TREASURY_SURVIVAL", title: "Treasury survival", rule: "In survival or shutdown no trade passes, whatever was proposed.", limit: () => "runway" },
];

type CheckState = "wait" | "run" | "pass" | "fail";

export function Guardrails() {
  const { status, set, real } = useLanding();
  const mandate = (real ? status?.mandate : null) as Mandate;
  const proof = real ? str(status?.latestDecision?.decisionProofHash) : null;
  const [step, setStep] = useState(-1);
  const plate = useRef<HTMLDivElement>(null);

  // The checks run one by one when the plate first comes into view.
  useEffect(() => {
    const el = plate.current;
    if (!el) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setStep(RULES.length);
      return;
    }
    let timer: ReturnType<typeof setInterval> | null = null;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting || timer) return;
        setStep(0);
        timer = setInterval(() => {
          setStep((s) => {
            if (s >= RULES.length) {
              if (timer) clearInterval(timer);
              return s;
            }
            return s + 1;
          });
        }, 300);
        io.disconnect();
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearInterval(timer);
    };
  }, []);

  const states: CheckState[] = RULES.map((r, i) => {
    if (step < 0 || i > step) return "wait";
    if (i === step && step < RULES.length) return "run";
    const c = set.checks.find((x) => x.name === r.name);
    return real && c?.passed === false ? "fail" : "pass";
  });
  const done = states.filter((s) => s === "pass" || s === "fail").length;
  const failed = states.filter((s) => s === "fail").length;

  return (
    <div className="plate" ref={plate}>
      <p className="plate__bar" id="checks-title">
        <span>
          <b>Eight checks</b>
          <i>·</i>Run in the kernel, in this order
        </span>
        <span>{real ? "Limits read from the live mandate" : "One failure vetoes the action"}</span>
      </p>
      <ol className="checks" aria-labelledby="checks-title">
        {RULES.map((r, i) => {
          const st = states[i] ?? "wait";
          return (
            <li key={r.name} data-check={st}>
              <span className="checks__n">{String(i + 1).padStart(2, "0")}</span>
              <span className="checks__name">{r.title}</span>
              <span className="checks__rule">{r.rule}</span>
              <span className="checks__limit">{r.limit(mandate)}</span>
              <span className="checks__state">{st === "wait" ? "--" : st === "run" ? "RUN" : st === "pass" ? "PASS" : "FAIL"}</span>
            </li>
          );
        })}
      </ol>
      <p className="checks__foot">
        <span>
          <span className="checks__tally">
            {done}/{RULES.length}
          </span>{" "}
          {failed ? `checked, ${failed} failed: vetoed` : "checked"}
        </span>
        <span>{proof ? `Proof ${shortHash(proof, 8, 6)}` : "SHA-256 proof to HCS"}</span>
      </p>
    </div>
  );
}
