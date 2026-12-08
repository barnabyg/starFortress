import type { PanelArea, PanelDefinition } from "../panel.ts";
import { h } from "../dom.ts";

/**
 * An empty, titled panel that holds a grid area until its ticket lands. Replace the entry in
 * `panels/index.ts` with the real panel when it exists.
 */
export function placeholderPanel(id: string, area: PanelArea, title: string): PanelDefinition {
  return {
    id,
    area,
    create: () => ({
      element: h(
        "section",
        { class: "panel placeholder", "aria-label": title, "data-panel": id },
        h(
          "div",
          { class: "title" },
          h("span", {}, title),
          h("span", { class: "label" }, "Offline"),
        ),
      ),
      update: () => undefined,
    }),
  };
}
