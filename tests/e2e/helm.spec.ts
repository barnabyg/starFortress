import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test("rotating the bow onto a beaming cruiser lets the lance kill it", async ({ page }) => {
  await page.goto("/?scenario=e2e-cruiser&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.getByTestId("enemy-beam")).toHaveCount(1, { timeout: 10_000 });
  await page.getByTestId("shield-arc-starboard").click();
  await expect(page.getByTestId("shield-status")).toContainText("BEAM", { timeout: 10_000 });

  await page.getByRole("button", { name: /^Select .* t-cruiser-1$/ }).click();
  const lance = page.locator('[data-weapon="lance"]');
  await lance.getByRole("button", { name: "Assign lance to selected contact" }).click();
  await expect(page.getByTestId("lance-status")).toHaveText("NOT ON TARGET");
  await expect(page.getByTestId("lance-axis")).toHaveText(/^OFF-AXIS 6\d°$/);

  // Drive offline: the order is held.
  await page.getByTestId("drive-offline").click();
  await expect(page.getByTestId("drive-status")).toHaveText("DRIVE OFFLINE");
  await page.getByRole("button", { name: "Bow to selected contact" }).click();
  await expect(plot.getByTestId("rotation-label")).toHaveText(
    /^ROTATE → 06\d° · HELD \(DRIVE OFF\)$/,
  );
  await expect(page.getByTestId("helm-readout")).toHaveText(/^HDG 000° → 06\d° · THRUST 0%$/);

  await page.getByTestId("drive-offline").click();
  await expect(page.getByTestId("drive-status")).toHaveText("DRIVE ONLINE");
  await expect(page.getByRole("dialog", { name: "Victory" })).toBeVisible({ timeout: 20_000 });
});
