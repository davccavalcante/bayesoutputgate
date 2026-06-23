import { describe, expect, it } from "vitest";
import { canonicalize } from "../src/canonical.js";

describe("canonicalize", () => {
  it("sorts object keys at every depth", () => {
    expect(canonicalize({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
  });

  it("serializes arrays, booleans, strings, and null", () => {
    expect(canonicalize([1, "x", true, null])).toBe('[1,"x",true,null]');
  });

  it("maps non-finite numbers to null and omits undefined members", () => {
    expect(canonicalize(Number.POSITIVE_INFINITY)).toBe("null");
    expect(canonicalize(Number.NaN)).toBe("null");
    expect(canonicalize({ a: undefined, b: 2 })).toBe('{"b":2}');
  });

  it("serializes a function as null", () => {
    expect(canonicalize(() => 1)).toBe("null");
  });
});
