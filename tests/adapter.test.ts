import { describe, expect, it } from "vitest";
import {
  bayesOutputGateTool,
  describeTool,
  parseGateInput,
  runTool,
  TOOL_NAME,
  toJsonSafe,
} from "../src/adapter/index.js";

const input = {
  scores: [{ dimension: "factuality", value: 0.9 }],
  models: [{ dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 } }],
};

describe("toJsonSafe", () => {
  it("maps non-finite numbers to null and preserves the rest", () => {
    expect(toJsonSafe(Number.POSITIVE_INFINITY)).toBe(null);
    expect(toJsonSafe(Number.NaN)).toBe(null);
    expect(toJsonSafe(0.5)).toBe(0.5);
    expect(
      toJsonSafe({
        a: Number.POSITIVE_INFINITY,
        b: [1, Number.NEGATIVE_INFINITY],
        c: "x",
        d: true,
        e: null,
      }),
    ).toEqual({ a: null, b: [1, null], c: "x", d: true, e: null });
  });
});

describe("runTool", () => {
  it("evaluates and stays JSON-serializable", () => {
    const decision = runTool(input);
    expect(["pass", "fail", "escalate"]).toContain(decision.action);
    expect(() => JSON.stringify(toJsonSafe(decision))).not.toThrow();
  });

  it("defaults to a bayes-factor policy and parses a decision-theoretic one", () => {
    expect(parseGateInput(input).policy.kind).toBe("bayes-factor");
    const parsed = parseGateInput({
      ...input,
      policy: {
        kind: "decision-theoretic",
        priorHighQuality: 0.5,
        lossFalsePass: 10,
        lossFalseFail: 1,
        escalationCost: 2,
      },
    });
    expect(parsed.policy.kind).toBe("decision-theoretic");
  });

  it("rejects invalid input", () => {
    expect(() => runTool(null)).toThrow();
    expect(() => runTool({ scores: "nope", models: [] })).toThrow();
    expect(() =>
      runTool({
        scores: [{ dimension: "x", value: 2 }],
        models: [{ dimension: "x", high: { a: 1, b: 1 }, low: { a: 1, b: 1 } }],
      }),
    ).toThrow();
    expect(() => runTool({ scores: [{ dimension: "x", value: 0.5 }], models: [] })).toThrow();
    expect(() => runTool({ ...input, policy: { kind: "bogus" } })).toThrow();
  });
});

describe("tool definition", () => {
  it("exposes a descriptor and a handler", () => {
    const descriptor = describeTool();
    expect(descriptor.name).toBe(TOOL_NAME);
    expect(descriptor.inputSchema).toHaveProperty("properties");
    expect(bayesOutputGateTool.handler(input)).toBeDefined();
  });
});
