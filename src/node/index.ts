// The only entry point that touches a Node built-in. It re-exports the full core and adds loaders
// for labeled calibration history and score vectors from JSON or CSV files, so a Node service can
// feed disk-backed data into the gate. Everything here is defensively validated.

import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { BayesOutputGateError, invariant } from "../errors.js";
import type { LabeledObservation, QualityScore, ScoreVector } from "../types.js";

export * from "../index.js";

function readTextFile(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new BayesOutputGateError(
      "INVALID_CONFIG",
      `cannot read file ${path}: ${(error as Error).message}`,
    );
  }
}

/** Read and parse a JSON file, throwing a typed error on a read or parse failure. */
export function readJsonFile(path: string): unknown {
  const text = readTextFile(path);
  try {
    return JSON.parse(text);
  } catch {
    throw new BayesOutputGateError("INVALID_CONFIG", `invalid JSON in ${path}`);
  }
}

function parseScoreRow(value: unknown, where: string): QualityScore {
  invariant(
    typeof value === "object" && value !== null && !Array.isArray(value),
    "INVALID_SCORE",
    `${where} must be an object`,
  );
  const row = value as Record<string, unknown>;
  const dimension = row["dimension"];
  const score = row["value"];
  invariant(
    typeof dimension === "string" && dimension.length > 0,
    "INVALID_SCORE",
    `${where} dimension must be a non-empty string`,
  );
  invariant(
    typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 1,
    "INVALID_SCORE",
    `${where} value must be a finite number in [0, 1]`,
  );
  return { dimension, value: score };
}

function parseScoreVector(row: unknown, where: string): ScoreVector {
  if (Array.isArray(row)) {
    return row.map((score, j) => parseScoreRow(score, `${where} score ${j}`));
  }
  invariant(
    typeof row === "object" && row !== null,
    "INVALID_SCORE",
    `${where} must be an array or an object map`,
  );
  return Object.entries(row as Record<string, unknown>).map(([dimension, value]) => {
    invariant(
      typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1,
      "INVALID_SCORE",
      `${where} value for "${dimension}" must be a finite number in [0, 1]`,
    );
    return { dimension, value };
  });
}

/** Load labeled calibration observations from a JSON array of { scores, label } objects. */
export function loadLabeledObservations(path: string): LabeledObservation[] {
  const data = readJsonFile(path);
  invariant(
    Array.isArray(data),
    "INVALID_OBSERVATION",
    `${path} must contain a JSON array of labeled observations`,
  );
  return data.map((row, i) => {
    invariant(
      typeof row === "object" && row !== null,
      "INVALID_OBSERVATION",
      `observation ${i} must be an object`,
    );
    const record = row as Record<string, unknown>;
    const label = record["label"];
    invariant(
      label === "high" || label === "low",
      "INVALID_OBSERVATION",
      `observation ${i} label must be "high" or "low"`,
    );
    invariant(
      Array.isArray(record["scores"]),
      "INVALID_SCORE",
      `observation ${i} scores must be an array`,
    );
    const scores = (record["scores"] as unknown[]).map((score, j) =>
      parseScoreRow(score, `observation ${i} score ${j}`),
    );
    return { scores, label };
  });
}

/** Parse CSV score vectors: a header row of dimension names, then one row of values per output. */
export function parseCsvScores(text: string): ScoreVector[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  invariant(lines.length >= 2, "INVALID_SCORE", "CSV needs a header row and at least one data row");
  const header = (lines[0] as string).split(",").map((cell) => cell.trim());
  invariant(
    header.every((name) => name.length > 0),
    "INVALID_SCORE",
    "CSV header dimensions must be non-empty",
  );
  const out: ScoreVector[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = (lines[i] as string).split(",").map((cell) => cell.trim());
    invariant(
      cells.length === header.length,
      "INVALID_SCORE",
      `CSV row ${i} has ${cells.length} cells, expected ${header.length}`,
    );
    const vector = header.map((dimension, k) => {
      const value = Number(cells[k]);
      invariant(
        Number.isFinite(value) && value >= 0 && value <= 1,
        "INVALID_SCORE",
        `CSV row ${i} value for "${dimension}" must be a finite number in [0, 1]`,
      );
      return { dimension, value };
    });
    out.push(vector);
  }
  return out;
}

/** Load score vectors from a JSON file (array of arrays or object maps) or a CSV file. */
export function loadScores(path: string): ScoreVector[] {
  if (extname(path).toLowerCase() === ".csv") {
    return parseCsvScores(readTextFile(path));
  }
  const data = readJsonFile(path);
  invariant(
    Array.isArray(data),
    "INVALID_SCORE",
    `${path} must contain a JSON array of score vectors`,
  );
  return data.map((row, i) => parseScoreVector(row, `entry ${i}`));
}
