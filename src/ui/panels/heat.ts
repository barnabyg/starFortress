import { heatTuning } from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import { guardedSwitch } from "../guardedSwitch.ts";
import type { PanelDefinition } from "../panel.ts";
import "./heat.css";

/** Net heat flow below this, HU/s, reads as steady. */
const STEADY_BAND = 0.5;

function trend(netRate: number): string {
  if (netRate > STEADY_BAND) return "RISING";
  if (netRate < -STEADY_BAND) return "FALLING";
  return "STEADY";
}

/** Left panel below power: heat sink gauge, radiator toggle and guarded coolant dump. */
export const heatPanel: PanelDefinition = {
  id: "heat",
  area: "left",
  create(ctx) {
    const readout = h("span", { class: "glow-a mono heat-readout", "data-testid": "heat-readout" });
    const fill = h("div", { class: "heat-fill" });
    const gauge = h(
      "div",
      {
        class: "heat-gauge",
        role: "meter",
        "aria-label": "Heat sink",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "data-testid": "heat-gauge",
      },
      fill,
      h("span", {
        class: "heat-release",
        style: `left: ${String(heatTuning.throttleReleaseFraction * 100)}%`,
      }),
    );

    const radiatorStatus = h("div", {
      class: "radiator-status",
      "data-testid": "radiator-status",
    });
    const radiatorToggle = h("button", {
      type: "button",
      class: "radiator-toggle",
      "data-testid": "radiator-toggle",
    });
    let extended = false;
    radiatorToggle.addEventListener("click", () => {
      ctx.submit({ type: "setRadiators", extended: !extended });
    });

    const coolant = guardedSwitch({
      label: "COOLANT DUMP",
      onThrow: () => {
        ctx.submit({ type: "dumpCoolant" });
      },
    });

    const element = h(
      "section",
      { class: "panel heat-panel", "aria-label": "Heat", "data-panel": "heat" },
      h("div", { class: "title" }, h("span", {}, "Heat"), readout),
      h(
        "div",
        { class: "heat-row" },
        h(
          "div",
          { class: "heat-main" },
          gauge,
          h("div", { class: "radiator-row" }, radiatorStatus, radiatorToggle),
        ),
        h(
          "div",
          { class: "coolant" },
          coolant.element,
          h("span", { class: "label coolant-label", "aria-hidden": "true" }, "Coolant dump"),
        ),
      ),
    );

    return {
      element,
      update(snapshot) {
        const heat = snapshot.heat;
        const percent = Math.round((heat.level / heat.capacity) * 100);
        const rising = heat.netRate > STEADY_BAND;
        setText(
          readout,
          `${String(percent)}% · ${heat.throttled ? "CRITICAL" : trend(heat.netRate)}`,
        );
        readout.className = `mono heat-readout ${heat.throttled || (rising && percent >= 75) ? "glow-r" : "glow-a"}`;
        fill.style.width = `${String(Math.min(100, Math.max(0, percent)))}%`;
        gauge.setAttribute("aria-valuenow", String(percent));
        element.classList.toggle("critical", heat.throttled);
        element.classList.toggle("rising", rising);

        extended = heat.radiators.extended;
        const integrity = Math.round(heat.radiators.integrity * 100);
        setText(
          radiatorStatus,
          `RADIATORS ${extended ? "EXTENDED" : "RETRACTED"}${integrity < 100 ? ` · ${String(integrity)}%` : ""}`,
        );
        radiatorStatus.classList.toggle("extended", extended);
        radiatorStatus.classList.toggle("damaged", integrity < 100);
        setText(radiatorToggle, extended ? "RETRACT" : "EXTEND");
        radiatorToggle.setAttribute(
          "aria-label",
          extended ? "Retract radiators" : "Extend radiators",
        );

        coolant.setAvailable(heat.coolantAvailable);
        element.classList.toggle("coolant-spent", !heat.coolantAvailable);
      },
    };
  },
};
