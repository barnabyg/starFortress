import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("weakly sensed contacts show as unknowns, then take their type glyph once identified", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-sensors&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.getByTestId("unknown-glyph")).toHaveCount(2);
  await expect(plot.getByTestId("wave-label")).toHaveText(/UNKNOWN SMALL ×2 · 1[78]\d° · \d+ km/);

  // The two drones are identified at slightly different moments, so wait for both to be
  // identified before checking the merged label.
  await expect(plot.getByTestId("unknown-glyph")).toHaveCount(0, { timeout: 30_000 });
  await expect(plot.getByTestId("wave-label")).toHaveText(/HORNET ×2 · 1[78]\d° · \d+ km/);
});

test("the sensor mode control and the S key switch sensors active and back, and Tactical says so", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-sensors&seed=1");
  await startCampaign(page);

  const control = page.getByRole("button", { name: /Sensors (passive|active)/ });
  const range = page.getByTestId("sensor-range");
  const transcript = page.getByTestId("transcript");
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await expect(range).not.toHaveText("");
  const passiveRange = Number.parseInt((await range.textContent()) ?? "", 10);

  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "true");
  await expect(control).toHaveText(/active/i);
  await expect(transcript).toContainText("Sensors going active, Captain.");
  await expect
    .poll(async () => Number.parseInt((await range.textContent()) ?? "", 10))
    .toBeGreaterThan(passiveRange);

  await page.keyboard.press("s");
  await expect(control).toHaveAttribute("aria-pressed", "false");
  await expect(transcript).toContainText("Sensors back to passive, Captain.");
});

test("a jammer is called, has its own label, and its phantoms are marked false", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-jammer&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  await expect(page.getByTestId("transcript")).toContainText("Jamming to starboard, Captain.");
  await expect(plot.getByTestId("wave-label").filter({ hasText: /^JAMMER ×1/ })).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(plot.getByTestId("false-glyph").first()).toBeVisible({ timeout: 30_000 });
  await expect(plot.getByTestId("wave-label").filter({ hasText: /^FALSE ×/ })).not.toHaveCount(0);
});
