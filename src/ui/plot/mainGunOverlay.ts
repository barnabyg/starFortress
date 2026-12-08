import type { Snapshot } from "../../engine/index.ts";
import { s } from "../dom.ts";
import { mainGunWarnings } from "../mainGunStatus.ts";
import "./mainGunOverlay.css";

/**
 * Plot overlay for charging main guns: a faint firing line from the gun to our ship, a bright
 * segment that grows towards us as the charge builds, and a countdown naming the arc it will hit.
 * `metresToPlot` is the plot's scale (plot units per metre).
 */
export function mainGunOverlay(metresToPlot: number): {
  element: SVGGElement;
  update(snapshot: Snapshot): void;
} {
  const element = s("g", { class: "main-gun-overlay" });
  return {
    element,
    update(snapshot) {
      const ship = snapshot.ship.position;
      const o = { x: ship.x * metresToPlot, y: -ship.y * metresToPlot };
      const groups = mainGunWarnings(snapshot).map((warning) => {
        const p = { x: warning.position.x * metresToPlot, y: -warning.position.y * metresToPlot };
        const tip = {
          x: p.x + (o.x - p.x) * warning.progress,
          y: p.y + (o.y - p.y) * warning.progress,
        };
        return s(
          "g",
          {
            class: "main-gun-charge",
            "data-testid": "main-gun-charge",
            "data-contact-id": warning.contactId,
            "data-arc": warning.arc,
          },
          s("line", {
            x1: p.x.toFixed(1),
            y1: p.y.toFixed(1),
            x2: o.x.toFixed(1),
            y2: o.y.toFixed(1),
            class: "main-gun-line",
          }),
          s("line", {
            x1: p.x.toFixed(1),
            y1: p.y.toFixed(1),
            x2: tip.x.toFixed(1),
            y2: tip.y.toFixed(1),
            class: "main-gun-fill",
          }),
          s("circle", { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 60, class: "main-gun-ring" }),
          s(
            "text",
            {
              x: (p.x + 70).toFixed(1),
              y: (p.y - 60).toFixed(1),
              class: "main-gun-label",
              "data-testid": "main-gun-label",
            },
            warning.label,
          ),
        );
      });
      element.replaceChildren(...groups);
    },
  };
}
