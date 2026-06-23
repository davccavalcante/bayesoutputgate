// Distribution smoke test. Exercises the compiled dist end to end: the ESM and CJS roots, a few
// subpath entries, a real gate decision, an audit chain round-trip, and the compiled CLI spawned as
// a single Node process (never the tsx wrapper, whose signal relaying masks real exit codes).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

const esm = await import("../dist/index.js");
assert.equal(typeof esm.evaluate, "function", "evaluate should be exported");
assert.equal(typeof esm.bayesFactor, "function", "bayesFactor should be exported");
assert.ok(esm.OutputGate && esm.OutputGateMonitor && esm.AuditChain, "core classes should be exported");

const models = [{ dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 }];
const decision = esm.evaluate([{ dimension: "factuality", value: 0.95 }], models, {
  kind: "bayes-factor",
  passAbove: 10,
  failBelow: 0.1,
});
assert.equal(decision.action, "pass", "a high score should pass");

const cjs = require("../dist/index.cjs");
assert.equal(typeof cjs.bayesFactor, "function", "CJS root should export bayesFactor");

const bf = await import("../dist/bayesfactor/index.js");
assert.equal(typeof bf.jeffreysStrength, "function", "bayesfactor subpath should export jeffreysStrength");
const edge = await import("../dist/edge/index.js");
assert.equal(typeof edge.evaluate, "function", "edge subpath should export evaluate");
const nodeEntry = await import("../dist/node/index.js");
assert.equal(typeof nodeEntry.loadScores, "function", "node subpath should export loadScores");

const chain = new esm.AuditChain();
await chain.append(decision);
assert.equal((await esm.verifyChain(chain.toArray())).valid, true, "audit chain should verify");

const cliPath = fileURLToPath(new URL("../dist/cli/index.js", import.meta.url));
const help = execFileSync(process.execPath, [cliPath, "--help"], { encoding: "utf8" });
assert.ok(help.includes("bayesoutputgate"), "CLI --help should mention the command");
const version = execFileSync(process.execPath, [cliPath, "--version"], { encoding: "utf8" });
assert.ok(version.includes("1.0.0"), "CLI --version should print the version");

console.log("smoke:dist OK");
