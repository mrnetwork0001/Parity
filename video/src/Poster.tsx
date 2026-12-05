import React from "react";
import { AbsoluteFill } from "remotion";
import { P, mono, sans, serif } from "./theme";
import { Mark, Wordmark } from "./ui/kit";
import onchain from "../data/onchain.json";

const V = (onchain as any).hcs.veto;

/** Thumbnail: the drifted mark, the real veto, and the line. */
export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: P.page, color: P.strong, fontFamily: sans, overflow: "hidden" }}>
    <Wordmark x={96} y={84} size={70} mode="dark" />
    <div style={{ position: "absolute", left: 90, top: 300, fontWeight: 300, fontSize: 150, lineHeight: 0.98, letterSpacing: "-0.05em" }}>
      <div>The LP desk</div>
      <div>that pays its</div>
      <div>own <span style={{ fontFamily: serif, fontStyle: "italic", fontWeight: 400, color: P.accent }}>way.</span></div>
    </div>
    <div style={{ position: "absolute", left: 96, top: 920, fontFamily: mono, fontSize: 30, color: P.muted }}>Autonomous LP risk desk · live on Hedera mainnet</div>
    <Mark x={1530} y={470} w={380} mode="dark" drift={1.3} at={-200} />
    <div style={{ position: "absolute", left: 1290, top: 690, width: 480, padding: "14px 0", border: `7px solid ${P.negative}`, color: P.negative, fontFamily: mono, fontWeight: 500, fontSize: 60, letterSpacing: "0.12em", textAlign: "center", transform: "rotate(-6deg)" }}>VETOED</div>
    <div style={{ position: "absolute", left: 1290, top: 830, width: 480, textAlign: "center", fontFamily: mono, fontSize: 24, color: P.muted }}>toxicity {V.payload.toxicityScore} · HCS #{V.sequenceNumber}</div>
  </AbsoluteFill>
);
