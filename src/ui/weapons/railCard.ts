import {
  enemyTypes,
  railBlocked,
  railModes,
  railRules,
  type DeepReadonly,
  type RailBattery,
  type RailBatteryId,
  type RailMode,
  type RailRule,
  type RailStatus,
  type Snapshot,
} from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import type { PanelContext } from "../panel.ts";
import type { WeaponGroupDefinition } from "./card.ts";

type Tone = "ok" | "warn" | "off";

const statusLabels: Record<RailStatus, { text: string; tone: Tone }> = {
  unassigned: { text: "HOLD", tone: "warn" },
  unpowered: { text: "UNPOWERED", tone: "off" },
  empty: { text: "NO SLUGS", tone: "off" },
  outOfArc: { text: "HOLD", tone: "warn" },
  outOfRange: { text: "OUT OF RANGE", tone: "warn" },
  traversing: { text: "TRAVERSING", tone: "ok" },
  firing: { text: "FIRING", tone: "ok" },
};

const modeLabels: Record<RailMode, string> = { manual: "Manual", auto: "Auto" };

/** `short` fits the button; `name` is the full rule name (accessible name and tooltip). */
const ruleLabels: Record<RailRule, { short: string; name: string }> = {
  nearest: { short: "Nearest", name: "Nearest" },
  mostDangerous: { short: "Threat", name: "Most dangerous" },
};

/**
 * Status text: an auto battery on its own pick reads `AUTO · <status>` (`AUTO · STANDBY` with
 * nothing to shoot); a player's assignment reads as on a manual battery.
 */
function status(battery: DeepReadonly<RailBattery>): { text: string; tone: Tone } {
  const { text, tone } = statusLabels[battery.status];
  if (battery.mode !== "auto" || battery.assigned) return { text, tone };
  if (battery.status === "unassigned") return { text: "AUTO · STANDBY", tone: "ok" };
  return { text: `AUTO · ${text}`, tone };
}

function detail(battery: DeepReadonly<RailBattery>, snapshot: Snapshot): string {
  const target = snapshot.contacts.find((c) => c.id === battery.targetId);
  if (!target) return "NO TARGET";
  const what = target.kind === null ? "UNKNOWN" : enemyTypes[target.kind].plotLabel;
  const name = `TGT ${what} ${target.id.toUpperCase()}`;
  if (battery.status === "outOfArc") return `${name} · NOT IN ARC`;
  return `${name} · HIT ${String(Math.round(battery.hitChance * 100))}%`;
}

/** Batteries that can bear on the selected contact now (inside their arc and range). */
function batteriesBearing(ctx: PanelContext, snapshot: Snapshot): RailBatteryId[] {
  const selected = snapshot.contacts.find((c) => c.id === ctx.selection.current());
  if (!selected) return [];
  return snapshot.rail.batteries
    .filter((b) => railBlocked(snapshot.ship, b.arc, selected.position) === null)
    .map((b) => b.id);
}

/**
 * Controls for every rail battery at once: the auto-targeting rule and **Assign all**, which
 * points each battery that can bear at the selected contact. Each battery's controls carry
 * their own copy.
 */
function railSharedControls(ctx: PanelContext): {
  element: HTMLElement;
  update(snapshot: Snapshot): void;
} {
  let bearing: RailBatteryId[] = [];
  const ruleButtons = railRules.map((rule) => {
    const button = h(
      "button",
      {
        type: "button",
        class: "rule",
        "data-rule": rule,
        "aria-label": `Rail auto rule ${ruleLabels[rule].name}`,
        title: ruleLabels[rule].name,
      },
      ruleLabels[rule].short,
    );
    button.addEventListener("click", () => {
      ctx.submit({ type: "setRailRule", rule });
    });
    return button;
  });
  const assignAll = h(
    "button",
    {
      type: "button",
      class: "rule",
      "aria-label": "Assign all rail batteries to selected contact",
    },
    "Assign all",
  );
  assignAll.addEventListener("click", () => {
    const targetId = ctx.selection.current();
    if (targetId === null) return;
    for (const weapon of bearing) ctx.submit({ type: "assignWeapon", weapon, targetId });
  });
  const element = h(
    "div",
    { class: "rules rail-controls" },
    h("span", { class: "rules-label" }, "All rails"),
    h(
      "div",
      { class: "rule-group", role: "group", "aria-label": "Rail auto rule" },
      ...ruleButtons,
    ),
    assignAll,
  );
  return {
    element,
    update(snapshot) {
      for (const button of ruleButtons) {
        button.setAttribute("aria-pressed", String(button.dataset.rule === snapshot.rail.rule));
      }
      bearing = batteriesBearing(ctx, snapshot);
      assignAll.disabled = bearing.length === 0;
    },
  };
}

