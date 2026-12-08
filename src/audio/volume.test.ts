import { describe, expect, it } from "vitest";
import { createVolumeSettings, defaultVolumes, type VolumeStorage } from "./volume.ts";

function memoryStorage(initial: Record<string, string> = {}): VolumeStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe("volume settings", () => {
  it("starts at the defaults with nothing stored", () => {
    expect(createVolumeSettings(memoryStorage()).get()).toEqual(defaultVolumes);
  });

  it("persists a change so the next visit starts with it", () => {
    const storage = memoryStorage();
    createVolumeSettings(storage).set("ambience", 0.25);

    expect(createVolumeSettings(storage).get()).toEqual({ ...defaultVolumes, ambience: 0.25 });
  });

  it("tells listeners about changes", () => {
    const settings = createVolumeSettings(memoryStorage());
    const heard: number[] = [];
    settings.onChange((volumes) => heard.push(volumes.voice));
    settings.set("voice", 0.4);

    expect(heard).toEqual([0.4]);
  });

  it("clamps volumes to 0..1 and ignores corrupt stored values", () => {
    const storage = memoryStorage({ "starFortress.volume": '{"effects":7,"voice":"loud"}' });
    const settings = createVolumeSettings(storage);
    expect(settings.get()).toEqual({ ...defaultVolumes, effects: 1 });

    settings.set("ambience", -3);
    expect(settings.get().ambience).toBe(0);
    expect(createVolumeSettings(memoryStorage({ "starFortress.volume": "{" })).get()).toEqual(
      defaultVolumes,
    );
  });

  it("still works when storage refuses to save", () => {
    const settings = createVolumeSettings({
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    });
    settings.set("effects", 0.5);

    expect(settings.get().effects).toBe(0.5);
  });
});
