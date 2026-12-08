import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  await expect(page.getByTestId("control-room")).toBeVisible();
});

test("heat rises with radiators retracted and the toggle extends them", async ({ page }) => {
  const readout = page.getByTestId("heat-readout");
  await expect(readout).toContainText("RISING");
  await expect(page.getByTestId("radiator-status")).toHaveText("RADIATORS RETRACTED");

  await page.getByRole("button", { name: "Extend radiators" }).click();

  await expect(page.getByTestId("radiator-status")).toHaveText("RADIATORS EXTENDED");
  await expect(page.getByRole("button", { name: "Retract radiators" })).toBeVisible();
  await expect(readout).toContainText(/FALLING|STEADY/);
});

test("the guarded coolant dump empties the heat sink once", async ({ page }) => {
  const gauge = page.getByTestId("heat-gauge");
  // Retracted radiators: the sink fills at about 1 % a second.
  await expect(gauge).toHaveAttribute("aria-valuenow", /^([3-9]|\d\d+)$/);

  const dump = page.getByRole("button", { name: "COOLANT DUMP", exact: true });
  await expect(dump).toBeDisabled();
  await page.getByRole("button", { name: "Lift COOLANT DUMP cover" }).click();
  await dump.click();

  await expect(gauge).toHaveAttribute("aria-valuenow", /^[01]$/);
  await expect(page.getByRole("button", { name: "Lift COOLANT DUMP cover" })).toBeDisabled();
});
