import type { DeepReadonly, Outcome } from "../engine/index.ts";
import { h } from "./dom.ts";
import { summariseOutcome } from "./endSummary.ts";
import "./endScreen.css";

/**
 * Victory or defeat overlay over the frozen control room, with the engagement's stats and a
 * retry button. Returns a function that removes it.
 */
export function mountEndScreen(
  root: HTMLElement,
  outcome: DeepReadonly<Outcome>,
  onRetry: () => void,
): () => void {
  const summary = summariseOutcome(outcome);
  const retry = h("button", { type: "button", class: "retry" }, "Retry");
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
      retry,
    ),
  );
  retry.addEventListener("click", onRetry, { once: true });
  root.append(overlay);
  retry.focus();
  return () => {
    overlay.remove();
  };
}
