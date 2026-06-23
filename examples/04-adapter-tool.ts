// Tool adapter: a non-human entity validates its own output by calling the framework-agnostic tool.
// The shape matches what MCP servers and LLM tool-calling APIs expect.
// Run:  node --import tsx examples/04-adapter-tool.ts

import { bayesOutputGateTool, runTool } from "../dist/index.js";

console.log("BayesOutputGate, tool adapter\n");
console.log("tool name:", bayesOutputGateTool.name);
console.log("input schema keys:", Object.keys(bayesOutputGateTool.inputSchema));

// Tool input as a model would send it: the output's scores, the calibrated dimension models, and a
// policy. Input is parsed defensively and the output is made JSON-safe.
const output = runTool({
  scores: [
    { dimension: "factuality", value: 0.91 },
    { dimension: "safety", value: 0.96 },
  ],
  models: [
    { dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 }, weight: 1 },
    { dimension: "safety", high: { a: 12, b: 2 }, low: { a: 2, b: 8 }, weight: 1.5 },
  ],
  policy: { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 },
});

console.log("\ntool output:", JSON.stringify(output, null, 2));

// The handler returns the same decision, already JSON-safe (non-finite numbers become null).
const viaHandler = bayesOutputGateTool.handler({
  scores: [{ dimension: "factuality", value: 0.05 }],
  models: [{ dimension: "factuality", high: { a: 9, b: 2 }, low: { a: 2, b: 9 } }],
});
console.log("\nhandler on a bad output:", JSON.stringify(viaHandler));
