/** How much the cut-scene director may interrupt the player. */
export const cinematicsOptions = ["full", "reduced", "feedOnly"] as const;
export type Cinematics = (typeof cinematicsOptions)[number];

export const cinematicsLabels: Readonly<Record<Cinematics, string>> = {
  full: "Full",
  reduced: "Reduced",
  feedOnly: "Feed only",
};

const STORAGE_KEY = "starFortress.cinematics";
const DEFAULT: Cinematics = "full";

const isCinematics = (value: unknown): value is Cinematics =>
  (cinematicsOptions as readonly unknown[]).includes(value);

/** The minimal slice of the Web Storage API the setting needs. */
export type SettingStorage = Pick<Storage, "getItem" | "setItem">;

export interface CinematicsSetting {
  get(): Cinematics;
  set(value: Cinematics): void;
}

/**
 * The player's cinematics setting (full / reduced / feed only), persisted in `storage`.
 * Unreadable or unavailable storage falls back to "full" and keeps the choice in memory.
 */
export function createCinematicsSetting(storage: SettingStorage | undefined): CinematicsSetting {
  let value: Cinematics = DEFAULT;
  try {
    const stored = storage?.getItem(STORAGE_KEY);
    if (isCinematics(stored)) value = stored;
  } catch {
    // Storage blocked (privacy mode): keep the default.
  }
  return {
    get: () => value,
    set(next) {
      if (!isCinematics(next)) return;
      value = next;
      try {
        storage?.setItem(STORAGE_KEY, next);
      } catch {
        // Storage full or blocked: the choice still holds for this visit.
      }
    },
  };
}

function browserStorage(): SettingStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** The game's cinematics setting, backed by local storage. */
export const cinematicsSetting: CinematicsSetting = createCinematicsSetting(browserStorage());
