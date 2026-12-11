import { h } from "../dom.ts";
import type { PanelDefinition } from "../panel.ts";
import { weaponGroups } from "../weapons/index.ts";
import "./weapons.css";

/**
 * Right panel: one summary row per weapon group from the `weaponGroups` registry, all visible
 * at once. Selecting a row (a tab) shows that group's controls in the detail area below.
 */
export const weaponsPanel: PanelDefinition = {
  id: "weapons",
  area: "right",
  create(ctx) {
    const groups = weaponGroups.map((definition) => {
      const group = definition.create(ctx);
      const nameId = `weapon-name-${definition.id}`;
      const tabId = `weapon-tab-${definition.id}`;
      const controlsId = `weapon-controls-${definition.id}`;
      group.summary.querySelector(".nm")?.setAttribute("id", nameId);
      const tab = h(
        "button",
        {
          type: "button",
          role: "tab",
          id: tabId,
          class: "wtab",
          "aria-labelledby": nameId,
          "aria-controls": controlsId,
        },
        group.summary,
      );
      const panel = h(
        "div",
        { role: "tabpanel", id: controlsId, class: "wdetail", "aria-labelledby": tabId },
        group.controls,
      );
      return { group, tab, panel };
    });

    const select = (index: number): void => {
      groups.forEach(({ tab, panel }, i) => {
        tab.setAttribute("aria-selected", String(i === index));
        tab.tabIndex = i === index ? 0 : -1;
        panel.hidden = i !== index;
      });
    };
    groups.forEach(({ tab }, index) => {
      tab.addEventListener("click", () => {
        select(index);
      });
      tab.addEventListener("keydown", (event) => {
        const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (delta === 0) return;
        event.preventDefault();
        const next = (index + delta + groups.length) % groups.length;
        select(next);
        groups[next]?.tab.focus();
      });
    });
    select(0);

    const element = h(
      "section",
      { class: "panel weapons", "aria-label": "Weapons", "data-panel": "weapons" },
      h("div", { class: "title" }, h("span", {}, "Weapons"), h("span", { class: "label" }, "Auto")),
      h(
        "div",
        {
          class: "wlist",
          role: "tablist",
          "aria-label": "Weapon groups",
          "aria-orientation": "vertical",
        },
        ...groups.map(({ tab }) => tab),
      ),
      ...groups.map(({ panel }) => panel),
    );
    return {
      element,
      update(snapshot, events) {
        for (const { group } of groups) group.update(snapshot, events);
      },
    };
  },
};
