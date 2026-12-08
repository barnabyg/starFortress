import type { CombatStats } from "../combat.ts";
import type { System } from "../system.ts";

export type LossCause = "hullDestroyed" | "containmentBreach" | "crewLost";

export type Outcome =
  | { result: "won"; time: number; stats: CombatStats }
  | { result: "lost"; cause: LossCause; time: number; stats: CombatStats };

declare module "../model.ts" {
  interface WorldState {
    /** Null while the battle runs. Once set, the engine stops advancing. */
    outcome: Outcome | null;
  }
  interface DomainEventMap {
    engagementWon: { stats: CombatStats };
    engagementLost: { cause: LossCause; stats: CombatStats };
  }
}

/**
 * Win and loss. Won when every wave has arrived and no threat is left; lost when hull
 * integrity reaches zero, reactor containment breaches or crew effectiveness reaches zero.
 * Ticks last. Other loss conditions (magazine detonation) add a `LossCause` and a check here.
 */
export const outcome: System = {
  id: "outcome",

  init(world) {
    world.outcome = null;
  },

  tick({ world, scenario, emit }) {
    if (world.outcome) return;
    const stats = { ...world.stats };
    const cause: LossCause | null =
      world.hull.integrity <= 0
        ? "hullDestroyed"
        : world.power.reactor.status === "breached"
          ? "containmentBreach"
          : world.crew.effectiveness <= 0
            ? "crewLost"
            : null;
    if (cause) {
      world.outcome = { result: "lost", cause, time: world.time, stats };
      emit({ type: "engagementLost", cause, stats });
      return;
    }
    // A scenario without waves (a sandbox or system test) never ends in victory.
    const allArrived =
      scenario.waves.length > 0 && scenario.waves.every((w) => world.wavesArrived.includes(w.id));
    if (allArrived && world.contacts.length === 0) {
      world.outcome = { result: "won", time: world.time, stats };
      emit({ type: "engagementWon", stats });
    }
  },
};
