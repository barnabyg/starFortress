import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("selecting a contact and assigning a manual rail battery draws its line and opens fire", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigate&seed=1");
  await startCampaign(page);

  const fore = page.locator('[data-weapon="railFore"]');
  // Auto (the default) picks the frigate up; switched to manual, the battery keeps it until cleared.
  await expect(page.getByTestId("railFore-target")).toHaveText(/^TGT .* T-FRIGATE-1/);
  await fore.getByRole("button", { name: "Rail fwd mode Manual" }).click();
  await expect(fore.getByRole("button", { name: "Rail fwd mode Manual" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByTestId("railFore-target")).toHaveText(/^TGT .* T-FRIGATE-1/);
  await fore.getByRole("button", { name: "Clear Rail fwd target" }).click();
  await expect(page.getByTestId("railFore-status")).toHaveText("HOLD");
  await expect(page.getByTestId("railFore-target")).toHaveText("NO TARGET");
  await expect(
    fore.getByRole("button", { name: "Assign Rail fwd to selected contact" }),
  ).toBeDisabled();

  await page.getByRole("button", { name: /^Select .* t-frigate-1$/ }).click();
  await fore.getByRole("button", { name: "Assign Rail fwd to selected contact" }).click();

  const plot = page.getByTestId("tactical-plot");
  await expect(plot.locator('[data-testid="rail-line"][data-battery="railFore"]')).toHaveCount(1);
  await expect(page.getByTestId("railFore-target")).toHaveText(
    /^TGT (FRIGATE|UNKNOWN) T-FRIGATE-1 · HIT \d+%$/,
  );
  await expect(page.getByTestId("railFore-status")).toHaveText("FIRING", { timeout: 10_000 });
  await expect(page.getByTestId("railFore-slugs")).not.toHaveText("SLUGS 400");

  await fore.getByRole("button", { name: "Clear Rail fwd target" }).click();
  await expect(plot.getByTestId("rail-line")).toHaveCount(0);
  await expect(page.getByTestId("railFore-status")).toHaveText("HOLD");
});

test("auto rail batteries split two frigates and kill both with no assignments", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/?scenario=e2e-frigates&seed=1");
  await startCampaign(page);

  for (const id of ["railFore", "railAft"]) {
    await expect(page.locator(`[data-weapon="${id}"] .rule[data-mode="auto"]`)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  }
  const foreTarget = page.getByTestId("railFore-target");
  const aftTarget = page.getByTestId("railAft-target");
  await expect(foreTarget).toHaveText(/^TGT \S+ T-FRIGATES-\d/);
  await expect(aftTarget).toHaveText(/^TGT \S+ T-FRIGATES-\d/);
  const fore = /T-FRIGATES-\d/.exec((await foreTarget.textContent()) ?? "")?.[0];
  await expect(aftTarget).not.toContainText(fore ?? "none");
  await expect(page.getByTestId("railFore-status")).toHaveText(/^AUTO · /);
  await expect(page.getByTestId("railFore-status")).toHaveText("AUTO · FIRING", {
    timeout: 15_000,
  });

  await expect(page.getByRole("dialog", { name: "Victory" })).toBeVisible({ timeout: 75_000 });
});

test("Assign all points every rail battery that bears at the selected contact", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigates&seed=1");
  await startCampaign(page);

  const assignAll = page.getByRole("button", {
    name: "Assign all rail batteries to selected contact",
  });
  await expect(assignAll).toBeDisabled();
  await page.getByRole("button", { name: /^Select .* t-frigates-2$/ }).click();
  await assignAll.click();

  for (const id of ["railFore", "railAft"]) {
    await expect(page.getByTestId(`${id}-target`)).toHaveText(/^TGT \S+ T-FRIGATES-2 · /);
    // A player's assignment, not auto's pick: no AUTO prefix, and Clear hands back to auto.
    await expect(page.getByTestId(`${id}-status`)).not.toHaveText(/AUTO/);
  }
  await page.getByRole("button", { name: "Clear Rail fwd target" }).click();
  await expect(page.getByTestId("railFore-status")).toHaveText(/^AUTO · /);
});
