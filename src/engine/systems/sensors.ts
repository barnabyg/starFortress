import { enemyTypes, type EnemyType, type EnemyTypeId, type SizeClass } from "../data/enemies.ts";
import { bearing, range } from "../geometry.ts";
import type { ContactView, WorldState, WorldView } from "../model.ts";
import type { System } from "../system.ts";
import { sensorTuning } from "../tuning/sensors.ts";

/** Sensor state in the world. */
export interface SensorState {
  /**
   * Combined power and damage factor, 0 to `sensorTuning.maxBoost`: delivered bus power over
   * `fullPower`, times (1 - damage).
   */
  effectiveness: number;
  /** 0 intact to 1 wrecked. The compartment ticket raises it; a scenario can start it high. */
  damage: number;
  /** Current detection range for a medium-signature contact, metres (for the plot). */
  detectionRange: number;
  /** Identification progress per detected contact id, 0 to 1; 1 means identified. */
  identification: Record<string, number>;
}

declare module "../model.ts" {
  interface WorldState {
    sensors: SensorState;
  }
  interface Scenario {
    /** Sensor damage at the start of the engagement, 0 to 1 (carried-over damage). */
    sensorDamage?: number;
  }
  interface DomainEventMap {
    /** Sensors picked up a contact. Its type is not known yet: only its size class. */
    contactDetected: {
      contactId: string;
      sizeClass: SizeClass;
      bearing: number;
      range: number;
      position: Vec2;
    };
    /** Sensors resolved what a detected contact is. */
    contactIdentified: {
      contactId: string;
      kind: EnemyTypeId;
      bearing: number;
      range: number;
      position: Vec2;
    };
  }
}

export const sizeClassOf = (kind: EnemyTypeId): SizeClass => {
  const type: EnemyType = enemyTypes[kind];
  return type.sizeClass ?? "medium";
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Detection range for a contact of `size` at sensor `effectiveness`, metres. */
const detectionRange = (effectiveness: number, size: SizeClass): number =>
  sensorTuning.detectionRange *
  sensorTuning.sizeSignature[size] *
  (sensorTuning.passiveFloor + (1 - sensorTuning.passiveFloor) * effectiveness);

/**
 * Detects contacts inside a range set by sensor power, damage and the contact's signature,
 * then identifies them over time (faster with more power, bigger signatures and closer range).
 */
export const sensors: System = {
  id: "sensors",

  init(world, scenario) {
    world.sensors = {
      effectiveness: 0,
      damage: clamp(scenario.sensorDamage ?? 0, 0, 1),
      detectionRange: 0,
      identification: {},
    };
  },

  tick({ world, dt, emit }) {
    const state = world.sensors;
    const delivered = world.power.bus.sensors.delivered;
    state.effectiveness =
      clamp(delivered / sensorTuning.fullPower, 0, sensorTuning.maxBoost) * (1 - state.damage);
    state.detectionRange = detectionRange(state.effectiveness, "medium");

    const ship = world.ship.position;
    const live: Record<string, number> = {};
    for (const contact of world.contacts) {
      const size = sizeClassOf(contact.kind);
      const reach = detectionRange(state.effectiveness, size);
      const distance = range(ship, contact.position);
      const where = {
        bearing: bearing(ship, contact.position),
        range: distance,
        position: { ...contact.position },
      };
      if (!contact.detected) {
        if (distance > reach) continue;
        contact.detected = true;
        emit({ type: "contactDetected", contactId: contact.id, sizeClass: size, ...where });
      }

      const before = state.identification[contact.id] ?? 0;
      if (before >= 1) {
        live[contact.id] = 1;
        continue;
      }
      const closeness = clamp(reach / Math.max(distance, 1), 1, sensorTuning.maxClosenessBonus);
      const rate =
        (Math.max(sensorTuning.identifyFloor, state.effectiveness) *
          sensorTuning.sizeSignature[size] *
          closeness) /
        sensorTuning.identifyTime;
      const progress = Math.min(1, before + rate * dt);
      live[contact.id] = progress;
      if (progress >= 1) {
        emit({ type: "contactIdentified", contactId: contact.id, kind: contact.kind, ...where });
      }
    }
    // Forget contacts that are gone.
    state.identification = live;
  },
};

/**
 * The player's view of a world clone: unidentified contacts lose their `kind` and show only a
 * size class. Without the sensors system (custom test systems) everything counts as identified.
 */
export function playerView(world: WorldState): WorldView {
  const state = world.sensors as SensorState | undefined;
  const contacts = world.contacts.map((contact): ContactView => {
    const identified = !state || (state.identification[contact.id] ?? 0) >= 1;
    return {
      ...contact,
      kind: identified ? contact.kind : null,
      identified,
      sizeClass: sizeClassOf(contact.kind),
    };
  });
  return { ...world, contacts };
}
