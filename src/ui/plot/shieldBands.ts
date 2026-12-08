import { arcs, type Arc, type ShieldArc, type DeepReadonly } from "../../engine/index.ts";
import { s } from "../dom.ts";
import { WEAK_STRENGTH, type ArcTone } from "../shieldStatus.ts";
import "./shieldBands.css";

/** Radius of the bands around the ship, plot units (just outside the ship's halo). */
const RADIUS = 110;
/** Band stroke width at zero and at full strength; overload goes past the maximum. */
const MIN_WIDTH = 3;
const FULL_WIDTH = 26;

/** Ship-relative centre bearing of each arc. */
const centre: Record<Arc, number> = { bow: 0, starboard: 90, stern: 180, port: 270 };

/** SVG arc path spanning `from`..`to` degrees clockwise from the bow (y up = bow). */
function arcPath(from: number, to: number): string {
  const point = (deg: number): string => {
    const rad = (deg * Math.PI) / 180;
    return `${(Math.sin(rad) * RADIUS).toFixed(1)} ${(-Math.cos(rad) * RADIUS).toFixed(1)}`;
  };
  return `M ${point(from)} A ${String(RADIUS)} ${String(RADIUS)} 0 0 1 ${point(to)}`;
}

/** How an arc reads at a glance: tone class and band width. */
export function bandStyle(arc: DeepReadonly<ShieldArc>): { tone: ArcTone; width: number } {
  if (arc.burnedOutUntil !== null || arc.strength <= 0) return { tone: "down", width: MIN_WIDTH };
  return {
    tone: arc.strength < WEAK_STRENGTH ? "weak" : "strong",
    width: Math.round((MIN_WIDTH + arc.strength * (FULL_WIDTH - MIN_WIDTH)) * 10) / 10,
  };
}

/**
 * The four shield arcs drawn as bands around the ship on the tactical plot: thickness is
 * strength, colour is strong (cyan) or weak (amber). The group rotates with the ship.
 */
export function shieldBands(): {
  element: SVGGElement;
  update(heading: number, state: DeepReadonly<Record<Arc, ShieldArc>>): void;
} {
  const bands = new Map(
    arcs.map((arc) => {
      // Leave a small gap between neighbouring arcs.
      const path = s("path", {
        d: arcPath(centre[arc] - 43, centre[arc] + 43),
        class: "shield-band",
        "data-arc": arc,
        "data-testid": `shield-band-${arc}`,
      });
      return [arc, path] as const;
    }),
  );
  const element = s("g", { class: "shield-bands" }, ...bands.values());
  return {
    element,
    update(heading, state) {
      element.setAttribute("transform", `rotate(${heading.toFixed(1)})`);
      for (const [arc, band] of bands) {
        const { tone, width } = bandStyle(state[arc]);
        band.setAttribute("stroke-width", String(width));
        band.setAttribute("class", `shield-band ${tone}`);
        band.dataset.overloaded = String(state[arc].overloadUntil !== null);
      }
    },
  };
}
