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
  await expect(page.getByTestId("refit-report")).toContainText("PD rounds loaded");
  await expect(page.getByTestId("refit-report")).toContainText("missiles loaded");
  // A victory on Normal earns the full pool of refit supplies.
  await expect(page.getByTestId("refit-supplies")).toContainText("100 supplies earned");
  await expect(page.getByTestId("refit-supplies")).toContainText(/\d+ spent/);
  await expect(page.getByTestId("refit-supplies")).toContainText(/\d+ carried to the next refit/);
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
