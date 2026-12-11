import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";
import { untilClock } from "./waits.ts";

const sizes = [
  { width: 1024, height: 768, minPlotWidth: 260, minSchematicHeight: 30 },
  { width: 1280, height: 720, minPlotWidth: 450, minSchematicHeight: 80 },
  { width: 1920, height: 1080, minPlotWidth: 900, minSchematicHeight: 120 },
];

/** Panels whose content overflows them, either way, or that reach past the window. */
function overflowingPanels(page: Page): Promise<string[]> {
  return page.locator(".room .panel").evaluateAll((panels) =>
    panels.flatMap((p) => {
      const name = p.getAttribute("class") ?? "";
      const problems: string[] = [];
      if (p.scrollWidth > p.clientWidth + 1) {
        problems.push(`${name}: wide ${String(p.scrollWidth)} > ${String(p.clientWidth)}`);
      }
      if (p.scrollHeight > p.clientHeight + 1) {
        problems.push(`${name}: tall ${String(p.scrollHeight)} > ${String(p.clientHeight)}`);
      }
      const box = p.getBoundingClientRect();
      if (box.bottom > window.innerHeight + 1 || box.right > window.innerWidth + 1) {
        problems.push(`${name}: off screen`);
      }
      return problems;
    }),
  );
}

/** Smallest text the control room may show at 1280×720 (CSS pixels). */
const MIN_FONT_PX = 11;

for (const { width, height, minPlotWidth, minSchematicHeight } of sizes) {
  test(`at ${String(width)}x${String(height)} the centre panels get room and no panel overflows`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?scenario=e2e-frigate&seed=1");
    await startCampaign(page);
    await untilClock(page, 1);

    const plot = await page.locator(".tactical-plot .plot-screen").boundingBox();
    const schematic = await page.locator(".dc-panel .dc-screen").boundingBox();
    expect(plot?.width).toBeGreaterThanOrEqual(minPlotWidth);
    expect(schematic?.height).toBeGreaterThanOrEqual(minSchematicHeight);

    // The weapons panel's detail area changes with the selected group: check each one.
    for (const group of await page.getByRole("tab").all()) {
      await group.click();
      expect(await overflowingPanels(page), (await group.textContent()) ?? "").toEqual([]);
    }
  });
}

test("at 1280x720 no visible text in the control room is smaller than the minimum", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/?scenario=e2e-fire&seed=1");
  await startCampaign(page);
  await untilClock(page, 1);
  // Show the selection-dependent text too: the DC readout and the switch plates.
  await page.getByTestId("compartment-engineering").click();

  const small = await page.locator(".room").evaluate((room, min) => {
    const found: string[] = [];
    // HTML text only: the tactical plot and DC schematic are SVG drawings scaled to fit.
    for (const el of room.querySelectorAll<HTMLElement>("*")) {
      if (!(el instanceof HTMLElement)) continue;
      const ownText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "",
      );
      if (!ownText || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden") continue;
      const size = parseFloat(style.fontSize);
      if (size < min) {
        found.push(`${el.textContent.trim().slice(0, 24)} (${String(size)}px)`);
      }
    }
    return found;
  }, MIN_FONT_PX);
  expect(small).toEqual([]);
});
