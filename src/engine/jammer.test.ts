import { describe, expect, it } from "vitest";
import {
  createEngagement,
  enemyTypes,
  type Engagement,
  type Scenario,
  type SensorMode,
  type WaveSpec,
} from "./index.ts";

/** A jammer at `range` metres off the bow, holding (the rails stay on manual). */
const jammerAt = (range: number): WaveSpec => ({
  id: "j",
  enemy: "jammer",
  count: 1,
  bearing: 0,
  range,
  startTime: 0,
});

/** Hornets far out to port, giving the jammer real bearings to hide phantoms among. */
const escorts: WaveSpec = {
  id: "h",
  enemy: "hornet",
  count: 3,
  bearing: 270,
  range: 30_000,
  startTime: 0,
};

const jammed = (range = 25_000, extra: WaveSpec[] = [escorts]): Scenario => ({
  id: "jammed",
  name: "Jammed",
  railMode: "manual",
  hullMax: 10_000,
  startingHull: 10_000,
  waves: [jammerAt(range), ...extra],
});

const start = (scenario: Scenario, mode: SensorMode = "passive", seed = 1): Engagement => {
  const engagement = createEngagement(scenario, seed);
  // PD off so the escorts live long enough to watch.
  engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
  engagement.submit({ type: "setSensorMode", mode });
  return engagement;
};

/** Ids on the plot that are not real contacts, seen at any point in `seconds`. */
function phantomsSeen(engagement: Engagement, seconds: number): Set<string> {
  const seen = new Set<string>();
  for (let t = 0; t < seconds; t += 0.5) {
    engagement.advance(0.5);
    const snapshot = engagement.snapshot();
    for (const contact of snapshot.contacts) {
      if (!/^[jh]-\d+$/.test(contact.id)) seen.add(contact.id);
    }
  }
  return seen;
}

describe("jammer", () => {
  it("is a medium-tier enemy with a threat cost, its own glyph and a plot label", () => {
    expect(enemyTypes.jammer).toMatchObject({
      tier: "medium",
      glyph: "jammer",
      plotLabel: "JAMMER",
    });
    expect(enemyTypes.jammer.cost).toBeGreaterThan(0);
  });

  it("puts phantom contacts on the plot near real bearings while in range", () => {
    const engagement = start(jammed());
    const phantoms = phantomsSeen(engagement, 30);
    expect(phantoms.size).toBeGreaterThan(0);
    const snapshot = engagement.snapshot();
    for (const contact of snapshot.contacts.filter((c) => phantoms.has(c.id))) {
      // Unidentified, they look like any unknown contact.
      expect(contact.detected).toBe(true);
    }
  });

  it("puts no phantoms on the plot while out of range", () => {
    const engagement = start(jammed(80_000));
    expect(phantomsSeen(engagement, 20).size).toBe(0);
  });

  it("marks a phantom false once identified, then removes it from the plot", () => {
    const engagement = start(jammed());
    let falseId: string | null = null;
    for (let t = 0; t < 120 && falseId === null; t += 0.5) {
      engagement.advance(0.5);
      const found = engagement.snapshot().contacts.find((c) => c.falseContact === true);
      if (found) {
        expect(found).toMatchObject({ identified: true, kind: null });
        falseId = found.id;
      }
    }
    expect(falseId).not.toBeNull();
    engagement.advance(10);
    expect(engagement.snapshot().contacts.some((c) => c.id === falseId)).toBe(false);
  });

  it("drops a phantom once it closes to where what it mimics would stop, or leaves sensor range", () => {
    // Damaged sensors are slow to see through phantoms, so they last long enough to fly.
    const scenario: Scenario = {
      ...jammed(25_000, [{ ...escorts, range: 12_000 }]),
      sensorDamage: 0.7,
    };
    const engagement = start(scenario);
    let nearest = Infinity;
    let farthest = 0;
    for (let t = 0; t < 180; t += 0.5) {
      engagement.advance(0.5);
      const { contacts, ship, sensors } = engagement.snapshot();
      for (const contact of contacts.filter((c) => c.kind === null && !c.falseContact)) {
        const distance = Math.hypot(
          contact.position.x - ship.position.x,
          contact.position.y - ship.position.y,
        );
        nearest = Math.min(nearest, distance);
        farthest = Math.max(farthest, distance / sensors.detectionRange);
      }
    }
    expect(nearest).toBeLessThan(Infinity);
    // Hornets, the closest-standing craft here, hold off at 2 km; a tick's flight is allowed.
    expect(nearest).toBeGreaterThan(enemyTypes.hornet.standoffRange - enemyTypes.hornet.speed);
    // Phantoms are placed within the range scatter of real contacts, never far beyond it.
    expect(farthest).toBeLessThan(1.5);
  });

  it("puts fewer phantoms on the plot with active sensors", () => {
    const count = (mode: SensorMode) =>
      [1, 2, 3].reduce((sum, seed) => sum + phantomsSeen(start(jammed(), mode, seed), 60).size, 0);
    expect(count("active")).toBeLessThan(count("passive"));
  });
});

describe("jamming PD", () => {
  /** A 12-missile salvo from the starboard beam, against default PD power. */
  const salvo: WaveSpec = {
    id: "m",
    enemy: "missile",
    count: 12,
    bearing: 90,
    range: 20_000,
    startTime: 0,
  };

  const intercepted = (jammerRange: number, mode: SensorMode): number =>
    [1, 2, 3].reduce((sum, seed) => {
      const engagement = createEngagement(jammed(jammerRange, [salvo]), seed);
      engagement.submit({ type: "setSensorMode", mode });
      engagement.advance(30);
      return sum + engagement.drainEvents().filter((e) => e.type === "munitionIntercepted").length;
    }, 0);

  it("kills fewer missiles while a jammer is in range", () => {
    expect(intercepted(25_000, "passive")).toBeLessThan(intercepted(80_000, "passive"));
  });

  it("kills more of them through the jamming with active sensors", () => {
    expect(intercepted(25_000, "active")).toBeGreaterThan(intercepted(25_000, "passive"));
  });
});

describe("jamming identification", () => {
  /** Seconds from detection to identification of a lone hornet, jammed or not. */
  const delay = (jammerRange: number, mode: SensorMode): number => {
    const hornet: WaveSpec = { ...escorts, count: 1, range: 40_000 };
    const engagement = start(jammed(jammerRange, [hornet]), mode);
    let detectedAt: number | null = null;
    for (let t = 0; t < 120; t += 0.1) {
      engagement.advance(0.1);
      for (const e of engagement.drainEvents()) {
        if (e.type === "contactDetected" && e.contactId === "h-1") detectedAt = e.time;
        if (e.type === "contactIdentified" && e.contactId === "h-1" && detectedAt !== null) {
          return e.time - detectedAt;
        }
      }
    }
    throw new Error("hornet never identified");
  };

  it("identifies contacts more slowly while a jammer is in range", () => {
    expect(delay(25_000, "passive")).toBeGreaterThan(delay(80_000, "passive") * 1.5);
  });

  it("loses less identification speed to jamming with active sensors", () => {
    const slowdown = (mode: SensorMode) => delay(25_000, mode) / delay(80_000, mode);
    expect(slowdown("active")).toBeLessThan(slowdown("passive"));
  });
});
