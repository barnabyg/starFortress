import { describe, expect, it } from "vitest";
import { createCinematicsSetting, type SettingStorage } from "./settings.ts";

function memoryStorage(): SettingStorage {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe("cinematics setting", () => {
  it("defaults to full", () => {
    expect(createCinematicsSetting(memoryStorage()).get()).toBe("full");
  });

  it("is remembered across visits", () => {
    const storage = memoryStorage();
    createCinematicsSetting(storage).set("feedOnly");
    expect(createCinematicsSetting(storage).get()).toBe("feedOnly");
  });

  it("ignores a corrupt stored value", () => {
    const storage = memoryStorage();
    storage.setItem("starFortress.cinematics", "loud");
    expect(createCinematicsSetting(storage).get()).toBe("full");
  });

  it("still works when storage is unavailable", () => {
    const blocked: SettingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const setting = createCinematicsSetting(blocked);
    setting.set("reduced");
    expect(setting.get()).toBe("reduced");
  });
});
