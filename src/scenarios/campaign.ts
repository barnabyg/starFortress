import type { Scenario } from "../engine/index.ts";

/** Engagement 1: drones only, to teach point defence. */
export const engagement1: Scenario = {
  id: "engagement-1",
  name: "Engagement 01",
  waves: [
    { id: "e1-w1", enemy: "hornet", count: 8, bearing: 40, range: 45_000, startTime: 2 },
    { id: "e1-w2", enemy: "hornet", count: 6, bearing: 236, range: 52_000, startTime: 35 },
  ],
};

/** The campaign in play order. */
export const campaign: readonly Scenario[] = [engagement1];
