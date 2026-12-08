import { expect, test } from "@playwright/test";

test("starting the campaign shows a running engagement with contacts on the plot", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await expect(page.getByRole("heading", { name: "Star Fortress" })).toBeVisible();

  await page.getByRole("button", { name: "Start campaign" }).click();

  const clock = page.getByTestId("engagement-clock");
  await expect(clock).toBeVisible();
  const firstReading = await clock.textContent();
  await expect(clock).not.toHaveText(firstReading ?? "");

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.getByTestId("contact")).toHaveCount(4);
  await expect(plot.getByTestId("ship")).toBeVisible();
  await expect(plot.getByTestId("range-ring")).not.toHaveCount(0);
  // Wait for every drone to be identified first: until then the wave has an unknown label.
  await expect(plot.getByTestId("unknown-glyph")).toHaveCount(0, { timeout: 20_000 });
  await expect(plot.getByTestId("wave-label")).toContainText(/HORNET ×4 · 0[89]\d° · \d+ km/);

  await expect(page.getByTestId("alert-condition")).toHaveText(/CONDITION (YELLOW|RED)/);
});

test("drone contacts close on the ship", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();

  // While contacts are being identified the wave can show as two labels; every one closes.
  const label = page.getByTestId("wave-label").first();
  await expect(label).toBeVisible();
  const rangeKm = async (): Promise<number> =>
    Number(/(\d+) km/.exec((await label.textContent()) ?? "")?.[1]);
  const before = await rangeKm();
  await expect.poll(rangeKm, { timeout: 10_000 }).toBeLessThan(before);
});
