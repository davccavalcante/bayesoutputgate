import { describe, expect, it } from "vitest";
import { decide, posteriorHighQuality } from "../src/policy/index.js";

describe("posteriorHighQuality", () => {
  it("equals the prior at a Bayes Factor of one", () => {
    expect(posteriorHighQuality(0, 0.5)).toBeCloseTo(0.5, 12);
    expect(posteriorHighQuality(0, 0.2)).toBeCloseTo(0.2, 12);
  });

  it("rises with the Bayes Factor", () => {
    const low = posteriorHighQuality(Math.log(2), 0.5);
    const high = posteriorHighQuality(Math.log(20), 0.5);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(0.9);
  });

  it("rejects a prior outside the open unit interval", () => {
    expect(() => posteriorHighQuality(0, 0)).toThrow();
    expect(() => posteriorHighQuality(0, 1)).toThrow();
  });
});

describe("decide, bayes-factor policy", () => {
  const policy = { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 } as const;

  it("passes, fails, and escalates by the Jeffreys thresholds", () => {
    expect(decide(Math.log(20), policy).action).toBe("pass");
    expect(decide(Math.log(0.05), policy).action).toBe("fail");
    expect(decide(Math.log(1), policy).action).toBe("escalate");
  });

  it("rejects bad thresholds", () => {
    expect(() => decide(0, { kind: "bayes-factor", passAbove: 0.5, failBelow: 0.1 })).toThrow();
    expect(() => decide(0, { kind: "bayes-factor", passAbove: 10, failBelow: 2 })).toThrow();
  });
});

describe("decide, decision-theoretic policy", () => {
  it("minimizes expected loss and is utility-aware", () => {
    // High cost of passing a bad output makes the gate conservative at the same evidence.
    const conservative = decide(Math.log(2), {
      kind: "decision-theoretic",
      priorHighQuality: 0.5,
      lossFalsePass: 100,
      lossFalseFail: 1,
      escalationCost: 5,
    });
    expect(conservative.rationale).toBe("expected-loss");
    expect(conservative.action).not.toBe("pass");
    expect(conservative.posteriorHighQuality).toBeGreaterThan(0.5);

    // Symmetric small losses with strong evidence passes.
    const lenient = decide(Math.log(50), {
      kind: "decision-theoretic",
      priorHighQuality: 0.5,
      lossFalsePass: 1,
      lossFalseFail: 1,
      escalationCost: 5,
    });
    expect(lenient.action).toBe("pass");
  });

  it("escalates when escalation is the cheapest expected action", () => {
    const decision = decide(Math.log(1.2), {
      kind: "decision-theoretic",
      priorHighQuality: 0.5,
      lossFalsePass: 10,
      lossFalseFail: 10,
      escalationCost: 0.5,
    });
    expect(decision.action).toBe("escalate");
    expect(decision.expectedLoss?.escalate).toBe(0.5);
  });

  it("rejects negative losses", () => {
    expect(() =>
      decide(0, {
        kind: "decision-theoretic",
        priorHighQuality: 0.5,
        lossFalsePass: -1,
        lossFalseFail: 1,
        escalationCost: 1,
      }),
    ).toThrow();
  });
});
