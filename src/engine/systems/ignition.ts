/** Fire starting rules shared by the damage-control system and hit resolution. */
import type { CompartmentId } from "../data/compartments.ts";
import type { WorldState } from "../model.ts";
import type { Rng } from "../rng.ts";
import type { SystemContext } from "../system.ts";
import { damageControlTuning as t } from "../tuning/damageControl.ts";
import type { FireCause } from "./damageControl.ts";

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** A random item, or undefined from an empty list. */
export const pick = <T>(rng: Rng, items: readonly T[]): T | undefined =>
  items[Math.floor(rng.next() * items.length)];

/** How far the heat sink is into the fire-risk band, 0 to 1. */
export function heatRisk(world: WorldState): number {
  const fraction = world.heat.level / world.heat.capacity;
  return clamp((fraction - t.heatFireThreshold) / (1 - t.heatFireThreshold), 0, 1);
}

/** Start a fire in a compartment (not in a vented, flooded or already burning one). */
export function ignite(
  { world, emit }: Pick<SystemContext, "world" | "emit">,
  id: CompartmentId,
  cause: FireCause,
): void {
  const compartment = world.damageControl.compartments[id];
  if (compartment.vented || compartment.flooded || compartment.fire > 0) return;
  compartment.fire = t.fireStartIntensity;
  emit({ type: "fireStarted", compartment: id, cause });
}
