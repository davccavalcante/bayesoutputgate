// A framework-agnostic tool definition so a non-human entity can gate its own outputs. The shape
// (name, description, JSON Schema, handler) matches what MCP servers and LLM tool-calling APIs
// expect. Input arriving from a model is parsed defensively and the output is made JSON-safe.

import { invariant } from "../errors.js";
import { evaluate } from "../gate/index.js";
import type {
  BetaParams,
  DimensionModel,
  GateDecision,
  PolicyConfig,
  QualityScore,
} from "../types.js";

/** The tool name an MCP server or LLM tool-calling API registers. */
export const TOOL_NAME = "bayes_output_gate";

const DEFAULT_POLICY: PolicyConfig = { kind: "bayes-factor", passAbove: 10, failBelow: 0.1 };

/** Recursively replace non-finite numbers with null so the value is safe to JSON-serialize. */
export function toJsonSafe(value: unknown): unknown {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonSafe(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = toJsonSafe(item);
    }
    return out;
  }
  return value;
}

function asObject(value: unknown, message: string): Record<string, unknown> {
  invariant(
    typeof value === "object" && value !== null && !Array.isArray(value),
    "INVALID_CONFIG",
    message,
  );
  return value as Record<string, unknown>;
}

function parseBeta(value: unknown, where: string): BetaParams {
  const obj = asObject(value, `${where} must be an object with positive a and b`);
  const a = obj["a"];
  const b = obj["b"];
  invariant(
    typeof a === "number" && typeof b === "number" && a > 0 && b > 0,
    "INVALID_CONFIG",
    `${where} must have positive numeric a and b`,
  );
  return { a, b };
}

function parseScore(value: unknown): QualityScore {
  const obj = asObject(value, "each score must be an object with dimension and value");
  const dimension = obj["dimension"];
  const score = obj["value"];
  invariant(
    typeof dimension === "string" && dimension.length > 0,
    "INVALID_SCORE",
    "score dimension must be a non-empty string",
  );
  invariant(
    typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 1,
    "INVALID_SCORE",
    `score value for "${dimension}" must be a finite number in [0, 1]`,
  );
  return { dimension, value: score };
}

function parseModel(value: unknown): DimensionModel {
  const obj = asObject(value, "each model must be an object");
  const dimension = obj["dimension"];
  invariant(
    typeof dimension === "string" && dimension.length > 0,
    "INVALID_CONFIG",
    "model dimension must be a non-empty string",
  );
  const rawWeight = obj["weight"];
  const weight = rawWeight === undefined ? 1 : rawWeight;
  invariant(
    typeof weight === "number" && Number.isFinite(weight) && weight >= 0,
    "INVALID_CONFIG",
    `model weight for "${dimension}" must be a non-negative number`,
  );
  return {
    dimension,
    high: parseBeta(obj["high"], `model "${dimension}" high`),
    low: parseBeta(obj["low"], `model "${dimension}" low`),
    weight,
  };
}

function parsePolicy(value: unknown): PolicyConfig {
  if (value === undefined) {
    return DEFAULT_POLICY;
  }
  const obj = asObject(value, "policy must be an object");
  const kind = obj["kind"];
  if (kind === "decision-theoretic") {
    const prior = obj["priorHighQuality"];
    const lossFalsePass = obj["lossFalsePass"];
    const lossFalseFail = obj["lossFalseFail"];
    const escalationCost = obj["escalationCost"];
    invariant(
      typeof prior === "number" &&
        typeof lossFalsePass === "number" &&
        typeof lossFalseFail === "number" &&
        typeof escalationCost === "number",
      "INVALID_CONFIG",
      "decision-theoretic policy requires numeric priorHighQuality, lossFalsePass, lossFalseFail, escalationCost",
    );
    return {
      kind: "decision-theoretic",
      priorHighQuality: prior,
      lossFalsePass,
      lossFalseFail,
      escalationCost,
    };
  }
  invariant(kind === "bayes-factor", "INVALID_CONFIG", `unknown policy kind ${String(kind)}`);
  const passAbove = obj["passAbove"];
  const failBelow = obj["failBelow"];
  invariant(
    typeof passAbove === "number" && typeof failBelow === "number",
    "INVALID_CONFIG",
    "bayes-factor policy requires numeric passAbove and failBelow",
  );
  return { kind: "bayes-factor", passAbove, failBelow };
}

/** Defensively parse tool input from a model into validated scores, models, and policy. */
export function parseGateInput(input: unknown): {
  scores: QualityScore[];
  models: DimensionModel[];
  policy: PolicyConfig;
} {
  const obj = asObject(input, "tool input must be an object");
  invariant(Array.isArray(obj["scores"]), "INVALID_SCORE", "scores must be an array");
  invariant(Array.isArray(obj["models"]), "INVALID_CONFIG", "models must be an array");
  const scores = (obj["scores"] as unknown[]).map(parseScore);
  const models = (obj["models"] as unknown[]).map(parseModel);
  invariant(models.length > 0, "INVALID_CONFIG", "at least one model is required");
  return { scores, models, policy: parsePolicy(obj["policy"]) };
}

/** Run the gate from raw tool input and return the decision. */
export function runTool(input: unknown): GateDecision {
  const { scores, models, policy } = parseGateInput(input);
  return evaluate(scores, models, policy);
}

/** The JSON Schema descriptor an MCP server or tool-calling API registers. */
export function describeTool(): {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
} {
  return {
    name: TOOL_NAME,
    description:
      "Weigh an output's per-dimension quality scores against a high-quality and a low-quality hypothesis with a calibrated Bayes Factor, and return a pass, fail, or escalate decision on the Jeffreys scale.",
    inputSchema: {
      type: "object",
      required: ["scores", "models"],
      properties: {
        scores: {
          type: "array",
          items: {
            type: "object",
            required: ["dimension", "value"],
            properties: {
              dimension: { type: "string" },
              value: { type: "number", minimum: 0, maximum: 1 },
            },
          },
        },
        models: {
          type: "array",
          items: {
            type: "object",
            required: ["dimension", "high", "low"],
            properties: {
              dimension: { type: "string" },
              high: { type: "object", required: ["a", "b"] },
              low: { type: "object", required: ["a", "b"] },
              weight: { type: "number", minimum: 0 },
            },
          },
        },
        policy: { type: "object" },
      },
    },
  };
}

/** The framework-agnostic tool: descriptor plus a JSON-safe handler. */
export const bayesOutputGateTool = {
  ...describeTool(),
  handler: (input: unknown): unknown => toJsonSafe(runTool(input)),
};
