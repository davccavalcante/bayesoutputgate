// Multi-dimension utilities and the dependence diagnostic. The combined Bayes Factor sums per
// dimension log-density differences, which assumes the dimensions are conditionally independent
// given the hypothesis. Real scorers often correlate (factuality and fluency move together), and
// correlated dimensions double-count evidence and inflate the Bayes Factor. This module measures
// that dependence from history so a caller can detect when the independence assumption is unsafe.

import { invariant } from "../errors.js";
import type { ScoreVector } from "../types.js";

/** Pearson correlation between the scores of two dimensions across the history. */
export interface DimensionCorrelation {
  readonly a: string;
  readonly b: string;
  readonly correlation: number;
  readonly samples: number;
}

/** The result of measuring dependence between dimensions over a score history. */
export interface DependenceDiagnostic {
  readonly dimensions: readonly string[];
  /** All dimension pairs with a defined correlation, sorted by absolute correlation descending. */
  readonly pairs: readonly DimensionCorrelation[];
  /** Pairs whose absolute correlation is at or above the threshold. */
  readonly flagged: readonly DimensionCorrelation[];
  readonly maxAbsCorrelation: number;
  /** True when no pair crosses the threshold, so the independence assumption is reasonable. */
  readonly independenceAssumptionSafe: boolean;
}

/** Options for {@link dependenceDiagnostic}. */
export interface DependenceOptions {
  /** Absolute correlation at or above which a pair is flagged. Defaults to 0.5. */
  readonly threshold?: number;
}

/**
 * Measure pairwise dependence between dimensions across a history of score vectors. Correlation for
 * a pair is computed over the rows where both dimensions are present. A flagged pair warns that the
 * combined Bayes Factor will double-count evidence from those dimensions.
 */
export function dependenceDiagnostic(
  history: readonly ScoreVector[],
  options: DependenceOptions = {},
): DependenceDiagnostic {
  const threshold = options.threshold ?? 0.5;
  invariant(
    Number.isFinite(threshold) && threshold >= 0 && threshold <= 1,
    "INVALID_CONFIG",
    `threshold must be in [0, 1], got ${threshold}`,
  );
  invariant(
    history.length >= 2,
    "INVALID_OBSERVATION",
    "dependence diagnostic needs at least two score vectors",
  );

  const dimensionSet = new Set<string>();
  for (const vector of history) {
    for (const score of vector) {
      dimensionSet.add(score.dimension);
    }
  }
  const dimensions = [...dimensionSet].sort();
  const rows = history.map((vector) => {
    const map = new Map<string, number>();
    for (const score of vector) {
      map.set(score.dimension, score.value);
    }
    return map;
  });

  const pairs: DimensionCorrelation[] = [];
  for (let i = 0; i < dimensions.length; i++) {
    for (let j = i + 1; j < dimensions.length; j++) {
      const a = dimensions[i] as string;
      const b = dimensions[j] as string;
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of rows) {
        const x = row.get(a);
        const y = row.get(b);
        if (x !== undefined && y !== undefined) {
          xs.push(x);
          ys.push(y);
        }
      }
      if (xs.length >= 2) {
        const correlation = pearson(xs, ys);
        if (Number.isFinite(correlation)) {
          pairs.push({ a, b, correlation, samples: xs.length });
        }
      }
    }
  }

  pairs.sort((left, right) => Math.abs(right.correlation) - Math.abs(left.correlation));
  const maxAbsCorrelation =
    pairs.length > 0 ? Math.abs((pairs[0] as DimensionCorrelation).correlation) : 0;
  const flagged = pairs.filter((pair) => Math.abs(pair.correlation) >= threshold);

  return {
    dimensions,
    pairs,
    flagged,
    maxAbsCorrelation,
    independenceAssumptionSafe: flagged.length === 0,
  };
}

function pearson(xs: readonly number[], ys: readonly number[]): number {
  const n = xs.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i] as number;
    sumY += ys[i] as number;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (let i = 0; i < n; i++) {
    const dx = (xs[i] as number) - meanX;
    const dy = (ys[i] as number) - meanY;
    covariance += dx * dy;
    varianceX += dx * dx;
    varianceY += dy * dy;
  }
  if (varianceX === 0 || varianceY === 0) {
    return 0;
  }
  return covariance / Math.sqrt(varianceX * varianceY);
}
