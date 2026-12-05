import React from "react";
import { useCurrentFrame, interpolate } from "remotion";
import { P, mono } from "../theme";
import { clamp } from "../ui/motion";
import { Flap, Line, Meta, Panel, Row, Settle, Shot, Tile, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { OC, ST, short, useCue } from "./common";

const U = OC.unichain;
const score = ST.hook.score as number; // 46, pushed in block 65747133
const fee = U.live.currentFee as number; // 4870 = 500 + 46 × 95

/** The same score drives a Uniswap v4 dynamic-fee hook on Unichain, with a fail-safe. */
export const Uniswap: React.FC = () => {
  const { rel } = useCue("uniswap");
  const f = useCurrentFrame();
  const s2 = rel("When") - 8, s3 = rel("If") - 8;
  const rise = interpolate(f, [rel("fee") - 4, rel("rises") + 10], [0, 1], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) });
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <div style={{ position: "absolute", left: 0, right: 0, top: 250, display: "flex", justifyContent: "center", gap: 28 }}>
          <div style={{ opacity: ease(f, rel("Uniswap") - 6) }}><Tile src="logos/uniswap.png" mode="light" size={130} logoH={118} /></div>
          <div style={{ opacity: ease(f, rel("Unichain.") - 6) }}><Tile src="logos/unichain-mark.svg" mode="light" size={130} logoH={64} bg="#14120f" /></div>
        </div>
        <Line text="The same score runs a Uniswap v4 hook on Unichain." mode="light" at={0} times={[rel("The"), rel("same"), rel("score"), rel("runs"), rel("a"), rel("Uniswap"), rel("v4"), rel("hook"), rel("on"), rel("Unichain.")]} y={440} size={64} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 620, textAlign: "center", fontFamily: mono, fontSize: 28, color: P.paperDim, opacity: ease(f, rel("hook") + 2) }}>
          ParityLvrShieldHook · {short(U.live.hook, 6, 4)}
        </div>
      </Shot>

      <Shot from={s2} to={s3} mode="dark">
        <Line text="When flow turns toxic, the pool's fee rises with it." mode="dark" at={0} times={[rel("When"), rel("flow"), rel("turns"), rel("toxic,"), rel("the"), rel("pool's"), rel("fee"), rel("rises"), rel("with"), rel("it.")]} y={110} size={56} />
        <div style={{ position: "absolute", left: 360, top: 300, opacity: ease(f, rel("toxic,") - 6) }}><Meta mode="dark">toxicity score</Meta></div>
        <Flap value={String(score)} at={rel("toxic,") - 4} mode="dark" size={150} x={360} y={340} />
        <div style={{ position: "absolute", left: 1010, top: 300, opacity: ease(f, rel("fee") - 6) }}><Meta mode="dark">swap fee, set by the hook</Meta></div>
        <Flap value={(fee / 10000).toFixed(3) + "%"} at={rel("fee") - 2} mode="dark" size={150} x={1010} y={340} hot />
        <div style={{ position: "absolute", left: 360, top: 600, width: 1200, height: 6, background: P.lineFaint }}>
          <div style={{ height: 6, width: `${(fee / 10000) * 100 * rise}%`, background: P.accent }} />
        </div>
        <div style={{ position: "absolute", left: 360, top: 630, width: 1200, display: "flex", justifyContent: "space-between", opacity: ease(f, rel("rises")) }}>
          <Meta mode="dark">0.05% at score 0</Meta>
          <Meta mode="dark" style={{ color: P.strong }}>fee = 500 + 95 × score</Meta>
          <Meta mode="dark">1.00% at score 100</Meta>
        </div>
      </Shot>

      <Shot from={s3} mode="light">
        <Line text="If the signal goes stale, it falls back to safe." mode="light" at={0} times={[rel("If"), rel("the", 2), rel("signal"), rel("goes"), rel("stale,"), rel("it", 1), rel("falls"), rel("back"), rel("to"), rel("safe.")]} y={90} size={54} />
        <Settle at={0} rot={8}>
          <Browser name="uniscan" width={1000} left={120} top={220} light />
        </Settle>
        <Panel mode="light" x={1180} y={300} w={620} at={rel("stale,") - 4} title="Fail-safe" meta="in the hook">
          <Row mode="light" size={20} at={rel("stale,") - 2} done={rel("falls")} state="warn" label="No fresh score" value="stale" />
          <Row mode="light" size={20} at={rel("falls") - 2} done={rel("safe.")} state="ok" label="Fee jumps to the cap" value="1.00%" strong />
          <Row mode="light" size={20} at={rel("safe.")} done={rel("safe.") + 8} state="none" label="LPs stay protected" value="StaleOracleFailSafe" />
        </Panel>
      </Shot>
    </>
  );
};
