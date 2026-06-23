// The gate orchestrator. It ties the calibrated dimension models, the Bayes Factor calculator, and
// the decision policy into a single evaluate(scores) -> GateDecision call, and an OutputGateMonitor
// that seals every decision into a tamper-evident audit trail and recalibrates online as labeled
// outcomes arrive. This is the passport control: every output is weighed and stamped pass, fail, or
// escalate, with the evidence and the rationale attached.
//
// Guards let the gate refuse to trust the Bayes Factor when its modeling assumptions are violated:
// when goodness-of-fit is inadequate or the dimensions are not conditionally independent, a verdict
// from a misspecified model should not be acted on, so the gate escalates to human review instead.

import { AuditChain, type AuditEntry, type AuditMeta } from "../audit/index.js";
import { bayesFactor } from "../bayesfactor/index.js";
import { type AssessOptions, assessAssumptions } from "../calibration/index.js";
import { invariant } from "../errors.js";
import { HypothesisManager } from "../hypothesis/index.js";
import { decide } from "../policy/index.js";
import type {
  AssumptionReport,
  BayesFactorResult,
  DimensionModel,
  GateDecision,
  GateGuards,
  LabeledObservation,
  PolicyConfig,
  PolicyDecision,
  ScoreVector,
} from "../types.js";

function toDecision(
  factor: BayesFactorResult,
  policy: PolicyDecision,
  guards?: GateGuards,
): GateDecision {
  const base: GateDecision = {
    action: policy.action,
    bayesFactor: factor.bayesFactor,
    logBayesFactor: factor.logBayesFactor,
    strength: factor.strength,
    rationale: policy.rationale,
    contributions: factor.contributions,
    ...(policy.posteriorHighQuality !== undefined
      ? { posteriorHighQuality: policy.posteriorHighQuality }
      : {}),
    ...(policy.expectedLoss !== undefined ? { expectedLoss: policy.expectedLoss } : {}),
  };

  const assumptions = guards?.assumptions;
  if (assumptions === undefined) {
    return base;
  }

  const goodnessOfFitViolated =
    guards?.requireGoodnessOfFit === true && !assumptions.goodnessOfFitAdequate;
  const independenceViolated =
    guards?.requireIndependence === true && !assumptions.independenceAssumptionSafe;

  if (goodnessOfFitViolated || independenceViolated) {
    // A verdict from a misspecified model is not trustworthy, so route to a human regardless of the
    // Bayes Factor. The evidence is preserved on the decision for the reviewer.
    return { ...base, action: "escalate", rationale: "assumption-violated", assumptions };
  }
  return { ...base, assumptions };
}

/** Evaluate one output's scores against the dimension models under a policy, in a single call. */
export function evaluate(
  scores: ScoreVector,
  models: readonly DimensionModel[],
  policy: PolicyConfig,
  guards?: GateGuards,
): GateDecision {
  const factor = bayesFactor(scores, models);
  const decision = decide(factor.logBayesFactor, policy);
  return toDecision(factor, decision, guards);
}

/** Options for an {@link OutputGate}. */
export interface OutputGateOptions {
  readonly models: readonly DimensionModel[];
  readonly policy: PolicyConfig;
  /** Optional assumption guards applied to every decision. */
  readonly guards?: GateGuards;
}

/** A stateless gate over fixed calibrated models and a fixed policy. */
export class OutputGate {
  private readonly models: DimensionModel[];
  private readonly policy: PolicyConfig;
  private readonly guards: GateGuards | undefined;

  constructor(options: OutputGateOptions) {
    invariant(
      options.models.length > 0,
      "INVALID_CONFIG",
      "a gate needs at least one dimension model",
    );
    this.models = [...options.models];
    this.policy = options.policy;
    this.guards = options.guards;
  }

  /** Evaluate one output's scores. */
  evaluate(scores: ScoreVector): GateDecision {
    return evaluate(scores, this.models, this.policy, this.guards);
  }

  /** A copy of the gate's dimension models. */
  dimensionModels(): DimensionModel[] {
    return [...this.models];
  }
}

