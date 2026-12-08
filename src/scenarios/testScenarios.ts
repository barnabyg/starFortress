import type { Scenario } from "../engine/index.ts";

/**
 * Short, seeded scenarios for end-to-end tests, loaded with `?scenario=<id>&seed=<n>`.
 * Keep them small and fast; add one per flow that needs a specific situation.
 */
export const testScenarios: Readonly<Record<string, Scenario>> = {
  "e2e-drones": {
    id: "e2e-drones",
    name: "Engagement 01",
    waves: [
      {
        id: "t-w1",
        enemy: "hornet",
        count: 4,
        bearing: 90,
        range: 20_000,
        startTime: 0.5,
        spread: 3,
      },
    ],
  },
  /** A lone frigate off the starboard bow, inside the fore rail arc, for weapon assignment. */
  "e2e-frigate": {
    id: "e2e-frigate",
    name: "Engagement 01",
    waves: [
      {
        id: "t-frigate",
        enemy: "frigate",
        count: 1,
        bearing: 30,
        range: 25_000,
        startTime: 0.2,
        spread: 0,
      },
    ],
  },
  /**
   * A cruiser off the starboard bow beaming the starboard arc, capacitors full: rotate onto
   * it and kill it with the lance.
   */
  "e2e-cruiser": {
    id: "e2e-cruiser",
    name: "Engagement 01",
    lanceCapacitorCharge: 240,
    waves: [
      {
        id: "t-cruiser",
        enemy: "cruiser",
        count: 1,
        bearing: 60,
        range: 18_000,
        startTime: 0.2,
        spread: 0,
      },
    ],
  },
  /** Badly damaged sensors: drones show as unknowns for several seconds before identification. */
  "e2e-sensors": {
    id: "e2e-sensors",
    name: "Engagement 01",
    sensorDamage: 0.8,
    // PD off so neither drone is shot down before both are identified.
    pdAmmo: 0,
    waves: [
      {
        id: "t-w1",
        enemy: "hornet",
        count: 2,
        bearing: 180,
        range: 9_000,
        startTime: 0.5,
        spread: 2,
      },
    ],
  },
  /** PD has no rounds, so a salvo wrecks a weak hull in a few seconds: a scripted defeat. */
  "e2e-defeat": {
    id: "e2e-defeat",
    name: "Engagement 01",
    startingHull: 20,
    pdAmmo: 0,
    waves: [
      {
        id: "t-salvo",
        enemy: "missile",
        // Enough that the default (half-strength) starboard shield can't save the hull.
        count: 5,
        bearing: 95,
        range: 9_000,
        startTime: 0.5,
        spread: 2,
      },
    ],
  },
};
