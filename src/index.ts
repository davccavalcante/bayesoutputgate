// Public barrel for BayesOutputGate. Re-exports the full node-free output-validation core: the
// calibrated Beta models, the hypothesis manager, the Bayes Factor calculator, the dependence
// diagnostic, the decision policy, calibration measurement, the gate orchestrator, the audit trail,
// and the framework-agnostic tool adapter. The node entry point adds file loaders on top of this.

export * from "./adapter/index.js";
export * from "./audit/index.js";
export * from "./bayesfactor/index.js";
export * from "./beta/index.js";
export * from "./calibration/index.js";
export * from "./dimensions/index.js";
export * from "./errors.js";
export * from "./gate/index.js";
export * from "./hypothesis/index.js";
export * from "./likelihood/index.js";
export * from "./policy/index.js";
export * from "./types.js";
