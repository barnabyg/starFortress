import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent, type Scenario } from "../engine/index.ts";
import { memoryStorage } from "../settings.ts";
import {
  CAMPAIGN_STORAGE_KEY,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  type Difficulty,
} from "./campaign.ts";
import {
  concludeRound,
  createSkirmishRecords,
  roundSeed,
  skirmishRound,
  startSkirmish,
} from "./skirmish.ts";

/** Who the director sends in the first `seconds` of a round, as spawn events. */
function arrivals(scenario: Scenario, seed: number, seconds = 200): DomainEvent[] {
  const engagement = createEngagement(scenario, seed);
  const seen: DomainEvent[] = [];
  for (let t = 0; t < seconds; t += 1) {
    engagement.advance(1);
    seen.push(...engagement.drainEvents().filter((e) => e.type === "waveArrived"));
  }
  return seen;
}

describe("skirmish rounds", () => {
  it("raise the threat budget every round, on every difficulty", () => {
    for (const difficulty of ["easy", "normal", "hard"] as Difficulty[]) {
      const budgets = [1, 2, 3, 4, 5, 6].map(
        (round) =>
          engagementScenario(skirmishRound(round), freshCondition(), difficulty).director?.budget ??
          0,
      );
      for (let i = 1; i < budgets.length; i++) {
        expect(budgets[i]).toBeGreaterThan(budgets[i - 1] ?? Infinity);
      }
    }
  });

  it("are the same battle for the same run seed, and a different one for another round", () => {
    const round = (n: number) => engagementScenario(skirmishRound(n), freshCondition(), "normal");
    const first = arrivals(round(1), roundSeed(77, 1));
    expect(first.length).toBeGreaterThan(0);
    expect(arrivals(round(1), roundSeed(77, 1))).toEqual(first);
    expect(arrivals(round(2), roundSeed(77, 2))).not.toEqual(first);
  });

  it("draw on every enemy type the director knows, capital ships as set pieces", () => {
    const late = skirmishRound(8).director;
    const sent = new Set([
      ...(late?.roster.map((entry) => entry.enemy) ?? []),
      ...(late?.setPieces.map((piece) => piece.enemy) ?? []),
    ]);
    expect([...sent].sort()).toEqual(
      [
        "battleship",
        "cruiser",
        "destroyer",
        "frigate",
        "hornet",
        "jammer",
        "missile",
        "torpedo",
        "fighter",
        "carrier",
        "tender",
      ].sort(),
    );
    expect(late?.setPieces.map((piece) => piece.enemy)).toEqual(["battleship", "carrier"]);
    expect(skirmishRound(1).director?.setPieces).toEqual([]);
    // A carrier comes once the round's budget can carry her as a set piece.
    const carriers = (n: number) =>
      skirmishRound(n).director?.setPieces.filter((piece) => piece.enemy === "carrier") ?? [];
    expect(carriers(4)).toEqual([]);
    expect(carriers(5)).toHaveLength(1);
    expect(late?.combinations).toContain("cruiserCrossfire");
    expect(late?.combinations).toContain("jammerSalvo");
  });
});

/**
 * Round 1 of a run: won (two drones close in and PD kills them), lost (no hull to lose) or
 * withdrawn (nothing comes and the ship spools its FTL drive and jumps out).
 */
function playedRound(result: "won" | "lost" | "withdrawn") {
  const scenario: Scenario =
    result === "withdrawn"
      ? { id: "r", name: "R", waves: [], ftlSpoolTime: 20 }
      : {
          id: "r",
          name: "R",
          ...(result === "lost" && { startingHull: 1 }),
          waves: [
            {
              id: "h",
              enemy: "hornet",
              count: 2,
              bearing: 90,
              range: 6_000,
              startTime: 0,
              spread: 3,
            },
          ],
        };
  const engagement = createEngagement(scenario, 1);
  if (result === "withdrawn") {
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.submit({ type: "startFtlSpool" });
  }
  for (let t = 0; t < 120 && !engagement.snapshot().outcome; t += 1) engagement.advance(1);
  const snapshot = engagement.snapshot();
  expect(snapshot.outcome?.result).toBe(result);
  return snapshot;
}

