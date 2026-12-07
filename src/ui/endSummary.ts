import type { DeepReadonly, LossCause, Outcome } from "../engine/index.ts";
import { formatClock } from "./panels/alertBar.ts";

export interface EndSummary {
  title: "Victory" | "Defeat";
  reason: string;
  stats: { id: string; label: string; value: string }[];
}

const lossReasons: Record<LossCause, string> = {
  hullDestroyed: "Hull integrity lost",
  containmentBreach: "Reactor containment breached",
  crewLost: "Crew can no longer fight the ship",
};

/** What the end screen says about a finished engagement. */
export function summariseOutcome(outcome: DeepReadonly<Outcome>): EndSummary {
  const { stats } = outcome;
  return {
    title: outcome.result === "won" ? "Victory" : "Defeat",
    reason: outcome.result === "won" ? "All threats destroyed" : lossReasons[outcome.cause],
    stats: [
      { id: "time", label: "Time", value: formatClock(outcome.time) },
      { id: "kills", label: "Kills", value: String(stats.kills) },
      { id: "intercepts", label: "Missiles stopped", value: String(stats.intercepts) },
      { id: "damage", label: "Damage taken", value: String(Math.round(stats.damageTaken)) },
    ],
  };
}
