import { describe, expect, it } from "vitest";
import {
  createEngagement,
  range,
  type DomainEvent,
  type Engagement,
  type Scenario,
  type WaveSpec,
} from "./index.ts";

const alone = (...waves: WaveSpec[]): Scenario => ({
  id: "destroyer",
  name: "Destroyer",
  railMode: "manual",
  waves,
});

const ofType = <T extends DomainEvent["type"]>(
  events: readonly DomainEvent[],
  type: T,
): Extract<DomainEvent, { type: T }>[] =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === type);

const contactRange = (engagement: Engagement, id: string): number | undefined => {
  const { ship, contacts } = engagement.snapshot();
  const contact = contacts.find((c) => c.id === id);
  return contact ? range(ship.position, contact.position) : undefined;
};

describe("destroyers", () => {
  it("run in, launch torpedoes, break off and come round again", () => {
    const engagement = createEngagement(
      alone({ id: "d", enemy: "destroyer", count: 1, bearing: 60, range: 40_000, startTime: 0 }),
      1,
    );
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    const events: DomainEvent[] = [];
    const ranges: { time: number; range: number }[] = [];
    for (let t = 0; t < 240; t += 0.5) {
      engagement.advance(0.5);
      events.push(...engagement.drainEvents());
      const r = contactRange(engagement, "d-1");
      if (r !== undefined) ranges.push({ time: engagement.snapshot().time, range: r });
    }

    const runs = ofType(events, "attackRunStarted").filter((e) => e.contactId === "d-1");
    expect(runs.length).toBeGreaterThanOrEqual(2);
    const torpedoes = ofType(events, "munitionLaunched").filter((e) => e.launcherId === "d-1");
    expect(torpedoes.length).toBeGreaterThan(0);
    expect(torpedoes.every((e) => e.kind === "torpedo")).toBe(true);

    const [firstRun, secondRun] = runs;
    const [firstLaunch] = torpedoes;
    if (!firstRun || !secondRun || !firstLaunch) throw new Error("missing events");
    const rangeAt = (time: number): number =>
      ranges.find((r) => r.time >= time - 1e-9)?.range ?? Number.NaN;
    // Closes fast, launches close in at the end of the run, then opens the range again
    // before the next run.
    expect(rangeAt(10)).toBeLessThan(40_000 - 3_000);
    expect(firstLaunch.time).toBeGreaterThan(firstRun.time);
    expect(rangeAt(firstLaunch.time)).toBeLessThan(10_000);
    expect(secondRun.time).toBeGreaterThan(firstLaunch.time);
    expect(rangeAt(secondRun.time)).toBeGreaterThan(rangeAt(firstLaunch.time) + 10_000);
    expect(rangeAt(secondRun.time + 20)).toBeLessThan(rangeAt(secondRun.time) - 3_000);
  });

  it("launch one salvo per run", () => {
    const engagement = createEngagement(
      alone({ id: "d", enemy: "destroyer", count: 1, bearing: 200, range: 30_000, startTime: 0 }),
      2,
    );
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.advance(300);
    const events = engagement.drainEvents();
    const runs = ofType(events, "attackRunStarted").length;
    const salvos = new Set(
      ofType(events, "munitionLaunched")
        .filter((e) => e.launcherId === "d-1")
        .map((e) => e.munitionId.replace(/-\d+$/, "")),
    ).size;
    expect(runs).toBeGreaterThanOrEqual(3);
    expect(salvos).toBeGreaterThanOrEqual(runs - 1);
    expect(salvos).toBeLessThanOrEqual(runs);
  });
});

describe("torpedoes", () => {
  /** One hit of `enemy` on a full-strength starboard arc: the share of it that reached the hull. */
  const bleedThrough = (enemy: "missile" | "torpedo"): number => {
    const engagement = createEngagement(
      alone({ id: "m", enemy, count: 1, bearing: 90, range: 6_000, startTime: 5, spread: 0 }),
      1,
    );
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.submit({ type: "setBusAllocation", system: "shieldStarboard", power: 20 });
    engagement.advance(5);
    expect(engagement.snapshot().shields.arcs.starboard.strength).toBeCloseTo(1, 6);
    engagement.advance(25);
    const [hit] = ofType(engagement.drainEvents(), "hitTaken");
    if (!hit) throw new Error(`no ${enemy} hit`);
    return hit.damage / hit.rawDamage;
  };

  it("bleed through a full-strength arc more than missiles do", () => {
    expect(bleedThrough("torpedo")).toBeGreaterThan(bleedThrough("missile") + 0.2);
  });

  it("can be shot down by PD", () => {
    const engagement = createEngagement(
      alone({ id: "t", enemy: "torpedo", count: 2, bearing: 90, range: 15_000, startTime: 0 }),
      1,
    );
    engagement.advance(40);
    const events = engagement.drainEvents();
    const intercepts = ofType(events, "munitionIntercepted").filter((e) => e.weapon === "pd");
    expect(intercepts).toHaveLength(2);
    expect(ofType(events, "hitTaken")).toEqual([]);
  });
});
