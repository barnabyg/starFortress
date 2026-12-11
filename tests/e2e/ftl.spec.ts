import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("spooling the FTL drive from the helm withdraws from the engagement", async ({ page }) => {
  await page.goto("/?scenario=e2e-ftl&seed=1");
  await startCampaign(page);

  const helm = page.getByRole("region", { name: "Helm" });
  const progress = helm.getByTestId("ftl-progress");
  await expect(progress).toHaveText("FTL READY");

  // A guarded switch: the cover must be lifted before the spool can start.
  const spool = helm.getByRole("button", { name: "SPOOL FTL", exact: true });
  await expect(spool).toBeDisabled();
  await helm.getByRole("button", { name: "Lift FTL cover" }).click();
  await spool.click();

  await expect(progress).toHaveText(/^FTL SPOOLING \d+% · \d+s$/);
  await expect(helm.getByRole("button", { name: "CANCEL FTL", exact: true })).toBeVisible();
  await expect(page.getByTestId("transcript")).toContainText("Spooling the FTL drive, Captain.");

  const end = page.getByRole("dialog", { name: "Withdrawn" });
  await expect(end).toBeVisible({ timeout: 20_000 });
  await expect(end).toContainText("FTL jump");
  await expect(end.getByTestId("score-breakdown")).toContainText("Withdrawn");
  await expect(end.getByTestId("score-rating")).toHaveText("No rating");
  await expect(page.getByTestId("transcript")).toContainText("Jumping now, Captain.");

  // The campaign moves on through the refit, as after a victory.
  await end.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
});
