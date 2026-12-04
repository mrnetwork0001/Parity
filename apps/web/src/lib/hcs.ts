/** Browser-side Hedera Mirror Node reader: nothing here goes through the Parity gateway. */

export interface HcsMessage {
  topicId: string;
  sequence: number;
  consensusTimestamp: string;
  consensusMs: number;
  payer: string | null;
  text: string;
  json: Record<string, unknown> | null;
  schema: string | null;
}

interface MirrorMessage {
  consensus_timestamp?: string;
  message?: string;
  payer_account_id?: string;
  sequence_number?: number;
}

interface MirrorPage {
  messages?: MirrorMessage[];
  links?: { next?: string | null };
}

function decodeBase64Utf8(b64: string): string {
  try {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

function parse(topicId: string, m: MirrorMessage): HcsMessage {
  const text = decodeBase64Utf8(m.message ?? "");
  let json: Record<string, unknown> | null = null;
  try {
    const v: unknown = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) json = v as Record<string, unknown>;
  } catch {
    json = null;
  }
  const ts = m.consensus_timestamp ?? "";
  return {
    topicId,
    sequence: m.sequence_number ?? 0,
    consensusTimestamp: ts,
    consensusMs: ts ? Math.round(parseFloat(ts) * 1000) : 0,
    payer: m.payer_account_id ?? null,
    text,
    json,
    schema: json && typeof json.schema === "string" ? json.schema : null,
  };
}

/**
 * `GET {mirror}/api/v1/topics/{topicId}/messages?order=desc&limit=N`, following `links.next`
 * for up to `maxPages` pages.
 */
export async function fetchTopicMessages(
  mirrorUrl: string,
  topicId: string,
  limit = 100,
  maxPages = 1,
  signal?: AbortSignal
): Promise<HcsMessage[]> {
  const out: HcsMessage[] = [];
  let url: string | null = `${mirrorUrl}/api/v1/topics/${encodeURIComponent(topicId)}/messages?order=desc&limit=${limit}`;
  for (let page = 0; url && page < maxPages; page++) {
    const res: Response = await fetch(url, { signal, cache: "no-store" });
    if (!res.ok) throw new Error(`Mirror Node HTTP ${res.status}`);
    const body = (await res.json()) as MirrorPage;
    for (const m of body.messages ?? []) out.push(parse(topicId, m));
    const next = body.links?.next;
    url = next ? (next.startsWith("http") ? next : `${mirrorUrl}${next}`) : null;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Independent track-record verification
// ---------------------------------------------------------------------------

export interface VerifiedScore {
  predictionId: string;
  scoredAtMs: number | null;
  bandBps: number | null;
  realizedMoveBps: number | null;
  /** Hit recomputed from prices in the HCS messages, ignoring the agent's own `hit` flag. */
  hit: boolean | null;
  claimedHit: boolean | null;
  matchedPrediction: boolean;
  /** Prediction was on HCS before its horizon ended (i.e. before the outcome was knowable). */
  committedBeforeOutcome: boolean | null;
}

export interface VerificationResult {
  topicId: string;
  messagesRead: number;
  predictions: number;
  scores: number;
  scored: number;
  hits: number;
  hitRatePct: number | null;
  flagMismatches: number;
  unmatchedScores: number;
  committedLate: number;
  rows: VerifiedScore[];
  verifiedAtMs: number;
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function verifyTrackRecord(topicId: string, messages: HcsMessage[], nowMs: number): VerificationResult {
  const predictions = new Map<string, { msg: HcsMessage; bandBps: number | null; ref: number | null; deadline: number | null }>();
  const scoreMsgs: HcsMessage[] = [];

  for (const m of messages) {
    if (!m.json) continue;
    if (m.schema === "parity.prediction.v1" && typeof m.json.id === "string") {
      const issued = n(m.json.issuedAtMs);
      const horizon = n(m.json.horizonMs);
      predictions.set(m.json.id, {
        msg: m,
        bandBps: n(m.json.bandBps),
        ref: n(m.json.referencePrice),
        deadline: issued !== null && horizon !== null ? issued + horizon : null,
      });
    } else if (m.schema === "parity.score.v1" && typeof m.json.predictionId === "string") {
      scoreMsgs.push(m);
    }
  }

  const seen = new Set<string>();
  const rows: VerifiedScore[] = [];
  for (const m of scoreMsgs) {
    const j = m.json!;
    const id = j.predictionId as string;
    if (seen.has(id)) continue; // first (latest, desc order) score per prediction wins
    seen.add(id);
    const p = predictions.get(id);
    const ref = p?.ref ?? n(j.referencePrice);
    const realized = n(j.realizedPrice);
    // Use the band that was committed in the prediction, not the one restated in the score.
    const band = p?.bandBps ?? n(j.bandBps);
    const move = ref && realized && ref > 0 && realized > 0 ? Math.log(realized / ref) * 10_000 : n(j.realizedMoveBps);
    const hit = move !== null && band !== null ? Math.abs(move) <= band : null;
    rows.push({
      predictionId: id,
      scoredAtMs: n(j.scoredAtMs),
      bandBps: band,
      realizedMoveBps: move,
      hit,
      claimedHit: typeof j.hit === "boolean" ? j.hit : null,
      matchedPrediction: Boolean(p),
      committedBeforeOutcome: p ? (p.deadline === null ? null : p.msg.consensusMs <= p.deadline) : null,
    });
  }

  const decided = rows.filter((r) => r.hit !== null);
  const hits = decided.filter((r) => r.hit).length;
  return {
    topicId,
    messagesRead: messages.length,
    predictions: predictions.size,
    scores: rows.length,
    scored: decided.length,
    hits,
    hitRatePct: decided.length ? (hits / decided.length) * 100 : null,
    flagMismatches: rows.filter((r) => r.claimedHit !== null && r.hit !== null && r.claimedHit !== r.hit).length,
    unmatchedScores: rows.filter((r) => !r.matchedPrediction).length,
    committedLate: rows.filter((r) => r.committedBeforeOutcome === false).length,
    rows,
    verifiedAtMs: nowMs,
  };
}
