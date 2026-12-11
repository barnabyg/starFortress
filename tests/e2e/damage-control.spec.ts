import { expect, test } from "./fixtures.ts";
import { startCampaign } from "./campaign.ts";
import { clock, untilClock } from "./waits.ts";

test.beforeEach(async ({ page }) => {
  await page.goto("/?scenario=e2e-fire&seed=1");
  await startCampaign(page);
  await expect(page.getByTestId("control-room")).toBeVisible();
});

test("dragging a DC team onto a burning compartment dispatches it", async ({ page }) => {
  const engineering = page.getByTestId("compartment-engineering");
  await expect(engineering).toHaveAttribute("data-state", "fire");
  await expect(engineering).toContainText("FIRE");
  await expect(page.getByTestId("crew-total")).toHaveText("480 / 480");
  await expect(page.getByTestId("dc-team-B-status")).toContainText("RESERVE");

  await page.getByTestId("dc-team-B").dragTo(engineering);

  await expect(page.getByTestId("dc-team-B-status")).toContainText("→ ENGINEERING");
});

test("venting is refused until the drive is taken off line, then puts the fire out", async ({
  page,
}) => {
  const engineering = page.getByTestId("compartment-engineering");
  await engineering.click();
  await expect(page.getByTestId("dc-selected")).toContainText("ENGINEERING");
  await expect(page.getByTestId("dc-vent-req")).toContainText("DRIVE OFFLINE ✗");

  await page.getByRole("button", { name: "Lift VENT cover" }).click();
  await page.getByRole("button", { name: "VENT", exact: true }).click();
  const refused = page.getByTestId("dc-vent-refused");
  await expect(refused).toHaveText("Take DRIVE offline first");
  await expect(page.getByTestId("transcript")).toContainText(
    "Cannot vent engineering, the drive still running, Captain.",
  );
  await expect(engineering).toHaveAttribute("data-state", "fire");

  // The reason stays while the drive runs, and only while engineering is selected.
  await untilClock(page, (await clock(page)) + 7, 15_000);
  await expect(refused).toHaveText("Take DRIVE offline first");
  await page.getByTestId("compartment-hangar").click();
  await expect(refused).toHaveText("");
  await engineering.click();
  await expect(refused).toHaveText("Take DRIVE offline first");

  // Taking the drive off line is enough: its slider can stay where it is.
  await page.getByTestId("drive-offline").click();
  await expect(page.getByTestId("dc-vent-req")).toContainText("DRIVE OFFLINE ✓");
  await expect(refused).toHaveText("");
  await page.getByRole("button", { name: "Lift VENT cover" }).click();
  await page.getByRole("button", { name: "VENT", exact: true }).click();

  await expect(engineering).toHaveAttribute("data-state", "vented");
  await expect(page.getByTestId("crew-total")).toHaveText("458 / 480");
});

test("evacuating a compartment first saves its crew from venting", async ({ page }) => {
  const engineering = page.getByTestId("compartment-engineering");
  await engineering.click();
  // Evacuate is one of the room's push buttons, not a bare browser button.
  const look = (testId: string) =>
    page.getByTestId(testId).evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.backgroundImage, s.borderColor, s.fontFamily, s.textTransform].join(" | ");
    });
  expect(await look("dc-evacuate")).toBe(await look("drive-offline"));
  await page.getByTestId("dc-evacuate").click();
  await expect(page.getByTestId("dc-evacuate")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("dc-selected")).toContainText(/ 0 crew inside · \d+ out/, {
    timeout: 15_000,
  });

  // The fire may have killed a few before they got out; venting kills none of the rest.
  const before = await page.getByTestId("dc-selected").textContent();
  const out = /\d+ out/.exec(before ?? "")?.[0] ?? "missing";
  await page.getByTestId("drive-offline").click();
  await page.getByRole("button", { name: "Lift VENT cover" }).click();
  await page.getByRole("button", { name: "VENT", exact: true }).click();

  await expect(engineering).toHaveAttribute("data-state", "vented");
  await expect(page.getByTestId("dc-selected")).toContainText(`0 crew inside · ${out} · VENTED`);
});

test("the vent and seal switches follow the selected compartment", async ({ page }) => {
  const hangar = page.getByTestId("compartment-hangar");
  const deckB = page.getByTestId("compartment-crewDeckB");
  const ventPlate = page.getByTestId("dc-vent-plate");
  const ventCover = (action: "Lift" | "Close") =>
    page.getByRole("button", { name: `${action} VENT cover` });
  const sealCover = page.getByRole("button", { name: "Lift SEAL cover" });
  const face = (text: string) => page.getByRole("button", { name: text, exact: true });

  // A cover lifted for one compartment is closed when another is selected.
  await hangar.click();
  await expect(ventPlate).toHaveText("VENT · HANGAR");
  await ventCover("Lift").click();
  await expect(ventCover("Close")).toBeVisible();
  await deckB.click();
  await expect(ventPlate).toHaveText("VENT · CREW DECK B");
  await expect(ventCover("Lift")).toBeEnabled();
  await expect(face("VENT")).toBeDisabled();

  // Vent the hangar: its switch reads VENTED, while crew deck B's stays armed.
  await hangar.click();
  await ventCover("Lift").click();
  await face("VENT").click();
  await expect(hangar).toHaveAttribute("data-state", "vented");
  await expect(face("VENTED")).toBeVisible();
  await expect(face("REPRESSURISE")).toBeVisible();

  await deckB.click();
  await expect(ventCover("Lift")).toBeEnabled();
  await expect(face("VENT")).toBeVisible();
  await expect(face("SEAL DOORS")).toBeVisible();

  // Seal crew deck B: its switch now offers to open the doors; the hangar's still repressurises.
  await sealCover.click();
  await face("SEAL DOORS").click();
  await expect(face("OPEN DOORS")).toBeVisible();
  await expect(page.getByTestId("dc-seal-plate")).toHaveText("OPEN DOORS · CREW DECK B");
  await expect(deckB).toHaveAttribute("data-doors", "sealed");
  await expect(deckB).toContainText("SEALED");

  await hangar.click();
  await expect(face("VENTED")).toBeVisible();
  await expect(face("REPRESSURISE")).toBeVisible();
  await expect(hangar).toContainText("VENTED");

  // Repressurising the hangar re-arms its vent switch.
  await sealCover.click();
  await face("REPRESSURISE").click();
  await expect(hangar).toHaveAttribute("data-doors", "open");
  await expect(hangar).toHaveAttribute("data-state", "ok");
  await expect(face("SEAL DOORS")).toBeVisible();
  await expect(ventCover("Lift")).toBeEnabled();

  await deckB.click();
  await expect(face("OPEN DOORS")).toBeVisible();
});

test("a sealed compartment on fire shows both on the schematic", async ({ page }) => {
  const engineering = page.getByTestId("compartment-engineering");
  await engineering.click();
  await page.getByRole("button", { name: "Lift SEAL cover" }).click();
  await page.getByRole("button", { name: "SEAL DOORS", exact: true }).click();

  await expect(engineering).toHaveAttribute("data-doors", "sealed");
  await expect(engineering).toHaveAttribute("data-state", "fire");
  await expect(engineering).toContainText("FIRE");
  await expect(engineering).toContainText("SEALED");
});
