import type { Locator, Page } from "@playwright/test";
import { campaign } from "../../src/scenarios/campaign.ts";
import { expect, test } from "./fixtures.ts";
import { animationFrames } from "./waits.ts";

test("winning an engagement leads through the refit to the next briefing, and progress survives a reload", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-quick-win&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();

  await expect(page.getByRole("heading", { name: "Engagement 01" })).toBeVisible();
  await page.getByRole("button", { name: "Begin engagement" }).click();

  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  await expect(end.getByTestId("score-total")).toHaveText(/^\d+$/);
  await expect(end.getByTestId("score-breakdown")).toContainText("Hull kept");
  await end.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  // A victory on Normal earns the full pool of refit supplies.
  await expect(page.getByTestId("refit-supplies")).toContainText("100 supplies earned");
  await expect(page.getByTestId("refit-threats")).toContainText("Frigate");
  await expect(page.getByTestId("ready-missiles")).toHaveText(/^\d+%$/);
  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();

  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
  await expect(page.getByText(`Briefing · 2 of ${String(campaign.length)}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Begin engagement" })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Next: Engagement 02")).toBeVisible();
  await page.getByRole("button", { name: "Continue campaign" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
});

test("winning the last engagement ends the campaign on its final screen, with the campaign score", async ({
  page,
}) => {
  const last = campaign.length;
  await page.goto(`/?scenario=e2e-quick-win&seed=1&engagement=${String(last)}`);
  await page.getByRole("button", { name: "Start campaign" }).click();
  await expect(page.getByText(`Briefing · ${String(last)} of ${String(last)}`)).toBeVisible();
  await page.getByRole("button", { name: "Begin engagement" }).click();

  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  const total = Number(await end.getByTestId("score-total").textContent());
  expect(total).toBeGreaterThan(0);
  await end.getByRole("button", { name: "Continue" }).click();

  // No refit after the finale: the campaign's final screen, scored with the engagement's total.
  await expect(page.getByRole("heading", { name: "Campaign complete" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Refit" })).toHaveCount(0);
  await expect(page.getByTestId("campaign-score")).toHaveText(String(total));

  // The finished campaign is not offered to continue.
  await page.getByRole("button", { name: "Back to title" }).click();
  await expect(page.getByRole("button", { name: "Continue campaign" })).toHaveCount(0);
});

test("tactical pause is offered on Easy only and stops the engagement clock", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();
  await expect(page.getByTestId("engagement-clock")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause" })).toHaveCount(0);

  await page.goto("/?scenario=e2e-drones&seed=1");
  await page.getByRole("radio", { name: "Easy" }).click();
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();

  const clock = page.getByTestId("engagement-clock");
  await expect(clock).not.toHaveText(/^00:00$/);
  await page.keyboard.press("p");
  await expect(page.getByRole("status").filter({ hasText: "Tactical pause" })).toBeVisible();
  // Let any frame already in flight land, then the clock must hold still across many frames.
  await animationFrames(page, 3);
  const paused = (await clock.textContent()) ?? "";
  await animationFrames(page, 30);
  await expect(clock).toHaveText(paused);

  await page.getByRole("button", { name: "Resume" }).click();
  await expect(clock).not.toHaveText(paused);
});

/** Win engagement 1 from a worn ship and continue to the refit. */
async function winToRefit(page: Page): Promise<void> {
  await page.goto("/?scenario=e2e-worn-win&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();
  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  await end.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
}

const amount = (row: Locator): Locator => row.getByTestId("refit-amount");

test("the refit opens on the standard allocation, refuses overspending, resets and carries a changed allocation into the next engagement", async ({
  page,
}) => {
  await winToRefit(page);
  const missiles = page.getByTestId("refit-line-missiles");
  const pool = page.getByTestId("refit-pool");
  const standardMissiles = (await amount(missiles).textContent()) ?? "";
  expect(Number(standardMissiles)).toBeGreaterThan(0);
  await expect(page.getByTestId("refit-line-repair-hangar")).toBeVisible();
  await expect(page.getByTestId("refit-line-crew-hangar")).toBeVisible();

  // The standard allocation spends nearly everything: more missiles than it can pay for are refused.
  const more = page.getByRole("button", { name: "More missiles" });
  for (let i = 0; i < 8 && (await more.getAttribute("aria-disabled")) !== "true"; i++) {
    await more.click();
  }
  await expect(more).toHaveAttribute("aria-disabled", "true");
  expect(Number(await pool.textContent())).toBeLessThan(2);
  expect(Number(await amount(missiles).textContent())).toBeLessThan(8);
  const refused = (await amount(missiles).textContent()) ?? "";
  // The refused stepper stays focusable, but pressing it does nothing.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(amount(missiles)).toHaveText(refused);

  // From the keyboard: take every missile off; the readiness lines follow.
  const less = page.getByRole("button", { name: "Less missiles" });
  await less.focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press("Enter");
  await expect(amount(missiles)).toHaveText("0");
  await expect(page.getByTestId("ready-missiles")).toHaveText("0%");
  await expect(more).toHaveAttribute("aria-disabled", "false");

  await page.getByRole("button", { name: "Standard allocation" }).click();
  await expect(amount(missiles)).toHaveText(standardMissiles);

  await less.focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
  await expect(page.getByTestId("ready-missiles")).toHaveText("0%");
});

test("reloading at the refit keeps the pending refit", async ({ page }) => {
  await winToRefit(page);
  const pool = (await page.getByTestId("refit-pool").textContent()) ?? "";
  const pd = (await amount(page.getByTestId("refit-line-pd")).textContent()) ?? "";

  await page.reload();
  await page.getByRole("button", { name: "Continue campaign" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  await expect(page.getByTestId("refit-supplies")).toContainText("100 supplies earned");
  await expect(page.getByTestId("refit-pool")).toHaveText(pool);
  await expect(amount(page.getByTestId("refit-line-pd"))).toHaveText(pd);

  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
  // The refit is done: a reload now goes to the briefing, not a second refit.
  await page.reload();
  await page.getByRole("button", { name: "Continue campaign" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
});

test("a campaign saved at the refit before engagement 8 goes on to the finale, the last briefing", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-quick-win&seed=1");
  // Engagement 7 won, its refit still to confirm (test key, see main.ts).
  await page.evaluate(() => {
    localStorage.setItem(
      "starFortress.campaign.test",
      JSON.stringify({
        version: 3,
        next: 7,
        condition: {},
        score: 5000,
        pending: { earned: 100, brought: 0 },
      }),
    );
  });
  await page.reload();
  await expect(page.getByText("Next: Engagement 08")).toBeVisible();
  await page.getByRole("button", { name: "Continue campaign" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  await expect(page.getByTestId("refit-threats")).toContainText("Carrier");
  await page.getByRole("button", { name: "Proceed to Engagement 08" }).click();

  await expect(page.getByRole("heading", { name: "Engagement 08" })).toBeVisible();
  expect(campaign).toHaveLength(8);
  await expect(page.getByText("Briefing · 8 of 8")).toBeVisible();
});
