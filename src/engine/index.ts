/** Public interface of the simulation engine. Import engine code from here only. */
export { createEngagement, type Engagement, type EngagementOptions } from "./engine.ts";
export type {
  Contact,
  ContactView,
  DeepReadonly,
  DomainEvent,
  PlayerCommand,
  Scenario,
  ShipState,
  Snapshot,
  Vec2,
  WaveSpec,
  WorldView,
} from "./model.ts";
export { enemyTypes, type EnemyType, type EnemyTypeId, type SizeClass } from "./data/enemies.ts";
export { sizeClassOf, type SensorState } from "./systems/sensors.ts";
export { sensorTuning } from "./tuning/sensors.ts";
export {
  arcOf,
  bearing,
  normaliseDegrees,
  polar,
  range,
  relativeBearing,
  timeToImpact,
  type Arc,
} from "./geometry.ts";
export type { CombatStats, Hit, WeaponId } from "./combat.ts";
export { pdRules, type PdMount, type PdRule, type PdState } from "./systems/pd.ts";
export { pdTuning } from "./tuning/pd.ts";
export type { HullState } from "./systems/hull.ts";
export type { LossCause, Outcome } from "./systems/outcome.ts";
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
export { addHeat, type HeatState, type RadiatorState } from "./systems/heat.ts";
export { heatTuning } from "./tuning/heat.ts";
export {
  compartmentIds,
  compartments,
  dcTeamIds,
  type CompartmentId,
  type CompartmentSpec,
  type CompartmentSystemId,
  type DcTeamId,
} from "./data/compartments.ts";
export type {
  CasualtyCause,
  CompartmentState,
  CrewState,
  DamageControlState,
  DcTeam,
  DcTeamStatus,
  FireCause,
} from "./systems/damageControl.ts";
export { damageControlTuning } from "./tuning/damageControl.ts";
