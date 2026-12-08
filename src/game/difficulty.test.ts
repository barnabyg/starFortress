import { describe, expect, it } from "vitest";
import { createDifficultySetting, tacticalPauseAllowed } from "./difficulty.ts";

const memoryStorage = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

describe("difficulty setting", () => {
  it("defaults to normal and remembers the player's choice", () => {
    const storage = memoryStorage();
    expect(createDifficultySetting(storage).get()).toBe("normal");
    createDifficultySetting(storage).set("easy");
    expect(createDifficultySetting(storage).get()).toBe("easy");
  });

  it("offers tactical pause on easy only", () => {
    expect(tacticalPauseAllowed("easy")).toBe(true);
    expect(tacticalPauseAllowed("normal")).toBe(false);
    expect(tacticalPauseAllowed("hard")).toBe(false);
  });
});
