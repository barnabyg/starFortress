import { describe, expect, it } from "vitest";
import { enemyTypes, isCapitalShip, isMajorWarship } from "./index.ts";

describe("enemy threat tiers (design doc §6)", () => {
  it("puts each first-playable type in its design tier", () => {
    const tiers = Object.fromEntries(Object.entries(enemyTypes).map(([id, t]) => [id, t.tier]));
    expect(tiers).toEqual({
      hornet: "swarm",
      missile: "munition",
      torpedo: "munition",
      frigate: "light",
      destroyer: "light",
      cruiser: "medium",
      jammer: "medium",
      battleship: "heavy",
      fighter: "swarm",
      carrier: "heavy",
      tender: "medium",
    });
  });

  it("calls only heavy and boss ships capital ships", () => {
    expect(Object.keys(enemyTypes).filter(isCapitalShip)).toEqual(["battleship", "carrier"]);
  });

  it("counts medium tier and up as major warships (cruisers included)", () => {
    expect(Object.keys(enemyTypes).filter(isMajorWarship)).toEqual([
      "cruiser",
      "jammer",
      "battleship",
      "carrier",
      "tender",
    ]);
  });

  it("treats kinds it does not know as neither", () => {
    expect(isCapitalShip("corvette")).toBe(false);
    expect(isMajorWarship("corvette")).toBe(false);
  });
});
