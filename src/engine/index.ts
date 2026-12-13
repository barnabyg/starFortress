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
export type { SensorMode, SensorState } from "./systems/sensors.ts";
export type { JammingState, Phantom } from "./systems/jamming.ts";
export { sensorTuning } from "./tuning/sensors.ts";
export {
  setPieceCost,
  type HoldBackTolerance,
  type PacingPhase,
  type RosterEntry,
  type SetPiece,
  type ThreatDirectorSpec,
} from "./systems/director.ts";
export { directorTuning } from "./tuning/director.ts";
export {
  combinationRules,
  type CombinationPart,
  type CombinationRule,
  type CombinationRuleId,
} from "./data/combinations.ts";
export {
  damageTypeOf,
  enemyTypes,
  sizeClassOf,
  isCapitalShip,
  isMajorWarship,
  type DamageType,
  type EnemyType,
  type EnemyTypeId,
  type Jamming,
  type Launch,
  type LaunchedCraft,
  type MainGun,
  type MovementBehaviour,
  type SizeClass,
  type ThreatTier,
} from "./data/enemies.ts";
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
export type { AssignableWeaponId, CombatStats, Hit, WeaponId } from "./combat.ts";
export { pdRules, type PdMount, type PdRule, type PdState } from "./systems/pd.ts";
export { pdTuning } from "./tuning/pd.ts";
export {
  railBatteryIds,
  railBlocked,
  railHitChance,
  railModes,
  railRules,
  type RailBattery,
  type RailBatteryId,
  type RailMode,
  type RailRule,
  type RailState,
  type RailStatus,
} from "./systems/rail.ts";
export { railTuning } from "./tuning/rail.ts";
export type {
  LauncherState,
  LauncherStatus,
  OwnMissile,
  OwnMissileLoss,
} from "./systems/launchers.ts";
export { launcherTuning } from "./tuning/launchers.ts";
export type { HullState } from "./systems/hull.ts";
export type { LossCause, Outcome, RepairWindow, RepairWindowEnd } from "./systems/outcome.ts";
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
export {
  arcBusLine,
  arcs,
  balancedShieldAllocation,
  shieldedDamage,
  type ShieldArc,
  type ShieldState,
} from "./systems/shields.ts";
export { shieldTuning } from "./tuning/shields.ts";
export { addHeat, type HeatState, type RadiatorState } from "./systems/heat.ts";
export { heatTuning } from "./tuning/heat.ts";
export {
  boardingPoints,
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
  RunningState,
} from "./systems/damageControl.ts";
export { isSystemRunning } from "./systems/damageControl.ts";
export { damageControlTuning } from "./tuning/damageControl.ts";
export { type DriveStatus, type HelmState } from "./systems/helm.ts";
export { helmTuning } from "./tuning/helm.ts";
export type { FtlState, FtlStatus } from "./systems/ftl.ts";
export { ftlTuning } from "./tuning/ftl.ts";
export { type LanceState, type LanceStatus } from "./systems/lance.ts";
export { lanceTuning } from "./tuning/lance.ts";
export type { EnemyFireFactors } from "./systems/enemyFire.ts";
export type { MainGunCharge } from "./systems/capitalShips.ts";
