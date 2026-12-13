import { compartments, railTuning } from "../engine/index.ts";
import {
  allocationCost,
  lineAmount,
  lineCost,
  refitLines,
  refitPool,
  refitPreview,
  standardAllocation,
  stepAllocation,
  type PendingRefit,
  type RefitAllocation,
  type RefitLine,
  type ShipCondition,
} from "../game/campaign.ts";
import { difficultyLabels } from "../game/difficulty.ts";
import { campaignTuning, type Difficulty } from "../game/tuning.ts";
import type { Briefing } from "../scenarios/campaign.ts";
import { h, setText } from "./dom.ts";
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

const readinessItems = (condition: ShipCondition): HTMLElement[] =>
  readinessLines(condition).flatMap(({ id, label, value }) => [
    h("dt", { class: "label" }, label),
    h("dd", { "data-testid": `ready-${id}` }, value),
  ]);

const readiness = (condition: ShipCondition): HTMLElement =>
  h("dl", { class: "campaign-stats mono" }, ...readinessItems(condition));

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

/** A refit line's name, as its row and its steppers' labels give it. */
function lineLabel(line: RefitLine): string {
  switch (line.kind) {
    case "hull":
      return "Hull repair";
    case "repair":
      return `${compartments[line.compartment].label} repair`;
    case "crew":
      return `${compartments[line.compartment].label} crew`;
    case "pd":
      return "PD rounds";
    case "slugs":
      return `${railTuning.batteries[line.battery].label} slugs`;
    case "missiles":
      return "Missiles";
  }
}

const count = (n: number): string => Math.round(n).toLocaleString("en-GB");

/** What a line looks like on the ship: hull and damage in percent, crew and ammunition counted. */
function lineReading(condition: ShipCondition, line: RefitLine): string {
  switch (line.kind) {
    case "hull":
      return pct(condition.hull, condition.hullMax);
    case "repair":
      return `${String(Math.round(condition.compartments[line.compartment].damage * 100))}% dmg`;
    case "crew": {
      const c = condition.compartments[line.compartment];
      return `${String(c.crew)} / ${String(c.crewMax)}`;
    }
    case "pd":
      return count(condition.pdAmmo);
    case "slugs":
      return count(condition.railSlugs[line.battery]);
    case "missiles":
      return String(condition.missiles);
  }
}

/** A line's amount as its row shows it: repair in percent, the rest counted. */
const amountText = (line: RefitLine, value: number): string =>
  line.kind === "hull" || line.kind === "repair"
    ? `${String(Math.round(value))}%`
    : String(Math.round(value));

const lineId = (line: RefitLine): string => {
  switch (line.kind) {
    case "repair":
    case "crew":
      return `${line.kind}-${line.compartment}`;
    case "slugs":
      return `slugs-${line.battery}`;
    default:
      return line.kind;
  }
};

/** Supplies as the refit screen shows them: whole, never more than there are. */
const supplyText = (n: number): string => String(Math.floor(n + 1e-9));

/**
 * The refit after a won or withdrawn engagement: an allocation form. One row per category and
 * per damaged or under-crewed compartment, each with a stepper, its cost and its effect before
 * and after; the supplies left; a reset to the standard allocation; the readiness lines as the
 * allocation leaves the ship; and the next engagement's known threats. It opens on the standard
 * allocation and the confirm action (first of `actions`, focused) accepts it in one press.
 * Every control is a button, so the keyboard reaches and works them all. `extra` goes below the
 * readiness (a skirmish's run score).
 */
