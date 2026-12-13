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
  /**
   * Drones close in fast and PD has no rounds, so Tactical calls the contacts and Damage
   * Control reports hits and falling hull: both officers in the transcript within seconds.
   */
  "e2e-comms": {
    id: "e2e-comms",
    name: "Engagement 01",
    startingHull: 40,
    pdAmmo: 0,
    waves: [
      {
        id: "t-close",
        enemy: "hornet",
        count: 4,
        bearing: 90,
        range: 3_000,
        startTime: 0.5,
        spread: 3,
      },
    ],
  },
  /**
   * A jammer to starboard, already jamming: Tactical calls it, phantoms appear beside it and
   * are soon marked false.
   */
  "e2e-jammer": {
    id: "e2e-jammer",
    name: "Engagement 01",
    waves: [
      {
        id: "t-jammer",
        enemy: "jammer",
        count: 1,
        bearing: 90,
        range: 20_000,
        startTime: 0.2,
        spread: 0,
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
        range: 20_000,
        startTime: 0.2,
        spread: 0,
      },
    ],
  },
  /**
   * Two frigates close abeam to starboard, where both rail batteries bear: auto rails split
   * them and kill both with no player input; or Assign all puts both on one. Light hulls keep
   * the fight to about 20-35 s, well inside the e2e timeouts; at full frigate hull it ran to
   * 70 s or more, or was lost.
   */
  "e2e-frigates": {
    id: "e2e-frigates",
    name: "Engagement 01",
    waves: [
      {
        id: "t-frigates",
        enemy: "frigate",
        count: 2,
        bearing: 90,
        range: 12_000,
        startTime: 0.2,
        spread: 10,
        hull: 5,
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
  /**
   * A destroyer off the starboard quarter starting its attack run, close enough to launch
   * torpedoes within seconds. PD is empty, so nothing is shot down.
   */
  "e2e-destroyer": {
    id: "e2e-destroyer",
    name: "Engagement 01",
    pdAmmo: 0,
    waves: [
      {
        id: "t-destroyer",
        enemy: "destroyer",
        count: 1,
        bearing: 120,
        range: 10_000,
        startTime: 0.2,
        spread: 0,
      },
    ],
  },
  /**
   * A boarding tender close astern with nothing to stop it (no PD rounds, rail guns manual): it
   * docks within seconds and puts boarders into engineering. A frigate far off keeps the
   * engagement going.
   */
  "e2e-boarding": {
    id: "e2e-boarding",
    name: "Engagement 01",
    pdAmmo: 0,
    railMode: "manual",
    waves: [
      {
        id: "t-tender",
        enemy: "tender",
        count: 1,
        bearing: 180,
        range: 6_000,
        startTime: 0.2,
        spread: 0,
      },
      { id: "t-far", enemy: "frigate", count: 1, bearing: 0, range: 40_000, startTime: 0 },
    ],
  },
  /** A battleship jumps in to starboard (capital-arrival scene), then charges her main gun. */
  "e2e-battleship": {
    id: "e2e-battleship",
    name: "Engagement 01",
    waves: [
      {
        id: "t-battleship",
        enemy: "battleship",
        count: 1,
        bearing: 90,
        // Just inside main-gun range, so the charge starts within seconds.
        range: 27_000,
        startTime: 0.5,
        spread: 0,
      },
    ],
  },
  /** Badly damaged sensors: drones show as unknowns for several seconds before identification. */
  "e2e-sensors": {
    id: "e2e-sensors",
    name: "Engagement 01",
    sensorDamage: 0.8,
    // PD off and rails on manual so neither drone is shot down before both are identified.
    pdAmmo: 0,
    railMode: "manual",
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
        count: 10,
        bearing: 95,
        range: 9_000,
        startTime: 0.5,
        spread: 2,
      },
    ],
  },
  /** Two drones just outside PD range: PD kills them within seconds, a quick victory. */
  "e2e-quick-win": {
    id: "e2e-quick-win",
    name: "Engagement 01",
    waves: [
      {
        id: "t-pair",
        enemy: "hornet",
        count: 2,
        bearing: 90,
        range: 6_000,
        startTime: 0.5,
        spread: 3,
      },
    ],
  },
  /**
   * The quick win from a worn ship: low on PD rounds and slugs, no missiles, and the hangar
   * damaged and short of crew, so the refit after it has more to make good than it can pay for.
   */
  "e2e-worn-win": {
    id: "e2e-worn-win",
    name: "Engagement 01",
    pdAmmo: 1_000,
    launcherMissiles: 0,
    railSlugs: { railFore: 100, railAft: 100 },
    startingCompartments: { hangar: { damage: 0.6, crew: 4 } },
    waves: [
      {
        id: "t-pair",
        enemy: "hornet",
        count: 2,
        bearing: 90,
        range: 6_000,
        startTime: 0.5,
        spread: 3,
      },
    ],
  },
  /** The quick win with a repair window after it, for the Area secured banner and End now. */
  "e2e-repair-window": {
    id: "e2e-repair-window",
    name: "Engagement 01",
    repairWindow: 45,
    waves: [
      {
        id: "t-pair",
        enemy: "hornet",
        count: 2,
        bearing: 90,
        range: 6_000,
        startTime: 0.5,
        spread: 3,
      },
    ],
  },
  /** Engineering already burning and no enemies: damage-control flows. */
  "e2e-fire": {
    id: "e2e-fire",
    name: "Engagement 01",
    radiatorsExtended: true,
    startingFires: { engineering: 0.5 },
    waves: [],
  },
  /**
   * The missile magazine already burning, a frigate far off for the launchers and no other
   * danger: the cook-off countdown runs, and flooding the magazine stops it.
   */
  "e2e-magazine-fire": {
    id: "e2e-magazine-fire",
    name: "Engagement 01",
    radiatorsExtended: true,
    startingFires: { magazine: 0.3 },
    waves: [{ id: "t-far", enemy: "frigate", count: 1, bearing: 0, range: 40_000, startTime: 0 }],
  },
  /** The magazine burning with seconds left on its countdown: the ship is lost to a cook-off. */
  "e2e-magazine-detonation": {
    id: "e2e-magazine-detonation",
    name: "Engagement 01",
    radiatorsExtended: true,
    startingFires: { magazine: 0.3 },
    cookOffLeft: 4,
    waves: [],
  },
  /**
   * One missile 600 m off the starboard beam, no PD rounds and the starboard shield room wrecked:
   * it strikes nearly unshielded, a heavy hit that plays the hull-hit scene full-screen. A
   * far-off late wave keeps the engagement from ending.
   */
  "e2e-heavy-hit": {
    id: "e2e-heavy-hit",
    name: "Engagement 01",
    pdAmmo: 0,
    startingCompartments: { shieldGenStarboard: { damage: 1, crew: 0 } },
    waves: [
      {
        id: "t-close",
        enemy: "missile",
        count: 1,
        bearing: 90,
        range: 600,
        startTime: 1,
        spread: 0,
      },
      {
        id: "t-later",
        enemy: "hornet",
        count: 1,
        bearing: 270,
        range: 40_000,
        startTime: 3_600,
      },
    ],
  },
  /**
   * One missile launched 900 m out: full-power PD kills it ~220 m from the hull, a close
   * intercept that plays full-screen. A far-off late wave keeps the engagement from ending.
   */
  "e2e-close-intercept": {
    id: "e2e-close-intercept",
    name: "Engagement 01",
    waves: [
      {
        id: "t-close",
        enemy: "missile",
        count: 1,
        bearing: 95,
        range: 900,
        startTime: 1,
        spread: 0,
      },
      {
        id: "t-later",
        enemy: "hornet",
        count: 1,
        bearing: 270,
        range: 40_000,
        startTime: 3_600,
      },
    ],
  },
  /**
   * `e2e-close-intercept` with the missile launched 6 s in rather than 1 s. A camera-feed scene
   * lasts only 3 s of real time, so a test watching for one must already be waiting when it
   * fires; the 1 s launch can be over before a loaded runner gets past the briefing.
   */
  "e2e-feed-intercept": {
    id: "e2e-feed-intercept",
    name: "Engagement 01",
    waves: [
      {
        id: "t-close",
        enemy: "missile",
        count: 1,
        bearing: 95,
        range: 900,
        startTime: 6,
        spread: 0,
      },
      {
        id: "t-later",
        enemy: "hornet",
        count: 1,
        bearing: 270,
        range: 40_000,
        startTime: 3_600,
      },
    ],
  },
  /**
   * A quiet start with an 8 s FTL spool: spool the drive and jump out before the only wave,
   * far in the future, arrives. Ends as a withdrawal.
   */
  "e2e-ftl": {
    id: "e2e-ftl",
    name: "Engagement 01",
    ftlSpoolTime: 8,
    waves: [
      {
        id: "t-later",
        enemy: "frigate",
        count: 1,
        bearing: 0,
        range: 45_000,
        startTime: 600,
      },
    ],
  },
};
