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

/** The point at a compass bearing and distance from `origin`. */
export function polar(origin: Vec2, bearingDegrees: number, distance: number): Vec2 {
  const radians = bearingDegrees / DEG;
  return {
    x: origin.x + Math.sin(radians) * distance,
    y: origin.y + Math.cos(radians) * distance,
  };
}
