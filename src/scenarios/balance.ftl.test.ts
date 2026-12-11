import { describe, expect, it } from "vitest";
import { BALANCE_SEEDS } from "./balanceBands.ts";
import { carelessPlayer, runFresh, type ScriptedPlayer } from "./balance.ts";

/** The careless captain, who also starts the FTL spool at once and leaves power as it is. */
const fleeingCarelessPlayer = (): ScriptedPlayer => {
  const player = carelessPlayer();
  let spooling = false;
  return (snapshot) => {
    const commands = player(snapshot);
    if (!spooling) {
      spooling = true;
      commands.push({ type: "startFtlSpool" });
    }
    return commands;
  };
};

describe("balance: withdrawing is no free escape", () => {
  // Spooling on top of a full bus browns out, and the FTL line is shed first: without making
  // room for it the spool barely moves, and the careless player still loses from engagement 3.
  for (const engagement of [3, 4, 5]) {
    it(`a careless player spooling from the start loses engagement ${String(engagement)} on normal`, () => {
      for (const seed of BALANCE_SEEDS) {
        const r = runFresh(engagement, "normal", seed, fleeingCarelessPlayer);
        expect(r.result, `seed ${String(seed)}`).toBe("lost");
      }
    });
  }
});
