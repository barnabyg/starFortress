import type { System } from "../system.ts";
import { alert } from "./alert.ts";
import { boarding } from "./boarding.ts";
import { capitalShips } from "./capitalShips.ts";
import { compartmentHits } from "./compartmentHits.ts";
import { damageControl } from "./damageControl.ts";
import { threatDirector } from "./director.ts";
import { enemyAttacks } from "./enemyAttacks.ts";
import { enemyFire } from "./enemyFire.ts";
import { enemyMovement } from "./enemyMovement.ts";
import { heat, radiatorHits } from "./heat.ts";
import { jamming } from "./jamming.ts";
import { ftl } from "./ftl.ts";
import { evasion, helm } from "./helm.ts";
import { hull } from "./hull.ts";
import { lance } from "./lance.ts";
import { launchers } from "./launchers.ts";
import { outcome } from "./outcome.ts";
import { pd } from "./pd.ts";
import { power } from "./power.ts";
import { rail } from "./rail.ts";
import { sensors } from "./sensors.ts";
import { shields } from "./shields.ts";
import { threats } from "./threats.ts";

/**
 * Every system, in tick order. Add one line per new system; keep the order meaningful
 * (e.g. power before the systems that consume it, alert last).
 *
 * Combat order: our weapons (pd, rail, lance, launchers...) -> enemyAttacks (queues hits) -> hit
 * resolution stages (enemy fire factors, evasion, shields, then compartments...) -> ftl (heavy
 * hits set its spool back) -> hull (applies hits) -> alert -> outcome (last).
 */
export const systems: readonly System[] = [
  power,
  heat,
  damageControl,
  helm,
  threatDirector,
  threats,
  enemyMovement,
  boarding,
  sensors,
  jamming,
  pd,
  rail,
  lance,
  launchers,
  enemyAttacks,
  capitalShips,
  enemyFire,
  evasion,
  shields,
  radiatorHits,
  compartmentHits,
  ftl,
  hull,
  alert,
  outcome,
];
