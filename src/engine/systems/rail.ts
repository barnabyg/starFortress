import { damageContact, targetableContact, targetOrder } from "../combat.ts";
import {
  enemyTypes,
  sizeClassOf,
  type EnemyTypeId,
  type SizeClass,
  type ThreatTier,
} from "../data/enemies.ts";
import { normaliseDegrees, range, relativeBearing } from "../geometry.ts";
import type { Contact, Vec2, WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { railTuning } from "../tuning/rail.ts";
import { systemPerformance } from "./systemPerformance.ts";
import { addHeat } from "./heat.ts";

export const railBatteryIds = ["railFore", "railAft"] as const;
export type RailBatteryId = (typeof railBatteryIds)[number];

/** Who picks a battery's target: the player (`manual`) or the battery itself (`auto`). */
export const railModes = ["manual", "auto"] as const;
export type RailMode = (typeof railModes)[number];

/**
 * How auto batteries pick targets (shared by every battery):
 * `nearest` the closest craft in arc and range; `mostDangerous` the highest threat tier
 * (from what sensors have identified, else the size class), then the closest.
 */
export const railRules = ["nearest", "mostDangerous"] as const;
export type RailRule = (typeof railRules)[number];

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
  mode: RailMode;
  targetId: string | null;
  /**
   * True when the player assigned the current target. An auto battery keeps a player's target
   * until it is gone (destroyed or lost), then picks its own again.
   */
  assigned: boolean;
  status: RailStatus;
  /** Chance one slug hits the current target (0 when it can't fire at it). */
  hitChance: number;
  slugs: number;
  slugCapacity: number;
  /** Reload progress towards the next volley, 0 to 1. */
  reload: number;
}

