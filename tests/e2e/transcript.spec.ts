import { expect, test } from "@playwright/test";
import { startCampaign } from "./campaign.ts";

test("the transcript ticker shows the last three lines, colour-coded by officer", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-comms&seed=1");
  await startCampaign(page);

  const lines = page.getByTestId("transcript").getByTestId("transcript-line");
  await expect(lines.first()).toHaveText(
    /^TAC\s*Unknown contacts to starboard, small signature, Captain\.$/,
  );
  await expect(page.getByTestId("speaking")).toBeVisible();

  await expect(lines).toHaveCount(3, { timeout: 20_000 });
  await expect(lines.filter({ hasText: /^DC/ }).first()).toHaveAttribute(
    "data-speaker",
    "damageControl",
  );

  const colours = await lines.evaluateAll((els) =>
    els.map((el) => ({
      speaker: (el as HTMLElement).dataset.speaker,
      colour: getComputedStyle(el.querySelector(".spk") ?? el).color,
    })),
  );
  const colourOf = (speaker: string): string | undefined =>
    colours.find((c) => c.speaker === speaker)?.colour;
  expect(colourOf("damageControl")).toBeDefined();
  expect(colourOf("damageControl")).not.toBe(colourOf("tactical") ?? "none");
});
