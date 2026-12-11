import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";

test("selecting a contact and assigning a manual rail battery draws its line and opens fire", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigate&seed=1");
  await startCampaign(page);

  await page.getByRole("tab", { name: "Rail fwd ×2" }).click();
  const fore = page.locator('[data-weapon="railFore"]');
  // Manual is the default: the battery holds fire until assigned.
  await expect(fore.getByRole("button", { name: "Rail fwd mode Manual" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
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

  // Rails start on manual; the player switches both batteries to auto.
  for (const [id, name] of [
    ["railFore", "Rail fwd ×2"],
    ["railAft", "Rail aft ×2"],
  ] as const) {
    await page.getByRole("tab", { name }).click();
    const auto = page.locator(`[data-weapon="${id}"] .rule[data-mode="auto"]`);
    await expect(auto).toHaveAttribute("aria-pressed", "false");
    await auto.click();
    await expect(auto).toHaveAttribute("aria-pressed", "true");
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

test("Assign all points every rail battery that bears, and the launchers, at the selected contact", async ({
  page,
}) => {
  await page.goto("/?scenario=e2e-frigates&seed=1");
  await startCampaign(page);
  // Either battery's controls carry Assign all.
  await page.getByRole("tab", { name: "Rail fwd ×2" }).click();

  const assignAll = page.getByRole("button", {
    name: "Assign all rails and launchers to selected contact",
  });
  await expect(assignAll).toBeDisabled();
  await page.getByRole("button", { name: /^Select .* t-frigates-2$/ }).click();
  await assignAll.click();

  for (const id of ["railFore", "railAft"]) {
    await expect(page.getByTestId(`${id}-target`)).toHaveText(/^TGT \S+ T-FRIGATES-2 · /);
    // A player's assignment: no AUTO prefix.
    await expect(page.getByTestId(`${id}-status`)).not.toHaveText(/AUTO/);
  }
  await expect(page.getByTestId("launchers-target")).toHaveText(/^TGT \S+ T-FRIGATES-2 · /);
  // On manual (the default), Clear stands the battery down.
  await page.getByRole("button", { name: "Clear Rail fwd target" }).click();
  await expect(page.getByTestId("railFore-status")).toHaveText("HOLD");
});