/** Assumption guards for an {@link OutputGateMonitor}, computed from the fitted history. */
export interface MonitorGuards extends AssessOptions {
  /** When true, escalate if goodness-of-fit is inadequate for the fitted history. */
  readonly requireGoodnessOfFit?: boolean;
  /** When true, escalate if the dimensions are not conditionally independent. */
  readonly requireIndependence?: boolean;
}

/** Options for an {@link OutputGateMonitor}. */
export interface OutputGateMonitorOptions {
  readonly policy: PolicyConfig;
  /** An existing hypothesis manager to continue calibrating, or a fresh one is created. */
  readonly manager?: HypothesisManager;
  /** Optional guards; when set, assumptions are assessed from the history on every {@link OutputGateMonitor.fit}. */
  readonly guards?: MonitorGuards;
}

/**
 * A gate that records every decision into an append-only audit chain and can recalibrate its models
 * online as labeled outcomes are observed. The audit chain is the compliance evidence (EU AI Act):
 * what was decided, on what evidence, sealed so it cannot be altered after the fact. When guards are
 * configured, a batch {@link OutputGateMonitor.fit} also assesses the modeling assumptions, and the
 * gate escalates rather than trusting a Bayes Factor from a misspecified model.
 */
export class OutputGateMonitor {
  private readonly manager: HypothesisManager;
  private readonly policy: PolicyConfig;
  private readonly chain = new AuditChain();
  private readonly guards: MonitorGuards | undefined;
  private assumptions: AssumptionReport | undefined;

  constructor(options: OutputGateMonitorOptions) {
    this.manager = options.manager ?? new HypothesisManager();
    this.policy = options.policy;
    this.guards = options.guards;
  }

  /** Fold one labeled observation into the calibration. Does not recompute the assumption report. */
  observe(observation: LabeledObservation): this {
    this.manager.observe(observation);
    return this;
  }

  /** Fold a batch of labeled observations, and reassess the modeling assumptions when guarded. */
  fit(observations: Iterable<LabeledObservation>): this {
    const list = [...observations];
    for (const observation of list) {
      this.manager.observe(observation);
    }
    if (
      this.guards !== undefined &&
      (this.guards.requireGoodnessOfFit === true || this.guards.requireIndependence === true)
    ) {
      this.assumptions = assessAssumptions(list, this.manager.models(), this.guards);
    }
    return this;
  }

  /** Evaluate without recording. */
  evaluate(scores: ScoreVector): GateDecision {
    return evaluate(scores, this.manager.models(), this.policy, this.guardsForEvaluate());
  }

  private guardsForEvaluate(): GateGuards | undefined {
    if (this.guards === undefined) {
      return undefined;
    }
    return {
      ...(this.assumptions !== undefined ? { assumptions: this.assumptions } : {}),
      ...(this.guards.requireGoodnessOfFit !== undefined
        ? { requireGoodnessOfFit: this.guards.requireGoodnessOfFit }
        : {}),
      ...(this.guards.requireIndependence !== undefined
        ? { requireIndependence: this.guards.requireIndependence }
        : {}),
    };
  }

  /** Evaluate and seal the decision into the audit chain. */
  async record(
    scores: ScoreVector,
    meta: AuditMeta = {},
  ): Promise<{ decision: GateDecision; entry: AuditEntry }> {
    const decision = this.evaluate(scores);
    const entry = await this.chain.append(decision, meta);
    return { decision, entry };
  }

  /** A copy of the audit chain. */
  auditTrail(): AuditEntry[] {
    return this.chain.toArray();
  }

  /** Number of sealed decisions. */
  get auditLength(): number {
    return this.chain.length;
  }

  /** The most recent assumption report, present after a guarded {@link OutputGateMonitor.fit}. */
  get assumptionReport(): AssumptionReport | undefined {
    return this.assumptions;
  }

  /** The current calibrated dimension models. */
  models(): DimensionModel[] {
    return this.manager.models();
  }
}
