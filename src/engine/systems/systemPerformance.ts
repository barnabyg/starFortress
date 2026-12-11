/**
 * The system-performance model: how damage, crew and air in a system's compartments degrade
 * it. The damage-control system updates it every tick; consumers read `systemPerformance`.
 */
import { compartmentIds, compartments, type CompartmentId } from "../data/compartments.ts";
import type { WorldState } from "../model.ts";
import { damageControlTuning as t } from "../tuning/damageControl.ts";
import type { CompartmentState } from "./damageControl.ts";
import { busSystemIds, type BusSystemId } from "./power.ts";

/** Performance factor from breathable air, `airlessPerformance` to 1. */
export function airFactor(world: WorldState): number {
  return t.airlessPerformance + (1 - t.airlessPerformance) * world.crew.atmosphere;
}

/** Performance factor from how fully a compartment is manned. */
export function staffing(compartment: CompartmentState): number {
  if (compartment.crewMax <= 0) return 1;
  return (
    t.unmannedPerformance + (1 - t.unmannedPerformance) * (compartment.crew / compartment.crewMax)
  );
}

const roomsFor = Object.fromEntries(
  busSystemIds.map((bus) => [
    bus,
    compartmentIds.filter((id) => compartments[id].systems.includes(bus)),
  ]),
) as Record<BusSystemId, CompartmentId[]>;

/** Crew totals and effectiveness, then how well each system's compartments let it perform. */
export function applyPerformance(world: WorldState): void {
  const state = world.damageControl.compartments;
  const crew = world.crew;
  crew.total =
    compartmentIds.reduce((sum, id) => sum + state[id].crew + state[id].evacuated, 0) +
    world.damageControl.teams.reduce((sum, team) => sum + team.members, 0);
  crew.effectiveness = (crew.total / crew.max) * crew.atmosphere;

  const air = airFactor(world);
  for (const id of compartmentIds) {
    const compartment = state[id];
    compartment.performance =
      compartment.vented || compartment.flooded
        ? 0
        : (1 - compartment.damage) * staffing(compartment) * air;
  }

  const performance = world.damageControl.performance;
  for (const bus of busSystemIds) {
    const rooms = roomsFor[bus];
    performance[bus] =
      rooms.length === 0
        ? 1
        : rooms.reduce((sum, id) => sum + state[id].performance, 0) / rooms.length;
  }
  // The sensors system takes its degradation as `damage` (it multiplies by 1 - damage).
  world.sensors.damage = 1 - performance.sensors;
}

/**
 * How well a system performs, 0 to 1, given damage, crew and air in its compartments.
 * Consumers multiply their power-based effectiveness by this (power is `bus[id].delivered`).
 */
export function systemPerformance(world: WorldState, system: BusSystemId): number {
  return world.damageControl.performance[system];
}
