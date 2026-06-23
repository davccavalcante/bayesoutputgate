// A small, seeded pseudo-random generator and the samplers BayesOutputGate uses in calibration
// tests and benchmarks. Deterministic given a seed, so simulation-based checks are reproducible.
// Not for cryptographic use.

import { BayesOutputGateError } from "./errors.js";

/** A function returning the next pseudo-random number in [0, 1). */
export type Rng = () => number;

/** Mulberry32: a fast, seeded 32-bit generator with good statistical properties for simulation. */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sample a Gamma(shape, 1) variate using the Marsaglia and Tsang method. */
export function sampleGamma(rng: Rng, shape: number): number {
  if (shape <= 0 || !Number.isFinite(shape)) {
    throw new BayesOutputGateError("NUMERIC", `Gamma shape must be positive, got ${shape}`);
  }
  if (shape < 1) {
    // Boost a sub-unit shape: Gamma(shape) = Gamma(shape + 1) * U^(1/shape).
    const u = sampleUnitInterval(rng);
    return sampleGamma(rng, shape + 1) * u ** (1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x = 0;
    let v = 0;
    do {
      x = standardNormal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = sampleUnitInterval(rng);
    if (u < 1 - 0.0331 * x * x * x * x) {
      return d * v;
    }
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
}

/** Sample a Beta(a, b) variate as G(a) / (G(a) + G(b)) with independent Gamma draws. */
export function sampleBeta(rng: Rng, a: number, b: number): number {
  const x = sampleGamma(rng, a);
  const y = sampleGamma(rng, b);
  const sum = x + y;
  return sum === 0 ? 0.5 : x / sum;
}

/** Sample a Bernoulli(p) outcome as 1 or 0. */
export function sampleBernoulli(rng: Rng, p: number): number {
  return rng() < p ? 1 : 0;
}

function sampleUnitInterval(rng: Rng): number {
  // Avoid exactly 0 so logs and powers stay finite.
  let u = rng();
  while (u <= 0) u = rng();
  return u;
}

function standardNormal(rng: Rng): number {
  // Box-Muller transform.
  const u1 = sampleUnitInterval(rng);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
