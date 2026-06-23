import { describe, expect, it } from "vitest";
import {
  logBinaryMarginalLikelihood,
  logScoreLikelihood,
  logVectorLikelihood,
  toScoreMap,
} from "../src/likelihood/index.js";
import type { DimensionModel } from "../src/types.js";

const models: DimensionModel[] = [
  { dimension: "factuality", high: { a: 8, b: 2 }, low: { a: 2, b: 8 }, weight: 1 },
  { dimension: "safety", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 2 },
];

describe("logScoreLikelihood", () => {
  it("is the Beta log-density", () => {
    expect(logScoreLikelihood(0.5, { a: 1, b: 1 })).toBeCloseTo(0, 12);
  });
});

describe("logBinaryMarginalLikelihood", () => {
  it("matches the uniform-prior closed form", () => {
    expect(logBinaryMarginalLikelihood(1, 1, { a: 1, b: 1 })).toBeCloseTo(Math.log(0.5), 10);
  });
});

describe("toScoreMap", () => {
  it("builds a map from a score vector", () => {
    const map = toScoreMap([
      { dimension: "a", value: 0.5 },
      { dimension: "b", value: 0.9 },
    ]);
    expect(map.get("b")).toBe(0.9);
  });

  it("rejects duplicates and out-of-range values", () => {
    expect(() =>
      toScoreMap([
        { dimension: "a", value: 0.5 },
        { dimension: "a", value: 0.6 },
      ]),
    ).toThrow();
    expect(() => toScoreMap([{ dimension: "a", value: 2 }])).toThrow();
  });
});

describe("logVectorLikelihood", () => {
  it("sums weighted matched dimensions and counts matches", () => {
    const scores = [
      { dimension: "factuality", value: 0.9 },
      { dimension: "safety", value: 0.95 },
    ];
    const high = logVectorLikelihood(scores, models, "high");
    const low = logVectorLikelihood(scores, models, "low");
    expect(high.matched).toBe(2);
    expect(high.logLikelihood).toBeGreaterThan(low.logLikelihood);
  });

  it("skips dimensions without a score", () => {
    const result = logVectorLikelihood([{ dimension: "factuality", value: 0.9 }], models, "high");
    expect(result.matched).toBe(1);
  });

  it("rejects a negative weight", () => {
    const bad: DimensionModel[] = [
      { dimension: "a", high: { a: 2, b: 2 }, low: { a: 2, b: 2 }, weight: -1 },
    ];
    expect(() => logVectorLikelihood([{ dimension: "a", value: 0.5 }], bad, "high")).toThrow();
  });
});
