/**
 * Headless balance runs: play an engagement with a scripted player and a fixed seed, no UI.
 * Used by the balance tests and handy for tuning (`runScripted(campaign[2].scenario, 1, ...)`).
 */
import {
  bearing,
  createEngagement,
  dcTeamIds,
  enemyTypes,
  lanceTuning,
  launcherTuning,
  railTuning,
  range,
  type ContactView,
  type Outcome,
  type PlayerCommand,
  type Scenario,
  type Snapshot,
} from "../engine/index.ts";
import {
  concludeEngagement,
  confirmRefit,
  engagementScenario,
  freshCondition,
  refitPool,
  standardAllocation,
  type CampaignProgress,
  type Difficulty,
  type RefitAllocation,
  type ShipCondition,
} from "../game/campaign.ts";
import { campaignTuning } from "../game/tuning.ts";
import { campaign } from "./campaign.ts";

/** Looks at the battle once per decision interval and returns the commands to give. */
export type ScriptedPlayer = (snapshot: Snapshot) => PlayerCommand[];

export interface ScriptedResult {
  outcome: Snapshot["outcome"];
  /** The final snapshot (the frozen end state when the engagement finished). */
  snapshot: Snapshot;
}

/** Run `scenario` for up to `maxSeconds` of simulated time, asking `player` every `interval` s. */
export function runScripted(
  scenario: Scenario,
  seed: number,
  player: ScriptedPlayer,
  maxSeconds: number,
  interval = 1,
): ScriptedResult {
  const engagement = createEngagement(scenario, seed);
  for (let t = 0; t < maxSeconds; t += interval) {
    for (const command of player(engagement.snapshot())) engagement.submit(command);
    engagement.advance(interval);
    engagement.drainEvents();
    if (engagement.snapshot().outcome) break;
  }
  const snapshot = engagement.snapshot();
  return { outcome: snapshot.outcome, snapshot };
}

/** Longest a balance run may last, simulated seconds: far beyond any engagement's length. */
const BALANCE_RUN_LIMIT = 900;

/** One engagement of a balance run, summed up. */
export interface BalanceResult {
  /** Campaign engagement, numbered from 1. */
  engagement: number;
  /** Null if the engagement was still running at the time limit. */
  result: Outcome["result"] | null;
  /** Hull integrity at the end, as a fraction of its maximum. */
  hull: number;
  /** Simulated seconds the engagement lasted. */
  time: number;
}

function playEngagement(
  engagement: number,
  condition: ShipCondition,
  difficulty: Difficulty,
  seed: number,
  player: ScriptedPlayer,
): { summary: BalanceResult; snapshot: Snapshot } {
  const data = campaign[engagement - 1];
  if (!data) throw new RangeError(`No campaign engagement ${String(engagement)}`);
  const scenario = engagementScenario(data.scenario, condition, difficulty);
  const { outcome, snapshot } = runScripted(scenario, seed, player, BALANCE_RUN_LIMIT);
  const summary: BalanceResult = {
    engagement,
    result: outcome?.result ?? null,
    hull: snapshot.hull.integrity / snapshot.hull.max,
    time: snapshot.time,
  };
  return { summary, snapshot };
}

/** Play campaign engagement `engagement` (from 1) with a fresh ship. */
export function runFresh(
  engagement: number,
  difficulty: Difficulty,
  seed: number,
  makePlayer: () => ScriptedPlayer,
): BalanceResult {
  return playEngagement(engagement, freshCondition(), difficulty, seed, makePlayer()).summary;
}

/** PD magazine share the scripted captain restocks to at a refit before anything else. */
const PD_FLOOR = 0.75;

/**
 * The scripted captain's refit: the standard allocation, except that it first restocks the PD
 * magazine to `PD_FLOOR` of capacity, as far as the supplies go. The standard allocation repairs
 * hull before ammunition, and over a long campaign that leaves PD nearly dry for the finale.
 */
function captainAllocation(before: ShipCondition, supplies: number): RefitAllocation {
  const perRound = campaignTuning.refitSupplies.cost.pdRound;
  const short = Math.max(0, Math.floor(before.pdAmmoCapacity * PD_FLOOR - before.pdAmmo));
  const topUp = Math.min(short, Math.floor(supplies / perRound));
  const allocation = standardAllocation(
    { ...before, pdAmmo: before.pdAmmo + topUp },
    supplies - topUp * perRound,
  );
  return { ...allocation, pdRounds: allocation.pdRounds + topUp };
}

/**
 * Play the whole campaign in order from a fresh ship, carrying its condition through each
 * refit (the scripted captain's allocation of the supplies earned and carried: see
 * `captainAllocation`), until the first engagement that is lost or unfinished (a withdrawal
 * moves on, as in the game). Returns every engagement played.
 */
export function runCampaign(
  difficulty: Difficulty,
  seed: number,
  makePlayer: () => ScriptedPlayer,
): BalanceResult[] {
  const results: BalanceResult[] = [];
  let progress: CampaignProgress | undefined = { next: 0, condition: freshCondition(), score: 0 };
  for (let engagement = 1; progress && engagement <= campaign.length; engagement++) {
    const played = playEngagement(engagement, progress.condition, difficulty, seed, makePlayer());
    results.push(played.summary);
    const banked = concludeEngagement(progress, played.snapshot, difficulty);
    progress =
      banked?.pending &&
      confirmRefit(banked, captainAllocation(banked.condition, refitPool(banked.pending))).progress;
  }
  return results;
}

/** Does nothing at all: default power, default PD rule, no targets, no helm. */
export const passivePlayer: ScriptedPlayer = () => [];

