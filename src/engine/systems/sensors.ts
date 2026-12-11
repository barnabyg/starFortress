import { sizeClassOf, type EnemyTypeId, type SizeClass } from "../data/enemies.ts";
import { bearing, range } from "../geometry.ts";
import type { WorldState, WorldView } from "../model.ts";
import type { System } from "../system.ts";
import { sensorTuning } from "../tuning/sensors.ts";

/**
 * Passive sensors listen; active sensors also emit, seeing further and identifying faster but
 * telling every enemy exactly where we are.
 */
export type SensorMode = "passive" | "active";

/** Sensor state in the world. */
export interface SensorState {
  /** Passive or active sensing; the player switches it. */
  mode: SensorMode;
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
  interface PlayerCommandMap {
    /** Switch the sensors passive or active. */
    setSensorMode: { mode: SensorMode };
  }
  interface DomainEventMap {
    /** The sensors switched mode (the player's order took effect). */
    sensorModeChanged: { mode: SensorMode };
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

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Detection range for a contact of `size` at sensor `effectiveness` in `mode`, metres. */
export const detectionRange = (effectiveness: number, size: SizeClass, mode: SensorMode): number =>
  sensorTuning.detectionRange *
  sensorTuning.sizeSignature[size] *
  sensorTuning.mode[mode].range *
  (sensorTuning.passiveFloor + (1 - sensorTuning.passiveFloor) * effectiveness);

/**
 * How much of every enemy miss chance (difficulty misses, evasive thrust) survives in the
 * current sensor mode: below 1 while active, so more enemy shots land.
 */
export const enemyMissFactor = (world: WorldState): number =>
  sensorTuning.mode[world.sensors.mode].enemyMiss;

/**
 * Multiplier on the damage of every enemy hit in the current sensor mode: above 1 while
 * active (enemy gunners find our weak points), so active costs hull on every difficulty.
 */
export const enemyDamageFactor = (world: WorldState): number =>
  sensorTuning.mode[world.sensors.mode].enemyDamage;

/**
 * Detects contacts inside a range set by sensor power, damage and the contact's signature,
 * then identifies them over time (faster with more power, bigger signatures and closer range).
 */
export const sensors: System = {
  id: "sensors",

  init(world, scenario) {
    world.sensors = {
      mode: "passive",
      effectiveness: 0,
      damage: clamp(scenario.sensorDamage ?? 0, 0, 1),
      detectionRange: 0,
      identification: {},
    };
  },

  command(command, { world, emit }) {
    if (command.type !== "setSensorMode") return;
    const state = world.sensors;
    if (command.mode === state.mode || !(command.mode in sensorTuning.mode)) return;
    state.mode = command.mode;
    emit({ type: "sensorModeChanged", mode: command.mode });
  },

  tick({ world, dt, emit }) {
    const state = world.sensors;
    const mode = sensorTuning.mode[state.mode];
    const delivered = world.power.bus.sensors.delivered;
    state.effectiveness =
      clamp(delivered / sensorTuning.fullPower, 0, sensorTuning.maxBoost) * (1 - state.damage);
    state.detectionRange = detectionRange(state.effectiveness, "medium", state.mode);

    // Jamming slows identification (read defensively: narrow test engagements may lack it).
    const jammedIdentify = (world as Partial<WorldState>).jamming?.identifyFactor ?? 1;
    const ship = world.ship.position;
    const live: Record<string, number> = {};
    for (const contact of world.contacts) {
      const size = sizeClassOf(contact.kind);
      const reach = detectionRange(state.effectiveness, size, state.mode);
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
          closeness *
          mode.identify *
          jammedIdentify) /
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

  /** The player sees only what sensors have identified: other contacts lose their `kind`. */
  view(view: WorldView) {
    for (const contact of view.contacts) {
      contact.identified = (view.sensors.identification[contact.id] ?? 0) >= 1;
      if (!contact.identified) contact.kind = null;
    }
  },
};
