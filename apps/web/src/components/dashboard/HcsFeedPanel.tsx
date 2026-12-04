"use client";

import { useEffect, useState } from "react";
import { hashscan, type NetworkInfo } from "@/lib/config";
import { fetchTopicMessages, type HcsMessage } from "@/lib/hcs";
import { fmtAgo, fmtNum, fmtUsd, humanize, shortHash } from "./fmt";
import { Callout, Empty, ExtLink, Tag, VHead } from "./shared";

type TopicKey = "decision" | "pnl";

function summarize(m: HcsMessage): string {
  const j = m.json;
  if (!j) return m.text.slice(0, 160) || "(binary message)";
  const g = (k: string) => j[k];
  switch (m.schema) {
    case "parity.decision.v1":
      return `${humanize(g("finalAction"))} · ${g("approved") === true ? "approved" : g("approved") === false ? "vetoed" : "?"} · toxicity ${fmtNum(g("toxicityScore"), 0)} ${humanize(g("regime"))} · EV ${fmtUsd(g("expectedNetEvUsd"))}`;
    case "parity.execution.v1":
      return `${humanize(g("action"))} · ${String(g("mode") ?? "")} · ${String(g("detail") ?? "").slice(0, 80)}`;
    case "parity.pnl.v1":
      return `${g("kind") === "COST" ? "−" : "+"}${fmtUsd(g("amountUsd"))} · ${humanize(g("category"))}${g("isBuilderWallet") ? " · builder (excluded)" : ""}`;
    case "parity.clearance.v1":
      return `clearance ${shortHash(g("id"), 8, 4)} · ${humanize(g("status"))} · max ${fmtNum(g("guaranteedMaxSlippageBps"), 0)} bps`;
    case "parity.refund.v1":
      return `refund ${fmtUsd(g("refundAmountUsd"))} · slipped ${fmtNum(g("realizedSlippageBps"), 1)} bps > ${fmtNum(g("guaranteedMaxSlippageBps"), 0)} bps`;
    case "parity.agent-card.v1":
      return `agent card · ${String(g("name") ?? "Parity")}`;
    default:
      return JSON.stringify(j).slice(0, 160);
  }
}

export function HcsFeedPanel({ net, now }: { net: NetworkInfo; now: number | null }) {
  const [tab, setTab] = useState<TopicKey>("decision");
  const [msgs, setMsgs] = useState<Record<TopicKey, HcsMessage[]>>({ decision: [], pnl: [] });
  const [err, setErr] = useState<string | null>(null);
  const { mirrorNodeUrl } = net;
  const decisionTopic = net.topics.decision;
  const pnlTopic = net.topics.pnl;

  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    const load = async () => {
      try {
        const [d, p] = await Promise.all([
          decisionTopic ? fetchTopicMessages(mirrorNodeUrl, decisionTopic, 15, 1, ctrl.signal) : Promise.resolve([]),
          pnlTopic ? fetchTopicMessages(mirrorNodeUrl, pnlTopic, 15, 1, ctrl.signal) : Promise.resolve([]),
        ]);
        if (alive) {
          setMsgs({ decision: d, pnl: p });
          setErr(null);
        }
      } catch (e) {
        if (alive && !(e instanceof DOMException && e.name === "AbortError")) setErr(e instanceof Error ? e.message : "Mirror Node unreachable");
      }
    };
    void load();
    const t = setInterval(load, 16_000);
    return () => {
      alive = false;
      ctrl.abort();
      clearInterval(t);
    };
  }, [mirrorNodeUrl, decisionTopic, pnlTopic]);

  const topicId = tab === "decision" ? decisionTopic : pnlTopic;
  const list = msgs[tab];

  return (
    <>
      <VHead
        view="hcs"
        title={
          <>
            Read straight from <em>consensus</em>
          </>
        }
        meta={
          topicId ? (
            <ExtLink className="mono" href={hashscan.topic(net.hashscanBase, topicId)}>
              topic {topicId} on HashScan
            </ExtLink>
          ) : undefined
        }
        lede={
          <>
            Every verdict and every ledger entry is a message on Hedera Consensus Service. This feed reads them from <span className="mono">{mirrorNodeUrl.replace(/^https?:\/\//, "")}</span>, not from the gateway.
          </>
        }
      />

      <div className="seg" role="tablist" aria-label="HCS topic">
        {(["decision", "pnl"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className="seg__btn" onClick={() => setTab(k)}>
            {k === "decision" ? "Decisions" : "P&L ledger"}
            <span className="seg__n mono">{msgs[k].length}</span>
          </button>
        ))}
      </div>

      {err && <Callout tone="bad">Mirror Node: {err}</Callout>}
      {!topicId ? (
        <Empty>No {tab === "decision" ? "decision" : "P&L"} topic is configured on the gateway, so there is nothing to read yet.</Empty>
      ) : list.length === 0 ? (
        <Empty>No messages on topic {topicId} yet.</Empty>
      ) : (
        <ol className="feed">
          {list.map((m) => (
            <li key={`${m.topicId}-${m.sequence}`} className="feed__item">
              <details>
                <summary>
                  <span className="feed__seq mono">#{m.sequence}</span>
                  {m.schema ? <Tag tone="info">{m.schema.replace(/^parity\./, "")}</Tag> : <Tag tone="off">raw</Tag>}
                  <span className="feed__summary">{summarize(m)}</span>
                  <span className="feed__time mono" title={m.consensusTimestamp}>
                    {fmtAgo(m.consensusMs, now)}
                  </span>
                </summary>
                <div className="readout feed__body">
                  <p className="l2">
                    CONSENSUS {m.consensusTimestamp}
                    {m.payer ? ` · PAYER ${m.payer}` : ""}
                  </p>
                  <pre className="l4">{m.json ? JSON.stringify(m.json, null, 2) : m.text}</pre>
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
