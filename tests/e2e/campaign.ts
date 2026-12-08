import type { Page } from "@playwright/test";

/** From the title screen, start a new campaign and begin the first engagement from its briefing. */
export async function startCampaign(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Start campaign" }).click();
  await page.getByRole("button", { name: "Begin engagement" }).click();
}
