import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type EnemyTypeId,
  type Scenario,
  type Snapshot,
  type Vec2,
} from "../engine/index.ts";
import { createDirector } from "./director.ts";
import type { Cinematics } from "./settings.ts";

const quiet: Scenario = { id: "quiet", name: "Quiet", waves: [] };
const snapshot: Snapshot = createEngagement(quiet, 1).snapshot();

function intercept(time: number, distanceFromHull: number, munitionId = "s1-1"): DomainEvent {
  const position: Vec2 = { x: 0, y: distanceFromHull };
  return {
    type: "munitionIntercepted",
    time,
    munitionId,
    kind: "missile",
    weapon: "pd",
    position,
    distanceFromHull,
  };
}

function destroyed(time: number, contactId: string, kind: EnemyTypeId): DomainEvent {
  return {
    type: "shipDestroyed",
    time,
    contactId,
    kind,
    weapon: "pd",
    position: { x: 3_000, y: 1_000 },
  };
}

function director(cinematics: Cinematics = "full") {
  return createDirector({ cinematics: () => cinematics });
}

describe("cut-scene director", () => {
  it("plays a close PD intercept full-screen, framing the missile that died", () => {
    const [plan, ...rest] = director().direct([intercept(30, 38)], snapshot);

    expect(rest).toEqual([]);
    expect(plan).toMatchObject({
      shot: "pdIntercept",
      display: "fullScreen",
      entityIds: ["s1-1"],
      focus: { x: 0, y: 38 },
    });
    expect(plan?.subtitle.text).toContain("thirty-eight metres");
  });

  it("shows a distant intercept in the camera feed", () => {
    const [plan] = director().direct([intercept(30, 3_000)], snapshot);
    expect(plan).toMatchObject({ shot: "pdIntercept", display: "feed" });
  });

  it("downgrades a second major event within 20 s to the camera feed", () => {
    const d = director();
    expect(d.direct([intercept(30, 40, "a")], snapshot)[0]?.display).toBe("fullScreen");
    expect(d.direct([intercept(45, 40, "b")], snapshot)[0]?.display).toBe("feed");
    expect(d.direct([intercept(51, 40, "c")], snapshot)[0]?.display).toBe("fullScreen");
  });

  it("never goes full-screen on the 'feed only' setting", () => {
    const d = director("feedOnly");
    const plans = [
      ...d.direct([intercept(30, 20, "a")], snapshot),
      ...d.direct([destroyed(60, "k-2", "hornet")], snapshot),
      ...d.direct([intercept(90, 10, "b")], snapshot),
    ];
    expect(plans).toHaveLength(3);
    expect(plans.every((p) => p.display === "feed")).toBe(true);
  });

  it("keeps close intercepts in the feed on the 'reduced' setting", () => {
    const [plan] = director("reduced").direct([intercept(30, 20)], snapshot);
    expect(plan?.display).toBe("feed");
  });

  it("shows a routine kill in the camera feed, framing the ship destroyed", () => {
    const [plan] = director().direct([destroyed(12, "w1-3", "hornet")], snapshot);
    expect(plan).toMatchObject({
      shot: "enemyDestroyed",
      display: "feed",
      entityIds: ["w1-3"],
      focus: { x: 3_000, y: 1_000 },
    });
  });

  it("plays a carrier's destruction full-screen as a major warship kill", () => {
    const [plan] = director().direct([destroyed(12, "cv-1", "carrier")], snapshot);
    expect(plan).toMatchObject({
      shot: "enemyDestroyed",
      display: "fullScreen",
      entityIds: ["cv-1"],
      subjectKind: "carrier",
    });
    expect(plan?.subtitle.text).toContain("Carrier's reactor has gone");
  });

  it("shows a fighter kill in the camera feed, as a routine kill", () => {
    const [plan] = director().direct([destroyed(12, "cv-1-l1-1", "fighter")], snapshot);
    expect(plan).toMatchObject({ shot: "enemyDestroyed", display: "feed" });
  });

  it("plays only the most important of simultaneous events, one full-screen and one feed", () => {
    const plans = director().direct(
      [destroyed(30, "w1-1", "hornet"), intercept(30, 60, "m"), intercept(30, 2_000, "far")],
      snapshot,
    );
    expect(plans.map((p) => [p.display, p.entityIds[0]])).toEqual([
      ["fullScreen", "m"],
      ["feed", "w1-1"],
    ]);
  });

  it("drops a lower-priority feed event while a more important feed scene is playing", () => {
    const d = director();
    expect(d.direct([destroyed(30, "w1-1", "hornet")], snapshot)).toHaveLength(1);
    expect(d.direct([intercept(31, 2_000)], snapshot)).toEqual([]);
    expect(d.direct([intercept(40, 2_000, "later")], snapshot)).toHaveLength(1);
  });

  it("ignores events no shot template covers", () => {
    const event: DomainEvent = {
      type: "contactDetected",
      time: 5,
      contactId: "x",
      sizeClass: "small",
      bearing: 90,
      range: 20_000,
      position: { x: 20_000, y: 0 },
    };
    expect(director().direct([event], snapshot)).toEqual([]);
  });
});
