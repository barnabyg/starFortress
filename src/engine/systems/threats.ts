import { enemyTypes, type EnemyTypeId } from "../data/enemies.ts";
import { polar } from "../geometry.ts";
import type { System } from "../system.ts";

declare module "../model.ts" {
  interface WaveSpec {
    /**
     * Where `bearing` and `range` are measured from; the ship if absent. A carrier's launches
     * come from the carrier.
     */
    origin?: Vec2;
  }
  interface WorldState {
    /** IDs of waves that have been released. */
    wavesArrived: string[];
    /**
     * Waves due to arrive: the scenario's timed waves, plus each wave the threat director
     * releases as it releases it.
     */
    scheduledWaves: WaveSpec[];
    /** True while the threat director still has waves to release. */
    wavesToCome: boolean;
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

/** Brings in scheduled waves on time and leaves flying them to `enemyMovement`. */
export const threats: System = {
  id: "threats",

  init(world, scenario) {
    world.wavesArrived = [];
    world.scheduledWaves = structuredClone(scenario.waves);
    world.wavesToCome = false;
  },

  tick({ world, rng, emit }) {
    for (const wave of world.scheduledWaves) {
      if (world.time < wave.startTime || world.wavesArrived.includes(wave.id)) continue;
      world.wavesArrived.push(wave.id);
      const type = enemyTypes[wave.enemy];
      const spread = wave.spread ?? type.spawnSpread;
      const from = wave.origin ?? world.ship.position;
      for (let n = 0; n < wave.count; n++) {
        const at = polar(
          from,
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
          hull: wave.hull ?? type.hull,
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
  },
};
