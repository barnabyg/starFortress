import type { WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { ftlTuning } from "../tuning/ftl.ts";
import { requestPower } from "./power.ts";

/** `jumped` once the spool completes: the engagement ends as a withdrawal. */
export type FtlStatus = "idle" | "spooling" | "jumped";

export interface FtlState {
  status: FtlStatus;
  /** Seconds of full-power spooling done; the jump comes at `spoolTime`. */
  progress: number;
  /** Seconds of full-power spooling the jump needs. */
  spoolTime: number;
}

declare module "../model.ts" {
  interface WorldState {
    ftl: FtlState;
  }
  interface Scenario {
    /** Seconds the FTL spool takes; defaults to `ftlTuning.spoolTime`. The campaign sets it by difficulty. */
    ftlSpoolTime?: number;
  }
  interface PlayerCommandMap {
    /** Start spooling the FTL drive to withdraw from the engagement. */
    startFtlSpool: NoPayload;
    /** Stop spooling; the progress is lost. */
    cancelFtlSpool: NoPayload;
  }
  interface DomainEventMap {
    ftlSpoolStarted: { spoolTime: number };
    ftlSpoolHalfway: NoPayload;
    /** `ftlTuning.finalSeconds` of spooling left. */
    ftlSpoolFinalSeconds: { remaining: number };
    /** A heavy hit took `lost` seconds off the spool. */
    ftlSpoolSetBack: { lost: number; progress: number };
    ftlSpoolCancelled: NoPayload;
    /** The spool completed: the ship jumps out. */
    ftlJumped: NoPayload;
  }
}

function requestFtlPower(world: WorldState): void {
  requestPower(world, "ftl", world.ftl.status === "spooling" ? ftlTuning.spoolPower : 0);
}

/**
 * FTL drive: a spool the player starts and cancels, drawing a large constant power from its bus
 * line and progressing in proportion to the power delivered. Heavy hits set it back; when it
 * completes the ship jumps and `outcome` ends the engagement as a withdrawal. Ticks after
 * `compartmentHits` (reads this tick's hits after shields) and before `hull`.
 */
export const ftl: System = {
  id: "ftl",

  init(world, scenario) {
    world.ftl = {
      status: "idle",
      progress: 0,
      spoolTime: Math.max(1, scenario.ftlSpoolTime ?? ftlTuning.spoolTime),
    };
    requestFtlPower(world);
  },

  command(command, { world, emit }) {
    const state = world.ftl;
    switch (command.type) {
      case "startFtlSpool":
        if (state.status !== "idle") return;
        state.status = "spooling";
        state.progress = 0;
        emit({ type: "ftlSpoolStarted", spoolTime: state.spoolTime });
        break;
      case "cancelFtlSpool":
        if (state.status !== "spooling") return;
        state.status = "idle";
        state.progress = 0;
        emit({ type: "ftlSpoolCancelled" });
        break;
      default:
        return;
    }
    requestFtlPower(world);
  },

  tick({ world, dt, emit }) {
    const state = world.ftl;
    if (state.status !== "spooling") return;
    const t = ftlTuning;
    const before = state.progress;
    const powered = Math.min(1, world.power.bus.ftl.delivered / t.spoolPower);
    let progress = before + powered * dt;
    // Float sums of whole ticks land a hair short of whole seconds.
    if (progress >= state.spoolTime - 1e-9) progress = state.spoolTime;

    const heavy = world.pendingHits.filter((hit) => hit.damage >= t.heavyHitDamage).length;
    if (heavy > 0) {
      const after = Math.max(0, progress - heavy * t.heavyHitSetback * state.spoolTime);
      emit({ type: "ftlSpoolSetBack", lost: progress - after, progress: after });
      progress = after;
    }
    state.progress = Math.min(state.spoolTime, progress);

    // Announced on the way up only; a setback re-arms them.
    const crossed = (mark: number): boolean => before < mark && state.progress >= mark;
    if (crossed(state.spoolTime / 2)) emit({ type: "ftlSpoolHalfway" });
    const final = state.spoolTime - t.finalSeconds;
    if (final > 0 && crossed(final)) {
      emit({ type: "ftlSpoolFinalSeconds", remaining: t.finalSeconds });
    }
    if (state.progress >= state.spoolTime) {
      state.status = "jumped";
      requestFtlPower(world);
      emit({ type: "ftlJumped" });
    }
  },
};
