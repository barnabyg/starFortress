import { h } from "../dom.ts";
import type { PanelDefinition } from "../panel.ts";
import { weaponCards } from "../weapons/index.ts";
import "./weapons.css";

/** Right panel: one card per weapon from the `weaponCards` registry. */
export const weaponsPanel: PanelDefinition = {
  id: "weapons",
  area: "right",
  create(ctx) {
    const cards = weaponCards.map((card) => card.create(ctx));
    const element = h(
      "section",
      { class: "panel weapons", "aria-label": "Weapons", "data-panel": "weapons" },
      h("div", { class: "title" }, h("span", {}, "Weapons"), h("span", { class: "label" }, "Auto")),
      ...cards.map((card) => card.element),
    );
    return {
      element,
      update(snapshot, events) {
        for (const card of cards) card.update(snapshot, events);
      },
    };
  },
};
