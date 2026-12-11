import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("assigning the launchers fires missiles that fly on the plot, and Tactical calls the launch", async ({
  page,
}) => {
  // Drones still far off: nothing fires at us yet, so the launch call isn't crowded out.
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  await expect(page.getByTestId("launchers-status")).toHaveText("HOLD");
  await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 8");
  await page.getByRole("tab", { name: "Launchers ×2" }).click();
  const assign = page.getByRole("button", { name: "Assign launchers to selected contact" });
  await expect(assign).toBeDisabled();

  // The drones fly in a tight group, their glyphs overlapping: pick one by its own marker.
  await page.getByRole("button", { name: /^Select .* t-w1-1$/ }).dispatchEvent("click");
  await assign.click();

  await expect(page.getByTestId("launchers-target")).toHaveText(
    /^TGT (HORNET|UNKNOWN) T-W1-1 · HIT \d+%$/,
  );
  await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 6", { timeout: 10_000 });
  await expect(page.getByTestId("tactical-plot").getByTestId("own-missile").first()).toBeVisible();
  await expect(page.getByTestId("transcript")).toContainText("Missiles away", { timeout: 20_000 });

  await page.getByRole("button", { name: "Clear launchers target" }).click();
  await expect(page.getByTestId("launchers-status")).toHaveText("HOLD");
});
