import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Line, Panel, Row, Settle, Shot, Tile, ease } from "../ui/kit";
import { Browser, markOf } from "../ui/Footage";
import { ST, useCue } from "./common";

const PR = ST.pricing.pricesUsd as Record<string, number>;

/** It sells what it knows: priced endpoints, the 402 with two rails, then a HashPack payment in the app. */
export const Sell: React.FC = () => {
  const { rel } = useCue("sell");
  const f = useCurrentFrame();
  const s2 = rel("Any") - 8, s3 = rel("People") - 8;
  // buy clip: the overlay is already open at the cut, Connect lands on "HashPack", the QR follows
  const hold = rel("HashPack") - markOf("buy", "buy.connect");
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="And it sells what it knows." mode="dark" at={0} times={[rel("And"), rel("it"), rel("sells"), rel("what"), rel("it", 1), rel("knows.")]} y={240} size={64} />
        <div style={{ position: "absolute", left: 560, top: 420, width: 800 }}>
          {Object.entries(PR).map(([k, v], i) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "16px 0", borderTop: `1px solid ${P.line}`, fontFamily: mono, fontSize: 26, color: P.bone, opacity: ease(f, rel("sells") + i * 5, 10) }}>
              <span>POST /{k}</span>
              <span style={{ color: P.strong }}>${v.toFixed(4)}</span>
            </div>
          ))}
        </div>
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <Line text="Any agent can buy a quote for a cent or two, over x402." mode="light" at={0} times={[rel("Any"), rel("agent"), rel("can"), rel("buy"), rel("a"), rel("quote"), rel("for"), rel("a", 1), rel("cent"), rel("or"), rel("two,"), rel("over"), rel("x402.")]} y={100} size={52} />
        <div style={{ position: "absolute", left: 360, top: 236, opacity: ease(f, rel("x402.") - 8) }}>
          <Tile src="logos/x402.svg" mode="light" size={84} logoH={34} />
        </div>
        <Panel mode="light" x={360} y={330} w={1200} at={rel("toxicity") - 6} title="402 Payment Required" meta="POST /toxicity-quote">
          <Row mode="light" at={rel("cent") - 6} done={rel("USDC")} state="ok" label="Hedera mainnet · USDC 0.0.456858" value={`$${PR["toxicity-quote"].toFixed(4)}`} strong />
          <Row mode="light" at={rel("over") - 6} done={rel("x402.")} state="ok" label="Base · USDC · for EVM agent wallets" value={`$${PR["toxicity-quote"].toFixed(4)}`} strong />
          <Row mode="light" at={rel("facilitator") - 6} done={rel("pays")} state="ok" label="Fee payer · Blocky402 0.0.10571514" value="settles on Hedera" strong />
          <Row mode="light" at={rel("gas.") - 6} done={rel("gas.") + 4} state="none" label="Buyer needs" value={<span style={{ color: P.accentOnPaper }}>no HBAR for gas</span>} strong />
        </Panel>
      </Shot>

      <Shot from={s3} mode="dark">
        <div style={{ position: "absolute", left: 160, top: 74, opacity: ease(f, rel("HashPack") - 8) }}>
          <Tile src="logos/hashpack-mark.png" mode="dark" size={84} />
        </div>
        <Line text="People can pay with HashPack, right in the app." mode="dark" at={0} x={276} align="left" width={1500} times={[rel("People"), rel("can", 1), rel("pay"), rel("with"), rel("HashPack,"), rel("right"), rel("in"), rel("the", 2), rel("app.")]} y={86} size={54} />
        <Settle at={0} rot={-8}>
          <Browser name="buy" width={1180} left={370} top={220} hold={hold} />
        </Settle>
      </Shot>
    </>
  );
};
