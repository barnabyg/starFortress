import type { EnemyTypeId } from "../data/enemies.ts";
import { bearing, range } from "../geometry.ts";
import type { System } from "../system.ts";
import { sensorTuning } from "../tuning/sensors.ts";

declare module "../model.ts" {
  interface DomainEventMap {
    contactDetected: {
      contactId: string;
      kind: EnemyTypeId;
      bearing: number;
      range: number;
      position: Vec2;
    };
  }
}

/** Marks contacts as detected when they come inside sensor range. */
export const sensors: System = {
  id: "sensors",

  tick({ world, emit }) {
    const ship = world.ship.position;
    for (const contact of world.contacts) {
      if (contact.detected) continue;
      const distance = range(ship, contact.position);
      if (distance > sensorTuning.detectionRange) continue;
      contact.detected = true;
      emit({
        type: "contactDetected",
        contactId: contact.id,
        kind: contact.kind,
        bearing: bearing(ship, contact.position),
        range: distance,
        position: { ...contact.position },
      });
    }
  },
};
