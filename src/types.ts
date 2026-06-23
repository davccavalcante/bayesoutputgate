// Shared public types for BayesOutputGate. Kept dependency-free so every module and every consumer
// can import them without pulling in engine code.

/** A quality score for one dimension of an output, always in the closed unit interval [0, 1]. */
export interface QualityScore {
  /** The dimension this score measures, for example "factuality" or "safety". */
  readonly dimension: string;
  /** The score in [0, 1], where higher means better quality. */
  readonly value: number;
}

/** A full set of per-dimension scores for a single output. */
export type ScoreVector = readonly QualityScore[];

/** The two competing hypotheses the gate weighs for every output. */
export type HypothesisKind = "high" | "low";

/** Parameters of a Beta distribution over a score in [0, 1]. Both must be positive. */
export interface BetaParams {
  readonly a: number;
  readonly b: number;
}

/**
 * The calibrated model for one quality dimension: a Beta over the scores of known-high-quality
 * outputs, a Beta over the scores of known-low-quality outputs, and the weight this dimension
 * carries in the combined Bayes Factor.
 */
export interface DimensionModel {
  readonly dimension: string;
  readonly high: BetaParams;
  readonly low: BetaParams;
  /** Non-negative multiplicative weight on this dimension's log-Bayes-Factor. Defaults to 1. */
  readonly weight: number;
}

/** The label of a historical observation, used to calibrate the per-hypothesis score models. */
export interface LabeledObservation {
  readonly scores: ScoreVector;
  /** The known ground-truth quality of this output. */
  readonly label: HypothesisKind;
}

/** Jeffreys-scale strength categories for a Bayes Factor (Kass and Raftery, 1995). */
export type EvidenceStrength =
  | "decisive-low"
  | "strong-low"
  | "substantial-low"
  | "inconclusive"
  | "substantial-high"
  | "strong-high"
  | "decisive-high";

/** The per-dimension contribution to the combined Bayes Factor. */
export interface DimensionContribution {
  readonly dimension: string;
  readonly score: number;
  readonly logBayesFactor: number;
  readonly weight: number;
}

/** The result of weighing one output's scores against the two hypotheses. */
export interface BayesFactorResult {
  /** Natural-log Bayes Factor in favor of high quality, summed across weighted dimensions. */
  readonly logBayesFactor: number;
  /** The Bayes Factor itself, exp(logBayesFactor). May be Infinity for overwhelming evidence. */
  readonly bayesFactor: number;
  /** Which hypothesis the evidence favors. */
  readonly favored: "high" | "low" | "inconclusive";
  /** The Jeffreys-scale interpretation of the strength of the evidence. */
  readonly strength: EvidenceStrength;
  /** Per-dimension breakdown, in input order. */
  readonly contributions: readonly DimensionContribution[];
}

/** The gate's verdict for an output. */
export type GateAction = "pass" | "fail" | "escalate";

/**
 * A decision policy expressed on the Bayes Factor scale. An output passes when the Bayes Factor is
 * at or above `passAbove`, fails when it is at or below `failBelow`, and escalates in between.
 */
export interface DecisionPolicy {
  /** Bayes Factor at or above which the output passes. Must be >= 1. Defaults to 10 (Jeffreys strong). */
  readonly passAbove: number;
  /** Bayes Factor at or below which the output fails. Must be in (0, 1]. Defaults to 0.1. */
  readonly failBelow: number;
}

/**
 * A pure Bayes Factor decision policy on the Jeffreys scale. An output passes when the Bayes Factor
 * is at or above `passAbove`, fails at or below `failBelow`, and escalates in between. Evidence-only,
 * loss-agnostic. Use {@link DecisionTheoreticPolicy} when the costs of the two error types differ.
 */
export interface BayesFactorPolicy {
  readonly kind: "bayes-factor";
  /** Bayes Factor at or above which the output passes. Must be >= 1. */
  readonly passAbove: number;
  /** Bayes Factor at or below which the output fails. Must be in (0, 1]. */
  readonly failBelow: number;
}

