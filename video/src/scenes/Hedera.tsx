import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Flap, Line, Meta, Panel, Row, Shot, ease } from "../ui/kit";
import { HCSW, OC, ST, useCue } from "./common";

const C = OC.hcs.counts;
const msgs = C.decisions.messages + C.pnl.messages + C.track.messages;
const gas = ST.economics.costByCategory.HEDERA_GAS as number;
const PAY = OC.hedera.pay_first_external;
const payUsd = (PAY.tokenTransfers as { token: string; amount: number }[]).find((t) => t.token === "0.0.456858")!.amount / 1e6;

/** Why Hedera: fixed sub-cent fees, consensus timestamps in seconds, native USDC for per-call payment. */
export const Hedera: React.FC = () => {
  const { rel } = useCue("hedera");
  const f = useCurrentFrame();
  const s2 = rel("Fees") - 8, s3 = rel("The") - 8, s4 = rel("And") - 8;
  const rows = HCSW.slice(4, 16);
  const t0 = s3 + 6;
  const shown = Math.max(0, Math.min(rows.length, Math.floor((f - t0) / 3)));
  const scroll = Math.max(0, shown - 7) * 44;
  return (
    <>
      <Shot from={0} to={s2} mode="dark">
        <Img src={staticFile("logos/hedera-white.png")} style={{ position: "absolute", left: 960 - 160, top: 300, height: 90, opacity: ease(f, rel("Hedera") - 8) }} />
        <Line text="Hedera is where that check belongs." mode="dark" at={0} times={[rel("Hedera"), rel("is"), rel("where"), rel("that"), rel("check"), rel("belongs.")]} y={520} size={76} accent={{ check: P.accent }} />
      </Shot>

      <Shot from={s2} to={s3} mode="light">
        <Line text="Fees are a fixed fraction of a cent, so every decision goes on chain." mode="light" at={0} width={1700} times={[rel("Fees"), rel("are"), rel("a"), rel("fixed"), rel("fraction"), rel("of"), rel("a", 1), rel("cent,"), rel("so"), rel("every"), rel("decision"), rel("goes"), rel("on"), rel("chain.")]} y={110} size={52} />
        <div style={{ position: "absolute", left: 330, top: 300, opacity: ease(f, rel("every") - 6) }}><Meta mode="light">messages Parity has written to Hedera</Meta></div>
        <Flap value={String(msgs)} at={rel("every") - 2} mode="light" size={130} x={330} y={340} />
        <div style={{ position: "absolute", left: 1020, top: 300, opacity: ease(f, rel("fixed") - 6) }}><Meta mode="light">all Hedera network fees, swaps included</Meta></div>
        <Flap value={`$${gas.toFixed(2)}`} at={rel("fraction") - 2} mode="light" size={130} x={1020} y={340} />
        <div style={{ position: "absolute", left: 330, top: 560, width: 1260, display: "flex", gap: 16, opacity: ease(f, rel("chain.") - 6) }}>
          {[["Decisions", C.decisions.topic, C.decisions.messages], ["Forecasts", C.track.topic, C.track.messages], ["Costs and revenue", C.pnl.topic, C.pnl.messages]].map(([n, id, m]) => (
            <div key={String(id)} style={{ flex: 1, padding: "18px 22px", background: P.paperRaised, boxShadow: `0 0 0 1px ${P.paperLine}` }}>
              <div style={{ fontSize: 26, color: P.paperInk }}>{n}</div>
              <div style={{ marginTop: 6, display: "flex", justifyContent: "space-between" }}><Meta mode="light">topic {id}</Meta><Meta mode="light">{m}</Meta></div>
            </div>
          ))}
        </div>
      </Shot>

      <Shot from={s3} to={s4} mode="dark">
        <Line text="The Consensus Service timestamps each one in seconds." mode="dark" at={0} times={[rel("The"), rel("Consensus"), rel("Service"), rel("timestamps"), rel("each"), rel("one"), rel("in"), rel("seconds.")]} y={110} size={56} />
        <Panel mode="dark" x={410} y={270} w={1100} at={s3 + 2} title="Hedera Consensus Service" meta={`topic ${C.decisions.topic} · decisions`}>
          <div style={{ height: 7 * 44, overflow: "hidden", marginTop: 6 }}>
            <div style={{ transform: `translateY(${-scroll}px)` }}>
              {rows.slice(0, shown).map((r) => {
                const hot = r.seq === OC.hcs.veto.sequenceNumber;
                const [sec, ns] = r.ts.split(".");
                return (
                  <div key={r.seq} style={{ height: 44, display: "flex", alignItems: "center", gap: 22, fontFamily: mono, fontSize: 19, color: hot ? P.negative : P.bone, borderTop: `1px solid ${P.lineFaint}` }}>
                    <span style={{ width: 64 }}>#{r.seq}</span>
                    <span style={{ width: 250, color: hot ? P.negative : P.strong }}>{new Date(Number(sec) * 1000).toISOString().slice(11, 19)}.{ns.slice(0, 9)}</span>
                    <span style={{ width: 92 }}>{r.tox.toFixed(2)}</span>
                    <span style={{ width: 120 }}>{r.regime}</span>
                    <span style={{ width: 70 }}>{r.action}</span>
                    <span style={{ flex: 1, color: hot ? P.negative : P.faint }}>{r.hash.slice(0, 14)}…</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Panel>
        <div style={{ position: "absolute", left: 410, top: 700, width: 1100, display: "flex", justifyContent: "space-between", opacity: ease(f, rel("seconds.") - 4) }}>
          <Meta mode="dark">consensus timestamp, to the nanosecond</Meta>
          <Meta mode="dark" style={{ color: P.strong }}>{OC.hcs.decisionRecords} decision records so far</Meta>
        </div>
      </Shot>

      <Shot from={s4} mode="light">
        <Line text="And USDC is native, so agents pay per call." mode="light" at={0} times={[rel("And"), rel("USDC"), rel("is", 1), rel("native,"), rel("so", 1), rel("agents"), rel("pay"), rel("per"), rel("call.")]} y={110} size={60} />
        <Panel mode="light" x={410} y={290} w={1100} at={s4 + 4} title="A real payment on Hedera" meta={`${PAY.timestampISO.slice(11, 19)} UTC`}>
          <Row mode="light" at={rel("USDC") - 2} done={rel("native,")} state="ok" label="Token · native USDC" value="0.0.456858" strong />
          <Row mode="light" at={rel("agents") - 6} done={rel("pay")} state="ok" label="One toxicity quote, paid by 0.0.10978412" value={`${payUsd.toFixed(4)} USDC`} strong />
          <Row mode="light" at={rel("per") - 4} done={rel("call.")} state="ok" label="Network fee paid by the facilitator" value="Blocky402" strong />
        </Panel>
      </Shot>
    </>
  );
};
