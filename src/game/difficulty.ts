import { createEnumSetting, type EnumSetting, type SettingStorage } from "../settings.ts";
import { difficulties, type Difficulty } from "./tuning.ts";

export const difficultyLabels: Readonly<Record<Difficulty, string>> = {
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};

/** Tactical pause is a learning aid: only the easiest difficulty has it. */
export const tacticalPauseAllowed = (difficulty: Difficulty): boolean =>
  difficulty === difficulties[0];

export type DifficultySetting = EnumSetting<Difficulty>;

/** The player's difficulty, persisted in `storage`; unreadable storage falls back to normal. */
export const createDifficultySetting = (storage: SettingStorage | undefined): DifficultySetting =>
  createEnumSetting(
    { key: "starFortress.difficulty", options: difficulties, fallback: "normal" },
    storage,
  );
