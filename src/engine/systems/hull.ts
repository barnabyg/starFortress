import { initCombat, type Hit } from "../combat.ts";
import type { System } from "../system.ts";
import { combatTuning } from "../tuning/combat.ts";

export interface HullState {
  /** Hull integrity left; the ship is lost at 0. */
  integrity: number;
  max: number;
  /** Integrity the ship entered the engagement with, before any damage taken in it. */
  entered: number;
}

declare module "../model.ts" {
  interface WorldState {
    hull: HullState;
  }
  interface Scenario {
    /** Hull integrity at the start; defaults to `combatTuning.startingHull`. */
    startingHull?: number;
    /** Hull maximum, for carried-over damage; defaults to `startingHull` (or the tuning value). */
    hullMax?: number;
  }
  interface DomainEventMap {
    /** An enemy hit landed. `damage` is the hull integrity it took after every resolution stage. */
    hitTaken: Hit;
  }
}

/** Final stage of hit resolution: applies queued hits to hull integrity. */
export const hull: System = {
  id: "hull",

  init(world, scenario) {
    initCombat(world);
    const integrity = scenario.startingHull ?? combatTuning.startingHull;
    const max = Math.max(scenario.hullMax ?? integrity, integrity);
    world.hull = { integrity, max, entered: integrity };
  },

  tick({ world, emit }) {
    const hits = world.pendingHits;
    world.pendingHits = [];
    for (const hit of hits) {
      const damage = Math.max(0, Math.min(hit.damage, world.hull.integrity));
      world.hull.integrity -= damage;
      world.stats.damageTaken += damage;
      emit({ type: "hitTaken", ...hit, damage });
    }
  },
};
