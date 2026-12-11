import { compartmentIds, compartments, type CompartmentId } from "../data/compartments.ts";
import type { System } from "../system.ts";
import { damageControlTuning as t } from "../tuning/damageControl.ts";
import { heatRisk, ignite, pickWeighted } from "./ignition.ts";

declare module "../combat.ts" {
  interface Hit {
    /** The compartment struck; set by hit resolution once shields have had their say. */
    compartment?: CompartmentId;
  }
}

/**
 * Hit-resolution stage: each hit that got past the shields strikes a compartment exposed on
 * its arc (by its hit weight), damaging the systems there, killing crew and perhaps starting a fire (likelier
 * when the heat sink is hot). Ticks after `shields` and before `hull`.
 */
export const compartmentHits: System = {
  id: "compartmentHits",

  tick(ctx) {
    const { world, rng, emit } = ctx;
    const state = world.damageControl.compartments;
    const risk = heatRisk(world);
    for (const hit of world.pendingHits) {
      if (hit.damage <= 0) continue;
      const id = pickWeighted(
        rng,
        compartmentIds.filter((candidate) => compartments[candidate].exposure.includes(hit.arc)),
        (candidate) => compartments[candidate].hitWeight ?? 1,
      );
      if (!id) continue;
      hit.compartment = id;
      const compartment = state[id];
      compartment.damage = Math.min(1, compartment.damage + hit.damage * t.damagePerHit);
      const killed = Math.min(
        compartment.crew,
        Math.floor(hit.damage * t.crewKilledPerDamage + rng.next()),
      );
      if (killed > 0) {
        compartment.crew -= killed;
        emit({ type: "crewCasualties", compartment: id, count: killed, cause: "hit", team: null });
      }
      const fireChance = hit.damage * t.fireChancePerDamage * (1 + t.heatFireMultiplier * risk);
      if (rng.next() < fireChance) ignite(ctx, id, "hit");
    }
  },
};
