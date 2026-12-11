/**
 * Shared combat vocabulary: how our weapons damage enemies and how enemy fire reaches us.
 *
 * Our weapons -> enemies: call `damageContact` from any weapon system (PD, rail, lance,
 * launchers). It
 * removes destroyed contacts, counts kills and emits `shipDestroyed` / `munitionIntercepted`.
 *
 * Enemies -> us: attacks call `queueHit`, which puts a `Hit` on `world.pendingHits`. Systems
 * that tick between `enemyAttacks` and `hull` (shields, armour, compartment mapping) may
 * reduce `hit.damage` or add fields to `Hit` via declaration merging. `hull` then applies what
 * is left and emits each hit as `hitTaken`.
 */
import { enemyTypes, type EnemyTypeId } from "./data/enemies.ts";
import { arcOf, range, relativeBearing, type Arc } from "./geometry.ts";
import type { Contact, PlayerCommand, Vec2, WorldState } from "./model.ts";
import type { SystemContext } from "./system.ts";

/**
 * Our weapons, by id. Weapon tickets add their own entry with declaration merging:
 * `declare module "../combat.ts" { interface WeaponIdMap { rail: true } }`.
 */
export interface WeaponIdMap {
  pd: true;
}
export type WeaponId = keyof WeaponIdMap;

/**
 * Weapons the player aims at a contact with `assignWeapon` / `clearWeaponTarget`. Each
 * system ignores ids that are not its own. Add entries the same way as `WeaponIdMap`.
 */
export interface AssignableWeaponMap {
  railFore: true;
  railAft: true;
}
export type AssignableWeaponId = keyof AssignableWeaponMap;

/** One enemy hit on our ship, on its way through hit resolution. Extend via merging. */
export interface Hit {
  sourceId: string;
  sourceKind: EnemyTypeId;
  /** Where the hit came from, relative to our bow, degrees. */
  relativeBearing: number;
  arc: Arc;
  /** Damage as it struck, before any resolution stage reduced it. */
  rawDamage: number;
  /** Damage still to be applied; resolution stages reduce this. Hull loss when `hitTaken`. */
  damage: number;
  /** Where the attacker was when it hit. */
  position: Vec2;
}

/** A detected contact with this id, if there is one: what a weapon may be aimed at. */
export function targetableContact(world: WorldState, id: string | null): Contact | undefined {
  return id === null ? undefined : world.contacts.find((c) => c.id === id && c.detected);
}

/**
 * The targeting rule every assignable weapon shares: an `assignWeapon` to a detected contact
 * or a `clearWeaponTarget`, for a weapon `owns` accepts, gives that weapon's new target
 * (null to stand down). Anything else (other commands, other weapons, a missing or
 * undetected contact) gives undefined: leave the target as it is.
 */
export function targetOrder<W extends AssignableWeaponId>(
  command: PlayerCommand,
  world: WorldState,
  owns: (weapon: AssignableWeaponId) => weapon is W,
): { weapon: W; targetId: string | null } | undefined {
  if (command.type === "clearWeaponTarget") {
    return owns(command.weapon) ? { weapon: command.weapon, targetId: null } : undefined;
  }
  if (command.type !== "assignWeapon" || !owns(command.weapon)) return undefined;
  if (!targetableContact(world, command.targetId)) return undefined;
  return { weapon: command.weapon, targetId: command.targetId };
}

export interface CombatStats {
  /** Enemy craft destroyed. */
  kills: number;
  /** Enemy munitions shot down. */
  intercepts: number;
  /** Hull integrity lost. */
  damageTaken: number;
  /** PD rounds fired (fractional: clusters fire continuously). */
  pdRoundsFired: number;
  /** Rail slugs fired. */
  slugsFired: number;
  /** Ship missiles launched. */
  missilesFired: number;
}

declare module "./model.ts" {
  interface WorldState {
    /** Hits queued this tick, resolved and cleared by the `hull` system. */
    pendingHits: Hit[];
    stats: CombatStats;
  }
  interface PlayerCommandMap {
    /** Aim a weapon at a detected contact; replaces any earlier assignment. */
    assignWeapon: { weapon: AssignableWeaponId; targetId: string };
    /** Stand a weapon down. */
    clearWeaponTarget: { weapon: AssignableWeaponId };
  }
  interface DomainEventMap {
    /** One of our weapons killed a munition. `distanceFromHull` in metres. */
    munitionIntercepted: {
      munitionId: string;
      kind: EnemyTypeId;
      weapon: WeaponId;
      position: Vec2;
      distanceFromHull: number;
    };
    /** An enemy craft was destroyed. */
    shipDestroyed: {
      contactId: string;
      kind: EnemyTypeId;
      weapon: WeaponId;
      position: Vec2;
    };
  }
}

/** Fresh combat state; called by the `hull` system's init. */
export function initCombat(world: WorldState): void {
  world.pendingHits = [];
  world.stats = {
    kills: 0,
    intercepts: 0,
    damageTaken: 0,
    pdRoundsFired: 0,
    slugsFired: 0,
    missilesFired: 0,
  };
}

/** Damage below this is rounding noise: the target is dead. */
const KILL_EPSILON = 1e-9;

/**
 * Apply weapon damage to a contact. Returns true if this destroyed it (it is then removed
 * from `world.contacts` and the kill event emitted).
 */
export function damageContact(
  { world, emit }: Pick<SystemContext, "world" | "emit">,
  contactId: string,
  damage: number,
  weapon: WeaponId,
): boolean {
  const index = world.contacts.findIndex((c) => c.id === contactId);
  const contact = world.contacts[index];
  if (!contact) return false;
  contact.hull -= damage;
  if (contact.hull > KILL_EPSILON) return false;

  world.contacts.splice(index, 1);
  const position = { ...contact.position };
  if (enemyTypes[contact.kind].category === "munition") {
    world.stats.intercepts += 1;
    emit({
      type: "munitionIntercepted",
      munitionId: contact.id,
      kind: contact.kind,
      weapon,
      position,
      distanceFromHull: range(world.ship.position, position),
    });
  } else {
    world.stats.kills += 1;
    emit({ type: "shipDestroyed", contactId: contact.id, kind: contact.kind, weapon, position });
  }
  return true;
}

/** Queue an enemy hit for resolution this tick. */
export function queueHit(
  world: WorldState,
  source: { id: string; kind: EnemyTypeId; position: Vec2 },
  damage: number,
): void {
  const relative = relativeBearing(world.ship.position, world.ship.heading, source.position);
  world.pendingHits.push({
    sourceId: source.id,
    sourceKind: source.kind,
    relativeBearing: relative,
    arc: arcOf(relative),
    rawDamage: damage,
    damage,
    position: { ...source.position },
  });
}
