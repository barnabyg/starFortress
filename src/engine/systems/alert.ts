import { range } from "../geometry.ts";
import type { System } from "../system.ts";
import { alertTuning } from "../tuning/alert.ts";

export type AlertCondition = "green" | "yellow" | "red";

declare module "../model.ts" {
  interface WorldState {
    alert: AlertCondition;
  }
  interface DomainEventMap {
    alertChanged: { condition: AlertCondition };
  }
}

/** Green with nothing on the plot, yellow with detected hostiles, red when one is close. */
export const alert: System = {
  id: "alert",
  runsInRepairWindow: true,

  init(world) {
    world.alert = "green";
  },

  tick({ world, emit }) {
    const detected = world.contacts.filter((c) => c.detected);
    const condition: AlertCondition = detected.some(
      (c) => range(world.ship.position, c.position) <= alertTuning.redRange,
    )
      ? "red"
      : detected.length > 0
        ? "yellow"
        : "green";
    if (condition === world.alert) return;
    world.alert = condition;
    emit({ type: "alertChanged", condition });
  },
};
