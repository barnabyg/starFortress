/**
 * The engine's data model. Everything here is plain, serialisable data.
 *
 * `WorldState`, `Scenario`, `DomainEventMap` and `PlayerCommandMap` are interfaces so that
 * each system module can extend them with `declare module "../model.ts"` from its own file.
 * That keeps systems self-contained and lets them be added in parallel without editing
 * shared unions. See `systems/alert.ts` for an example.
 */
import type { EnemyTypeId, SizeClass } from "./data/enemies.ts";

/** Metres on the 2D gameplay plane. +y is north (bearing 000), +x is east (bearing 090). */
export interface Vec2 {
  x: number;
  y: number;
}

export interface ShipState {
  position: Vec2;
  /** Compass heading of the bow in degrees, 0 to 360. */
  heading: number;
}

/** Anything on the tactical plot. */
export interface Contact {
  id: string;
  kind: EnemyTypeId;
  waveId: string;
  position: Vec2;
  /** Metres per second. */
  velocity: Vec2;
  /** True once sensors have picked it up; undetected contacts are hidden from the player. */
  detected: boolean;
  /** Damage it can still take before it is destroyed (starts at its type's `hull`). */
  hull: number;
}

/** Mutable simulation state. Systems extend it via declaration merging. */
export interface WorldState {
  /** Ticks elapsed since the engagement started. */
  tick: number;
  /** Simulation seconds elapsed since the engagement started (the engagement clock). */
  time: number;
  ship: ShipState;
  contacts: Contact[];
}

export interface WaveSpec {
  id: string;
  enemy: EnemyTypeId;
  count: number;
  /** Compass bearing from the ship, degrees. */
  bearing: number;
  /** Distance from the ship, metres. */
  range: number;
  /** Simulation seconds after the engagement starts. */
  startTime: number;
  /** Half-width of the spawn fan in degrees; defaults to the enemy type's spread. */
  spread?: number;
  /** Hull each enemy in the wave starts with; defaults to the enemy type's. For short test fights. */
  hull?: number;
}

/** An engagement defined as data. Systems may add optional fields via declaration merging. */
export interface Scenario {
  id: string;
  name: string;
  waves: WaveSpec[];
}

/**
 * Domain events by type name. Each system adds its own entries. Every event also carries
 * `type` and `time` (see `DomainEvent`).
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- extended by systems via declaration merging; review if systems move to a central union.
export interface DomainEventMap {}

/**
 * Player commands by type name. Each system adds the commands it handles. Commands are data:
 * a seed plus the recorded command list replays an engagement exactly.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- extended by systems via declaration merging; review if systems move to a central union.
export interface PlayerCommandMap {}

/** Payload of an event or command that carries no data, e.g. `scram: NoPayload`. */
export interface NoPayload {
  _?: never;
}

type Tagged<M> = { [K in keyof M]: { type: K } & M[K] }[keyof M];

export type DomainEvent = Tagged<DomainEventMap> & { time: number };
export type PlayerCommand = Tagged<PlayerCommandMap>;

/** An event as a system emits it; the engine stamps the time. */
export type DomainEventInput = Tagged<DomainEventMap>;

export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/**
 * A contact as the player sees it. Until sensors identify it, `kind` is null and only its
 * `sizeClass` is known.
 */
export type ContactView = Omit<Contact, "kind"> & {
  kind: EnemyTypeId | null;
  identified: boolean;
  sizeClass: SizeClass;
  /**
   * True for a jamming phantom that sensors have seen through: it is marked false on the plot
   * until it is removed. Absent for real contacts and phantoms not yet seen through.
   */
  falseContact?: boolean;
};

/** The world as the player sees it: ground truth except for unidentified contacts. */
export type WorldView = Omit<WorldState, "contacts"> & { contacts: ContactView[] };

/** An immutable view of the world, safe to hold on to between frames. */
export type Snapshot = DeepReadonly<WorldView>;
