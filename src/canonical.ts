// Canonical JSON serialization with sorted object keys. The audit trail hashes the canonical form
// so that two semantically identical decisions always produce the same digest, regardless of key
// insertion order. Pure and node-free.

/** Serialize a JSON value with object keys sorted lexicographically at every depth. */
export function canonicalize(value: unknown): string {
  return serialize(value);
}

function serialize(value: unknown): string {
  if (value === null) {
    return "null";
  }
  const kind = typeof value;
  if (kind === "number") {
    return Number.isFinite(value as number) ? String(value) : "null";
  }
  if (kind === "boolean") {
    return value ? "true" : "false";
  }
  if (kind === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => serialize(item)).join(",")}]`;
  }
  if (kind === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const body = entries.map(([key, v]) => `${JSON.stringify(key)}:${serialize(v)}`).join(",");
    return `{${body}}`;
  }
  // undefined, function, symbol: not representable, serialize as null for stability.
  return "null";
}
