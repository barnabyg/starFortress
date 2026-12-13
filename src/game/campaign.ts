/**
 * Campaign rules between engagements: the ship's condition carried from one engagement to the
 * next, the refit step, difficulty, and progress saved in local storage. Pure data in and out;
 * `main.ts` drives the screens.
 */
import {
  combinationRules,
  compartmentIds,
  compartments,
  createEngagement,
  dcTeamIds,
  enemyTypes,
  isCapitalShip,
  railBatteryIds,
  setPieceCost,
  type CompartmentId,
  type DcTeamId,
  type EnemyTypeId,
  type Outcome,
  type RailBatteryId,
  type Scenario,
  type Snapshot,
  type ThreatDirectorSpec,
} from "../engine/index.ts";
import { scoreEngagement } from "./score.ts";
import { campaignTuning, type Difficulty } from "./tuning.ts";

export { difficulties, type Difficulty } from "./tuning.ts";

/** What carries over from one engagement to the next: damage, crew and ammunition. */
export interface ShipCondition {
  hull: number;
  hullMax: number;
  pdAmmo: number;
  pdAmmoCapacity: number;
  railSlugs: Record<RailBatteryId, number>;
  railSlugCapacity: number;
  /** Ship missiles in the launchers' magazine. */
  missiles: number;
  missileCapacity: number;
  compartments: Record<CompartmentId, { damage: number; crew: number; crewMax: number }>;
  /** Members left per DC team. */
  dcTeams: Record<DcTeamId, number>;
  dcTeamSize: number;
}

/** The ship's condition as an engagement left it. */
export function conditionOf(snapshot: Snapshot): ShipCondition {
  const compartments = {} as ShipCondition["compartments"];
  for (const id of compartmentIds) {
    const c = snapshot.damageControl.compartments[id];
    // Evacuated crew return to their posts between engagements.
    compartments[id] = { damage: c.damage, crew: c.crew + c.evacuated, crewMax: c.crewMax };
  }
  const dcTeams = {} as ShipCondition["dcTeams"];
  let dcTeamSize = 0;
  for (const team of snapshot.damageControl.teams) {
    dcTeams[team.id] = team.members;
    dcTeamSize = Math.max(dcTeamSize, team.size);
  }
  const railSlugs = {} as ShipCondition["railSlugs"];
  let railSlugCapacity = 0;
  for (const battery of snapshot.rail.batteries) {
    railSlugs[battery.id] = battery.slugs;
    railSlugCapacity = Math.max(railSlugCapacity, battery.slugCapacity);
  }
  return {
    hull: snapshot.hull.integrity,
    hullMax: snapshot.hull.max,
    pdAmmo: snapshot.pd.ammo,
    pdAmmoCapacity: snapshot.pd.ammoCapacity,
    railSlugs,
    railSlugCapacity,
    missiles: snapshot.launchers.missiles,
    missileCapacity: snapshot.launchers.capacity,
    compartments,
    dcTeams,
    dcTeamSize,
  };
}

/** The ship as it starts the campaign: what the engine gives an engagement with no carry-over. */
export function freshCondition(): ShipCondition {
  return conditionOf(createEngagement({ id: "fresh", name: "Fresh", waves: [] }, 0).snapshot());
}

/** What the refit did, for the refit screen. */
export interface RefitReport {
  hullRepaired: number;
  pdRoundsLoaded: number;
  slugsLoaded: number;
  missilesLoaded: number;
  crewReplaced: number;
  /** Compartments whose damage was reduced. */
  compartmentsRepaired: number;
  /** Refit supplies the allocation cost. */
  suppliesSpent: number;
}

/**
 * How a refit spends its supplies: `hull` and each compartment's damage in percent (of maximum
 * hull, and of the compartment), replacement crew per compartment, and PD rounds, rail slugs per
 * battery and missiles loaded. Anything left out gets nothing.
 */
export interface RefitAllocation {
  hull: number;
  compartments: Partial<Record<CompartmentId, number>>;
  crew: Partial<Record<CompartmentId, number>>;
  pdRounds: number;
  railSlugs: Partial<Record<RailBatteryId, number>>;
  missiles: number;
}

