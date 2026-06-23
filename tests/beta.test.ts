import { describe, expect, it } from "vitest";
import { BetaModel } from "../src/beta/index.js";
import { mulberry32, sampleBeta } from "../src/rng.js";

describe("BetaModel", () => {
  it("returns its prior when cold", () => {
    const model = new BetaModel({ prior: { a: 2, b: 2 } });
    const params = model.params();
    expect(params.a).toBeCloseTo(2, 6);
    expect(params.b).toBeCloseTo(2, 6);
  });

  it("recovers the mean and concentration from samples", () => {
    const rng = mulberry32(7);
    const model = new BetaModel();
    for (let i = 0; i < 4000; i++) {
      model.observe(sampleBeta(rng, 8, 2));
    }
    expect(model.mean()).toBeCloseTo(0.8, 1);
    const params = model.params();
    expect(params.a).toBeGreaterThan(4);
    expect(params.b).toBeGreaterThan(1);
  });

  it("produces a density that integrates to one", () => {
    const rng = mulberry32(3);
    const model = new BetaModel();
    for (let i = 0; i < 3000; i++) {
      model.observe(sampleBeta(rng, 3, 3));
    }
    const steps = 10000;
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const x = (i + 0.5) / steps;
      sum += Math.exp(model.logDensity(x));
    }
    expect(sum / steps).toBeCloseTo(1, 1);
  });

  it("validates scores and round-trips through a snapshot", () => {
    const model = new BetaModel();
    model.observe(0.5).observe(0.7);
    expect(() => model.observe(1.5)).toThrow();
    expect(() => model.observe(Number.NaN)).toThrow();
    const restored = BetaModel.fromSnapshot(model.snapshot());
    expect(restored.mean()).toBeCloseTo(model.mean(), 12);
    expect(restored.observations).toBe(model.observations);
  });

  it("rejects an invalid prior", () => {
    expect(() => new BetaModel({ prior: { a: 0, b: 1 } })).toThrow();
    expect(() => new BetaModel({ prior: { a: 1, b: Number.POSITIVE_INFINITY } })).toThrow();
  });
});
