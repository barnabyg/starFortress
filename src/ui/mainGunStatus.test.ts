import { describe, expect, it } from "vitest";
import { createEngagement, polar, type Snapshot } from "../engine/index.ts";
import { mainGunWarnings } from "./mainGunStatus.ts";

const base = createEngagement({ id: "quiet", name: "Quiet", waves: [] }, 1).snapshot();

function withBattleship(heading: number, charge?: { chargeStartedAt: number; firesAt: number }) {
  const snapshot: Snapshot = {
    ...base,
    time: 20,
    ship: { position: { x: 0, y: 0 }, heading },
    contacts: [
      {
        id: "b-1",
        kind: "battleship",
        identified: true,
        sizeClass: "capital",
        waveId: "b",
        position: polar({ x: 0, y: 0 }, 90, 25_000),
        velocity: { x: 0, y: 0 },
        detected: true,
        hull: 70,
        ...(charge ? { mainGun: charge } : {}),
      },
    ],
  };
  return snapshot;
}

describe("main-gun warnings", () => {
  it("are empty while no main gun is charging", () => {
    expect(mainGunWarnings(withBattleship(0))).toEqual([]);
  });

  it("count down to the shot and name the arc it will strike", () => {
    const [warning] = mainGunWarnings(withBattleship(0, { chargeStartedAt: 16, firesAt: 28 }));
    expect(warning).toMatchObject({
      contactId: "b-1",
      arc: "starboard",
      label: "MAIN GUN → STBD · 8 s",
    });
    expect(warning?.progress).toBeCloseTo(4 / 12, 5);
  });

  it("follow the arc we present as the ship turns", () => {
    const [warning] = mainGunWarnings(withBattleship(90, { chargeStartedAt: 16, firesAt: 28 }));
    expect(warning?.label).toBe("MAIN GUN → BOW · 8 s");
  });
});
