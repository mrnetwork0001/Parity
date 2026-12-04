import type { Metadata } from "next";
import { A, C, Callout, DocArticle, H2, OL, P, Pre, Table } from "@/components/docs/prose";
import { MAINNET } from "@/components/docs/facts";

export const metadata: Metadata = { title: "Track record" };

export default function TrackRecord() {
  return (
    <DocArticle
      href="/docs/track-record"
      title={
        <>
          Forecasts anyone can <em>score</em>
        </>
      }
      lead={
        <>
          <strong>
            Every 15 minutes the agent commits a falsifiable forecast to HCS, scores it after one hour, and prices its
            advice by how well calibrated those forecasts turn out to be.
          </strong>{" "}
          The forecasts are written before the outcome is known, so the record cannot be edited after the fact, and the
          dashboard can recompute it from HCS without trusting the gateway.
        </>
      }
    >
      <H2 id="forecast">What a forecast says</H2>
      <P>
        <C>buildPrediction</C> in <C>packages/quant-kernel/src/forecast.ts</C> turns the cycle&apos;s volatility into a
        band: &quot;the HBAR reference price stays within ±bandBps over the next hour, with 80% confidence&quot;.
      </P>
      <Pre title="buildPrediction" lang="ts">{`
sigmaHorizon = σ_annual × √(horizon / 1 year)
z            = Φ⁻¹((1 + 0.8) / 2)            // ≈ 1.2816 for 80%
bandBps      = z × sigmaHorizon × 10 000
id           = sha256(pair | poolId | issuedAtMs | decisionProofHash)[0..16]`}</Pre>
      <P>
        The message, <C>parity.prediction.v1</C>, also records the reference price and its source, the predicted
        regime, the toxicity score, the safe slippage and the decision proof hash. A forecast is only issued when the
        cycle has more than 10 returns to estimate volatility from.
      </P>

      <H2 id="scoring">How it is scored</H2>
      <P>
        <C>scorePrediction</C> runs at the first cycle after the horizon ends, against that cycle&apos;s reference
        price. The realised move is ln(realised / reference) × 10,000 bps; the forecast is a hit if the absolute move
        is within the band. The score also records a z-score, the absolute move divided by the forecast one-sigma move,
        which averages about 0.8 when the forecasts are calibrated. It is published as <C>parity.score.v1</C>.
      </P>

      <H2 id="credibility">Credibility</H2>
      <P>
        <C>summarizeTrackRecord</C> rewards calibration, not boldness: hitting 100% of 80% bands is as wrong as hitting
        60%.
      </P>
      <Table
        head={["Quantity", "Formula"]}
        minWidth={30}
        rows={[
          ["Hit rate", "hits / scored"],
          ["Calibration gap", "(hit rate − 80%) in percentage points"],
          ["Raw credibility", "clamp(100 − 2.5 × |gap|, 0, 100)"],
          ["Weight", "min(1, scored / 50)"],
          ["Credibility", "50 × (1 − weight) + raw × weight"],
          ["Price multiplier", "0.8 + 0.4 × credibility / 100, so 0.8 to 1.2"],
        ]}
      />
      <P>
        Until the first score, credibility is 50 and the price multiplier is 1.0. It moves fully to the raw score after
        50 scored forecasts. See <A href="/docs/x402">x402 endpoints and pricing</A>.
      </P>

      <H2 id="verify">Check it yourself</H2>
      <OL>
        <li>
          <C>GET /track-record</C> returns the summary, the last 500 predictions and scores, the topic id and a{" "}
          <C>verifyHint</C>: the Mirror Node URL for that topic.
        </li>
        <li>
          Read the topic directly: <C>{`${MAINNET.mirrorNodeUrl}/api/v1/topics/{topicId}/messages?order=desc&limit=100`}</C>.
          Each <C>message</C> is base64 JSON.
        </li>
        <li>
          On <A href="/app">/app</A>, the Verify on HCS control runs <C>verifyTrackRecord</C> from{" "}
          <C>apps/web/src/lib/hcs.ts</C> in your browser. It recomputes each hit from the prices in the HCS messages,
          uses the band committed in the prediction rather than the one restated in the score, and counts flag
          mismatches, scores with no matching prediction, and predictions published after their horizon ended.
        </li>
      </OL>
      <P>
        The track topic is <C>HCS_TRACK_TOPIC_ID</C>; if it is unset, the agent and gateway fall back to the decision
        topic.
      </P>

      <Callout kind="honest" title="It starts empty">
        A new deployment has no forecasts. The first one goes out on the agent&apos;s first cycle (if Kraken candles are
        available), the first score an hour later, and credibility stays near 50 for the first 50 scores. The books live in{" "}
        <C>.parity/*.json</C>; starting with fresh state files starts a fresh record (rebuilding it from Mirror Node
        history is on the roadmap). Scores can be up to one poll interval late.
      </Callout>
    </DocArticle>
  );
}
