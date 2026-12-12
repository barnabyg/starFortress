import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

const bandWidth = async (band: Locator): Promise<number> =>
  Number(await band.getAttribute("stroke-width"));

test("Shift+arc key boosts that arc and its plot band thickens", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  const band = page.getByTestId("shield-band-starboard");
  await expect(band).toBeVisible();
  const before = await bandWidth(band);

  await page.keyboard.press("2");
  await expect(page.getByRole("button", { name: /^Starboard arc/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.keyboard.press("Shift+2");
  await expect(page.getByTestId("bus-value-shieldStarboard")).toHaveText("16");
  // The generator ramps up over a few seconds.
  await expect.poll(() => bandWidth(band), { timeout: 10_000 }).toBeGreaterThan(before + 2);
  await expect(page.getByTestId("shield-arc-starboard")).toContainText("80%");
});

test("Balance all is disabled while the arcs are even and evens out a boost", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  const balance = page.getByTestId("shield-balance");
  // The bow starts selected, but its power is no different from the other arcs'.
  await expect(balance).toBeDisabled();
  await expect(page.getByTestId("shield-offset-bow")).toHaveText("");

  await page.keyboard.press("Shift+1");
  await expect(page.getByTestId("shield-offset-bow")).toHaveText("+6");
  await expect(page.getByTestId("shield-offset-port")).toHaveText("−2");
  await expect(balance).toBeEnabled();

  await balance.click();
  await expect(page.getByTestId("bus-value-shieldBow")).toHaveText("10");
  await expect(page.getByTestId("shield-offset-bow")).toHaveText("");
  await expect(balance).toBeDisabled();
});
