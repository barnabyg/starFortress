import type { System } from "../system.ts";
import { alert } from "./alert.ts";
import { compartmentHits, damageControl } from "./damageControl.ts";
import { enemyAttacks } from "./enemyAttacks.ts";
import { heat, radiatorHits } from "./heat.ts";
import { hull } from "./hull.ts";
import { outcome } from "./outcome.ts";
import { pd } from "./pd.ts";
import { power } from "./power.ts";
import { sensors } from "./sensors.ts";
import { threats } from "./threats.ts";

/**
 * Every system, in tick order. Add one line per new system; keep the order meaningful
 * (e.g. power before the systems that consume it, alert last).
 *
 * Combat order: our weapons (pd, rail, lance...) -> enemyAttacks (queues hits) -> hit
 * resolution stages (shields, compartments...) -> hull (applies hits) -> alert -> outcome (last).
 */
export const systems: readonly System[] = [
  power,
  heat,
  damageControl,
  threats,
  sensors,
  pd,
  enemyAttacks,
  radiatorHits,
  compartmentHits,
  hull,
  alert,
  outcome,
];
