import { expect, type Page } from "@playwright/test";

/** Engagement clock "mm:ss.t" in seconds. */
export async function clock(page: Page): Promise<number> {
  const text = (await page.getByTestId("engagement-clock").textContent()) ?? "";
  const match = /(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (!match) throw new Error(`Unreadable clock "${text}"`);
  return Number(match[1]) * 60 + Number(match[2]);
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
