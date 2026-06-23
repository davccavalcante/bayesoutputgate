import { describe, expect, it } from "vitest";
import { mulberry32, sampleBernoulli, sampleBeta, sampleGamma } from "../src/rng.js";

describe("rng", () => {
  it("is deterministic for a given seed", () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect(a()).toBe(b());
    expect(a()).toBe(b());
  });

  it("samples Gamma for shape below one and at or above one", () => {
    const rng = mulberry32(3);
    expect(sampleGamma(rng, 0.5)).toBeGreaterThan(0);
    expect(sampleGamma(rng, 5)).toBeGreaterThan(0);
    expect(() => sampleGamma(rng, 0)).toThrow();
  });

  it("samples Beta within the unit interval", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 50; i++) {
      const x = sampleBeta(rng, 2, 5);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1);
    }
  });

  it("samples Bernoulli at roughly the given rate", () => {
    const rng = mulberry32(9);
    let sum = 0;
    for (let i = 0; i < 2000; i++) {
      sum += sampleBernoulli(rng, 0.7);
    }
    expect(sum / 2000).toBeGreaterThan(0.65);
    expect(sum / 2000).toBeLessThan(0.75);
  });
});
