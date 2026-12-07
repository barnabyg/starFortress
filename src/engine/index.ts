/** Public interface of the simulation engine. Import engine code from here only. */
export { createEngagement, type Engagement, type EngagementOptions } from "./engine.ts";
export type {
  Contact,
  DeepReadonly,
  DomainEvent,
  PlayerCommand,
  Scenario,
  ShipState,
  Snapshot,
  Vec2,
  WaveSpec,
} from "./model.ts";
export { enemyTypes, type EnemyType, type EnemyTypeId } from "./data/enemies.ts";
export { bearing, range, polar, normaliseDegrees } from "./geometry.ts";
export { TICK_HZ } from "./tuning/core.ts";
export type { AlertCondition } from "./systems/alert.ts";
export {
  busSystemIds,
  type BusLine,
  type BusSystemId,
  type PowerState,
  type ReactorMode,
  type ReactorState,
  type ReactorStatus,
} from "./systems/power.ts";
export { powerTuning } from "./tuning/power.ts";
