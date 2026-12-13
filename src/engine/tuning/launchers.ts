import type { EnemyTypeId } from "../data/enemies.ts";

/** Ship missile launcher tuning. Starting values; expect to tune. */
export const launcherTuning = {
  /** Name as shown to the player. */
  label: "Launchers",
  /** Tubes: missiles launched per salvo. */
  tubes: 2,
  /** Seconds to reload the tubes at full power. */
  reloadSeconds: 15,
  /** Missiles in a full magazine, unless the scenario says otherwise. */
  magazine: 8,
  /** Beyond this range, metres, the launchers do not fire. Outranges the rails. */
  maxRange: 45_000,
  /** Our missiles' speed, metres per second. */
  missileSpeed: 1_200,
  /** A missile within this distance of its target, metres, has arrived. */
  arrivalDistance: 150,
  /** Damage a missile deals on a hit, in weapon damage units. */
  damage: 3,
  /** Chance an arriving missile hits a frigate-sized target. */
  hitChance: 0.85,
  /** Hit chance multiplier by target type (size and agility); unlisted types use 1. */
  targetFactor: { hornet: 0.25, missile: 0.1, fighter: 0.25 } as Partial<
    Record<EnemyTypeId, number>
  >,
  /**
   * Chance the target's own defences shoot an arriving missile down, by target type;
   * unlisted types have none.
   */
  interceptChance: { cruiser: 0.3, battleship: 0.3 } as Partial<Record<EnemyTypeId, number>>,
  /** Heat added to the sink per missile launched, HU. */
  heatPerMissile: 10,
  /** Launcher bus power that gives full reload speed, PU (the default allocation). */
  fullPower: 3,
} as const;
