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
};
