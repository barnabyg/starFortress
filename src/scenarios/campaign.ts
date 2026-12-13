import type { Scenario, ThreatDirectorSpec } from "../engine/index.ts";

/** What the briefing screen tells the player before an engagement. */
export interface Briefing {
  /** One-line situation. */
  summary: string;
  /** Expected threats and a hint at what this engagement teaches. */
  notes: readonly string[];
}

/** One engagement of the campaign: its scenario (threats chosen by the director) and briefing. */
export interface CampaignEngagement {
  scenario: Scenario;
  briefing: Briefing;
}

type Phase = ThreatDirectorSpec["pacing"][number];

/** A pacing phase: `waves` waves in `duration` seconds, spending `share` of the paced budget. */
const phase = (duration: number, share: number, waves = 1): Phase => ({ duration, share, waves });
/** A breathing space: no waves for `duration` seconds. */
const breather = (duration: number): Phase => ({ duration, share: 0, waves: 0 });

/** The campaign in play order: each engagement teaches one thing, then they combine. */
export const campaign: readonly CampaignEngagement[] = [
  {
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
      waves: [],
      director: {
        budget: 30,
        roster: [{ enemy: "hornet" }],
        setPieces: [],
        // One swarm at a time, so PD is never split.
        pacing: [phase(50, 0.3), phase(50, 0.37), phase(50, 0.33)],
      },
    },
  },
  {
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
      waves: [],
      director: {
        budget: 51,
        // Salvos small enough that Hard's larger ones don't saturate PD outright.
        roster: [
          { enemy: "missile", perWave: 10, weight: 3 },
          { enemy: "hornet", perWave: 12 },
        ],
        // One frigate per set piece, so Hard's escort scaling can't round two frigates up to three.
        setPieces: [
          { id: "e2-frigate-a", enemy: "frigate", count: 1, time: 15 },
          { id: "e2-frigate-b", enemy: "frigate", count: 1, time: 15 },
        ],
        pacing: [phase(30, 0.35), breather(15), phase(25, 0.37), phase(25, 0.28)],
      },
    },
  },
  {
    briefing: {
      summary: "An enemy cruiser is closing with drone escorts.",
      notes: [
        "Cruiser beams drain one shield arc and burn through it.",
        "Rotate the ship or boost the drained arc, and bring the spinal lance to bear.",
      ],
    },
    scenario: {
      id: "engagement-3",
      name: "Engagement 03",
      waves: [],
      director: {
        budget: 58,
        roster: [
          { enemy: "hornet", perWave: 12, weight: 2 },
          { enemy: "frigate", cap: 3 },
        ],
        setPieces: [{ id: "e3-cruiser", enemy: "cruiser", count: 1, time: 3, bearing: 240 }],
        pacing: [phase(35, 0.3), phase(35, 0.41), phase(35, 0.29)],
      },
    },
  },
  {
    briefing: {
      summary: "Several strike groups converge at once. Expect fires below decks.",
      notes: [
        "Overlapping waves from different bearings: decide what to kill first.",
        "Missile hits start fires. Send DC teams early, or vent if you must.",
        "A jammer may fill the plot with phantoms and throw PD off: kill it, or go active.",
      ],
    },
    scenario: {
      id: "engagement-4",
      name: "Engagement 04",
      startingFires: { crewDeckA: 0.2 },
      waves: [],
      director: {
        budget: 76,
        roster: [
          { enemy: "missile", perWave: 11, weight: 3 },
          { enemy: "hornet", perWave: 12 },
        ],
        setPieces: [
          { id: "e4-frigates", enemy: "frigate", count: 2, time: 10 },
          { id: "e4-cruiser", enemy: "cruiser", count: 1, time: 20, bearing: 150 },
          { id: "e4-destroyer", enemy: "destroyer", count: 1, time: 110 },
        ],
        // Build, spike, breathing space, bigger spike: a jammer throws PD off as a salvo lands.
        pacing: [phase(15, 0.2), phase(22, 0.25), breather(115), phase(25, 0.55, 2)],
        combinations: ["jammerSalvo"],
      },
    },
  },
  {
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
      waves: [],
      director: {
        budget: 126,
        roster: [
          { enemy: "hornet", perWave: 10, weight: 3 },
          { enemy: "missile", perWave: 10 },
        ],
        setPieces: [
          { id: "e5-frigates", enemy: "frigate", count: 2, time: 3 },
          { id: "e5-battleship", enemy: "battleship", count: 1, time: 30, bearing: 0 },
        ],
        // Build, breathing space, spike (the cruiser crossfire: a cruiser and a salvo on opposite
        // arcs), breathing space, bigger spike. The cruiser comes only with the crossfire, never as
        // a set piece of its own beside it.
        pacing: [
          phase(20, 0.3),
          breather(50),
          phase(30, 0.25, 2),
          breather(90),
          phase(20, 0.45, 2),
        ],
        combinations: ["cruiserCrossfire"],
      },
    },
  },
  {
    briefing: {
      summary: "A carrier is jumping in behind a frigate screen.",
      notes: [
        "The carrier launches fighters until it dies: the longer it lives, the more there are.",
        "It stands off behind its escorts. Turn the bow and lance it, and take their fire on a weaker arc.",
        "Fighters are a PD job, like drones. Keep PD powered and stocked.",
      ],
    },
    scenario: {
      id: "engagement-6",
      name: "Engagement 06",
      waves: [],
      director: {
        budget: 128,
        roster: [
          { enemy: "hornet", perWave: 10, weight: 2 },
          { enemy: "missile", perWave: 7 },
        ],
        // Two frigates open; the carrier jumps in on a fixed bearing just beyond lance range with
        // two more frigates as its screen, which close inside her standoff. Two threats overlap
        // from then on: the carrier and her fighters, and the frigates and paced waves.
        setPieces: [
          { id: "e6-frigates", enemy: "frigate", count: 2, time: 3 },
          { id: "e6-carrier", enemy: "carrier", count: 1, time: 40, bearing: 60, range: 33_000 },
          { id: "e6-screen", enemy: "frigate", count: 2, time: 40, bearing: 60 },
        ],
        // Build, spike (the carrier and her first launches), breathing space, bigger spike.
        pacing: [phase(30, 0.25), phase(30, 0.2), breather(110), phase(30, 0.55, 2)],
      },
    },
  },
  {
    briefing: {
      summary: "Boarding tenders are running in behind two cruisers and a frigate strike.",
      notes: [
        "A tender closes to dock and puts boarders aboard. Kill it on its approach.",
        "Boarders kill crew, wreck systems and spread through open doors. Seal doors, send DC teams, or vent.",
        "The cruisers and salvos keep coming meanwhile: DC teams are stretched between fires and boarders.",
      ],
    },
    scenario: {
      id: "engagement-7",
      name: "Engagement 07",
      waves: [],
      director: {
        budget: 135,
        roster: [
          { enemy: "hornet", perWave: 10, weight: 2 },
          { enemy: "missile", perWave: 7 },
        ],
        // Two frigates open and a cruiser comes in; the first tender starts its run close in
        // while the guns are busy with them. A second cruiser takes the next spike, and two
        // tenders on opposite bearings come with the last, bigger one, as PD meets the drones.
        setPieces: [
          { id: "e7-frigates", enemy: "frigate", count: 2, time: 3 },
          { id: "e7-cruiser", enemy: "cruiser", count: 1, time: 20, bearing: 240 },
          { id: "e7-tender-a", enemy: "tender", count: 1, time: 40, bearing: 60, range: 28_000 },
          { id: "e7-cruiser-b", enemy: "cruiser", count: 1, time: 120, bearing: 300 },
          { id: "e7-tender-b", enemy: "tender", count: 1, time: 250, bearing: 20 },
          { id: "e7-tender-c", enemy: "tender", count: 1, time: 250, bearing: 160 },
        ],
        // Build, spike, breathing space, bigger spike.
        pacing: [phase(30, 0.25), phase(35, 0.2), breather(140), phase(35, 0.55, 2)],
      },
    },
  },
  {
    briefing: {
      summary:
        "The fleet is coming in force: a carrier and her destroyer screen, a cruiser, frigates and boarding tenders.",
      notes: [
        "The carrier jumps in with destroyers already on their attack runs. Lance her, but mind the torpedoes on your flank.",
        "Tenders wait for a fire and run in on the burning side, to board where your teams are busy.",
        "Everything you have learned, at once. Keep DC teams moving and PD fed.",
      ],
    },
    scenario: {
      id: "engagement-8",
      name: "Engagement 08",
      waves: [],
      director: {
        budget: 175,
        roster: [
          { enemy: "hornet", perWave: 10, weight: 2 },
          { enemy: "missile", perWave: 7 },
        ],
        // Two frigates open and a tender starts its run while the guns are busy with them.
        setPieces: [
          { id: "e8-frigates", enemy: "frigate", count: 2, time: 3 },
          { id: "e8-tender", enemy: "tender", count: 1, time: 45, bearing: 120, range: 28_000 },
        ],
        // Build, spike (the cruiser crossfire), breathing space, then the finale: the screened
        // carrier first, then paced waves, with tenders running in on the burning side as soon
        // as a fire breaks out (the director keeps their cost in hand until the last wave). The
        // carrier, her fighters, the destroyers' runs and the paced waves overlap.
        pacing: [phase(30, 0.2), phase(35, 0.2), breather(120), phase(150, 0.6, 4)],
        combinations: ["boardingDuringFire", "screenedCarrier", "cruiserCrossfire"],
      },
    },
  },
];