/** An allocation that spends nothing. */
export const emptyAllocation = (): RefitAllocation => ({
  hull: 0,
  compartments: {},
  crew: {},
  pdRounds: 0,
  railSlugs: {},
  missiles: 0,
});

const sum = (values: Partial<Record<string, number>>): number =>
  Object.values(values).reduce<number>((total, v) => total + (v ?? 0), 0);

/** What an allocation costs in refit supplies. */
export function allocationCost(allocation: RefitAllocation): number {
  const cost = campaignTuning.refitSupplies.cost;
  return (
    allocation.hull * cost.hullPercent +
    sum(allocation.compartments) * cost.damagePercent +
    sum(allocation.crew) * cost.crew +
    allocation.pdRounds * cost.pdRound +
    sum(allocation.railSlugs) * cost.slug +
    allocation.missiles * cost.missile
  );
}

/** Slack for rounding when checking an allocation against what it may restore or spend. */
const EPSILON = 1e-9;

/**
 * Why `allocation` can't be applied to `before` within `supplies`, or null if it can: it
 * overspends, repairs or restocks past the maximum, or has a negative or malformed amount
 * (crew and ammunition come in whole units).
 */
export function refitProblem(
  before: ShipCondition,
  allocation: RefitAllocation,
  supplies: number,
): string | null {
  const amount = (value: number | undefined, whole: boolean): boolean =>
    value === undefined ||
    (Number.isFinite(value) && value >= 0 && (!whole || Number.isInteger(value)));
  const amounts = [
    amount(allocation.hull, false),
    ...Object.values(allocation.compartments).map((v) => amount(v, false)),
    ...Object.values(allocation.crew).map((v) => amount(v, true)),
    amount(allocation.pdRounds, true),
    ...Object.values(allocation.railSlugs).map((v) => amount(v, true)),
    amount(allocation.missiles, true),
  ];
  if (amounts.includes(false)) return "Amounts must be whole and not negative";
  if (before.hull + (allocation.hull / 100) * before.hullMax > before.hullMax + EPSILON) {
    return "Hull repaired past its maximum";
  }
  for (const id of compartmentIds) {
    const c = before.compartments[id];
    if ((allocation.compartments[id] ?? 0) / 100 > c.damage + EPSILON) {
      return `${compartments[id].label} repaired past undamaged`;
    }
    if (c.crew + (allocation.crew[id] ?? 0) > c.crewMax) {
      return `${compartments[id].label} crewed past its complement`;
    }
  }
  if (before.pdAmmo + allocation.pdRounds > before.pdAmmoCapacity) return "PD rounds past capacity";
  for (const id of railBatteryIds) {
    if (before.railSlugs[id] + (allocation.railSlugs[id] ?? 0) > before.railSlugCapacity) {
      return "Rail slugs past capacity";
    }
  }
  if (before.missiles + allocation.missiles > before.missileCapacity) {
    return "Missiles past capacity";
  }
  if (allocationCost(allocation) > supplies + EPSILON) return "Not enough supplies";
  return null;
}

/**
 * Apply a refit allocation to the ship's condition within `supplies`: returns the condition
 * after it, the supplies left and what was made good. DC teams are restored to full strength
 * free, and compartment damage left below `refitClearsDamageBelow` is cleared. Throws a
 * RangeError for an allocation `refitProblem` rejects.
 */
export function applyRefit(
  before: ShipCondition,
  allocation: RefitAllocation,
  supplies: number,
): { condition: ShipCondition; supplies: number; report: RefitReport } {
  const problem = refitProblem(before, allocation, supplies);
  if (problem) throw new RangeError(problem);
  const { condition, report } = refitted(before, allocation);
  return { condition, supplies: Math.max(0, supplies - report.suppliesSpent), report };
}

/**
 * The ship after `allocation`, without checking it against the supplies: what the refit screen
 * shows while the captain allocates. Amounts past the maximum are capped.
 */
export const refitPreview = (before: ShipCondition, allocation: RefitAllocation): ShipCondition =>
  refitted(before, allocation).condition;

