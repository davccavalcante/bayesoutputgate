// Calibration measurement. Two layers, in the order the council insisted on. First, goodness of
// fit: does the per-dimension Beta assumption actually hold for the observed scores? If it fails,
// the Bayes Factor is optimizing the wrong model and no decision metric will reveal it. Second,
// decision calibration: once the gate emits posterior probabilities, do they match reality (Brier
// score, expected calibration error, reliability curve)? Calibration is MEASURED here, never asserted.

import { dependenceDiagnostic } from "../dimensions/index.js";
import { invariant } from "../errors.js";
import { betaCdf } from "../mathspecial.js";
import type {
  AssumptionReport,
  BetaParams,
  DimensionModel,
  HypothesisKind,
  LabeledObservation,
} from "../types.js";

/** A posterior probability of high quality paired with the realized binary outcome (1 high, 0 low). */
export interface Prediction {
  readonly probability: number;
  readonly outcome: number;
}

/** The Kolmogorov-Smirnov goodness-of-fit of scores against a fitted Beta. */
export interface GoodnessOfFit {
  readonly ksStatistic: number;
  readonly criticalValue: number;
  /** True when the KS statistic is within the critical value, so the Beta assumption is reasonable. */
  readonly adequate: boolean;
  readonly samples: number;
}

/**
 * Goodness-of-fit of observed scores against a fitted Beta, by the Kolmogorov-Smirnov statistic
 * (the largest gap between the empirical CDF and the Beta CDF). When `adequate` is false, the scores
 * are not Beta-distributed and the density-ratio likelihood should not be trusted for those scores.
 */
export function goodnessOfFit(
  samples: readonly number[],
  params: BetaParams,
  alpha = 0.05,
): GoodnessOfFit {
  invariant(
    samples.length >= 5,
    "INVALID_OBSERVATION",
    "goodnessOfFit needs at least five samples",
  );
  invariant(params.a > 0 && params.b > 0, "INVALID_CONFIG", "Beta parameters must be positive");
  const sorted = [...samples].sort((left, right) => left - right);
  const n = sorted.length;
  let ks = 0;
  for (let i = 0; i < n; i++) {
    const value = sorted[i] as number;
    invariant(
      Number.isFinite(value) && value >= 0 && value <= 1,
      "INVALID_SCORE",
      `samples must be finite and in [0, 1], got ${value}`,
    );
    const cdf = betaCdf(value, params.a, params.b);
    const upper = (i + 1) / n - cdf;
    const lower = cdf - i / n;
    ks = Math.max(ks, upper, lower);
  }
  // Asymptotic KS critical coefficients: 1.224 (alpha 0.10), 1.358 (0.05), 1.628 (0.01).
  const coefficient = alpha <= 0.01 ? 1.628 : alpha <= 0.05 ? 1.358 : 1.224;
  const criticalValue = coefficient / Math.sqrt(n);
  return { ksStatistic: ks, criticalValue, adequate: ks <= criticalValue, samples: n };
}

/** Mean squared error between predicted probabilities and realized binary outcomes. Lower is better. */
export function brierScore(predictions: readonly Prediction[]): number {
  invariant(
    predictions.length > 0,
    "INVALID_OBSERVATION",
    "brierScore needs at least one prediction",
  );
  let sum = 0;
  for (const prediction of predictions) {
    validatePrediction(prediction);
    sum += (prediction.probability - prediction.outcome) ** 2;
  }
  return sum / predictions.length;
}

/** One bin of a reliability diagram. */
export interface ReliabilityBin {
  readonly lower: number;
  readonly upper: number;
  readonly count: number;
  readonly meanPredicted: number;
  readonly empiricalRate: number;
}

