import {
  bearing,
  enemyTypes,
  range,
  timeToImpact,
  type ContactView,
  type DeepReadonly,
  type EnemyType,
  type Vec2,
} from "../engine/index.ts";

/** A contact as the plot receives it in a snapshot. */
export type PlotContact = DeepReadonly<ContactView>;

/**
 * Plot glyph: the type's own once identified, a generic unknown marker before, and a false
 * marker for a jamming phantom that sensors have seen through.
 */
export type PlotGlyph = EnemyType["glyph"] | "unknown" | "false";

/** Compass bearing as three digits and a degree sign, e.g. `045°`. */
export const formatBearing = (n: number): string =>
  `${String(Math.round(n) % 360).padStart(3, "0")}°`;

/** Time to impact as mm:ss, rounded up so 00:00 means impact now. */
export function formatTti(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

export const plotGlyph = (contact: PlotContact): PlotGlyph => {
  if (contact.falseContact === true) return "false";
  return contact.kind === null ? "unknown" : enemyTypes[contact.kind].glyph;
};

/** Long name for tooltips: the type name, `False contact`, or `Unknown contact, <size>`. */
export const contactName = (contact: PlotContact): string => {
  if (contact.falseContact === true) return "False contact";
  return contact.kind === null
    ? `Unknown contact, ${contact.sizeClass}`
    : enemyTypes[contact.kind].name;
};

const centroid = (group: readonly PlotContact[]): Vec2 => ({
  x: group.reduce((sum, c) => sum + c.position.x, 0) / group.length,
  y: group.reduce((sum, c) => sum + c.position.y, 0) / group.length,
});

/**
 * Label for a group of contacts of one wave that look alike: what they are, how many, bearing
 * and then range, or time to impact for identified munitions. Unknown munitions show range:
 * the player can't tell they are inbound missiles yet.
 */
export function groupLabel(group: readonly PlotContact[], origin: DeepReadonly<Vec2>): string {
  const first = group[0];
  if (!first) return "";
  const at = centroid(group);
  const name =
    first.falseContact === true
      ? "FALSE"
      : first.kind === null
        ? `UNKNOWN ${first.sizeClass.toUpperCase()}`
        : enemyTypes[first.kind].plotLabel;
  const where = `${name} ×${group.length} · ${formatBearing(bearing(origin, at))}`;
  if (first.kind !== null && enemyTypes[first.kind].category === "munition") {
    const tti = Math.min(...group.map((c) => timeToImpact(c.position, c.velocity, origin)));
    return `${where} · TTI ${formatTti(tti)}`;
  }
  return `${where} · ${Math.round(range(origin, at) / 1000)} km`;
}
