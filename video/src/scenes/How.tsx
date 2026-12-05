import React from "react";
import { useCurrentFrame } from "remotion";
import { P, mono } from "../theme";
import { Line, Meta, Panel, Row, Shot, StampPress, Settle, ease } from "../ui/kit";
import { Browser } from "../ui/Footage";
import { ST, useCue, utc } from "./common";

const S = ST.snapshot;
const D = ST.latestDecision;
const Q = D.quote;
const readAt = utc(new Date(S.timestampMs).toISOString());

/** Short value per check, taken from the live decision's own detail strings. */
const CHECKS: { label: string; value: string }[] = [
  { label: "ENS mandate active", value: "desk.parity-vault.eth" },
  { label: "Pool on the allowlist", value: "1 pool" },
  { label: "Notional cap", value: "$20" },
  { label: "Loan-to-value cap", value: "65%" },
  { label: "Slippage ceiling", value: "60 bps" },
  { label: "Quant agreement", value: "model vs rules" },
  { label: "Positive-EV gate", value: "floor $0.01" },
  { label: "Treasury survival", value: "runway" },
];

/** One cycle: read the market, a model proposes, eight fixed checks decide, the verdict lands on Hedera. */
export const How: React.FC = () => {
  const { rel } = useCue("how");
  const f = useCurrentFrame();
  const s2 = rel("A", 1) - 8, s3 = rel("Nothing") - 8;
  const e = rel("Eight"), d = rel("decide.");
  return (
    <>
      <Shot from={0} to={s2} mode="light">
        <Line text="Every minute, it reads the market." mode="light" at={0} times={[rel("Every"), rel("minute,"), rel("it"), rel("reads"), rel("the"), rel("pool,")]} y={110} size={56} />
        <Panel mode="light" x={410} y={250} w={1100} at={4} title="Market snapshot" meta={`HBAR/USDC · ${readAt}`}>
          <Row mode="light" at={rel("pool,") - 6} done={rel("pool,") + 4} state="none" label="SaucerSwap V2 pool price" value={`$${S.saucerSwapPrice.toFixed(6)}`} strong />
          <Row mode="light" at={rel("Kraken") - 6} done={rel("reference")} state="none" label="Reference · median of Kraken and CoinGecko" value={`$${S.referencePrice.toFixed(6)}`} strong />
          <Row mode="light" at={rel("volatility") - 6} done={rel("volatility") + 6} state="none" label="Volatility · annualised" value={`${Q.ewmaAnnualizedVolPct.toFixed(0)}%`} strong />
          <Row mode="light" at={rel("flow.") - 10} done={rel("flow.")} state="none" label="Order flow imbalance" value={S.orderFlowImbalance.toFixed(3)} strong />
        </Panel>
      </Shot>

      <Shot from={s2} to={s3} mode="dark">
        <Line text="A model proposes. Eight fixed checks decide." mode="dark" at={0} times={[rel("A", 1), rel("model"), rel("proposes."), e, rel("fixed"), rel("checks"), d]} y={90} size={56} />
        <div style={{ position: "absolute", left: 300, top: 300, width: 340, opacity: ease(f, rel("model") - 4) }}>
          <Panel mode="dark" x={0} y={0} w={340} at={rel("model") - 4} title="Model" meta="proposes">
            <div style={{ fontFamily: mono, fontSize: 22, color: P.strong, padding: "18px 0 6px" }}>{D.finalAction}</div>
            <Meta mode="dark">tox {Q.toxicityScore.toFixed(2)} · {D.quote.regime ?? "ELEVATED"}</Meta>
            {/* the first live 0G call's ledger entry: $0.002117, as billed by 0G */}
            <div style={{ marginTop: 16, paddingTop: 12, borderTop: `1px solid ${P.line}`, opacity: ease(f, rel("0G") - 4) }}>
              <div style={{ fontFamily: mono, fontSize: 18, color: P.accent }}>0G Compute · gpt-5-mini</div>
              <Meta mode="dark">$0.0021 per call, booked as a cost</Meta>
            </div>
          </Panel>
        </div>
        <svg width={120} height={20} style={{ position: "absolute", left: 660, top: 380, opacity: ease(f, rel("proposes.")) }}>
          <path d="M0 10 H108 M100 3 L110 10 L100 17" stroke={P.muted} strokeWidth={2} fill="none" />
        </svg>
        <Panel mode="dark" x={800} y={230} w={820} at={e - 10} title="Eight fixed checks" meta="same rules every cycle">
          {CHECKS.map((c, i) => (
            <Row key={c.label} mode="dark" size={20} at={e - 8 + i * 3} done={e + 4 + Math.round(((d + 8 - e - 4) * i) / 7)} state="ok" label={c.label} value={c.value} />
          ))}
        </Panel>
      </Shot>

      <Shot from={s3} mode="light" shake={[rel("Hedera.") + 4]}>
        <Line text="Nothing moves until the verdict is on Hedera." mode="light" at={0} times={[rel("Nothing"), rel("moves"), rel("until"), rel("the", 2), rel("verdict"), rel("is"), rel("on"), rel("Hedera.")]} y={90} size={54} />
        <Settle at={0} rot={8}>
          <Browser name="decisions" width={1180} left={370} top={220} light startFrom={60} />
        </Settle>
        <StampPress at={rel("Hedera.") + 4} text="ON HEDERA" color={P.accentOnPaper} x={1420} y={860} size={46} />
      </Shot>
    </>
  );
};
