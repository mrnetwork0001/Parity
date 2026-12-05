import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Line, Mark, Shot, ease } from "../ui/kit";
import { OC, ST, useCue } from "./common";

/** Three hard cuts, one claim each. */
export const Unique: React.FC = () => {
  const { rel } = useCue("unique");
  const f = useCurrentFrame();
  const s2 = rel("It", 1) - 6, s3 = rel("And") - 6;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="It knows when not to trade." mode="dark" at={0} times={[rel("It"), rel("knows"), rel("when"), rel("not"), rel("to"), rel("trade.")]} y={330} size={84} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 520, textAlign: "center", fontFamily: mono, fontSize: 30, color: P.negative, opacity: ease(f, rel("not")) }}>
          HOLD · decision #{OC.hcs.veto.sequenceNumber}
        </div>
        <Mark x={960} y={720} w={140} mode="dark" drift={1.2} at={rel("knows")} />
      </Shot>
      <Shot from={s2} to={s3} mode="light">
        <Line text="It earns from what it knows." mode="light" at={0} times={[rel("It", 1), rel("earns"), rel("from"), rel("what"), rel("it", 2), rel("knows.", 1)]} y={330} size={84} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 520, textAlign: "center", fontFamily: mono, fontSize: 30, color: P.positiveOnPaper, opacity: ease(f, rel("earns") + 4) }}>
          +${(ST.economics.externalX402RevenueUsd as number).toFixed(2)} USDC from an outside buyer
        </div>
      </Shot>
      <Shot from={s3} mode="dark">
        <Line text="And it proves every step on chain." mode="dark" at={0} times={[rel("And"), rel("it", 3), rel("proves"), rel("every"), rel("step"), rel("on"), rel("chain.")]} y={330} size={84} accent={{ "chain.": P.accent }} italic={["chain."]} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 520, textAlign: "center", fontFamily: mono, fontSize: 26, color: P.muted, opacity: ease(f, rel("step")) }}>
          {OC.hcs.anchor_273.payload.decisionProofHash}
        </div>
      </Shot>
    </>
  );
};
