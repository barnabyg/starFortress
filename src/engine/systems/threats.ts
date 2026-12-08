import { enemyTypes, type EnemyTypeId } from "../data/enemies.ts";
import { bearing, polar, range } from "../geometry.ts";
import type { System } from "../system.ts";

declare module "../model.ts" {
  interface WorldState {
    /** IDs of waves that have been released. */
    wavesArrived: string[];
  }
  interface DomainEventMap {
    waveArrived: {
      waveId: string;
      enemy: EnemyTypeId;
      count: number;
      bearing: number;
      range: number;
    };
    /** A missile (or other munition) is in flight. `launcherId` is null for scripted salvos. */
    munitionLaunched: {
      munitionId: string;
      kind: EnemyTypeId;
      launcherId: string | null;
      position: Vec2;
    };
  }
}

/** Releases scenario waves on schedule and flies enemies towards the ship. */
export const threats: System = {
  id: "threats",

  init(world) {
    world.wavesArrived = [];
  },

  tick({ world, scenario, rng, dt, emit }) {
    for (const wave of scenario.waves) {
      if (world.time < wave.startTime || world.wavesArrived.includes(wave.id)) continue;
      world.wavesArrived.push(wave.id);
      const type = enemyTypes[wave.enemy];
      const spread = wave.spread ?? type.spawnSpread;
      for (let n = 0; n < wave.count; n++) {
        const at = polar(
          world.ship.position,
          wave.bearing + rng.range(-spread, spread),
          wave.range * (1 + rng.range(-type.rangeJitter, type.rangeJitter)),
        );
        const id = `${wave.id}-${n + 1}`;
        world.contacts.push({
          id,
          kind: wave.enemy,
          waveId: wave.id,
          position: at,
          velocity: { x: 0, y: 0 },
          detected: false,
          hull: type.hull,
        });
        if (type.category === "munition") {
          emit({
            type: "munitionLaunched",
            munitionId: id,
            kind: wave.enemy,
            launcherId: null,
            position: { ...at },
          });
        }
      }
      emit({
        type: "waveArrived",
        waveId: wave.id,
        enemy: wave.enemy,
        count: wave.count,
        bearing: wave.bearing,
        range: wave.range,
      });
    }

    const ship = world.ship.position;
    for (const contact of world.contacts) {
      const type = enemyTypes[contact.kind];
      const distance = range(contact.position, ship);
      if (distance <= type.standoffRange) {
        contact.velocity = { x: 0, y: 0 };
        continue;
      }
      const step = Math.min(type.speed * dt, distance - type.standoffRange);
      const heading = bearing(contact.position, ship);
      const next = polar(contact.position, heading, step);
      contact.velocity = {
        x: (next.x - contact.position.x) / dt,
        y: (next.y - contact.position.y) / dt,
      };
      contact.position = next;
    }
  },
};
