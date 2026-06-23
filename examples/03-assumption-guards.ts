// Assumption guards: when the dimensions are correlated, the Bayes Factor double-counts evidence.
// With requireIndependence the gate escalates instead of trusting an inflated verdict.
// Run:  node --import tsx examples/03-assumption-guards.ts

import { OutputGateMonitor, type LabeledObservation } from "../dist/index.js";

// A deterministic linear-congruential generator so the example is reproducible.
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const next = rng(7);
const history: LabeledObservation[] = [];
for (let i = 0; i < 300; i++) {
  // factuality and fluency move together (the scorer conflates them); safety is independent.
  const good = 0.7 + next() * 0.25;
  history.push({
    scores: [
      { dimension: "factuality", value: good },
      { dimension: "fluency", value: Math.min(1, good + (next() - 0.5) * 0.04) },
    ],
    label: "high",
  });
  const bad = next() * 0.3;
  history.push({
    scores: [
      { dimension: "factuality", value: bad },
      { dimension: "fluency", value: Math.max(0, bad + (next() - 0.5) * 0.04) },
    ],
    label: "low",
  });
}

const monitor = new OutputGateMonitor({
  policy: { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 },
  guards: { requireIndependence: true },
});
monitor.fit(history);

console.log("BayesOutputGate, assumption guards\n");
console.log("assumption report:", monitor.assumptionReport);

const { decision } = await monitor.record([
  { dimension: "factuality", value: 0.95 },
  { dimension: "fluency", value: 0.95 },
]);

console.log(
  `\nverdict -> ${decision.action.toUpperCase()}  (rationale: ${decision.rationale}, BF ${decision.bayesFactor.toFixed(2)})`,
);
console.log(
  "The Bayes Factor alone would PASS, but the correlated dimensions make it untrustworthy, so the gate escalates.",
);
