// Special functions BayesOutputGate needs for the Bayes Factor: the log-gamma function, the
// log-beta function, the log-density of a Beta distribution, and the log marginal likelihood of
// Bernoulli outcomes under a Beta prior (the Beta-Binomial). Everything is computed in log space
// for numerical stability and is pure and node-free.

import { BayesOutputGateError } from "./errors.js";

const LN_SQRT_2PI = 0.9189385332046728;

// Lanczos approximation coefficients (g = 7, n = 9), written as their shortest round-trip doubles.
// Accurate to roughly 15 significant digits across the range BayesOutputGate uses.
const LANCZOS_G = 7;
const LANCZOS_COEFFICIENTS = [
  0.9999999999998099, 676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
  12.507343278686905, -0.13857109526572012, 0.000009984369578019572, 1.5056327351493116e-7,
] as const;

/** Natural logarithm of the gamma function for x > 0, via the Lanczos approximation. */
export function lgamma(x: number): number {
  if (!Number.isFinite(x) || x <= 0) {
    throw new BayesOutputGateError(
      "NUMERIC",
      `lgamma requires a positive finite argument, got ${x}`,
    );
  }
  // Reflection is unnecessary here because the gate only ever evaluates lgamma at positive
  // arguments (Beta parameters, counts plus one), so the x < 0.5 branch is intentionally omitted.
  const z = x - 1;
  let acc = LANCZOS_COEFFICIENTS[0] as number;
  for (let i = 1; i < LANCZOS_COEFFICIENTS.length; i++) {
    acc += (LANCZOS_COEFFICIENTS[i] as number) / (z + i);
  }
  const t = z + LANCZOS_G + 0.5;
  return LN_SQRT_2PI + (z + 0.5) * Math.log(t) - t + Math.log(acc);
}

/** Natural logarithm of the beta function, ln B(a, b) = lgamma(a) + lgamma(b) - lgamma(a + b). */
export function lbeta(a: number, b: number): number {
  return lgamma(a) + lgamma(b) - lgamma(a + b);
}

/** Natural logarithm of the binomial coefficient C(n, k), for integers 0 <= k <= n. */
export function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) {
    return Number.NEGATIVE_INFINITY;
  }
  return lgamma(n + 1) - lgamma(k + 1) - lgamma(n - k + 1);
}

/**
 * Log-density of a Beta(a, b) distribution evaluated at x in [0, 1]. Returns -Infinity outside the
 * open interval unless the relevant shape parameter makes the boundary finite. Used as the
 * calibrated likelihood of a continuous score under one hypothesis.
 */
export function betaLogDensity(x: number, a: number, b: number): number {
  if (a <= 0 || b <= 0) {
    throw new BayesOutputGateError(
      "NUMERIC",
      `Beta shape parameters must be positive, got a=${a}, b=${b}`,
    );
  }
  if (x < 0 || x > 1 || !Number.isFinite(x)) {
    return Number.NEGATIVE_INFINITY;
  }
  if (x === 0) {
    if (a < 1) return Number.POSITIVE_INFINITY;
    if (a > 1) return Number.NEGATIVE_INFINITY;
    return -lbeta(a, b) + (b - 1) * Math.log(1); // a === 1: density is b at 0, log is log(b)
  }
  if (x === 1) {
    if (b < 1) return Number.POSITIVE_INFINITY;
    if (b > 1) return Number.NEGATIVE_INFINITY;
    return -lbeta(a, b); // b === 1: density is a at 1
  }
  return (a - 1) * Math.log(x) + (b - 1) * Math.log1p(-x) - lbeta(a, b);
}

/**
 * Log marginal likelihood of observing `successes` successes in `trials` exchangeable Bernoulli
 * draws under a Beta(a, b) prior on the success rate, integrating the rate out. The binomial
 * coefficient is intentionally excluded because it cancels in any Bayes Factor over the same data.
 */
export function logMarginalBernoulli(
  successes: number,
  trials: number,
  a: number,
  b: number,
): number {
  if (successes < 0 || trials < 0 || successes > trials) {
    throw new BayesOutputGateError(
      "NUMERIC",
      `invalid Bernoulli counts: ${successes} successes in ${trials} trials`,
    );
  }
  if (a <= 0 || b <= 0) {
    throw new BayesOutputGateError(
      "NUMERIC",
      `Beta prior parameters must be positive, got a=${a}, b=${b}`,
    );
  }
  return lbeta(successes + a, trials - successes + b) - lbeta(a, b);
}

/**
 * Log probability mass of the Beta-Binomial distribution: `successes` successes in `trials` draws
 * under a Beta(a, b) prior, including the binomial coefficient. Provided for completeness and for
 * predictive checks.
 */
export function logBetaBinomialPmf(
  successes: number,
  trials: number,
  a: number,
  b: number,
): number {
  return logChoose(trials, successes) + logMarginalBernoulli(successes, trials, a, b);
}

/** Numerically stable log of a sum of exponentials. Returns -Infinity for an empty input. */
export function logSumExp(values: readonly number[]): number {
  if (values.length === 0) {
    return Number.NEGATIVE_INFINITY;
  }
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    if (v > max) max = v;
  }
  if (max === Number.NEGATIVE_INFINITY) {
    return Number.NEGATIVE_INFINITY;
  }
  if (max === Number.POSITIVE_INFINITY) {
    return Number.POSITIVE_INFINITY;
  }
  let sum = 0;
  for (const v of values) {
    sum += Math.exp(v - max);
  }
  return max + Math.log(sum);
}

/** Clamp x into the inclusive range [lo, hi]. */
export function clamp(x: number, lo: number, hi: number): number {
  if (x < lo) return lo;
  if (x > hi) return hi;
  return x;
}

/**
 * Regularized incomplete beta function I_x(a, b), evaluated by the Lentz continued fraction. This is
 * the cumulative distribution function of a Beta(a, b) and underpins the goodness-of-fit check that
 * detects when scores are not actually Beta-distributed.
 */
export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (a <= 0 || b <= 0) {
    throw new BayesOutputGateError(
      "NUMERIC",
      `incomplete beta requires positive shapes, got a=${a}, b=${b}`,
    );
  }
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const logFront = lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log1p(-x);
  const front = Math.exp(logFront);
  if (x < (a + 1) / (a + b + 2)) {
    return (front * betaContinuedFraction(x, a, b)) / a;
  }
  return 1 - (front * betaContinuedFraction(1 - x, b, a)) / b;
}

/** Cumulative distribution function of a Beta(a, b) distribution. */
export function betaCdf(x: number, a: number, b: number): number {
  return regularizedIncompleteBeta(x, a, b);
}

function betaContinuedFraction(x: number, a: number, b: number): number {
  const maxIterations = 200;
  const epsilon = 3e-12;
  const tiny = 1e-300;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIterations; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < epsilon) {
      break;
    }
  }
  return h;
}
