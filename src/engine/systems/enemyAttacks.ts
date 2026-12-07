import { queueHit } from "../combat.ts";
import { enemyTypes } from "../data/enemies.ts";
import { range } from "../geometry.ts";
import type { System } from "../system.ts";
import { combatTuning } from "../tuning/combat.ts";

declare module "../model.ts" {
  interface Contact {
    /** Gun attackers: simulation time of the next shot. Set when it first comes in range. */
    nextShotAt?: number;
  }
}

/**
 * Enemy fire. Gun attackers shoot on a cycle while in range; impact munitions hit when they
 * reach the hull and are used up. Hits are queued for `hull` (and any stage in between).
 * Ticks after our weapons, so PD gets its last chance at a missile before it strikes.
 */
export const enemyAttacks: System = {
  id: "enemyAttacks",

  tick({ world, rng }) {
    const ship = world.ship.position;
    const spent = new Set<string>();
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
      // Stagger the first shot so a swarm doesn't fire in lockstep.
      contact.nextShotAt ??= world.time + rng.range(0, attack.interval);
      if (world.time + 1e-9 < contact.nextShotAt) continue;
      queueHit(world, contact, attack.damage);
      contact.nextShotAt += attack.interval;
    }
    if (spent.size > 0) world.contacts = world.contacts.filter((c) => !spent.has(c.id));
  },
};
