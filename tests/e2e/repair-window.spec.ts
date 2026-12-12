import { startCampaign } from "./campaign.ts";
import { expect, test } from "./fixtures.ts";

test("after the last kill the area is secured, the clock counts to the jump, and End now ends it as a victory", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-repair-window&seed=1");
  await startCampaign(page);

  const banner = page.getByRole("status", { name: "Area secured" });
  await expect(banner).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("repair-window-left")).toHaveText(/^00:(4[0-5]|3\d)$/);
  // The engagement is not over yet: no end screen while damage control works on.
  await expect(page.getByRole("dialog", { name: "Victory" })).toHaveCount(0);

  await banner.getByRole("button", { name: "End now" }).click();
  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible();
  await expect(end.getByTestId("score-total")).toHaveText(/^\d+$/);
});
