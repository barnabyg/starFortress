import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

/**
 * Every end-to-end page starts with the game's audio muted (see `__starFortressMuted` in
 * `src/main.ts`): the audio graph and voices still run, but nothing reaches the speakers.
 * Import `test` and `expect` from here, not from "@playwright/test".
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      (globalThis as { __starFortressMuted?: boolean }).__starFortressMuted = true;
    });
    await use(page);
  },
});
