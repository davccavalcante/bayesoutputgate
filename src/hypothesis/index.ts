// The hypothesis manager. For each quality dimension it keeps two calibrated Beta models, one for
// known-high-quality outputs and one for known-low-quality outputs, fit from labeled history and
// updatable online. It produces the dimension models the Bayes Factor calculator consumes.

import { BetaModel } from "../beta/index.js";
import { invariant } from "../errors.js";
import type { BetaParams, DimensionModel, LabeledObservation } from "../types.js";

/** Per-dimension configuration: weight in the combined Bayes Factor and the two regularizing priors. */
export interface DimensionConfig {
  readonly dimension: string;
  readonly weight?: number;
  readonly priorHigh?: BetaParams;
  readonly priorLow?: BetaParams;
}

/** Options for a {@link HypothesisManager}. */
export interface HypothesisManagerOptions {
  readonly dimensions?: readonly DimensionConfig[];
  readonly defaultWeight?: number;
  readonly defaultPriorHigh?: BetaParams;
  readonly defaultPriorLow?: BetaParams;
}

interface Entry {
  high: BetaModel;
  low: BetaModel;
  weight: number;
}

/** Manages the high-quality and low-quality score models for every dimension. */
export class HypothesisManager {
  private readonly entries = new Map<string, Entry>();
  private readonly defaultWeight: number;
  private readonly defaultPriorHigh: BetaParams;
  private readonly defaultPriorLow: BetaParams;
  private readonly configured = new Map<string, DimensionConfig>();

  constructor(options: HypothesisManagerOptions = {}) {
    this.defaultWeight = options.defaultWeight ?? 1;
    // Weakly informative defaults: high quality leans high, low quality leans low, both with a
    // concentration of only 3 pseudo-observations so labeled data dominates quickly.
    this.defaultPriorHigh = options.defaultPriorHigh ?? { a: 2, b: 1 };
    this.defaultPriorLow = options.defaultPriorLow ?? { a: 1, b: 2 };
    invariant(
      Number.isFinite(this.defaultWeight) && this.defaultWeight >= 0,
      "INVALID_CONFIG",
      `defaultWeight must be a non-negative finite number, got ${this.defaultWeight}`,
    );
    for (const config of options.dimensions ?? []) {
      this.configured.set(config.dimension, config);
      this.ensure(config.dimension);
    }
  }

  private ensure(dimension: string): Entry {
    const existing = this.entries.get(dimension);
    if (existing) {
      return existing;
    }
    const config = this.configured.get(dimension);
    const entry: Entry = {
      high: new BetaModel({ prior: config?.priorHigh ?? this.defaultPriorHigh }),
      low: new BetaModel({ prior: config?.priorLow ?? this.defaultPriorLow }),
      weight: config?.weight ?? this.defaultWeight,
    };
    invariant(
      Number.isFinite(entry.weight) && entry.weight >= 0,
      "INVALID_CONFIG",
      `weight for "${dimension}" must be a non-negative finite number, got ${entry.weight}`,
    );
    this.entries.set(dimension, entry);
    return entry;
  }

  /** Fold one labeled output into the high or low model of each scored dimension. */
  observe(observation: LabeledObservation): this {
    invariant(
      observation.label === "high" || observation.label === "low",
      "INVALID_OBSERVATION",
      `observation label must be "high" or "low", got ${String(observation.label)}`,
    );
    for (const score of observation.scores) {
      const entry = this.ensure(score.dimension);
      const model = observation.label === "high" ? entry.high : entry.low;
      model.observe(score.value);
    }
    return this;
  }

  /** Fold a batch of labeled observations. */
  fit(observations: Iterable<LabeledObservation>): this {
    for (const observation of observations) {
      this.observe(observation);
    }
    return this;
  }

  /** The dimension names this manager currently tracks. */
  get dimensions(): string[] {
    return [...this.entries.keys()];
  }

  /** Snapshot the current calibrated models as the dimension models the Bayes Factor consumes. */
  models(): DimensionModel[] {
    const out: DimensionModel[] = [];
    for (const [dimension, entry] of this.entries) {
      out.push({
        dimension,
        high: entry.high.params(),
        low: entry.low.params(),
        weight: entry.weight,
      });
    }
    return out;
  }

  /** Number of labeled observations folded into a dimension under one hypothesis. */
  observationCount(dimension: string, kind: "high" | "low"): number {
    const entry = this.entries.get(dimension);
    if (!entry) {
      return 0;
    }
    return (kind === "high" ? entry.high : entry.low).observations;
  }
}
