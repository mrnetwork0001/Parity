import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Flap, Line, Meta, Panel, Pill, Row, Settle, Shot, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { OC, ST, useCue } from "./common";

const E = ST.economics;
const X = OC.hcs.x402;

/** Its own books: an outside buyer's payments in, on-chain costs out, builder payments excluded. */
export const Books: React.FC = () => {
  const { rel } = useCue("books");
  const f = useCurrentFrame();
  const s2 = rel("An") - 8, s3 = rel("Our") - 8;
  const rev = E.externalX402RevenueUsd as number, cost = E.onChainCostUsd as number;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="It keeps its own books." mode="dark" at={0} times={[rel("It"), rel("keeps"), rel("its"), rel("own"), rel("books.")]} y={440} size={84} />
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <Line text="An outside account bought over twenty quotes." mode="light" at={0} times={[rel("An"), rel("outside"), rel("account"), rel("bought"), rel("over"), rel("twenty"), rel("quotes:")]} y={90} size={54} />
        <div style={{ position: "absolute", left: 300, top: 250, opacity: ease(f, rel("account") - 6) }}><Meta mode="light">paid quotes from {X.externalPayers[0]}</Meta></div>
        <Flap value={String(X.external)} at={rel("twenty") - 4} mode="light" size={150} x={300} y={290} />
        <Panel mode="light" x={900} y={250} w={720} at={rel("about") - 6} title="Ledger" meta="read 18:32 UTC">
          <Row mode="light" at={rel("forty-five") - 4} done={rel("cents")} state="ok" label="Revenue in, over x402" value={`+$${rev.toFixed(2)}`} strong />
          <Row mode="light" at={rel("against") - 2} done={rel("cost.") - 4} state="no" label="Gas and swap costs on chain" value={`−$${cost.toFixed(2)}`} strong />
          <Row mode="light" at={rel("cost.")} done={rel("cost.") + 8} state="none" label="Net" value={<span style={{ color: P.positiveOnPaper }}>+${(rev - cost).toFixed(2)}</span>} strong />
        </Panel>
      </Shot>

      <Shot from={s3} mode="dark">
        <Line text="Our own test payments don't count." mode="dark" at={0} times={[rel("Our"), rel("own", 1), rel("test"), rel("payments"), rel("don't"), rel("count.")]} y={90} size={56} />
        <Settle at={0} rot={-8}>
          <Browser name="economics" width={1180} left={370} top={220} startFrom={60} />
        </Settle>
        <div style={{ position: "absolute", left: 1250, top: 880, opacity: ease(f, rel("count.") - 6) }}>
          <Pill mode="dark" style={{ fontSize: 22, padding: "12px 20px", color: P.strong, boxShadow: `0 0 0 1px ${P.accent}` }}>{X.builderExcluded} builder payments excluded</Pill>
        </div>
      </Shot>
    </>
  );
};
