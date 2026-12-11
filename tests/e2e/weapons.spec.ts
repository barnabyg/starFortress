import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

const sizes = [
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
];

for (const { width, height } of sizes) {
  test(`at ${String(width)}x${String(height)} every weapon group shows at once and the selected group's controls work`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?scenario=e2e-frigate&seed=1");
    await startCampaign(page);

    const groups = page.getByRole("tablist", { name: "Weapon groups" }).getByRole("tab");
    await expect(groups).toHaveText([
      /^Spinal lance/,
      /^Rail fwd ×2/,
      /^Rail aft ×2/,
      /^Launchers ×2/,
      /^PD cannons/,
    ]);
    for (const group of await groups.all()) await expect(group).toBeInViewport({ ratio: 1 });
    // One line per group: status, ammunition and target, with no controls until selected.
    await expect(page.getByTestId("railAft-status")).toBeVisible();
    await expect(page.getByTestId("railAft-slugs")).toHaveText("SLUGS 400");
    await expect(page.getByTestId("railAft-target")).toHaveText("NO TARGET");
    await expect(page.getByTestId("launchers-missiles")).toHaveText("MSL 16");
    await expect(page.getByTestId("pd-ammo")).toHaveText("RNDS 100%");

    // The lance is selected first; selecting PD shows its rule buttons in place of the lance's.
    await expect(groups.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Clear lance target" })).toBeVisible();
    const pdRule = page.getByRole("button", { name: "PD rule Nearest" });
    await expect(pdRule).toBeHidden();

    await page.getByRole("tab", { name: "PD cannons" }).click();
    await expect(page.getByRole("tab", { name: "PD cannons" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("button", { name: "Clear lance target" })).toBeHidden();
    await expect(pdRule).toBeInViewport({ ratio: 1 });
    await pdRule.click();
    await expect(pdRule).toHaveAttribute("aria-pressed", "true");
  });
}
