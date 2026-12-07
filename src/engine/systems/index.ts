import type { System } from "../system.ts";
import { alert } from "./alert.ts";
import { power } from "./power.ts";
import { sensors } from "./sensors.ts";
import { threats } from "./threats.ts";

/**
 * Every system, in tick order. Add one line per new system; keep the order meaningful
 * (e.g. power before the systems that consume it, alert last).
 */
export const systems: readonly System[] = [power, threats, sensors, alert];
