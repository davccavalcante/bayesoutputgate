// Likelihood computation for BayesOutputGate. Two modes, both closed-form: the calibrated
// density of a continuous score under a hypothesis's Beta model, and the Beta-Binomial marginal
// likelihood of binary pass/fail outcomes under a hypothesis's Beta prior.

import { invariant } from "../errors.js";
import { betaLogDensity, logMarginalBernoulli } from "../mathspecial.js";
import type { BetaParams, DimensionModel, HypothesisKind, ScoreVector } from "../types.js";

/** Log-likelihood of a single continuous score under a Beta model. */
export function logScoreLikelihood(score: number, params: BetaParams): number {
  return betaLogDensity(score, params.a, params.b);
}

/**
 * Log marginal likelihood of `successes` binary passes out of `trials` under a hypothesis's Beta
 * prior on the pass rate. This is the Beta-Binomial mode, used when outputs are scored pass/fail
 * rather than on a continuous scale.
 */
export function logBinaryMarginalLikelihood(
  successes: number,
  trials: number,
  prior: BetaParams,
): number {
  return logMarginalBernoulli(successes, trials, prior.a, prior.b);
}

/** Build a validated dimension to score map from a score vector. */
export function toScoreMap(scores: ScoreVector): Map<string, number> {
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
  return map;
}

/**
 * Weighted log-likelihood of a score vector under one hypothesis, summed over the dimensions that
 * have both a score and a model. Returns the matched-dimension count so callers can detect an
 * output that scored no modeled dimension.
 */
export function logVectorLikelihood(
  scores: ScoreVector,
  models: readonly DimensionModel[],
  kind: HypothesisKind,
): { logLikelihood: number; matched: number } {
  const map = toScoreMap(scores);
  let logLikelihood = 0;
  let matched = 0;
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
    const params = kind === "high" ? model.high : model.low;
    logLikelihood += model.weight * betaLogDensity(value, params.a, params.b);
    matched += 1;
  }
  return { logLikelihood, matched };
}
