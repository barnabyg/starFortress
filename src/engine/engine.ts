import type {
  ContactView,
  DomainEvent,
  DomainEventInput,
  PlayerCommand,
  Scenario,
  Snapshot,
  WorldState,
  WorldView,
} from "./model.ts";
import { deriveRng } from "./rng.ts";
import type { System, SystemContext } from "./system.ts";
import { systems as defaultSystems } from "./systems/index.ts";
import { sizeClassOf } from "./data/enemies.ts";
import { TICK_HZ, TICK_SECONDS } from "./tuning/core.ts";

/** A running battle. The whole engine interface: commands in, time in, snapshot and events out. */
export interface Engagement {
  /** Queue a player command; it takes effect at the start of the next tick. */
  submit(command: PlayerCommand): void;
  /**
   * Advance by `seconds` of caller (real) time, scaled by the time scale. The simulation always
   * runs whole fixed ticks, so the outcome depends only on simulated time, never on how it was
   * sliced or scaled.
   */
  advance(seconds: number): void;
  /** Simulation seconds per real second: 1 normal, 0.1 cut-scene slow motion, 0 paused. */
  setTimeScale(scale: number): void;
  snapshot(): Snapshot;
  /** Domain events emitted since the last drain, oldest first. */
  drainEvents(): DomainEvent[];
}

export interface EngagementOptions {
  /** Override the system list (tests only). */
  systems?: readonly System[];
}

/** Tolerance so that float sums such as 10 × 0.1 s still complete the final tick. */
const TICK_EPSILON = 1e-6;

export function createEngagement(
  scenario: Scenario,
  seed: number,
  options: EngagementOptions = {},
): Engagement {
  const systems = options.systems ?? defaultSystems;
  const world = {
    tick: 0,
    time: 0,
    ship: { position: { x: 0, y: 0 }, heading: 0 },
    contacts: [],
  } as Partial<WorldState> as WorldState;
  for (const system of systems) system.init?.(world, scenario);

  let pending: DomainEvent[] = [];
  let queued: PlayerCommand[] = [];
  let timeScale = 1;
  let accumulatedTicks = 0;

  const emit = (event: DomainEventInput): void => {
    pending.push({ ...event, time: world.time });
  };
  const running = systems.map((system) => {
    const ctx: SystemContext = {
      world,
      scenario,
      rng: deriveRng(seed, system.id),
      dt: TICK_SECONDS,
      emit,
    };
    return { system, ctx };
  });

  const step = (): void => {
    world.tick += 1;
    world.time = world.tick / TICK_HZ;
    const commands = queued;
    queued = [];
    // In the repair window after a victory only damage control and what it needs run on.
    const active = world.repairWindow
      ? running.filter(({ system }) => system.runsInRepairWindow)
      : running;
    for (const command of commands) {
      for (const { system, ctx } of active) system.command?.(command, ctx);
    }
    for (const { system, ctx } of active) system.tick(ctx);
  };

  return {
    submit(command) {
      queued.push(structuredClone(command));
    },
    advance(seconds) {
      if (!(seconds > 0)) return;
      accumulatedTicks += seconds * timeScale * TICK_HZ;
      while (accumulatedTicks >= 1 - TICK_EPSILON) {
        // A won or lost engagement is over: time stops.
        if (world.outcome) {
          accumulatedTicks = 0;
          break;
        }
        accumulatedTicks -= 1;
        step();
      }
      if (accumulatedTicks < 0) accumulatedTicks = 0;
    },
    setTimeScale(scale) {
      if (!(scale >= 0) || !Number.isFinite(scale)) throw new RangeError(`Bad time scale ${scale}`);
      timeScale = scale;
    },
    snapshot() {
      const view = groundTruthView(structuredClone(world));
      for (const system of systems) system.view?.(view);
      return deepFreeze(view);
    },
    drainEvents() {
      const drained = pending;
      pending = [];
      return drained;
    },
  };
}

/**
 * A world copy as a player view before any system has had its say: every contact identified,
 * with its size class.
 */
function groundTruthView(world: WorldState): WorldView {
  const contacts = world.contacts.map((contact): ContactView => ({
    ...contact,
    identified: true,
    sizeClass: sizeClassOf(contact.kind),
  }));
  return { ...world, contacts };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
