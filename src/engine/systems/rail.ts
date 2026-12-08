import { damageContact } from "../combat.ts";
import type { EnemyTypeId } from "../data/enemies.ts";
import { normaliseDegrees, range, relativeBearing } from "../geometry.ts";
import type { Contact, WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { railTuning } from "../tuning/rail.ts";
import { systemPerformance } from "./systemPerformance.ts";
import { addHeat } from "./heat.ts";

export const railBatteryIds = ["railFore", "railAft"] as const;
export type RailBatteryId = (typeof railBatteryIds)[number];

/**
 * What a battery is doing, for the weapon card:
 * `unassigned` no target; `unpowered` no rail bus power; `empty` out of slugs;
 * `outOfArc` target outside the turret arc; `outOfRange` target beyond `maxRange`;
 * `traversing` turning onto the target; `firing` on target, volleys on the reload cycle.
 */
export type RailStatus =
  "unassigned" | "unpowered" | "empty" | "outOfArc" | "outOfRange" | "traversing" | "firing";

export interface RailBattery {
  id: RailBatteryId;
  /** Name as shown to the player, e.g. "Rail fwd". */
  label: string;
  turrets: number;
  /** Turret arc, ship-relative: centre bearing and half-width, degrees. */
  arc: { centre: number; halfWidth: number };
  /** Where the turrets point now, ship-relative bearing, degrees. */
  aim: number;
  targetId: string | null;
  status: RailStatus;
  /** Chance one slug hits the current target (0 when it can't fire at it). */
  hitChance: number;
  slugs: number;
  slugCapacity: number;
  /** Reload progress towards the next volley, 0 to 1. */
  reload: number;
}

export interface RailState {
  batteries: RailBattery[];
}

declare module "../model.ts" {
  interface WorldState {
    rail: RailState;
  }
  interface Scenario {
    /**
     * Slugs at the start: one number for every battery, or per battery (carried-over ammunition);
     * defaults to `railTuning.slugsPerBattery`.
     */
    railSlugs?: number | Partial<Record<RailBatteryId, number>>;
  }
  interface DomainEventMap {
    /** A battery fired a volley: `slugs` fired, `hits` that struck. */
    railFired: { battery: RailBatteryId; targetId: string; slugs: number; hits: number };
  }
}

declare module "../combat.ts" {
  interface WeaponIdMap {
    rail: true;
  }
}

const isBattery = (id: unknown): id is RailBatteryId =>
  (railBatteryIds as readonly unknown[]).includes(id);

/** Signed difference a - b in degrees, in (-180, 180]. */
const signedDelta = (a: number, b: number): number => {
  const d = normaliseDegrees(a - b);
  return d > 180 ? d - 360 : d;
};

/** Chance one slug hits a target of `kind` at `distance` metres. */
export function railHitChance(kind: EnemyTypeId, distance: number): number {
  if (distance > railTuning.maxRange) return 0;
  const { hitChanceNear: near, hitChanceFar: far } = railTuning;
  const base = near - (near - far) * (distance / railTuning.maxRange);
  return Math.max(0, Math.min(1, base * (railTuning.targetFactor[kind] ?? 1)));
}

function findTarget(world: WorldState, id: string | null): Contact | undefined {
  return id === null ? undefined : world.contacts.find((c) => c.id === id && c.detected);
}

/**
 * Rail batteries: two fore, two aft, each pair fired as one battery at the contact the player
 * assigns. Turrets traverse slowly within their arc, fire a slug per turret each reload once
 * aimed, and run on finite slugs. Traverse and reload speed scale with rail bus power.
 */
export const rail: System = {
  id: "rail",

  init(world, scenario) {
    const start = scenario.railSlugs;
    world.rail = {
      batteries: railBatteryIds.map((id) => {
        const spec = railTuning.batteries[id];
        const slugs =
          (typeof start === "number" ? start : start?.[id]) ?? railTuning.slugsPerBattery;
        return {
          id,
          label: spec.label,
          turrets: spec.turrets,
          arc: { centre: spec.arcCentre, halfWidth: spec.arcHalfWidth },
          aim: spec.arcCentre,
          targetId: null,
          status: "unassigned",
          hitChance: 0,
          slugs,
          slugCapacity: Math.max(slugs, railTuning.slugsPerBattery),
          reload: 1,
        };
      }),
    };
  },

  command(command, { world }) {
    if (command.type !== "assignWeapon" && command.type !== "clearWeaponTarget") return;
    if (!isBattery(command.weapon)) return;
    const battery = world.rail.batteries.find((b) => b.id === command.weapon);
    if (!battery) return;
    if (command.type === "clearWeaponTarget") {
      battery.targetId = null;
    } else if (findTarget(world, command.targetId)) {
      battery.targetId = command.targetId;
    }
  },

  tick(ctx) {
    const { world, dt, rng, emit } = ctx;
    const power =
      Math.min(1, Math.max(0, world.power.bus.rail.delivered / railTuning.fullPower)) *
      systemPerformance(world, "rail");
    for (const battery of world.rail.batteries) {
      battery.hitChance = 0;
      const target = findTarget(world, battery.targetId);
      if (!target) {
        battery.targetId = null;
        battery.status = "unassigned";
        continue;
      }
      if (battery.slugs <= 0) {
        battery.status = "empty";
        continue;
      }
      const distance = range(world.ship.position, target.position);
      const bearing = relativeBearing(world.ship.position, world.ship.heading, target.position);
      const offset = signedDelta(bearing, battery.arc.centre);
      if (Math.abs(offset) > battery.arc.halfWidth) {
        battery.status = "outOfArc";
        continue;
      }
      if (distance > railTuning.maxRange) {
        battery.status = "outOfRange";
        continue;
      }
      battery.hitChance = railHitChance(target.kind, distance);
      if (power <= 0) {
        battery.status = "unpowered";
        continue;
      }
      battery.reload = Math.min(1, battery.reload + (power * dt) / railTuning.reloadSeconds);

      // Traverse within the arc (never through the blind side), measured from the arc centre.
      const aimOffset = signedDelta(battery.aim, battery.arc.centre);
      const error = offset - aimOffset;
      const step = railTuning.traverseRate * power * dt;
      const newOffset = aimOffset + Math.sign(error) * Math.min(Math.abs(error), step);
      battery.aim = normaliseDegrees(battery.arc.centre + newOffset);
      if (Math.abs(offset - newOffset) > railTuning.aimTolerance) {
        battery.status = "traversing";
        continue;
      }
      battery.status = "firing";
      if (battery.reload < 1) continue;

      battery.reload = 0;
      const slugs = Math.min(battery.turrets, battery.slugs);
      battery.slugs -= slugs;
      addHeat(world, slugs * railTuning.heatPerSlug);
      let hits = 0;
      for (let n = 0; n < slugs; n++) if (rng.next() < battery.hitChance) hits += 1;
      emit({ type: "railFired", battery: battery.id, targetId: target.id, slugs, hits });
      if (hits > 0 && damageContact(ctx, target.id, hits * railTuning.slugDamage, "rail")) {
        battery.targetId = null;
        battery.status = "unassigned";
        battery.hitChance = 0;
      }
    }
  },
};
