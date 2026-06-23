import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Calibration and Bayes Factor tests run well under 2s locally but can cross the default
    // 5s budget under V8 coverage on slower CI runners. A generous ceiling keeps coverage runs
    // deterministic across the Node 20/22/24 matrix while still catching a true hang.
    testTimeout: 30000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/cli/index.ts", "src/types.ts"],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
});
