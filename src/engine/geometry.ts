import type { Vec2 } from "./model.ts";

const DEG = 180 / Math.PI;

/** Normalise degrees to [0, 360). */
export function normaliseDegrees(degrees: number): number {
  return ((degrees % 360) + 360) % 360;
}

/** Compass bearing in degrees from `from` to `to` (000 north, 090 east). */
export function bearing(from: Vec2, to: Vec2): number {
  return normaliseDegrees(Math.atan2(to.x - from.x, to.y - from.y) * DEG);
}

/** Distance in metres. */
export function range(from: Vec2, to: Vec2): number {
  return Math.hypot(to.x - from.x, to.y - from.y);
}

/** One of the four shield quadrants, relative to the bow. */
export type Arc = "bow" | "starboard" | "stern" | "port";

/** Bearing of `to` relative to the bow of a ship at `from` heading `heading` (000 = dead ahead). */
export function relativeBearing(from: Vec2, heading: number, to: Vec2): number {
  return normaliseDegrees(bearing(from, to) - heading);
}

/** The arc covering a ship-relative bearing: bow 315–045, starboard 045–135, and so on. */
export function arcOf(relative: number): Arc {
  const r = normaliseDegrees(relative);
  if (r < 45 || r >= 315) return "bow";
  if (r < 135) return "starboard";
  if (r < 225) return "stern";
  return "port";
}

/**
 * Seconds until something at `position` moving at `velocity` reaches `target`, assuming it
 * keeps closing at its current speed. Infinity when it is not moving.
 */
export function timeToImpact(position: Vec2, velocity: Vec2, target: Vec2): number {
  const speed = Math.hypot(velocity.x, velocity.y);
  return speed > 0 ? range(position, target) / speed : Number.POSITIVE_INFINITY;
}

/** The point at a compass bearing and distance from `origin`. */
export function polar(origin: Vec2, bearingDegrees: number, distance: number): Vec2 {
  const radians = bearingDegrees / DEG;
  return {
    x: origin.x + Math.sin(radians) * distance,
    y: origin.y + Math.cos(radians) * distance,
  };
}
