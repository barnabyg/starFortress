import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";
import { animationFrames, clock, untilClock } from "./waits.ts";

test("Esc opens the menu and stops the clock; Resume and Esc close it and the clock runs", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  await untilClock(page, 0.5);

  await page.keyboard.press("Escape");
  const menu = page.getByRole("dialog", { name: "Paused" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("button", { name: "Resume" })).toBeFocused();
  // Let any frame already in flight land, then the clock must hold still across many frames.
  await animationFrames(page, 3);
  const paused = await clock(page);
  await animationFrames(page, 30);
  expect(await clock(page)).toBe(paused);

  await menu.getByRole("button", { name: "Resume" }).click();
  await expect(menu).toBeHidden();
  await untilClock(page, paused + 0.5);

  // The Menu button opens it too; Esc closes it.
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await untilClock(page, (await clock(page)) + 0.5);
});

test("keys pressed with the menu open never reach the control room's shortcuts", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  const bow = page.getByRole("button", { name: /^Bow arc/ });
  const starboard = page.getByRole("button", { name: /^Starboard arc/ });
  await page.keyboard.press("1");
  await expect(bow).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
  await page.keyboard.press("2");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeHidden();
  await expect(bow).toHaveAttribute("aria-pressed", "true");
  await expect(starboard).toHaveAttribute("aria-pressed", "false");
});

test("Restart engagement asks for confirmation, then replays the engagement from T+0", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  await untilClock(page, 2);

  await page.keyboard.press("Escape");
  const menu = page.getByRole("dialog", { name: "Paused" });
  await menu.getByRole("button", { name: "Restart engagement" }).click();
  await expect(menu.getByRole("button", { name: "Confirm restart" })).toBeFocused();
  // Cancel goes back to the menu without restarting.
  await menu.getByRole("button", { name: "Cancel" }).click();
  await expect(menu.getByRole("button", { name: "Resume" })).toBeFocused();
  const before = await clock(page);
  expect(before).toBeGreaterThanOrEqual(2);

  await menu.getByRole("button", { name: "Restart engagement" }).click();
  await menu.getByRole("button", { name: "Confirm restart" }).click();
  await expect(menu).toBeHidden();
  // The new control room's clock is blank until its first frame; then it reads from T+0, so
  // it shows less than the paused clock did (a one-shot read here raced the first frame).
  await expect.poll(() => clock(page).catch(() => Number.POSITIVE_INFINITY)).toBeLessThan(before);
  await expect(page.getByTestId("hull-integrity")).toHaveText("100%");
  // The new run is live, and Esc still opens the menu (exactly one listener).
  await untilClock(page, 0.5);
  await page.keyboard.press("Escape");
  await expect(menu).toBeVisible();
  await expect(page.getByRole("button", { name: "Menu" })).toHaveCount(1);
});

test("Abandon to title keeps saved progress, and Start campaign then begins at Engagement 01", async ({
  page,
}) => {
  test.slow();
  await page.goto("/?scenario=e2e-quick-win&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();
  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  await end.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();
  await untilClock(page, 0.5);

  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("dialog", { name: "Paused" });
  await menu.getByRole("button", { name: "Abandon to title" }).click();
  await menu.getByRole("button", { name: "Confirm abandon" }).click();

  await expect(page.getByTestId("control-room")).toHaveCount(0);
  await expect(page.getByText("Next: Engagement 02")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue campaign" })).toBeVisible();
  // Nothing from the abandoned engagement is left behind.
  await expect(page.getByRole("button", { name: "Menu" })).toHaveCount(0);
  await expect(page.getByTestId("cutscene")).toHaveCount(0);

  await page.getByRole("button", { name: "Start campaign" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 01" })).toBeVisible();
  await expect(page.getByText("Briefing · 1 of 5")).toBeVisible();
});

test("on Easy, closing the menu leaves a tactical pause in place", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await page.getByRole("radio", { name: "Easy" }).click();
  await startCampaign(page);
  await untilClock(page, 0.5);

  await page.keyboard.press("p");
  const banner = page.getByRole("status").filter({ hasText: "Tactical pause" });
  await expect(banner).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Paused" })
    .getByRole("button", { name: "Resume" })
    .click();
  await expect(banner).toBeVisible();
  await animationFrames(page, 3);
  const paused = await clock(page);
  await animationFrames(page, 30);
  expect(await clock(page)).toBe(paused);

  await page.getByRole("button", { name: "Resume" }).click();
  await untilClock(page, paused + 0.5);
});

test("Esc during a full-screen cut-scene only skips the scene", async ({ page }) => {
  await page.goto("/?scenario=e2e-close-intercept&seed=1&holdCutscenes=1");
  await startCampaign(page);
  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });

  await page.keyboard.press("Escape");
  await expect(scene).toBeHidden();
  await expect(page.getByRole("dialog", { name: "Paused" })).toHaveCount(0);
});

test("the menu suspends sound while open and resumes it on close", async ({ page }) => {
  // Record every AudioContext the page creates, so the test can read their state.
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    const contexts: AudioContext[] = [];
    (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts = contexts;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
  });
  const states = (): Promise<string[]> =>
    page.evaluate(() =>
      (window as unknown as { __audioContexts: AudioContext[] }).__audioContexts.map(
        (context) => context.state,
      ),
    );
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  await expect.poll(states).toEqual(["running"]);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeVisible();
  await expect.poll(states).toEqual(["suspended"]);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Paused" })).toBeHidden();
  await expect.poll(states).toEqual(["running"]);
});
