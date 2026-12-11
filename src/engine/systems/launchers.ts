import {
  damageContact,
  targetableContact,
  targetOrder,
  type AssignableWeaponId,
} from "../combat.ts";
import type { EnemyTypeId } from "../data/enemies.ts";
import { bearing, polar, range } from "../geometry.ts";
import { compartmentIds, compartments } from "../data/compartments.ts";
import type { Vec2, WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { launcherTuning } from "../tuning/launchers.ts";
import { addHeat } from "./heat.ts";
import { requestPower } from "./power.ts";
import { systemPerformance } from "./systemPerformance.ts";

/**
 * What the launchers are doing, for the weapon row:
 * `unassigned` no target; `offline` the magazine is flooded or vented; `unpowered` no
 * launcher bus power; `empty` magazine dry;
 * `outOfRange` target beyond `maxRange`; `loading` reloading the tubes; `firing` a salvo
 * went this tick or goes as soon as the tubes are loaded.
 */
export type LauncherStatus =
  "unassigned" | "offline" | "unpowered" | "empty" | "outOfRange" | "loading" | "firing";

/** One of our missiles in flight: drawn on the plot with its own glyph. */
export interface OwnMissile {
  id: string;
  targetId: string;
  position: Vec2;
  /** Metres per second. */
  velocity: Vec2;
}

export interface LauncherState {
  label: string;
  tubes: number;
  status: LauncherStatus;
  targetId: string | null;
  /** Missiles left in the magazine. */
  missiles: number;
  capacity: number;
  /** Reload progress towards the next salvo, 0 to 1. */
  reload: number;
  /** Chance one missile hits the current target on arrival (0 when it can't fire at it). */
  hitChance: number;
  inFlight: OwnMissile[];
  /** Missiles launched so far, for missile ids. */
  launched: number;
}

/** Why one of our missiles never struck: it missed, was shot down, or its target was gone. */
export type OwnMissileLoss = "missed" | "intercepted" | "noTarget";

declare module "../model.ts" {
  interface WorldState {
    launchers: LauncherState;
  }
  interface Scenario {
    /** Missiles in the magazine at the start; defaults to `launcherTuning.magazine`. */
    launcherMissiles?: number;
  }
  interface DomainEventMap {
    /** The launchers fired a salvo of `count` missiles at `targetId`. */
    missilesLaunched: { targetId: string; count: number; targetPosition: Vec2 };
    /** One of our missiles struck its target. */
    ownMissileHit: { missileId: string; targetId: string; position: Vec2 };
    /** One of our missiles was lost without striking. */
    ownMissileLost: { missileId: string; targetId: string; reason: OwnMissileLoss; position: Vec2 };
  }
}

declare module "../combat.ts" {
  interface WeaponIdMap {
    launchers: true;
  }
  interface AssignableWeaponMap {
    launchers: true;
  }
}

const isLaunchers = (id: AssignableWeaponId): id is "launchers" => id === "launchers";

/**
 * Destroy `share` of the missiles in the magazine (rounded up), e.g. when it is flooded.
 * Returns how many were lost. A world without launchers has nothing to lose.
 */
export function spoilMissiles(world: WorldState, share: number): number {
  const state = (world as Partial<WorldState>).launchers;
  if (!state) return 0;
  const count = Math.min(state.missiles, Math.ceil(state.missiles * share));
  state.missiles -= count;
  return count;
}

/** The launchers cannot load while any magazine compartment is flooded or vented. */
function magazineClosed(world: WorldState): boolean {
  return compartmentIds.some((id) => {
    if (!compartments[id].magazine) return false;
    const room = world.damageControl.compartments[id];
    return room.flooded || room.vented;
  });
}

/** Chance one of our missiles hits a target of `kind` once it arrives. */
function hitChanceFor(kind: EnemyTypeId): number {
  const factor = launcherTuning.targetFactor[kind] ?? 1;
  return Math.max(0, Math.min(1, launcherTuning.hitChance * factor));
}

/**
 * Ship missile launchers: a long-range anti-ship weapon on a finite magazine. The player
 * assigns them like a rail battery; each reload they launch a salvo (one missile per tube)
 * that flies to the target and, on arrival, may be shot down, miss or strike. Reload speed
 * scales with launcher bus power, which they draw only while they have a target to engage.
 */
export const launchers: System = {
  id: "launchers",

  init(world, scenario) {
    const missiles = scenario.launcherMissiles ?? launcherTuning.magazine;
    world.launchers = {
      label: launcherTuning.label,
      tubes: launcherTuning.tubes,
      status: "unassigned",
      targetId: null,
      missiles,
      capacity: Math.max(missiles, launcherTuning.magazine),
      reload: 1,
      hitChance: 0,
      inFlight: [],
      launched: 0,
    };
    requestPower(world, "launchers", 0);
  },

  command(command, { world }) {
    const order = targetOrder(command, world, isLaunchers);
    if (order) world.launchers.targetId = order.targetId;
  },

  tick(ctx) {
    const { world, dt, rng, emit } = ctx;
    const state = world.launchers;

    // Missiles in flight home on their target and resolve on arrival.
    const step = launcherTuning.missileSpeed * dt;
    state.inFlight = state.inFlight.filter((missile) => {
      const target = world.contacts.find((c) => c.id === missile.targetId);
      const lost = (reason: OwnMissileLoss): false => {
        emit({
          type: "ownMissileLost",
          missileId: missile.id,
          targetId: missile.targetId,
          reason,
          position: { ...missile.position },
        });
        return false;
      };
      if (!target) return lost("noTarget");
      const distance = range(missile.position, target.position);
      if (distance > step + launcherTuning.arrivalDistance) {
        const next = polar(missile.position, bearing(missile.position, target.position), step);
        missile.velocity = {
          x: (next.x - missile.position.x) / dt,
          y: (next.y - missile.position.y) / dt,
        };
        missile.position = next;
        return true;
      }
      const intercept = launcherTuning.interceptChance[target.kind] ?? 0;
      if (rng.next() < intercept) return lost("intercepted");
      if (rng.next() >= hitChanceFor(target.kind)) return lost("missed");
      emit({
        type: "ownMissileHit",
        missileId: missile.id,
        targetId: target.id,
        position: { ...target.position },
      });
      damageContact(ctx, target.id, launcherTuning.damage, "launchers");
      return false;
    });

    state.hitChance = 0;
    // Idle launchers draw nothing from the bus; they ask for their allocation once they have
    // something to shoot at.
    const idle = (status: LauncherStatus): void => {
      state.status = status;
      requestPower(world, "launchers", 0);
    };
    const target = targetableContact(world, state.targetId);
    if (!target) {
      state.targetId = null;
      idle("unassigned");
      return;
    }
    if (magazineClosed(world)) {
      idle("offline");
      return;
    }
    if (state.missiles <= 0) {
      idle("empty");
      return;
    }
    if (range(world.ship.position, target.position) > launcherTuning.maxRange) {
      idle("outOfRange");
      return;
    }
    state.hitChance = hitChanceFor(target.kind);
    const line = world.power.bus.launchers;
    if (line.request === 0) {
      // Power arrives from the next tick.
      requestPower(world, "launchers", null);
      state.status = "loading";
      return;
    }
    const power =
      Math.min(1, Math.max(0, world.power.bus.launchers.delivered / launcherTuning.fullPower)) *
      systemPerformance(world, "launchers");
    if (power <= 0) {
      state.status = "unpowered";
      return;
    }
    state.reload = Math.min(1, state.reload + (power * dt) / launcherTuning.reloadSeconds);
    if (state.reload < 1) {
      state.status = "loading";
      return;
    }
    state.status = "firing";
    state.reload = 0;
    const count = Math.min(state.tubes, state.missiles);
    state.missiles -= count;
    world.stats.missilesFired += count;
    addHeat(world, count * launcherTuning.heatPerMissile);
    for (let n = 0; n < count; n++) {
      state.launched += 1;
      state.inFlight.push({
        id: `msl-${String(state.launched)}`,
        targetId: target.id,
        position: { ...world.ship.position },
        velocity: { x: 0, y: 0 },
      });
    }
    emit({
      type: "missilesLaunched",
      targetId: target.id,
      count,
      targetPosition: { ...target.position },
    });
  },
};
