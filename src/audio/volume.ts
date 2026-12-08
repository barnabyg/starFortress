import type { SettingStorage } from "../settings.ts";

/** Mixer buses with their own volume setting. */
export const audioBuses = ["voice", "effects", "ambience"] as const;
export type AudioBus = (typeof audioBuses)[number];

/** Volume per bus, 0 to 1. */
export type Volumes = Record<AudioBus, number>;

export const defaultVolumes: Readonly<Volumes> = { voice: 0.9, effects: 0.7, ambience: 0.5 };

/** The part of `localStorage` used here, so tests can pass an in-memory store. */
export type VolumeStorage = SettingStorage;

const STORAGE_KEY = "starFortress.volume";

export interface VolumeSettings {
  get(): Readonly<Volumes>;
  set(bus: AudioBus, volume: number): void;
  onChange(listener: (volumes: Readonly<Volumes>) => void): () => void;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

function load(storage: VolumeStorage): Volumes {
  const volumes: Volumes = { ...defaultVolumes };
  let stored: unknown;
  try {
    stored = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    return volumes;
  }
  if (typeof stored !== "object" || stored === null) return volumes;
  for (const bus of audioBuses) {
    const value = (stored as Record<string, unknown>)[bus];
    if (typeof value === "number" && Number.isFinite(value)) volumes[bus] = clamp01(value);
  }
  return volumes;
}

/** Volume per bus, persisted in local storage. */
export function createVolumeSettings(storage: VolumeStorage): VolumeSettings {
  const volumes = load(storage);
  const listeners = new Set<(volumes: Readonly<Volumes>) => void>();
  return {
    get: () => ({ ...volumes }),
    set(bus, volume) {
      volumes[bus] = clamp01(volume);
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(volumes));
      } catch {
        // Private browsing or a full quota: keep the setting for this visit only.
      }
      for (const listener of listeners) listener({ ...volumes });
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
