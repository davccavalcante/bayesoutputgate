// The Bayes Factor calculator. Given an output's per-dimension scores and the calibrated
// dimension models, it computes the natural-log Bayes Factor in favor of the high-quality
// hypothesis, summed across weighted dimensions, and interprets its strength on the Jeffreys scale.

import { invariant } from "../errors.js";
import { betaLogDensity, clamp } from "../mathspecial.js";
import type {
  BayesFactorResult,
  DimensionContribution,
  DimensionModel,
  EvidenceStrength,
  ScoreVector,
} from "../types.js";

const LN_3 = Math.log(3);
const LN_10 = Math.log(10);
const LN_100 = Math.log(100);
// Densities are evaluated on the open interval; clamp exact 0 and 1 inward so a boundary score
// never yields a non-finite log-density that would poison the difference.
const DENSITY_EPSILON = 1e-6;

/**
 * Map a natural-log Bayes Factor to a Jeffreys-scale strength category (Jeffreys 1961, the symmetric
 * boundaries 3, 10, 100). Positive favors high quality, negative favors low quality.
 */
export function jeffreysStrength(logBayesFactor: number): EvidenceStrength {
  const x = logBayesFactor;
  if (x >= LN_100) return "decisive-high";
  if (x >= LN_10) return "strong-high";
  if (x >= LN_3) return "substantial-high";
  if (x > -LN_3) return "inconclusive";
  if (x > -LN_10) return "substantial-low";
  if (x > -LN_100) return "strong-low";
  return "decisive-low";
}

/**
 * Weigh an output's scores against the high-quality and low-quality hypotheses. The combined
 * log-Bayes-Factor is the weighted sum of per-dimension log-density differences. Only dimensions
 * that have both a score and a model contribute.
 */
export function bayesFactor(
  scores: ScoreVector,
  models: readonly DimensionModel[],
): BayesFactorResult {
  invariant(models.length > 0, "INVALID_CONFIG", "at least one dimension model is required");

  const map = new Map<string, number>();
  for (const s of scores) {
    invariant(
      Number.isFinite(s.value) && s.value >= 0 && s.value <= 1,
      "INVALID_SCORE",
      `score for "${s.dimension}" must be a finite number in [0, 1], got ${s.value}`,
    );
    invariant(
      !map.has(s.dimension),
      "INVALID_SCORE",
      `duplicate score for dimension "${s.dimension}"`,
    );
    map.set(s.dimension, s.value);
  }

  const contributions: DimensionContribution[] = [];
  let logBayesFactor = 0;
  for (const model of models) {
    const value = map.get(model.dimension);
    if (value === undefined) {
      continue;
    }
    invariant(
      Number.isFinite(model.weight) && model.weight >= 0,
      "INVALID_CONFIG",
      `weight for "${model.dimension}" must be a non-negative finite number, got ${model.weight}`,
    );
    const x = clamp(value, DENSITY_EPSILON, 1 - DENSITY_EPSILON);
    const logHigh = betaLogDensity(x, model.high.a, model.high.b);
    const logLow = betaLogDensity(x, model.low.a, model.low.b);
    const weighted = model.weight * (logHigh - logLow);
    logBayesFactor += weighted;
    contributions.push({
      dimension: model.dimension,
      score: value,
      logBayesFactor: weighted,
      weight: model.weight,
    });
  }

  invariant(
    contributions.length > 0,
    "INVALID_SCORE",
    "no scored dimension matched a configured dimension model",
  );
  invariant(Number.isFinite(logBayesFactor), "NUMERIC", "combined log-Bayes-Factor is not finite");

  const strength = jeffreysStrength(logBayesFactor);
  const favored = strength.endsWith("high")
    ? "high"
    : strength.endsWith("low")
      ? "low"
      : "inconclusive";

  return {
    logBayesFactor,
    bayesFactor: Math.exp(logBayesFactor),
    favored,
    strength,
    contributions,
  };
}
