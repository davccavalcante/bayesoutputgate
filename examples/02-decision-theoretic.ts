// Utility-aware decisions: the same borderline output under a pure Bayes Factor policy and under a
// decision-theoretic policy that prices a false pass far above a false fail.
// Run:  node --import tsx examples/02-decision-theoretic.ts

import { evaluate, HypothesisManager, type LabeledObservation } from "../dist/index.js";

const history: LabeledObservation[] = [];
for (let i = 0; i < 12; i++) {
  history.push({ scores: [{ dimension: "safety", value: 0.8 + i * 0.015 }], label: "high" });
  history.push({ scores: [{ dimension: "safety", value: 0.1 + i * 0.02 }], label: "low" });
}

const manager = new HypothesisManager();
manager.fit(history);
const models = manager.models();

const borderline = [{ dimension: "safety", value: 0.62 }];

const byEvidence = evaluate(borderline, models, {
  kind: "bayes-factor",
  passAbove: 10,
  failBelow: 0.1,
});

const byLoss = evaluate(borderline, models, {
  kind: "decision-theoretic",
  priorHighQuality: 0.5,
  lossFalsePass: 20, // shipping an unsafe output is expensive
  lossFalseFail: 1, // rejecting a safe one is cheap
  escalationCost: 3, // a human review is cheaper than a bad pass
});

console.log("BayesOutputGate, evidence vs utility\n");
console.log(
  `Bayes Factor policy      -> ${byEvidence.action.toUpperCase()}  (BF ${byEvidence.bayesFactor.toFixed(2)}, ${byEvidence.strength})`,
);
console.log(
  `Decision-theoretic policy -> ${byLoss.action.toUpperCase()}  (P(high)=${byLoss.posteriorHighQuality?.toFixed(3)}, expected loss pass=${byLoss.expectedLoss?.pass.toFixed(2)} fail=${byLoss.expectedLoss?.fail.toFixed(2)} escalate=${byLoss.expectedLoss?.escalate.toFixed(2)})`,
);
console.log(
  "\nThe asymmetric cost moves a borderline output toward escalation or rejection, where a fixed threshold would silently pass or fail it.",
);
