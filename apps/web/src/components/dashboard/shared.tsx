"use client";

/**
 * The console's small parts, written to Glint's console markup: view heads, sub-heads with a
 * hairline to the edge, hairline cells, key/value tables, stamp tags and mark-plus-word states.
 */

import { useState, type ReactNode } from "react";
import { hashscan, isHederaEntityId, isHederaTxId, type NetworkInfo } from "@/lib/config";
import type { LooseStatus } from "@/lib/types";
import { NA, shortHash } from "./fmt";
import { Icon } from "./icons";
import { navMeta, viewHref, type ViewId } from "./nav";

/** Provenance of the numbers in a view. Anything but "live" is labelled. */
export type DataState = "live" | "stale" | "placeholder";

export interface PanelProps {
  s: LooseStatus | null;
  net: NetworkInfo;
  /** Provenance of agent-derived numbers. */
  data: DataState;
  now: number | null;
}

export type Tone = "ok" | "bad" | "warn" | "signal" | "info" | "off" | "plain";
export type Mark = "ok" | "warn" | "bad" | "signal" | "idle";

/** Outlined, like a stamp. The word carries the meaning; the colour repeats it. */
export function Tag({ tone = "plain", children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span className={`tag${tone === "plain" ? "" : ` tag--${tone}`}`} title={title}>
      {children}
    </span>
  );
}

