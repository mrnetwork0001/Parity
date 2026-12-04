"use client";

import { useState, type ReactNode } from "react";
import { GATEWAY_URL, POLL_MS, hashscan, isHederaEntityId, type LiveState } from "@/lib/config";
import { NA, arr, fmtAgo, fmtBps, fmtNum, fmtTime, fmtUsd, humanize, num, shortHash, str } from "./fmt";
import { AccountRef, Empty, ExtLink, ShowMore, Spec, Status, Sub, TableWrap, Tag, TxRef, VHead, type PanelProps } from "./shared";

// ---------------------------------------------------------------------------
// Executions (shown at the foot of the Decisions view)
// ---------------------------------------------------------------------------

export function ExecutionsPanel({ s, net }: PanelProps) {
  const rows = arr(s?.executions)
    .filter(Boolean)
    .slice()
    .sort((a, b) => (num(b?.timestampMs) ?? 0) - (num(a?.timestampMs) ?? 0));
  const [limit, setLimit] = useState(10);
  return (
    <>
      <Sub id="executions" meta={`${rows.length} recorded · SaucerSwap via Hedera Agent Kit`}>
        Executions
      </Sub>
      {rows.length === 0 ? (
        <Empty>No executions yet. The desk only trades when the kernel approves a positive-EV action.</Empty>
      ) : (
        <>
          <TableWrap caption="Executions">
            <table className="ledger ledger--exec">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Action</th>
                  <th scope="col">Mode</th>
                  <th scope="col">Route</th>
                  <th scope="col" className="num">In</th>
                  <th scope="col" className="num">Quoted out</th>
                  <th scope="col" className="num">Impact</th>
                  <th scope="col">Transaction</th>
                  <th scope="col">Proof</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((x, i) => (
                  <tr key={str(x?.id) ?? i}>
                    <td className="ledger__time mono">{fmtTime(x?.timestampMs)}</td>
                    <th scope="row" className="ledger__what">{humanize(x?.action)}</th>
                    <td className="ledger__status">
                      {x?.mode === "live-hedera" ? (
                        <Tag tone="ok">Live</Tag>
                      ) : x?.mode === "blocked" ? (
                        <Tag tone="bad">Blocked</Tag>
                      ) : x?.mode === "dry-run" ? (
                        <Tag tone="off">Dry run</Tag>
                      ) : (
                        <Tag>{humanize(x?.mode)}</Tag>
                      )}
                    </td>
                    <td className="mono nowrap">
                      {str(x?.tokenIn) || str(x?.tokenOut) ? `${str(x?.tokenIn) ?? NA} → ${str(x?.tokenOut) ?? NA}` : NA}
                    </td>
                    <td className="num mono">{fmtNum(x?.amountIn, 4)}</td>
                    <td className="num mono">{fmtNum(x?.quotedOut, 4)}</td>
                    <td className="num mono">{fmtBps(x?.priceImpactBps)}</td>
                    <td>
                      <TxRef base={net.hashscanBase} tx={x?.transactionId} />
                    </td>
                    <td className="mono nowrap" title={str(x?.decisionProofHash) ?? undefined}>
                      {shortHash(x?.decisionProofHash, 8, 4)}
                    </td>
                    <td className="ledger__detail">{str(x?.detail) ?? NA}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <ShowMore total={rows.length} shown={limit} onMore={() => setLimit(rows.length)} />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// ENS identity and mandate
// ---------------------------------------------------------------------------

function renderValue(v: unknown, base: string): ReactNode {
  if (v === null || v === undefined || v === "") return <span className="muted">{NA}</span>;
  if (typeof v === "boolean") return <Tag tone={v ? "ok" : "off"}>{v ? "true" : "false"}</Tag>;
  if (typeof v === "number") return <span className="mono">{fmtNum(v, 6)}</span>;
  if (typeof v === "string") {
    if (/^https?:\/\//.test(v))
      return (
        <ExtLink className="mono" href={v}>
          {v}
        </ExtLink>
      );
    if (isHederaEntityId(v)) return <AccountRef base={base} id={v} />;
    return <span className="mono">{v}</span>;
  }
  if (Array.isArray(v) && v.every((x) => typeof x !== "object" || x === null)) {
    return <span className="mono">{v.map(String).join(", ") || NA}</span>;
  }
  return <code>{JSON.stringify(v)}</code>;
}

/** Flattens an arbitrary profile object into `a.b.c → value` rows (bounded depth). */
function flatten(obj: unknown, prefix = "", depth = 0, out: Array<[string, unknown]> = []): Array<[string, unknown]> {
  if (obj && typeof obj === "object" && !Array.isArray(obj) && depth < 3) {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0 && depth < 2) flatten(v, key, depth + 1, out);
      else out.push([key, v]);
    }
  } else if (prefix) {
    out.push([prefix, obj]);
  }
  return out;
}

/** Mandate state from the ENS record: active, inactive or revoked (the kill switch). */
export function mandateState(s: PanelProps["s"]): "active" | "inactive" | "revoked" | "unknown" {
  const m = s?.mandate;
  if (!m) return "unknown";
  if (m.revoked === true) return "revoked";
  if (m.active === true) return "active";
  if (m.active === false) return "inactive";
  return "unknown";
}

export function MandateStatus({ s }: { s: PanelProps["s"] }) {
  const st = mandateState(s);
  if (st === "revoked") return <Status mark="bad">Kill switch: revoked</Status>;
  if (st === "active") return <Status mark="ok">Mandate active</Status>;
  if (st === "inactive") return <Status mark="warn">Mandate inactive</Status>;
  return <span className="tag tag--off">Mandate n/a</span>;
}

export function IdentityPanel({ s, net, data }: PanelProps) {
  const m = s?.mandate;
  const ens = str(m?.ensName);
  const src = str(s?.ensSource);
  const profile = s?.ensProfile;
  const profileRows = profile && typeof profile === "object" ? flatten(profile).slice(0, 60) : [];
  const pools = arr(m?.allowedPools as string[] | null | undefined);
  const named = ens && ens !== "unconfigured";

  return (
    <>
      <VHead
        view="identity"
        title={
          <>
            Mandate and <em>kill switch</em>
          </>
        }
        data={data}
        meta={
          <>
            <MandateStatus s={s} />
            {src && <Tag tone={src === "live" ? "ok" : src === "cached" ? "info" : "off"}>{humanize(src)}</Tag>}
          </>
        }
        lede="The desk reads its limits from ENS text records. Revoking the mandate flips the kill switch: the kernel's first check fails and every action becomes a pause, with no redeploy."
      />

      <Sub meta="ENSIP-25/26/28/31 · ERC-8004">Identity</Sub>
      <Spec
        rows={[
          ["ENS name", named ? <ExtLink className="mono" href={`https://app.ens.domains/${ens}`}>{ens}</ExtLink> : <span className="tag tag--off">Not configured</span>],
          ["Mandate source", <span className="mono" key="s">{src ?? NA}</span>],
          ["Hedera account", <AccountRef key="a" base={net.hashscanBase} id={m?.hederaAccountId} />],
          ["ERC-8004 agent id", <span className="mono" key="i">{str(m?.agentId) ?? NA}</span>],
          ["ERC-8004 registry", <span className="mono" key="r">{str(m?.erc8004Registry) ?? NA}</span>],
          ["Updated at block", <span className="mono" key="b">{fmtNum(m?.updatedAtBlock, 0)}</span>],
        ]}
      />

      <Sub>Limits</Sub>
      <Spec
        rows={[
          ["Max notional", <span className="mono" key="n">{fmtUsd(m?.maxNotionalUsd)}</span>],
          ["Max LTV", <span className="mono" key="l">{fmtBps(m?.maxLtvBps, 0)}</span>],
          ["Max slippage", <span className="mono" key="s">{fmtBps(m?.maxSlippageBps, 0)}</span>],
          ["Min rebalance EV", <span className="mono" key="e">{fmtUsd(m?.minRebalanceEvUsd)}</span>],
          ["Allowed pools", <span className="mono" key="p">{pools.length ? pools.join(", ") : NA}</span>],
        ]}
      />

      <details className="disclosure inject" open={profileRows.length > 0 && profileRows.length <= 12}>
        <summary>
          ENS agent profile <span className="muted">({profileRows.length ? `${profileRows.length} fields` : "not published"})</span>
        </summary>
        <div className="inject__body">
          {profileRows.length === 0 ? (
            <p className="hint">No ENS profile reported.</p>
          ) : (
            <Spec rows={profileRows.map(([k, v]) => [<span className="mono" key={k}>{k}</span>, renderValue(v, net.hashscanBase)])} />
          )}
        </div>
      </details>
    </>
  );
}

// ---------------------------------------------------------------------------
// Uniswap v4 LVR Shield hook
// ---------------------------------------------------------------------------

export function hookState(s: PanelProps["s"]): { mark: "ok" | "bad" | "idle"; word: string } | null {
  const h = s?.hook;
  if (!h) return null;
  const status = str(h.status);
  const ok = status ? /ok|live|updated|synced|active|pushed|success/i.test(status) : false;
  const failed = status ? /fail|error|revert/i.test(status) : false;
  return { mark: ok ? "ok" : failed ? "bad" : "idle", word: status ? humanize(status) : "Unknown" };
}

export function HookPanel({ s, data }: PanelProps) {
  const h = s?.hook;
  const q = s?.latestDecision?.quote;
  const st = hookState(s);
  return (
    <>
      <VHead
        view="hook"
        title={
          <>
            Fees that follow <em>toxicity</em>
          </>
        }
        data={data}
        meta={st ? <Status mark={st.mark}>{st.word}</Status> : <span className="tag tag--off">Not reported</span>}
        lede={
          <>
            The LVR Shield is a Uniswap v4 dynamic-fee hook. Its <code>beforeSwap</code> fee follows the agent&apos;s toxicity score, so LPs charge more exactly when flow is most likely to be informed.
          </>
        }
      />
      {!h ? (
        <Empty>Hook status not reported yet.</Empty>
      ) : (
        <>
          <p className="verdict verdict--none">{str(h.reason) ?? "No reason reported."}</p>
          <Spec
            rows={[
              ["Status", st ? <Status mark={st.mark}>{st.word}</Status> : NA],
              ["Chain", num(h.chainId) !== null ? <span className="mono" key="c">{fmtNum(h.chainId, 0)}</span> : <span className="muted">{NA}</span>],
              ["Score pushed", <span className="mono" key="s">{fmtNum(h.score, 0)}</span>],
              ["Agent toxicity now", <span className="mono" key="t">{fmtNum(q?.toxicityScore, 0)}</span>],
              ["Recommended fee", <span className="mono" key="f">{fmtBps(q?.recommendedDynamicFeeBps, 0)}</span>],
              [
                "Last update tx",
                str(h.explorerUrl) ? (
                  <ExtLink key="x" className="mono" href={h.explorerUrl as string}>
                    {shortHash(h.txHash ?? h.explorerUrl, 10, 6)}
                  </ExtLink>
                ) : (
                  <span key="x" className="mono">
                    {shortHash(h.txHash)}
                  </span>
                ),
              ],
            ]}
          />
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Agent: heartbeat, gateway, topics, agent card
// ---------------------------------------------------------------------------

export const LIVE_WORD: Record<LiveState, string> = {
  loading: "Connecting",
  live: "Live",
  offline: "Agent offline",
  placeholder: "Placeholder data",
  unreachable: "Gateway unreachable",
};

export function AgentPanel({
  s,
  net,
  now,
  live,
  error,
  fetchedAtMs,
}: PanelProps & { live: LiveState; error: string | null; fetchedAtMs: number | null }) {
  const operator = str(s?.operatorAccountId) ?? str(s?.mandate?.hederaAccountId);
  const topic = (id: string | null) =>
    id ? (
      <ExtLink className="mono" href={hashscan.topic(net.hashscanBase, id)}>
        {id}
      </ExtLink>
    ) : (
      <span className="tag tag--off">Not configured</span>
    );
  const mark = live === "live" ? "ok" : live === "unreachable" ? "bad" : live === "loading" ? "idle" : "warn";
  return (
    <>
      <VHead
        view="agent"
        title={
          <>
            The agent and its <em>gateway</em>
          </>
        }
        meta={<Status mark={mark}>{LIVE_WORD[live]}</Status>}
        lede="The risk agent runs its cycle and pushes each snapshot to the gateway. This console reads the gateway every few seconds and the Mirror Node directly."
      />
      <Sub>Agent</Sub>
      <Spec
        rows={[
          ["State", <Status key="s" mark={mark}>{LIVE_WORD[live]}</Status>],
          ["Heartbeat", <span className="mono" key="h">{fmtAgo(s?.agentHeartbeatMs, now)}</span>],
          ["Bootstrap", s && typeof s.bootstrap === "boolean" ? (s.bootstrap ? <Tag tone="off">Waiting for first cycle</Tag> : <Tag tone="ok">First cycle done</Tag>) : <span className="muted">{NA}</span>],
          ["Operator", <AccountRef key="o" base={net.hashscanBase} id={operator} />],
          ["Reasoning", <span key="r">{str(s?.economics?.reasoningMode) ? (s?.economics?.reasoningMode === "LLM_STRATEGIST" ? "LLM strategist" : s?.economics?.reasoningMode === "QUANT_ONLY_CONSERVATION" ? "Quant kernel (LLM off)" : humanize(s?.economics?.reasoningMode)) : NA}</span>],
        ]}
      />
      <Sub>Gateway</Sub>
      <Spec
        rows={[
          ["URL", <span className="mono" key="u">{GATEWAY_URL}</span>],
          ["Reachable", live === "unreachable" ? <Status mark="bad">No · {error ?? "no answer"}</Status> : live === "loading" ? <Status mark="idle">Checking</Status> : error ? <Status mark="warn">Last poll failed · {error}</Status> : <Status mark="ok">Yes</Status>],
          ["Polling", <span className="mono" key="p">every {POLL_MS / 1000}s · last update {fmtAgo(fetchedAtMs, now)}</span>],
          ["Agent card", <ExtLink key="c" className="mono" href={`${GATEWAY_URL}/ucp.json`}>{`${GATEWAY_URL.replace(/^https?:\/\//, "")}/ucp.json`}</ExtLink>],
        ]}
      />
      <Sub>Hedera</Sub>
      <Spec
        rows={[
          ["Network", <span className="mono" key="n">{net.network}</span>],
          ["Mirror Node", <span className="mono" key="m">{net.mirrorNodeUrl.replace(/^https?:\/\//, "")}</span>],
          ["Decision topic", topic(net.topics.decision)],
          ["P&L topic", topic(net.topics.pnl)],
          ["Track topic", topic(net.topics.track)],
        ]}
      />
    </>
  );
}
