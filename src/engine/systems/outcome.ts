import type { CombatStats } from "../combat.ts";
import type { System } from "../system.ts";

export type LossCause = "hullDestroyed" | "containmentBreach" | "magazineDetonation" | "crewLost";

interface OutcomeBase {
  time: number;
  stats: CombatStats;
  /** Share of the hull integrity the ship entered the engagement with that it still has, 0-1. */
  hullKept: number;
}

/** `withdrawn`: the FTL spool completed and the ship jumped out before the fight was decided. */
export type Outcome =
  | ({ result: "won" } & OutcomeBase)
  | ({ result: "withdrawn" } & OutcomeBase)
  | ({ result: "lost"; cause: LossCause } & OutcomeBase);

declare module "../model.ts" {
  interface WorldState {
    /** Null while the battle runs. Once set, the engine stops advancing. */
    outcome: Outcome | null;
  }
  interface DomainEventMap {
    engagementWon: { stats: CombatStats };
    engagementLost: { cause: LossCause; stats: CombatStats };
    engagementWithdrawn: { stats: CombatStats };
  }
}

/**
 * Win, loss and withdrawal. Won when every wave (timed or from the
 * threat director) has arrived and no threat is left; lost when hull
 * integrity reaches zero, reactor containment breaches, the magazine detonates or crew
 * effectiveness reaches zero; withdrawn when the FTL drive jumps (a loss on the same tick wins
 * over the jump). Ticks last. Other loss conditions add a `LossCause` and a check here.
 */
export const outcome: System = {
  id: "outcome",

  init(world) {
    world.outcome = null;
  },

  tick({ world, emit }) {
    if (world.outcome) return;
    const stats = { ...world.stats };
    // Hull is never repaired mid-engagement, so what it entered with is what is left plus losses.
    const entered = world.hull.integrity + stats.damageTaken;
    const hullKept = entered > 0 ? world.hull.integrity / entered : 0;
    const cause: LossCause | null =
      world.hull.integrity <= 0
        ? "hullDestroyed"
        : world.power.reactor.status === "breached"
          ? "containmentBreach"
          : world.damageControl.detonated !== null
            ? "magazineDetonation"
            : world.crew.effectiveness <= 0
              ? "crewLost"
              : null;
    if (cause) {
      world.outcome = { result: "lost", cause, time: world.time, stats, hullKept };
      emit({ type: "engagementLost", cause, stats });
      return;
    }
    if (world.ftl.status === "jumped") {
      world.outcome = { result: "withdrawn", time: world.time, stats, hullKept };
      emit({ type: "engagementWithdrawn", stats });
      return;
    }
    // A scenario without waves (a sandbox or system test) never ends in victory.
    const waves = world.scheduledWaves;
    const allArrived =
      !world.wavesToCome &&
      waves.length > 0 &&
      waves.every((w) => world.wavesArrived.includes(w.id));
    if (allArrived && world.contacts.length === 0) {
      world.outcome = { result: "won", time: world.time, stats, hullKept };
      emit({ type: "engagementWon", stats });
    }
  },
};
