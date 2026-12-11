import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("a lost engagement shows the defeat screen, and retry restarts it", async ({ page }) => {
  await page.goto("/?scenario=e2e-defeat&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  // Missiles not yet identified show under a separate UNKNOWN label.
  await expect(plot.getByTestId("wave-label").filter({ hasText: "SALVO" })).toContainText(
    /SALVO ×\d+ · 09\d° · TTI 00:0\d/,
  );
  await expect(page.getByTestId("pd-status")).toHaveText("NO AMMO");

  const end = page.getByRole("dialog", { name: "Defeat" });
  await expect(end).toBeVisible({ timeout: 15_000 });
  await expect(end).toContainText("Hull integrity lost");
  await expect(end.getByTestId("stat-damage")).toHaveText("20");
  await expect(end.getByTestId("stat-kills")).toHaveText("0");
  await expect(page.getByTestId("hull-integrity")).toHaveText("0%");

  await end.getByRole("button", { name: "Retry" }).click();

  await expect(end).toBeHidden();
  await expect(page.getByTestId("hull-integrity")).toHaveText("100%");
  await expect(page.getByTestId("engagement-clock")).toHaveText(/^00:0[0-4]$/);
  await expect(plot.getByTestId("contact")).not.toHaveCount(0);
});

test("PD rule buttons switch the auto rule", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  const status = page.getByTestId("pd-status");
  await expect(status).toHaveText("AUTO · MISSILES 1ST");
  await page.getByRole("tab", { name: "PD cannons" }).click();
  await page.getByRole("button", { name: "PD rule Nearest" }).click();
  await expect(status).toHaveText("AUTO · NEAREST");
  await expect(page.getByRole("button", { name: "PD rule Nearest" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
