import { defineConfig } from "vitest/config";

const minimum = { lines: 90.01, statements: 90.01, functions: 90.01, branches: 90.01 };

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/engine/**/*.ts", "src/security/**/*.ts"],
      reporter: ["text", "json-summary"],
      thresholds: { "src/engine/**/*.ts": minimum, "src/security/**/*.ts": minimum },
    },
  },
});
