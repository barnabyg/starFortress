import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("assigning the launchers fires missiles that fly on the plot, and Tactical calls the launch", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigate&seed=1");
  await startCampaign(page);

  await expect(page.getByTestId("launchers-status")).toHaveText("HOLD");
  await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 16");
  await page.getByRole("tab", { name: "Launchers ×2" }).click();
  const assign = page.getByRole("button", { name: "Assign launchers to selected contact" });
  await expect(assign).toBeDisabled();

  await page.getByRole("button", { name: /^Select .* t-frigate-1$/ }).click();
  await assign.click();

  await expect(page.getByTestId("launchers-target")).toHaveText(
    /^TGT (FRIGATE|UNKNOWN) T-FRIGATE-1 · HIT \d+%$/,
  );
  await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 14", { timeout: 10_000 });
  await expect(page.getByTestId("tactical-plot").getByTestId("own-missile").first()).toBeVisible();
  await expect(page.getByTestId("transcript")).toContainText("Missiles away", { timeout: 20_000 });

  await page.getByRole("button", { name: "Clear launchers target" }).click();
  await expect(page.getByTestId("launchers-status")).toHaveText("HOLD");
});