export interface RailState {
  /** Targeting rule for batteries in auto mode. */
  rule: RailRule;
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
    /** Battery modes at the start: one for every battery, or per battery; defaults to manual. */
    railMode?: RailMode | Partial<Record<RailBatteryId, RailMode>>;
  }
  interface PlayerCommandMap {
    /** Put a rail battery in manual or auto targeting. */
    setRailMode: { battery: RailBatteryId; mode: RailMode };
    /** Set the rule auto rail batteries pick targets by. */
    setRailRule: { rule: RailRule };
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

const isMode = (mode: unknown): mode is RailMode =>
  (railModes as readonly unknown[]).includes(mode);
const isRule = (rule: unknown): rule is RailRule =>
  (railRules as readonly unknown[]).includes(rule);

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

/**
 * Why a battery with `arc` can't engage something at `position` from where the ship is, or
 * null if it can bear on it. Works on the world or a snapshot.
 */
export function railBlocked(
  ship: { readonly position: Vec2; readonly heading: number },
  arc: { readonly centre: number; readonly halfWidth: number },
  position: Vec2,
): "outOfArc" | "outOfRange" | null {
  const bearing = relativeBearing(ship.position, ship.heading, position);
  if (Math.abs(signedDelta(bearing, arc.centre)) > arc.halfWidth) return "outOfArc";
  if (range(ship.position, position) > railTuning.maxRange) return "outOfRange";
  return null;
}

const bearsOn = (world: WorldState, battery: RailBattery, target: Contact) =>
  railBlocked(world.ship, battery.arc, target.position);

const tierRank: Record<ThreatTier, number> = {
  munition: 0,
  swarm: 1,
  light: 2,
  medium: 3,
  heavy: 4,
  boss: 5,
};
/** An unidentified contact's threat guessed from its size class, on the `tierRank` scale. */
const sizeRank: Record<SizeClass, number> = { small: 1, medium: 2, large: 3, capital: 4 };

/** Threat of a contact as the player knows it: its tier once identified, else its size. */
function threat(world: WorldState, contact: Contact): number {
  const identified = (world.sensors.identification[contact.id] ?? 0) >= 1;
  return identified ? tierRank[enemyTypes[contact.kind].tier] : sizeRank[sizeClassOf(contact.kind)];
}

/**
 * The target an auto battery picks: the best craft by the rule that it can engage, preferring
 * one no other battery is already on. Munitions are left to PD.
 */
function autoTarget(world: WorldState, battery: RailBattery): string | null {
  const ship = world.ship.position;
  const rule = world.rail.rule;
  const candidates = world.contacts
    .filter(
      (c) =>
        c.detected &&
        enemyTypes[c.kind].category === "craft" &&
        bearsOn(world, battery, c) === null,
    )
    .map((c) => ({
      id: c.id,
      threat: rule === "mostDangerous" ? threat(world, c) : 0,
      distance: range(ship, c.position),
    }))
    .sort((a, b) => b.threat - a.threat || a.distance - b.distance || (a.id < b.id ? -1 : 1));
  const taken = new Set(world.rail.batteries.filter((b) => b !== battery).map((b) => b.targetId));
  return (candidates.find((c) => !taken.has(c.id)) ?? candidates[0])?.id ?? null;
}

/**
 * Rail batteries: two fore, two aft, each pair fired as one battery at the contact the player
 * assigns, or (in auto mode) at the best craft by the rail rule. Turrets traverse slowly within their arc, fire a slug per turret each reload once
 * aimed, and run on finite slugs. Traverse and reload speed scale with rail bus power.
 */
export const rail: System = {
  id: "rail",

  init(world, scenario) {
    const start = scenario.railSlugs;
    const modes = scenario.railMode;
    world.rail = {
      rule: "nearest",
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
          mode: (typeof modes === "string" ? modes : modes?.[id]) ?? "manual",
          targetId: null,
          assigned: false,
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
    if (command.type === "setRailRule") {
      if (isRule(command.rule)) world.rail.rule = command.rule;
      return;
    }
    if (command.type === "setRailMode") {
      const battery = world.rail.batteries.find((b) => b.id === command.battery);
      if (battery && isMode(command.mode)) battery.mode = command.mode;
      return;
    }
    const order = targetOrder(command, world, isBattery);
    if (!order) return;
    const battery = world.rail.batteries.find((b) => b.id === order.weapon);
    if (!battery) return;
    battery.targetId = order.targetId;
    battery.assigned = order.targetId !== null;
  },

  tick(ctx) {
    const { world, dt, rng, emit } = ctx;
    const power =
      Math.min(1, Math.max(0, world.power.bus.rail.delivered / railTuning.fullPower)) *
      systemPerformance(world, "rail");
    for (const battery of world.rail.batteries) {
      battery.hitChance = 0;
      let target = targetableContact(world, battery.targetId);
      if (!target) {
        battery.targetId = null;
        battery.assigned = false;
      }
      // Auto: pick a new target when there is none, or its own pick can no longer be engaged.
      // A player's assignment stands until that target is gone.
      if (
        battery.mode === "auto" &&
        (!target || (!battery.assigned && bearsOn(world, battery, target) !== null))
      ) {
        battery.targetId = autoTarget(world, battery);
        target = targetableContact(world, battery.targetId);
      }
      if (!target) {
        battery.status = "unassigned";
        continue;
      }
      if (battery.slugs <= 0) {
        battery.status = "empty";
        continue;
      }
      const blocked = bearsOn(world, battery, target);
      if (blocked) {
        battery.status = blocked;
        continue;
      }
      const distance = range(world.ship.position, target.position);
      const bearing = relativeBearing(world.ship.position, world.ship.heading, target.position);
      const offset = signedDelta(bearing, battery.arc.centre);
      // A battery's own pick is laid less carefully than a target the player assigned.
      const autoPick = battery.mode === "auto" && !battery.assigned;
      battery.hitChance =
        railHitChance(target.kind, distance) * (autoPick ? railTuning.autoHitFactor : 1);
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
      world.stats.slugsFired += slugs;
      addHeat(world, slugs * railTuning.heatPerSlug);
      let hits = 0;
      for (let n = 0; n < slugs; n++) if (rng.next() < battery.hitChance) hits += 1;
      emit({ type: "railFired", battery: battery.id, targetId: target.id, slugs, hits });
      if (hits > 0 && damageContact(ctx, target.id, hits * railTuning.slugDamage, "rail")) {
        battery.targetId = null;
        battery.assigned = false;
        battery.status = "unassigned";
        battery.hitChance = 0;
      }
    }
  },
};
