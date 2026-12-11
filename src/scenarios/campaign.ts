import type { EnemyTypeId, Scenario, WaveSpec } from "../engine/index.ts";

/** What the briefing screen tells the player before an engagement. */
export interface Briefing {
  /** One-line situation. */
  summary: string;
  /** Expected threats and a hint at what this engagement teaches. */
  notes: readonly string[];
}

/** One engagement of the campaign: its scenario, threat budget and briefing. */
export interface CampaignEngagement {
  scenario: Scenario;
  /** Points the threat director may spend on enemies here (see `threatCost`). */
  threatBudget: number;
  briefing: Briefing;
}

/**
 * Threat-budget cost of one enemy of each type. Scripted missile salvos cost per missile;
 * a frigate's own salvos (and a destroyer's torpedoes) are part of its cost.
 */
export const threatCost: Readonly<Record<EnemyTypeId, number>> = {
  hornet: 1,
  missile: 1,
  torpedo: 2,
  frigate: 8,
  destroyer: 10,
  cruiser: 15,
  battleship: 40,
};

/** Threat points a scenario's waves spend. */
export function threatSpend(scenario: Scenario): number {
  return scenario.waves.reduce((sum, wave) => sum + threatCost[wave.enemy] * wave.count, 0);
}

const wave = (
  id: string,
  enemy: EnemyTypeId,
  count: number,
  bearing: number,
  range: number,
  startTime: number,
): WaveSpec => ({ id, enemy, count, bearing, range, startTime });

/** The campaign in play order: each engagement teaches one thing, then they combine. */
export const campaign: readonly CampaignEngagement[] = [
  {
    threatBudget: 30,
    briefing: {
      summary: "Hornet drone swarms are probing the picket line.",
      notes: [
        "Drones only. Point defence engages them automatically.",
        "Big swarms saturate PD: give it more power and watch its ammunition.",
      ],
    },
    scenario: {
      id: "engagement-1",
      name: "Engagement 01",
      waves: [
        wave("e1-w1", "hornet", 8, 40, 45_000, 2),
        wave("e1-w2", "hornet", 10, 236, 52_000, 40),
        wave("e1-w3", "hornet", 10, 130, 50_000, 80),
      ],
    },
  },
  {
    threatBudget: 45,
    briefing: {
      summary: "A missile frigate is leading a strike group onto the fortress.",
      notes: [
        "Missile salvos: set PD to missiles first and keep its magazine stocked.",
        "The frigate keeps launching until it dies. Assign the rail batteries to it.",
      ],
    },
    scenario: {
      id: "engagement-2",
      name: "Engagement 02",
      waves: [
        wave("e2-w1", "missile", 10, 70, 40_000, 3),
        wave("e2-w2", "frigate", 2, 20, 45_000, 15),
        wave("e2-w3", "missile", 11, 300, 40_000, 60),
        wave("e2-w4", "hornet", 8, 160, 40_000, 90),
      ],
    },
  },
  {
    threatBudget: 60,
    briefing: {
      summary: "An enemy cruiser is closing with drone escorts.",
      notes: [
        "Cruiser beams drain one shield arc and burn through it.",
        "Rotate the ship or rebalance the arcs, and bring the spinal lance to bear.",
      ],
    },
    scenario: {
      id: "engagement-3",
      name: "Engagement 03",
      waves: [
        wave("e3-w1", "cruiser", 1, 60, 42_000, 3),
        wave("e3-w2", "hornet", 11, 300, 40_000, 20),
        wave("e3-w3", "frigate", 2, 120, 45_000, 60),
        wave("e3-w4", "hornet", 11, 200, 40_000, 100),
      ],
    },
  },
  {
    threatBudget: 90,
    briefing: {
      summary: "Several strike groups converge at once. Expect fires below decks.",
      notes: [
        "Overlapping waves from different bearings: decide what to kill first.",
        "Missile hits start fires. Send DC teams early, or vent if you must.",
        "A destroyer makes torpedo runs: meet them with a strong arc, or kill it on approach.",
      ],
    },
    scenario: {
      id: "engagement-4",
      name: "Engagement 04",
      startingFires: { crewDeckA: 0.2 },
      waves: [
        wave("e4-w1", "frigate", 2, 30, 45_000, 3),
        wave("e4-w2", "missile", 9, 200, 38_000, 10),
        wave("e4-w3", "cruiser", 1, 270, 42_000, 20),
        wave("e4-w4", "hornet", 12, 120, 40_000, 25),
        wave("e4-w5", "missile", 11, 330, 38_000, 70),
        wave("e4-w6", "destroyer", 1, 160, 45_000, 80),
      ],
    },
  },
  {
    threatBudget: 130,
    briefing: {
      summary: "A battleship is jumping in with its escorts. This is the big one.",
      notes: [
        "Watch for the main-gun charge and turn your strongest arc to meet it.",
        "Frigates and drones escort it. Everything you have learned, at once.",
      ],
    },
    scenario: {
      id: "engagement-5",
      name: "Engagement 05",
      waves: [
        wave("e5-w1", "frigate", 2, 80, 45_000, 3),
        wave("e5-w2", "hornet", 12, 280, 40_000, 10),
        wave("e5-w3", "battleship", 1, 0, 36_000, 30),
        wave("e5-w4", "cruiser", 1, 190, 42_000, 40),
        wave("e5-w5", "missile", 10, 120, 38_000, 60),
        wave("e5-w6", "hornet", 12, 30, 40_000, 70),
      ],
    },
  },
];
