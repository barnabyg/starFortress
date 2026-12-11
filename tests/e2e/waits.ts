import { expect, type Page } from "@playwright/test";

/**
 * Engagement clock in seconds of simulation time. Read from the clock's `data-seconds`, not
 * its whole-second "mm:ss" text, so sub-second waits (e.g. in slow motion) stay precise.
 */
export async function clock(page: Page): Promise<number> {
  const value = await page.getByTestId("engagement-clock").getAttribute("data-seconds");
  if (value === null) throw new Error("Engagement clock has no time yet");
  return Number(value);
}

/** Wait until the engagement clock reaches `seconds` (simulation time). */
export async function untilClock(page: Page, seconds: number, timeout = 10_000): Promise<void> {
  // The clock is blank until a freshly mounted control room draws its first frame.
  await expect
    .poll(() => clock(page).catch(() => Number.NEGATIVE_INFINITY), { timeout })
    .toBeGreaterThanOrEqual(seconds);
}

/** Wait for the page to render `count` more animation frames (the game loop runs per frame). */
export async function animationFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let left = frames;
        const step = (): void => {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}
