import type { PanelDefinition } from "../panel.ts";
import { h, setText } from "../dom.ts";
import { transcriptTicker } from "../transcript.ts";
import "./alertBar.css";

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Top bar: alert condition, engagement clock, hull integrity, announcer transcript and speaker. */
export const alertBar: PanelDefinition = {
  id: "alert-bar",
  area: "alert",
  create(ctx) {
    const condition = h("div", { class: "condition", "data-testid": "alert-condition" });
    const clock = h("div", { class: "big mono glow-a", "data-testid": "engagement-clock" });
    const hull = h("div", { class: "big mono", "data-testid": "hull-integrity" });
    const transcript = transcriptTicker(ctx.comms);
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
      h("div", { class: "hull" }, h("div", { class: "label" }, "Hull"), hull),
      transcript.ticker,
      transcript.speaking,
    );
    return {
      element,
      update(snapshot) {
        setText(condition, `CONDITION ${snapshot.alert.toUpperCase()}`);
        condition.dataset.condition = snapshot.alert;
        setText(clock, formatClock(snapshot.time));
        // The exact simulation time, for end-to-end tests that time sub-second spans.
        clock.dataset.seconds = snapshot.time.toFixed(3);
        const percent = Math.ceil((snapshot.hull.integrity / snapshot.hull.max) * 100);
        setText(hull, `${String(percent)}%`);
        hull.className = `big mono ${percent > 60 ? "glow-c" : percent > 30 ? "glow-a" : "glow-r"}`;
        transcript.update();
      },
    };
  },
};
