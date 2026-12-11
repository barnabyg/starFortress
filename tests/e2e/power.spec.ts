import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

const startEngagement = async (page: Page): Promise<void> => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);
  await expect(page.getByTestId("control-room")).toBeVisible();
};

test("moving a bus slider changes the demand readout", async ({ page }) => {
  await startEngagement(page);
  const demand = page.getByTestId("bus-demand");
  // Default sliders sum to 93 PU; the idle drive draws only its 4 PU attitude reserve and the
  // idle launchers nothing.
  await expect(demand).toHaveText("86");

  await page.getByTestId("bus-slider-pd").fill("30");

  await expect(demand).toHaveText("101");
  await expect(page.getByTestId("bus-value-pd")).toHaveText("30");
});

test("lifting the guard and throwing SCRAM stops reactor output", async ({ page }) => {
  await startEngagement(page);
  const output = page.getByTestId("reactor-output");
  await expect(output).toHaveText("100%");

  const scram = page.getByRole("button", { name: "SCRAM", exact: true });
  await expect(scram).toBeDisabled();

  await page.getByRole("button", { name: "Lift SCRAM cover" }).click();
  await scram.click();

  await expect(output).toHaveText("0%");
  await expect(page.getByTestId("reactor-status")).toHaveText("SCRAM");
});
