import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";
import { clock, untilClock } from "./waits.ts";

test("a close PD intercept plays full-screen in slow motion, and a key press skips it", async ({
  page,
}) => {
  // holdCutscenes keeps the scene up until skipped, so a slow runner can't end it mid-check.
  await page.goto("/?scenario=e2e-close-intercept&seed=1&holdCutscenes=1");
  await startCampaign(page);

  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });
  await expect(scene.getByTestId("cutscene-caption")).toContainText("INTERCEPT RANGE");
  await expect(scene.getByTestId("cutscene-subtitle")).toContainText("Splash one");

  // The battle crawls at ~10 % while the scene plays: a tenth of a game second takes about a
  // real second (at full speed it would take a tenth).
  const before = await clock(page);
  const realStart = Date.now();
  await untilClock(page, before + 0.1);
  const gameElapsed = (await clock(page)) - before;
  const realElapsed = (Date.now() - realStart) / 1000;
  await expect(scene).toBeVisible();
  expect(gameElapsed / realElapsed).toBeLessThan(0.5);

  await page.keyboard.press("Space");
  await expect(scene).toBeHidden();

  // Back to full speed: a game second passes well inside the 10 s it would take in slow motion.
  const after = await clock(page);
  await untilClock(page, after + 1, 5_000);
});

test("on 'feed only' the intercept plays in the camera feed and the setting is remembered", async ({
  page,
}) => {
  // The missile launches 6 s in: a feed scene lasts only 3 s, so the checks below must start
  // before it plays, or `toBeHidden` would wait the whole scene out.
  await page.goto("/?scenario=e2e-feed-intercept&seed=1");
  await startCampaign(page);
  await page.getByRole("button", { name: "Cinematics Feed only" }).click();

  await page.reload();
  await startCampaign(page);
  await expect(page.getByRole("button", { name: "Cinematics Feed only" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The feed is an inset on the tactical plot, shown only while a scene plays.
  const feed = page.getByTestId("tactical-plot").getByTestId("camera-feed-screen");
  await expect(feed).toBeHidden();
  await expect(feed.getByTestId("feed-caption")).toContainText("INTERCEPT RANGE", {
    timeout: 10_000,
  });
  await expect(feed).toBeVisible();
  await expect(feed).toContainText("LIVE");
  await expect(page.getByRole("dialog", { name: "Cut-scene" })).toBeHidden();
  await expect(feed).toBeHidden({ timeout: 10_000 });
});

test("a heavy hit on our hull plays the interior scene full-screen", async ({ page }) => {
  await page.goto("/?scenario=e2e-heavy-hit&seed=1&holdCutscenes=1");
  await startCampaign(page);

  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });
  await expect(scene).toHaveAttribute("data-shot", "hullHit");
  await expect(scene.getByTestId("cutscene-caption")).toContainText("INT CAM · SHLD GEN S");
  await expect(scene.getByTestId("cutscene-subtitle")).toContainText(
    "Heavy hit — the starboard shield room!",
  );

  await page.keyboard.press("Space");
  await expect(scene).toBeHidden();
});
