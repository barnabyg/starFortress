import type { EnemyTypeId } from "../data/enemies.ts";

/** Rail battery tuning. Starting values; expect to tune. */
export const railTuning = {
  /**
   * The two batteries (two turrets each). Arcs are ship-relative: centre bearing and half-width,
   * degrees. Fore and aft overlap a little abeam.
   */
  batteries: {
    railFore: { label: "Rail fwd", turrets: 2, arcCentre: 0, arcHalfWidth: 110 },
    railAft: { label: "Rail aft", turrets: 2, arcCentre: 180, arcHalfWidth: 110 },
  },
  /** Turret traverse, degrees per second at full power. Slow on purpose. */
  traverseRate: 12,
  /** Turrets fire once aimed within this many degrees of the target. */
  aimTolerance: 1,
  /** Seconds between a battery's volleys at full power (one slug per turret per volley). */
  reloadSeconds: 3,
  /** Damage one slug deals on a hit, in weapon damage units. */
  slugDamage: 1,
  /** Slugs per battery magazine, unless the scenario says otherwise. */
  slugsPerBattery: 400,
  /** Beyond this range, metres, the batteries do not fire. */
  maxRange: 35_000,
  /** Hit chance against a frigate-sized target at point-blank and at `maxRange`. */
  hitChanceNear: 0.9,
  hitChanceFar: 0.2,
  /**
   * Hit chance multiplier when an auto battery fires at its own pick (not a player's
   * assignment): auto saves clicks, careful manual aiming hits harder.
   */
  autoHitFactor: 0.75,
  /**
   * Hit chance multiplier by target type (size and agility); unlisted types use 1. A carrier's
   * long, slow flight deck is easy to hit, so the rails still hit her half the time from her
   * standoff range behind the escorts.
   */
  targetFactor: {
    hornet: 0.18,
    missile: 0.1,
    torpedo: 0.15,
    fighter: 0.18,
    carrier: 1.4,
  } as Partial<Record<EnemyTypeId, number>>,
  /** Heat added to the sink per slug fired, HU. */
  heatPerSlug: 15,
  /** Rail bus power that gives full traverse and reload speed, PU (shared by both batteries). */
  fullPower: 6,
} as const;
