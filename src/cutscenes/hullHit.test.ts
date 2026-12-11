import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent, type Hit, type Snapshot } from "../engine/index.ts";
import { testScenarios } from "../scenarios/testScenarios.ts";
import { createDirector } from "./director.ts";
import type { Cinematics } from "./settings.ts";
import { directorTuning } from "./tuning.ts";

const base = createEngagement({ id: "quiet", name: "Quiet", waves: [] }, 1).snapshot();
/** Our ship after the hit: 62 of 100 hull left. */
const snapshot: Snapshot = { ...base, hull: { integrity: 62, max: 100, entered: 100 } };

function hit(time: number, damage: number, extra: Partial<Hit> = {}): DomainEvent {
  return {
    type: "hitTaken",
    time,
    sourceId: "m-1",
    sourceKind: "missile",
    relativeBearing: 90,
    arc: "starboard",
    rawDamage: 8,
    damage,
    position: { x: 25, y: 0 },
    compartment: "forwardBattery",
    ...extra,
  };
}

const director = (cinematics: Cinematics = "full") =>
  createDirector({ cinematics: () => cinematics });

describe("hull-hit cut-scene", () => {
  it("plays a heavy hit full-screen, with Damage Control naming where it landed", () => {
    const [plan, ...rest] = director().direct([hit(30, 7)], snapshot);
    expect(rest).toEqual([]);
    expect(plan).toMatchObject({
      shot: "hullHit",
      display: "fullScreen",
      entityIds: ["m-1"],
      subjectKind: "missile",
      arc: "starboard",
      subtitle: { speaker: "Damage Control" },
    });
    expect(plan?.caption).toContain("FWD BATTERY · STARBOARD ARC · HULL 62%");
    expect(plan?.subtitle.text).toBe(
      "Heavy hit — the forward battery! We're venting atmosphere. Hull at sixty-two percent.",
    );
  });

  it("names the side when the hit struck no compartment", () => {
    const unplaced = { ...hit(30, 7) };
    delete (unplaced as Partial<Hit>).compartment;
    const [plan] = director().direct([unplaced], snapshot);
    expect(plan?.subtitle.text).toContain("Heavy hit — the starboard side!");
  });

  it("ignores hits below the threshold: drone fire and shield-blunted warheads", () => {
    const below = directorTuning.majorHitDamage - 0.1;
    expect(director().direct([hit(30, below), hit(30, 1), hit(30, 0)], snapshot)).toEqual([]);
  });

  it("plays one heavy hit full-screen and a simultaneous one in the feed", () => {
    const plans = director().direct(
      [hit(30, 6, { sourceId: "m-1" }), hit(30, 12, { sourceId: "b-1", sourceKind: "battleship" })],
      snapshot,
    );
    expect(plans.map((p) => [p.display, p.entityIds[0]])).toEqual([
      ["fullScreen", "m-1"],
      ["feed", "b-1"],
    ]);
  });

  it("drops to the camera feed inside the full-screen limit and on 'feed only'", () => {
    const d = director();
    expect(d.direct([hit(30, 7)], snapshot)[0]?.display).toBe("fullScreen");
    expect(d.direct([hit(35, 7)], snapshot)[0]?.display).toBe("feed");
    expect(director("feedOnly").direct([hit(30, 7)], snapshot)[0]?.display).toBe("feed");
  });

  it("still goes full-screen on 'reduced'", () => {
    expect(director("reduced").direct([hit(30, 7)], snapshot)[0]?.display).toBe("fullScreen");
  });

  it("fires for a real missile strike through a wrecked shield room (the e2e scenario)", () => {
    const scenario = testScenarios["e2e-heavy-hit"];
    if (!scenario) throw new Error("missing scenario");
    const engagement = createEngagement(scenario, 1);
    const d = director();
    const plans = [];
    for (let i = 0; i < 60 && plans.length === 0; i++) {
      engagement.advance(0.1);
      plans.push(...d.direct(engagement.drainEvents(), engagement.snapshot()));
    }
    expect(plans[0]).toMatchObject({ shot: "hullHit", display: "fullScreen" });
  });

  it("plays a magazine detonation as the interior shot, full-screen even after another scene", () => {
    const d = director("reduced");
    expect(d.direct([hit(30, 7)], snapshot)[0]?.display).toBe("fullScreen");
    const detonation: DomainEvent = {
      type: "magazineDetonated",
      time: 32,
      compartment: "magazine",
    };
    const plans = d.direct([detonation, hit(32, 7)], snapshot);
    expect(plans[0]).toMatchObject({
      shot: "hullHit",
      display: "fullScreen",
      arc: "bow",
      subtitle: { speaker: "Damage Control" },
    });
    expect(plans[0]?.caption).toContain("INT CAM · MAGAZINE · BOW ARC");
    expect(plans[0]?.subtitle.text).toBe("The magazine's going up — all hands, brace!");
  });
});
