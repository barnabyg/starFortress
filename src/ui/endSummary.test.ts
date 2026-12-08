import { describe, expect, it } from "vitest";
import { summariseOutcome } from "./endSummary.ts";

const stats = { kills: 7, intercepts: 5, damageTaken: 42.4 };

describe("end screen summary", () => {
  it("a victory gives the time, kills and damage taken", () => {
    expect(summariseOutcome({ result: "won", time: 125.3, stats })).toEqual({
      title: "Victory",
      reason: "All threats destroyed",
      stats: [
        { id: "time", label: "Time", value: "02:05.3" },
        { id: "kills", label: "Kills", value: "7" },
        { id: "intercepts", label: "Missiles stopped", value: "5" },
        { id: "damage", label: "Damage taken", value: "42" },
      ],
    });
  });

  it("a defeat names its cause", () => {
    const hull = summariseOutcome({ result: "lost", cause: "hullDestroyed", time: 9, stats });
    expect(hull.title).toBe("Defeat");
    expect(hull.reason).toBe("Hull integrity lost");
    const breach = summariseOutcome({ result: "lost", cause: "containmentBreach", time: 9, stats });
    expect(breach.reason).toBe("Reactor containment breached");
  });
});
