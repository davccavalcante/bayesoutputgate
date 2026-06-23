import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AuditChain } from "../src/audit/index.js";
import { run } from "../src/cli/commands.js";
import { mulberry32, sampleBeta } from "../src/rng.js";
import type { LabeledObservation } from "../src/types.js";

let dir = "";

function capture(): {
  write: (s: string) => void;
  error: (s: string) => void;
  out: string[];
  err: string[];
} {
  const out: string[] = [];
  const err: string[] = [];
  return { write: (s) => out.push(s), error: (s) => err.push(s), out, err };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "bayesoutputgate-cli-"));
  const rng = mulberry32(42);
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
  writeFileSync(join(dir, "history.json"), JSON.stringify(history));
  writeFileSync(
    join(dir, "scores.json"),
    JSON.stringify([[{ dimension: "factuality", value: 0.95 }]]),
  );
  writeFileSync(
    join(dir, "scores-low.json"),
    JSON.stringify([[{ dimension: "factuality", value: 0.04 }]]),
  );
  writeFileSync(
    join(dir, "models.json"),
    JSON.stringify([
      { dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 },
    ]),
  );
  const chain = new AuditChain();
  await chain.append({ action: "pass" });
  await chain.append({ action: "escalate" });
  writeFileSync(join(dir, "chain-valid.json"), JSON.stringify(chain.toArray()));
});

afterAll(() => {
  if (dir) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("cli run", () => {
  it("prints help and version", async () => {
    const help = capture();
    expect(await run(["--help"], help)).toBe(0);
    expect(help.out.join("\n")).toContain("bayesoutputgate");
    const version = capture();
    expect(await run(["--version"], version)).toBe(0);
    expect(version.out.join("\n")).toContain("1.0.0");
  });

  it("gate passes a high-quality output as JSON (exit 0)", async () => {
    const io = capture();
    expect(
      await run(["gate", join(dir, "history.json"), join(dir, "scores.json"), "--json"], io),
    ).toBe(0);
    expect(io.out.join("\n")).toContain('"action"');
  });

  it("gate prints a human verdict and fails a low-quality output (exit 30)", async () => {
    const human = capture();
    expect(await run(["gate", join(dir, "history.json"), join(dir, "scores.json")], human)).toBe(0);
    expect(human.out.join("\n")).toContain("PASS");
    const low = capture();
    expect(await run(["gate", join(dir, "history.json"), join(dir, "scores-low.json")], low)).toBe(
      30,
    );
    expect(low.out.join("\n")).toContain("FAIL");
  });

  it("respects a custom pass-above threshold", async () => {
    const io = capture();
    const code = await run(
      [
        "gate",
        join(dir, "history.json"),
        join(dir, "scores.json"),
        "--pass-above",
        "1e12",
        "--fail-below",
        "0.1",
      ],
      io,
    );
    expect(code).toBe(40);
  });

  it("bayes-factor and calibrate run with human output", async () => {
    const bf = capture();
    expect(
      await run(["bayes-factor", join(dir, "models.json"), join(dir, "scores.json")], bf),
    ).toBe(0);
    expect(bf.out.join("\n")).toContain("Bayes Factor");
    const cal = capture();
    expect(await run(["calibrate", join(dir, "history.json")], cal)).toBe(0);
    expect(cal.out.join("\n")).toContain("dimension");
  });

  it("audit-verify accepts a valid chain (0) and rejects a broken one (20)", async () => {
    const ok = capture();
    expect(await run(["audit-verify", join(dir, "chain-valid.json")], ok)).toBe(0);
    const file = join(dir, "chain-broken.json");
    writeFileSync(
      file,
      JSON.stringify([
        { index: 0, payload: { x: 1 }, previousHash: "0".repeat(64), hash: "deadbeef" },
      ]),
    );
    const broken = capture();
    expect(await run(["audit-verify", file], broken)).toBe(20);
  });

  it("returns 2 for a missing argument, a bad flag, and an unknown command", async () => {
    expect(await run(["gate"], capture())).toBe(2);
    expect(
      await run(
        ["gate", join(dir, "history.json"), join(dir, "scores.json"), "--pass-above", "abc"],
        capture(),
      ),
    ).toBe(2);
    expect(await run(["frobnicate"], capture())).toBe(2);
  });
});
