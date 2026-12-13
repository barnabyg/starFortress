/**
 * Balance bands: the tuning contract (design doc §7). Each scripted player must land in its band
 * for every campaign engagement and difficulty, on a fixed set of seeds, both with a fresh ship
 * and playing the campaign in sequence through refit. Retune through tuning data until they pass;
 * change a band only on purpose. The `balance.*.test.ts` files check them, split so they run in
 * parallel.
 */
import { describe, expect, it } from "vitest";
import { difficulties, type Difficulty } from "../game/campaign.ts";
import {
  carelessPlayer,
  competentPlayer,
  passivePlayer,
  runCampaign,
  runFresh,
  type BalanceResult,
  type ScriptedPlayer,
} from "./balance.ts";
import { campaign } from "./campaign.ts";

/** The seeds every band is checked on. Don't drop a seed to make a band pass: retune instead. */
export const BALANCE_SEEDS = [1, 2, 3, 4, 5] as const;

/**
 * Seeds for bands stated as a share of runs (how often the competent captain gets past
 * engagement 2 on Hard in sequence): five seeds are too few to measure a share, since one
 * run decided by a sliver of hull flips the result.
 */
export const SHARE_SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

/**
 * Per-test limit for headless runs. One seed of a whole campaign takes 1–3 s locally but
 * several times that on a CI runner, past Vitest's 5 s default. Every balance test that plays
 * engagements passes this (or, for many campaign runs in one test, a stated multiple of it).
 */
export const SIMULATION_TIMEOUT_MS = 30_000;

/** What one engagement must end in. Hull is a fraction of maximum; a loss counts as 0. */
export interface Band {
  result?: "won" | "lost";
  /** Exclusive bounds on the final hull fraction. */
  hullAbove?: number;
  hullBelow?: number;
}

const won = (hullAbove = 0, hullBelow?: number): Band =>
  hullBelow === undefined ? { result: "won", hullAbove } : { result: "won", hullAbove, hullBelow };
const lost: Band = { result: "lost" };
const below = (hullBelow: number): Band => ({ hullBelow });

export type PlayerName = "passive" | "careless" | "competent";

export const players: Readonly<Record<PlayerName, () => ScriptedPlayer>> = {
  passive: () => passivePlayer,
  careless: carelessPlayer,
  competent: competentPlayer,
};

type Bands = Readonly<Record<Difficulty, readonly Band[]>>;

/** Fresh-ship bands, per player and difficulty, one per campaign engagement. */
export const freshBands: Readonly<Record<PlayerName, Bands>> = {
  // Doing nothing never wins cleanly: engagement 1 needs at least one action (more PD power).
  passive: {
    easy: [below(0.7), lost, lost, lost, lost, lost, lost, lost],
    normal: [below(0.7), lost, lost, lost, lost, lost, lost, lost],
    hard: [below(0.7), lost, lost, lost, lost, lost, lost, lost],
  },
  // Setting power once without steering or fighting fires stops working at the cruiser.
  careless: {
    easy: [won(0.6), below(0.98), lost, lost, lost, lost, lost, lost],
    normal: [won(0.5, 0.8), below(0.6), lost, lost, lost, lost, lost, lost],
    hard: [below(0.5), lost, lost, lost, lost, lost, lost, lost],
  },
  competent: {
    easy: [won(0.6), won(0.6), won(0.6), won(0.6), won(0.6), won(0.6), won(0.6), won(0.6)],
    normal: [
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
      won(0.3, 0.8),
    ],
    // Hard may beat the competent player from engagement 4 on, but needn't: if it wins, it
    // wins badly.
    hard: [
      won(0.1, 0.5),
      below(0.4),
      won(0.2, 0.6),
      below(0.5),
      below(0.5),
      below(0.5),
      below(0.5),
      below(0.5),
    ],
  },
};

/**
 * Campaign-in-sequence bands, per player and difficulty: `losesBy`, the engagement by which the
 * player must have lost, or `winsAll` with the hull it must keep after every engagement.
 */
export type SequenceBand = { losesBy: number } | { winsAll: true; hullAbove: number };

export const sequenceBands: Readonly<Record<PlayerName, Record<Difficulty, SequenceBand>>> = {
  passive: { easy: { losesBy: 2 }, normal: { losesBy: 2 }, hard: { losesBy: 2 } },
  careless: { easy: { losesBy: 3 }, normal: { losesBy: 3 }, hard: { losesBy: 3 } },
  competent: {
    easy: { winsAll: true, hullAbove: 0.6 },
    normal: { winsAll: true, hullAbove: 0 },
    // Hard must beat the competent player somewhere in the campaign.
    hard: { losesBy: campaign.length },
  },
};

const finalHull = (r: BalanceResult): number => (r.result === "won" ? r.hull : 0);

function expectInBand(r: BalanceResult, band: Band, label: string): void {
  if (band.result) expect(r.result, label).toBe(band.result);
  if (band.hullAbove !== undefined) expect(finalHull(r), label).toBeGreaterThan(band.hullAbove);
  if (band.hullBelow !== undefined) expect(finalHull(r), label).toBeLessThan(band.hullBelow);
}

const percent = (r: BalanceResult): string =>
  `${r.result ?? "unfinished"} at ${(r.hull * 100).toFixed(0)} %`;

/** Band tests for one campaign engagement (from 1), fresh ship, every player and difficulty. */
export function describeFreshBands(engagement: number): void {
  describe(`balance bands: engagement ${String(engagement)}, fresh ship`, () => {
    for (const name of Object.keys(players) as PlayerName[]) {
      for (const difficulty of difficulties) {
        const band = freshBands[name][difficulty][engagement - 1];
        if (!band) throw new Error(`No ${name} band for engagement ${String(engagement)}`);
        for (const seed of BALANCE_SEEDS) {
          it(
            `${name} player on ${difficulty}, seed ${String(seed)}: ${JSON.stringify(band)}`,
            () => {
              const r = runFresh(engagement, difficulty, seed, players[name]);
              expectInBand(r, band, `seed ${String(seed)}: ${percent(r)}`);
            },
            SIMULATION_TIMEOUT_MS,
          );
        }
      }
    }
  });
}

/** Band tests for the whole campaign in sequence through refit, on one difficulty. */
export function describeSequenceBands(difficulty: Difficulty): void {
  describe(`balance bands: campaign in sequence on ${difficulty}`, () => {
    for (const name of Object.keys(players) as PlayerName[]) {
      const band = sequenceBands[name][difficulty];
      for (const seed of BALANCE_SEEDS) {
        it(
          `${name} player, seed ${String(seed)}: ${JSON.stringify(band)}`,
          () => {
            const results = runCampaign(difficulty, seed, players[name]);
            const label = `seed ${String(seed)}: ${results.map(percent).join(", ")}`;
            const last = results[results.length - 1];
            if ("losesBy" in band) {
              expect(last?.result, label).toBe("lost");
              expect(last?.engagement, label).toBeLessThanOrEqual(band.losesBy);
            } else {
              expect(
                results.map((r) => r.result),
                label,
              ).toEqual(campaign.map(() => "won"));
              for (const r of results) expect(r.hull, label).toBeGreaterThan(band.hullAbove);
            }
          },
          SIMULATION_TIMEOUT_MS,
        );
      }
    }
  });
}
