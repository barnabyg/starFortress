import {
  launcherTuning,
  railBlocked,
  range,
  type AssignableWeaponId,
  type Snapshot,
} from "../../engine/index.ts";
import { h } from "../dom.ts";
import type { PanelContext } from "../panel.ts";

/**
 * Weapons that can engage the selected contact now: each rail battery inside its arc and range,
 * and the launchers inside their range.
 */
function weaponsBearing(ctx: PanelContext, snapshot: Snapshot): AssignableWeaponId[] {
  const selected = snapshot.contacts.find((c) => c.id === ctx.selection.current());
  if (!selected) return [];
  const rails: AssignableWeaponId[] = snapshot.rail.batteries
    .filter((b) => railBlocked(snapshot.ship, b.arc, selected.position) === null)
    .map((b) => b.id);
  const inLauncherRange =
    range(snapshot.ship.position, selected.position) <= launcherTuning.maxRange;
  return inLauncherRange ? [...rails, "launchers"] : rails;
}

/**
 * **Assign all**: points every rail battery that can bear, and the launchers if in range, at the
 * selected contact. Rail and launcher controls each carry their own copy.
 */
export function assignAllControl(ctx: PanelContext): {
  element: HTMLButtonElement;
  update(snapshot: Snapshot): void;
} {
  let bearing: AssignableWeaponId[] = [];
  const element = h(
    "button",
    {
      type: "button",
      class: "rule",
      "aria-label": "Assign all rails and launchers to selected contact",
    },
    "Assign all",
  );
  element.addEventListener("click", () => {
    const targetId = ctx.selection.current();
    if (targetId === null) return;
    for (const weapon of bearing) ctx.submit({ type: "assignWeapon", weapon, targetId });
  });
  return {
    element,
    update(snapshot) {
      bearing = weaponsBearing(ctx, snapshot);
      element.disabled = bearing.length === 0;
    },
  };
}
