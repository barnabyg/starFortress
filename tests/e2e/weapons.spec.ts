import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("the weapons panel scrolls to the PD cannons card in a short window", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/?scenario=e2e-frigate&seed=1");
  await startCampaign(page);

  const panel = page.locator('[data-panel="weapons"]');
  await expect(panel).toHaveCSS("overflow-y", "auto");

  const pdRule = page.getByRole("button", { name: "PD rule Nearest" });
  await pdRule.scrollIntoViewIfNeeded();
  await expect(pdRule).toBeInViewport();
  await pdRule.click();
  await expect(pdRule).toHaveAttribute("aria-pressed", "true");
});
