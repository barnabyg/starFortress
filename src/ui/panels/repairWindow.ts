import type { PanelDefinition } from "../panel.ts";
import { h, setText } from "../dom.ts";
import { formatClock } from "./alertBar.ts";
import "./repairWindow.css";

/**
 * The repair window after a victory: a banner over the plot with the time left before the
 * jump out, and End now to jump at once. Hidden the rest of the engagement.
 */
export const repairWindowBanner: PanelDefinition = {
  id: "repair-window",
  area: "centre",
  create(ctx) {
    const left = h("span", { class: "mono", "data-testid": "repair-window-left" });
    const endNow = h(
      "button",
      { type: "button", class: "btn repair-window-end", "data-testid": "end-repair-window" },
      "End now",
    );
    endNow.addEventListener("click", () => {
      ctx.submit({ type: "endRepairWindow" });
      endNow.disabled = true;
    });
    const element = h(
      "section",
      {
        class: "repair-window",
        role: "status",
        "aria-label": "Area secured",
        "data-testid": "repair-window",
        hidden: "",
      },
      h("div", { class: "repair-window-title" }, "Area secured"),
      h("div", { class: "repair-window-text" }, "Jump in ", left),
      endNow,
    );
    return {
      element,
      update(snapshot) {
        const window = snapshot.repairWindow;
        element.hidden = !window;
        if (!window) return;
        setText(left, formatClock(Math.ceil(window.endsAt - snapshot.time)));
      },
    };
  },
};
