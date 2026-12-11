import { enemyTypes } from "../data/enemies.ts";
import { normaliseDegrees } from "../geometry.ts";
import type { WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { helmTuning } from "../tuning/helm.ts";
import { systemPerformance } from "./systemPerformance.ts";
import { addHeat } from "./heat.ts";
import { requestPower } from "./power.ts";
import { enemyMissFactor } from "./sensors.ts";

/**
 * Why the drive is or isn't working: `offline` the player (or venting) took it off line;
 * `damaged` its compartment is wrecked, crewless or airless (`systemPerformance` 0); `unpowered` no drive bus power.
 */
export type DriveStatus = "online" | "offline" | "unpowered" | "damaged";

export interface HelmState {
  /** Ordered heading, compass degrees; null once reached (or never ordered). */
  targetHeading: number | null;
  /** Current turn rate, degrees per second; positive turns clockwise (to starboard). */
  turnRate: number;
  /** Main-drive thrust ordered, 0 to 1. */
  thrustOrder: number;
  /** Main-drive thrust delivered this tick, 0 to 1 (capped by drive power and damage). */
  thrust: number;
  /** Chance an evadable enemy shot misses this tick (from thrust). */
  evasion: number;
  /** False while taken off line by the player (or by venting its compartment). */
  driveOnline: boolean;
  status: DriveStatus;
}

declare module "../model.ts" {
  interface WorldState {
    helm: HelmState;
  }
  interface Scenario {
    /** Ship heading at the start, compass degrees; defaults to 000. */
    startingHeading?: number;
  }
  interface PlayerCommandMap {
    /** Rotate the ship to a compass heading, the short way round. */
    setHeading: { heading: number };
    /** Main-drive thrust, 0 to 1. */
    setThrust: { thrust: number };
    /** Take the drive off line (no rotation, no thrust) or bring it back. */
    setDriveOnline: { online: boolean };
  }
  interface DomainEventMap {
    /** The ship finished rotating to its ordered heading. */
    headingReached: { heading: number };
  }
}

/** Signed difference a - b in degrees, in (-180, 180]. */
const signedDelta = (a: number, b: number): number => {
  const d = normaliseDegrees(a - b);
  return d > 180 ? d - 360 : d;
};

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Drive power wanted: none off line; otherwise enough for the thrust ordered, and never less
 * than the attitude thrusters need. The drive slider caps it.
 */
function requestDrivePower(world: WorldState): void {
  const state = world.helm;
  const t = helmTuning;
  requestPower(
    world,
    "drive",
    state.driveOnline ? Math.max(t.attitudePower, state.thrustOrder * t.thrustPower) : 0,
  );
}

/**
 * Helm: attitude thrusters rotate the ship to an ordered heading and the main drive gives
 * thrust (evasion) at a heat cost. Both need drive bus power, an on-line and undamaged drive.
 * Ticks after `power` and `heat` (reads throttled `delivered`) and before the weapons, so
 * they aim from this tick's heading.
 */
export const helm: System = {
  id: "helm",

  init(world, scenario) {
    world.ship.heading = normaliseDegrees(scenario.startingHeading ?? 0);
    world.helm = {
      targetHeading: null,
      turnRate: 0,
      thrustOrder: 0,
      thrust: 0,
      evasion: 0,
      driveOnline: true,
      status: "online",
    };
    requestDrivePower(world);
  },

  command(command, { world }) {
    const state = world.helm;
    switch (command.type) {
      case "setHeading":
        if (Number.isFinite(command.heading)) {
          state.targetHeading = normaliseDegrees(command.heading);
        }
        break;
      case "setThrust":
        if (Number.isFinite(command.thrust)) state.thrustOrder = clamp01(command.thrust);
        break;
      case "setDriveOnline":
        state.driveOnline = command.online;
        break;
      default:
        return;
    }
    requestDrivePower(world);
  },

  tick({ world, dt, emit }) {
    const state = world.helm;
    const t = helmTuning;
    const delivered = world.power.bus.drive.delivered;
    // Damage, crew and air losses in engineering degrade the drive.
    const health = systemPerformance(world, "drive");
    state.status = !state.driveOnline
      ? "offline"
      : health <= 0
        ? "damaged"
        : delivered <= 0
          ? "unpowered"
          : "online";
    const working = state.status === "online";

    state.turnRate = 0;
    if (state.targetHeading !== null && working) {
      const error = signedDelta(state.targetHeading, world.ship.heading);
      const maxStep = t.turnRate * Math.min(1, delivered / t.attitudePower) * health * dt;
      if (Math.abs(error) <= Math.max(maxStep, t.headingTolerance)) {
        world.ship.heading = state.targetHeading;
        state.targetHeading = null;
        emit({ type: "headingReached", heading: world.ship.heading });
      } else {
        const step = Math.sign(error) * maxStep;
        world.ship.heading = normaliseDegrees(world.ship.heading + step);
        state.turnRate = step / dt;
      }
    }

    const ceiling = working ? Math.min(1, delivered / t.thrustPower) * health : 0;
    state.thrust = Math.min(state.thrustOrder, ceiling);
    state.evasion = state.thrust * t.maxEvasion;
    addHeat(world, state.thrust * t.thrustHeatPerSecond * dt);
  },
};

/**
 * Hit-resolution stage: thrust makes some enemy shots miss. Ticks after `enemyAttacks` and
 * before `shields`; a dodged hit is dropped before it reaches the shields or hull.
 */
export const evasion: System = {
  id: "evasion",

  tick({ world, rng }) {
    // Active sensors tell enemy gunners exactly where we are: evasion counts for less.
    const chance = world.helm.evasion * enemyMissFactor(world);
    if (chance <= 0) return;
    world.pendingHits = world.pendingHits.filter((hit) => {
      const factor = helmTuning.evasionFactor[enemyTypes[hit.sourceKind].attack.kind];
      return factor <= 0 || rng.next() >= chance * factor;
    });
  },
};
