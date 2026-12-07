import { defineConfig } from "vitest/config";

export default defineConfig({
  build: { target: "es2023" },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Test files run in parallel worker threads; fail fast in CI only.
    pool: "threads",
    fileParallelism: true,
    bail: process.env.CI ? 1 : 0,
  },
});
