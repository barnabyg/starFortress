import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test("a battleship's jump plays the capital-arrival scene, then her main-gun charge shows on the plot", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-battleship&seed=1&holdCutscenes=1");
  await startCampaign(page);

  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });
  await expect(scene).toHaveAttribute("data-shot", "capitalArrival");
  await expect(scene.getByTestId("cutscene-caption")).toContainText("GRAV WAKE · BRG 090");
  await expect(scene.getByTestId("cutscene-subtitle")).toContainText("battleship");
  await page.keyboard.press("Space");
  await expect(scene).toBeHidden();

  const charge = page.getByTestId("tactical-plot").getByTestId("main-gun-charge");
  await expect(charge).toHaveCount(1, { timeout: 15_000 });
  await expect(charge).toHaveAttribute("data-arc", "starboard");
  await expect(charge.getByTestId("main-gun-label")).toHaveText(/^MAIN GUN → STBD · \d+ s$/);
});
