import { enemyTypes, type EnemyType } from "../data/enemies.ts";
import { arcOf, bearing, normaliseDegrees, polar, range, relativeBearing } from "../geometry.ts";
import type { Vec2, WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { arcs } from "./shields.ts";

declare module "../model.ts" {
  interface Contact {
    /** Hull at the last movement tick: a drop means it was hit. */
    hullSeen?: number;
    /** Falling back: the range it backs off to before closing again, metres. */
    fallBackTo?: number;
  }
}

/** Ship-relative bearing of the centre of each arc, degrees. */
const arcCentre = { bow: 0, starboard: 90, stern: 180, port: 270 } as const;

/** Arcs this close in strength count as equally weak. */
const STRENGTH_TIE = 0.02;

/** Where an attacker can reach the ship from, metres; 0 for munitions that must strike it. */
const engagingRange = (type: EnemyType): number =>
  type.attack.kind === "impact" ? 0 : type.attack.range;

/** Signed shortest turn from bearing `from` to bearing `to`, degrees (-180 to 180). */
const turnBetween = (from: number, to: number): number => normaliseDegrees(to - from + 180) - 180;

/**
 * Compass bearing (from the ship) of the centre of its weakest shield arc. The arc already
 * facing `position` wins a tie, so an attacker does not wander between equal arcs.
 */
function weakestArcBearing(world: WorldState, position: Vec2): number {
  const { ship } = world;
  const facing = arcOf(relativeBearing(ship.position, ship.heading, position));
  const strength = (arc: (typeof arcs)[number]): number => world.shields.arcs[arc].strength;
  const weakest = arcs.reduce((best, arc) =>
    strength(arc) < strength(best) - STRENGTH_TIE ? arc : best,
  );
  const target = strength(facing) <= strength(weakest) + STRENGTH_TIE ? facing : weakest;
  return normaliseDegrees(ship.heading + arcCentre[target]);
}

/** Degrees to swing round the ship this tick, by the contact's behaviour. */
function swing(world: WorldState, type: EnemyType, position: Vec2, dt: number): number {
  const movement = type.movement;
  if (range(world.ship.position, position) > engagingRange(type)) return 0;
  if (movement.kind === "flankWeakestArc") {
    const turn = turnBetween(
      bearing(world.ship.position, position),
      weakestArcBearing(world, position),
    );
    const most = movement.turnRate * dt;
    return Math.max(-most, Math.min(most, turn));
  }
  if (movement.kind === "orbit") {
    const radius = Math.max(range(world.ship.position, position), 1);
    return ((movement.speed / radius) * dt * 180) / Math.PI;
  }
  return 0;
}

/**
 * Flies enemies by their type's movement behaviour: every type closes to its standoff range;
 * the behaviour (never the enemy kind) adds orbiting, flanking or falling back.
 */
export const enemyMovement: System = {
  id: "enemyMovement",

  tick({ world, dt }) {
    const ship = world.ship.position;
    for (const contact of world.contacts) {
      const type: EnemyType = enemyTypes[contact.kind];
      const distance = range(contact.position, ship);
      const hit = contact.hullSeen !== undefined && contact.hull < contact.hullSeen;
      contact.hullSeen = contact.hull;
      // Backs off a set distance, but never beyond that distance past its standoff range:
      // hits further out don't turn it.
      if (hit && type.movement.kind === "fallBackWhenHit" && contact.fallBackTo === undefined) {
        const to = Math.min(distance, type.standoffRange) + type.movement.distance;
        if (distance < to) contact.fallBackTo = to;
      }
      let next = contact.position;
      if (contact.fallBackTo !== undefined) {
        const step = Math.min(type.speed * dt, contact.fallBackTo - distance);
        next = polar(contact.position, bearing(ship, contact.position), step);
        if (step >= contact.fallBackTo - distance) delete contact.fallBackTo;
      } else if (distance > type.standoffRange) {
        const step = Math.min(type.speed * dt, distance - type.standoffRange);
        next = polar(contact.position, bearing(contact.position, ship), step);
      }
      const turn = swing(world, type, next, dt);
      if (turn !== 0) next = polar(ship, bearing(ship, next) + turn, range(ship, next));
      contact.velocity = {
        x: (next.x - contact.position.x) / dt,
        y: (next.y - contact.position.y) / dt,
      };
      contact.position = next;
    }
  },
};
