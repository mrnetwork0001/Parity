import { createHash } from "node:crypto";
import { clamp } from "./microstructure.js";
import { mean, normalInv } from "./stats.js";
import type {
  Prediction,
  PredictionScore,
  ToxicityQuote,
  TrackRecordSummary,
} from "./types.js";

const MS_PER_YEAR = 365 * 24 * 60 * 60 * 1000;

export interface BuildPredictionInput {
  quote: ToxicityQuote;
  referencePrice: number;
  referenceSource: string;
  decisionProofHash: string;
  issuedAtMs: number;
  horizonMs?: number;
  bandConfidence?: number;
  /** Scored forecasts so far. With enough of them the band is set from how far price really moved (conformal). */
  pastScores?: readonly PredictionScore[];
}

/** Below this many scored forecasts the band uses the normal quantile. */
export const MIN_CONFORMAL_SAMPLES = 10;
const CONFORMAL_WINDOW = 100;

/**
 * Split-conformal multiplier: the ceil((n+1)q)-th smallest |move| / sigma among past scores.
 * It only uses outcomes known when the forecast is issued, and it widens or narrows the band
 * until the stated confidence is what the record actually delivers.
 */
export function conformalMultiplier(pastScores: readonly PredictionScore[], confidence: number): number | null {
  const zs = pastScores
    .slice(-CONFORMAL_WINDOW)
    .map((s) => s.zScore)
    .filter((z) => Number.isFinite(z) && z > 0)
    .sort((a, b) => a - b);
  if (zs.length < MIN_CONFORMAL_SAMPLES) return null;
  const k = Math.min(zs.length, Math.ceil((zs.length + 1) * confidence));
  return zs[k - 1];
}

/**
 * Commits a falsifiable forecast: "the reference price will stay within +/- bandBps over horizonMs
 * with probability bandConfidence", derived from the EWMA volatility the agent trades on.
 * Published to HCS *before* the outcome is known, then scored by {@link scorePrediction}.
 */
export function buildPrediction({
  quote,
  referencePrice,
  referenceSource,
  decisionProofHash,
  issuedAtMs,
  horizonMs = 60 * 60 * 1000,
  bandConfidence = 0.8,
  pastScores = [],
}: BuildPredictionInput): Prediction {
  if (referencePrice <= 0) throw new Error("referencePrice must be positive");
  const sigmaHorizon = (quote.ewmaAnnualizedVolPct / 100) * Math.sqrt(horizonMs / MS_PER_YEAR);
  const conformal = conformalMultiplier(pastScores, bandConfidence);
  const z = conformal ?? normalInv((1 + bandConfidence) / 2);
  const id = createHash("sha256")
    .update(`${quote.pair}|${quote.poolId}|${issuedAtMs}|${decisionProofHash}`)
    .digest("hex")
    .slice(0, 16);

  return {
    schema: "parity.prediction.v1",
    id,
    pair: quote.pair,
    poolId: quote.poolId,
    issuedAtMs,
    horizonMs,
    referencePrice,
    referenceSource,
    sigmaHorizonBps: Number((sigmaHorizon * 10_000).toFixed(2)),
    bandBps: Number((z * sigmaHorizon * 10_000).toFixed(2)),
    bandConfidence,
    calibration: {
      method: conformal === null ? "normal" : "conformal",
      multiplier: Number(z.toFixed(4)),
      samples: Math.min(pastScores.length, CONFORMAL_WINDOW),
    },
    predictedRegime: quote.regime,
    toxicityScore: quote.toxicityScore,
    maxSafeSlippageBps: quote.maxSafeSlippageBps,
    decisionProofHash,
  };
}

export function scorePrediction(
  prediction: Prediction,
  realizedPrice: number,
  scoredAtMs: number
): PredictionScore {
  if (realizedPrice <= 0) throw new Error("realizedPrice must be positive");
  const moveBps = Math.log(realizedPrice / prediction.referencePrice) * 10_000;
  const absMove = Math.abs(moveBps);
  return {
    schema: "parity.score.v1",
    predictionId: prediction.id,
    scoredAtMs,
    issuedAtMs: prediction.issuedAtMs,
    referencePrice: prediction.referencePrice,
    realizedPrice,
    realizedMoveBps: Number(moveBps.toFixed(2)),
    bandBps: prediction.bandBps,
    hit: absMove <= prediction.bandBps,
    zScore: Number((prediction.sigmaHorizonBps > 0 ? absMove / prediction.sigmaHorizonBps : 0).toFixed(3)),
  };
}

/** Predictions whose horizon has elapsed and which have not been scored yet. */
export function predictionsDueForScoring(
  predictions: readonly Prediction[],
  scores: readonly PredictionScore[],
  nowMs: number
): Prediction[] {
  const scored = new Set(scores.map((s) => s.predictionId));
  return predictions.filter((p) => !scored.has(p.id) && p.issuedAtMs + p.horizonMs <= nowMs);
}

/**
 * Summarises a track record. Credibility rewards *calibration* (hit rate close to the stated
 * confidence), shrunk toward a neutral 50 until ~50 predictions have been scored.
 */
export function summarizeTrackRecord(
  predictions: readonly Prediction[],
  scores: readonly PredictionScore[],
  targetCoverage = 0.8
): TrackRecordSummary {
  const ids = new Set(predictions.map((p) => p.id));
  const relevant = scores.filter((s) => ids.size === 0 || ids.has(s.predictionId));
  const scored = relevant.length;
  const hits = relevant.filter((s) => s.hit).length;
  const hitRate = scored > 0 ? hits / scored : null;
  const gap = hitRate === null ? null : (hitRate - targetCoverage) * 100;

  const raw = gap === null ? 50 : clamp(100 - 2.5 * Math.abs(gap), 0, 100);
  const weight = Math.min(1, scored / 50);
  const credibility = Number((50 * (1 - weight) + raw * weight).toFixed(1));

  const meanAbs = mean(relevant.map((s) => Math.abs(s.realizedMoveBps)));
  const meanBand = mean(relevant.map((s) => s.bandBps));
  const meanZ = mean(relevant.map((s) => s.zScore));

  return {
    predictions: predictions.length,
    scored,
    pending: Math.max(0, predictions.length - scored),
    hits,
    hitRatePct: hitRate === null ? null : Number((hitRate * 100).toFixed(2)),
    targetCoveragePct: targetCoverage * 100,
    calibrationGapPct: gap === null ? null : Number(gap.toFixed(2)),
    meanAbsMoveBps: meanAbs === null ? null : Number(meanAbs.toFixed(2)),
    meanBandBps: meanBand === null ? null : Number(meanBand.toFixed(2)),
    meanZScore: meanZ === null ? null : Number(meanZ.toFixed(3)),
    credibility,
    lastScoredAtMs: relevant.length ? Math.max(...relevant.map((s) => s.scoredAtMs)) : null,
  };
}
