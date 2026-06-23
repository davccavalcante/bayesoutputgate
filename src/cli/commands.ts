// The command logic behind the bayesoutputgate CLI, kept separate from the executable shell so it
// can be unit-tested in-process with injected IO, never by spawning the tsx wrapper. Every command
// returns a numeric exit code: 0 ok, 2 usage or input error, 30 a fail decision, 40 an escalate
// decision, 20 a broken audit chain.

import { type AuditEntry, verifyChain } from "../audit/index.js";
import { bayesFactor } from "../bayesfactor/index.js";
import { goodnessOfFit } from "../calibration/index.js";
import { dependenceDiagnostic } from "../dimensions/index.js";
import { BayesOutputGateError } from "../errors.js";
import { evaluate } from "../gate/index.js";
import { HypothesisManager } from "../hypothesis/index.js";
import { loadLabeledObservations, loadScores, readJsonFile } from "../node/index.js";
import type { DimensionModel, GateAction, PolicyConfig, ScoreVector } from "../types.js";

/** Injected output sinks so the command logic never touches process streams directly. */
export interface CliIO {
  write: (line: string) => void;
  error: (line: string) => void;
}

const VERSION = "1.0.0";

const HELP = `bayesoutputgate <command> [options]

Commands:
  gate <history.json> <scores.json>         fit from labeled history, decide each output
  bayes-factor <models.json> <scores.json>  compute the Bayes Factor for each output
  calibrate <history.json>                  fit, then report goodness-of-fit and dependence
  audit-verify <chain.json>                 verify a sealed decision audit chain

Options:
  --pass-above <n>   Bayes Factor pass threshold for gate (default 10)
  --fail-below <n>   Bayes Factor fail threshold for gate (default 0.1)
  --json             print machine-readable JSON
  --help, -h         show this help
  --version, -v      show the version

Exit codes: 0 ok, 2 usage or input error, 30 fail decision, 40 escalate decision, 20 broken chain`;

interface ParsedArgs {
  command: string | undefined;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags = new Map<string, string | boolean>();
  const positionals: string[] = [];
  const valued = new Set(["pass-above", "fail-below"]);
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i] as string;
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (valued.has(key) && next !== undefined && !next.startsWith("--")) {
        flags.set(key, next);
        i++;
      } else {
        flags.set(key, true);
      }
    } else if (token.startsWith("-")) {
      flags.set(token.slice(1), true);
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], positionals: positionals.slice(1), flags };
}

function numberFlag(flags: Map<string, string | boolean>, key: string, fallback: number): number {
  const raw = flags.get(key);
  if (raw === undefined || raw === true) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new BayesOutputGateError("INVALID_CONFIG", `--${key} must be a number, got ${raw}`);
  }
  return value;
}

function worstAction(actions: readonly GateAction[]): GateAction {
  if (actions.includes("fail")) return "fail";
  if (actions.includes("escalate")) return "escalate";
  return "pass";
}

function exitForAction(action: GateAction): number {
  return action === "fail" ? 30 : action === "escalate" ? 40 : 0;
}

/** Run one CLI invocation. Returns the process exit code. */
export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  const { command, positionals, flags } = parseArgs(argv);

  if (flags.has("version") || flags.has("v")) {
    io.write(VERSION);
    return 0;
  }
  if (flags.has("help") || flags.has("h") || command === undefined) {
    io.write(HELP);
    return 0;
  }

  const json = flags.has("json");
  try {
    switch (command) {
      case "gate":
        return gateCommand(positionals, flags, json, io);
      case "bayes-factor":
        return bayesFactorCommand(positionals, json, io);
      case "calibrate":
        return calibrateCommand(positionals, json, io);
      case "audit-verify":
        return await auditVerifyCommand(positionals, json, io);
      default:
        io.error(`unknown command: ${command}`);
        io.write(HELP);
        return 2;
    }
  } catch (error) {
    if (error instanceof BayesOutputGateError) {
      io.error(`${error.code}: ${error.message}`);
    } else {
      io.error(`error: ${(error as Error).message ?? String(error)}`);
    }
    return 2;
  }
}

function requirePositionals(positionals: string[], n: number, usage: string): void {
  if (positionals.length < n) {
    throw new BayesOutputGateError("INVALID_CONFIG", `missing argument, usage: ${usage}`);
  }
}

