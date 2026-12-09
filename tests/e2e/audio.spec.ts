import { expect, test } from "./fixtures.ts";
import { watchAudioContexts } from "./audioContexts.ts";
import { startCampaign } from "./campaign.ts";
import { clock, untilClock } from "./waits.ts";

test("volume settings persist between visits", async ({ page }) => {
  await page.goto("/?scenario=e2e-drones&seed=1");
  const ambience = page.getByRole("slider", { name: "Ambience volume" });
  const voice = page.getByRole("slider", { name: "Voice volume" });

  await ambience.fill("20");
  await voice.fill("0");
  await page.reload();

  await expect(ambience).toHaveValue("20");
  await expect(voice).toHaveValue("0");
  await expect(page.getByRole("slider", { name: "Effects volume" })).toHaveValue("70");
});

test("the battle runs with sound and controls without audio errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?scenario=e2e-drones&seed=1");
  await startCampaign(page);

  // Drones close and PD engages; then a guarded switch is used.
  await page.getByRole("button", { name: "Lift SCRAM cover" }).click();
  await page.getByRole("button", { name: "SCRAM", exact: true }).click();
  await expect(page.getByTestId("reactor-status")).toHaveText("SCRAM");
  // Let the battle run on for a while (sounds keep playing) before checking for errors.
  await untilClock(page, (await clock(page)) + 1.5);

  expect(errors).toEqual([]);
});

test("sound is suspended between battles and returns when the next one begins", async ({
  page,
}) => {
  const states = await watchAudioContexts(page);
  await page.goto("/?scenario=e2e-quick-win&seed=1");
  await page.getByRole("button", { name: "Start campaign" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 01" })).toBeVisible();
  await expect.poll(states).toEqual(["suspended"]);

  await page.getByRole("button", { name: "Begin engagement" }).click();
  await expect.poll(states).toEqual(["running"]);

  const end = page.getByRole("dialog", { name: "Victory" });
  await expect(end).toBeVisible({ timeout: 30_000 });
  await expect.poll(states).toEqual(["suspended"]);

  await end.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Refit" })).toBeVisible();
  await page.getByRole("button", { name: "Proceed to Engagement 02" }).click();
  await expect(page.getByRole("heading", { name: "Engagement 02" })).toBeVisible();
  await expect.poll(states).toEqual(["suspended"]);

  await page.getByRole("button", { name: "Begin engagement" }).click();
  await expect.poll(states).toEqual(["running"]);
});
