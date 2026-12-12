import {
  arcBusLine,
  arcs,
  balancedShieldAllocation,
  type Arc,
  type BusLine,
  type BusSystemId,
  type DeepReadonly,
  type ShieldArc,
} from "../engine/index.ts";

export const arcNames: Record<Arc, { name: string; short: string }> = {
  bow: { name: "Bow", short: "BOW" },
  starboard: { name: "Starboard", short: "STBD" },
  stern: { name: "Stern", short: "STERN" },
  port: { name: "Port", short: "PORT" },
};

export type ArcTone = "strong" | "weak" | "down";

/** Below this strength an arc reads as weak (amber) rather than strong (cyan). */
export const WEAK_STRENGTH = 0.5;

/** Strength as a whole percentage of the arc's rating. */
export const arcPercent = (arc: DeepReadonly<ShieldArc>): string =>
  `${String(Math.round(arc.strength * 100))}%`;

/** One status line for an arc, as the selected-arc readout shows it. */
export function arcStatus(
  id: Arc,
  arc: DeepReadonly<ShieldArc>,
  line: DeepReadonly<BusLine>,
  time: number,
): { text: string; tone: ArcTone } {
  const short = arcNames[id].short;
  if (arc.burnedOutUntil !== null) {
    const left = Math.max(0, Math.ceil(arc.burnedOutUntil - time));
    return { text: `${short} · BURNED OUT · ${String(left)}s`, tone: "down" };
  }
  if (arc.overloadUntil !== null) {
    const left = Math.max(0, Math.ceil(arc.overloadUntil - time));
    return { text: `${short} · OVERLOAD · ${String(left)}s`, tone: "strong" };
  }
  if (line.delivered <= 0) return { text: `${short} · UNPOWERED`, tone: "down" };
  const trend =
    arc.strength < arc.target - 1e-6 ? " ▲" : arc.strength > arc.target + 1e-6 ? " ▼" : "";
  const beam = arc.drain > 0 ? " · BEAM" : "";
  return {
    text: `${short} · ${arcPercent(arc)}${trend}${beam}`,
    tone: arc.strength < WEAK_STRENGTH ? "weak" : "strong",
  };
}

/**
 * PU each arc has above (positive) or below (negative) the share "Balance all" would give it.
 * All zero means the arcs are already balanced and the button would change nothing.
 */
export function arcPowerOffsets(
  bus: DeepReadonly<Record<BusSystemId, { allocation: number }>>,
): Record<Arc, number> {
  const balanced = balancedShieldAllocation(bus);
  const offsets = {} as Record<Arc, number>;
  for (const arc of arcs) offsets[arc] = bus[arcBusLine[arc]].allocation - balanced[arc];
  return offsets;
}

/** An arc's power offset as its button shows it: "+12", "−4", or nothing when even. */
export const formatPowerOffset = (offset: number): string =>
  offset > 0 ? `+${String(offset)}` : offset < 0 ? `−${String(-offset)}` : "";