/** A small mark and its word. The shapes differ as well as the colours. */
export function Status({ mark, children, muted = false, title }: { mark: Mark; children: ReactNode; muted?: boolean; title?: string }) {
  return (
    <span className={`status${muted ? " status--muted" : ""}`} title={title}>
      <span className={`mk mk--${mark}`} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <span className="muted">{children}</span>;
}

/** The label of numbers that are not live. */
export function DataTag({ data }: { data: DataState }) {
  if (data === "placeholder")
    return (
      <Tag tone="off" title="The agent has not pushed live data. These values are placeholders.">
        Placeholder
      </Tag>
    );
  if (data === "stale")
    return (
      <Tag tone="warn" title="The agent is offline. These are the last values it reported.">
        Last known
      </Tag>
    );
  return null;
}

/** Head of a view: the mono eyebrow with its number and group, a light title, meta and one plain line. */
export function VHead({
  view,
  title,
  meta,
  lede,
  data,
}: {
  view: ViewId;
  title: ReactNode;
  meta?: ReactNode;
  lede?: ReactNode;
  data?: DataState;
}) {
  const m = navMeta(view);
  return (
    <header className="vhead">
      <p className="eyebrow">
        <b>{String(Math.max(m.index, 0) + 1).padStart(2, "0")}</b>
        <i aria-hidden="true">·</i>
        {m.group || "Desk"}
        <i aria-hidden="true">·</i>
        {m.item?.label ?? ""}
      </p>
      <div className="vhead__row">
        <h1 className="vhead__title" id={`${view}-title`}>
          {title}
        </h1>
        {(meta || (data && data !== "live")) && (
          <p className="vhead__meta">
            {data && <DataTag data={data} />}
            {meta}
          </p>
        )}
      </div>
      {lede && <p className="vhead__lede">{lede}</p>}
    </header>
  );
}

/** A sub-heading inside a view: a mono label with a hairline running to the edge. */
export function Sub({ children, meta, id }: { children: ReactNode; meta?: ReactNode; id?: string }) {
  return (
    <h2 className="sub" id={id}>
      <span>{children}</span>
      {meta && <span className="sub__meta">{meta}</span>}
    </h2>
  );
}

export function Cells({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`cells${className ? ` ${className}` : ""}`}>{children}</div>;
}

/** One hairline cell. With `to` its head links to the full view. */
export function Cell({
  title,
  to,
  href,
  children,
  full = false,
  className = "",
}: {
  title: ReactNode;
  to?: ViewId;
  href?: string;
  children: ReactNode;
  full?: boolean;
  className?: string;
}) {
  const link = href ?? (to ? viewHref(to) : null);
  return (
    <section className={`cell${full ? " cell--full" : ""}${className ? ` ${className}` : ""}`}>
      <h3 className="cell__head">
        {link ? (
          <a href={link}>
            <span>{title}</span>
            <Icon name="arrow" />
          </a>
        ) : (
          <span>{title}</span>
        )}
      </h3>
      {children}
    </section>
  );
}

/** Rows of a cell: a name and its value. With `to` the row is a link. */
export function Line({ k, v, to, href }: { k: ReactNode; v: ReactNode; to?: ViewId; href?: string }) {
  const link = href ?? (to ? viewHref(to) : null);
  return (
    <li>
      {link ? (
        <a className="line" href={link}>
          <span className="line__k">{k}</span>
          <span className="line__v">{v}</span>
        </a>
      ) : (
        <div className="line">
          <span className="line__k">{k}</span>
          <span className="line__v">{v}</span>
        </div>
      )}
    </li>
  );
}

/** Key and value rows, as a table. */
export function Spec({ rows, caption, compact = false }: { rows: Array<[ReactNode, ReactNode]>; caption?: string; compact?: boolean }) {
  return (
    <div className="table-wrap">
      <table className={`spec${compact ? " spec--compact" : ""}`}>
        {caption && <caption>{caption}</caption>}
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={i}>
              <th scope="row">{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="hint">{children}</p>;
}

/** A fault or a caution: a hairline box with a coloured left rule. */
export function Callout({ tone = "bad", children, role }: { tone?: "bad" | "warn" | "info"; children: ReactNode; role?: "alert" | "status" }) {
  return (
    <div className={`fault fault--${tone}`} role={role}>
      {children}
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string | null; label?: string }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <button
      type="button"
      className="btn btn--ghost btn--sm"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        });
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

/** Horizontal scroll inside its own frame, so a wide table never widens the page. */
export function TableWrap({ children, caption }: { children: ReactNode; caption?: string }) {
  return (
    <div className="table-wrap" role="region" aria-label={caption} tabIndex={0}>
      {children}
    </div>
  );
}

export function ShowMore({ total, shown, onMore }: { total: number; shown: number; onMore: () => void }) {
  if (total <= shown) return null;
  return (
    <div className="actions">
      <button type="button" className="btn btn--ghost btn--sm" onClick={onMore}>
        Show all {total}
      </button>
    </div>
  );
}

export function ExtLink({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a className={`ext${className ? ` ${className}` : ""}`} href={href} target="_blank" rel="noreferrer noopener">
      {children}
      <Icon name="external" className="ext__arrow" size={12} />
    </a>
  );
}

/** A Hedera transaction id links to HashScan; anything else is plain mono text. */
export function TxRef({ base, tx, onChain = true, head = 14 }: { base: string; tx: unknown; onChain?: boolean | null; head?: number }) {
  if (typeof tx !== "string" || !tx) return <span className="muted">{NA}</span>;
  if (onChain !== false && isHederaTxId(tx)) {
    return (
      <ExtLink className="mono" href={hashscan.tx(base, tx.trim())}>
        <span title={tx}>{shortHash(tx, head, 6)}</span>
      </ExtLink>
    );
  }
  // An EVM transaction hash (x402 paid on Base) links to Basescan.
  if (onChain !== false && /^0x[0-9a-fA-F]{64}$/.test(tx.trim())) {
    return (
      <ExtLink className="mono" href={`https://basescan.org/tx/${tx.trim()}`}>
        <span title={tx}>{shortHash(tx, head, 6)}</span>
      </ExtLink>
    );
  }
  return (
    <span className="mono muted" title={tx}>
      {shortHash(tx, head, 6)}
    </span>
  );
}

export function AccountRef({ base, id }: { base: string; id: unknown }) {
  if (typeof id !== "string" || !id) return <span className="muted">{NA}</span>;
  if (isHederaEntityId(id)) {
    return (
      <ExtLink className="mono" href={hashscan.account(base, id)}>
        {id}
      </ExtLink>
    );
  }
  if (/^0x[0-9a-fA-F]{40}$/.test(id)) {
    return (
      <ExtLink className="mono" href={`https://basescan.org/address/${id}`}>
        <span title={id}>{shortHash(id, 10, 6)}</span>
      </ExtLink>
    );
  }
  return (
    <span className="mono" title={id}>
      {shortHash(id, 10, 6)}
    </span>
  );
}

/** Regime as mark plus word. */
export function regimeMark(regime: unknown): Mark {
  if (regime === "TOXIC") return "bad";
  if (regime === "ELEVATED") return "warn";
  if (regime === "CALM") return "ok";
  return "idle";
}

export function regimeTone(regime: unknown): Tone {
  if (regime === "TOXIC") return "bad";
  if (regime === "ELEVATED") return "warn";
  if (regime === "CALM") return "ok";
  return "off";
}

export function modeMark(mode: unknown): Mark {
  if (mode === "THRIVING") return "ok";
  if (mode === "CONSERVING") return "warn";
  if (mode === "SURVIVAL" || mode === "SHUTDOWN") return "bad";
  return "idle";
}

export function modeTone(mode: unknown): Tone {
  if (mode === "THRIVING") return "ok";
  if (mode === "CONSERVING") return "warn";
  if (mode === "SURVIVAL" || mode === "SHUTDOWN") return "bad";
  return "off";
}
