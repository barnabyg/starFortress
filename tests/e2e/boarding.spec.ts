import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("a docked tender's boarders show on the schematic, and flooding their compartment clears them", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-boarding&seed=1");
  await startCampaign(page);

  await expect(page.getByTestId("tactical-plot").locator(".contact-tender").first()).toBeVisible({
    timeout: 15_000,
  });
  const transcript = page.getByTestId("transcript");
  await expect(transcript).toContainText("Boarders in engineering, Captain.", { timeout: 30_000 });
  const engineering = page.getByTestId("compartment-engineering");
  await expect(engineering).toContainText(/BOARDERS \d+/);
  await expect(engineering).toHaveClass(/boarded/);

  await engineering.click();
  await page.getByRole("button", { name: "Lift FLOOD cover" }).click();
  await page.getByRole("button", { name: "FLOOD", exact: true }).click();

  await expect(transcript).toContainText("Boarders cleared from engineering, Captain.");
  await expect(engineering).not.toContainText("BOARDERS");
  await expect(engineering).not.toHaveClass(/boarded/);
});