/** Bin predictions by predicted probability into a reliability diagram. */
export function reliability(predictions: readonly Prediction[], bins = 10): ReliabilityBin[] {
  invariant(
    Number.isInteger(bins) && bins >= 1,
    "INVALID_CONFIG",
    `bins must be a positive integer, got ${bins}`,
  );
  invariant(
    predictions.length > 0,
    "INVALID_OBSERVATION",
    "reliability needs at least one prediction",
  );
  const sums = new Array<number>(bins).fill(0);
  const hits = new Array<number>(bins).fill(0);
  const counts = new Array<number>(bins).fill(0);
  for (const prediction of predictions) {
    validatePrediction(prediction);
    const index = Math.min(bins - 1, Math.floor(prediction.probability * bins));
    sums[index] = (sums[index] as number) + prediction.probability;
    hits[index] = (hits[index] as number) + prediction.outcome;
    counts[index] = (counts[index] as number) + 1;
  }
  const out: ReliabilityBin[] = [];
  for (let b = 0; b < bins; b++) {
    const count = counts[b] as number;
    out.push({
      lower: b / bins,
      upper: (b + 1) / bins,
      count,
      meanPredicted: count > 0 ? (sums[b] as number) / count : 0,
      empiricalRate: count > 0 ? (hits[b] as number) / count : 0,
    });
  }
  return out;
}

/** Expected calibration error: the count-weighted mean gap between predicted and empirical rates. */
export function expectedCalibrationError(predictions: readonly Prediction[], bins = 10): number {
  const diagram = reliability(predictions, bins);
  const total = predictions.length;
  let ece = 0;
  for (const bin of diagram) {
    if (bin.count > 0) {
      ece += (bin.count / total) * Math.abs(bin.empiricalRate - bin.meanPredicted);
    }
  }
  return ece;
}

/** Options for {@link assessAssumptions}. */
export interface AssessOptions {
  /** Significance level for the per-dimension goodness-of-fit test. Defaults to 0.05. */
  readonly alpha?: number;
  /** Absolute-correlation threshold above which a dimension pair is dependent. Defaults to 0.5. */
  readonly dependenceThreshold?: number;
  /** Minimum samples per hypothesis before a dimension's fit is tested. Defaults to 5. */
  readonly minSamples?: number;
}

function scoresForDimension(
  history: readonly LabeledObservation[],
  dimension: string,
  label: HypothesisKind,
): number[] {
  const out: number[] = [];
  for (const observation of history) {
    if (observation.label !== label) {
      continue;
    }
    for (const score of observation.scores) {
      if (score.dimension === dimension) {
        out.push(score.value);
      }
    }
  }
  return out;
}

/**
 * Assess whether the gate's modeling assumptions hold for a labeled history under a set of dimension
 * models: the per-dimension Beta goodness-of-fit for both hypotheses, and the conditional-independence
 * of the dimensions. Produces an {@link AssumptionReport} a gate can consult to escalate instead of
 * trusting a Bayes Factor computed from a misspecified model.
 */
export function assessAssumptions(
  history: readonly LabeledObservation[],
  models: readonly DimensionModel[],
  options: AssessOptions = {},
): AssumptionReport {
  const alpha = options.alpha ?? 0.05;
  const minSamples = options.minSamples ?? 5;
  const inadequateDimensions: string[] = [];
  for (const model of models) {
    const high = scoresForDimension(history, model.dimension, "high");
    const low = scoresForDimension(history, model.dimension, "low");
    const highBad = high.length >= minSamples && !goodnessOfFit(high, model.high, alpha).adequate;
    const lowBad = low.length >= minSamples && !goodnessOfFit(low, model.low, alpha).adequate;
    if (highBad || lowBad) {
      inadequateDimensions.push(model.dimension);
    }
  }

  const vectors = history.map((observation) => observation.scores);
  let independenceAssumptionSafe = true;
  const dependentPairs: string[] = [];
  if (vectors.length >= 2) {
    const diagnostic = dependenceDiagnostic(
      vectors,
      options.dependenceThreshold !== undefined ? { threshold: options.dependenceThreshold } : {},
    );
    independenceAssumptionSafe = diagnostic.independenceAssumptionSafe;
    for (const pair of diagnostic.flagged) {
      dependentPairs.push(`${pair.a}~${pair.b}`);
    }
  }

  return {
    goodnessOfFitAdequate: inadequateDimensions.length === 0,
    independenceAssumptionSafe,
    inadequateDimensions,
    dependentPairs,
  };
}

function validatePrediction(prediction: Prediction): void {
  invariant(
    Number.isFinite(prediction.probability) &&
      prediction.probability >= 0 &&
      prediction.probability <= 1,
    "INVALID_SCORE",
    `prediction probability must be in [0, 1], got ${prediction.probability}`,
  );
  invariant(
    prediction.outcome === 0 || prediction.outcome === 1,
    "INVALID_OBSERVATION",
    `prediction outcome must be 0 or 1, got ${prediction.outcome}`,
  );
}