/**
 * A rail battery: status, target and hit chance, slugs; its controls are the manual/auto mode,
 * assign/clear, and the rule and Assign all shared by every battery. On auto, Clear drops a
 * player's assignment and hands back to auto.
 */
export function railGroup(id: RailBatteryId): WeaponGroupDefinition {
  return {
    id,
    create(ctx) {
      const name = h("span", { class: "nm" });
      const state = h("span", { class: "st", "data-testid": `${id}-status` });
      const target = h("span", { class: "mono tgt", "data-testid": `${id}-target` });
      const slugs = h("span", { class: "st mono", "data-testid": `${id}-slugs` });
      const modeButtons = railModes.map((mode) => {
        const button = h("button", { type: "button", class: "rule", "data-mode": mode });
        setText(button, modeLabels[mode]);
        button.addEventListener("click", () => {
          ctx.submit({ type: "setRailMode", battery: id, mode });
        });
        return button;
      });
      const assign = h("button", { type: "button", class: "rule" }, "Assign");
      const clear = h("button", { type: "button", class: "rule" }, "Clear");
      assign.addEventListener("click", () => {
        const targetId = ctx.selection.current();
        if (targetId !== null) ctx.submit({ type: "assignWeapon", weapon: id, targetId });
      });
      clear.addEventListener("click", () => {
        ctx.submit({ type: "clearWeaponTarget", weapon: id });
      });
      const shared = railSharedControls(ctx);
      const element = h("span", { class: "wrow", "data-weapon": id }, name, state, target, slugs);
      const controls = h(
        "div",
        { class: "rail-detail", "data-weapon": id },
        h("div", { class: "rules", role: "group" }, ...modeButtons, assign, clear),
        shared.element,
      );
      return {
        summary: element,
        controls,
        update(snapshot) {
          shared.update(snapshot);
          const battery = snapshot.rail.batteries.find((b) => b.id === id);
          if (!battery) return;
          const label = `${battery.label} ×${String(battery.turrets)}`;
          setText(name, label);
          for (const button of modeButtons) {
            const mode = button.dataset.mode as RailMode;
            button.setAttribute("aria-label", `${battery.label} mode ${modeLabels[mode]}`);
            button.setAttribute("aria-pressed", String(mode === battery.mode));
          }
          assign.setAttribute("aria-label", `Assign ${battery.label} to selected contact`);
          clear.setAttribute("aria-label", `Clear ${battery.label} target`);
          const { text, tone } = status(battery);
          setText(state, text);
          state.className = `st ${tone === "ok" ? "glow-c" : tone === "warn" ? "glow-a" : "glow-r"}`;
          element.classList.toggle("warn", tone === "warn");
          element.classList.toggle("off", tone === "off");
          setText(target, detail(battery, snapshot));
          setText(slugs, `SLUGS ${String(battery.slugs)}`);
          slugs.className = `st mono ${battery.slugs / battery.slugCapacity < 0.25 ? "glow-r" : ""}`;
          assign.disabled = ctx.selection.current() === null;
          // On auto only a player's assignment can be cleared; auto would just re-acquire.
          clear.disabled =
            battery.targetId === null || (battery.mode === "auto" && !battery.assigned);
        },
      };
    },
  };
}
