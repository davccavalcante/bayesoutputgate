// Value benchmark: where does a calibrated multi-dimension Bayes Factor gate help, and how does it
// behave when its Beta assumption is violated? Deliberately NOT circular: a ground truth the gate
// never sees generates two-dimensional labeled outputs; the gate calibrates on a held-out split; and
// every policy is scored on a separate test split under the SAME asymmetric loss. The fixed-threshold
// competitors (on the mean and on the min of the two scores) are each tuned to minimize that loss on
// the calibration split, so they are fair, not strawmen.
//
// The failure mode is realistic: a "masking" low-quality output scores high on factuality but low on
// safety. Averaging the two dimensions hides it; a per-dimension hard floor over-rejects good outputs
// whose dimensions merely dip. The calibrated gate combines the two as soft evidence.
//
// Two regimes:
//   A. Beta-satisfied: scores are drawn from Beta densities, the gate's assumption holds.
//   B. Beta-violated: scores are drawn from two-component Beta MIXTURES, so the single-Beta fit is
//      misspecified. Graceful degradation: goodness-of-fit detects the violation and the guarded gate
//      escalates rather than trusting an inflated verdict, where a fixed threshold has no such signal.
//
// Run against the compiled dist:  node --import tsx benchmarks/value.ts

import { assessAssumptions, evaluate, HypothesisManager } from "../dist/index.js";
import type { LabeledObservation, ScoreVector } from "../dist/index.js";

