import { damageContact } from "../combat.ts";
import { normaliseDegrees, range, relativeBearing } from "../geometry.ts";
import type { System } from "../system.ts";
import { lanceTuning } from "../tuning/lance.ts";
import { systemPerformance } from "./systemPerformance.ts";
import { addHeat } from "./heat.ts";

/**
 * What the lance is doing, for the weapon card:
 * `unassigned` no target; `outOfRange` target beyond `maxRange`; `offAxis` the bow is not on
 * the target (it keeps charging but will not fire); `capacitorsEmpty` charging stalled for
 * want of capacitor energy; `damaged` its compartment can't work it (`systemPerformance` 0);
 * `charging` drawing from the capacitors, fires when full.
 */
export type LanceStatus =
  "damaged" | "unassigned" | "outOfRange" | "offAxis" | "capacitorsEmpty" | "charging";

export interface LanceState {
  targetId: string | null;
  status: LanceStatus;
  /** The shot's charge, 0 to 1; fires at 1 when on axis. Held while waiting. */
  charge: number;
  /** PU/s drawn from the capacitors while charging (player's choice). */
  chargeRate: number;
  /** Degrees between the bow and the target (0 to 180); null without a target. */
  offAxis: number | null;
}

declare module "../model.ts" {
  interface WorldState {
    lance: LanceState;
  }
  interface Scenario {
    /** Capacitor charge at the start, PU·s; defaults to empty. */
    lanceCapacitorCharge?: number;
  }
  interface PlayerCommandMap {
    /** How fast the lance draws from its capacitors, PU/s. */
    setLanceChargeRate: { rate: number };
  }
  interface DomainEventMap {
    /** The lance fired along the bow at `targetId`. */
    lanceFired: { targetId: string; damage: number; destroyed: boolean; position: Vec2 };
  }
}

declare module "../combat.ts" {
  interface WeaponIdMap {
    lance: true;
  }
  interface AssignableWeaponMap {
    lance: true;
  }
}

/**
 * Spinal lance: fixed along the bow, so the ship must be rotated onto the target. Draws from
 * the lance capacitors (filled by lance bus power in `power`) at the chosen rate, and fires
 * once fully charged with the bow on target. Ticks after `helm` and with the other weapons.
 */
export const lance: System = {
  id: "lance",

  init(world, scenario) {
    const capacitor = world.power.capacitor;
    capacitor.charge = Math.min(
      capacitor.capacity,
      Math.max(0, scenario.lanceCapacitorCharge ?? 0),
    );
    world.lance = {
      targetId: null,
      status: "unassigned",
      charge: 0,
      chargeRate: lanceTuning.defaultChargeRate,
      offAxis: null,
    };
  },

  command(command, { world }) {
    const state = world.lance;
    switch (command.type) {
      case "setLanceChargeRate":
        if (Number.isFinite(command.rate)) {
          state.chargeRate = Math.min(
            lanceTuning.maxChargeRate,
            Math.max(lanceTuning.minChargeRate, command.rate),
          );
        }
        break;
      case "assignWeapon":
        if (command.weapon !== "lance") break;
        if (world.contacts.some((c) => c.id === command.targetId && c.detected)) {
          state.targetId = command.targetId;
        }
        break;
      case "clearWeaponTarget":
        if (command.weapon === "lance") state.targetId = null;
        break;
      default:
        break;
    }
  },

  tick(ctx) {
    const { world, dt, emit } = ctx;
    const state = world.lance;
    const t = lanceTuning;
    const target = world.contacts.find((c) => c.id === state.targetId && c.detected);
    if (!target) {
      state.targetId = null;
      state.status = "unassigned";
      state.offAxis = null;
      return;
    }

    // Damage, crew and air losses where the lance is worked slow its charging.
    const performance = systemPerformance(world, "lance");
    const capacitor = world.power.capacitor;
    const drawn = Math.min(
      state.chargeRate * performance * dt,
      capacitor.charge,
      (1 - state.charge) * t.shotEnergy,
    );
    capacitor.charge -= drawn;
    state.charge = Math.min(1, state.charge + drawn / t.shotEnergy);
    // Float dust from repeated small draws must not leave the shot a hair short of full.
    if (1 - state.charge < 1e-9) state.charge = 1;

    const bearing = relativeBearing(world.ship.position, world.ship.heading, target.position);
    const off = normaliseDegrees(bearing);
    state.offAxis = off > 180 ? 360 - off : off;
    const distance = range(world.ship.position, target.position);

    if (distance > t.maxRange) state.status = "outOfRange";
    else if (state.offAxis > t.axisTolerance) state.status = "offAxis";
    else if (state.charge < 1 && performance <= 0) state.status = "damaged";
    else if (state.charge < 1 && drawn <= 0) state.status = "capacitorsEmpty";
    else state.status = "charging";
    if (state.status !== "charging" || state.charge < 1) return;

    state.charge = 0;
    addHeat(world, t.heatPerShot);
    // Announce the shot before the kill it causes.
    emit({
      type: "lanceFired",
      targetId: target.id,
      damage: t.damage,
      destroyed: target.hull <= t.damage,
      position: { ...target.position },
    });
    if (damageContact(ctx, target.id, t.damage, "lance")) {
      state.targetId = null;
      state.status = "unassigned";
      state.offAxis = null;
    }
  },
};
