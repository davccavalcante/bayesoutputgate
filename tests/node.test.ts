import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadLabeledObservations, loadScores, parseCsvScores } from "../src/node/index.js";

let dir = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bayesoutputgate-node-"));
});

afterAll(() => {
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("node loaders", () => {
  it("loads labeled observations from JSON", () => {
    const file = join(dir, "history.json");
    writeFileSync(
      file,
      JSON.stringify([
        { scores: [{ dimension: "factuality", value: 0.9 }], label: "high" },
        { scores: [{ dimension: "factuality", value: 0.1 }], label: "low" },
      ]),
    );
    const observations = loadLabeledObservations(file);
    expect(observations).toHaveLength(2);
    expect(observations[1]?.label).toBe("low");
  });

  it("loads score vectors from JSON arrays and object maps", () => {
    const file = join(dir, "scores.json");
    writeFileSync(file, JSON.stringify([[{ dimension: "a", value: 0.5 }], { b: 0.8 }]));
    const scores = loadScores(file);
    expect(scores).toHaveLength(2);
    expect(scores[1]?.[0]).toEqual({ dimension: "b", value: 0.8 });
  });

  it("parses CSV score vectors", () => {
    const rows = parseCsvScores("factuality,safety\n0.9,0.8\n0.2,0.3\n");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      { dimension: "factuality", value: 0.9 },
      { dimension: "safety", value: 0.8 },
    ]);
  });

  it("rejects an invalid label and an out-of-range value", () => {
    const bad = join(dir, "bad.json");
    writeFileSync(
      bad,
      JSON.stringify([{ scores: [{ dimension: "a", value: 0.5 }], label: "maybe" }]),
    );
    expect(() => loadLabeledObservations(bad)).toThrow();
    expect(() => parseCsvScores("a\n5\n")).toThrow();
  });
});
