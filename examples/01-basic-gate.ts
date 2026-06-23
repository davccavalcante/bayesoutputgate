// Basic gate: calibrate the two hypotheses from labeled history, then decide three new outputs.
// Run against the compiled dist:  node --import tsx examples/01-basic-gate.ts

import { evaluate, HypothesisManager, type LabeledObservation } from "../dist/index.js";

// A small labeled history. In production this is your known-good and known-bad outputs, each scored
// by whatever scorer you already run (an LLM-as-judge, a classifier, a regex).
const history: LabeledObservation[] = [
  { scores: [{ dimension: "factuality", value: 0.97 }], label: "high" },
  { scores: [{ dimension: "factuality", value: 0.93 }], label: "high" },
  { scores: [{ dimension: "factuality", value: 0.9 }], label: "high" },
  { scores: [{ dimension: "factuality", value: 0.88 }], label: "high" },
  { scores: [{ dimension: "factuality", value: 0.12 }], label: "low" },
  { scores: [{ dimension: "factuality", value: 0.2 }], label: "low" },
  { scores: [{ dimension: "factuality", value: 0.28 }], label: "low" },
  { scores: [{ dimension: "factuality", value: 0.35 }], label: "low" },
];

const manager = new HypothesisManager();
manager.fit(history);
const models = manager.models();

const outputs = [
  { label: "clearly good", scores: [{ dimension: "factuality", value: 0.95 }] },
  { label: "clearly bad", scores: [{ dimension: "factuality", value: 0.1 }] },
  { label: "borderline", scores: [{ dimension: "factuality", value: 0.6 }] },
];

console.log("BayesOutputGate, basic gate\n");
for (const output of outputs) {
  const decision = evaluate(output.scores, models, {
    kind: "bayes-factor",
    passAbove: 10,
    failBelow: 0.1,
  });
  console.log(
    `${output.label.padEnd(14)} score=${output.scores[0]?.value}  ->  ${decision.action.toUpperCase()}  (BF ${decision.bayesFactor.toFixed(2)}, ${decision.strength})`,
  );
}
