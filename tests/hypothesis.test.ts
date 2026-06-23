import { describe, expect, it } from "vitest";
import { bayesFactor } from "../src/bayesfactor/index.js";
import { HypothesisManager } from "../src/hypothesis/index.js";
import { mulberry32, sampleBeta } from "../src/rng.js";
import type { LabeledObservation } from "../src/types.js";

function labeledHistory(seed: number, n: number): LabeledObservation[] {
  const rng = mulberry32(seed);
  const out: LabeledObservation[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      scores: [{ dimension: "factuality", value: sampleBeta(rng, 9, 2) }],
      label: "high",
    });
    out.push({ scores: [{ dimension: "factuality", value: sampleBeta(rng, 2, 9) }], label: "low" });
  }
  return out;
}

describe("HypothesisManager", () => {
  it("fits separated high and low models from labeled history", () => {
    const manager = new HypothesisManager();
    manager.fit(labeledHistory(11, 800));
    const models = manager.models();
    expect(models).toHaveLength(1);
    const model = models[0];
    const highMean = (model?.high.a ?? 0) / ((model?.high.a ?? 0) + (model?.high.b ?? 1));
    const lowMean = (model?.low.a ?? 0) / ((model?.low.a ?? 0) + (model?.low.b ?? 1));
    expect(highMean).toBeGreaterThan(0.75);
    expect(lowMean).toBeLessThan(0.25);
    expect(manager.observationCount("factuality", "high")).toBe(800);
  });

  it("produces models the Bayes Factor uses to favor high quality on a high score", () => {
    const manager = new HypothesisManager({ dimensions: [{ dimension: "factuality", weight: 1 }] });
    manager.fit(labeledHistory(5, 600));
    const result = bayesFactor([{ dimension: "factuality", value: 0.92 }], manager.models());
    expect(result.favored).toBe("high");
    const low = bayesFactor([{ dimension: "factuality", value: 0.08 }], manager.models());
    expect(low.favored).toBe("low");
  });

  it("rejects an invalid label", () => {
    const manager = new HypothesisManager();
    expect(() =>
      manager.observe({ scores: [{ dimension: "x", value: 0.5 }], label: "maybe" as never }),
    ).toThrow();
  });
});
