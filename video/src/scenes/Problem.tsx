import React from "react";
import { useCurrentFrame, interpolate } from "remotion";
import { P, mono } from "../theme";
import { clamp } from "../ui/motion";
import { Flap, Line, Mark, Meta, Panel, Row, Shot, ease } from "../ui/kit";
import { OC, useCue } from "./common";

const V = OC.hcs.veto; // the real gap, Dec 5 14:25 UTC
const venue = V.payload.venuePx as number;
const ref = V.payload.refPx as number;
const gapBps = Math.round(((ref - venue) / ref) * 10_000);

/** Opens on the problem: stale pool prices cost LPs, shown with the real HBAR/USDC gap; agents now trade into it. */
export const Problem: React.FC = () => {
  const { rel } = useCue("problem");
  const f = useCurrentFrame();
  const s2 = rel("On") - 8, s3 = rel("Fast") - 8, s4 = rel("Now") - 8;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Line text="Liquidity providers lose money whenever a pool's price goes stale." mode="dark" at={0} width={1500} times={[rel("Liquidity"), rel("providers"), rel("lose"), rel("money"), rel("whenever"), rel("a"), rel("pool's"), rel("price"), rel("goes"), rel("stale.")]} y={190} size={64} />
        <Mark x={960} y={650} w={360} mode="dark" at={4} drift={interpolate(f, [rel("stale.") - 12, rel("stale.") + 8], [0, 1.5], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) })} hot={1} />
        <div style={{ position: "absolute", left: 1170, top: 550, opacity: ease(f, rel("stale.") + 2) }}>
          <svg width={60} height={180}><path d="M10 6 H40 V170 H10" stroke={P.negative} strokeWidth={2} fill="none" /></svg>
        </div>
        <div style={{ position: "absolute", left: 1245, top: 620, fontFamily: mono, fontSize: 26, color: P.negative, opacity: ease(f, rel("stale.") + 6) }}>stale</div>
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <div style={{ position: "absolute", left: 0, right: 0, top: 96, textAlign: "center", opacity: ease(f, rel("December") - 6) }}>
          <Meta mode="light">Hedera mainnet · 5 December 2026 · 14:25 UTC</Meta>
        </div>
        <Line text="4.47 cents on SaucerSwap. 4.54 everywhere else." mode="light" at={0} times={[rel("four"), rel("cents"), rel("on"), rel("SaucerSwap,"), rel("four", 2), rel("everywhere"), rel("else.")]} y={150} size={56} />
        <div style={{ position: "absolute", left: 300, top: 340, width: 600, textAlign: "center", opacity: ease(f, rel("four") - 8) }}>
          <Meta mode="light">SaucerSwap V2 pool · HBAR/USDC</Meta>
        </div>
        <Flap value={`$${venue.toFixed(5)}`} at={rel("four") - 4} mode="light" size={84} x={330} y={390} />
        <div style={{ position: "absolute", left: 1020, top: 340, width: 600, textAlign: "center", opacity: ease(f, rel("four", 2) - 8) }}>
          <Meta mode="light">Reference · median of Kraken, CoinGecko</Meta>
        </div>
        <Flap value={`$${ref.toFixed(5)}`} at={rel("four", 2) - 4} mode="light" size={84} x={1050} y={390} />
        <Mark x={960} y={740} w={190} mode="light" at={s2} drift={1.1} hot={1} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 860, textAlign: "center", fontFamily: mono, fontSize: 26, color: P.negativeOnPaper, opacity: ease(f, rel("else.") - 2) }}>pool {gapBps} bps below the market</div>
      </Shot>

      <Shot from={s3} to={s4} mode="dark">
        <Line text="Fast traders take that gap." mode="dark" at={0} times={[rel("Fast"), rel("traders"), rel("take"), rel("that"), rel("gap.")]} y={200} size={72} />
        <Panel mode="dark" x={460} y={400} w={1000} at={s3 + 2} title="One arbitrage" meta="illustration">
          <Row mode="dark" at={rel("take") - 6} done={rel("take") + 2} state="no" label="Buy HBAR from the pool" value={`$${venue.toFixed(5)}`} strong />
          <Row mode="dark" at={rel("that") - 4} done={rel("gap.") + 2} state="no" label="Sell it at the market" value={`$${ref.toFixed(5)}`} strong />
          <Row mode="dark" at={rel("gap.")} done={rel("gap.") + 8} state="none" label="Paid by the liquidity provider" value={<span style={{ color: P.negative }}>{gapBps} bps</span>} strong />
        </Panel>
      </Shot>

      <Shot from={s4} mode="light">
        <Line text="Now AI agents trade it too, with nothing checking first." mode="light" at={0} times={[rel("Now"), rel("AI"), rel("agents"), rel("trade"), rel("it"), rel("too,"), rel("with"), rel("nothing"), rel("checking"), rel("first.")]} y={150} size={56} />
        <Panel mode="light" x={460} y={340} w={1000} at={s4 + 4} title="Agent orders into HBAR/USDC" meta="illustration">
          {[0, 1, 2].map((i) => (
            <Row key={i} mode="light" at={rel("agents") + i * 8} done={rel("nothing") + i * 4} state="none" label={`Agent ${i + 1} · swap`} value={<span style={{ color: P.negativeOnPaper }}>no check</span>} />
          ))}
        </Panel>
        <div style={{ position: "absolute", left: 0, right: 0, top: 740, textAlign: "center", opacity: ease(f, rel("checking") - 4) }}>
          <Meta mode="light">no limit · no veto · no record</Meta>
        </div>
      </Shot>
    </>
  );
};
