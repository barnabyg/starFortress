import { describe, expect, it } from "vitest";
import { createEngagement, range, type Scenario } from "../engine/index.ts";
import { frameShot } from "./framing.ts";
import type { PresentationPlan } from "./plan.ts";

const drones: Scenario = {
  id: "drones",
  name: "Drones",
  waves: [
    { id: "w1", enemy: "hornet", count: 1, bearing: 90, range: 20_000, startTime: 0, spread: 0 },
  ],
};

function plan(overrides: Partial<PresentationPlan>): PresentationPlan {
  return {
    shot: "enemyDestroyed",
    display: "feed",
    priority: 1,
    entityIds: ["w1-1"],
    subjectKind: "hornet",
    focus: { x: -5_000, y: -5_000 },
    time: 0,
    caption: "",
    subtitle: { speaker: "Tactical", text: "" },
    duration: 3,
    ...overrides,
  };
}

describe("shot framing", () => {
  it("frames a live entity at its snapshot position, following it from frame to frame", () => {
    const engagement = createEngagement(drones, 1);
    engagement.advance(2);
    const first = engagement.snapshot();
    const drone = first.contacts.find((c) => c.id === "w1-1");
    if (!drone) throw new Error("drone missing");

    const framing = frameShot(plan({}), first, 0.5);
    expect(framing.subjects).toEqual([
      { id: "w1-1", kind: "hornet", position: drone.position, alive: true },
    ]);
    expect(framing.target).toMatchObject(drone.position);

    engagement.advance(2);
    const later = engagement.snapshot();
    const moved = later.contacts.find((c) => c.id === "w1-1");
    if (!moved) throw new Error("drone missing");
    expect(frameShot(plan({}), later, 0.5).target).toMatchObject(moved.position);
    expect(moved.position).not.toEqual(drone.position);
  });

  it("frames a destroyed entity where it died", () => {
    const snapshot = createEngagement({ ...drones, waves: [] }, 1).snapshot();
    const framing = frameShot(
      plan({
        shot: "pdIntercept",
        entityIds: ["s1-1"],
        subjectKind: "missile",
        focus: { x: 0, y: 40 },
      }),
      snapshot,
      0,
    );
    expect(framing.subjects).toEqual([
      { id: "s1-1", kind: "missile", position: { x: 0, y: 40 }, alive: false },
    ]);
    expect(framing.target).toMatchObject({ x: 0, y: 40 });
  });

  it("keeps the camera off the subject, close enough to see it", () => {
    const snapshot = createEngagement({ ...drones, waves: [] }, 1).snapshot();
    for (const shot of ["pdIntercept", "enemyDestroyed"] as const) {
      for (const t of [0, 0.5, 1]) {
        const framing = frameShot(plan({ shot, focus: { x: 300, y: 2_000 } }), snapshot, t);
        const distance = range(framing.camera, framing.target);
        expect(distance).toBeGreaterThan(20);
        expect(distance).toBeLessThan(2_000);
      }
    }
  });

  it("frames a big ship close enough to fill much of the frame", () => {
    const snapshot = createEngagement({ ...drones, waves: [] }, 1).snapshot();
    const cases = [
      { shot: "capitalArrival", subjectKind: "battleship", size: 600 },
      { shot: "capitalArrival", subjectKind: "carrier", size: 560 },
      { shot: "enemyDestroyed", subjectKind: "carrier", size: 560 },
      { shot: "enemyDestroyed", subjectKind: "cruiser", size: 300 },
    ] as const;
    for (const { shot, subjectKind, size } of cases) {
      for (const t of [0, 0.5, 1]) {
        const framing = frameShot(
          plan({ shot, subjectKind, focus: { x: 20_000, y: 5_000 } }),
          snapshot,
          t,
        );
        const { camera, target } = framing;
        const distance = Math.hypot(camera.x - target.x, camera.y - target.y, camera.z - target.z);
        // The hull's length over the camera distance: ~0.5 spans about half the frame width.
        expect(size / distance, `${shot} at ${String(t)}`).toBeGreaterThan(0.45);
      }
    }
  });
});
