// The single error type BayesOutputGate throws, plus an invariant helper. Keeping one error class
// makes failures from the gate easy to catch and classify without leaking internal module details.

/**
 * Stable, machine-readable codes for every failure mode the gate can raise. Callers switch on
 * `error.code` rather than parsing messages.
 */
export type BayesOutputGateErrorCode =
  | "INVALID_CONFIG"
  | "INVALID_SCORE"
  | "INVALID_DIMENSION"
  | "INVALID_HYPOTHESIS"
  | "INVALID_OBSERVATION"
  | "INVALID_STATE"
  | "INVALID_SNAPSHOT"
  | "NUMERIC";

/** The only error type the package throws. */
export class BayesOutputGateError extends Error {
  readonly code: BayesOutputGateErrorCode;

  constructor(code: BayesOutputGateErrorCode, message: string) {
    super(message);
    this.name = "BayesOutputGateError";
    this.code = code;
    // Preserve the prototype chain when compiled to older targets.
    Object.setPrototypeOf(this, BayesOutputGateError.prototype);
  }
}

/**
 * Throw a {@link BayesOutputGateError} with the given code when `condition` is falsy. Narrows the
 * type for the caller on the happy path.
 */
export function invariant(
  condition: unknown,
  code: BayesOutputGateErrorCode,
  message: string,
): asserts condition {
  if (!condition) {
    throw new BayesOutputGateError(code, message);
  }
}
