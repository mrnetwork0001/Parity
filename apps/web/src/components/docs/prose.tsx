/**
 * Server-component prose primitives for the docs. Pages are plain JSX built from these; none of them
 * ships client JavaScript. Styles live in src/styles/docs.css under the .docs root.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { READING_ORDER, docNeighbours, findDoc, DOC_ORDER } from "./nav";

const pad2 = (n: number) => String(n).padStart(2, "0");

export function DocArticle({
  href,
  title,
  lead,
  children,
}: {
  href: string;
  /** May hold one <em> word, set in Instrument Serif italic. */
  title: ReactNode;
  /** Start with <strong>: the bold first sentence is the answer. */
  lead: ReactNode;
  children: ReactNode;
}) {
  const found = findDoc(href);
  return (
    <article className="docs-art">
      <header className="docs-art__head">
        {found ? (
          <p className="eyebrow">
            <b>{pad2(found.index + 1)}</b>
            <i>/</i>
            {found.group.label}
          </p>
        ) : null}
        <h1 className="docs-art__title">{title}</h1>
        <p className="docs-art__lead">{lead}</p>
      </header>
      <div className="docs-prose">{children}</div>
      <Pager href={href} />
    </article>
  );
}

export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="docs-h2">
      <a href={`#${id}`} className="docs-h2__a">
        {children}
      </a>
    </h2>
  );
}

