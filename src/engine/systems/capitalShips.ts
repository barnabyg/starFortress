import { queueHit } from "../combat.ts";
import { enemyTypes, type EnemyType, type EnemyTypeId, type SizeClass } from "../data/enemies.ts";
import { arcOf, bearing, range, relativeBearing, type Arc } from "../geometry.ts";
import type { System } from "../system.ts";
import { sizeClassOf } from "./sensors.ts";

/** A main gun mid-charge, as the plot and announcer see it. Times in simulation seconds. */
export interface MainGunCharge {
  chargeStartedAt: number;
  firesAt: number;
}

declare module "../model.ts" {
  interface Contact {
    /** Set while its main gun is charging; cleared when it fires. */
    mainGun?: MainGunCharge;
    /** Main-gun ships: when the next charge starts. Set when it first comes in range. */
    nextMainGunChargeAt?: number;
    /** Jump arrivals: true once the grav wake has been reported. */
    jumped?: boolean;
  }
  interface DomainEventMap {
    /** A capital ship dropped out of FTL: a grav wake anyone can see, whatever sensors say. */
    jumpArrived: {
      contactId: string;
      kind: EnemyTypeId;
      sizeClass: SizeClass;
      bearing: number;
      range: number;
      position: Vec2;
    };
    /** A main gun started its visible charge; it fires at `firesAt` on whatever arc faces it. */
    mainGunCharging: {
      contactId: string;
      kind: EnemyTypeId;
      firesAt: number;
      bearing: number;
      range: number;
      position: Vec2;
    };
    /** The main-gun shot; its `hitTaken` follows (unless evaded) with `rawDamage` = the gun's damage. */
    mainGunFired: { contactId: string; kind: EnemyTypeId; arc: Arc; position: Vec2 };
  }
}

/**
 * Capital ships: reports jump arrivals and runs main guns (charge, then one heavy shot on the
 * arc facing the gun when it fires). Ticks after `enemyAttacks` and before the hit-resolution
 * stages (evasion, shields...), which treat the shot like the ship's other guns.
 */
export const capitalShips: System = {
  id: "capitalShips",

  tick({ world, emit }) {
    const ship = world.ship.position;
    for (const contact of world.contacts) {
      const type: EnemyType = enemyTypes[contact.kind];
      const where = {
        bearing: bearing(ship, contact.position),
        range: range(ship, contact.position),
        position: { ...contact.position },
      };
      if (type.arrival === "jump" && contact.jumped !== true) {
        contact.jumped = true;
        emit({
          type: "jumpArrived",
          contactId: contact.id,
          kind: contact.kind,
          sizeClass: sizeClassOf(contact.kind),
          ...where,
        });
      }

      const gun = type.mainGun;
      if (!gun) continue;
      const charge = contact.mainGun;
      if (charge) {
        if (world.time + 1e-9 < charge.firesAt) continue;
        delete contact.mainGun;
        contact.nextMainGunChargeAt = world.time + gun.cooldown;
        const arc = arcOf(relativeBearing(ship, world.ship.heading, contact.position));
        emit({
          type: "mainGunFired",
          contactId: contact.id,
          kind: contact.kind,
          arc,
          position: where.position,
        });
        queueHit(world, contact, gun.damage);
        continue;
      }
      if (where.range > gun.range) continue;
      contact.nextMainGunChargeAt ??= world.time + gun.firstChargeDelay;
      if (world.time + 1e-9 < contact.nextMainGunChargeAt) continue;
      contact.mainGun = { chargeStartedAt: world.time, firesAt: world.time + gun.chargeTime };
      emit({
        type: "mainGunCharging",
        contactId: contact.id,
        kind: contact.kind,
        firesAt: contact.mainGun.firesAt,
        ...where,
      });
    }
  },
};
