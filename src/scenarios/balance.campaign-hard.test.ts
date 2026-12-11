import { expect, it } from "vitest";
import { competentPlayer, runCampaign } from "./balance.ts";
import { BALANCE_SEEDS, describeSequenceBands } from "./balanceBands.ts";

describeSequenceBands("hard");

it("on hard, the competent player usually gets past engagement 2 in sequence", () => {
  const past = BALANCE_SEEDS.filter(
    (seed) => runCampaign("hard", seed, competentPlayer).length > 2,
  ).length;
  expect(past).toBeGreaterThan(BALANCE_SEEDS.length / 2);
}, 60_000);
