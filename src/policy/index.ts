// The decision policy. Two modes: a pure Bayes Factor policy on the Jeffreys scale, and a
// decision-theoretic policy that converts the Bayes Factor to a posterior through an explicit prior
// and then minimizes expected loss under an asymmetric cost of the two error types. The second mode
// is what makes the gate utility-aware rather than a re-skinned threshold.

import { invariant } from "../errors.js";
import type { GateAction, PolicyConfig, PolicyDecision } from "../types.js";

/**
 * Convert a natural-log Bayes Factor and a prior probability of high quality into the posterior
 * probability of high quality, via posterior log-odds equals log-Bayes-Factor plus prior log-odds.
 */
export function posteriorHighQuality(logBayesFactor: number, priorHighQuality: number): number {
  invariant(
    priorHighQuality > 0 && priorHighQuality < 1,
    "INVALID_CONFIG",
    `priorHighQuality must be in (0, 1), got ${priorHighQuality}`,
  );
  invariant(
    Number.isFinite(logBayesFactor),
    "NUMERIC",
    `logBayesFactor must be finite, got ${logBayesFactor}`,
  );
  const logPosteriorOdds = logBayesFactor + Math.log(priorHighQuality / (1 - priorHighQuality));
  // Numerically stable logistic of the log-odds.
  if (logPosteriorOdds >= 0) {
    return 1 / (1 + Math.exp(-logPosteriorOdds));
  }
  const odds = Math.exp(logPosteriorOdds);
  return odds / (1 + odds);
}

/** Apply a policy to a natural-log Bayes Factor and return the action plus its rationale. */
export function decide(logBayesFactor: number, policy: PolicyConfig): PolicyDecision {
  if (policy.kind === "bayes-factor") {
    invariant(
      policy.passAbove >= 1,
      "INVALID_CONFIG",
      `passAbove must be >= 1, got ${policy.passAbove}`,
    );
    invariant(
      policy.failBelow > 0 && policy.failBelow <= 1,
      "INVALID_CONFIG",
      `failBelow must be in (0, 1], got ${policy.failBelow}`,
    );
    invariant(
      policy.passAbove > policy.failBelow,
      "INVALID_CONFIG",
      "passAbove must be greater than failBelow",
    );
    const bayesFactor = Math.exp(logBayesFactor);
    const action: GateAction =
      bayesFactor >= policy.passAbove
        ? "pass"
        : bayesFactor <= policy.failBelow
          ? "fail"
          : "escalate";
    return { action, rationale: "bayes-factor" };
  }

  invariant(
    policy.lossFalsePass >= 0 && policy.lossFalseFail >= 0 && policy.escalationCost >= 0,
    "INVALID_CONFIG",
    "decision-theoretic losses must be non-negative",
  );
  invariant(
    Number.isFinite(policy.lossFalsePass) &&
      Number.isFinite(policy.lossFalseFail) &&
      Number.isFinite(policy.escalationCost),
    "INVALID_CONFIG",
    "decision-theoretic losses must be finite",
  );
  const posterior = posteriorHighQuality(logBayesFactor, policy.priorHighQuality);
  const expectedLoss = {
    pass: (1 - posterior) * policy.lossFalsePass,
    fail: posterior * policy.lossFalseFail,
    escalate: policy.escalationCost,
  };

  let action: GateAction = "pass";
  let best = expectedLoss.pass;
  if (expectedLoss.fail < best) {
    action = "fail";
    best = expectedLoss.fail;
  }
  if (expectedLoss.escalate < best) {
    action = "escalate";
  }

  return { action, rationale: "expected-loss", posteriorHighQuality: posterior, expectedLoss };
}
