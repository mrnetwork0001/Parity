"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { GATEWAY_URL } from "@/lib/config";
import type { GuaranteeClaimResult, Loose } from "@/lib/types";
import { NA, arr, fmtBps, fmtNum, fmtPrice, fmtTime, fmtUsd, humanize, num, shortHash, str } from "./fmt";
import { AccountRef, Callout, Cell, Cells, Empty, ShowMore, Spec, Sub, TableWrap, Tag, TxRef, VHead, type PanelProps, type Tone } from "./shared";

function statusTone(s: unknown): Tone {
  switch (s) {
    case "OPEN":
      return "info";
    case "HONORED":
      return "ok";
    case "REFUNDED":
      return "warn";
    case "REJECTED":
      return "bad";
    default:
      return "off";
  }
}

export function GuaranteesPanel({ s, net }: PanelProps) {
  const g = s?.guarantees;
  const clearances = arr(s?.clearances)
    .filter(Boolean)
    .slice()
    .sort((a, b) => (num(b?.issuedAtMs) ?? 0) - (num(a?.issuedAtMs) ?? 0));
  const open = clearances.filter((c) => c?.status === "OPEN").length;
  const [limit, setLimit] = useState(10);
  const [clearanceId, setClearanceId] = useState("");
  const [txId, setTxId] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Loose<GuaranteeClaimResult> | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const res = await fetch(`${GATEWAY_URL}/guarantee/claim`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ clearanceId: clearanceId.trim(), transactionId: txId.trim() }),
      });
      const body: unknown = await res.json().catch(() => null);
      const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
      if (obj && typeof obj.status === "string") {
        setResult(obj as Loose<GuaranteeClaimResult>);
      } else {
        setErr(str(obj?.error) ?? str(obj?.reason) ?? `Gateway returned HTTP ${res.status}`);
      }
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Request failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <VHead
        view="guarantees"
        title={
          <>
            Slippage, <em>guaranteed</em>
          </>
        }
        meta={<span>{open ? `${open} open` : "none open"} · protected-execute</span>}
        lede="A paid pre-trade clearance carries a maximum-slippage guarantee. If the paying account's swap slips more than that inside the validity window, the gateway checks the fill on the Mirror Node and refunds the fee in USDC on-chain. Each clearance can be claimed once."
      />

      <Cells className="cells--4">
        <Cell title="Clearances issued">
          <p className="cell__figure mono">{fmtNum(g?.issued, 0)}</p>
          <p className="cell__note">{fmtNum(g?.cleared, 0)} cleared to trade</p>
        </Cell>
        <Cell title="Claims">
          <p className="cell__figure mono">{fmtNum(g?.claimed, 0)}</p>
          <p className="cell__note">
            {fmtNum(g?.honored, 0)} honoured · {fmtNum(g?.refunded, 0)} refunded
          </p>
        </Cell>
        <Cell title="Fees earned">
          <p className="cell__figure mono">{fmtUsd(g?.feesUsd)}</p>
          <p className="cell__note">from clearances</p>
        </Cell>
        <Cell title="Refunded">
          <p className="cell__figure mono">{fmtUsd(g?.refundedUsd)}</p>
          <p className="cell__note">paid back on-chain</p>
        </Cell>
      </Cells>

      <Sub meta={`${clearances.length} recent`}>Clearances</Sub>
      {clearances.length === 0 ? (
        <Empty>No clearances issued yet. They appear when another agent pays for protected-execute.</Empty>
      ) : (
        <>
          <TableWrap caption="Clearances">
            <table className="ledger ledger--clearances">
              <thead>
                <tr>
                  <th scope="col">Clearance</th>
                  <th scope="col">Issued</th>
                  <th scope="col">Payer</th>
                  <th scope="col" className="num">Notional</th>
                  <th scope="col" className="num">Max slip</th>
                  <th scope="col" className="num">Pool mid</th>
                  <th scope="col" className="num">Fee</th>
                  <th scope="col">Status</th>
                  <th scope="col">Payment</th>
                  <th scope="col">Claim</th>
                </tr>
              </thead>
              <tbody>
                {clearances.slice(0, limit).map((c, i) => (
                  <tr key={str(c?.id) ?? i}>
                    <th scope="row">
                      <button type="button" className="linkish mono" title="Use in the claim form" onClick={() => setClearanceId(String(c?.id ?? ""))}>
                        {shortHash(c?.id, 8, 4)}
                      </button>
                    </th>
                    <td className="ledger__time mono">{fmtTime(c?.issuedAtMs)}</td>
                    <td>
                      <AccountRef base={net.hashscanBase} id={c?.payer} />
                    </td>
                    <td className="num mono">{fmtUsd(c?.notionalUsd)}</td>
                    <td className="num mono">{fmtBps(c?.guaranteedMaxSlippageBps, 0)}</td>
                    <td className="num mono">{fmtPrice(c?.poolMidPrice)}</td>
                    <td className="num mono">{fmtUsd(c?.feePaidUsd)}</td>
                    <td className="ledger__status">
                      <Tag tone={statusTone(c?.status)}>{humanize(c?.status)}</Tag>
                      {c?.cleared === false && <span className="ledger__sub">not cleared</span>}
                    </td>
                    <td>
                      <TxRef base={net.hashscanBase} tx={c?.paymentTx} />
                    </td>
                    <td className="nowrap">
                      {c?.claim ? (
                        <>
                          <span className="mono">{fmtBps(c.claim.realizedSlippageBps)}</span> realised
                          {str(c.claim.refundTx) && (
                            <>
                              {" · "}
                              <TxRef base={net.hashscanBase} tx={c.claim.refundTx} head={8} />
                            </>
                          )}
                        </>
                      ) : (
                        <span className="muted">{NA}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <ShowMore total={clearances.length} shown={limit} onMore={() => setLimit(clearances.length)} />
        </>
      )}

      <Sub id="claim">Claim a guarantee</Sub>
      <form className="claim" onSubmit={submit}>
        <p className="hint">The swap must come from the account that paid for the clearance. Pick a clearance id in the table above to fill it in.</p>
        <div className="claim__fields">
          <label className="claim__field">
            <span className="field-label">Clearance id</span>
            <input
              className="input mono"
              value={clearanceId}
              onChange={(e) => setClearanceId(e.target.value)}
              placeholder="x-parity-clearance-id"
              list="clearance-ids"
              required
              autoComplete="off"
              spellCheck={false}
            />
            <datalist id="clearance-ids">
              {clearances.map((c, i) => (
                <option key={str(c?.id) ?? i} value={String(c?.id ?? "")} />
              ))}
            </datalist>
          </label>
          <label className="claim__field">
            <span className="field-label">Swap transaction id</span>
            <input
              className="input mono"
              value={txId}
              onChange={(e) => setTxId(e.target.value)}
              placeholder="0.0.1234@1700000000.123456789"
              required
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy || !clearanceId.trim() || !txId.trim()}>
            {busy ? "Checking the Mirror Node…" : "Submit claim"}
          </button>
        </div>
        {err && (
          <Callout tone="bad" role="alert">
            {err}
          </Callout>
        )}
        {result && (
          <div className="claim__result" role="status">
            <p className={`verdict ${result.status === "HONORED" || result.status === "REFUNDED" ? "verdict--pass" : result.status === "REJECTED" ? "verdict--fail" : "verdict--none"}`}>
              <Tag tone={statusTone(result.status)}>{humanize(result.status)}</Tag>
              <span>{str(result.reason) ?? NA}</span>
              <span className="verdict__count">{fmtTime(result.evaluatedAtMs)}</span>
            </p>
            <Spec
              rows={[
                ["Realised slippage", <span className="mono" key="r">{fmtBps(result.realizedSlippageBps)}</span>],
                ["Guaranteed max", <span className="mono" key="g">{fmtBps(result.guaranteedMaxSlippageBps)}</span>],
                ...(result.fill
                  ? ([["Fill", <span className="mono" key="f">{humanize(result.fill.side)} @ {fmtPrice(result.fill.executionPrice)}</span>]] as Array<[string, ReactNode]>)
                  : []),
                ...(num(result.refundAmountUsd) !== null ? ([["Refund", <span className="mono" key="a">{fmtUsd(result.refundAmountUsd)}</span>]] as Array<[string, ReactNode]>) : []),
                ...(str(result.refundTx) ? ([["Refund tx", <TxRef key="t" base={net.hashscanBase} tx={result.refundTx} />]] as Array<[string, ReactNode]>) : []),
              ]}
            />
          </div>
        )}
      </form>
    </>
  );
}
