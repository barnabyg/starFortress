import type { WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { heatTuning } from "../tuning/heat.ts";
import { powerTuning } from "../tuning/power.ts";
import { busSystemIds } from "./power.ts";

export interface RadiatorState {
  extended: boolean;
  /** 1 intact, 0 wrecked. Scales dissipation. */
  integrity: number;
}

export interface HeatState {
  /** HU in the heat sink. */
  level: number;
  capacity: number;
  /** Net heat flow last tick, HU/s: positive rising, negative falling. */
  netRate: number;
  /** Heat shed by the radiators last tick, HU/s. */
  dissipation: number;
  radiators: RadiatorState;
  /** True while the sink is full and systems run throttled. */
  throttled: boolean;
  /** The once-per-engagement coolant dump is still unused. */
  coolantAvailable: boolean;
  /** Weapon heat added since the last heat tick, HU. Use `addHeat`. */
  pending: number;
}

declare module "../model.ts" {
  interface WorldState {
    heat: HeatState;
  }
  interface Scenario {
    /** Radiators extended at the start; defaults to retracted. */
    radiatorsExtended?: boolean;
  }
  interface DomainEventMap {
    /** The heat sink is full: systems throttle until it cools. */
    heatCritical: NoPayload;
    /** The sink cooled (or was dumped) and systems are back to full power. */
    heatCriticalCleared: NoPayload;
    coolantDumped: { heatDumped: number };
    /** An enemy hit struck the extended radiators. `integrity` is what is left, 0 to 1. */
    radiatorDamaged: { sourceId: string; integrity: number };
  }
  interface PlayerCommandMap {
    setRadiators: { extended: boolean };
    /** Empty the heat sink. Once per engagement. */
    dumpCoolant: NoPayload;
  }
}

/**
 * Add weapon (or other non-bus) heat, HU. Weapon systems call this when they fire; the heat
 * system counts it on its next tick.
 */
export function addHeat(world: WorldState, amount: number): void {
  if (amount > 0) world.heat.pending += amount;
}

/**
 * Heat sink and radiators. Ticks right after `power`: throttles the bus while the sink is
 * full, then adds heat from bus power, overdrive and weapons, and sheds it through the
 * radiators.
 */
export const heat: System = {
  id: "heat",
  runsInRepairWindow: true,

  init(world, scenario) {
    world.heat = {
      level: 0,
      capacity: heatTuning.capacity,
      netRate: 0,
      dissipation: 0,
      radiators: { extended: scenario.radiatorsExtended ?? false, integrity: 1 },
      throttled: false,
      coolantAvailable: true,
      pending: 0,
    };
  },

  command(command, { world, emit }) {
    const state = world.heat;
    switch (command.type) {
      case "setRadiators":
        state.radiators.extended = command.extended;
        break;
      case "dumpCoolant":
        if (!state.coolantAvailable) break;
        state.coolantAvailable = false;
        emit({ type: "coolantDumped", heatDumped: state.level });
        state.level = 0;
        if (state.throttled) {
          state.throttled = false;
          emit({ type: "heatCriticalCleared" });
        }
        break;
      default:
        break;
    }
  },

  tick({ world, dt, emit }) {
    const state = world.heat;
    const { bus, reactor } = world.power;
    const t = heatTuning;

    let consumed = 0;
    for (const id of busSystemIds) {
      if (state.throttled) bus[id].delivered *= t.throttleFactor;
      consumed += bus[id].delivered;
    }
    const excess = Math.max(0, reactor.output - powerTuning.modeOutput.nominal);
    const generated = consumed * t.heatPerPu + excess * excess * t.overdriveHeatPerExcessSquared;
    const weapon = state.pending;
    state.pending = 0;

    const { radiators } = state;
    state.dissipation =
      t.retractedDissipation *
      (radiators.extended ? t.extendedMultiplier : 1) *
      radiators.integrity;

    const before = state.level;
    state.level = Math.min(
      state.capacity,
      Math.max(0, before + (generated - state.dissipation) * dt + weapon),
    );
    state.netRate = (state.level - before) / dt;

    if (!state.throttled && state.level >= state.capacity) {
      state.throttled = true;
      emit({ type: "heatCritical" });
    } else if (state.throttled && state.level < state.capacity * t.throttleReleaseFraction) {
      state.throttled = false;
      emit({ type: "heatCriticalCleared" });
    }
  },
};

/**
 * Hit-resolution stage: enemies favour extended radiators, so some hits also wreck them.
 * The hit still goes on to the hull. Ticks just before `hull` (after shields), so a hit
 * shields stopped completely does not touch the radiators.
 */
export const radiatorHits: System = {
  id: "radiatorHits",

  tick({ world, rng, emit }) {
    const radiators = world.heat.radiators;
    const chance = heatTuning.radiatorHitChance[radiators.extended ? "extended" : "retracted"];
    for (const hit of world.pendingHits) {
      if (hit.damage <= 0 || radiators.integrity <= 0) continue;
      if (rng.next() >= chance) continue;
      radiators.integrity = Math.max(
        0,
        radiators.integrity - hit.damage * heatTuning.radiatorDamagePerDamage,
      );
      emit({ type: "radiatorDamaged", sourceId: hit.sourceId, integrity: radiators.integrity });
    }
  },
};
