import { expect, test } from "@playwright/test";

test("weakly sensed contacts show as unknowns, then take their type glyph once identified", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-sensors&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.getByTestId("unknown-glyph")).toHaveCount(2);
  await expect(plot.getByTestId("wave-label")).toHaveText(/UNKNOWN SMALL ×2 · 1[78]\d° · \d+ km/);

  // Wait for both to be identified first: while only one is, the wave has two labels.
  await expect(plot.getByTestId("unknown-glyph")).toHaveCount(0, { timeout: 20_000 });
  await expect(plot.getByTestId("wave-label")).toHaveText(/HORNET ×2 · 1[78]\d° · \d+ km/);
});
