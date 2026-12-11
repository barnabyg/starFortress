import {
  enemyTypes,
  sizeClassOf,
  type EnemyType,
  type EnemyTypeId,
  type SizeClass,
} from "../data/enemies.ts";
import { bearing, polar, range } from "../geometry.ts";
import type { Contact, ContactView, Vec2, WorldState, WorldView } from "../model.ts";
import type { System } from "../system.ts";
import { combatTuning } from "../tuning/combat.ts";
import { sensorTuning } from "../tuning/sensors.ts";
import { detectionRange } from "./sensors.ts";

/** A false contact jamming puts on the plot. To the player it looks like any unknown contact. */
export interface Phantom {
  id: string;
  /** The real contact's wave it was placed beside, so the plot groups it with that wave. */
  waveId: string;
  /** The kind of the real contact it mimics: it stops where that kind would. */
  mimics: EnemyTypeId;
  sizeClass: SizeClass;
  position: Vec2;
  /** Copied from the real contact it mimics, so it moves like one. */
  velocity: Vec2;
  /** Progress towards seeing through it, 0 to 1. */
  identification: number;
  /** When sensors saw through it (it is then marked false on the plot); null before. */
  exposedAt: number | null;
}

/** Jamming state: what the strongest jammer in range does to us this tick. */
export interface JammingState {
  /** True while any jammer has us in range. */
  jammed: boolean;
  /** The jammer setting the effects; null when not jammed. */
  sourceId: string | null;
  /** Multiplier on PD effectiveness, 1 when not jammed. */
  pdFactor: number;
  /** Multiplier on identification speed, 1 when not jammed. */
  identifyFactor: number;
  phantoms: Phantom[];
  /** Seconds of jamming towards the next phantom. */
  phantomClock: number;
  /** Phantoms made so far (names the next one). */
  phantomsMade: number;
}

declare module "../model.ts" {
  interface WorldState {
    jamming: JammingState;
  }
  interface DomainEventMap {
    /** A jammer has us in range: phantoms appear, PD and identification suffer. */
    jammingStarted: { jammerId: string; bearing: number; position: Vec2 };
    /** No jammer has us in range any more. */
    jammingStopped: { _?: never };
    /** Sensors saw through a phantom contact; it is marked false, then removed. */
    phantomExposed: { contactId: string; position: Vec2 };
  }
}

interface Jammer {
  contact: Contact;
  jamming: NonNullable<EnemyType["jamming"]>;
}

/** The jammer with the strongest effect that has `world`'s ship in range, if any. */
function strongestJammer(world: WorldState): Jammer | undefined {
  let best: Jammer | undefined;
  for (const contact of world.contacts) {
    const type: EnemyType = enemyTypes[contact.kind];
    const jamming = type.jamming;
    if (!jamming || range(contact.position, world.ship.position) > jamming.range) continue;
    const strength = jamming.pdPenalty + jamming.identifyPenalty;
    if (!best || strength > best.jamming.pdPenalty + best.jamming.identifyPenalty) {
      best = { contact, jamming };
    }
  }
  return best;
}

/**
 * Whether a phantom has gone where the contact it mimics never would: inside that kind's
 * standoff range (impact range for munitions) or out beyond sensor range (with room for the
 * range scatter it was placed with). Sensors are read defensively, as narrow test engagements
 * may lack them.
 */
function phantomSpent(world: WorldState, phantom: Phantom): boolean {
  const distance = range(world.ship.position, phantom.position);
  const stopsAt = Math.max(enemyTypes[phantom.mimics].standoffRange, combatTuning.impactRange);
  if (distance <= stopsAt) return true;
  const sensors = (world as Partial<WorldState>).sensors;
  if (!sensors) return false;
  const reach = detectionRange(sensors.effectiveness, phantom.sizeClass, sensors.mode);
  return distance > reach * (1 + sensorTuning.phantomRangeScatter);
}

/**
 * Enemy jamming. While a jammer has the ship in range, PD and identification lose a share of
 * their effectiveness and phantom contacts appear near the bearings of real ones; active
 * sensors let less of every effect through (`sensorTuning.mode[mode].jamming`). Sensors see
 * through a phantom over time; it is then marked false and soon removed from the plot. A phantom
 * also goes once it flies where what it mimics never would (see `phantomSpent`).
 * Ticks after `sensors` (which reads its identification factor a tick late) and before `pd`;
 * its view runs after the sensors' view, so phantoms keep their own identification.
 */