function refitted(
  before: ShipCondition,
  allocation: RefitAllocation,
): { condition: ShipCondition; report: RefitReport } {
  const hull = Math.min(before.hullMax, before.hull + (allocation.hull / 100) * before.hullMax);
  const pdAmmo = Math.min(before.pdAmmoCapacity, before.pdAmmo + allocation.pdRounds);
  const missiles = Math.min(before.missileCapacity, before.missiles + allocation.missiles);
  const railSlugs = { ...before.railSlugs };
  let slugsLoaded = 0;
  for (const id of railBatteryIds) {
    const slugs = Math.min(
      before.railSlugCapacity,
      railSlugs[id] + (allocation.railSlugs[id] ?? 0),
    );
    slugsLoaded += slugs - railSlugs[id];
    railSlugs[id] = slugs;
  }
  const rooms = { ...before.compartments };
  let crewReplaced = 0;
  let compartmentsRepaired = 0;
  for (const id of compartmentIds) {
    const c = before.compartments[id];
    const crew = Math.min(c.crewMax, c.crew + (allocation.crew[id] ?? 0));
    crewReplaced += crew - c.crew;
    const left = Math.max(0, c.damage - (allocation.compartments[id] ?? 0) / 100);
    const damage = left < campaignTuning.refitClearsDamageBelow ? 0 : left;
    if (damage < c.damage) compartmentsRepaired += 1;
    rooms[id] = { ...c, crew, damage };
  }
  const dcTeams = { ...before.dcTeams };
  for (const id of dcTeamIds) {
    // DC teams are always brought back to strength from the replacement draft, free.
    crewReplaced += before.dcTeamSize - before.dcTeams[id];
    dcTeams[id] = before.dcTeamSize;
  }
  return {
    condition: { ...before, hull, pdAmmo, railSlugs, missiles, compartments: rooms, dcTeams },
    report: {
      hullRepaired: hull - before.hull,
      pdRoundsLoaded: pdAmmo - before.pdAmmo,
      slugsLoaded,
      missilesLoaded: missiles - before.missiles,
      crewReplaced,
      compartmentsRepaired,
      suppliesSpent: allocationCost(allocation),
    },
  };
}

/**
 * A line of the refit screen: hull repair, one compartment's repair or crew, PD rounds, one rail
 * battery's slugs, or missiles.
 */
export type RefitLine =
  | { kind: "hull" }
  | { kind: "repair"; compartment: CompartmentId }
  | { kind: "crew"; compartment: CompartmentId }
  | { kind: "pd" }
  | { kind: "slugs"; battery: RailBatteryId }
  | { kind: "missiles" };

/**
 * The refit screen's lines for a ship: hull, each damaged or under-crewed compartment (its
 * repair, then its crew), PD rounds, each rail battery's slugs, then missiles.
 */
export function refitLines(before: ShipCondition): RefitLine[] {
  const rooms: RefitLine[] = [];
  for (const id of compartmentIds) {
    const c = before.compartments[id];
    if (c.damage > 0) rooms.push({ kind: "repair", compartment: id });
    if (c.crew < c.crewMax) rooms.push({ kind: "crew", compartment: id });
  }
  return [
    { kind: "hull" },
    ...rooms,
    { kind: "pd" },
    ...railBatteryIds.map((battery): RefitLine => ({ kind: "slugs", battery })),
    { kind: "missiles" },
  ];
}

/** How much an allocation puts into `line` (percent, crew or rounds). */
export function lineAmount(allocation: RefitAllocation, line: RefitLine): number {
  switch (line.kind) {
    case "hull":
      return allocation.hull;
    case "repair":
      return allocation.compartments[line.compartment] ?? 0;
    case "crew":
      return allocation.crew[line.compartment] ?? 0;
    case "pd":
      return allocation.pdRounds;
    case "slugs":
      return allocation.railSlugs[line.battery] ?? 0;
    case "missiles":
      return allocation.missiles;
  }
}

/** The most `line` can take on `before`: what would make it good in full. */
export function lineMax(before: ShipCondition, line: RefitLine): number {
  switch (line.kind) {
    case "hull":
      return ((before.hullMax - before.hull) / before.hullMax) * 100;
    case "repair":
      return before.compartments[line.compartment].damage * 100;
    case "crew": {
      const c = before.compartments[line.compartment];
      return c.crewMax - c.crew;
    }
    case "pd":
      return before.pdAmmoCapacity - before.pdAmmo;
    case "slugs":
      return before.railSlugCapacity - before.railSlugs[line.battery];
    case "missiles":
      return before.missileCapacity - before.missiles;
  }
}