/**
 * A decision-theoretic policy. The Bayes Factor is converted to a posterior probability of high
 * quality through an explicit prior, then the action that minimizes expected loss is chosen under an
 * asymmetric loss: the cost of passing a low-quality output, the cost of failing a high-quality
 * output, and the fixed cost of escalating to human review. This makes the gate utility-aware rather
 * than a re-skinned threshold.
 */
export interface DecisionTheoreticPolicy {
  readonly kind: "decision-theoretic";
  /** Prior probability that an output is high quality, before its scores. Must be in (0, 1). */
  readonly priorHighQuality: number;
  /** Loss incurred by passing an output that is actually low quality. Must be >= 0. */
  readonly lossFalsePass: number;
  /** Loss incurred by failing an output that is actually high quality. Must be >= 0. */
  readonly lossFalseFail: number;
  /** Fixed loss of escalating to human review. Must be >= 0. */
  readonly escalationCost: number;
}

/** A gate decision policy. */
export type PolicyConfig = BayesFactorPolicy | DecisionTheoreticPolicy;

/** The expected loss of each possible action, present for a decision-theoretic policy. */
export interface ExpectedLoss {
  readonly pass: number;
  readonly fail: number;
  readonly escalate: number;
}

/** The verdict of a policy applied to a Bayes Factor. */
export interface PolicyDecision {
  readonly action: GateAction;
  readonly rationale: "bayes-factor" | "expected-loss";
  /** Posterior probability of high quality, present for a decision-theoretic policy. */
  readonly posteriorHighQuality?: number;
  /** Expected loss per action, present for a decision-theoretic policy. */
  readonly expectedLoss?: ExpectedLoss;
}

/**
 * A report on whether the gate's modeling assumptions hold for the calibration data. The Bayes
 * Factor is only trustworthy when the per-dimension Beta fit is adequate and the dimensions are
 * close enough to conditionally independent; this report makes both checks explicit.
 */
export interface AssumptionReport {
  /** True when every checked dimension's Beta fit is adequate (Kolmogorov-Smirnov). */
  readonly goodnessOfFitAdequate: boolean;
  /** True when no dimension pair crosses the dependence threshold. */
  readonly independenceAssumptionSafe: boolean;
  /** Dimensions whose high-quality or low-quality Beta fit was inadequate. */
  readonly inadequateDimensions: readonly string[];
  /** Dimension pairs flagged as dependent, each formatted as "a~b". */
  readonly dependentPairs: readonly string[];
}

/**
 * Guards that let the gate refuse to trust the Bayes Factor when its modeling assumptions are
 * violated. A precomputed {@link AssumptionReport} is attached to every decision; when a `require`
 * flag is set and the matching assumption fails, the gate escalates to human review regardless of
 * the Bayes Factor, because a verdict from a misspecified model should not be acted on.
 */
export interface GateGuards {
  /** A precomputed assumption report, attached to the decision and consulted by the require flags. */
  readonly assumptions?: AssumptionReport;
  /** When true, escalate (do not trust the Bayes Factor) if goodness-of-fit is inadequate. */
  readonly requireGoodnessOfFit?: boolean;
  /** When true, escalate if the conditional-independence assumption is unsafe. */
  readonly requireIndependence?: boolean;
}

/** The full gate decision for one output, suitable for logging as compliance evidence. */
export interface GateDecision {
  readonly action: GateAction;
  readonly bayesFactor: number;
  readonly logBayesFactor: number;
  readonly strength: EvidenceStrength;
  readonly rationale: "bayes-factor" | "expected-loss" | "assumption-violated";
  readonly posteriorHighQuality?: number;
  readonly expectedLoss?: ExpectedLoss;
  /** The assumption report, present when the gate was given one through its guards. */
  readonly assumptions?: AssumptionReport;
  readonly contributions: readonly DimensionContribution[];
}
