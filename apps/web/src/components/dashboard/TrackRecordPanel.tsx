"use client";

import { useState } from "react";
import { CalibrationStrip, CoverageBullet, type CalPoint } from "../charts";
import { hashscan } from "@/lib/config";
import { fetchTopicMessages, verifyTrackRecord, type VerificationResult } from "@/lib/hcs";
import { NA, arr, fmtBps, fmtDuration, fmtNum, fmtPct, fmtPrice, fmtSignedBps, fmtSignedPct, fmtTime, humanize, num, str } from "./fmt";
import { Callout, Cell, Cells, Empty, ExtLink, Hint, ShowMore, Spec, Status, Sub, TableWrap, Tag, VHead, regimeTone, type PanelProps } from "./shared";

const pm = (v: unknown) => (num(v) === null ? NA : `±${fmtBps(v)}`);

export function TrackRecordPanel({ s, net, data }: PanelProps) {
  const tr = s?.trackRecord;
  const predictions = arr(s?.predictions).filter(Boolean);
  const scores = arr(s?.scores).filter(Boolean);
  const [verifying, setVerifying] = useState(false);
  const [verr, setVerr] = useState<string | null>(null);
  const [vres, setVres] = useState<VerificationResult | null>(null);
  const [limit, setLimit] = useState(12);
  const topic = net.topics.track;

  const verify = async () => {
    if (!topic) return;
    setVerifying(true);
    setVerr(null);
    try {
      // limit=100 per page; follow `links.next` for a few pages so older forecasts are included.
      const msgs = await fetchTopicMessages(net.mirrorNodeUrl, topic, 100, 5);
      setVres(verifyTrackRecord(topic, msgs, Date.now()));
    } catch (err) {
      setVerr(err instanceof Error ? err.message : "Mirror Node request failed");
    } finally {
      setVerifying(false);
    }
  };

  const scoreById = new Map(scores.map((sc) => [String(sc?.predictionId), sc]));
  const rows = predictions.slice().sort((a, b) => (num(b?.issuedAtMs) ?? 0) - (num(a?.issuedAtMs) ?? 0));
  const cal: CalPoint[] = scores
    .slice()
    .sort((a, b) => (num(a?.scoredAtMs) ?? 0) - (num(b?.scoredAtMs) ?? 0))
    .map((sc) => {
      const move = num(sc?.realizedMoveBps);
      const band = num(sc?.bandBps);
      return {
        id: String(sc?.predictionId ?? ""),
        t: num(sc?.scoredAtMs),
        ratio: move !== null && band !== null && band > 0 ? Math.abs(move) / band : null,
        hit: typeof sc?.hit === "boolean" ? sc.hit : null,
        moveBps: move,
        bandBps: band,
      };
    });

  const gap = num(tr?.calibrationGapPct);
  const gatewayRate = num(tr?.hitRatePct);
  const delta = vres?.hitRatePct != null && gatewayRate !== null ? vres.hitRatePct - gatewayRate : null;

  return (
    <>
      <VHead
        view="track"
        title={
          <>
            Forecasts you can <em>check</em>
          </>
        }
        data={data}
        meta={
          topic ? (
            <ExtLink className="mono" href={hashscan.topic(net.hashscanBase, topic)}>
              track topic {topic}
            </ExtLink>
          ) : (
            <span className="tag tag--off">No track topic</span>
          )
        }
        lede="Before each outcome is known the agent posts an 80% price band to HCS, then posts the score. Anyone can recompute calibration from the raw messages."
      />

      <Cells className="cells--4">
        <Cell title="Hit rate">
          <p className="cell__figure mono">{fmtPct(tr?.hitRatePct, 1)}</p>
          <p className="cell__note">
            target {fmtPct(tr?.targetCoveragePct ?? 80, 0)} · {fmtNum(tr?.hits, 0)}/{fmtNum(tr?.scored, 0)} hits
          </p>
        </Cell>
        <Cell title="Calibration gap">
          <p className="cell__figure mono">{fmtSignedPct(gap, 1)}</p>
          <p className="cell__note">{gap === null ? "needs scored forecasts" : Math.abs(gap) <= 5 ? "well calibrated" : gap < 0 ? "overconfident" : "underconfident"}</p>
        </Cell>
        <Cell title="Credibility">
          <p className="cell__figure mono">{fmtNum(tr?.credibility, 1)}</p>
          <p className="cell__note">0 to 100, prices x402 calls</p>
        </Cell>
        <Cell title="Mean |z|">
          <p className="cell__figure mono">{fmtNum(tr?.meanZScore, 2)}</p>
          <p className="cell__note">about 0.80 if calibrated</p>
        </Cell>
      </Cells>

      <Sub>Coverage</Sub>
      <CoverageBullet hitRatePct={tr?.hitRatePct} targetPct={tr?.targetCoveragePct ?? 80} verifiedPct={vres?.hitRatePct ?? null} />
      <Spec
        rows={[
          ["Forecasts", <span className="mono" key="f">{fmtNum(tr?.predictions, 0)}</span>],
          ["Pending", <span className="mono" key="p">{fmtNum(tr?.pending, 0)}</span>],
          ["Mean |move|", <span className="mono" key="m">{fmtBps(tr?.meanAbsMoveBps)}</span>],
          ["Mean band", <span className="mono" key="b">{pm(tr?.meanBandBps)}</span>],
          ["Last scored", <span className="mono" key="l">{fmtTime(tr?.lastScoredAtMs)}</span>],
        ]}
      />

      <Sub id="verify">Verify on HCS</Sub>
      <div className="verify">
        <div className="verify__head">
          <Hint>
            Your browser reads the track topic straight from the Hedera Mirror Node, recomputes every hit from the committed prices and bands, and compares it with the gateway&apos;s number.
          </Hint>
          <button type="button" className="btn btn--primary btn--sm" onClick={verify} disabled={!topic || verifying}>
            {verifying ? "Reading Mirror Node…" : "Verify on HCS"}
          </button>
        </div>
        {!topic && <Hint>No track topic is configured on the gateway yet, so there is nothing to read.</Hint>}
        {verr && (
          <Callout tone="bad" role="alert">
            Verification failed: {verr}
          </Callout>
        )}
        {vres && (
          <>
            <Cells className="cells--3">
              <Cell title="Recomputed from HCS">
                <p className="cell__figure mono">{fmtPct(vres.hitRatePct, 1)}</p>
                <p className="cell__note">
                  {vres.hits}/{vres.scored} hits
                </p>
              </Cell>
              <Cell title="Gateway reports">
                <p className="cell__figure mono">{fmtPct(gatewayRate, 1)}</p>
                <p className="cell__note">
                  {fmtNum(tr?.hits, 0)}/{fmtNum(tr?.scored, 0)} hits
                </p>
              </Cell>
              <Cell title="Difference">
                <p className="cell__figure mono">{delta === null ? NA : `${delta >= 0 ? "+" : "−"}${Math.abs(delta).toFixed(1)} pp`}</p>
                <p className="cell__note">{delta === null ? "" : Math.abs(delta) < 0.05 ? "matches" : "the gateway keeps its last 50; HCS has the full history"}</p>
              </Cell>
            </Cells>
            <p className="tagrow">
              <Tag tone="info">{vres.messagesRead} messages read</Tag>
              <Tag tone="info">
                {vres.predictions} forecasts · {vres.scores} scores
              </Tag>
              <Tag tone={vres.flagMismatches === 0 ? "ok" : "bad"}>{vres.flagMismatches} hit-flag mismatches</Tag>
              <Tag tone={vres.committedLate === 0 ? "ok" : "bad"}>{vres.committedLate} posted after the outcome</Tag>
              <Tag tone={vres.unmatchedScores === 0 ? "ok" : "warn"}>{vres.unmatchedScores} scores without a forecast in range</Tag>
            </p>
          </>
        )}
      </div>

      <Sub meta="|move| ÷ band, per scored forecast">Calibration</Sub>
      <CalibrationStrip points={cal} />

      <Sub meta={`${rows.length} forecasts`}>Forecasts and scores</Sub>
      {rows.length === 0 ? (
        <Empty>No forecasts published yet.</Empty>
      ) : (
        <>
          <TableWrap caption="Forecasts and scores">
            <table className="ledger ledger--forecasts">
              <thead>
                <tr>
                  <th scope="col">Issued</th>
                  <th scope="col">Horizon</th>
                  <th scope="col" className="num">Ref price</th>
                  <th scope="col" className="num">Band</th>
                  <th scope="col">Regime</th>
                  <th scope="col">Outcome</th>
                  <th scope="col" className="num">Realised move</th>
                  <th scope="col" className="num">z</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((p, i) => {
                  const sc = scoreById.get(String(p?.id));
                  return (
                    <tr key={str(p?.id) ?? i}>
                      <td className="ledger__time mono" title={str(p?.id) ?? undefined}>
                        {fmtTime(p?.issuedAtMs)}
                      </td>
                      <td className="mono">{fmtDuration(p?.horizonMs)}</td>
                      <td className="num mono">{fmtPrice(p?.referencePrice)}</td>
                      <td className="num mono">{pm(p?.bandBps)}</td>
                      <td>{str(p?.predictedRegime) ? <Tag tone={regimeTone(p?.predictedRegime)}>{humanize(p?.predictedRegime)}</Tag> : <span className="muted">{NA}</span>}</td>
                      <td className="ledger__status">
                        {!sc ? <Status mark="idle" muted>Pending</Status> : sc.hit ? <Status mark="ok">Hit</Status> : <Status mark="bad">Miss</Status>}
                      </td>
                      <td className="num mono">{sc ? fmtSignedBps(sc.realizedMoveBps) : NA}</td>
                      <td className="num mono">{sc ? fmtNum(sc.zScore, 2) : NA}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
          <ShowMore total={rows.length} shown={limit} onMore={() => setLimit(rows.length)} />
        </>
      )}
    </>
  );
}