/** A line's cost per unit, its stepper's step, and whether it comes in whole units. */
function lineTerms(line: RefitLine): { cost: number; step: number; whole: boolean } {
  const { cost, step } = campaignTuning.refitSupplies;
  switch (line.kind) {
    case "hull":
      return { cost: cost.hullPercent, step: step.hullPercent, whole: false };
    case "repair":
      return { cost: cost.damagePercent, step: step.damagePercent, whole: false };
    case "crew":
      return { cost: cost.crew, step: step.crew, whole: true };
    case "pd":
      return { cost: cost.pdRound, step: step.pdRounds, whole: true };
    case "slugs":
      return { cost: cost.slug, step: step.slugs, whole: true };
    case "missiles":
      return { cost: cost.missile, step: step.missiles, whole: true };
  }
}

/** Supplies an allocation spends on `line`. */
export const lineCost = (allocation: RefitAllocation, line: RefitLine): number =>
  lineAmount(allocation, line) * lineTerms(line).cost;

function withAmount(allocation: RefitAllocation, line: RefitLine, amount: number): RefitAllocation {
  const next: RefitAllocation = {
    ...allocation,
    compartments: { ...allocation.compartments },
    crew: { ...allocation.crew },
    railSlugs: { ...allocation.railSlugs },
  };
  switch (line.kind) {
    case "hull":
      next.hull = amount;
      break;
    case "repair":
      next.compartments[line.compartment] = amount;
      break;
    case "crew":
      next.crew[line.compartment] = amount;
      break;
    case "pd":
      next.pdRounds = amount;
      break;
    case "slugs":
      next.railSlugs[line.battery] = amount;
      break;
    case "missiles":
      next.missiles = amount;
      break;
  }
  return next;
}

/** The smallest amount of supplies the refit screen shows: it shows them in tenths. */
const SUPPLY_RESOLUTION = 0.1;

/**
 * Supplies as the refit screen shows them: in tenths, rounded down so never more than there
 * are, and whole numbers without a decimal ("12", "0.6").
 */
export function formatSupplies(n: number): string {
  const tenths = Math.floor(n / SUPPLY_RESOLUTION + EPSILON * 1_000);
  return tenths % 10 === 0 ? String(tenths / 10) : (tenths / 10).toFixed(1);
}

/**
 * One press of a line's stepper: `direction` 1 adds a step, -1 takes one off. A step up stops
 * short at the line's maximum, and (for a line repaired by the percent) at what the supplies
 * left can pay for. Null when the step is refused: nothing to take off, the line already at its
 * maximum, or not enough supplies left for any of it. A step cut short by the supplies is also
 * refused if it would cost less than the tenth the screen shows, so supplies shown as 0 buy
 * nothing.
 */
export function stepAllocation(
  before: ShipCondition,
  allocation: RefitAllocation,
  supplies: number,
  line: RefitLine,
  direction: 1 | -1,
): RefitAllocation | null {
  const { cost, step, whole } = lineTerms(line);
  const amount = lineAmount(allocation, line);
  if (direction < 0) {
    if (amount <= EPSILON) return null;
    return withAmount(allocation, line, Math.max(0, amount - step));
  }
  const affordable = (supplies - allocationCost(allocation)) / cost + EPSILON;
  let add = Math.min(step, lineMax(before, line) - amount);
  if (affordable < add) {
    if (affordable * cost < SUPPLY_RESOLUTION) return null;
    add = affordable;
  }
  if (whole) add = Math.floor(add + EPSILON);
  if (add <= EPSILON) return null;
  return withAmount(allocation, line, amount + add);
}

/**
 * The enemy types an engagement is known to field, by name: its set pieces, then its roster,
 * then its combination rules' parts, then its scripted waves, each named once.
 */
export function knownThreats(scenario: Scenario): string[] {
  const director = scenario.director;
  const ids = [
    ...(director?.setPieces.map((piece) => piece.enemy) ?? []),
    ...(director?.roster.map((entry) => entry.enemy) ?? []),
    ...(director?.combinations ?? []).flatMap((id) =>
      combinationRules[id].parts.map((part) => part.enemy),
    ),
    ...scenario.waves.map((wave) => wave.enemy),
  ];
  return [...new Set(ids)].map((id) => enemyTypes[id].name);
}