describe("a skirmish run", () => {
  it("starts at round 1 with a fresh ship, no score and its seed", () => {
    expect(startSkirmish(42)).toEqual({
      seed: 42,
      round: 1,
      condition: freshCondition(),
      score: 0,
    });
  });

  it("goes on to the next round through the refit after a win, banking the round's score", () => {
    const run = startSkirmish(42);
    const after = concludeRound(run, playedRound("won"), "normal");
    expect(after.ended).toBe(false);
    expect(after.run.round).toBe(2);
    expect(after.run.seed).toBe(42);
    expect(after.run.score).toBeGreaterThan(0);
    expect(after.report?.pdRoundsLoaded).toBeGreaterThanOrEqual(0);
  });

  it("earns refit supplies for a won round and carries what is unspent into the next", () => {
    const first = concludeRound(startSkirmish(42), playedRound("won"), "normal");
    expect(first.supplies?.earned).toBeGreaterThan(0);
    expect(first.run.supplies).toBe(first.supplies?.carried);
    const second = concludeRound(first.run, playedRound("won"), "normal");
    expect(second.supplies?.brought).toBe(first.run.supplies);
  });

  it("ends on a withdrawal, banking the round's score with no refit", () => {
    const run = { ...startSkirmish(42), round: 3, score: 1234 };
    const after = concludeRound(run, playedRound("withdrawn"), "normal");
    expect(after.ended).toBe(true);
    expect(after.run.score).toBeGreaterThan(1234);
    expect(after.run.round).toBe(4);
    expect(after.report).toBeNull();
  });

  it("ends on a loss, with the score banked before it", () => {
    const run = { ...startSkirmish(42), round: 3, score: 1234 };
    const after = concludeRound(run, playedRound("lost"), "normal");
    expect(after.ended).toBe(true);
    expect(after.run.score).toBe(1234);
    expect(after.report).toBeNull();
  });
});

describe("skirmish best scores", () => {
  it("are kept per difficulty and survive a reload", () => {
    const storage = memoryStorage();
    const records = createSkirmishRecords(storage);
    expect(records.best("normal")).toBeNull();
    expect(records.record("normal", 900)).toBe(true);
    expect(records.record("normal", 500)).toBe(false);
    expect(records.record("hard", 300)).toBe(true);

    const reloaded = createSkirmishRecords(storage);
    expect(reloaded.best("normal")).toBe(900);
    expect(reloaded.best("hard")).toBe(300);
    expect(reloaded.best("easy")).toBeNull();
  });

  it("fall back to none when storage is corrupt or blocked", () => {
    const corrupt = memoryStorage();
    corrupt.setItem("starFortress.skirmish", "{not json");
    expect(createSkirmishRecords(corrupt).best("normal")).toBeNull();
    corrupt.setItem("starFortress.skirmish", JSON.stringify({ version: 1, best: { normal: "x" } }));
    expect(createSkirmishRecords(corrupt).best("normal")).toBeNull();

    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const records = createSkirmishRecords(blocked);
    expect(records.best("normal")).toBeNull();
    expect(records.record("normal", 700)).toBe(true);
    expect(records.best("normal")).toBe(700);
  });

  it("leave campaign progress alone", () => {
    const storage = memoryStorage();
    const campaign = createCampaignStore(storage);
    campaign.save({ next: 2, condition: freshCondition(), score: 50 });
    const saved = storage.getItem(CAMPAIGN_STORAGE_KEY);

    const run = startSkirmish(1);
    concludeRound(run, playedRound("won"), "hard");
    createSkirmishRecords(storage).record("hard", 999);

    expect(storage.getItem(CAMPAIGN_STORAGE_KEY)).toBe(saved);
    expect(campaign.load()).toEqual({ next: 2, condition: freshCondition(), score: 50 });
  });
});
