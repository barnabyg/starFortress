import { describe, expect, it } from "vitest";
import { createEnumSetting, memoryStorage, type SettingStorage } from "./settings.ts";

const spec = { key: "test.colour", options: ["red", "green"] as const, fallback: "red" } as const;

describe("enum setting", () => {
  it("starts at the fallback and remembers a choice under its key as the plain option", () => {
    const storage = memoryStorage();
    expect(createEnumSetting(spec, storage).get()).toBe("red");
    createEnumSetting(spec, storage).set("green");
    expect(storage.getItem("test.colour")).toBe("green");
    expect(createEnumSetting(spec, storage).get()).toBe("green");
  });

  it("ignores stored values that are not options, and refuses to set them", () => {
    const storage = memoryStorage();
    storage.setItem("test.colour", "blue");
    const setting = createEnumSetting(spec, storage);
    expect(setting.get()).toBe("red");
    setting.set("blue" as "red");
    expect(setting.get()).toBe("red");
  });

  it("keeps the choice in memory when storage is blocked or missing", () => {
    const blocked: SettingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    for (const storage of [blocked, undefined]) {
      const setting = createEnumSetting(spec, storage);
      setting.set("green");
      expect(setting.get()).toBe("green");
    }
  });
});
