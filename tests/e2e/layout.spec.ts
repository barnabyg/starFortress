import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

const sizes = [
  { width: 1024, height: 768, minPlotWidth: 260, minSchematicHeight: 30 },
  { width: 1280, height: 720, minPlotWidth: 450, minSchematicHeight: 80 },
  { width: 1920, height: 1080, minPlotWidth: 900, minSchematicHeight: 120 },
];

for (const { width, height, minPlotWidth, minSchematicHeight } of sizes) {
  test(`at ${String(width)}x${String(height)} the centre panels get room and no panel overflows sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?scenario=e2e-frigate&seed=1");
    await startCampaign(page);

    const plot = await page.locator(".tactical-plot .plot-screen").boundingBox();
    const schematic = await page.locator(".dc-panel .dc-screen").boundingBox();
    expect(plot?.width).toBeGreaterThanOrEqual(minPlotWidth);
    expect(schematic?.height).toBeGreaterThanOrEqual(minSchematicHeight);

    const overflowing = await page
      .locator(".panel")
      .evaluateAll((panels) =>
        panels
          .filter((p) => p.scrollWidth > p.clientWidth + 1)
          .map(
            (p) =>
              `${p.getAttribute("class") ?? ""}: ${String(p.scrollWidth)} > ${String(p.clientWidth)}`,
          ),
      );
    expect(overflowing).toEqual([]);
  });
}
