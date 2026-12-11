import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Scenario,
  type Snapshot,
} from "../engine/index.ts";
import { createAudioDirector } from "./director.ts";

const quiet: Scenario = { id: "audio-test", name: "Audio test", waves: [] };

/** A snapshot after the reactor has settled in the given mode. */
function shipWith(mode: "standby" | "nominal" | "overdrive", lifeSupport = 8): Snapshot {
  const engagement = createEngagement(quiet, 1);
  engagement.submit({ type: "setReactorMode", mode });
  engagement.submit({ type: "setBusAllocation", system: "lifeSupport", power: lifeSupport });
  engagement.advance(10);
  return engagement.snapshot();
}

const at = (time: number, event: Omit<DomainEvent, "time">): DomainEvent =>
  ({ ...event, time }) as DomainEvent;

const launched = (time: number, id: string): DomainEvent =>
  at(time, {
    type: "munitionLaunched",
    munitionId: id,
    kind: "missile",
    launcherId: null,
    position: { x: 0, y: 20_000 },
  } as Omit<DomainEvent, "time">);

describe("bridge ambience", () => {
  it("raises the hum's pitch and level as reactor output climbs", () => {
    const director = createAudioDirector();
    const standby = director.frame(shipWith("standby"), []).ambience;
    const nominal = director.frame(shipWith("nominal"), []).ambience;
    const overdrive = director.frame(shipWith("overdrive"), []).ambience;

    expect(nominal.humPitch).toBeGreaterThan(standby.humPitch);
    expect(overdrive.humPitch).toBeGreaterThan(nominal.humPitch);
    expect(overdrive.humLevel).toBeGreaterThan(standby.humLevel);
  });

  it("silences the hum's drive when the reactor is scrammed", () => {
    const engagement = createEngagement(quiet, 1);
    engagement.submit({ type: "scram" });
    engagement.advance(1);
    const scrammed = createAudioDirector().frame(engagement.snapshot(), []).ambience;

    expect(scrammed.humLevel).toBe(0);
  });

  it("fades the ventilation as life support is throttled", () => {
    const director = createAudioDirector();
    const full = director.frame(shipWith("nominal", 8), []).ambience;
    const throttled = director.frame(shipWith("nominal", 3), []).ambience;
    const off = director.frame(shipWith("nominal", 0), []).ambience;

    expect(full.ventilation).toBe(1);
    expect(throttled.ventilation).toBeLessThan(full.ventilation);
    expect(throttled.ventilation).toBeGreaterThan(0);
    expect(off.ventilation).toBe(0);
  });
});

describe("alarms", () => {
  it("sounds the incoming-fire alarm when a munition is launched", () => {
    const cues = createAudioDirector().frame(shipWith("nominal"), [launched(5, "m-1")]).cues;

    expect(cues).toContainEqual(expect.objectContaining({ sound: "alarm.incoming" }));
  });

  it("sounds the containment alarm on a containment warning, fault or breach", () => {
    for (const type of ["containmentWarning", "containmentFault", "containmentBreached"]) {
      const event = at(5, { type, stress: 0.7 } as Omit<DomainEvent, "time">);
      const cues = createAudioDirector().frame(shipWith("overdrive"), [event]).cues;
      expect(cues.map((c) => c.sound)).toEqual(["alarm.containment"]);
    }
  });

  it("gives each alarm class its own tone", async () => {
    const { alarmTones } = await import("./tones.ts");
    const tones = Object.values(alarmTones).map((tone) => JSON.stringify(tone));

    expect(Object.keys(alarmTones).sort()).toEqual(["breach", "containment", "fire", "incoming"]);
    expect(new Set(tones).size).toBe(tones.length);
  });

  it("sounds one alarm for a whole salvo, and not again until the alarm has cooled down", () => {
    const director = createAudioDirector();
    const ship = shipWith("nominal");
    const salvo = director.frame(ship, [
      launched(5, "m-1"),
      launched(5, "m-2"),
      launched(5, "m-3"),
    ]);
    const soon = director.frame(ship, [launched(6, "m-4")]);
    const later = director.frame(ship, [launched(20, "m-5")]);

    expect(salvo.cues.filter((c) => c.sound === "alarm.incoming")).toHaveLength(1);
    expect(soon.cues).toEqual([]);
    expect(later.cues.filter((c) => c.sound === "alarm.incoming")).toHaveLength(1);
  });

  it("sounds the fire alarm when a fire starts or spreads and the breach alarm on venting", () => {
    for (const type of ["fireStarted", "fireSpread"]) {
      const event = at(5, { type, compartment: "engineering" } as Omit<DomainEvent, "time">);
      const cues = createAudioDirector().frame(shipWith("nominal"), [event]).cues;
      expect(cues.map((c) => c.sound)).toEqual(["alarm.fire"]);
    }

    const engagement = createEngagement({ ...quiet, startingFires: { engineering: 0.5 } }, 1);
    engagement.submit({ type: "setBusAllocation", system: "drive", power: 0 });
    engagement.submit({ type: "ventCompartment", compartment: "engineering" });
    engagement.advance(1);
    const cues = createAudioDirector().frame(engagement.snapshot(), engagement.drainEvents()).cues;
    expect(cues.map((c) => c.sound)).toContain("alarm.breach");
  });

  it("ignores events that have no sound", () => {
    const event = at(5, { type: "alertChanged", condition: "yellow" } as Omit<DomainEvent, "time">);

    expect(createAudioDirector().frame(shipWith("nominal"), [event]).cues).toEqual([]);
  });
});

describe("weapon and impact sounds", () => {
  it("plays PD fire muffled through the hull when PD kills a munition", () => {
    const event = at(5, {
      type: "munitionIntercepted",
      munitionId: "m-1",
      kind: "missile",
      weapon: "pd",
      position: { x: 0, y: 900 },
      distanceFromHull: 900,
    } as Omit<DomainEvent, "time">);
    const cues = createAudioDirector().frame(shipWith("nominal"), [event]).cues;

    expect(cues).toContainEqual({ sound: "pdBurst", bus: "effects", muffled: true });
  });

  it("plays a muffled impact when the hull is hit", () => {
    const event = at(5, {
      type: "hitTaken",
      sourceId: "h-1",
      sourceKind: "hornet",
      arc: "bow",
      relativeBearing: 0,
      rawDamage: 10,
      damage: 10,
      position: { x: 0, y: 0 },
    } as Omit<DomainEvent, "time">);
    const cues = createAudioDirector().frame(shipWith("nominal"), [event]).cues;

    expect(cues).toContainEqual({ sound: "hullHit", bus: "effects", muffled: true });
  });

  it("reports PD rattle in the ambience while any PD mount has a target", () => {
    const engagement = createEngagement(
      {
        id: "pd",
        name: "PD",
        waves: [{ id: "w", enemy: "hornet", count: 8, bearing: 0, range: 2_400, startTime: 0 }],
      },
      1,
    );
    const director = createAudioDirector();
    const idle = director.frame(engagement.snapshot(), []).ambience;
    engagement.advance(0.5);
    const engaging = director.frame(engagement.snapshot(), []).ambience;

    expect(idle.pdFiring).toBe(false);
    expect(engaging.pdFiring).toBe(true);
  });
});
