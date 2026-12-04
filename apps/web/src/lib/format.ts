/** Null-safe readers and formatters. Every gateway value goes through one of these. */

export const DASH = "—";

/** A finite number, or null (covers undefined, null, NaN, Infinity, numeric strings). */
export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim() !== "") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

export function bool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

export function arr<T>(v: T[] | null | undefined): T[] {
  return Array.isArray(v) ? v : [];
}

const nf = (min: number, max: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: min, maximumFractionDigits: max });

export function fmtNum(v: unknown, digits = 2, minDigits = 0): string {
  const n = num(v);
  return n === null ? DASH : nf(Math.min(minDigits, digits), digits).format(n);
}

/** USD with adaptive precision: micro-amounts (x402 fees) keep 4 decimals. */
export function fmtUsd(v: unknown, digits?: number): string {
  const n = num(v);
  if (n === null) return DASH;
  const abs = Math.abs(n);
  const d = digits ?? (abs === 0 ? 2 : abs < 1 ? 4 : abs < 1000 ? 2 : 0);
  const s = nf(d, d).format(abs);
  return `${n < 0 ? "−" : ""}$${s}`;
}

export function fmtSignedUsd(v: unknown, digits?: number): string {
  const n = num(v);
  if (n === null) return DASH;
  return `${n > 0 ? "+" : ""}${fmtUsd(n, digits)}`;
}

export function fmtPct(v: unknown, digits = 1): string {
  const n = num(v);
  return n === null ? DASH : `${nf(0, digits).format(n)}%`;
}

export function fmtSignedPct(v: unknown, digits = 1): string {
  const n = num(v);
  if (n === null) return DASH;
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf(0, digits).format(Math.abs(n))}%`;
}

export function fmtBps(v: unknown, digits = 1): string {
  const n = num(v);
  return n === null ? DASH : `${nf(0, digits).format(n)} bps`;
}

export function fmtSignedBps(v: unknown, digits = 1): string {
  const n = num(v);
  if (n === null) return DASH;
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${nf(0, digits).format(Math.abs(n))} bps`;
}

export function fmtPrice(v: unknown): string {
  const n = num(v);
  return n === null ? DASH : `$${nf(5, 5).format(n)}`;
}

export function fmtCompactUsd(v: unknown): string {
  const n = num(v);
  if (n === null) return DASH;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}

export function fmtTime(ms: unknown): string {
  const n = num(ms);
  if (n === null || n <= 0) return DASH;
  return new Date(n).toLocaleString("en-GB", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function fmtAgo(ms: unknown, now: number | null): string {
  const n = num(ms);
  if (n === null || n <= 0 || now === null) return DASH;
  const s = Math.max(0, Math.round((now - n) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function fmtDuration(ms: unknown): string {
  const n = num(ms);
  if (n === null) return DASH;
  const m = Math.round(n / 60000);
  if (m < 60) return `${m}m`;
  const h = n / 3_600_000;
  return h < 48 ? `${nf(0, 1).format(h)}h` : `${nf(0, 1).format(h / 24)}d`;
}

export function shortHash(v: unknown, head = 10, tail = 6): string {
  const s = str(v);
  if (!s) return DASH;
  return s.length <= head + tail + 1 ? s : `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function humanize(v: unknown): string {
  const s = str(v);
  if (!s) return DASH;
  return s
    .toLowerCase()
    .split(/[_\s-]+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}
