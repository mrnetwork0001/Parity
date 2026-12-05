import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { P } from "../theme";
import { clamp } from "../ui/motion";
import { Line, Mark, Shot, ease } from "../ui/kit";
import { useCue } from "./common";

/** The bars pull level and lock into the mark: Parity, and the tagline. */
export const Turn: React.FC = () => {
  const { rel } = useCue("turn");
  const f = useCurrentFrame();
  const t = rel("Parity");
  const drift = interpolate(f, [0, t + 6], [1.5, 0], { ...clamp, easing: (x) => 1 - Math.pow(1 - x, 3) });
  const settle = ease(f, t + 6, 18);
  return (
    <Shot from={0} mode="dark">
      <Mark x={960} y={360 - 40 * settle} w={260 - 60 * settle} mode="dark" drift={drift} hot={1} at={-30} />
      <Line text="Parity is that check." mode="dark" at={0} times={[rel("Parity"), rel("is"), rel("that"), rel("check.")]} y={470} size={88} weight={400} />
      <Line text="The LP desk that pays its own way." mode="dark" at={0} times={[rel("The"), rel("LP"), rel("desk"), rel("that", 1), rel("pays"), rel("its"), rel("own"), rel("way.")]} y={640} size={60} accent={{ "way.": P.accent }} italic={["way."]} />
    </Shot>
  );
};
