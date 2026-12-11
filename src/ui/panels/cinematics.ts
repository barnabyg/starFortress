import {
  cinematicsLabels,
  cinematicsOptions,
  cinematicsSetting,
} from "../../cutscenes/settings.ts";
import { h } from "../dom.ts";
import type { PanelDefinition } from "../panel.ts";
import "./cinematics.css";

/**
 * Bottom-right strip under the helm: the cinematics setting (full / reduced / feed only).
 * The camera feed itself is a picture-in-picture inset on the tactical plot, owned by
 * `cutscenes/controller.ts`.
 */
export const cinematicsPanel: PanelDefinition = {
  id: "cinematics",
  area: "right",
  create() {
    const buttons = cinematicsOptions.map((option) => {
      const button = h(
        "button",
        {
          type: "button",
          class: "cine-option",
          "aria-label": `Cinematics ${cinematicsLabels[option]}`,
          "aria-pressed": "false",
        },
        cinematicsLabels[option],
      );
      button.addEventListener("click", () => {
        cinematicsSetting.set(option);
      });
      return { option, button };
    });
    const element = h(
      "section",
      { class: "panel cinematics", "aria-label": "Cinematics", "data-panel": "cinematics" },
      h(
        "div",
        { class: "cine", role: "group", "aria-label": "Cinematics" },
        h("span", { class: "label" }, "Cinematics"),
        ...buttons.map((b) => b.button),
      ),
    );
    return {
      element,
      update() {
        const current = cinematicsSetting.get();
        for (const { option, button } of buttons) {
          const pressed = String(option === current);
          if (button.getAttribute("aria-pressed") !== pressed) {
            button.setAttribute("aria-pressed", pressed);
          }
        }
      },
    };
  },
};
