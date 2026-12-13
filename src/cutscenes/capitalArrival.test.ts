import { describe, expect, it } from "vitest";
import {
  createEngagement,
  polar,
  type DomainEvent,
  type EnemyTypeId,
  type Snapshot,
  type Vec2,
} from "../engine/index.ts";
import { createDirector } from "./director.ts";
import { frameShot } from "./framing.ts";
import type { Cinematics } from "./settings.ts";

const where: Vec2 = polar({ x: 0, y: 0 }, 300, 30_000);

/** A snapshot with the battleship on the plot (so the shot can track it). */
const snapshot: Snapshot = (() => {
  const base = createEngagement({ id: "quiet", name: "Quiet", waves: [] }, 1).snapshot();
  return {
    ...base,
    contacts: [
      {
        id: "b-1",
        kind: "battleship",
        identified: false,
        sizeClass: "capital",
        waveId: "b",
        position: where,
        velocity: { x: 0, y: 0 },
        detected: true,
        hull: 70,
      },
    ],
  };
})();

const jumped = (time: number, kind: EnemyTypeId = "battleship"): DomainEvent => ({
  type: "jumpArrived",
  time,
  contactId: "b-1",
  kind,
  sizeClass: "capital",
  bearing: 300,
  range: 30_000,
  position: where,
});

const closeIntercept = (time: number, munitionId: string): DomainEvent => ({
  type: "munitionIntercepted",
  time,
  munitionId,
  kind: "missile",
  weapon: "pd",
  position: { x: 0, y: 40 },
  distanceFromHull: 40,
});

const director = (cinematics: Cinematics = "full") =>
  createDirector({ cinematics: () => cinematics });

describe("capital arrival cut-scene", () => {
  it("plays a battleship's jump arrival full-screen, framing the battleship", () => {
    const [plan, ...rest] = director().direct([jumped(30)], snapshot);
    expect(rest).toEqual([]);
    expect(plan).toMatchObject({
      shot: "capitalArrival",
      display: "fullScreen",
      entityIds: ["b-1"],
      subjectKind: "battleship",
      focus: where,
      subtitle: { speaker: "Tactical" },
    });
    expect(plan?.caption).toContain("BRG 300");
    expect(plan?.subtitle.text).toContain("bearing three-zero-zero");
    expect(plan?.subtitle.text).toContain("battleship");
  });

  it("plays a carrier's jump arrival full-screen too", () => {
    const [b1] = snapshot.contacts;
    if (!b1) throw new Error("no contact");
    const carrier: Snapshot = { ...snapshot, contacts: [{ ...b1, kind: "carrier" }] };
    const [plan] = director().direct([jumped(30, "carrier")], carrier);
    expect(plan).toMatchObject({
      shot: "capitalArrival",
      display: "fullScreen",
      subjectKind: "carrier",
    });
    expect(plan?.subtitle.text).toContain("carrier");
  });

  it("goes full-screen even inside the 20 s limit after a lesser full-screen scene", () => {
    const d = director();
    expect(d.direct([closeIntercept(30, "a")], snapshot)[0]?.display).toBe("fullScreen");
    expect(d.direct([jumped(35)], snapshot)[0]).toMatchObject({
      shot: "capitalArrival",
      display: "fullScreen",
    });
    // And it restarts the limit for what comes after.
    expect(d.direct([closeIntercept(45, "b")], snapshot)[0]?.display).toBe("feed");
  });

  it("wins the full-screen slot over a simultaneous lesser major event", () => {
    const plans = director().direct([closeIntercept(30, "a"), jumped(30)], snapshot);
    expect(plans.map((p) => [p.shot, p.display])).toEqual([
      ["capitalArrival", "fullScreen"],
      ["pdIntercept", "feed"],
    ]);
  });

  it("still respects 'feed only'", () => {
    expect(director("feedOnly").direct([jumped(30)], snapshot)[0]?.display).toBe("feed");
  });

  it("pushes in slowly on the live hull", () => {
    const [plan] = director().direct([jumped(30)], snapshot);
    if (!plan) throw new Error("no plan");
    const distance = (t: number): number => {
      const { camera, target } = frameShot(plan, snapshot, t);
      expect(target).toMatchObject({ x: where.x, y: where.y });
      return Math.hypot(camera.x - target.x, camera.y - target.y, camera.z - target.z);
    };
    expect(distance(1)).toBeLessThan(distance(0) * 0.8);
    expect(distance(1)).toBeGreaterThan(600);
  });
});
