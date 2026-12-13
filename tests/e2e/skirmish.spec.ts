import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/** Win the round on screen and continue to the refit; returns the round's score. */
async function winRound(page: Page, round: string): Promise<number> {
  await expect(page.getByText(`${round} · T+`)).toBeVisible();
  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  const score = Number(await end.getByTestId("score-total").textContent());
  await end.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  return score;
}

test("a skirmish run plays a round, passes the refit and ends with its score and seed, leaving the campaign alone", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-quick-win&seed=7");
  // A campaign saved part-way through (test key, see main.ts): skirmish must not touch it.
  await page.evaluate(() => {
    localStorage.setItem(
      "starFortress.campaign.test",
      JSON.stringify({ version: 2, next: 1, condition: {}, score: 100 }),
    );
  });
  await page.reload();
  await expect(page.getByText("Next: Engagement 02")).toBeVisible();
  await expect(page.getByText("No skirmish best yet")).toBeVisible();

  await page.getByRole("button", { name: "Skirmish" }).click();
  const first = await winRound(page, "Round 01");
  await expect(page.getByTestId("refit-line-pd")).toBeVisible();
  await expect(page.getByTestId("refit-supplies")).toContainText("supplies earned");
  await expect(page.getByTestId("skirmish-score")).toHaveText(String(first));
  await page.getByRole("button", { name: "End run" }).click();

  await expect(page.getByRole("heading", { name: "Skirmish over" })).toBeVisible();
  await expect(page.getByTestId("skirmish-score")).toHaveText(String(first));
  await expect(page.getByTestId("skirmish-rounds")).toHaveText("1");
  await expect(page.getByTestId("skirmish-seed")).toHaveText("7");
  await expect(page.getByText("New best")).toBeVisible();
  await page.getByRole("button", { name: "Back to title" }).click();

  await expect(page.getByText(`Skirmish best (Normal): ${String(first)}`)).toBeVisible();
  await expect(page.getByText("Next: Engagement 02")).toBeVisible();
});

test("the refit's Next round starts the following round", async ({ page }) => {
  await page.goto("/?scenario=e2e-quick-win&seed=5");
  await page.getByRole("button", { name: "Skirmish" }).click();
  await winRound(page, "Round 01");
  await page.getByRole("button", { name: "Next round" }).click();
  await expect(page.getByText("Round 02 · T+")).toBeVisible();
});

test("in a skirmish the in-game menu restarts the round or abandons to title", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=3");
  await page.getByRole("button", { name: "Skirmish" }).click();
  await expect(page.getByText("Round 01 · T+")).toBeVisible();

  await page.keyboard.press("Escape");
  const menu = page.getByRole("dialog", { name: "Paused" });
  await menu.getByRole("button", { name: "Restart round" }).click();
  await menu.getByRole("button", { name: "Confirm restart" }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByText("Round 01 · T+")).toBeVisible();

  await page.keyboard.press("Escape");
  await menu.getByRole("button", { name: "Abandon to title" }).click();
  await expect(menu).toContainText("end the run");
  await menu.getByRole("button", { name: "Confirm abandon" }).click();
  await expect(page.getByRole("button", { name: "Skirmish" })).toBeVisible();
});

test("a withdrawal banks the round's score and ends the run, with no refit", async ({ page }) => {
  await page.goto("/?scenario=e2e-ftl&seed=4");
  await page.getByRole("button", { name: "Skirmish" }).click();
  await expect(page.getByText("Round 01 · T+")).toBeVisible();

  const helm = page.getByRole("region", { name: "Helm" });
  await helm.getByRole("button", { name: "Lift FTL cover" }).click();
  await helm.getByRole("button", { name: "SPOOL FTL", exact: true }).click();

  const end = page.getByRole("dialog", { name: "Withdrawn" });
  await expect(end).toBeVisible({ timeout: 20_000 });
  const score = Number(await end.getByTestId("score-total").textContent());
  await end.getByRole("button", { name: "End run" }).click();

  await expect(page.getByRole("heading", { name: "Skirmish over" })).toBeVisible();
  await expect(page.getByTestId("skirmish-score")).toHaveText(String(score));
  await expect(page.getByTestId("skirmish-rounds")).toHaveText("1");
});

test("reloading at the refit between rounds keeps the run and its pending refit", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-quick-win&seed=5");
  await page.getByRole("button", { name: "Skirmish" }).click();
  const score = await winRound(page, "Round 01");
  const pool = (await page.getByTestId("refit-pool").textContent()) ?? "";

  await page.reload();
  await page.getByRole("button", { name: "Continue skirmish" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  await expect(page.getByTestId("skirmish-score")).toHaveText(String(score));
  await expect(page.getByTestId("refit-pool")).toHaveText(pool);
  await page.getByRole("button", { name: "Next round" }).click();
  await expect(page.getByText("Round 02 · T+")).toBeVisible();

  // Once the next round is under way the refit is spent: nothing to continue.
  await page.reload();
  await expect(page.getByRole("button", { name: "Skirmish" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue skirmish" })).toHaveCount(0);
});
