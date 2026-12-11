import { describe, expect, it } from "vitest";
import {
  createEngagement,
  enemyTypes,
  type DomainEvent,
  type Scenario,
  type ThreatDirectorSpec,
} from "./index.ts";
import { systems } from "./systems/index.ts";
import { threatDirector } from "./systems/director.ts";
import { threats } from "./systems/threats.ts";

type WaveArrived = Extract<DomainEvent, { type: "waveArrived" }>;

const director = (spec: Partial<ThreatDirectorSpec> = {}): Scenario => ({
  id: "directed",
  name: "Directed",
  waves: [],
  director: {
    budget: 60,
    roster: [{ enemy: "hornet" }, { enemy: "missile" }, { enemy: "frigate", cap: 2 }],
    setPieces: [],
    pacing: [
      { duration: 30, share: 0.25, waves: 1 },
      { duration: 30, share: 0.75, waves: 2 },
    ],
    ...spec,
  },
});

/**
 * Every wave the director (and timed waves) release in `seconds`. Only the director and threat
 * systems run, so nothing is shot down and the ship can't be lost before the end.
 */
function wavesOf(scenario: Scenario, seed: number, seconds = 200): WaveArrived[] {
  const engagement = createEngagement(scenario, seed, { systems: [threatDirector, threats] });
  engagement.advance(seconds);
  return engagement.drainEvents().filter((e): e is WaveArrived => e.type === "waveArrived");
}

const spend = (waves: readonly WaveArrived[]): number =>
  waves.reduce((sum, w) => sum + enemyTypes[w.enemy].cost * w.count, 0);

describe("threat director", () => {
  it("spends most of its budget and never more", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const total = spend(wavesOf(director(), seed));
      expect(total).toBeLessThanOrEqual(60);
      expect(total).toBeGreaterThan(60 * 0.8);
    }
  });

  it("follows the pacing profile: each phase's waves inside it, spending about its share", () => {
    const scenario = director({
      budget: 40,
      roster: [{ enemy: "hornet" }],
      pacing: [
        { duration: 20, share: 0.25, waves: 1 },
        { duration: 40, share: 0, waves: 0 },
        { duration: 20, share: 0.75, waves: 3 },
      ],
    });
    for (const seed of [1, 2, 3]) {
      const waves = wavesOf(scenario, seed);
      const build = waves.filter((w) => w.time < 20);
      const breather = waves.filter((w) => w.time >= 20 && w.time < 60);
      const spike = waves.filter((w) => w.time >= 60 && w.time < 80);
      expect(build).toHaveLength(1);
      expect(breather).toHaveLength(0);
      expect(spike).toHaveLength(3);
      expect(waves).toHaveLength(4);
      expect(spend(build)).toBe(10);
      expect(spend(spike)).toBe(30);
    }
  });

  it("releases set pieces at their times, paid for out of the budget", () => {
    const scenario = director({
      budget: 70,
      roster: [{ enemy: "hornet" }],
      setPieces: [{ id: "bb", enemy: "battleship", count: 1, time: 25, bearing: 10 }],
      pacing: [{ duration: 40, share: 1, waves: 2 }],
    });
    const waves = wavesOf(scenario, 1);
    const capital = waves.filter((w) => w.enemy === "battleship");
    expect(capital).toHaveLength(1);
    expect(capital[0]?.time).toBeCloseTo(25, 1);
    expect(capital[0]?.bearing).toBe(10);
    expect(capital[0]?.waveId).toBe("bb");
    // The other 30 points go on hornets.
    expect(spend(waves.filter((w) => w.enemy === "hornet"))).toBe(30);
  });

  it("leaves the other waves alone when a set piece's bearing is pinned", () => {
    const withPiece = (bearing?: number) =>
      director({
        setPieces: [
          {
            id: "c",
            enemy: "cruiser",
            count: 1,
            time: 5,
            ...(bearing === undefined ? {} : { bearing }),
          },
        ],
      });
    const others = (scenario: Scenario) => wavesOf(scenario, 3).filter((w) => w.waveId !== "c");
    expect(others(withPiece(123))).toEqual(others(withPiece()));
  });

  it("keeps to the roster and its caps", () => {
    const scenario = director({
      budget: 100,
      roster: [{ enemy: "frigate", cap: 3 }, { enemy: "hornet" }],
      pacing: [{ duration: 60, share: 1, waves: 6 }],
    });
    for (const seed of [1, 2, 3, 4]) {
      const waves = wavesOf(scenario, seed);
      for (const w of waves) expect(["frigate", "hornet"]).toContain(w.enemy);
      const frigates = waves.filter((w) => w.enemy === "frigate");
      expect(frigates.reduce((n, w) => n + w.count, 0)).toBeLessThanOrEqual(3);
    }
  });

  it("sends no more of a type in one wave than its roster entry allows", () => {
    const scenario = director({
      budget: 40,
      roster: [{ enemy: "missile", perWave: 6 }],
      pacing: [{ duration: 60, share: 1, waves: 2 }],
    });
    const waves = wavesOf(scenario, 1);
    expect(waves.map((w) => w.count)).toEqual([6, 6]);
  });

  it("mixes the roster: no type twice running while another would do", () => {
    const scenario = director({
      budget: 60,
      roster: [{ enemy: "hornet", weight: 5 }, { enemy: "missile" }],
      pacing: [{ duration: 60, share: 1, waves: 6 }],
    });
    for (const seed of [1, 2, 3, 4]) {
      const kinds = wavesOf(scenario, seed).map((w) => w.enemy);
      expect(kinds).toHaveLength(6);
      kinds.slice(1).forEach((kind, i) => {
        expect(kind).not.toBe(kinds[i]);
      });
    }
  });

  it("gives the same waves for the same seed, and different bearings for different seeds", () => {
    const strip = (w: WaveArrived) => ({ ...w });
    expect(wavesOf(director(), 7).map(strip)).toEqual(wavesOf(director(), 7).map(strip));
    const bearings = (seed: number) => wavesOf(director(), seed).map((w) => w.bearing);
    expect(bearings(1)).not.toEqual(bearings(2));
  });

  it("releases timed waves alongside the director's", () => {
    const scenario: Scenario = {
      ...director({ pacing: [{ duration: 10, share: 1, waves: 1 }] }),
      waves: [
        { id: "timed", enemy: "hornet", count: 3, bearing: 90, range: 40_000, startTime: 50 },
      ],
    };
    const waves = wavesOf(scenario, 1);
    const timed = waves.find((w) => w.waveId === "timed");
    expect(timed?.time).toBeCloseTo(50, 1);
    expect(waves.length).toBeGreaterThan(1);
  });

  it("is not won before the director has released its last wave", () => {
    // Missiles, which PD stops well short of the hull, so the ship is safe in the lull.
    const scenario = director({
      budget: 4,
      roster: [{ enemy: "missile" }],
      pacing: [
        { duration: 5, share: 0.5, waves: 1 },
        { duration: 200, share: 0, waves: 0 },
        { duration: 5, share: 0.5, waves: 1 },
      ],
    });
    const engagement = createEngagement(scenario, 1, { systems });
    engagement.advance(200);
    expect(engagement.snapshot().outcome).toBeNull();
    expect(engagement.snapshot().contacts).toHaveLength(0);
    engagement.advance(200);
    const events = engagement.drainEvents();
    const won = events.find((e) => e.type === "engagementWon");
    const lastWave = events.filter((e) => e.type === "waveArrived").at(-1);
    expect(lastWave?.time).toBeGreaterThan(200);
    expect(won?.time).toBeGreaterThan(lastWave?.time ?? Infinity);
  });
});