export function H3({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="docs-h3">
      {children}
    </h3>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="docs-p">{children}</p>;
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  if (href.startsWith("/") || href.startsWith("#")) {
    return (
      <Link href={href} className="docs-a">
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className="docs-a" target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** Inline code. */
export function C({ children }: { children: ReactNode }) {
  return <code className="docs-c">{children}</code>;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="docs-kbd">{children}</kbd>;
}

export function UL({ children }: { children: ReactNode }) {
  return <ul className="docs-ul">{children}</ul>;
}

export function OL({ children }: { children: ReactNode }) {
  return <ol className="docs-ol">{children}</ol>;
}

/** Hairline list, one fact per row. */
export function Facts({ children }: { children: ReactNode }) {
  return <ul className="docs-facts">{children}</ul>;
}

/** A table that scrolls inside its own wrapper on narrow screens. */
export function Table({
  head,
  rows,
  caption,
  minWidth = 36,
  className = "",
}: {
  head: ReactNode[];
  rows: ReactNode[][];
  caption?: string;
  /** rem; below this width the wrapper scrolls instead of the page. */
  minWidth?: number;
  className?: string;
}) {
  return (
    <div className="docs-table-wrap" tabIndex={0} role="region" aria-label={caption ?? "Table"}>
      <table className={`docs-table ${className}`} style={{ minWidth: `${minWidth}rem` }}>
        {caption ? <caption>{caption}</caption> : null}
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j}>{cell}</td>
                )
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Key and value rows (Glint's .spec). */
export function KV({ rows, caption }: { rows: [ReactNode, ReactNode][]; caption?: string }) {
  return (
    <div className="docs-table-wrap">
      <table className="docs-table docs-spec">
        {caption ? <caption>{caption}</caption> : null}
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

const CALLOUT_TAG = {
  note: { cls: "tag--info", word: "Note" },
  caveat: { cls: "tag--warn", word: "Caveat" },
  honest: { cls: "tag--signal", word: "Honest limit" },
  danger: { cls: "tag--bad", word: "Real funds" },
} as const;

export function Callout({
  kind = "note",
  title,
  children,
}: {
  kind?: keyof typeof CALLOUT_TAG;
  title?: ReactNode;
  children: ReactNode;
}) {
  const t = CALLOUT_TAG[kind];
  return (
    <aside className={`docs-callout docs-callout--${kind}`}>
      <div className="docs-callout__head">
        <span className={`tag ${t.cls}`}>{t.word}</span>
        {title ? <span className="docs-callout__title">{title}</span> : null}
      </div>
      <div className="docs-callout__body">{children}</div>
    </aside>
  );
}

/** A code block, optionally in a plate with a label bar. */
export function Pre({ title, lang, children }: { title?: string; lang?: string; children: string }) {
  const code = children.replace(/^\n+|\s+$/g, "");
  return (
    <figure className="docs-pre">
      {title || lang ? (
        <figcaption className="docs-pre__bar">
          <span>{title}</span>
          {lang ? <b>{lang}</b> : null}
        </figcaption>
      ) : null}
      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/** A framed figure with orange corner ticks (Glint's .plate). */
export function Plate({ label, meta, children }: { label: ReactNode; meta?: ReactNode; children: ReactNode }) {
  return (
    <figure className="docs-plate">
      <figcaption className="docs-plate__bar">
        <span>{label}</span>
        {meta ? <b>{meta}</b> : null}
      </figcaption>
      {children}
    </figure>
  );
}

/** Numbered stage cards that share hairlines. */
export function Stages({ items }: { items: { title: string; body: ReactNode; meta?: string }[] }) {
  return (
    <ol className="docs-cells">
      {items.map((s, i) => (
        <li key={s.title} className="docs-cell">
          <span className="docs-cell__n">
            <span>{pad2(i + 1)}</span>
            {s.meta ? <span>{s.meta}</span> : null}
          </span>
          <span className="docs-cell__title">{s.title}</span>
          <span className="docs-cell__body">{s.body}</span>
        </li>
      ))}
    </ol>
  );
}

/** Numbered rule rows inside a plate (Glint's .checks). */
export function Checks({
  label,
  meta,
  items,
}: {
  label: string;
  meta?: string;
  items: { name: ReactNode; rule: ReactNode; limit?: ReactNode }[];
}) {
  return (
    <Plate label={label} meta={meta}>
      <ol className="docs-checks">
        {items.map((c, i) => (
          <li key={i}>
            <span className="docs-checks__n">{pad2(i + 1)}</span>
            <span className="docs-checks__name">{c.name}</span>
            <span className="docs-checks__rule">{c.rule}</span>
            {c.limit ? <span className="docs-checks__limit">{c.limit}</span> : null}
          </li>
        ))}
      </ol>
    </Plate>
  );
}

/** Two-column "where everything lives" rows. */
export function Where({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="docs-where">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "X - one-liner" positioning list. */
export function Positioning({ items }: { items: [string, ReactNode][] }) {
  return (
    <ul className="docs-pos">
      {items.map(([k, v]) => (
        <li key={k}>
          <b>{k}</b> - {v}
        </li>
      ))}
    </ul>
  );
}

export function ReadingOrder() {
  return (
    <ol className="docs-start">
      {READING_ORDER.map((r, i) => {
        const doc = DOC_ORDER.find((d) => d.href === r.href);
        return (
          <li key={r.href}>
            <span className="docs-start__n">{pad2(i + 1)}</span>
            <p>
              <Link href={r.href} className="docs-a">
                {doc?.title ?? r.href}
              </Link>
              <span className="docs-start__why">: {r.why}</span>
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function Pager({ href }: { href: string }) {
  const { prev, next } = docNeighbours(href);
  if (!prev && !next) return null;
  return (
    <nav className="docs-pager" aria-label="Previous and next page">
      {prev ? (
        <Link href={prev.href} className="docs-pager__cell docs-pager__cell--prev" rel="prev">
          <span className="docs-pager__label">Previous</span>
          <span className="docs-pager__title">{prev.title}</span>
        </Link>
      ) : (
        <span className="docs-pager__cell docs-pager__cell--empty" aria-hidden="true" />
      )}
      {next ? (
        <Link href={next.href} className="docs-pager__cell docs-pager__cell--next" rel="next">
          <span className="docs-pager__label">Next</span>
          <span className="docs-pager__title">{next.title}</span>
        </Link>
      ) : (
        <span className="docs-pager__cell docs-pager__cell--empty" aria-hidden="true" />
      )}
    </nav>
  );
}
