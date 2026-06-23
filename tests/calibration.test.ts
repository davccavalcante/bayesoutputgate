import { describe, expect, it } from "vitest";
import { BetaModel } from "../src/beta/index.js";
import type { Prediction } from "../src/calibration/index.js";
import {
  brierScore,
  expectedCalibrationError,
  goodnessOfFit,
  reliability,
} from "../src/calibration/index.js";
import { mulberry32, sampleBeta } from "../src/rng.js";

describe("goodnessOfFit", () => {
  it("accepts scores that really are Beta-distributed", () => {
    const rng = mulberry32(4);
    const samples = Array.from({ length: 2000 }, () => sampleBeta(rng, 5, 2));
    const gof = goodnessOfFit(samples, { a: 5, b: 2 }, 0.01);
    expect(gof.adequate).toBe(true);
    expect(gof.ksStatistic).toBeLessThan(gof.criticalValue);
  });

  it("rejects scores that are not Beta-distributed (discrete clusters)", () => {
    const rng = mulberry32(8);
    const levels = [0.2, 0.5, 0.8];
    const samples = Array.from({ length: 1500 }, () => levels[Math.floor(rng() * 3)] as number);
    const model = BetaModel.fromSamples(samples);
    const gof = goodnessOfFit(samples, model.params());
    expect(gof.adequate).toBe(false);
    expect(gof.ksStatistic).toBeGreaterThan(gof.criticalValue);
  });

  it("needs at least five samples", () => {
    expect(() => goodnessOfFit([0.5], { a: 2, b: 2 })).toThrow();
  });
});

describe("brierScore", () => {
  it("is zero for perfect predictions", () => {
    expect(
      brierScore([
        { probability: 1, outcome: 1 },
        { probability: 0, outcome: 0 },
      ]),
    ).toBeCloseTo(0, 12);
  });

  it("is 0.25 for always-half on balanced outcomes", () => {
    expect(
      brierScore([
        { probability: 0.5, outcome: 1 },
        { probability: 0.5, outcome: 0 },
      ]),
    ).toBeCloseTo(0.25, 12);
  });

  it("validates probability and outcome", () => {
    expect(() => brierScore([{ probability: 2, outcome: 1 }])).toThrow();
    expect(() => brierScore([{ probability: 0.5, outcome: 2 }])).toThrow();
  });
});

describe("expectedCalibrationError and reliability", () => {
  it("is near zero when predicted rates match empirical rates", () => {
    const predictions: Prediction[] = [];
    for (let i = 0; i < 100; i++) predictions.push({ probability: 0.8, outcome: i < 80 ? 1 : 0 });
    for (let i = 0; i < 100; i++) predictions.push({ probability: 0.3, outcome: i < 30 ? 1 : 0 });
    expect(expectedCalibrationError(predictions, 10)).toBeLessThan(0.02);
    const diagram = reliability(predictions, 10);
    expect(diagram.reduce((sum, bin) => sum + bin.count, 0)).toBe(200);
  });

  it("is large for anti-calibrated predictions", () => {
    const predictions: Prediction[] = [];
    for (let i = 0; i < 100; i++) predictions.push({ probability: 0.9, outcome: i < 10 ? 1 : 0 });
    expect(expectedCalibrationError(predictions, 10)).toBeGreaterThan(0.5);
  });
});
