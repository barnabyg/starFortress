import type { CombatStats } from "../combat.ts";
import type { System, SystemContext } from "../system.ts";
import { damageControlTuning } from "../tuning/damageControl.ts";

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

/**
 * The repair window after a victory: the last enemy is gone and the win is locked in, but the
 * ship has `endsAt - time` seconds before it jumps out, for damage control to fight fires and
 * repair. Only systems marked `runsInRepairWindow` tick, and nothing can now lose the
 * engagement. `won` is the outcome as it stood at the last kill; it becomes `outcome` when the
 * window closes.
 */
export interface RepairWindow {
  endsAt: number;
  won: Outcome & { result: "won" };
}

/** Why a repair window closed: its time ran out, the captain ended it, or a magazine was about to cook off. */
export type RepairWindowEnd = "timeUp" | "endedNow" | "cookOff";

declare module "../model.ts" {
  interface WorldState {
    /** Null while the battle runs. Once set, the engine stops advancing. */
    outcome: Outcome | null;
    /** Set between a victory and the jump out, while damage control has time to work. */
    repairWindow: RepairWindow | null;
  }
  interface Scenario {
    /** Seconds of repair window after a victory; 0 or unset ends the engagement at the last kill. */
    repairWindow?: number;
  }
  interface PlayerCommandMap {
    /** End the repair window now and jump out. */
    endRepairWindow: NoPayload;
  }
  interface DomainEventMap {
    /** The last enemy is gone: the win is locked in, and `seconds` of repair window begin. */
    areaSecured: { seconds: number };
    /** The repair window closed; the engagement ends as a victory. */
    repairWindowEnded: { reason: RepairWindowEnd };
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
  runsInRepairWindow: true,

  init(world) {
    world.outcome = null;
    world.repairWindow = null;
  },

  command(command, ctx) {
    if (command.type === "endRepairWindow" && ctx.world.repairWindow) {
      closeRepairWindow(ctx, "endedNow");
    }
  },

  tick(ctx) {
    const { world, scenario, emit } = ctx;
    if (world.outcome) return;
    const window = world.repairWindow;
    if (window) {
      // The ship jumps out before a burning magazine can detonate.
      const cookingOff = Object.values(world.damageControl.compartments).some(
        (c) => c.cookOff !== null && c.cookOff <= damageControlTuning.repairWindowCookOffMargin,
      );
      if (cookingOff) closeRepairWindow(ctx, "cookOff");
      else if (world.time >= window.endsAt - 1e-9) closeRepairWindow(ctx, "timeUp");
      return;
    }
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
      const won = { result: "won" as const, time: world.time, stats, hullKept };
      const seconds = scenario.repairWindow ?? 0;
      if (seconds > 0) {
        world.repairWindow = { endsAt: world.time + seconds, won };
        emit({ type: "areaSecured", seconds });
        return;
      }
      world.outcome = won;
      emit({ type: "engagementWon", stats });
    }
  },
};

/** End the repair window: the engagement ends as the victory locked in at the last kill. */
function closeRepairWindow(
  { world, emit }: Pick<SystemContext, "world" | "emit">,
  reason: RepairWindowEnd,
): void {
  const window = world.repairWindow;
  if (!window || world.outcome) return;
  world.repairWindow = null;
  world.outcome = window.won;
  emit({ type: "repairWindowEnded", reason });
  emit({ type: "engagementWon", stats: window.won.stats });
}
