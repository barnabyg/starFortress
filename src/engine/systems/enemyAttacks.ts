import { queueHit } from "../combat.ts";
import { enemyTypes } from "../data/enemies.ts";
import { arcOf, polar, range, relativeBearing } from "../geometry.ts";
import type { Contact } from "../model.ts";
import type { System } from "../system.ts";
import { combatTuning } from "../tuning/combat.ts";

declare module "../model.ts" {
  interface Contact {
    /** Gun attackers: simulation time of the next shot. Set when it first comes in range. */
    nextShotAt?: number;
    /** Salvo launchers: salvos launched so far (names the munitions of the next one). */
    salvosFired?: number;
  }
}

/** Launched munitions start scattered this far around their launcher, metres. */
const LAUNCH_SCATTER = 150;

/**
 * Enemy fire. Gun attackers shoot on a cycle while in range; salvo launchers put new munitions
 * in flight on a cycle; beams drain the shield arc facing them and hit it on a cycle; impact munitions hit when they reach the hull and are used up. Hits are queued for `hull` (and any stage in between).
 * Ticks after our weapons, so PD gets its last chance at a missile before it strikes.
 */
export const enemyAttacks: System = {
  id: "enemyAttacks",

  tick({ world, rng, emit }) {
    const ship = world.ship.position;
    const spent = new Set<string>();
    const launched: Contact[] = [];
    // Beams soak shield power afresh each tick; `shields` reads the total this same tick.
    for (const arc of Object.values(world.shields.arcs)) arc.drain = 0;
    for (const contact of world.contacts) {
      const attack = enemyTypes[contact.kind].attack;
      const distance = range(contact.position, ship);
      if (attack.kind === "impact") {
        if (distance > combatTuning.impactRange) continue;
        // It has reached the hull, so it struck from the direction it was flying from.
        const from = {
          x: contact.position.x - contact.velocity.x,
          y: contact.position.y - contact.velocity.y,
        };
        queueHit(world, { id: contact.id, kind: contact.kind, position: from }, attack.damage);
        spent.add(contact.id);
        continue;
      }
      if (distance > attack.range) {
        delete contact.nextShotAt;
        continue;
      }
      if (attack.kind === "beam") {
        const relative = relativeBearing(ship, world.ship.heading, contact.position);
        world.shields.arcs[arcOf(relative)].drain += attack.drain;
      }
      // Stagger the first shot so a swarm doesn't fire in lockstep.
      contact.nextShotAt ??= world.time + rng.range(0, attack.interval);
      if (world.time + 1e-9 < contact.nextShotAt) continue;
      contact.nextShotAt += attack.interval;
      if (attack.kind === "gun" || attack.kind === "beam") {
        queueHit(world, contact, attack.damage);
        continue;
      }
      const salvo = (contact.salvosFired ?? 0) + 1;
      contact.salvosFired = salvo;
      const waveId = `${contact.id}-s${String(salvo)}`;
      for (let n = 1; n <= attack.count; n++) {
        const munition: Contact = {
          id: `${waveId}-${String(n)}`,
          kind: attack.munition,
          waveId,
          position: polar(contact.position, rng.range(0, 360), rng.range(0, LAUNCH_SCATTER)),
          velocity: { x: 0, y: 0 },
          detected: false,
          hull: enemyTypes[attack.munition].hull,
        };
        launched.push(munition);
        emit({
          type: "munitionLaunched",
          munitionId: munition.id,
          kind: munition.kind,
          launcherId: contact.id,
          position: { ...munition.position },
        });
      }
    }
    if (spent.size > 0) world.contacts = world.contacts.filter((c) => !spent.has(c.id));
    world.contacts.push(...launched);
  },
};
