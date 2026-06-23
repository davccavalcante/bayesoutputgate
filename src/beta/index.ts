// BetaModel: a calibrated Beta distribution over a quality score in [0, 1]. It is the shared engine
// behind both Bayes Factor modes. The model is fit from labeled history by method of moments,
// regularized by a prior Beta treated as pseudo-observations, and updated online as new scores
// arrive so calibration improves over time without a full refit.

import { BayesOutputGateError, invariant } from "../errors.js";
import { betaLogDensity, clamp } from "../mathspecial.js";
import type { BetaParams } from "../types.js";

const VARIANCE_FLOOR = 1e-9;
const CONCENTRATION_FLOOR = 1e-3;

/** Options controlling the regularizing prior of a {@link BetaModel}. */
export interface BetaModelOptions {
  /** Prior Beta acting as a regularizer. Defaults to the uniform Beta(1, 1). */
  readonly prior?: BetaParams;
}

/** A serializable snapshot of a {@link BetaModel}, for persistence across processes. */
export interface BetaModelSnapshot {
  readonly count: number;
  readonly sum: number;
  readonly sumSquares: number;
  readonly prior: BetaParams;
}

/** A calibrated, online-updatable Beta model of a score under one hypothesis. */
export class BetaModel {
  private readonly priorA: number;
  private readonly priorB: number;
  private count = 0;
  private sum = 0;
  private sumSquares = 0;

  constructor(options: BetaModelOptions = {}) {
    const prior = options.prior ?? { a: 1, b: 1 };
    invariant(
      prior.a > 0 && prior.b > 0 && Number.isFinite(prior.a) && Number.isFinite(prior.b),
      "INVALID_CONFIG",
      `prior Beta parameters must be positive and finite, got a=${prior.a}, b=${prior.b}`,
    );
    this.priorA = prior.a;
    this.priorB = prior.b;
  }

  /** Build a model from labeled scores in one pass. */
  static fromSamples(samples: Iterable<number>, options: BetaModelOptions = {}): BetaModel {
    const model = new BetaModel(options);
    for (const s of samples) {
      model.observe(s);
    }
    return model;
  }

  /** Restore a model from a snapshot. */
  static fromSnapshot(snapshot: BetaModelSnapshot): BetaModel {
    const model = new BetaModel({ prior: snapshot.prior });
    invariant(
      snapshot.count >= 0 && Number.isFinite(snapshot.sum) && Number.isFinite(snapshot.sumSquares),
      "INVALID_SNAPSHOT",
      "snapshot fields must be finite and non-negative",
    );
    model.count = snapshot.count;
    model.sum = snapshot.sum;
    model.sumSquares = snapshot.sumSquares;
    return model;
  }

  /** Number of real observations folded into this model so far. */
  get observations(): number {
    return this.count;
  }

  /** Fold a single score in [0, 1] into the model, updating its calibration online. */
  observe(score: number): this {
    invariant(
      Number.isFinite(score) && score >= 0 && score <= 1,
      "INVALID_SCORE",
      `score must be a finite number in [0, 1], got ${score}`,
    );
    this.count += 1;
    this.sum += score;
    this.sumSquares += score * score;
    return this;
  }

  /**
   * The fitted Beta parameters. The prior is mixed in as `priorA + priorB` pseudo-observations with
   * the prior's own mean and variance, then a and b come from method of moments on the blend, so a
   * cold model returns its prior and a warm model is data-driven.
   */
  params(): BetaParams {
    const priorStrength = this.priorA + this.priorB;
    const priorMean = this.priorA / priorStrength;
    // Prior variance of a Beta(priorA, priorB).
    const priorVariance = (priorMean * (1 - priorMean)) / (priorStrength + 1);

    const totalCount = this.count + priorStrength;
    const totalSum = this.sum + priorStrength * priorMean;
    const totalSumSquares =
      this.sumSquares + priorStrength * (priorVariance + priorMean * priorMean);

    const mean = clamp(totalSum / totalCount, VARIANCE_FLOOR, 1 - VARIANCE_FLOOR);
    const rawVariance = totalSumSquares / totalCount - mean * mean;
    const maxVariance = mean * (1 - mean);
    const variance = clamp(rawVariance, VARIANCE_FLOOR, maxVariance * (1 - VARIANCE_FLOOR));

    const concentration = Math.max((mean * (1 - mean)) / variance - 1, CONCENTRATION_FLOOR);
    const a = Math.max(mean * concentration, CONCENTRATION_FLOOR);
    const b = Math.max((1 - mean) * concentration, CONCENTRATION_FLOOR);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      throw new BayesOutputGateError("NUMERIC", "Beta fit produced non-finite parameters");
    }
    return { a, b };
  }

  /** Mean of the fitted Beta. */
  mean(): number {
    const { a, b } = this.params();
    return a / (a + b);
  }

  /** Log-density of an observed score under the fitted Beta. */
  logDensity(score: number): number {
    const { a, b } = this.params();
    return betaLogDensity(score, a, b);
  }

  /** A serializable snapshot of the current state. */
  snapshot(): BetaModelSnapshot {
    return {
      count: this.count,
      sum: this.sum,
      sumSquares: this.sumSquares,
      prior: { a: this.priorA, b: this.priorB },
    };
  }
}
