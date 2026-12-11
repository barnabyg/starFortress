import type { System } from "../system.ts";

/** Scales every enemy shot: the campaign's difficulty factors (see `campaignTuning`). */
export interface EnemyFireFactors {
  /** Chance each enemy hit lands at all, 0 to 1. */
  hitChance: number;
  /** Multiplier on each hit's damage. */
  damage: number;
}

declare module "../model.ts" {
  interface Scenario {
    /** Enemy accuracy and damage factors; defaults to every hit landing at full damage. */
    enemyFire?: EnemyFireFactors;
  }
}

/**
 * Hit-resolution stage: the scenario's enemy fire factors. Some hits miss outright and the
 * rest are scaled, as they strike (so `rawDamage` scales too). Ticks after every attacker
 * (`enemyAttacks`, `capitalShips`) and before `evasion`.
 */
export const enemyFire: System = {
  id: "enemyFire",

  tick({ world, scenario, rng }) {
    const factors = scenario.enemyFire;
    if (!factors || world.pendingHits.length === 0) return;
    const { hitChance, damage } = factors;
    if (hitChance < 1) world.pendingHits = world.pendingHits.filter(() => rng.next() < hitChance);
    if (damage === 1) return;
    for (const hit of world.pendingHits) {
      hit.rawDamage *= damage;
      hit.damage *= damage;
    }
  },
};
