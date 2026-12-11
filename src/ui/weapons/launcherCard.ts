import { enemyTypes, type LauncherStatus, type Snapshot } from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import { assignAllControl } from "./assignAll.ts";
import type { WeaponGroupDefinition } from "./card.ts";

type Tone = "ok" | "warn" | "off";

const statusLabels: Record<LauncherStatus, { text: string; tone: Tone }> = {
  unassigned: { text: "HOLD", tone: "warn" },
  offline: { text: "OFFLINE", tone: "off" },
  unpowered: { text: "UNPOWERED", tone: "off" },
  empty: { text: "NO MISSILES", tone: "off" },
  outOfRange: { text: "OUT OF RANGE", tone: "warn" },
  loading: { text: "LOADING", tone: "ok" },
  firing: { text: "FIRING", tone: "ok" },
};

function detail(snapshot: Snapshot): string {
  const { launchers } = snapshot;
  const target = snapshot.contacts.find((c) => c.id === launchers.targetId);
  if (!target) return "NO TARGET";
  const what = target.kind === null ? "UNKNOWN" : enemyTypes[target.kind].plotLabel;
  const name = `TGT ${what} ${target.id.toUpperCase()}`;
  if (launchers.status === "outOfRange") return `${name} · OUT OF RANGE`;
  return `${name} · HIT ${String(Math.round(launchers.hitChance * 100))}%`;
}

/**
 * The missile launchers: status, target and hit chance, missiles left; controls are
 * assign/clear and the Assign all shared with the rail batteries.
 */
export const launcherGroup: WeaponGroupDefinition = {
  id: "launchers",
  create(ctx) {
    const name = h("span", { class: "nm" });
    const state = h("span", { class: "st", "data-testid": "launchers-status" });
    const target = h("span", { class: "mono tgt", "data-testid": "launchers-target" });
    const missiles = h("span", { class: "st mono", "data-testid": "launchers-missiles" });
    const assign = h(
      "button",
      { type: "button", class: "rule", "aria-label": "Assign launchers to selected contact" },
      "Assign",
    );
    const clear = h(
      "button",
      { type: "button", class: "rule", "aria-label": "Clear launchers target" },
      "Clear",
    );
    assign.addEventListener("click", () => {
      const targetId = ctx.selection.current();
      if (targetId !== null) ctx.submit({ type: "assignWeapon", weapon: "launchers", targetId });
    });
    clear.addEventListener("click", () => {
      ctx.submit({ type: "clearWeaponTarget", weapon: "launchers" });
    });
    const assignAll = assignAllControl(ctx);
    const element = h(
      "span",
      { class: "wrow", "data-weapon": "launchers" },
      name,
      state,
      target,
      missiles,
    );
    const controls = h(
      "div",
      { class: "rules", role: "group", "aria-label": "Launchers", "data-weapon": "launchers" },
      assign,
      clear,
      assignAll.element,
    );
    return {
      summary: element,
      controls,
      update(snapshot) {
        const { launchers } = snapshot;
        assignAll.update(snapshot);
        setText(name, `${launchers.label} ×${String(launchers.tubes)}`);
        const { text, tone } = statusLabels[launchers.status];
        setText(state, text);
        state.className = `st ${tone === "ok" ? "glow-c" : tone === "warn" ? "glow-a" : "glow-r"}`;
        element.classList.toggle("warn", tone === "warn");
        element.classList.toggle("off", tone === "off");
        setText(target, detail(snapshot));
        setText(missiles, `MSL ${String(launchers.missiles)}`);
        missiles.className = `st mono ${launchers.missiles / launchers.capacity < 0.25 ? "glow-r" : ""}`;
        assign.disabled = ctx.selection.current() === null;
        clear.disabled = launchers.targetId === null;
      },
    };
  },
};
