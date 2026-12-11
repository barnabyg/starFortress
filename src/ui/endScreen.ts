import type { DeepReadonly, Outcome } from "../engine/index.ts";
import type { Difficulty } from "../game/tuning.ts";
import { h } from "./dom.ts";
import { summariseOutcome, type EndSummary } from "./endSummary.ts";
import "./endScreen.css";

export interface EndAction {
  label: string;
  onClick: () => void;
}

/**
 * Victory, withdrawal or defeat overlay over the frozen control room, with the engagement's
 * stats, its score (total, rating and how it was built up) and the given actions (retry after
 * a defeat, continue to the refit after a victory or withdrawal). The first action
 * gets focus. Returns a function that removes it.
 */
export function mountEndScreen(
  root: HTMLElement,
  outcome: DeepReadonly<Outcome>,
  difficulty: Difficulty,
  actions: readonly EndAction[],
): () => void {
  const summary = summariseOutcome(outcome, difficulty);
  const buttons = actions.map(({ label, onClick }) => {
    const button = h("button", { type: "button", class: "retry" }, label);
    button.addEventListener("click", onClick, { once: true });
    return button;
  });
  const overlay = h(
    "div",
    {
      class: "end-screen",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "end-title",
      "data-result": outcome.result,
    },
    h(
      "div",
      { class: "end-card" },
      h("h1", { id: "end-title", class: "end-title" }, summary.title),
      h("p", { class: "label end-reason" }, summary.reason),
      h(
        "dl",
        { class: "end-stats mono" },
        ...summary.stats.flatMap(({ id, label, value }) => [
          h("dt", { class: "label" }, label),
          h("dd", { "data-testid": `stat-${id}` }, value),
        ]),
      ),
      scoreBlock(summary.score),
      ...buttons,
    ),
  );
  root.append(overlay);
  buttons[0]?.focus();
  return () => {
    overlay.remove();
  };
}

const ratingLabels: Record<NonNullable<EndSummary["score"]["rating"]>, string> = {
  gold: "Gold",
  silver: "Silver",
  bronze: "Bronze",
};

const signed = (points: number): string =>
  points < 0 ? `−${String(-points)}` : `+${String(points)}`;

/** The score: total and rating, then one row per contribution. */
function scoreBlock(score: EndSummary["score"]): HTMLElement {
  return h(
    "section",
    { class: "end-score", "aria-label": "Score" },
    h(
      "p",
      { class: "end-score-head" },
      h("span", { class: "label" }, "Score"),
      h(
        "span",
        { class: "end-score-total mono", "data-testid": "score-total" },
        String(score.total),
      ),
      h(
        "span",
        {
          class: "end-score-rating label",
          "data-testid": "score-rating",
          "data-rating": score.rating ?? "none",
        },
        score.rating ? ratingLabels[score.rating] : "No rating",
      ),
    ),
    h(
      "table",
      { class: "end-score-lines mono", "data-testid": "score-breakdown" },
      h(
        "tbody",
        {},
        ...score.lines.map(({ id, label, value, points }) =>
          h(
            "tr",
            { "data-line": id },
            h("th", { scope: "row", class: "label" }, label),
            h("td", {}, value),
            h("td", { class: "points" }, signed(points)),
          ),
        ),
      ),
    ),
  );
}
