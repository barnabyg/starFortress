import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent, type Engagement, type Scenario } from "./index.ts";

/** Two drones close in: PD kills them within ten seconds. */
const skirmish = (extra: Partial<Scenario> = {}): Scenario => ({
  id: "window",
  name: "Window",
  railMode: "manual",
  waves: [{ id: "d", enemy: "hornet", count: 2, bearing: 270, range: 2_500, startTime: 0 }],
  repairWindow: 30,
  ...extra,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

/** Advance a tenth of a second at a time until the area is secured; returns its event. */
function secure(engagement: Engagement, events: DomainEvent[]): DomainEvent {
  for (let i = 0; i < 300; i++) {
    engagement.advance(0.1);
    events.push(...engagement.drainEvents());
    const secured = ofType(events, "areaSecured")[0];
    if (secured) return secured;
  }
  throw new Error("area never secured");
}

describe("repair window", () => {
  it("locks in the win at the last kill, then runs on until the window closes", () => {
    const engagement = createEngagement(skirmish(), 1);
    const events: DomainEvent[] = [];
    const secured = secure(engagement, events);
    const atKill = engagement.snapshot();
    expect(secured).toEqual(expect.objectContaining({ seconds: 30 }));
    expect(atKill.outcome).toBeNull();
    expect(atKill.repairWindow?.endsAt).toBeCloseTo(secured.time + 30, 6);

    engagement.advance(29);
    expect(engagement.snapshot().outcome).toBeNull();
    engagement.advance(1.5);
    events.push(...engagement.drainEvents());
    const { outcome, repairWindow } = engagement.snapshot();
    expect(repairWindow).toBeNull();
    // The engagement is scored as it stood at the last kill.
    expect(outcome).toEqual({ ...atKill.repairWindow?.won });
    expect(outcome?.time).toBeCloseTo(secured.time, 6);
    expect(ofType(events, "repairWindowEnded")).toEqual([
      expect.objectContaining({ reason: "timeUp" }),
    ]);
    expect(ofType(events, "engagementWon")).toHaveLength(1);
  });

  it("gives damage control time to repair", () => {
    const engagement = createEngagement(
      skirmish({ startingCompartments: { engineering: { damage: 0.6 } } }),
      1,
    );
    engagement.submit({ type: "moveDcTeam", team: "C", compartment: "engineering" });
    secure(engagement, []);
    const before = engagement.snapshot().damageControl.compartments.engineering.damage;
    engagement.advance(20);
    const after = engagement.snapshot().damageControl.compartments.engineering.damage;
    expect(after).toBeLessThan(before - 0.1);
  });

  it("ends at once when the captain ends it", () => {
    const engagement = createEngagement(skirmish(), 1);
    const events: DomainEvent[] = [];
    const secured = secure(engagement, events);
    engagement.submit({ type: "endRepairWindow" });
    engagement.advance(0.1);
    events.push(...engagement.drainEvents());
    expect(engagement.snapshot().outcome?.result).toBe("won");
    expect(engagement.snapshot().time).toBeLessThan(secured.time + 0.5);
    expect(ofType(events, "repairWindowEnded")).toEqual([
      expect.objectContaining({ reason: "endedNow" }),
    ]);
  });

  it("stops every system but damage control and what it needs (the FTL drive among them)", () => {
    const engagement = createEngagement(skirmish(), 1);
    secure(engagement, []);
    engagement.submit({ type: "startFtlSpool" });
    engagement.advance(5);
    const snapshot = engagement.snapshot();
    expect(snapshot.ftl.status).toBe("idle");
    expect(snapshot.contacts).toEqual([]);
    expect(snapshot.alert).toBe("green");
  });

  it("jumps out before a burning magazine can detonate, keeping the win", () => {
    const engagement = createEngagement(
      skirmish({ startingFires: { magazine: 0.2 }, cookOffLeft: 20 }),
      1,
    );
    const events: DomainEvent[] = [];
    secure(engagement, events);
    engagement.advance(30);
    events.push(...engagement.drainEvents());
    const { outcome, damageControl } = engagement.snapshot();
    expect(outcome?.result).toBe("won");
    expect(damageControl.detonated).toBeNull();
    expect(ofType(events, "magazineDetonated")).toEqual([]);
    expect(ofType(events, "repairWindowEnded")).toEqual([
      expect.objectContaining({ reason: "cookOff" }),
    ]);
  });

  it("is skipped when the scenario sets none: the engagement ends at the last kill", () => {
    const engagement = createEngagement(skirmish({ repairWindow: 0 }), 1);
    engagement.advance(30);
    const events = engagement.drainEvents();
    expect(engagement.snapshot().outcome?.result).toBe("won");
    expect(ofType(events, "areaSecured")).toEqual([]);
  });
});
