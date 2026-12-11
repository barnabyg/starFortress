import { describe, expect, it } from "vitest";
import type { CombatStats, Outcome } from "../engine/index.ts";
import { summariseOutcome } from "./endSummary.ts";

const stats = {
  kills: 7,
  intercepts: 5,
  damageTaken: 42.4,
  pdRoundsFired: 0,
  slugsFired: 0,
  missilesFired: 0,
};

const won = (hullKept: number, time: number, over: Partial<CombatStats> = {}): Outcome => ({
  result: "won",
  time,
  hullKept,
  stats: {
    kills: 0,
    intercepts: 0,
    damageTaken: 0,
    pdRoundsFired: 0,
    slugsFired: 0,
    missilesFired: 0,
    ...over,
  },
});

describe("end screen summary", () => {
  it("a victory gives the time, kills and damage taken", () => {
    const summary = summariseOutcome(
      { result: "won", time: 125.3, stats, hullKept: 0.6 },
      "normal",
    );
    expect(summary.title).toBe("Victory");
    expect(summary.reason).toBe("All threats destroyed");
    expect(summary.stats).toEqual([
      { id: "time", label: "Time", value: "02:05" },
      { id: "kills", label: "Kills", value: "7" },
      { id: "intercepts", label: "Missiles stopped", value: "5" },
      { id: "damage", label: "Damage taken", value: "42" },
    ]);
  });

  it("a defeat names its cause", () => {
    const lost = (cause: "hullDestroyed" | "containmentBreach" | "magazineDetonation") =>
      summariseOutcome({ result: "lost", cause, time: 9, stats, hullKept: 0 }, "normal");
    expect(lost("hullDestroyed").title).toBe("Defeat");
    expect(lost("hullDestroyed").reason).toBe("Hull integrity lost");
    expect(lost("containmentBreach").reason).toBe("Reactor containment breached");
    expect(lost("magazineDetonation").reason).toBe("Missile magazine detonated");
  });

  it("a withdrawal says the ship jumped out", () => {
    const summary = summariseOutcome(
      { result: "withdrawn", time: 95, stats, hullKept: 0.8 },
      "normal",
    );
    expect(summary.title).toBe("Withdrawn");
    expect(summary.reason).toBe("FTL jump: the ship withdrew from the engagement");
  });
});