/** Compartments in the order the standard allocation repairs them: reactor, magazine, the rest. */
const repairOrder: readonly CompartmentId[] = [
  "reactor",
  "magazine",
  ...compartmentIds.filter((id) => id !== "reactor" && id !== "magazine"),
];

/** Compartments in the order the standard allocation recrews them: manned systems first. */
const crewOrder: readonly CompartmentId[] = [
  ...compartmentIds.filter((id) => compartments[id].systems.length > 0),
  ...compartmentIds.filter((id) => compartments[id].systems.length === 0),
];

/**
 * The refit the captain gets without choosing: deterministic, spending in a fixed priority.
 * Each category is made good by `standardShare` of what was lost, as far as `supplies` go:
 * crew (manned systems first), then PD rounds up to `pdFloor` of capacity, then hull, then
 * compartments (reactor, magazine, then the rest), then the rest of the PD rounds, rail slugs
 * and missiles in proportion to what was used. Whatever is left is not spent, so it carries
 * over.
 */
export function standardAllocation(before: ShipCondition, supplies: number): RefitAllocation {
  const { cost, standardShare: share, pdFloor } = campaignTuning.refitSupplies;
  const allocation = emptyAllocation();
  let left = Math.max(0, supplies);
  /** As much of `wanted` as is affordable at `unitCost`, in whole units if `whole`. */
  const take = (wanted: number, unitCost: number, whole: boolean): number => {
    const raw = Math.max(0, Math.min(wanted, left / unitCost));
    const amount = whole ? Math.floor(raw + EPSILON) : raw;
    left = Math.max(0, left - amount * unitCost);
    return amount;
  };

  for (const id of crewOrder) {
    const c = before.compartments[id];
    const crew = take(Math.round((c.crewMax - c.crew) * share), cost.crew, true);
    if (crew > 0) allocation.crew[id] = crew;
  }
  const wantedPd = Math.round((before.pdAmmoCapacity - before.pdAmmo) * share);
  const pdShort = Math.max(0, Math.ceil(before.pdAmmoCapacity * pdFloor - before.pdAmmo));
  const pdFirst = take(Math.min(pdShort, wantedPd), cost.pdRound, true);
  const hullLost = ((before.hullMax - before.hull) / before.hullMax) * 100;
  allocation.hull = take(hullLost * share, cost.hullPercent, false);
  for (const id of repairOrder) {
    const repair = take(before.compartments[id].damage * 100 * share, cost.damagePercent, false);
    if (repair > 0) allocation.compartments[id] = repair;
  }

  // Ammunition shares what is left in proportion to what each kind would cost to make good.
  const wantedSlugs = {} as Record<RailBatteryId, number>;
  for (const id of railBatteryIds) {
    wantedSlugs[id] = Math.round((before.railSlugCapacity - before.railSlugs[id]) * share);
  }
  const wantedMorePd = wantedPd - pdFirst;
  const wantedMissiles = Math.round((before.missileCapacity - before.missiles) * share);
  const wantedCost =
    wantedMorePd * cost.pdRound + sum(wantedSlugs) * cost.slug + wantedMissiles * cost.missile;
  const scale = wantedCost > left ? left / wantedCost : 1;
  allocation.pdRounds = pdFirst + take(Math.floor(wantedMorePd * scale), cost.pdRound, true);
  for (const id of railBatteryIds) {
    const slugs = take(Math.floor(wantedSlugs[id] * scale), cost.slug, true);
    if (slugs > 0) allocation.railSlugs[id] = slugs;
  }
  allocation.missiles = take(Math.floor(wantedMissiles * scale + EPSILON), cost.missile, true);
  return allocation;
}

/**
 * Refit supplies an engagement earns: a victory the difficulty's full pool, a withdrawal its
 * `withdrawalShare`. A defeat earns none.
 */
export function suppliesEarned(result: Outcome["result"], difficulty: Difficulty): number {
  const t = campaignTuning.refitSupplies;
  const pool = t.pool[difficulty];
  if (result === "won") return pool;
  if (result === "withdrawn") return Math.round(pool * t.withdrawalShare);
  return 0;
}