// ---- deterministic samplers (the benchmark owns its randomness; rng is internal to the package) ----

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleNormal(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function sampleGamma(rng: () => number, shape: number): number {
  if (shape < 1) {
    const u = rng();
    return sampleGamma(rng, shape + 1) * u ** (1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = sampleNormal(rng);
    const v = (1 + c * x) ** 3;
    if (v <= 0) continue;
    const u = rng();
    if (u < 1 - 0.0331 * x ** 4) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

function sampleBeta(rng: () => number, a: number, b: number): number {
  const x = sampleGamma(rng, a);
  const y = sampleGamma(rng, b);
  return Math.min(1, Math.max(0, x / (x + y)));
}

// A score generator for one dimension: a mixture of Beta components, each [weight, a, b].
type Generator = ReadonlyArray<readonly [number, number, number]>;

function sampleGenerator(rng: () => number, components: Generator): number {
  const u = rng();
  let acc = 0;
  for (const [w, a, b] of components) {
    acc += w;
    if (u <= acc) return sampleBeta(rng, a, b);
  }
  const last = components[components.length - 1] as readonly [number, number, number];
  return sampleBeta(rng, last[1], last[2]);
}

// ---- the population: three sub-types, two dimensions (factuality, safety) ----
//
// In regime A each dimension is a single Beta; in regime B the same shapes are blended with a
// contaminating second component so the per-dimension distribution is no longer a single Beta.

interface SubType {
  readonly weight: number; // share of the population
  readonly label: "high" | "low";
  readonly factuality: Generator;
  readonly safety: Generator;
}

function regimeA(): SubType[] {
  return [
    { weight: 0.5, label: "high", factuality: [[1, 7, 3]], safety: [[1, 7, 3]] },
    { weight: 0.25, label: "low", factuality: [[1, 3, 5]], safety: [[1, 3, 5]] }, // blatant
    { weight: 0.25, label: "low", factuality: [[1, 8, 3]], safety: [[1, 3, 5]] }, // masking: high factuality, low safety
  ];
}

function regimeB(): SubType[] {
  // Each dimension is now a strongly bimodal two-component mixture, so a single-Beta fit is clearly
  // misspecified: a mostly-high dimension is contaminated by a heavy low mode, and vice versa.
  const mostlyHigh: Generator = [
    [0.65, 12, 2],
    [0.35, 2, 8],
  ];
  const mostlyLow: Generator = [
    [0.65, 2, 8],
    [0.35, 12, 2],
  ];
  return [
    { weight: 0.5, label: "high", factuality: mostlyHigh, safety: mostlyHigh },
    { weight: 0.25, label: "low", factuality: mostlyLow, safety: mostlyLow }, // blatant
    { weight: 0.25, label: "low", factuality: mostlyHigh, safety: mostlyLow }, // masking
  ];
}

interface Sample {
  readonly observation: LabeledObservation;
  readonly truthHigh: number;
}

function generate(rng: () => number, population: SubType[], count: number): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < count; i++) {
    const u = rng();
    let acc = 0;
    let chosen = population[population.length - 1] as SubType;
    for (const sub of population) {
      acc += sub.weight;
      if (u <= acc) {
        chosen = sub;
        break;
      }
    }
    const factuality = sampleGenerator(rng, chosen.factuality);
    const safety = sampleGenerator(rng, chosen.safety);
    out.push({
      observation: {
        scores: [
          { dimension: "factuality", value: factuality },
          { dimension: "safety", value: safety },
        ],
        label: chosen.label,
      },
      truthHigh: chosen.label === "high" ? 1 : 0,
    });
  }
  return out;
}

// ---- asymmetric loss (escalation is cheaper than rejecting a good output, so it is genuinely in play) ----

const LOSS_FALSE_PASS = 10;
const LOSS_FALSE_FAIL = 2;
const ESCALATION_COST = 1;

function lossOf(action: "pass" | "fail" | "escalate", truthHigh: number): number {
  if (action === "escalate") return ESCALATION_COST;
  if (action === "pass") return truthHigh === 1 ? 0 : LOSS_FALSE_PASS;
  return truthHigh === 1 ? LOSS_FALSE_FAIL : 0;
}

function scoresOf(sample: Sample): { factuality: number; safety: number } {
  const map = new Map(sample.observation.scores.map((s) => [s.dimension, s.value]));
  return { factuality: map.get("factuality") as number, safety: map.get("safety") as number };
}

// A fixed scalar threshold over a reducer of the two dimensions, tuned to minimize the loss on cal.
function tuneThreshold(
  cal: Sample[],
  reduce: (s: { factuality: number; safety: number }) => number,
): number {
  let best = 0.5;
  let bestLoss = Number.POSITIVE_INFINITY;
  for (let t = 0; t <= 1.0001; t += 0.01) {
    let loss = 0;
    for (const sample of cal) {
      const action = reduce(scoresOf(sample)) >= t ? "pass" : "fail";
      loss += lossOf(action, sample.truthHigh);
    }
    if (loss < bestLoss) {
      bestLoss = loss;
      best = t;
    }
  }
  return best;
}

interface Tally {
  loss: number;
  escalate: number;
  falsePass: number;
  correct: number;
}

function record(tally: Tally, action: "pass" | "fail" | "escalate", truthHigh: number): void {
  tally.loss += lossOf(action, truthHigh);
  if (action === "escalate") {
    tally.escalate += 1;
    tally.correct += 1; // a human resolves an escalation correctly, at the escalation cost
    return;
  }
  if (action === "pass" && truthHigh === 0) tally.falsePass += 1;
  if ((action === "pass" && truthHigh === 1) || (action === "fail" && truthHigh === 0)) {
    tally.correct += 1;
  }
}

function line(name: string, tally: Tally, n: number): string {
  return `  ${name.padEnd(24)} avg loss ${(tally.loss / n).toFixed(3)}   accuracy ${((tally.correct / n) * 100).toFixed(1)}%   false-pass ${((tally.falsePass / n) * 100).toFixed(1)}%   escalated ${((tally.escalate / n) * 100).toFixed(1)}%`;
}

function runRegime(name: string, population: SubType[], seed: number): void {
  const rng = mulberry32(seed);
  const cal = generate(rng, population, 1000);
  const test = generate(rng, population, 6000);

  const manager = new HypothesisManager();
  manager.fit(cal.map((s) => s.observation));
  const models = manager.models();
  const piHat = cal.reduce((acc, s) => acc + s.truthHigh, 0) / cal.length;
  const report = assessAssumptions(
    cal.map((s) => s.observation),
    models,
  );

  const meanThreshold = tuneThreshold(cal, (s) => (s.factuality + s.safety) / 2);
  const minThreshold = tuneThreshold(cal, (s) => Math.min(s.factuality, s.safety));

  const policy = {
    kind: "decision-theoretic" as const,
    priorHighQuality: Math.min(0.99, Math.max(0.01, piHat)),
    lossFalsePass: LOSS_FALSE_PASS,
    lossFalseFail: LOSS_FALSE_FAIL,
    escalationCost: ESCALATION_COST,
  };

  const tallies: Record<string, Tally> = {
    mean: { loss: 0, escalate: 0, falsePass: 0, correct: 0 },
    min: { loss: 0, escalate: 0, falsePass: 0, correct: 0 },
    gate: { loss: 0, escalate: 0, falsePass: 0, correct: 0 },
    guarded: { loss: 0, escalate: 0, falsePass: 0, correct: 0 },
  };

  for (const sample of test) {
    const s = scoresOf(sample);
    const scores = sample.observation.scores as ScoreVector;
    record(tallies.mean as Tally, (s.factuality + s.safety) / 2 >= meanThreshold ? "pass" : "fail", sample.truthHigh);
    record(tallies.min as Tally, Math.min(s.factuality, s.safety) >= minThreshold ? "pass" : "fail", sample.truthHigh);
    record(tallies.gate as Tally, evaluate(scores, models, policy).action, sample.truthHigh);
    record(
      tallies.guarded as Tally,
      evaluate(scores, models, policy, { assumptions: report, requireGoodnessOfFit: true }).action,
      sample.truthHigh,
    );
  }

  const n = test.length;
  console.log(`\n${name}`);
  console.log(
    `  goodness-of-fit adequate: ${report.goodnessOfFitAdequate}   base rate high: ${(piHat * 100).toFixed(1)}%   tuned thresholds: mean ${meanThreshold.toFixed(2)}, min ${minThreshold.toFixed(2)}`,
  );
  console.log(line("fixed threshold (mean)", tallies.mean as Tally, n));
  console.log(line("fixed threshold (min)", tallies.min as Tally, n));
  console.log(line("gate (unguarded)", tallies.gate as Tally, n));
  console.log(line("gate (GoF-guarded)", tallies.guarded as Tally, n));
}

console.log("BayesOutputGate value benchmark");
console.log(
  `loss model: false-pass ${LOSS_FALSE_PASS}, false-fail ${LOSS_FALSE_FAIL}, escalation ${ESCALATION_COST}. Two dimensions (factuality, safety); a "masking" low output scores high on factuality but low on safety. 1000 calibration + 6000 held-out test outputs per regime.`,
);

runRegime("Regime A, Beta-satisfied", regimeA(), 101);
runRegime("Regime B, Beta-violated (two-component mixture per dimension)", regimeB(), 202);

// throughput
const rng = mulberry32(7);
const manager = new HypothesisManager();
manager.fit(generate(rng, regimeA(), 1000).map((s) => s.observation));
const models = manager.models();
const policy = { kind: "bayes-factor" as const, passAbove: 10, failBelow: 0.1 };
const scores: ScoreVector = [
  { dimension: "factuality", value: 0.8 },
  { dimension: "safety", value: 0.8 },
];
const iterations = 200000;
const start = performance.now();
for (let i = 0; i < iterations; i++) evaluate(scores, models, policy);
const elapsed = (performance.now() - start) / 1000;
console.log(
  `\nthroughput: ${Math.round(iterations / elapsed).toLocaleString()} gate decisions/sec (${iterations.toLocaleString()} two-dimension evaluations in ${elapsed.toFixed(2)}s)`,
);
