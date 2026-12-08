import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/?scenario=e2e-fire&seed=1");
  await startCampaign(page);
  await expect(page.getByTestId("control-room")).toBeVisible();
});

test("dragging a DC team onto a burning compartment dispatches it", async ({ page }) => {
  const engineering = page.getByTestId("compartment-engineering");
  await expect(engineering).toHaveAttribute("data-state", "fire");
  await expect(engineering).toContainText("FIRE");
  await expect(page.getByTestId("crew-total")).toHaveText("480 / 480");
  await expect(page.getByTestId("dc-team-B-status")).toContainText("RESERVE");

  await page.getByTestId("dc-team-B").dragTo(engineering);

  await expect(page.getByTestId("dc-team-B-status")).toContainText("→ ENGINEERING");
});

test("venting is refused until the drive is taken off line, then puts the fire out", async ({
  page,
}) => {
  const engineering = page.getByTestId("compartment-engineering");
  await engineering.click();
  await expect(page.getByTestId("dc-selected")).toContainText("ENGINEERING");
  await expect(page.getByTestId("dc-vent-req")).toContainText("DRIVE OFFLINE ✗");

  await page.getByRole("button", { name: "Lift VENT cover" }).click();
  await page.getByRole("button", { name: "VENT", exact: true }).click();
  await expect(page.getByTestId("dc-vent-refused")).toHaveText("VENT REFUSED · DRIVE RUNNING");
  await expect(page.getByTestId("transcript")).toContainText(
    "Cannot vent engineering, the drive still running, Captain.",
  );
  await expect(engineering).toHaveAttribute("data-state", "fire");

  // Taking the drive off line is enough: its slider can stay where it is.
  await page.getByTestId("drive-offline").click();
  await expect(page.getByTestId("dc-vent-req")).toContainText("DRIVE OFFLINE ✓");
  await page.getByRole("button", { name: "Lift VENT cover" }).click();
  await page.getByRole("button", { name: "VENT", exact: true }).click();

  await expect(engineering).toHaveAttribute("data-state", "vented");
  await expect(page.getByTestId("crew-total")).toHaveText("458 / 480");
});
