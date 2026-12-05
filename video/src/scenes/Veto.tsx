import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Flap, Line, Meta, ON, Panel, Pill, Row, Shot, StampPress, ease } from "../ui/kit";
import { OC, useCue, utc } from "./common";

const V = OC.hcs.veto; // HCS decision #137, Dec 5 14:25:17 UTC

/** The check, working: the real veto anchored as HCS decision #137. */
export const Veto: React.FC = () => {
  const { rel } = useCue("veto");
  const f = useCurrentFrame();
  const s2 = rel("The") - 8;
  const stamp = rel("nothing") - 2;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <div style={{ position: "absolute", left: 0, right: 0, top: 130, textAlign: "center", opacity: ease(f, rel("At") - 6) }}>
          <Meta mode="dark">Hedera mainnet · decision #{V.sequenceNumber} · {utc(V.consensusTimestamp)}</Meta>
        </div>
        <Line text="At 2:25 PM, toxicity hit 98 out of 100." mode="dark" at={0} times={[rel("At"), rel("two"), rel("afternoon,"), rel("toxicity"), rel("hit"), rel("ninety-eight"), rel("out"), rel("of"), rel("hundred.")]} y={180} size={60} />
        <Flap value={(V.payload.toxicityScore as number).toFixed(2)} at={rel("ninety-eight") - 6} mode="dark" size={190} x="center" y={360} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 640, textAlign: "center", opacity: ease(f, rel("hundred.") - 2) }}>
          <Pill mode="dark" style={{ color: P.negative, boxShadow: `0 0 0 1px ${P.negative}`, fontSize: 22 }}>{V.payload.regime}</Pill>
        </div>
      </Shot>

      <Shot from={s2} mode="light" shake={[stamp]}>
        <Line text="The model wanted to trade. Two checks said no." mode="light" at={0} times={[rel("The"), rel("model"), rel("wanted"), rel("to"), rel("trade."), rel("Two", 1), rel("checks"), rel("said"), rel("no,")]} y={100} size={54} />
        <Panel mode="light" x={410} y={240} w={1100} at={s2} title={`Decision #${V.sequenceNumber}`} meta={`Hedera Consensus Service · ${utc(V.consensusTimestamp)}`}>
          <Row mode="light" at={rel("model") - 4} done={rel("trade.")} state="warn" label="Quant model proposes a trade" value={`EV +$${(V.payload.expectedNetEvUsd as number).toFixed(4)}`} strong />
          <Row mode="light" at={rel("Two", 1) - 6} done={rel("checks") + 4} state="no" label="Positive-EV gate" value="below the $0.01 floor" strong />
          <Row mode="light" at={rel("said") - 6} done={rel("no,")} state="no" label="Treasury survival" value="runway under 3 days" strong />
          <Row mode="light" at={rel("and") - 2} done={rel("nothing")} state="none" label="Final action" value="HOLD · nothing traded" />
        </Panel>
        <StampPress at={stamp} text="VETOED" color={ON("light").neg} x={1300} y={820} size={58} />
        <div style={{ position: "absolute", left: 410, top: 940, fontFamily: mono, fontSize: 18, color: P.paperDim, opacity: ease(f, rel("moved.")) }}>
          proof {String(V.payload.decisionProofHash).slice(0, 24)}…
        </div>
      </Shot>
    </>
  );
};
