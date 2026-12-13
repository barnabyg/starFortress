import { volumeSettings } from "../audio/index.ts";
import { difficultyLabels, type DifficultySetting } from "../game/difficulty.ts";
import { difficulties, type Difficulty } from "../game/tuning.ts";
import { h } from "./dom.ts";
import { volumeControls } from "./volumeControls.ts";
import "./titleScreen.css";

export interface TitleOptions {
  difficulty: DifficultySetting;
  /** Saved progress, e.g. "Engagement 03", or null when there is nothing to continue. */
  saved: string | null;
  /** "Start campaign": a new campaign from engagement 1. */
  onStart: () => void;
  /** "Continue campaign": resume saved progress. */
  onContinue: () => void;
  /** "Skirmish": a new skirmish run at the chosen difficulty. */
  onSkirmish: () => void;
  /** A skirmish run waiting at its refit, e.g. "Round 02", or null when there is none. */
  savedSkirmish?: string | null;
  /** "Continue skirmish": back to that run's refit. */
  onContinueSkirmish?: () => void;
  /** The best skirmish score kept for a difficulty, or null. */
  skirmishBest: (difficulty: Difficulty) => number | null;
}

/** The title screen: start or continue the campaign or play a skirmish, difficulty and volume. */
export function mountTitleScreen(root: HTMLElement, options: TitleOptions): void {
  const start = h("button", { type: "button", class: "start" }, "Start campaign");
  let chosen = false;
  const once = (action: () => void) => () => {
    if (chosen) return;
    chosen = true;
    action();
  };
  start.addEventListener("click", once(options.onStart));
  const skirmish = h(
    "button",
    { type: "button", class: "start", "aria-describedby": "skirmish-best" },
    "Skirmish",
  );
  skirmish.addEventListener("click", once(options.onSkirmish));
  const best = h("p", { id: "skirmish-best", class: "label saved" });

  const buttons: HTMLElement[] = [];
  if (options.saved !== null) {
    const resume = h(
      "button",
      { type: "button", class: "start", "aria-describedby": "saved-progress" },
      "Continue campaign",
    );
    resume.addEventListener("click", once(options.onContinue));
    buttons.push(
      resume,
      h("p", { id: "saved-progress", class: "label saved" }, `Next: ${options.saved}`),
    );
  }

  if (options.savedSkirmish && options.onContinueSkirmish) {
    const resume = h(
      "button",
      { type: "button", class: "start", "aria-describedby": "saved-skirmish" },
      "Continue skirmish",
    );
    resume.addEventListener("click", once(options.onContinueSkirmish));
    buttons.push(
      resume,
      h(
        "p",
        { id: "saved-skirmish", class: "label saved" },
        `Refit before ${options.savedSkirmish}`,
      ),
    );
  }

  const picker = h("div", { class: "difficulty", role: "radiogroup", "aria-label": "Difficulty" });
  const renderPicker = (): void => {
    const level = options.difficulty.get();
    const score = options.skirmishBest(level);
    best.textContent =
      score === null
        ? "No skirmish best yet"
        : `Skirmish best (${difficultyLabels[level]}): ${String(score)}`;
    picker.replaceChildren(
      h("span", { class: "label" }, "Difficulty"),
      ...difficulties.map((level) => {
        const selected = options.difficulty.get() === level;
        const button = h(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": String(selected),
            class: selected ? "on" : undefined,
          },
          difficultyLabels[level],
        );
        button.addEventListener("click", () => {
          options.difficulty.set(level);
          renderPicker();
        });
        return button;
      }),
      h("span", { class: "label hint" }, "Tactical pause on Easy only"),
    );
  };
  renderPicker();

  root.replaceChildren(
    h(
      "main",
      { class: "title-screen" },
      h("h1", { class: "glow-c" }, "Star Fortress"),
      h("p", { class: "label" }, "Command the ship from its control room"),
      h("div", { class: "title-actions" }, ...buttons, start, skirmish, best),
      picker,
      volumeControls(volumeSettings()),
    ),
  );
  (buttons[0] ?? start).focus();
}
