// Node-free edge usage plus a tamper-evident audit chain. The edge barrel and the audit seal both
// use the Web Crypto API, so this runs unchanged in Node, edge runtimes, and the browser.
// Run:  node --import tsx examples/05-edge-audit.ts

import { AuditChain, evaluate, verifyChain } from "../dist/edge/index.js";

const models = [{ dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 }];
const policy = { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 } as const;

const chain = new AuditChain();

for (const value of [0.95, 0.5, 0.08]) {
  const decision = evaluate([{ dimension: "factuality", value }], models, policy);
  await chain.append(decision, { timestamp: `2026-06-24T00:0${chain.length}:00Z` });
  console.log(`score ${value} -> ${decision.action.toUpperCase()} (BF ${decision.bayesFactor.toFixed(2)})`);
}

const entries = chain.toArray();
console.log("\nchain length:", entries.length);
console.log("verify intact chain:", await verifyChain(entries));

// Tamper with a sealed entry: the chain must report the break.
const tampered = entries.map((entry, index) =>
  index === 0 ? { ...entry, payload: { ...(entry.payload as object), action: "fail" } } : entry,
);
console.log("verify tampered chain:", await verifyChain(tampered));
