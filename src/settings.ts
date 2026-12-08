/**
 * Player settings and other small things kept in local storage: one storage accessor and one
 * factory for "pick one of these options" settings, shared by difficulty, cinematics, audio
 * and campaign progress. Storage keys and value formats are compatibility contracts: keep them.
 */

/** The slice of the Web Storage API the game uses; tests pass an in-memory store. */
export type SettingStorage = Pick<Storage, "getItem" | "setItem">;

/** Local storage, or undefined where it is missing or blocked (privacy modes). */
export function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** A throwaway in-memory store: for tests, or for when local storage is unavailable. */
export function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
}

export interface EnumSetting<T extends string> {
  get(): T;
  set(value: T): void;
}

export interface EnumSettingSpec<T extends string> {
  /** Local storage key; the value is stored as the option string itself. */
  key: string;
  options: readonly T[];
  fallback: T;
}

/**
 * A setting that is one of `options`, persisted under `key`. A missing, corrupt or unreadable
 * stored value gives `fallback`; when storage is blocked the choice still holds in memory.
 */
export function createEnumSetting<T extends string>(
  { key, options, fallback }: EnumSettingSpec<T>,
  storage: SettingStorage | undefined,
): EnumSetting<T> {
  const isOption = (value: unknown): value is T => (options as readonly unknown[]).includes(value);
  let value: T = fallback;
  try {
    const stored = storage?.getItem(key);
    if (isOption(stored)) value = stored;
  } catch {
    // Storage blocked (privacy mode): keep the fallback.
  }
  return {
    get: () => value,
    set(next) {
      if (!isOption(next)) return;
      value = next;
      try {
        storage?.setItem(key, next);
      } catch {
        // Storage full or blocked: the choice still holds for this visit.
      }
    },
  };
}
