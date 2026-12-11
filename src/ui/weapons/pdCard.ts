import { pdRules, type PdRule, type Snapshot } from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import type { WeaponGroupDefinition } from "./card.ts";

const ruleLabels: Record<PdRule, { short: string; status: string }> = {
  missilesFirst: { short: "Missiles 1st", status: "MISSILES 1ST" },
  nearest: { short: "Nearest", status: "NEAREST" },
};

function status(snapshot: Snapshot): { text: string; tone: "ok" | "warn" | "off" } {
  const { pd } = snapshot;
  if (pd.ammo <= 0) return { text: "NO AMMO", tone: "off" };
  if (pd.effectiveness <= 0) return { text: "UNPOWERED", tone: "off" };
  const text = `AUTO · ${ruleLabels[pd.rule].status}`;
  return { text, tone: pd.effectiveness < 1 ? "warn" : "ok" };
}

function mountsText(snapshot: Snapshot): string {
  const engaged = snapshot.pd.mounts.filter((m) => m.targetId !== null).map((m) => m.id);
  const idle = snapshot.pd.mounts.filter((m) => m.targetId === null).map((m) => m.id);
  return [
    engaged.length > 0 ? `${engaged.join(" ")} ENGAGED` : "",
    idle.length > 0 ? `${idle.join(" ")} IDLE` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** PD cannons: auto status, which clusters are engaged, rounds left and the rule selector. */
export const pdGroup: WeaponGroupDefinition = {
  id: "pd",
  create(ctx) {
    const state = h("span", { class: "st", "data-testid": "pd-status" });
    const mounts = h("span", { class: "mono tgt" });
    const ammo = h("span", { class: "st mono", "data-testid": "pd-ammo" });
    const ruleButtons = pdRules.map((rule) => {
      const button = h(
        "button",
        {
          type: "button",
          class: "rule",
          "data-rule": rule,
          "aria-label": `PD rule ${ruleLabels[rule].short}`,
        },
        ruleLabels[rule].short,
      );
      button.addEventListener("click", () => {
        ctx.submit({ type: "setPdRule", rule });
      });
      return button;
    });
    const element = h(
      "span",
      { class: "wrow", "data-weapon": "pd" },
      h("span", { class: "nm" }, "PD cannons"),
      state,
      mounts,
      ammo,
    );
    const controls = h(
      "div",
      { class: "rules", role: "group", "aria-label": "PD rule", "data-weapon": "pd" },
      ...ruleButtons,
    );
    return {
      summary: element,
      controls,
      update(snapshot) {
        const { pd } = snapshot;
        const { text, tone } = status(snapshot);
        setText(state, text);
        state.className = `st ${tone === "ok" ? "glow-g" : tone === "warn" ? "glow-a" : "glow-r"}`;
        element.classList.toggle("warn", tone === "warn");
        element.classList.toggle("off", tone === "off");
        setText(mounts, mountsText(snapshot));
        const percent = Math.round((pd.ammo / pd.ammoCapacity) * 100);
        setText(ammo, `RNDS ${String(percent)}%`);
        ammo.className = `st mono ${percent < 25 ? "glow-r" : percent < 60 ? "glow-a" : ""}`;
        for (const button of ruleButtons) {
          button.setAttribute("aria-pressed", String(button.dataset.rule === pd.rule));
        }
      },
    };
  },
};