export function mountRefit(
  root: HTMLElement,
  options: {
    /** The ship as the engagement left it. */
    before: ShipCondition;
    pending: PendingRefit;
    /** The engagement after the refit, and what it is known to field. */
    next: { name: string; threats: readonly string[] };
    confirm: { label: string; onConfirm: (allocation: RefitAllocation) => void };
    /** Other ways on (a skirmish's End run), after the confirm action. */
    actions?: readonly ScreenAction[];
    extra?: readonly Node[];
  },
): void {
  const { before, pending } = options;
  const supplies = refitPool(pending);
  const standard = standardAllocation(before, supplies);
  let allocation = standard;

  const pool = h("output", { class: "refit-pool-value", "data-testid": "refit-pool" });
  const stats = h("dl", { class: "campaign-stats mono" });
  const rows = refitLines(before).map((line) => {
    const label = lineLabel(line);
    const amount = h("output", { class: "refit-amount", "data-testid": "refit-amount" });
    const cost = h("span", { class: "refit-cost label" });
    const effect = h("span", { class: "refit-effect" });
    const stepper = (direction: 1 | -1): HTMLButtonElement => {
      const button = h(
        "button",
        {
          type: "button",
          class: "refit-step",
          "aria-label": `${direction > 0 ? "More" : "Less"} ${label.toLowerCase()}`,
        },
        direction > 0 ? "+" : "−",
      );
      button.addEventListener("click", () => {
        const stepped = stepAllocation(before, allocation, supplies, line, direction);
        if (!stepped) return;
        allocation = stepped;
        update();
      });
      return button;
    };
    const less = stepper(-1);
    const more = stepper(1);
    const row = h(
      "div",
      {
        class: "refit-line",
        role: "group",
        "aria-label": label,
        "data-testid": `refit-line-${lineId(line)}`,
      },
      h("span", { class: "refit-label" }, label),
      effect,
      less,
      amount,
      more,
      cost,
    );
    const render = (after: ShipCondition): void => {
      setText(amount, amountText(line, lineAmount(allocation, line)));
      setText(cost, `${supplyText(lineCost(allocation, line))} sup`);
      setText(effect, `${lineReading(before, line)} → ${lineReading(after, line)}`);
      const refuse = (button: HTMLButtonElement, direction: 1 | -1): void => {
        const refused = !stepAllocation(before, allocation, supplies, line, direction);
        button.setAttribute("aria-disabled", String(refused));
      };
      refuse(less, -1);
      refuse(more, 1);
    };
    return { row, render };
  });

  function update(): void {
    const after = refitPreview(before, allocation);
    for (const { render } of rows) render(after);
    setText(pool, supplyText(supplies - allocationCost(allocation)));
    stats.replaceChildren(...readinessItems(after));
  }

  const reset = h("button", { type: "button", class: "refit-reset" }, "Standard allocation");
  reset.addEventListener("click", () => {
    allocation = standard;
    update();
  });
  update();

  const ledger = [
    `${supplyText(pending.earned)} supplies earned`,
    ...(pending.brought > 0 ? [`${supplyText(pending.brought)} brought from the last refit`] : []),
    `up to ${String(campaignTuning.refitSupplies.carryCap)} unspent carry over`,
  ];
  const known = options.next.threats.length > 0 ? options.next.threats.join(", ") : "none";
  screen(
    root,
    "refit",
    "Refit",
    [
      h("p", { class: "label" }, "Between engagements · spend the refit supplies"),
      h("p", { class: "campaign-summary", "data-testid": "refit-supplies" }, ledger.join(" · ")),
      h(
        "p",
        { class: "refit-threats", "data-testid": "refit-threats" },
        `Next: ${options.next.name} · known threats: ${known}`,
      ),
      h("div", { class: "refit-lines" }, ...rows.map(({ row }) => row)),
      h(
        "div",
        { class: "refit-footer" },
        h("span", { class: "label" }, "Supplies left "),
        pool,
        h("span", { class: "label" }, ` of ${supplyText(supplies)}`),
        reset,
      ),
      stats,
      ...(options.extra ?? []),
    ],
    {
      label: options.confirm.label,
      onClick: () => {
        options.confirm.onConfirm(allocation);
      },
    },
    ...(options.actions ?? []),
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
