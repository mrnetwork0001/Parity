import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Line, Meta, Panel, Row, Settle, Shot, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { OC, ST, short, useCue } from "./common";

const M = ST.mandate;
const owner = OC.evm.ens_register.from as string;

/** The limits live on ENS: four of them, and a kill switch only the owner holds. */
export const Ens: React.FC = () => {
  const { rel } = useCue("ens");
  const f = useCurrentFrame();
  const s2 = rel("A") - 8, s3 = rel("The", 1) - 8;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <div style={{ position: "absolute", left: 0, right: 0, top: 240, display: "flex", justifyContent: "center", opacity: ease(f, rel("Its") - 6) }}>
          <Img src={staticFile("logos/ens-white.svg")} style={{ height: 120 }} />
        </div>
        <Line text="Its limits live on ENS." mode="dark" at={0} times={[rel("Its"), rel("limits"), rel("live"), rel("on"), rel("ENS.")]} y={420} size={76} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, textAlign: "center", fontFamily: mono, fontSize: 44, color: P.accent, opacity: ease(f, rel("ENS.") - 2), letterSpacing: "-0.01em" }}>{M.ensName}</div>
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <Line text="A $20 cap. 60 bps slippage. One pool. A kill switch." mode="light" at={0} times={[rel("A"), rel("twenty"), rel("cap,"), rel("sixty"), rel("sixty") + 6, rel("slippage"), rel("one"), rel("pool,"), rel("kill") - 4, rel("kill"), rel("switch")]} y={100} size={54} />
        <Panel mode="light" x={360} y={240} w={1200} at={s2 + 2} title={M.ensName} meta={`ENS text records · block ${M.updatedAtBlock}`}>
          <Row mode="light" at={rel("twenty") - 6} done={rel("cap,")} state="ok" label="Max trade size" value={`$${M.maxNotionalUsd}`} strong />
          <Row mode="light" at={rel("sixty") - 6} done={rel("ceiling")} state="ok" label="Slippage ceiling" value={`${M.maxSlippageBps} bps`} strong />
          <Row mode="light" at={rel("one") - 6} done={rel("pool,")} state="ok" label="Allowed pool" value={M.allowedPools[0]} strong />
          <Row mode="light" at={rel("kill") - 6} done={rel("owner")} state="warn" label="Kill switch · only the owner can flip it" value={short(owner, 6, 4)} strong />
        </Panel>
        <div style={{ position: "absolute", left: 360, top: 800, width: 1200, display: "flex", justifyContent: "space-between", opacity: ease(f, rel("holds.") - 4) }}>
          <Meta mode="light">ERC-8004 agent #{M.agentId}</Meta>
          <Meta mode="light">Hedera account {M.hederaAccountId}</Meta>
        </div>
      </Shot>

      <Shot from={s3} mode="dark">
        <Line text="The agent reads them every cycle." mode="dark" at={0} times={[rel("The", 1), rel("agent"), rel("reads"), rel("them"), rel("every"), rel("cycle.")]} y={90} size={56} />
        <Settle at={0} rot={-8}>
          <Browser name="identity" width={1180} left={370} top={220} startFrom={40} />
        </Settle>
      </Shot>
    </>
  );
};