/** Supplies left after a refit that carry over to the next: at most `carryCap`. */
export const carriedSupplies = (left: number): number =>
  Math.min(campaignTuning.refitSupplies.carryCap, Math.max(0, left));

/** The refit's supplies: earned this engagement, brought from the last refit, spent, carried on. */
export interface RefitSupplies {
  earned: number;
  brought: number;
  spent: number;
  carried: number;
}

/**
 * The scenario to run: the engagement's data, the ship's condition, and difficulty (enemy count,
 * enemy fire and FTL spool time). Ship state the scenario sets itself (e.g. a test scenario's `startingHull`
 * or `pdAmmo`) wins over the carried-over condition.
 */
export function engagementScenario(
  scenario: Scenario,
  condition: ShipCondition,
  difficulty: Difficulty,
): Scenario {
  const scale = campaignTuning.enemyCount[difficulty];
  const compartments: NonNullable<Scenario["startingCompartments"]> = {};
  for (const id of compartmentIds) {
    const { damage, crew } = condition.compartments[id];
    compartments[id] = { damage, crew };
  }
  const carried: Partial<Scenario> = {
    startingHull: condition.hull,
    pdAmmo: condition.pdAmmo,
    railSlugs: { ...condition.railSlugs },
    launcherMissiles: condition.missiles,
    startingCompartments: compartments,
    startingDcTeams: { ...condition.dcTeams },
    enemyFire: { ...campaignTuning.enemyFire[difficulty] },
    ftlSpoolTime: campaignTuning.ftlSpoolTime[difficulty],
    repairWindow: campaignTuning.repairWindow,
  };
  const holdBack = campaignTuning.holdBack[difficulty];
  if (holdBack) carried.holdBack = { ...holdBack };
  // A scenario that sets its own hull also sets its maximum (see the hull system).
  if (scenario.startingHull === undefined) carried.hullMax = condition.hullMax;
  return {
    ...carried,
    ...scenario,
    waves: scenario.waves.map((wave) => ({ ...wave, count: scaledCount(wave, scale) })),
    ...(scenario.director && { director: scaledDirector(scenario.director, scale) }),
  };
}

/** Capital ships are set pieces: difficulty changes how many escorts come, not them. */
const scaledCount = (wave: { enemy: EnemyTypeId; count: number }, scale: number): number =>
  isCapitalShip(wave.enemy) ? wave.count : Math.max(1, Math.round(wave.count * scale));

/**
 * A director with its set pieces' escorts, its paced budget, its per-wave limits and its
 * combinations scaled for difficulty.
 */
function scaledDirector(spec: ThreatDirectorSpec, scale: number): ThreatDirectorSpec {
  const setPieces = spec.setPieces.map((piece) => ({ ...piece, count: scaledCount(piece, scale) }));
  const roster = spec.roster.map((entry) =>
    entry.perWave === undefined
      ? entry
      : { ...entry, perWave: Math.max(1, Math.round(entry.perWave * scale)) },
  );
  const paced = Math.max(0, spec.budget - setPieceCost(spec));
  const budget = setPieceCost({ ...spec, setPieces }) + Math.round(paced * scale);
  if (scale === 1) return { ...spec, roster, setPieces, budget };
  const combinationScale = (spec.combinationScale ?? 1) * scale;
  return { ...spec, roster, setPieces, budget, combinationScale };
}

/**
 * A refit the captain has still to confirm: the refit supplies the engagement earned and those
 * brought from the last refit. The ship's condition before it is the progress's `condition`.
 */
export interface PendingRefit {
  earned: number;
  brought: number;
}

/**
 * Where the campaign stands: the next engagement (0-based), the ship's condition for it, the
 * running score (the sum of the won and withdrawn engagements' scores), and the refit supplies
 * carried over. With a `pending` refit the campaign is at the refit: `condition` is the ship as
 * the last engagement left it, and its supplies are in `pending`.
 */
export interface CampaignProgress {
  next: number;
  condition: ShipCondition;
  score: number;
  /** Refit supplies carried over from the last refit (none if absent). */
  supplies?: number;
  /** The refit still to confirm, if the campaign is at the refit. */
  pending?: PendingRefit;
}

