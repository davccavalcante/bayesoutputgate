import { describe, expect, it } from "vitest";
import { verifyChain } from "../src/audit/index.js";
import { assessAssumptions } from "../src/calibration/index.js";
import { evaluate, OutputGate, OutputGateMonitor } from "../src/gate/index.js";
import { mulberry32, sampleBeta } from "../src/rng.js";
import type { DimensionModel, LabeledObservation, PolicyConfig } from "../src/types.js";

const models: DimensionModel[] = [
  { dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 },
  { dimension: "safety", high: { a: 12, b: 2 }, low: { a: 2, b: 6 }, weight: 1.5 },
];
const bfPolicy: PolicyConfig = { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 };
const lossPolicy: PolicyConfig = {
  kind: "decision-theoretic",
  priorHighQuality: 0.5,
  lossFalsePass: 20,
  lossFalseFail: 1,
  escalationCost: 3,
};

describe("evaluate and OutputGate", () => {
  it("passes a clearly high-quality output and fails a clearly low one", () => {
    const gate = new OutputGate({ models, policy: bfPolicy });
    expect(
      gate.evaluate([
        { dimension: "factuality", value: 0.95 },
        { dimension: "safety", value: 0.97 },
      ]).action,
    ).toBe("pass");
    expect(
      gate.evaluate([
        { dimension: "factuality", value: 0.05 },
        { dimension: "safety", value: 0.05 },
      ]).action,
    ).toBe("fail");
  });

  it("returns posterior and expected loss under a decision-theoretic policy", () => {
    const decision = evaluate(
      [
        { dimension: "factuality", value: 0.9 },
        { dimension: "safety", value: 0.9 },
      ],
      models,
      lossPolicy,
    );
    expect(decision.rationale).toBe("expected-loss");
    expect(decision.posteriorHighQuality).toBeGreaterThan(0.5);
    expect(decision.expectedLoss).toBeDefined();
    expect(decision.contributions).toHaveLength(2);
  });
});

describe("OutputGateMonitor", () => {
  it("fits, decides, and seals a verifiable audit chain", async () => {
    const rng = mulberry32(1);
    const history: LabeledObservation[] = [];
    for (let i = 0; i < 400; i++) {
      history.push({
        scores: [{ dimension: "factuality", value: sampleBeta(rng, 9, 2) }],
        label: "high",
      });
      history.push({
        scores: [{ dimension: "factuality", value: sampleBeta(rng, 2, 9) }],
        label: "low",
      });
    }
    const monitor = new OutputGateMonitor({ policy: bfPolicy });
    monitor.fit(history);
    const { decision, entry } = await monitor.record([{ dimension: "factuality", value: 0.93 }], {
      timestamp: "2026-06-23T00:00:00Z",
    });
    expect(decision.action).toBe("pass");
    expect(entry.index).toBe(0);
    expect(monitor.auditLength).toBe(1);
    expect((await verifyChain(monitor.auditTrail())).valid).toBe(true);
  });

  it("requires a non-empty model set in a stateless gate", () => {
    expect(() => new OutputGate({ models: [], policy: bfPolicy })).toThrow();
  });
});

describe("assumption guards", () => {
  // A model that expects high-quality scores near 0.8, fed history whose "high" scores sit near 0.2,
  // so the Beta goodness-of-fit for that dimension is inadequate.
  const mismatched: DimensionModel[] = [
    { dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 },
  ];
  const mismatchedHistory: LabeledObservation[] = [];
  for (let i = 0; i < 10; i++) {
    mismatchedHistory.push({
      scores: [{ dimension: "factuality", value: 0.2 + i * 0.01 }],
      label: "high",
    });
    mismatchedHistory.push({
      scores: [{ dimension: "factuality", value: 0.18 + i * 0.01 }],
      label: "low",
    });
  }

  it("assessAssumptions flags an inadequate Beta fit", () => {
    const report = assessAssumptions(mismatchedHistory, mismatched);
    expect(report.goodnessOfFitAdequate).toBe(false);
    expect(report.inadequateDimensions).toContain("factuality");
    expect(report.independenceAssumptionSafe).toBe(true);
  });

  it("escalates when a required goodness-of-fit is violated, preserving the evidence", () => {
    const report = assessAssumptions(mismatchedHistory, mismatched);
    const decision = evaluate([{ dimension: "factuality", value: 0.95 }], mismatched, bfPolicy, {
      assumptions: report,
      requireGoodnessOfFit: true,
    });
    expect(decision.action).toBe("escalate");
    expect(decision.rationale).toBe("assumption-violated");
    expect(decision.bayesFactor).toBeGreaterThan(10);
    expect(decision.assumptions?.inadequateDimensions).toContain("factuality");
  });

  it("attaches the assumption report without overriding when no require flag is set", () => {
    const report = assessAssumptions(mismatchedHistory, mismatched);
    const decision = evaluate([{ dimension: "factuality", value: 0.95 }], mismatched, bfPolicy, {
      assumptions: report,
    });
    expect(decision.action).toBe("pass");
    expect(decision.rationale).toBe("bayes-factor");
    expect(decision.assumptions).toBeDefined();
  });

  it("monitor escalates on a violated independence assumption", async () => {
    const rng = mulberry32(5);
    const history: LabeledObservation[] = [];
    for (let i = 0; i < 300; i++) {
      const high = sampleBeta(rng, 9, 2);
      history.push({
        scores: [
          { dimension: "factuality", value: high },
          { dimension: "fluency", value: Math.min(1, Math.max(0, high + (rng() - 0.5) * 0.04)) },
        ],
        label: "high",
      });
      const low = sampleBeta(rng, 2, 9);
      history.push({
        scores: [
          { dimension: "factuality", value: low },
          { dimension: "fluency", value: Math.min(1, Math.max(0, low + (rng() - 0.5) * 0.04)) },
        ],
        label: "low",
      });
    }
    const monitor = new OutputGateMonitor({
      policy: bfPolicy,
      guards: { requireIndependence: true },
    });
    monitor.fit(history);
    expect(monitor.assumptionReport?.independenceAssumptionSafe).toBe(false);
    const { decision } = await monitor.record([
      { dimension: "factuality", value: 0.96 },
      { dimension: "fluency", value: 0.95 },
    ]);
    expect(decision.action).toBe("escalate");
    expect(decision.rationale).toBe("assumption-violated");
    expect(decision.assumptions?.dependentPairs.length).toBeGreaterThan(0);
  });

  it("monitor passes a well-fit, independent output under both guards", async () => {
    const rng = mulberry32(11);
    const history: LabeledObservation[] = [];
    for (let i = 0; i < 400; i++) {
      history.push({
        scores: [{ dimension: "factuality", value: sampleBeta(rng, 9, 2) }],
        label: "high",
      });
      history.push({
        scores: [{ dimension: "factuality", value: sampleBeta(rng, 2, 9) }],
        label: "low",
      });
    }
    const monitor = new OutputGateMonitor({
      policy: bfPolicy,
      guards: { requireGoodnessOfFit: true, requireIndependence: true },
    });
    monitor.fit(history);
    expect(monitor.assumptionReport?.goodnessOfFitAdequate).toBe(true);
    expect(monitor.assumptionReport?.independenceAssumptionSafe).toBe(true);
    const { decision } = await monitor.record([{ dimension: "factuality", value: 0.95 }]);
    expect(decision.action).toBe("pass");
    expect(decision.assumptions).toBeDefined();
    expect(decision.rationale).toBe("bayes-factor");
  });
});
