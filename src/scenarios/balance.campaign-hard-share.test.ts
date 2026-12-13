import { expect, it } from "vitest";
import { competentPlayer, runCampaign } from "./balance.ts";
import { SHARE_SEEDS, SIMULATION_TIMEOUT_MS } from "./balanceBands.ts";

// Hard is meant to be hard, but not a wall at engagement 2: the competent captain gets past it
// on at least one seed in five (measured at 6 of 20 when this band was set). In a file of its
// own so its 20 campaign runs spread to another worker; its limit is four campaign runs' worth,
// since most runs are short (Hard stops most seeds by engagement 2).
it(
  "on hard, the competent player gets past engagement 2 in sequence on at least one seed in five",
  () => {
    const past = SHARE_SEEDS.filter(
      (seed) => runCampaign("hard", seed, competentPlayer).length > 2,
    ).length;
    expect(past).toBeGreaterThanOrEqual(SHARE_SEEDS.length / 5);
  },
  4 * SIMULATION_TIMEOUT_MS,
);
