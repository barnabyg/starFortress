import type { DeepReadonly, Outcome } from "../engine/index.ts";
import { scoreTuning, type Difficulty } from "./tuning.ts";

export type Rating = (typeof scoreTuning.ratings)[number]["rating"];

/** One contribution to an engagement's score. */
export interface ScorePart {
  id: "hull" | "result" | "kills" | "intercepts" | "time" | "ammo" | "limit" | "difficulty";
  points: number;
}

export interface EngagementScore {
  total: number;
  /** The difficulty's multiplier. */
  multiplier: number;
  /** Null for a defeat, or a victory below the lowest rating. */
  rating: Rating | null;
  /** In display order; their points add up to `total`. */
  parts: ScorePart[];
}

/**
 * An engagement's score from its outcome and the difficulty: hull kept, the result (victory,
 * or a smaller award for a withdrawal), kills, missiles stopped and speed score (none for a
 * withdrawal: jumping out early is no merit); ammunition used costs. A victory's sum never falls
 * below `victoryFloor` and a withdrawal's never rises above `withdrawalCap` (a `limit` part, shown
 * only when it applies), so any withdrawal scores below any victory on the same difficulty. The
 * sum is rated, then multiplied by the difficulty's multiplier (shown as its own part).
 */
export function scoreEngagement(
  outcome: DeepReadonly<Outcome>,
  difficulty: Difficulty,
): EngagementScore {
  const t = scoreTuning;
  const { stats } = outcome;
  const won = outcome.result === "won";
  const withdrawn = outcome.result === "withdrawn";
  const raw: ScorePart[] = [
    { id: "hull", points: t.hull * outcome.hullKept },
    { id: "result", points: won ? t.victory : withdrawn ? t.withdrawal : 0 },
    { id: "kills", points: t.kill * stats.kills },
    { id: "intercepts", points: t.intercept * stats.intercepts },
    {
      id: "time",
      points: withdrawn ? 0 : Math.max(0, t.timeBonus - t.timePenaltyPerSecond * outcome.time),
    },
    {
      id: "ammo",
      points: -(
        t.pdRound * stats.pdRoundsFired +
        t.slug * stats.slugsFired +
        t.missile * stats.missilesFired
      ),
    },
  ];
  // Whole points (and never -0) per part, so the parts add up exactly.
  const parts = raw.map((part) => ({ ...part, points: Math.round(part.points) || 0 }));
  const sum = parts.reduce((total, part) => total + part.points, 0);
  const limited = won
    ? Math.max(sum, t.victoryFloor)
    : withdrawn
      ? Math.min(sum, t.withdrawalCap)
      : sum;
  if (limited !== sum) parts.push({ id: "limit", points: limited - sum });
  const base = limited;
  const multiplier = t.multiplier[difficulty];
  const total = Math.round(base * multiplier);
  // The multiplier's share, so the parts add up to the total.
  parts.push({ id: "difficulty", points: total - base });
  const rating = won ? (t.ratings.find((r) => base >= r.min)?.rating ?? null) : null;
  return { total, multiplier, rating, parts };
}
