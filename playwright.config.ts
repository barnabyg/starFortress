import { execFileSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";

/**
 * The dev server port comes from PLAYWRIGHT_PORT, or else a free port picked by the OS,
 * so parallel worktrees never collide. The choice is written back to process.env so the
 * worker processes (which re-evaluate this file and inherit the env) agree on it.
 */
function freePort(): string {
  return execFileSync(
    process.execPath,
    [
      "-e",
      "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{process.stdout.write(String(s.address().port));s.close()})",
    ],
    { encoding: "utf8" },
  );
}

process.env.PLAYWRIGHT_PORT ??= freePort();
const port = process.env.PLAYWRIGHT_PORT;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      // Belt and braces with the in-game mute (tests/e2e/fixtures.ts): no browser audio out.
      use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--mute-audio"] } },
    },
  ],
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
