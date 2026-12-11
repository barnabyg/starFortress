import type { System } from "../system.ts";
import { enemyDamageFactor, enemyMissFactor } from "./sensors.ts";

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
 * Hit-resolution stage: the scenario's enemy fire factors. Some hits miss outright (fewer while
 * our sensors are active, see `enemyMissFactor`) and the rest are scaled (more while active,
 * see `enemyDamageFactor`), as they strike (so `rawDamage` scales too). Ticks after every attacker
 * (`enemyAttacks`, `capitalShips`) and before `evasion`.
 */
export const enemyFire: System = {
  id: "enemyFire",

  tick({ world, scenario, rng }) {
    if (world.pendingHits.length === 0) return;
    const factors = scenario.enemyFire ?? { hitChance: 1, damage: 1 };
    // Active sensors also let enemy gunners find weak points: their hits deal more damage.
    const damage = factors.damage * enemyDamageFactor(world);
    // Active sensors remove part of the miss chance; passive leaves the hit chance exact.
    const hitChance = factors.hitChance + (1 - factors.hitChance) * (1 - enemyMissFactor(world));
    if (hitChance < 1) world.pendingHits = world.pendingHits.filter(() => rng.next() < hitChance);
    if (damage === 1) return;
    for (const hit of world.pendingHits) {
      hit.rawDamage *= damage;
      hit.damage *= damage;
    }
  },
};
