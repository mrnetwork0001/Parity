import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Flap, Line, Meta, Panel, Pill, Settle, Shot, StampPress, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { OC, useCue, utc } from "./common";

const T = OC.hedera.trade_sell;
const X = OC.hcs.exec_sell.payload;
const usdcIn = (T.tokenTransfers as { token: string; account: string; amount: number }[]).find((t) => t.token === "0.0.456858" && t.account === "0.0.10977343" && t.amount > 0)!.amount / 1e6;

/** Every check passes, it trades: the real SELL_HBAR swap on SaucerSwap V2. */
export const Trade: React.FC = () => {
  const { rel } = useCue("trade");
  const f = useCurrentFrame();
  const s2 = rel("At") - 8, s3 = rel("at", 1) - 8;
  return (
    <>
      <Shot from={0} to={s2} mode="dark" shake={[rel("trades") + 4]}>
        <Line text="When every check passes, it trades on mainnet." mode="dark" at={0} times={[rel("When"), rel("every"), rel("check"), rel("passes,"), rel("it"), rel("trades"), rel("on"), rel("mainnet.")]} y={220} size={60} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 400, display: "flex", justifyContent: "center", gap: 18 }}>
          {Array.from({ length: 8 }).map((_, i) => {
            const on = ease(f, rel("every") + i * 3, 8);
            return (
              <div key={i} style={{ width: 70, height: 70, background: on > 0.5 ? P.positive : P.raised, boxShadow: `0 0 0 1px ${P.line}`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${0.9 + 0.1 * on})` }}>
                {on > 0.5 ? <svg width={34} height={34} viewBox="0 0 26 26"><path d="M6.5 13.5l4.4 4.2L19.8 8.6" stroke={P.ink} strokeWidth={2.8} fill="none" strokeLinecap="square" /></svg> : null}
              </div>
            );
          })}
        </div>
        <StampPress at={rel("trades") + 4} text="APPROVED" color={P.accent} x={960} y={740} size={56} rot={-5} mode="dark" />
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <Line text="At 4:51 PM, it sold 112 HBAR for just under 5 USDC." mode="light" at={0} times={[rel("At"), rel("four"), rel("PM,"), rel("it"), rel("sold"), rel("hundred"), rel("HBAR"), rel("for"), rel("just"), rel("under"), rel("five"), rel("USDC,")]} y={100} size={54} />
        <Panel mode="light" x={260} y={250} w={1400} h={520} at={s2 + 2} title="Swap · SaucerSwap V2 · HBAR/USDC" meta={`Hedera mainnet · ${utc(T.consensusTimestamp)}`}>
          <div style={{ position: "relative", height: 420 }}>
            <div style={{ position: "absolute", left: 40, top: 70, opacity: ease(f, rel("sold") - 6) }}><Meta mode="light">sold</Meta></div>
            <Flap value={X.amountIn.toFixed(2)} at={rel("hundred") - 4} mode="light" size={96} x={40} y={110} />
            <div style={{ position: "absolute", left: 40, top: 240, fontFamily: mono, fontSize: 30, color: P.paperDim, opacity: ease(f, rel("HBAR") - 2) }}>HBAR</div>
            <svg width={120} height={30} style={{ position: "absolute", left: 610, top: 150, opacity: ease(f, rel("for") - 2) }}>
              <path d="M0 15 H108 M98 5 L112 15 L98 25" stroke={P.paperInk} strokeWidth={2.5} fill="none" />
            </svg>
            <div style={{ position: "absolute", left: 790, top: 70, opacity: ease(f, rel("just") - 6) }}><Meta mode="light">received</Meta></div>
            <Flap value={usdcIn.toFixed(3)} at={rel("five") - 4} mode="light" size={96} x={790} y={110} />
            <div style={{ position: "absolute", left: 790, top: 240, fontFamily: mono, fontSize: 30, color: P.paperDim, opacity: ease(f, rel("USDC,") - 2) }}>USDC</div>
            <div style={{ position: "absolute", left: 40, right: 40, top: 330, borderTop: `1px solid ${P.paperLine}`, paddingTop: 18, display: "flex", justifyContent: "space-between", opacity: ease(f, rel("USDC,") + 4) }}>
              <Meta mode="light">tx {T.transactionId}</Meta>
              <Meta mode="light">{T.result}</Meta>
            </div>
          </div>
        </Panel>
      </Shot>

      <Shot from={s3} mode="dark">
        <Line text="At six basis points of cost." mode="dark" at={0} times={[rel("at", 1), rel("six"), rel("basis"), rel("points"), rel("of"), rel("cost.")]} y={90} size={56} />
        <Settle at={0} rot={8}>
          <Browser name="scan_trade" width={1180} left={370} top={220} startFrom={20} />
        </Settle>
        <div style={{ position: "absolute", left: 1330, top: 880, opacity: ease(f, rel("cost.") - 4), transform: `scale(${0.9 + 0.1 * ease(f, rel("cost.") - 4)})` }}>
          <Pill mode="dark" hot style={{ fontSize: 26, padding: "12px 22px" }}>{X.costBps} bps cost</Pill>
        </div>
      </Shot>
    </>
  );
};