const threatRank = (contact: ContactView): number => {
  switch (contact.kind) {
    // Capital ships: the lance's job. A carrier launches fighters until it dies.
    case "battleship":
    case "carrier":
      return 0;
    case "cruiser":
      return 1;
    // A jammer blinds PD and fills the plot with phantoms: the rails kill it before the drones.
    case "frigate":
    case "jammer":
      return 2;
    default:
      return 3;
  }
};

/**
 * A weapon's target: craft in its range before craft beyond it, then the biggest threat, then
 * the nearest. The current target is kept while it is as good a pick, since switching makes
 * slow rail turrets (or the whole ship) traverse all over again.
 */
function pickTarget(
  craft: readonly ContactView[],
  ship: Snapshot["ship"]["position"],
  maxRange: number,
  currentId: string | null,
): ContactView | undefined {
  const outOfRange = (c: ContactView): number => (range(ship, c.position) > maxRange ? 1 : 0);
  const rank = (c: ContactView): [number, number] => [outOfRange(c), threatRank(c)];
  const sorted = [...craft].sort(
    (a, b) =>
      outOfRange(a) - outOfRange(b) ||
      threatRank(a) - threatRank(b) ||
      range(ship, a.position) - range(ship, b.position),
  );
  const best = sorted[0];
  const current = craft.find((c) => c.id === currentId);
  if (!best || !current) return best;
  const [bestOut, bestRank] = rank(best);
  const [currentOut, currentRank] = rank(current);
  const better = bestOut < currentOut || (bestOut === currentOut && bestRank < currentRank);
  return better ? best : current;
}

/** How a scripted captain plays: what it does besides setting power and choosing targets. */
interface CaptainStyle {
  /** Turns the bow onto the lance target. */
  steers: boolean;
  /** Sends DC teams to fires and boarders. */
  fightsFires: boolean;
  /** Dumps coolant when the heat sink is nearly full. */
  watchesHeat: boolean;
}

/**
 * A simple captain: PD and sensors powered up, radiators out, the rail batteries and the missile
 * launchers on the biggest craft and the lance on the biggest warship (each preferring targets in its range;
 * see `pickTarget`). Power is set once at the start.
 */
function captain(style: CaptainStyle): ScriptedPlayer {
  let setUp = false;
  let railTargetId: string | null = null;
  let lanceTargetId: string | null = null;
  let launcherTargetId: string | null = null;
  return (snapshot) => {
    const commands: PlayerCommand[] = [];
    if (!setUp) {
      setUp = true;
      commands.push(
        // Within reactor output, so brown-outs don't shed the drive and lance.
        { type: "setBusAllocation", system: "pd", power: 20 },
        { type: "setBusAllocation", system: "sensors", power: 6 },
        { type: "setBusAllocation", system: "lance", power: 10 },
        { type: "setLanceChargeRate", rate: 15 },
        { type: "boostShieldArc", arc: "bow" },
        { type: "setRadiators", extended: true },
      );
    }
    const ship = snapshot.ship.position;
    const craft = snapshot.contacts.filter(
      (c) => c.detected && c.kind !== null && enemyTypes[c.kind].category === "craft",
    );
    const rails = pickTarget(craft, ship, railTuning.maxRange, railTargetId);
    railTargetId = rails?.id ?? null;
    if (rails) {
      commands.push(
        { type: "assignWeapon", weapon: "railFore", targetId: rails.id },
        { type: "assignWeapon", weapon: "railAft", targetId: rails.id },
      );
    }
    // The launchers reach further than the rails: the biggest craft in their range.
    const missiles = pickTarget(craft, ship, launcherTuning.maxRange, launcherTargetId);
    launcherTargetId = missiles?.id ?? null;
    if (missiles) {
      commands.push({ type: "assignWeapon", weapon: "launchers", targetId: missiles.id });
    }
    // The lance is for warships, not drones; a jammer is left to the rails.
    const warships = craft.filter((c) => threatRank(c) < 3 && c.kind !== "jammer");
    const lance = pickTarget(warships, ship, lanceTuning.maxRange, lanceTargetId);
    lanceTargetId = lance?.id ?? null;
    if (lance) {
      commands.push({ type: "assignWeapon", weapon: "lance", targetId: lance.id });
      if (style.steers) {
        commands.push({ type: "setHeading", heading: Math.round(bearing(ship, lance.position)) });
      }
    }
    const { heat } = snapshot;
    if (style.watchesHeat && heat.coolantAvailable && heat.level >= heat.capacity * 0.9) {
      commands.push({ type: "dumpCoolant" });
    }
    if (!style.fightsFires) return commands;
    // A magazine cooking off comes first: it loses the ship outright. Boarded compartments come
    // with fires after it, in compartment order.
    const trouble = Object.values(snapshot.damageControl.compartments)
      .filter((c) => c.fire > 0 || c.boarders > 0)
      .sort((a, b) => Number(b.cookOff !== null) - Number(a.cookOff !== null));
    trouble.forEach((compartment, i) => {
      const teamId = dcTeamIds[i];
      const team = snapshot.damageControl.teams.find((t) => t.id === teamId);
      if (teamId && team?.status === "idle" && team.location !== compartment.id) {
        commands.push({ type: "moveDcTeam", team: teamId, compartment: compartment.id });
      }
    });
    return commands;
  };
}

/**
 * The competent captain: the simple captain who also turns the bow onto the lance target,
 * sends DC teams to fires and boarders and dumps coolant before the heat sink fills.
 */
export const competentPlayer = (): ScriptedPlayer =>
  captain({ steers: true, fightsFires: true, watchesHeat: true });

/**
 * The careless captain: sets power and picks targets like the competent one, but never steers,
 * never sends DC teams and never dumps coolant (so the lance fires only when a target drifts
 * onto the bow).
 */
export const carelessPlayer = (): ScriptedPlayer =>
  captain({ steers: false, fightsFires: false, watchesHeat: false });
