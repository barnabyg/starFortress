import { difficulties, type Difficulty } from "./tuning.ts";

export const difficultyLabels: Readonly<Record<Difficulty, string>> = {
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};

/** Tactical pause is a learning aid: only the easiest difficulty has it. */
export const tacticalPauseAllowed = (difficulty: Difficulty): boolean =>
  difficulty === difficulties[0];

const STORAGE_KEY = "starFortress.difficulty";
const DEFAULT: Difficulty = "normal";

const isDifficulty = (value: unknown): value is Difficulty =>
  (difficulties as readonly unknown[]).includes(value);

export type DifficultyStorage = Pick<Storage, "getItem" | "setItem">;

export interface DifficultySetting {
  get(): Difficulty;
  set(value: Difficulty): void;
}

/** The player's difficulty, persisted in `storage`; unreadable storage falls back to normal. */
export function createDifficultySetting(storage: DifficultyStorage | undefined): DifficultySetting {
  let value: Difficulty = DEFAULT;
  try {
    const stored = storage?.getItem(STORAGE_KEY);
    if (isDifficulty(stored)) value = stored;
  } catch {
    // Storage blocked (privacy mode): keep the default.
  }
  return {
    get: () => value,
    set(next) {
      if (!isDifficulty(next)) return;
      value = next;
      try {
        storage?.setItem(STORAGE_KEY, next);
      } catch {
        // Storage full or blocked: the choice still holds for this visit.
      }
    },
  };
}