function gateCommand(
  positionals: string[],
  flags: Map<string, string | boolean>,
  json: boolean,
  io: CliIO,
): number {
  requirePositionals(positionals, 2, "bayesoutputgate gate <history.json> <scores.json>");
  const policy: PolicyConfig = {
    kind: "bayes-factor",
    passAbove: numberFlag(flags, "pass-above", 10),
    failBelow: numberFlag(flags, "fail-below", 0.1),
  };
  const manager = new HypothesisManager();
  manager.fit(loadLabeledObservations(positionals[0] as string));
  const models = manager.models();
  const vectors = loadScores(positionals[1] as string);
  const decisions = vectors.map((vector) => evaluate(vector, models, policy));
  if (json) {
    io.write(JSON.stringify(decisions, null, 2));
  } else {
    decisions.forEach((decision, i) => {
      io.write(
        `output ${i}: ${decision.action.toUpperCase()} (Bayes Factor ${decision.bayesFactor.toFixed(3)}, ${decision.strength})`,
      );
    });
  }
  return exitForAction(worstAction(decisions.map((decision) => decision.action)));
}

function bayesFactorCommand(positionals: string[], json: boolean, io: CliIO): number {
  requirePositionals(positionals, 2, "bayesoutputgate bayes-factor <models.json> <scores.json>");
  const models = readJsonFile(positionals[0] as string);
  if (!Array.isArray(models)) {
    throw new BayesOutputGateError(
      "INVALID_CONFIG",
      "models file must be a JSON array of dimension models",
    );
  }
  const vectors = loadScores(positionals[1] as string);
  const results = vectors.map((vector) => bayesFactor(vector, models as DimensionModel[]));
  if (json) {
    io.write(JSON.stringify(results, null, 2));
  } else {
    results.forEach((result, i) => {
      io.write(
        `output ${i}: Bayes Factor ${result.bayesFactor.toFixed(3)} (${result.strength}, favors ${result.favored})`,
      );
    });
  }
  return 0;
}

function calibrateCommand(positionals: string[], json: boolean, io: CliIO): number {
  requirePositionals(positionals, 1, "bayesoutputgate calibrate <history.json>");
  const observations = loadLabeledObservations(positionals[0] as string);
  const manager = new HypothesisManager();
  manager.fit(observations);
  const models = manager.models();
  const report = models.map((model) => {
    const highScores = scoresFor(observations, model.dimension, "high");
    const lowScores = scoresFor(observations, model.dimension, "low");
    return {
      dimension: model.dimension,
      high: highScores.length >= 5 ? goodnessOfFit(highScores, model.high) : null,
      low: lowScores.length >= 5 ? goodnessOfFit(lowScores, model.low) : null,
    };
  });
  const vectors: ScoreVector[] = observations.map((observation) => observation.scores);
  const dependence = vectors.length >= 2 ? dependenceDiagnostic(vectors) : null;
  if (json) {
    io.write(JSON.stringify({ goodnessOfFit: report, dependence }, null, 2));
  } else {
    for (const row of report) {
      const highTag = row.high ? (row.high.adequate ? "adequate" : "INADEQUATE") : "insufficient";
      const lowTag = row.low ? (row.low.adequate ? "adequate" : "INADEQUATE") : "insufficient";
      io.write(`dimension ${row.dimension}: high fit ${highTag}, low fit ${lowTag}`);
    }
    if (dependence) {
      io.write(
        `dimension independence: ${dependence.independenceAssumptionSafe ? "safe" : "AT RISK"} (max abs correlation ${dependence.maxAbsCorrelation.toFixed(3)})`,
      );
    }
  }
  return 0;
}

async function auditVerifyCommand(
  positionals: string[],
  json: boolean,
  io: CliIO,
): Promise<number> {
  requirePositionals(positionals, 1, "bayesoutputgate audit-verify <chain.json>");
  const data = readJsonFile(positionals[0] as string);
  if (!Array.isArray(data)) {
    throw new BayesOutputGateError(
      "INVALID_SNAPSHOT",
      "audit chain file must be a JSON array of entries",
    );
  }
  const result = await verifyChain(data as AuditEntry[]);
  if (json) {
    io.write(JSON.stringify(result, null, 2));
  } else {
    io.write(result.valid ? "audit chain valid" : `audit chain BROKEN at entry ${result.brokenAt}`);
  }
  return result.valid ? 0 : 20;
}

function scoresFor(
  observations: readonly { scores: ScoreVector; label: "high" | "low" }[],
  dimension: string,
  label: "high" | "low",
): number[] {
  const out: number[] = [];
  for (const observation of observations) {
    if (observation.label !== label) {
      continue;
    }
    for (const score of observation.scores) {
      if (score.dimension === dimension) {
        out.push(score.value);
      }
    }
  }
  return out;
}