describe("engagement score", () => {
  // Worked example: hull 1000 × 100 %, win 500, kills 6 × 10, missiles 10 × 5,
  // time 600 − 2 × 100 s, ammunition −(1000 × 0.05 + 20 × 0.5). Base 1950, ×1.5 on normal.
  const clean = won(1, 100, { kills: 6, intercepts: 10, pdRoundsFired: 1000, slugsFired: 20 });

  it("is built up line by line from the engagement, and the lines add up to the total", () => {
    const { score } = summariseOutcome(clean, "normal");
    expect(score.lines).toEqual([
      { id: "hull", label: "Hull kept", value: "100%", points: 1000 },
      { id: "result", label: "Victory", value: "", points: 500 },
      { id: "kills", label: "Kills", value: "6", points: 60 },
      { id: "intercepts", label: "Missiles stopped", value: "10", points: 50 },
      { id: "time", label: "Time", value: "01:40", points: 400 },
      { id: "ammo", label: "Ammunition used", value: "1000 rounds · 20 slugs", points: -60 },
      { id: "difficulty", label: "Normal difficulty", value: "×1.5", points: 975 },
    ]);
    expect(score.total).toBe(2925);
    expect(score.rating).toBe("gold");
  });

  it("counts our missiles launched in the ammunition used", () => {
    // −(1000 × 0.05 + 20 × 0.5 + 4 × 2.5) = −70.
    const outcome = won(1, 100, { pdRoundsFired: 1000, slugsFired: 20, missilesFired: 4 });
    expect(summariseOutcome(outcome, "normal").score.lines.find((l) => l.id === "ammo")).toEqual({
      id: "ammo",
      label: "Ammunition used",
      value: "1000 rounds · 20 slugs · 4 missiles",
      points: -70,
    });
  });

  it("scores a clean win clearly higher than a narrow win on the same engagement", () => {
    const narrow = won(0.1, 100, { kills: 6, intercepts: 10, pdRoundsFired: 1000, slugsFired: 20 });
    const cleanScore = summariseOutcome(clean, "normal").score;
    const narrowScore = summariseOutcome(narrow, "normal").score;
    expect(narrowScore.total).toBe(1575);
    expect(narrowScore.rating).toBe("bronze");
    expect(cleanScore.total - narrowScore.total).toBeGreaterThan(1000);
  });

  it("rates the fight before the difficulty multiplier: gold 1750, silver 1400, bronze 1000", () => {
    // Slow wins (no time bonus): hull kept, the victory and kills only.
    const rating = (outcome: Outcome) => summariseOutcome(outcome, "hard").score.rating;
    expect(rating(won(1, 300, { kills: 25 }))).toBe("gold");
    expect(rating(won(1, 300, { kills: 24 }))).toBe("silver");
    expect(rating(won(0.9, 300))).toBe("silver");
    expect(rating(won(0.89, 300))).toBe("bronze");
    expect(rating(won(0.5, 300))).toBe("bronze");
    expect(rating(won(0.49, 300))).toBeNull();
  });

  it("multiplies the score on harder difficulties", () => {
    const narrow = won(0.1, 100, { kills: 6, intercepts: 10, pdRoundsFired: 1000, slugsFired: 20 });
    expect(summariseOutcome(narrow, "easy").score.total).toBe(1050);
    expect(summariseOutcome(narrow, "hard").score.total).toBe(2100);
    expect(summariseOutcome(narrow, "hard").score.lines.at(-1)).toEqual({
      id: "difficulty",
      label: "Hard difficulty",
      value: "×2",
      points: 1050,
    });
  });

  it("gives a defeat no victory points and no rating", () => {
    const { score } = summariseOutcome(
      { ...won(0, 300, { kills: 10 }), result: "lost", cause: "hullDestroyed" },
      "easy",
    );
    expect(score.lines.find((l) => l.id === "result")).toEqual({
      id: "result",
      label: "Defeat",
      value: "",
      points: 0,
    });
    expect(score.total).toBe(100);
    expect(score.rating).toBeNull();
  });

  it("scores a withdrawal lower than a victory with the same stats, with no rating", () => {
    const stats = { kills: 6, intercepts: 10, pdRoundsFired: 1000, slugsFired: 20 };
    const victory = summariseOutcome(won(0.9, 100, stats), "normal").score;
    const { score } = summariseOutcome({ ...won(0.9, 100, stats), result: "withdrawn" }, "normal");
    // Withdrawing earns a token 150 for the result and no speed bonus: fleeing fast is no merit.
    expect(score.lines.find((l) => l.id === "result")).toEqual({
      id: "result",
      label: "Withdrawn",
      value: "",
      points: 150,
    });
    expect(score.lines.find((l) => l.id === "time")?.points).toBe(0);
    expect(score.total).toBeLessThan(victory.total);
    expect(score.rating).toBeNull();
  });

  it("scores the best possible withdrawal below the worst possible victory, on every difficulty", () => {
    // Best case: full hull, out at once, many kills and missiles stopped, no ammunition spent.
    const best: Outcome = {
      ...won(1, 0, { kills: 200, intercepts: 200 }),
      result: "withdrawn",
    };
    // Worst case: a sliver of hull after a long fight, every magazine emptied, nothing killed.
    const worst = won(0.001, 3_600, { pdRoundsFired: 4_000, slugsFired: 800 });
    for (const difficulty of ["easy", "normal", "hard"] as const) {
      const withdrawal = summariseOutcome(best, difficulty).score;
      const victory = summariseOutcome(worst, difficulty).score;
      expect(withdrawal.total, difficulty).toBeLessThan(victory.total);
      // The limits show as their own lines, and the lines still add up.
      for (const score of [withdrawal, victory]) {
        expect(score.lines.some((l) => l.id === "limit")).toBe(true);
        expect(score.lines.reduce((sum, l) => sum + l.points, 0)).toBe(score.total);
      }
    }
  });
});
