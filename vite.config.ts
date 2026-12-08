import { defineConfig } from "vitest/config";

export default defineConfig({
  build: {
    target: "es2023",
    // Three.js alone minifies to ~560 kB and cannot be split further; it sits in the cut-scene
    // renderer chunk, which is lazy-loaded, so the main bundle stays small (~60 kB). Review
    // if the renderer chunk passes 600 kB or a Three.js upgrade shrinks it below 500 kB.
    chunkSizeWarningLimit: 600,
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Test files run in parallel worker threads; fail fast in CI only.
    pool: "threads",
    fileParallelism: true,
    bail: process.env.CI ? 1 : 0,
  },
});
