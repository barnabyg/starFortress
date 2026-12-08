import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test("selecting a contact and assigning a rail battery draws its line and opens fire", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigate&seed=1");
  await startCampaign(page);

  const fore = page.locator('[data-weapon="railFore"]');
  await expect(page.getByTestId("railFore-status")).toHaveText("HOLD");
  await expect(page.getByTestId("railFore-target")).toHaveText("NO TARGET");
  await expect(
    fore.getByRole("button", { name: "Assign Rail fwd to selected contact" }),
  ).toBeDisabled();

  await page.getByRole("button", { name: /^Select .* t-frigate-1$/ }).click();
  await fore.getByRole("button", { name: "Assign Rail fwd to selected contact" }).click();

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.locator('[data-testid="rail-line"][data-battery="railFore"]')).toHaveCount(1);
  await expect(page.getByTestId("railFore-target")).toHaveText(
    /^TGT (FRIGATE|UNKNOWN) T-FRIGATE-1 · HIT \d+%$/,
  );
  await expect(page.getByTestId("railFore-status")).toHaveText("FIRING", { timeout: 10_000 });
  await expect(page.getByTestId("railFore-slugs")).not.toHaveText("SLUGS 400");

  await fore.getByRole("button", { name: "Clear Rail fwd target" }).click();
  await expect(plot.getByTestId("rail-line")).toHaveCount(0);
  await expect(page.getByTestId("railFore-status")).toHaveText("HOLD");
});
