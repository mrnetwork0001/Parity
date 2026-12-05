import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Line, Meta, Panel, Row, Settle, Shot, StampPress, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { OC, useCue } from "./common";

const A = OC.hcs.anchor_273;
const H = A.payload.decisionProofHash as string;

/** Each quote carries its age and its proof; the proof checks out against Hedera. */
export const Proof: React.FC = () => {
  const { rel } = useCue("proof");
  const f = useCurrentFrame();
  const s2 = rel("the") - 8, s3 = rel("A") - 8;
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Every quote says how old it is, and carries its proof." mode="light" at={0} times={[rel("Every"), rel("quote"), rel("says"), rel("how"), rel("old"), rel("it"), rel("is,"), rel("and"), rel("carries"), rel("its"), rel("proof:")]} y={100} size={54} />
        <Panel mode="light" x={410} y={260} w={1100} at={4} title="Paid quote" meta="x-parity-quote-id: q_6ee7397f2139885f">
          <Row mode="light" at={rel("old") - 6} done={rel("old") + 4} state="ok" label="Age at sale" value="13.3 s" strong />
          <Row mode="light" at={rel("old") + 2} done={rel("it") + 6} state="none" label="Refused if older than" value="180 s · no charge" />
          <Row mode="light" at={rel("carries") - 4} done={rel("proof:")} state="ok" label="decisionProofHash" value={H.slice(0, 24) + "…"} strong />
        </Panel>
      </Shot>

      <Shot from={s2} to={s3} mode="dark" shake={[rel("stamped") - 12]}>
        <Line text="The exact data behind the hash, and where Hedera stamped it." mode="dark" at={0} times={[rel("the"), rel("exact"), rel("data"), rel("behind"), rel("the", 1), rel("hash,"), rel("and", 1), rel("where"), rel("Hedera"), rel("stamped"), rel("it.", 1)]} y={70} size={48} />
        <Settle at={0} rot={8}>
          <Browser name="verify" width={1000} left={120} top={200} startFrom={30} cams={[{ f: 0, z: 1 }, { f: 50, rect: { x: 0, y: 20, w: 1000, h: 480 }, z: 1.55 }]} />
        </Settle>
        <Panel mode="dark" x={1180} y={260} w={620} at={rel("data") - 4} title="Check" meta="anyone can run it">
          <Row mode="dark" size={20} at={rel("data") - 2} done={rel("hash,")} state="ok" label="sha256 of the payload" value={H.slice(0, 10) + "…"} />
          <Row mode="dark" size={20} at={rel("where") - 4} done={rel("Hedera") + 4} state="ok" label={`HCS message #${A.sequenceNumber}`} value={A.timestampISO.slice(11, 19)} />
          <Row mode="dark" size={20} at={rel("Hedera") + 2} done={rel("stamped")} state="ok" label="same hash on chain" value="match" />
        </Panel>
        <StampPress at={rel("stamped") - 12} text="VERIFIED" color={P.accent} x={1490} y={900} size={50} mode="dark" />
      </Shot>

      <Shot from={s3} mode="light">
        <Line text="A buyer can check it without trusting us." mode="light" at={0} times={[rel("A"), rel("buyer"), rel("can"), rel("check"), rel("it", 2), rel("without"), rel("trusting"), rel("us.")]} y={380} size={76} accent={{ check: P.accentOnPaper }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, textAlign: "center", fontFamily: mono, fontSize: 26, color: P.paperDim, opacity: ease(f, rel("check") + 4) }}>
          GET /verify/decision/{H.slice(0, 16)}…
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 660, textAlign: "center", opacity: ease(f, rel("us.") - 2) }}>
          <Meta mode="light">recompute the hash, compare it with HCS message #{A.sequenceNumber}</Meta>
        </div>
      </Shot>
    </>
  );
};
