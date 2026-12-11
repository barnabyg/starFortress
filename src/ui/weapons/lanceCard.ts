import { enemyTypes, lanceTuning, type Snapshot } from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import { lanceReadout } from "../helmStatus.ts";
import type { WeaponGroupDefinition } from "./card.ts";

function targetLabel(snapshot: Snapshot): string | null {
  const target = snapshot.contacts.find((c) => c.id === snapshot.lance.targetId);
  if (!target) return null;
  return target.kind === null ? "UNKNOWN" : enemyTypes[target.kind].plotLabel;
}

/**
 * The spinal lance: status, capacitor level, time to a full shot, target and off-axis angle;
 * its controls are assign/clear and the rate it draws from the capacitors.
 */
export const lanceGroup: WeaponGroupDefinition = {
  id: "lance",
  create(ctx) {
    const state = h("span", { class: "st", "data-testid": "lance-status" });
    const detail = h("span", { class: "mono tgt", "data-testid": "lance-detail" });
    const axis = h("span", { class: "st mono", "data-testid": "lance-axis" });
    const assign = h(
      "button",
      { type: "button", class: "rule", "aria-label": "Assign lance to selected contact" },
      "Assign",
    );
    const clear = h(
      "button",
      { type: "button", class: "rule", "aria-label": "Clear lance target" },
      "Clear",
    );
    const rateValue = h("span", { class: "mono", "data-testid": "lance-rate" });
    const rate = h("input", {
      type: "range",
      min: lanceTuning.minChargeRate,
      max: lanceTuning.maxChargeRate,
      step: 1,
      value: lanceTuning.defaultChargeRate,
      class: "lance-rate",
      "aria-label": "Lance charge rate",
    });
    assign.addEventListener("click", () => {
      const targetId = ctx.selection.current();
      if (targetId !== null) ctx.submit({ type: "assignWeapon", weapon: "lance", targetId });
    });
    clear.addEventListener("click", () => {
      ctx.submit({ type: "clearWeaponTarget", weapon: "lance" });
    });
    rate.addEventListener("input", () => {
      ctx.submit({ type: "setLanceChargeRate", rate: Number(rate.value) });
    });
    const element = h(
      "span",
      { class: "wrow lance", "data-weapon": "lance" },
      h("span", { class: "nm" }, "Spinal lance"),
      state,
      detail,
      axis,
    );
    const controls = h(
      "div",
      { class: "rules", role: "group", "data-weapon": "lance" },
      assign,
      clear,
      h("label", { class: "rate" }, "Rate ", rate, rateValue),
    );
    return {
      summary: element,
      controls,
      update(snapshot) {
        const lance = snapshot.lance;
        const readout = lanceReadout(lance, snapshot.power.capacitor, targetLabel(snapshot));
        const { text, tone } = readout.status;
        setText(state, text);
        state.className = `st ${tone === "ok" ? "glow-c" : tone === "warn" ? "glow-a" : "glow-r"}`;
        element.classList.toggle("warn", tone === "warn");
        element.classList.toggle("off", tone === "off");
        setText(detail, readout.detail);
        setText(axis, readout.axis);
        axis.className = `st mono ${readout.axis.startsWith("OFF") ? "glow-a" : "glow-c"}`;
        setText(rateValue, `${String(lance.chargeRate)} PU/s`);
        if (document.activeElement !== rate && rate.value !== String(lance.chargeRate)) {
          rate.value = String(lance.chargeRate);
        }
        assign.disabled = ctx.selection.current() === null;
        clear.disabled = lance.targetId === null;
      },
    };
  },
};