/** The supplies a pending refit can spend: those earned plus those brought. */
export const refitPool = (pending: PendingRefit): number => pending.earned + pending.brought;

/**
 * Where the campaign goes after a finished engagement. A victory or a withdrawal banks the
 * engagement's score, advances the campaign and leaves a pending refit: the ship as the
 * engagement left it, with the supplies it earned and those carried from the last refit. A
 * defeat (or an engagement still running) returns null: it is retried from the condition the
 * ship entered with.
 */
export function concludeEngagement(
  progress: CampaignProgress,
  snapshot: Snapshot,
  difficulty: Difficulty,
): CampaignProgress | null {
  const outcome = snapshot.outcome;
  if (!outcome || outcome.result === "lost") return null;
  return {
    next: progress.next + 1,
    condition: conditionOf(snapshot),
    score: progress.score + scoreEngagement(outcome, difficulty).total,
    pending: {
      earned: suppliesEarned(outcome.result, difficulty),
      brought: progress.supplies ?? 0,
    },
  };
}

/**
 * Confirm the pending refit with `allocation` (the standard allocation if none is given):
 * returns the campaign ready for its next engagement, with what is left of the supplies carried
 * over up to the cap, what the refit made good and its supplies. Throws a RangeError when no
 * refit is pending or the allocation is one `refitProblem` rejects.
 */
export function confirmRefit(
  progress: CampaignProgress,
  allocation?: RefitAllocation,
): { progress: CampaignProgress; report: RefitReport; supplies: RefitSupplies } {
  const { pending } = progress;
  if (!pending) throw new RangeError("No refit pending");
  const pool = refitPool(pending);
  const after = applyRefit(
    progress.condition,
    allocation ?? standardAllocation(progress.condition, pool),
    pool,
  );
  const carried = carriedSupplies(after.supplies);
  return {
    progress: {
      next: progress.next,
      condition: after.condition,
      score: progress.score,
      supplies: carried,
    },
    report: after.report,
    supplies: { ...pending, spent: after.report.suppliesSpent, carried },
  };
}

export type ProgressStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CampaignStore {
  load(): CampaignProgress | null;
  save(progress: CampaignProgress): void;
  clear(): void;
}

/** The save format this build writes. Bump it and add a migration when the format changes. */
const SAVE_VERSION = 3;
export const CAMPAIGN_STORAGE_KEY = "starFortress.campaign";

export type SaveData = Record<string, unknown>;

/**
 * Save migrations: `migrations[n]` turns a version-n save into version n + 1. A save is
 * migrated step by step up to the current version, then validated, so old campaigns keep
 * loading.
 */
export const saveMigrations: Readonly<Record<number, (save: SaveData) => SaveData>> = {
  // Version 2 adds the campaign's running score; earlier campaigns start it at 0.
  1: (save) => ({ ...save, score: 0 }),
  // Version 3 adds the pending refit and the carried supplies. A version-2 save was written after
  // its refit, so it is ready for the next engagement, with no supplies carried.
  2: (save) => {
    const ready: SaveData = { ...save, supplies: 0 };
    delete ready.pending;
    return ready;
  },
};

const isRecord = (value: unknown): value is SaveData =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * A current-version condition from saved data: every key the engine needs is present and in
 * range; anything missing or malformed is taken from a fresh ship.
 */
