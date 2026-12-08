import { describe, expect, it } from "vitest";
import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

const scenario = (wave: WaveSpec, extra: Partial<Scenario> = {}): Scenario => ({
  id: "lance",
  name: "Lance",
  waves: [wave],
  ...extra,
});

const frigate = (bearing: number, range = 25_000): WaveSpec => ({
  id: "f",
  enemy: "frigate",
  count: 1,
  bearing,
  range,
  startTime: 0,
  spread: 0,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

/** Start, let sensors see the frigate, keep the rail quiet so only the lance can kill. */
const started = (s: Scenario): Engagement => {
  const engagement = createEngagement(s, 1);
  engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
  engagement.advance(0.1);
  return engagement;
};

describe("spinal lance", () => {
  it("charges its capacitors from lance bus power", () => {
    const engagement = started(scenario(frigate(0)));
    expect(engagement.snapshot().power.capacitor.charge).toBe(0);
    engagement.submit({ type: "setBusAllocation", system: "lance", power: 20 });
    engagement.advance(5);
    expect(engagement.snapshot().power.capacitor.charge).toBeCloseTo(100, 0);
  });

  it("fires along the bow and heavily damages the target, draining the capacitors", () => {
    const engagement = started(scenario(frigate(0), { lanceCapacitorCharge: 240 }));
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "f-1" });
    engagement.advance(7);
    expect(ofType(engagement.drainEvents(), "lanceFired")).toEqual([]);
    expect(engagement.snapshot().lance.status).toBe("charging");
    engagement.advance(1.5);
    const events = engagement.drainEvents();
    expect(ofType(events, "lanceFired")).toEqual([
      expect.objectContaining({ targetId: "f-1", destroyed: true }),
    ]);
    expect(ofType(events, "shipDestroyed")).toEqual([
      expect.objectContaining({ contactId: "f-1", weapon: "lance" }),
    ]);
    expect(engagement.snapshot().power.capacitor.charge).toBeCloseTo(120, 0);
    expect(engagement.snapshot().lance.targetId).toBeNull();
  });

  it("refuses to fire off-axis and reports the angle", () => {
    const engagement = started(scenario(frigate(40), { lanceCapacitorCharge: 240 }));
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "f-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "lanceFired")).toEqual([]);
    const lance = engagement.snapshot().lance;
    expect(lance.status).toBe("offAxis");
    expect(lance.charge).toBe(1);
    expect(lance.offAxis).toBeCloseTo(40, 0);
  });

  it("charges faster at a higher chosen rate", () => {
    const engagement = started(scenario(frigate(0), { lanceCapacitorCharge: 240 }));
    engagement.submit({ type: "setLanceChargeRate", rate: 30 });
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "f-1" });
    engagement.advance(4.5);
    expect(ofType(engagement.drainEvents(), "lanceFired")).toHaveLength(1);
  });

  it("cannot charge from empty capacitors", () => {
    const engagement = started(scenario(frigate(0)));
    engagement.submit({ type: "assignWeapon", weapon: "lance", targetId: "f-1" });
    engagement.advance(20);
    expect(ofType(engagement.drainEvents(), "lanceFired")).toEqual([]);
    expect(engagement.snapshot().lance.status).toBe("capacitorsEmpty");
  });
});
