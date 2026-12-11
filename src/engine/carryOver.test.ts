import { describe, expect, it } from "vitest";
import { createEngagement, type Scenario } from "./index.ts";

const base: Scenario = { id: "carry", name: "Carry-over", waves: [] };

describe("carried-over ship condition", () => {
  it("starts with a damaged hull below its maximum", () => {
    const snapshot = createEngagement({ ...base, startingHull: 62, hullMax: 100 }, 1).snapshot();
    expect(snapshot.hull).toEqual({ integrity: 62, max: 100, entered: 62 });
  });

  it("starts each rail battery with its own remaining slugs", () => {
    const snapshot = createEngagement(
      { ...base, railSlugs: { railFore: 120, railAft: 300 } },
      1,
    ).snapshot();
    const slugs = Object.fromEntries(snapshot.rail.batteries.map((b) => [b.id, b.slugs]));
    expect(slugs).toEqual({ railFore: 120, railAft: 300 });
  });

  it("starts compartments damaged and short of crew, and DC teams short of members", () => {
    const snapshot = createEngagement(
      {
        ...base,
        startingCompartments: { engineering: { damage: 0.4, crew: 10 } },
        startingDcTeams: { B: 2 },
      },
      1,
    ).snapshot();
    const engineering = snapshot.damageControl.compartments.engineering;
    expect(engineering.damage).toBeCloseTo(0.4);
    expect(engineering.crew).toBe(10);
    expect(engineering.crewMax).toBeGreaterThan(10);
    expect(snapshot.damageControl.teams.find((t) => t.id === "B")?.members).toBe(2);
    const fresh = createEngagement(base, 1).snapshot();
    expect(snapshot.crew.total).toBe(fresh.crew.total - (engineering.crewMax - 10) - 2);
    expect(snapshot.crew.max).toBe(fresh.crew.max);
  });
});
