import {
  browserStorage,
  createEnumSetting,
  type EnumSetting,
  type SettingStorage,
} from "../settings.ts";

/** How much the cut-scene director may interrupt the player. */
export const cinematicsOptions = ["full", "reduced", "feedOnly"] as const;
export type Cinematics = (typeof cinematicsOptions)[number];

export const cinematicsLabels: Readonly<Record<Cinematics, string>> = {
  full: "Full",
  reduced: "Reduced",
  feedOnly: "Feed only",
};

export type { SettingStorage } from "../settings.ts";
export type CinematicsSetting = EnumSetting<Cinematics>;

/**
 * The player's cinematics setting (full / reduced / feed only), persisted in `storage`.
 * Unreadable or unavailable storage falls back to "full" and keeps the choice in memory.
 */
export const createCinematicsSetting = (storage: SettingStorage | undefined): CinematicsSetting =>
  createEnumSetting(
    { key: "starFortress.cinematics", options: cinematicsOptions, fallback: "full" },
    storage,
  );

/** The game's cinematics setting, backed by local storage. */
export const cinematicsSetting: CinematicsSetting = createCinematicsSetting(browserStorage());
