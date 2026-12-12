import { arcBusLine, arcs, type Arc } from "../../engine/index.ts";
import { h, isTextField, s, setText } from "../dom.ts";
import type { PanelDefinition } from "../panel.ts";
import {
  arcNames,
  arcPercent,
  arcPowerOffsets,
  arcStatus,
  formatPowerOffset,
} from "../shieldStatus.ts";
import "./shields.css";

/** Keyboard digit for each arc: 1–4 clockwise from the bow (`arcs` order). */
const digitArc = new Map<string, Arc>(arcs.map((arc, i) => [`Digit${String(i + 1)}`, arc]));

/**
 * Right panel: shield arc quadrant control. Select an arc (click or 1–4), boost it (Shift+1–4
 * or the button), balance all arcs, or overload the selected arc. Each arc shows its strength
 * and how many PU it has above or below an even share; Balance all is disabled when all are even.
 */
export const shieldsPanel: PanelDefinition = {
  id: "shields",
  area: "right",
  create(ctx) {
    let selected: Arc = "bow";

    const arcButtons = new Map(
      arcs.map((arc, i) => {
        const value = h("span", { class: "pct mono" });
        // PU above or below the even share, so a boosted arc reads differently from a selected one.
        const offset = h("span", { class: "offset mono", "data-testid": `shield-offset-${arc}` });
        const button = h(
          "button",
          {
            type: "button",
            class: `arc arc-${arc}`,
            "aria-label": `${arcNames[arc].name} arc`,
            "aria-keyshortcuts": String(i + 1),
            "data-testid": `shield-arc-${arc}`,
          },
          h("span", { class: "nm" }, `${String(i + 1)} · ${arcNames[arc].short}`),
          h("span", { class: "val" }, value, offset),
        );
        button.addEventListener("click", () => {
          select(arc);
        });
        return [arc, { button, value, offset }] as const;
      }),
    );

    const status = h("div", { class: "arc-status mono", "data-testid": "shield-status" });
    const boostButton = h("button", { type: "button", class: "btn" });
    const balanceButton = h(
      "button",
      { type: "button", class: "btn", "data-testid": "shield-balance" },
      "Balance all",
    );
    const overloadButton = h("button", { type: "button", class: "btn overload" });
    boostButton.addEventListener("click", () => {
      ctx.submit({ type: "boostShieldArc", arc: selected });
    });
    balanceButton.addEventListener("click", () => {
      ctx.submit({ type: "balanceShieldArcs" });
    });
    overloadButton.addEventListener("click", () => {
      ctx.submit({ type: "overloadShieldArc", arc: selected });
    });

    const select = (arc: Arc): void => {
      selected = arc;
      for (const [id, { button }] of arcButtons) {
        button.setAttribute("aria-pressed", String(id === arc));
      }
      setText(boostButton, `Boost ${arcNames[arc].short}`);
      setText(overloadButton, `Overload ${arcNames[arc].short} ⚠`);
    };
    select(selected);

    const quadrant = h(
      "div",
      { class: "quadrant", role: "group", "aria-label": "Shield arcs" },
      ...[...arcButtons.values()].map((v) => v.button),
      s(
        "svg",
        { class: "hull", viewBox: "-12 -18 24 36", "aria-hidden": "true" },
        s("path", { d: "M0,-16 L8,-6 L8,12 L0,16 L-8,12 L-8,-6 Z" }),
      ),
    );
    const element = h(
      "section",
      { class: "panel shields", "aria-label": "Shield arcs", "data-panel": "shields" },
      h(
        "div",
        { class: "title" },
        h("span", {}, "Shield arcs"),
        h("span", { class: "label" }, "1–4 select · ⇧ boost"),
      ),
      h(
        "div",
        { class: "shieldctl" },
        quadrant,
        h("div", { class: "actions" }, status, boostButton, balanceButton, overloadButton),
      ),
    );

    const onKey = (event: KeyboardEvent): void => {
      if (!element.isConnected) {
        // The control room was torn down (e.g. retry): stop listening.
        document.removeEventListener("keydown", onKey);
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey || event.repeat) return;
      if (isTextField(event.target)) return;
      const arc = digitArc.get(event.code);
      if (!arc) return;
      event.preventDefault();
      select(arc);
      if (event.shiftKey) ctx.submit({ type: "boostShieldArc", arc });
    };
    document.addEventListener("keydown", onKey);

    return {
      element,
      update(snapshot) {
        const { shields, power, time } = snapshot;
        const offsets = arcPowerOffsets(power.bus);
        for (const [arc, { button, value, offset }] of arcButtons) {
          const state = shields.arcs[arc];
          const { tone } = arcStatus(arc, state, power.bus[arcBusLine[arc]], time);
          setText(value, state.burnedOutUntil !== null ? "OUT" : arcPercent(state));
          button.dataset.tone = tone;
          setText(offset, formatPowerOffset(offsets[arc]));
          offset.dataset.sign = offsets[arc] > 0 ? "up" : offsets[arc] < 0 ? "down" : "even";
        }
        // Already even: balancing would change nothing, so say so rather than ignore the click.
        balanceButton.disabled = arcs.every((arc) => offsets[arc] === 0);
        const state = shields.arcs[selected];
        const line = power.bus[arcBusLine[selected]];
        const { text, tone } = arcStatus(selected, state, line, time);
        setText(status, text);
        status.dataset.tone = tone;
        overloadButton.disabled =
          state.overloadUntil !== null || state.burnedOutUntil !== null || line.delivered <= 0;
      },
    };
  },
};
