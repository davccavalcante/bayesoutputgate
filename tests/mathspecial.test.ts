import { describe, expect, it } from "vitest";
import {
  betaCdf,
  betaLogDensity,
  lbeta,
  lgamma,
  logChoose,
  logMarginalBernoulli,
  logSumExp,
} from "../src/mathspecial.js";

describe("lgamma", () => {
  it("matches known values", () => {
    expect(lgamma(1)).toBeCloseTo(0, 10);
    expect(lgamma(2)).toBeCloseTo(0, 10);
    expect(lgamma(3)).toBeCloseTo(Math.log(2), 9);
    expect(lgamma(5)).toBeCloseTo(Math.log(24), 8);
    expect(lgamma(0.5)).toBeCloseTo(0.5 * Math.log(Math.PI), 8);
  });

  it("throws on a non-positive argument", () => {
    expect(() => lgamma(0)).toThrow();
    expect(() => lgamma(-1)).toThrow();
  });
});

describe("lbeta", () => {
  it("matches known values", () => {
    expect(lbeta(1, 1)).toBeCloseTo(0, 10);
    // B(2, 3) = 1 * 2 / 24 = 1 / 12.
    expect(lbeta(2, 3)).toBeCloseTo(Math.log(1 / 12), 9);
  });
});

describe("betaLogDensity", () => {
  it("is the uniform density for Beta(1, 1)", () => {
    expect(betaLogDensity(0.5, 1, 1)).toBeCloseTo(0, 12);
    expect(betaLogDensity(0.2, 1, 1)).toBeCloseTo(0, 12);
  });

  it("integrates to one over the unit interval", () => {
    const steps = 20000;
    let sum = 0;
    for (let i = 0; i < steps; i++) {
      const x = (i + 0.5) / steps;
      sum += Math.exp(betaLogDensity(x, 2, 5));
    }
    expect(sum / steps).toBeCloseTo(1, 2);
  });

  it("is negative infinity outside the unit interval", () => {
    expect(betaLogDensity(-0.1, 2, 2)).toBe(Number.NEGATIVE_INFINITY);
    expect(betaLogDensity(1.1, 2, 2)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("logMarginalBernoulli", () => {
  it("matches the uniform-prior closed form", () => {
    // s = 1, n = 1, uniform: B(2, 1) / B(1, 1) = 1/2.
    expect(logMarginalBernoulli(1, 1, 1, 1)).toBeCloseTo(Math.log(0.5), 10);
    // s = 0, n = 2, uniform: B(1, 3) / B(1, 1) = 1/3.
    expect(logMarginalBernoulli(0, 2, 1, 1)).toBeCloseTo(Math.log(1 / 3), 9);
  });

  it("throws on impossible counts", () => {
    expect(() => logMarginalBernoulli(3, 2, 1, 1)).toThrow();
  });
});

describe("logChoose", () => {
  it("matches binomial coefficients", () => {
    expect(Math.exp(logChoose(5, 2))).toBeCloseTo(10, 6);
    expect(logChoose(5, 6)).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("logSumExp", () => {
  it("is numerically stable", () => {
    expect(logSumExp([0, 0])).toBeCloseTo(Math.log(2), 12);
    expect(logSumExp([])).toBe(Number.NEGATIVE_INFINITY);
    expect(logSumExp([1000, 1000])).toBeCloseTo(1000 + Math.log(2), 6);
  });
});

describe("betaCdf", () => {
  it("matches known values", () => {
    expect(betaCdf(0.5, 1, 1)).toBeCloseTo(0.5, 10);
    expect(betaCdf(0.3, 1, 1)).toBeCloseTo(0.3, 10);
    expect(betaCdf(0.5, 2, 2)).toBeCloseTo(0.5, 8);
    expect(betaCdf(0.5, 5, 5)).toBeCloseTo(0.5, 8);
    expect(betaCdf(0, 3, 4)).toBe(0);
    expect(betaCdf(1, 3, 4)).toBe(1);
  });

  it("is monotonic non-decreasing", () => {
    let previous = -1;
    for (let i = 0; i <= 20; i++) {
      const cdf = betaCdf(i / 20, 2, 5);
      expect(cdf).toBeGreaterThanOrEqual(previous);
      previous = cdf;
    }
  });
});
