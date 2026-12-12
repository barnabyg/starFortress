import type { DomainEventInput, PlayerCommand, Scenario, WorldState, WorldView } from "./model.ts";
import type { Rng } from "./rng.ts";

export interface SystemContext {
  readonly world: WorldState;
  readonly scenario: Scenario;
  /** This system's own random stream. */
  readonly rng: Rng;
  /** Seconds per tick. */
  readonly dt: number;
  readonly emit: (event: DomainEventInput) => void;
}

/**
 * One simulation system (threats, sensors, power, shields, ...). Systems run once per tick
 * in registry order (`systems/index.ts`) and talk to each other only through `world`.
 */
export interface System {
  readonly id: string;
  /**
   * Keeps ticking (and taking commands) through the repair window after a victory. Every other
   * system stops at the last kill.
   */
  readonly runsInRepairWindow?: boolean;
  /** Add this system's initial state to the world. */
  init?(world: WorldState, scenario: Scenario): void;
  /** Called at the start of a tick for every queued player command; ignore unknown types. */
  command?(command: PlayerCommand, ctx: SystemContext): void;
  tick(ctx: SystemContext): void;
  /**
   * Shape what the player sees: adjust `view`, a private copy of the world made for one
   * snapshot (e.g. sensors hide unidentified contacts' kinds). Runs in registry order.
   */
  view?(view: WorldView): void;
}
