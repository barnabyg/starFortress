import type { DeepReadonly, LossCause, Outcome } from "../engine/index.ts";
import { difficultyLabels } from "../game/difficulty.ts";
import { scoreEngagement, type Rating, type ScorePart } from "../game/score.ts";
import type { Difficulty } from "../game/tuning.ts";
import { formatClock } from "./panels/alertBar.ts";

export interface EndSummary {
  title: "Victory" | "Withdrawn" | "Defeat";
  reason: string;
  stats: { id: string; label: string; value: string }[];
  score: {
    total: number;
    rating: Rating | null;
    /** How the score was built up; the points add up to `total`. */
    lines: { id: ScorePart["id"]; label: string; value: string; points: number }[];
  };
}

const lossReasons: Record<LossCause, string> = {
  hullDestroyed: "Hull integrity lost",
  containmentBreach: "Reactor containment breached",
  magazineDetonation: "Missile magazine detonated",
  crewLost: "Crew can no longer fight the ship",
};

const titles: Record<Outcome["result"], EndSummary["title"]> = {
  won: "Victory",
  withdrawn: "Withdrawn",
  lost: "Defeat",
};

/** What the end screen says about a finished engagement, including its score. */
export function summariseOutcome(
  outcome: DeepReadonly<Outcome>,
  difficulty: Difficulty,
): EndSummary {
  const { stats } = outcome;
  const title = titles[outcome.result];
  const score = scoreEngagement(outcome, difficulty);
  const describe: Record<ScorePart["id"], { label: string; value: string }> = {
    hull: { label: "Hull kept", value: `${String(Math.round(100 * outcome.hullKept))}%` },
    result: { label: title, value: "" },
    kills: { label: "Kills", value: String(stats.kills) },
    intercepts: { label: "Missiles stopped", value: String(stats.intercepts) },
    time: { label: "Time", value: formatClock(outcome.time) },
    ammo: {
      label: "Ammunition used",
      value: [
        `${String(Math.round(stats.pdRoundsFired))} rounds`,
        `${String(stats.slugsFired)} slugs`,
        ...(stats.missilesFired > 0 ? [`${String(stats.missilesFired)} missiles`] : []),
      ].join(" · "),
    },
    limit: {
      label: outcome.result === "withdrawn" ? "Withdrawal cap" : "Victory minimum",
      value: "",
    },
    difficulty: {
      label: `${difficultyLabels[difficulty]} difficulty`,
      value: `×${String(score.multiplier)}`,
    },
  };
  return {
    title,
    reason:
      outcome.result === "won"
        ? "All threats destroyed"
        : outcome.result === "withdrawn"
          ? "FTL jump: the ship withdrew from the engagement"
          : lossReasons[outcome.cause],
    stats: [
      { id: "time", label: "Time", value: formatClock(outcome.time) },
      { id: "kills", label: "Kills", value: String(stats.kills) },
      { id: "intercepts", label: "Missiles stopped", value: String(stats.intercepts) },
      { id: "damage", label: "Damage taken", value: String(Math.round(stats.damageTaken)) },
    ],
    score: {
      total: score.total,
      rating: score.rating,
      lines: score.parts.map(({ id, points }) => ({ id, ...describe[id], points })),
    },
  };
}
