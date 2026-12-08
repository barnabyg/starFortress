import { expect, test, type Page } from "@playwright/test";

/** Engagement clock "mm:ss.t" in seconds. */
async function clock(page: Page): Promise<number> {
  const text = (await page.getByTestId("engagement-clock").textContent()) ?? "";
  const match = /(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (!match) throw new Error(`Unreadable clock "${text}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

test("a close PD intercept plays full-screen in slow motion, and a key press skips it", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-close-intercept&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();

  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });
  await expect(scene.getByTestId("cutscene-caption")).toContainText("INTERCEPT RANGE");
  await expect(scene.getByTestId("cutscene-subtitle")).toContainText("Splash one");

  // The battle crawls at ~10 % while the scene plays. Sample over a short window and
  // confirm the scene was still up at the end, so a slow runner can't let it finish mid-sample.
  const before = await clock(page);
  const realStart = Date.now();
  await page.waitForTimeout(500);
  const gameElapsed = (await clock(page)) - before;
  const realElapsed = (Date.now() - realStart) / 1000;
  await expect(scene).toBeVisible();
  expect(gameElapsed / realElapsed).toBeLessThan(0.5);

  await page.keyboard.press("Space");
  await expect(scene).toBeHidden();

  // Back to full speed.
  const after = await clock(page);
  await page.waitForTimeout(1_000);
  expect((await clock(page)) - after).toBeGreaterThan(0.6);
});

test("on 'feed only' the intercept plays in the camera feed and the setting is remembered", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-close-intercept&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Cinematics Feed only" }).click();

  await page.reload();
  await page.getByRole("button", { name: "Start campaign" }).click();
  await expect(page.getByRole("button", { name: "Cinematics Feed only" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await expect(page.getByTestId("feed-caption")).toContainText("INTERCEPT RANGE", {
    timeout: 10_000,
  });
  await expect(page.getByRole("dialog", { name: "Cut-scene" })).toBeHidden();
});
