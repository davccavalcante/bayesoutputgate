import { defineConfig } from "tsup";

// Single neutral-platform pass emits dual ESM + CJS with per-entry .d.ts and .d.cts. The CLI
// shebang is preserved from src/cli/index.ts. Neutral platform keeps the core node-free so the
// edge barrel runs on edge runtimes and the browser; only src/node touches a Node built-in.
export default defineConfig({
  entry: {
    index: "src/index.ts",
    "beta/index": "src/beta/index.ts",
    "hypothesis/index": "src/hypothesis/index.ts",
    "likelihood/index": "src/likelihood/index.ts",
    "bayesfactor/index": "src/bayesfactor/index.ts",
    "dimensions/index": "src/dimensions/index.ts",
    "policy/index": "src/policy/index.ts",
    "calibration/index": "src/calibration/index.ts",
    "gate/index": "src/gate/index.ts",
    "audit/index": "src/audit/index.ts",
    "adapter/index": "src/adapter/index.ts",
    "node/index": "src/node/index.ts",
    "edge/index": "src/edge/index.ts",
    "cli/index": "src/cli/index.ts",
  },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  treeshake: true,
  splitting: false,
  sourcemap: false,
  platform: "neutral",
  target: "es2023",
  outDir: "dist",
});
