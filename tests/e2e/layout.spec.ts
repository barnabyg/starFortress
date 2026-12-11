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

/**
 * Smallest rendered height of SVG text (the tactical plot, the DC schematic), CSS pixels. SVG
 * drawings scale to fit, so their text is judged by the height it is drawn at, not its font size.
 */
const MIN_SVG_TEXT_PX = 9;

/** Visible SVG text inside `scope` drawn shorter than `min` CSS pixels. */
function smallSvgText(page: Page, scope: string, min: number): Promise<string[]> {
  return page.locator(scope).evaluate((root, least) => {
    const found: string[] = [];
    for (const text of root.querySelectorAll<SVGTextElement>("svg text")) {
      if (text.textContent.trim() === "" || text.getClientRects().length === 0) continue;
      const style = getComputedStyle(text);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const { height } = text.getBoundingClientRect();
      if (height > 0 && height < least) {
        found.push(`${text.textContent.trim().slice(0, 24)} (${height.toFixed(1)}px)`);
      }
    }
    return found;
  }, min);
}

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

/*
 * At 1280×720 every SVG label in the room must be legible. At 1024×768 only the plot's: the
 * damage-control schematic is drawn under 80 px tall there, too small for labels at this size.
 */
for (const { width, height, scope } of [
  { width: 1280, height: 720, scope: ".room" },
  { width: 1024, height: 768, scope: ".tactical-plot" },
]) {
  test(`at ${String(width)}x${String(height)} no SVG text in ${scope} is drawn too small`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?scenario=e2e-fire&seed=1");
    await startCampaign(page);
    await untilClock(page, 3);
    await page.getByTestId("compartment-engineering").click();
    expect(await smallSvgText(page, scope, MIN_SVG_TEXT_PX)).toEqual([]);
  });
}
