import {
  enemyTypes,
  type DeepReadonly,
  type RailBattery,
  type RailBatteryId,
  type RailStatus,
  type Snapshot,
} from "../../engine/index.ts";
import { h, setText } from "../dom.ts";
import type { WeaponCardDefinition } from "./card.ts";

const statusLabels: Record<RailStatus, { text: string; tone: "ok" | "warn" | "off" }> = {
  unassigned: { text: "HOLD", tone: "warn" },
  unpowered: { text: "UNPOWERED", tone: "off" },
  empty: { text: "NO SLUGS", tone: "off" },
  outOfArc: { text: "HOLD", tone: "warn" },
  outOfRange: { text: "OUT OF RANGE", tone: "warn" },
  traversing: { text: "TRAVERSING", tone: "ok" },
  firing: { text: "FIRING", tone: "ok" },
};

function detail(battery: DeepReadonly<RailBattery>, snapshot: Snapshot): string {
  const target = snapshot.contacts.find((c) => c.id === battery.targetId);
  if (!target) return "NO TARGET";
  const what = target.kind === null ? "UNKNOWN" : enemyTypes[target.kind].plotLabel;
  const name = `TGT ${what} ${target.id.toUpperCase()}`;
  if (battery.status === "outOfArc") return `${name} · NOT IN ARC`;
  return `${name} · HIT ${String(Math.round(battery.hitChance * 100))}%`;
}

/** A rail battery card: status, target and hit chance, slugs, and assign/clear controls. */
export function railCard(id: RailBatteryId): WeaponCardDefinition {
  return {
    id,
    create(ctx) {
      const name = h("span", { class: "nm" });
      const state = h("span", { class: "st", "data-testid": `${id}-status` });
      const target = h("span", { class: "mono", "data-testid": `${id}-target` });
      const slugs = h("span", { class: "st mono", "data-testid": `${id}-slugs` });
      const assign = h("button", { type: "button", class: "rule" }, "Assign");
      const clear = h("button", { type: "button", class: "rule" }, "Clear");
      assign.addEventListener("click", () => {
        const targetId = ctx.selection.current();
        if (targetId !== null) ctx.submit({ type: "assignWeapon", weapon: id, targetId });
      });
      clear.addEventListener("click", () => {
        ctx.submit({ type: "clearWeaponTarget", weapon: id });
      });
      const element = h(
        "div",
        { class: "wcard", "data-weapon": id },
        name,
        state,
        target,
        slugs,
        h("div", { class: "rules", role: "group" }, assign, clear),
      );
      return {
        element,
        update(snapshot) {
          const battery = snapshot.rail.batteries.find((b) => b.id === id);
          if (!battery) return;
          const label = `${battery.label} ×${String(battery.turrets)}`;
          setText(name, label);
          assign.setAttribute("aria-label", `Assign ${battery.label} to selected contact`);
          clear.setAttribute("aria-label", `Clear ${battery.label} target`);
          const { text, tone } = statusLabels[battery.status];
          setText(state, text);
          state.className = `st ${tone === "ok" ? "glow-c" : tone === "warn" ? "glow-a" : "glow-r"}`;
          element.classList.toggle("warn", tone === "warn");
          element.classList.toggle("off", tone === "off");
          setText(target, detail(battery, snapshot));
          setText(slugs, `SLUGS ${String(battery.slugs)}`);
          slugs.className = `st mono ${battery.slugs / battery.slugCapacity < 0.25 ? "glow-r" : ""}`;
          assign.disabled = ctx.selection.current() === null;
          clear.disabled = battery.targetId === null;
        },
      };
    },
  };
}