export const jamming: System = {
  id: "jamming",

  init(world) {
    world.jamming = {
      jammed: false,
      sourceId: null,
      pdFactor: 1,
      identifyFactor: 1,
      phantoms: [],
      phantomClock: 0,
      phantomsMade: 0,
    };
  },

  tick({ world, dt, rng, emit }) {
    const state = world.jamming;
    const ship = world.ship.position;
    const sensors = (world as Partial<WorldState>).sensors;
    const mode = sensorTuning.mode[sensors?.mode ?? "passive"];
    const source = strongestJammer(world);
    const leak = source ? mode.jamming : 0;

    if (source && !state.jammed) {
      emit({
        type: "jammingStarted",
        jammerId: source.contact.id,
        bearing: bearing(ship, source.contact.position),
        position: { ...source.contact.position },
      });
    } else if (!source && state.jammed) {
      emit({ type: "jammingStopped" });
    }
    state.jammed = source !== undefined;
    state.sourceId = source?.contact.id ?? null;
    state.pdFactor = 1 - (source?.jamming.pdPenalty ?? 0) * leak;
    state.identifyFactor = 1 - (source?.jamming.identifyPenalty ?? 0) * leak;

    // Phantoms drift like the contacts they mimic; sensors see through them over time.
    const rate =
      (Math.max(sensorTuning.identifyFloor, sensors?.effectiveness ?? 1) *
        mode.identify *
        state.identifyFactor) /
      sensorTuning.phantomIdentifyTime;
    for (const phantom of state.phantoms) {
      phantom.position.x += phantom.velocity.x * dt;
      phantom.position.y += phantom.velocity.y * dt;
      if (phantom.exposedAt !== null) continue;
      phantom.identification = Math.min(1, phantom.identification + rate * dt);
      if (phantom.identification >= 1) {
        phantom.exposedAt = world.time;
        emit({ type: "phantomExposed", contactId: phantom.id, position: { ...phantom.position } });
      }
    }
    state.phantoms = state.phantoms.filter(
      (p) =>
        !phantomSpent(world, p) &&
        (p.exposedAt === null || world.time - p.exposedAt < sensorTuning.falseContactLinger - 1e-9),
    );

    if (!source) {
      state.phantomClock = 0;
      return;
    }
    state.phantomClock += leak * dt;
    if (state.phantomClock < source.jamming.phantomInterval) return;
    state.phantomClock -= source.jamming.phantomInterval;
    const hidden = state.phantoms.filter((p) => p.exposedAt === null).length;
    const real = world.contacts.filter((c) => c.detected);
    const mimic = real[Math.floor(rng.next() * real.length)];
    if (!mimic || hidden >= source.jamming.maxPhantoms) return;
    state.phantomsMade += 1;
    state.phantoms.push({
      id: `phantom-${String(state.phantomsMade)}`,
      waveId: mimic.waveId,
      mimics: mimic.kind,
      sizeClass: sizeClassOf(mimic.kind),
      position: polar(
        ship,
        bearing(ship, mimic.position) +
          rng.range(-sensorTuning.phantomBearingScatter, sensorTuning.phantomBearingScatter),
        range(ship, mimic.position) *
          (1 + rng.range(-sensorTuning.phantomRangeScatter, sensorTuning.phantomRangeScatter)),
      ),
      velocity: { ...mimic.velocity },
      identification: 0,
      exposedAt: null,
    });
  },

  /** Phantoms join the plot as unknown contacts; exposed ones are marked false. */
  view(view: WorldView) {
    for (const phantom of view.jamming.phantoms) {
      const exposed = phantom.exposedAt !== null;
      const contact: ContactView = {
        id: phantom.id,
        kind: null,
        waveId: phantom.waveId,
        position: { ...phantom.position },
        velocity: { ...phantom.velocity },
        detected: true,
        hull: 0,
        identified: exposed,
        sizeClass: phantom.sizeClass,
        ...(exposed && { falseContact: true }),
      };
      view.contacts.push(contact);
    }
  },
};