function validCondition(saved: unknown): ShipCondition {
  const fresh = freshCondition();
  const data = isRecord(saved) ? saved : {};
  const hullMax = Math.max(1, finite(data.hullMax, fresh.hullMax));
  const pdAmmoCapacity = Math.max(0, finite(data.pdAmmoCapacity, fresh.pdAmmoCapacity));
  const railSlugCapacity = Math.max(0, finite(data.railSlugCapacity, fresh.railSlugCapacity));
  const dcTeamSize = Math.max(1, finite(data.dcTeamSize, fresh.dcTeamSize));
  // Saves from before the launchers have no missiles: they load with a full magazine.
  const missileCapacity = Math.max(0, finite(data.missileCapacity, fresh.missileCapacity));

  const savedSlugs = isRecord(data.railSlugs) ? data.railSlugs : {};
  const railSlugs = {} as ShipCondition["railSlugs"];
  for (const id of railBatteryIds) {
    railSlugs[id] = clamp(finite(savedSlugs[id], fresh.railSlugs[id]), 0, railSlugCapacity);
  }

  const savedRooms = isRecord(data.compartments) ? data.compartments : {};
  const compartments = {} as ShipCondition["compartments"];
  for (const id of compartmentIds) {
    const base = fresh.compartments[id];
    const room = savedRooms[id];
    if (!isRecord(room)) {
      compartments[id] = { ...base };
      continue;
    }
    // crewMax is ship data, not progress: the current ship's complement wins.
    compartments[id] = {
      damage: clamp(finite(room.damage, base.damage), 0, 1),
      crew: clamp(Math.round(finite(room.crew, base.crew)), 0, base.crewMax),
      crewMax: base.crewMax,
    };
  }

  const savedTeams = isRecord(data.dcTeams) ? data.dcTeams : {};
  const dcTeams = {} as ShipCondition["dcTeams"];
  for (const id of dcTeamIds) {
    dcTeams[id] = clamp(Math.round(finite(savedTeams[id], fresh.dcTeams[id])), 0, dcTeamSize);
  }

  return {
    hull: clamp(finite(data.hull, fresh.hull), 0, hullMax),
    hullMax,
    pdAmmo: clamp(finite(data.pdAmmo, fresh.pdAmmo), 0, pdAmmoCapacity),
    pdAmmoCapacity,
    railSlugs,
    railSlugCapacity,
    missiles: clamp(finite(data.missiles, missileCapacity), 0, missileCapacity),
    missileCapacity,
    compartments,
    dcTeams,
    dcTeamSize,
  };
}

export interface SaveFormat {
  /** The version this build reads and writes. */
  version: number;
  migrations: Readonly<Record<number, (save: SaveData) => SaveData>>;
}

/**
 * Reads a saved campaign: older versions are migrated forward, then the data is validated and
 * completed. Null for no save, unreadable JSON, a version this build can't migrate (e.g. one
 * from a newer build), or no valid `next`.
 */
export function parseCampaignSave(
  text: string | null,
  format: SaveFormat = { version: SAVE_VERSION, migrations: saveMigrations },
): CampaignProgress | null {
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  let version = data.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return null;
  if (version > format.version) return null;
  let save: SaveData = data;
  while (version < format.version) {
    const migrate = format.migrations[version];
    if (!migrate) return null;
    save = migrate(save);
    version += 1;
  }
  const { next } = save;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0) return null;
  return { next, ...validRefitState(save) };
}

/**
 * The ship, score, carried supplies and pending refit from saved data (a campaign save, or a
 * skirmish run's), validated: malformed supplies are none, and a malformed pending refit is no
 * refit (amounts in it that are missing or malformed are none).
 */
export function validRefitState(save: SaveData): Omit<CampaignProgress, "next"> {
  const amount = (value: unknown): number => Math.max(0, finite(value, 0));
  const state: Omit<CampaignProgress, "next"> = {
    condition: validCondition(save.condition),
    score: finite(save.score, 0),
    supplies: amount(save.supplies),
  };
  const { pending } = save;
  if (isRecord(pending)) {
    state.pending = { earned: amount(pending.earned), brought: amount(pending.brought) };
  }
  return state;
}

/**
 * Campaign progress in local storage (format version 3:
 * `{ version, next, condition, score, supplies, pending? }`; version 2 had no `supplies` or
 * `pending`, version 1 no `score`).
 * Older versions are migrated and partial saves completed (`parseCampaignSave`); saves that
 * are missing, corrupt or from a newer build load as null (start afresh).
 */
export function createCampaignStore(
  storage: ProgressStorage | undefined,
  key = CAMPAIGN_STORAGE_KEY,
): CampaignStore {
  return {
    load() {
      try {
        return parseCampaignSave(storage?.getItem(key) ?? null);
      } catch {
        return null;
      }
    },
    save(progress) {
      try {
        storage?.setItem(key, JSON.stringify({ version: SAVE_VERSION, ...progress }));
      } catch {
        // Storage full or blocked: progress holds for this visit only.
      }
    },
    clear() {
      try {
        storage?.removeItem(key);
      } catch {
        // Blocked storage: nothing to clear.
      }
    },
  };
}
