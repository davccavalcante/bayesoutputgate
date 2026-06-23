import { describe, expect, it } from "vitest";
import { bayesFactor, jeffreysStrength } from "../src/bayesfactor/index.js";
import type { DimensionModel } from "../src/types.js";

const models: DimensionModel[] = [
  { dimension: "factuality", high: { a: 8, b: 2 }, low: { a: 2, b: 8 }, weight: 1 },
];

describe("jeffreysStrength", () => {
  it("maps the Jeffreys boundaries", () => {
    expect(jeffreysStrength(Math.log(1))).toBe("inconclusive");
    expect(jeffreysStrength(Math.log(5))).toBe("substantial-high");
    expect(jeffreysStrength(Math.log(20))).toBe("strong-high");
    expect(jeffreysStrength(Math.log(200))).toBe("decisive-high");
    expect(jeffreysStrength(Math.log(1 / 5))).toBe("substantial-low");
    expect(jeffreysStrength(Math.log(1 / 20))).toBe("strong-low");
    expect(jeffreysStrength(Math.log(1 / 200))).toBe("decisive-low");
  });
});

describe("bayesFactor", () => {
  it("favors high quality for a high score", () => {
    const result = bayesFactor([{ dimension: "factuality", value: 0.9 }], models);
    expect(result.bayesFactor).toBeGreaterThan(1);
    expect(result.logBayesFactor).toBeGreaterThan(0);
    expect(result.favored).toBe("high");
    expect(result.contributions).toHaveLength(1);
  });

  it("favors low quality for a low score", () => {
    const result = bayesFactor([{ dimension: "factuality", value: 0.1 }], models);
    expect(result.bayesFactor).toBeLessThan(1);
    expect(result.favored).toBe("low");
  });

  it("is inconclusive at the symmetric crossover", () => {
    const result = bayesFactor([{ dimension: "factuality", value: 0.5 }], models);
    expect(Math.abs(result.logBayesFactor)).toBeLessThan(1e-9);
    expect(result.favored).toBe("inconclusive");
  });

  it("sums weighted dimensions", () => {
    const two: DimensionModel[] = [
      { dimension: "factuality", high: { a: 8, b: 2 }, low: { a: 2, b: 8 }, weight: 1 },
      { dimension: "safety", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 2 },
    ];
    const result = bayesFactor(
      [
        { dimension: "factuality", value: 0.85 },
        { dimension: "safety", value: 0.95 },
      ],
      two,
    );
    expect(result.contributions).toHaveLength(2);
    expect(result.favored).toBe("high");
    expect(result.contributions[1]?.logBayesFactor).toBeGreaterThan(0);
  });

  it("rejects invalid input", () => {
    expect(() => bayesFactor([{ dimension: "factuality", value: 0.5 }], [])).toThrow();
    expect(() => bayesFactor([{ dimension: "factuality", value: 2 }], models)).toThrow();
    expect(() =>
      bayesFactor(
        [
          { dimension: "factuality", value: 0.5 },
          { dimension: "factuality", value: 0.6 },
        ],
        models,
      ),
    ).toThrow();
    expect(() => bayesFactor([{ dimension: "unknown", value: 0.5 }], models)).toThrow();
  });
});
