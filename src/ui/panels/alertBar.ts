import type { PanelDefinition } from "../panel.ts";
import { h, setText } from "../dom.ts";
import "./alertBar.css";

export function formatClock(seconds: number): string {
  const tenths = Math.floor(seconds * 10);
  const minutes = Math.floor(tenths / 600);
  const secs = Math.floor((tenths % 600) / 10);
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths % 10}`;
}

/** Top bar: alert condition, engagement clock and (later) the announcer transcript. */
export const alertBar: PanelDefinition = {
  id: "alert-bar",
  area: "alert",
  create(ctx) {
    const condition = h("div", { class: "condition", "data-testid": "alert-condition" });
    const clock = h("div", { class: "big mono glow-a", "data-testid": "engagement-clock" });
    const element = h(
      "section",
      { class: "panel alert-bar", "aria-label": "Alert bar" },
      condition,
      h(
        "div",
        { class: "clock" },
        h("div", { class: "label" }, `${ctx.scenario.name} · T+`),
        clock,
      ),
      h("div", { class: "screen ticker mono", "data-testid": "transcript" }),
    );
    return {
      element,
      update(snapshot) {
        setText(condition, `CONDITION ${snapshot.alert.toUpperCase()}`);
        condition.dataset.condition = snapshot.alert;
        setText(clock, formatClock(snapshot.time));
      },
    };
  },
};
