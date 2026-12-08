import { enemyTypes, lanceTuning, range, type Snapshot } from "../../engine/index.ts";
import { s, setText } from "../dom.ts";
import { rotationIntent } from "../helmStatus.ts";
import "./helmOverlay.css";

/** Radius of the rotation-intent arc, plot units (outside the shield bands). */
const INTENT_RADIUS = 240;

const point = (deg: number, r: number): { x: number; y: number } => {
  const rad = (deg * Math.PI) / 180;
  return { x: Math.sin(rad) * r, y: -Math.cos(rad) * r };
};

const fmt = (p: { x: number; y: number }): string => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;

/**
 * Plot overlay for the helm and lance: the lance axis along the bow, an arc from the bow to
 * the ordered heading with its label, and enemy beams from cruisers to the ship.
 * `metresToPlot` is the plot's scale (plot units per metre).
 */
export function helmOverlay(metresToPlot: number): {
  element: SVGGElement;
  update(snapshot: Snapshot): void;
} {
  const axis = s("line", { x1: 0, y1: 0, class: "lance-axis", "data-testid": "plot-lance-axis" });
  const arc = s("path", { class: "rotation-intent", "data-testid": "rotation-intent" });
  const label = s("text", { class: "rotation-label", "data-testid": "rotation-label" });
  const beams = s("g", { class: "beams" });
  const element = s("g", { class: "helm-overlay" }, beams, axis, arc, label);

  return {
    element,
    update(snapshot) {
      const { heading, position } = snapshot.ship;
      const end = point(heading, lanceTuning.maxRange * metresToPlot);
      axis.setAttribute("x2", end.x.toFixed(1));
      axis.setAttribute("y2", end.y.toFixed(1));
      axis.classList.toggle("assigned", snapshot.lance.targetId !== null);

      const helm = snapshot.helm;
      const text = rotationIntent(helm);
      if (helm.targetHeading === null || text === null) {
        arc.style.display = "none";
        label.style.display = "none";
      } else {
        const delta = ((helm.targetHeading - heading + 540) % 360) - 180;
        const from = point(heading, INTENT_RADIUS);
        const to = point(helm.targetHeading, INTENT_RADIUS);
        const sweep = delta >= 0 ? 1 : 0;
        arc.setAttribute(
          "d",
          `M ${fmt(from)} A ${String(INTENT_RADIUS)} ${String(INTENT_RADIUS)} 0 0 ${String(sweep)} ${fmt(to)}`,
        );
        arc.classList.toggle("held", helm.status !== "online");
        arc.style.display = "";
        const at = point(helm.targetHeading, INTENT_RADIUS + 30);
        label.setAttribute("x", at.x.toFixed(1));
        label.setAttribute("y", at.y.toFixed(1));
        label.setAttribute("text-anchor", at.x < 0 ? "end" : "start");
        setText(label, text);
        label.style.display = "";
      }

      const lines = snapshot.contacts.flatMap((c) => {
        if (!c.detected || c.kind === null) return [];
        const attack = enemyTypes[c.kind].attack;
        if (attack.kind !== "beam" || range(position, c.position) > attack.range) return [];
        return [
          s("line", {
            x1: (c.position.x * metresToPlot).toFixed(1),
            y1: (-c.position.y * metresToPlot).toFixed(1),
            x2: (position.x * metresToPlot).toFixed(1),
            y2: (-position.y * metresToPlot).toFixed(1),
            class: "enemy-beam",
            "data-testid": "enemy-beam",
            "data-contact-id": c.id,
          }),
        ];
      });
      beams.replaceChildren(...lines);
    },
  };
}
