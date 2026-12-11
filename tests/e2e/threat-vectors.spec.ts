import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("moving contacts show a threat vector along their velocity", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  const plot = page.getByTestId("tactical-plot");
  const vectors = plot.getByTestId("threat-vector");
  await expect(vectors).toHaveCount(4);
  // Drones from due east fly west: each vector points from the contact towards the ship.
  for (const vector of await vectors.all()) {
    await expect(vector).not.toHaveAttribute("display", "none");
    const x2 = Number(await vector.getAttribute("x2"));
    expect(x2).toBeLessThan(-10);
  }
});
