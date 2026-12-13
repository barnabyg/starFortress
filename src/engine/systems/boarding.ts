import { boardingPoints, type CompartmentId } from "../data/compartments.ts";
import { enemyTypes, type EnemyType, type EnemyTypeId } from "../data/enemies.ts";
import { arcOf, range, relativeBearing, type Arc } from "../geometry.ts";
import type { System } from "../system.ts";
import { boardCompartment } from "./damageControl.ts";

declare module "../model.ts" {
  interface DomainEventMap {
    /**
     * A boarding tender reached the hull on `arc` and attached its pod: `boarders` are now in
     * `compartment`. The tender is spent.
     */
    boardingPodAttached: {
      contactId: string;
      kind: EnemyTypeId;
      arc: Arc;
      compartment: CompartmentId;
      boarders: number;
      position: Vec2;
    };
  }
}

/** Slack on reaching contact range, metres: movement stops exactly at the standoff range. */
const CONTACT_SLACK = 1;

/**
 * Docking: a contact with the `dock` behaviour that has closed to its contact range attaches a
 * boarding pod on the arc it came in on, puts its boarders into the compartment nearest that
 * arc and is spent. Ticks after `enemyMovement`, so a tender killed before it docks (on any
 * earlier tick) puts no one aboard.
 */
export const boarding: System = {
  id: "boarding",

  tick(ctx) {
    const { world, emit } = ctx;
    const ship = world.ship.position;
    const docked = new Set<string>();
    for (const contact of world.contacts) {
      const type: EnemyType = enemyTypes[contact.kind];
      if (type.movement.kind !== "dock") continue;
      if (range(contact.position, ship) > type.standoffRange + CONTACT_SLACK) continue;
      const arc = arcOf(relativeBearing(ship, world.ship.heading, contact.position));
      const compartment = boardingPoints[arc];
      const boarders = type.boarders ?? 0;
      docked.add(contact.id);
      emit({
        type: "boardingPodAttached",
        contactId: contact.id,
        kind: contact.kind,
        arc,
        compartment,
        boarders,
        position: { ...contact.position },
      });
      boardCompartment(ctx, compartment, boarders);
    }
    if (docked.size > 0) world.contacts = world.contacts.filter((c) => !docked.has(c.id));
  },
};
