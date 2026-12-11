import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("a magazine fire shows its cook-off countdown, and flooding it stops the countdown", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-magazine-fire&seed=1");
  await startCampaign(page);

  const magazine = page.getByTestId("compartment-magazine");
  await expect(magazine).toHaveAttribute("data-state", "fire");
  await expect(magazine).toContainText(/COOK-OFF \d+s/);
  await expect(page.getByTestId("transcript")).toContainText(
    "Magazine cook-off in forty seconds, Captain.",
  );

  await magazine.click();
  await expect(page.getByTestId("dc-flood-plate")).toHaveText("FLOOD · MAGAZINE");
  await page.getByRole("button", { name: "Lift FLOOD cover" }).click();
  await page.getByRole("button", { name: "FLOOD", exact: true }).click();

  await expect(magazine).toHaveAttribute("data-state", "flooded");
  await expect(magazine).toContainText("FLOODED");
  await expect(magazine).not.toContainText("COOK-OFF");
  await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 4");
  await expect(page.getByTestId("dc-seal-plate")).toHaveText("CLEAR GAS · MAGAZINE");
});

test("an unchecked magazine fire plays the interior scene, then the ship is lost", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-magazine-detonation&seed=1&holdCutscenes=1");
  await startCampaign(page);

  await expect(page.getByTestId("compartment-magazine")).toContainText(/COOK-OFF [1-4]s/);
  const scene = page.getByRole("dialog", { name: "Cut-scene" });
  await expect(scene).toBeVisible({ timeout: 10_000 });
  await expect(scene).toHaveAttribute("data-shot", "hullHit");
  await expect(scene.getByTestId("cutscene-caption")).toContainText("INT CAM · MAGAZINE");
  // The end screen waits for the scene.
  await expect(page.getByRole("dialog", { name: "Defeat" })).toBeHidden();

  await page.keyboard.press("Space");
  const end = page.getByRole("dialog", { name: "Defeat" });
  await expect(end).toBeVisible();
  await expect(end).toContainText("Missile magazine detonated");
});
