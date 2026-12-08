import type { DeepReadonly, Outcome } from "../engine/index.ts";
import { h } from "./dom.ts";
import { summariseOutcome } from "./endSummary.ts";
import "./endScreen.css";

export interface EndAction {
  label: string;
  onClick: () => void;
}

/**
 * Victory or defeat overlay over the frozen control room, with the engagement's stats and the
 * given actions (retry after a defeat, continue to the refit after a victory). The first action
 * gets focus. Returns a function that removes it.
 */
export function mountEndScreen(
  root: HTMLElement,
  outcome: DeepReadonly<Outcome>,
  actions: readonly EndAction[],
): () => void {
  const summary = summariseOutcome(outcome);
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
      ...buttons,
    ),
  );
  root.append(overlay);
  buttons[0]?.focus();
  return () => {
    overlay.remove();
  };
}
