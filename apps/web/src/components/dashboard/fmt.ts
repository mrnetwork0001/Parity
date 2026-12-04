/**
 * The shared formatters, with one change for the console: a value that is not there reads "n/a"
 * (Glint's rule), never a dash that could pass for a number.
 */
import * as F from "@/lib/format";

export const NA = "n/a";
const na = (s: string) => (s === F.DASH ? NA : s);

export { arr, bool, num, str } from "@/lib/format";

export const fmtNum = (v: unknown, digits?: number, minDigits?: number) => na(F.fmtNum(v, digits, minDigits));
export const fmtUsd = (v: unknown, digits?: number) => na(F.fmtUsd(v, digits));
export const fmtSignedUsd = (v: unknown, digits?: number) => na(F.fmtSignedUsd(v, digits));
export const fmtPct = (v: unknown, digits?: number) => na(F.fmtPct(v, digits));
export const fmtSignedPct = (v: unknown, digits?: number) => na(F.fmtSignedPct(v, digits));
export const fmtBps = (v: unknown, digits?: number) => na(F.fmtBps(v, digits));
export const fmtSignedBps = (v: unknown, digits?: number) => na(F.fmtSignedBps(v, digits));
export const fmtPrice = (v: unknown) => na(F.fmtPrice(v));
export const fmtCompactUsd = (v: unknown) => na(F.fmtCompactUsd(v));
export const fmtTime = (ms: unknown) => na(F.fmtTime(ms));
export const fmtAgo = (ms: unknown, now: number | null) => na(F.fmtAgo(ms, now));
export const fmtDuration = (ms: unknown) => na(F.fmtDuration(ms));
export const shortHash = (v: unknown, head?: number, tail?: number) => na(F.shortHash(v, head, tail));
export const humanize = (v: unknown) => na(F.humanize(v));

/** "1 forecast", "3 forecasts". */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${n === 1 ? word : many}`;
}
