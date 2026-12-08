import {
  cinematicsLabels,
  cinematicsOptions,
  cinematicsSetting,
} from "../../cutscenes/settings.ts";
import { h } from "../dom.ts";
import type { PanelDefinition } from "../panel.ts";
import "./cameraFeed.css";

/**
 * Bottom-right: the camera-feed monitor for minor cut-scenes (drawn into the screen by
 * `cutscenes/controller.ts`) and the cinematics setting (full / reduced / feed only).
 */
export const cameraFeedPanel: PanelDefinition = {
  id: "camera-feed",
  area: "feed",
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
      { class: "panel camera-feed", "aria-label": "Camera feed", "data-panel": "camera-feed" },
      h(
        "div",
        { class: "title" },
        h("span", {}, "Camera feed"),
        h("span", { class: "label" }, "Ext cam"),
      ),
      h(
        "div",
        { class: "screen feed-screen", "data-testid": "camera-feed-screen" },
        h("div", { class: "feed-idle label" }, "Standby"),
      ),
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
