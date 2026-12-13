import type { RefitReport, RefitSupplies, ShipCondition } from "../game/campaign.ts";
import { difficultyLabels } from "../game/difficulty.ts";
import type { Difficulty } from "../game/tuning.ts";
import type { Briefing } from "../scenarios/campaign.ts";
import { h } from "./dom.ts";
import "./campaignScreens.css";

export interface ScreenAction {
  label: string;
  onClick: () => void;
}

/** A full-page campaign screen with a title, body and action buttons; the first gets focus. */
function screen(
  root: HTMLElement,
  kind: string,
  title: string,
  body: readonly Node[],
  ...actions: ScreenAction[]
): void {
  let chosen = false;
  const buttons = actions.map((action) => {
    const button = h("button", { type: "button", class: "campaign-action" }, action.label);
    button.addEventListener("click", () => {
      if (chosen) return;
      chosen = true;
      action.onClick();
    });
    return button;
  });
  root.replaceChildren(
    h(
      "main",
      { class: "campaign-screen", "data-screen": kind, "aria-labelledby": "campaign-title" },
      h(
        "div",
        { class: "campaign-card" },
        h("h1", { id: "campaign-title", class: "campaign-title glow-c" }, title),
        ...body,
        ...buttons,
      ),
    ),
  );
  buttons[0]?.focus();
}

const pct = (value: number, max: number): string =>
  `${String(Math.round((100 * value) / Math.max(max, 1)))}%`;

/** Readiness lines (hull, crew, ammunition) for briefing and refit. */
export function readinessLines(
  condition: ShipCondition,
): { id: string; label: string; value: string }[] {
  const crew = Object.values(condition.compartments).reduce((sum, c) => sum + c.crew, 0);
  const crewMax = Object.values(condition.compartments).reduce((sum, c) => sum + c.crewMax, 0);
  const slugs = Object.values(condition.railSlugs);
  return [
    { id: "hull", label: "Hull", value: pct(condition.hull, condition.hullMax) },
    { id: "crew", label: "Crew stations", value: `${String(crew)} / ${String(crewMax)}` },
    { id: "pd", label: "PD rounds", value: pct(condition.pdAmmo, condition.pdAmmoCapacity) },
    {
      id: "slugs",
      label: "Rail slugs",
      value: pct(
        slugs.reduce((a, b) => a + b, 0),
        condition.railSlugCapacity * slugs.length,
      ),
    },
    {
      id: "missiles",
      label: "Missiles",
      value: pct(condition.missiles, condition.missileCapacity),
    },
  ];
}

const readiness = (condition: ShipCondition): HTMLElement =>
  h(
    "dl",
    { class: "campaign-stats mono" },
    ...readinessLines(condition).flatMap(({ id, label, value }) => [
      h("dt", { class: "label" }, label),
      h("dd", { "data-testid": `ready-${id}` }, value),
    ]),
  );

/** The briefing before an engagement. */
export function mountBriefing(
  root: HTMLElement,
  options: {
    name: string;
    number: number;
    total: number;
    briefing: Briefing;
    condition: ShipCondition;
    difficulty: Difficulty;
    onBegin: () => void;
  },
): void {
  screen(
    root,
    "briefing",
    options.name,
    [
      h(
        "p",
        { class: "label" },
        `Briefing · ${String(options.number)} of ${String(options.total)} · ${difficultyLabels[options.difficulty]}`,
      ),
      h("p", { class: "campaign-summary" }, options.briefing.summary),
      h("ul", { class: "campaign-notes" }, ...options.briefing.notes.map((n) => h("li", {}, n))),
      readiness(options.condition),
    ],
    { label: "Begin engagement", onClick: options.onBegin },
  );
}

/**
 * The refit step after a won or withdrawn engagement: the refit supplies earned, spent and
 * carried to the next refit, what they made good, and the ship's readiness now. `extra` goes below the readiness (a skirmish's run score); `actions` are the
 * ways on (proceed; in a skirmish, next round or end the run).
 */
export function mountRefit(
  root: HTMLElement,
  options: {
    report: RefitReport;
    supplies: RefitSupplies;
    condition: ShipCondition;
    actions: readonly ScreenAction[];
    extra?: readonly Node[];
  },
): void {
  const { report, supplies } = options;
  const whole = (n: number): string => String(Math.round(n));
  const ledger = [
    `${whole(supplies.earned)} supplies earned`,
    ...(supplies.brought > 0 ? [`${whole(supplies.brought)} brought from the last refit`] : []),
    `${whole(supplies.spent)} spent`,
    `${whole(supplies.carried)} carried to the next refit`,
  ];
  const done = [
    `Hull repaired +${String(Math.round(report.hullRepaired))}`,
    `${String(report.compartmentsRepaired)} compartments patched`,
    `${String(report.crewReplaced)} replacement crew aboard`,
    `${String(report.pdRoundsLoaded)} PD rounds loaded`,
    `${String(report.slugsLoaded)} rail slugs loaded`,
    `${String(report.missilesLoaded)} missiles loaded`,
  ];
  screen(
    root,
    "refit",
    "Refit",
    [
      h("p", { class: "label" }, "Between engagements · partial repair and restock"),
      h("p", { class: "campaign-summary", "data-testid": "refit-supplies" }, ledger.join(" · ")),
      h(
        "ul",
        { class: "campaign-notes", "data-testid": "refit-report" },
        ...done.map((d) => h("li", {}, d)),
      ),
      readiness(options.condition),
      ...(options.extra ?? []),
    ],
    ...options.actions,
  );
}

/** Every engagement won, with the campaign's total score. */
export function mountCampaignComplete(
  root: HTMLElement,
  score: number,
  onNewCampaign: () => void,
): void {
  screen(
    root,
    "complete",
    "Campaign complete",
    [
      h("p", { class: "campaign-summary" }, "The fortress holds. Every engagement won."),
      h(
        "p",
        { class: "campaign-summary" },
        "Campaign score ",
        h("span", { class: "mono", "data-testid": "campaign-score" }, String(score)),
      ),
    ],
    { label: "Back to title", onClick: onNewCampaign },
  );
}

/** A skirmish run's score so far, for the refit between rounds. */
export const skirmishScoreLine = (score: number): HTMLElement =>
  h(
    "p",
    { class: "campaign-summary" },
    "Run score ",
    h("span", { class: "mono", "data-testid": "skirmish-score" }, String(score)),
  );

/** The end of a skirmish run: its total score, rounds won, seed and the best on its difficulty. */
export function mountSkirmishOver(
  root: HTMLElement,
  options: {
    score: number;
    /** Rounds won or withdrawn from. */
    rounds: number;
    seed: number;
    difficulty: Difficulty;
    best: number;
    newBest: boolean;
    onDone: () => void;
  },
): void {
  const line = (id: string, label: string, value: string): Node[] => [
    h("dt", { class: "label" }, label),
    h("dd", { "data-testid": `skirmish-${id}` }, value),
  ];
  screen(
    root,
    "skirmish-over",
    "Skirmish over",
    [
      h("p", { class: "label" }, `Skirmish · ${difficultyLabels[options.difficulty]}`),
      h(
        "dl",
        { class: "campaign-stats mono" },
        ...line("score", "Run score", String(options.score)),
        ...line("rounds", "Rounds survived", String(options.rounds)),
        ...line("best", "Best", String(options.best)),
        ...line("seed", "Seed", String(options.seed)),
      ),
      ...(options.newBest ? [h("p", { class: "campaign-summary glow-c" }, "New best")] : []),
    ],
    { label: "Back to title", onClick: options.onDone },
  );
}
