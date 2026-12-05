import React from "react";
import { Img, staticFile, useCurrentFrame, interpolate } from "remotion";
import { P, mono } from "../theme";
import { clamp } from "../ui/motion";
import { Line, Mark, Meta, Shot, ease } from "../ui/kit";
import { useCue } from "./common";

/** Official marks, each in the version made for dark grounds (x402 sits on white, as published). */
const LOGOS: { src: string; h: number; bg?: string }[] = [
  { src: "logos/hedera-white.png", h: 30 },
  { src: "logos/ens-white.svg", h: 40 },
  { src: "logos/uniswap.png", h: 56 },
  { src: "logos/unichain-mark.svg", h: 34 },
  { src: "logos/hashpack-white.svg", h: 30 },
  { src: "logos/saucerswap.png", h: 40 },
  { src: "logos/x402.svg", h: 26, bg: "#ffffff" },
];

/** The bars sit level: the mark, the name, the line, and where it runs. */
export const Close: React.FC = () => {
  const { rel, dur } = useCue("close");
  const f = useCurrentFrame();
  const fade = interpolate(f, [dur - 24, dur - 2], [1, 0], clamp);
  return (
    <Shot from={0} mode="dark">
      <div style={{ position: "absolute", inset: 0, opacity: fade }}>
        <Mark x={960} y={250} w={170} mode="dark" drift={interpolate(f, [0, rel("Parity.") + 8], [0.6, 0], clamp)} at={-10} />
        <Line text="Parity." mode="dark" at={0} times={[rel("Parity.")]} y={330} size={120} weight={400} />
        <Line text="The LP desk that pays its own way." mode="dark" at={0} times={[rel("The"), rel("LP"), rel("desk"), rel("that"), rel("pays"), rel("its"), rel("own"), rel("way.")]} y={510} size={60} accent={{ "way.": P.accent }} italic={["way."]} />
        <Line text="Running now on Hedera mainnet." mode="dark" at={0} times={[rel("Running"), rel("now"), rel("on"), rel("Hedera"), rel("mainnet.")]} y={620} size={40} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 712, textAlign: "center", fontFamily: mono, fontSize: 30, color: P.accent, opacity: ease(f, rel("Running") - 4) }}>parity.mrnetwork.tech</div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 810, display: "flex", justifyContent: "center", alignItems: "center", gap: 14 }}>
          {LOGOS.map((l, i) => (
            <div key={l.src} style={{ height: 76, minWidth: 76, padding: "0 18px", background: l.bg ?? P.raised, boxShadow: `0 0 0 1px ${P.line}`, display: "flex", alignItems: "center", justifyContent: "center", opacity: ease(f, rel("mainnet.") - 6 + i * 2, 12) }}>
              <Img src={staticFile(l.src)} style={{ height: l.h, width: "auto" }} />
            </div>
          ))}
        </div>
        <div style={{ position: "absolute", left: 0, right: 0, top: 930, textAlign: "center", opacity: ease(f, rel("mainnet.") + 10) }}>
          <Meta mode="dark">ETHGlobal Agentic Markets · December 2026</Meta>
        </div>
      </div>
    </Shot>
  );
};
