import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("destroyers and their torpedoes show on the plot, and Tactical calls the run and the launch", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-destroyer&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  const transcript = page.getByTestId("transcript");
  await expect(plot.locator(".contact-destroyer").first()).toBeVisible({ timeout: 15_000 });
  await expect(transcript).toContainText(/starboard quarter starting an attack run, Captain\./, {
    timeout: 15_000,
  });
  await expect(transcript).toContainText(
    "Enemy destroyer off the starboard quarter launching torpedoes, Captain.",
    { timeout: 20_000 },
  );
  await expect(plot.locator(".contact-torpedo").first()).toBeVisible({ timeout: 10_000 });
});
