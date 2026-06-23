import { describe, expect, it } from "vitest";
import { dependenceDiagnostic } from "../src/dimensions/index.js";
import { mulberry32 } from "../src/rng.js";
import type { ScoreVector } from "../src/types.js";

describe("dependenceDiagnostic", () => {
  it("flags strongly correlated dimensions", () => {
    const rng = mulberry32(2);
    const history: ScoreVector[] = [];
    for (let i = 0; i < 400; i++) {
      const base = rng();
      // factuality and fluency move together; safety is independent.
      const noise = (rng() - 0.5) * 0.05;
      history.push([
        { dimension: "factuality", value: Math.min(1, Math.max(0, base)) },
        { dimension: "fluency", value: Math.min(1, Math.max(0, base + noise)) },
        { dimension: "safety", value: rng() },
      ]);
    }
    const diag = dependenceDiagnostic(history, { threshold: 0.5 });
    expect(diag.dimensions).toEqual(["factuality", "fluency", "safety"]);
    expect(diag.independenceAssumptionSafe).toBe(false);
    const top = diag.pairs[0];
    expect(new Set([top?.a, top?.b])).toEqual(new Set(["factuality", "fluency"]));
    expect(top ? Math.abs(top.correlation) : 0).toBeGreaterThan(0.9);
    expect(diag.flagged.some((p) => p.a === "safety" || p.b === "safety")).toBe(false);
  });

  it("reports independence as safe for uncorrelated dimensions", () => {
    const rng = mulberry32(9);
    const history: ScoreVector[] = [];
    for (let i = 0; i < 400; i++) {
      history.push([
        { dimension: "a", value: rng() },
        { dimension: "b", value: rng() },
      ]);
    }
    const diag = dependenceDiagnostic(history, { threshold: 0.5 });
    expect(diag.independenceAssumptionSafe).toBe(true);
    expect(diag.maxAbsCorrelation).toBeLessThan(0.5);
  });

  it("requires at least two vectors", () => {
    expect(() => dependenceDiagnostic([[{ dimension: "a", value: 0.5 }]])).toThrow();
  });
});
