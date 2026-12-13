import {
  combinationRules,
  type CombinationRule,
  type CombinationRuleId,
} from "../data/combinations.ts";
import { boardingPoints, compartments, type CompartmentId } from "../data/compartments.ts";
import {
  enemyTypes,
  isCapitalShip,
  type EnemyType,
  type EnemyTypeId,
  type LaunchedCraft,
} from "../data/enemies.ts";
import { bearing as bearingTo, normaliseDegrees, range as rangeTo, type Arc } from "../geometry.ts";
import type { WorldState } from "../model.ts";
import type { Rng } from "../rng.ts";
import type { System, SystemContext } from "../system.ts";
import { directorTuning } from "../tuning/director.ts";

/** An enemy type the director may send, optionally capped for the whole engagement. */
export interface RosterEntry {
  enemy: EnemyTypeId;
  /** Most of this type the director sends in the engagement; no cap if absent. */
  cap?: number;
  /** Most of this type in one wave, e.g. a missile salvo sized for what PD can stop. */
  perWave?: number;
  /** Relative chance the director picks this type for a wave (default 1). */
  weight?: number;
}

/** A wave pinned to a time, such as a capital ship's arrival. Paid for out of the budget. */
export interface SetPiece {
  id: string;
  enemy: EnemyTypeId;
  count: number;
  /** Simulation seconds after the engagement starts. */
  time: number;
  /** Compass bearing from the ship; the director picks one if absent. */
  bearing?: number;
  /** Distance from the ship, metres; the enemy type's spawn range if absent. */
  range?: number;
}

/**
 * One phase of the pacing profile: `duration` seconds in which the director sends `waves` waves
 * spending `share` of the budget left after the set pieces. A phase with no waves is a breathing
 * space; any share it has carries over to the next phase.
 */
export interface PacingPhase {
  duration: number;
  share: number;
  waves: number;
}

/** What the threat director works from: a budget, a roster, set pieces and a pacing profile. */
export interface ThreatDirectorSpec {
  /** Threat points to spend in the engagement, set pieces included (see `EnemyType.cost`). */
  budget: number;
  roster: readonly RosterEntry[];
  setPieces: readonly SetPiece[];
  /** Phases in order from the start of the engagement: build, spike, breathing space... */
  pacing: readonly PacingPhase[];
  /** Combination rules the director may use, each at most once (see `combinationRules`). */
  combinations?: readonly CombinationRuleId[];
  /**
   * Sizes every combination for difficulty: its part counts (capital ships excepted) are
   * multiplied by this, rounded and at least 1, and so is its cost. 1 if absent.
   */
  combinationScale?: number;
}

/**
 * When the player counts as overwhelmed, so the director holds its next paced wave: hull below
 * `hullBelow` of what the ship entered the engagement with (so damage carried in from earlier
 * engagements doesn't count), at least `fires` compartments burning or boarded (boarders count
 * as fires do), or (if `heatThrottle`) the heat sink full and systems throttled. Any one is
 * enough.
 */
export interface HoldBackTolerance {
  hullBelow: number;
  fires: number;
  heatThrottle: boolean;
  /** Longest the director holds one wave, seconds; it then comes regardless. */
  maxHold: number;
}

interface ScheduledWave {
  time: number;
  phase: number;
}

/** The director's progress through its pacing profile. */
export interface DirectorState {
  /** Paced wave release times, planned on the first tick; null before. */
  schedule: ScheduledWave[] | null;
  /** How many scheduled waves have been released. */
  nextWave: number;
  /** How many phases' shares have been added to `banked`. */
  phasesFunded: number;
  /** Pacing budget available but not yet spent. */
  banked: number;
  /** Threat points spent so far, set pieces included. */
  spent: number;
  /** Enemies sent so far, per type. */
  sent: Partial<Record<EnemyTypeId, number>>;
  setPiecesReleased: string[];
  /** Waves the director has released so far. */
  wavesReleased: number;
  /** The enemy type of the last paced wave; null before the first. */
  lastPaced: EnemyTypeId | null;
  /** Seconds the paced waves still to come have been pushed back by holds. */
  delay: number;
  /** When the director began holding the next paced wave; null while not holding. */
  holdingSince: number | null;
  combinationsUsed: CombinationRuleId[];
}

declare module "../model.ts" {
  interface Contact {
    /** Carriers: when the next launch is due. Set when it arrives. */
    nextLaunchAt?: number;
    /** Carriers: how many craft it has launched so far. */
    craftLaunched?: number;
    /** Carriers: how many launches it has made so far. */
    launches?: number;
  }
  interface Scenario {
    /** Threats chosen by the threat director, on top of any timed `waves`. */
    director?: ThreatDirectorSpec;
    /** When the director holds back its next wave; it never does if absent (as on Hard). */
    holdBack?: HoldBackTolerance;
  }
  interface WorldState {
    threatDirector: DirectorState;
  }
  interface DomainEventMap {
    /**
     * The director is holding its next wave because the player is overwhelmed. `fires` counts
     * compartments burning or boarded.
     */
    waveHeld: { hullFraction: number; fires: number; heatThrottled: boolean };
    /** The director released the wave it was holding. */
    heldWaveReleased: { heldFor: number };
    /** The director sent a combination: several waves at once, placed to make a dilemma. */
    combinationSent: { rule: CombinationRuleId; bearing: number };
    /**
     * A carrier launched craft. They arrive (in the same tick, by the threats system) as the
     * wave `waveId`, with IDs `craftIds`, beside the carrier at `position`.
     */
    craftLaunched: {
      carrierId: string;
      kind: EnemyTypeId;
      craft: LaunchedCraft;
      waveId: string;
      craftIds: string[];
      bearing: number;
      range: number;
      position: Vec2;
    };
  }
}

/** Threat points the set pieces cost. */
export const setPieceCost = (spec: ThreatDirectorSpec): number =>
  spec.setPieces.reduce((sum, piece) => sum + enemyTypes[piece.enemy].cost * piece.count, 0);

function plan(spec: ThreatDirectorSpec, rng: Rng): ScheduledWave[] {
  const schedule: ScheduledWave[] = [];
  let start = 0;
  spec.pacing.forEach((phase, index) => {
    const slot = phase.waves > 0 ? phase.duration / phase.waves : 0;
    for (let k = 0; k < phase.waves; k++) {
      const time = start + slot * (k + rng.range(0, directorTuning.releaseJitter));
      schedule.push({ time, phase: index });
    }
    start += phase.duration;
  });
  return schedule;
}

/** A small allowance for float sums such as 0.1 × 30. */
const EPSILON = 1e-9;

/**
 * The threat director: spends each engagement's threat budget on waves. Set pieces arrive at
 * their times; the rest of the budget goes out phase by phase as the pacing profile says, each
 * wave's type and bearing picked with the engagement's seeded random stream. Released waves go
 * to `world.scheduledWaves`, which the threats system brings in. Ticks before `threats`.
 */
export const threatDirector: System = {
  id: "threatDirector",

  init(world) {
    world.threatDirector = {
      schedule: null,
      nextWave: 0,
      phasesFunded: 0,
      banked: 0,
      spent: 0,
      sent: {},
      setPiecesReleased: [],
      wavesReleased: 0,
      lastPaced: null,
      delay: 0,
      holdingSince: null,
      combinationsUsed: [],
    };
  },

  tick({ world, scenario, rng, emit }) {
    launchCraft(world, emit);
    const spec = scenario.director;
    if (!spec) return;
    const state = world.threatDirector;
    const schedule = (state.schedule ??= plan(spec, rng));
    const pacingBudget = Math.max(0, spec.budget - setPieceCost(spec));

    const release = (
      enemy: EnemyTypeId,
      count: number,
      id: string,
      bearing: number,
      at?: number,
    ) => {
      world.scheduledWaves.push({
        id,
        enemy,
        count,
        bearing,
        range: at ?? enemyTypes[enemy].spawnRange,
        startTime: world.time,
      });
      state.sent[enemy] = (state.sent[enemy] ?? 0) + count;
      state.wavesReleased += 1;
    };

    for (const piece of spec.setPieces) {
      if (world.time < piece.time || state.setPiecesReleased.includes(piece.id)) continue;
      state.setPiecesReleased.push(piece.id);
      // Drawn even when the set piece fixes its bearing, so pinning one doesn't reshuffle the rest.
      const drawn = rng.range(0, 360);
      state.spent += enemyTypes[piece.enemy].cost * piece.count;
      release(piece.enemy, piece.count, piece.id, piece.bearing ?? drawn, piece.range);
    }

    const send = (ruleId: CombinationRuleId, rule: CombinationRule, facing: readonly Arc[]) => {
      state.combinationsUsed.push(ruleId);
      state.banked -= rule.cost;
      state.spent += rule.cost;
      const drawn = rng.range(0, 360);
      const bearing = rule.facesFire ? facingBearing(world, facing, drawn) : drawn;
      emit({ type: "combinationSent", rule: ruleId, bearing });
      for (const part of rule.parts) {
        const id = `${scenario.id}-d${String(state.wavesReleased + 1)}`;
        release(
          part.enemy,
          part.count,
          id,
          normaliseDegrees(bearing + part.bearingOffset),
          part.range,
        );
      }
    };

    /** A rule that faces a fire goes the moment one burns, between waves or as one falls due. */
    const sendOnFire = () => {
      const facing = fireArcs(world);
      const rule = facing.length > 0 ? fireRuleFor(spec, state) : undefined;
      if (rule) send(...rule, facing);
    };

    while (state.nextWave < schedule.length) {
      const wave = schedule[state.nextWave];
      if (!wave || world.time < wave.time + state.delay) break;
      if (scenario.holdBack && holding(world, scenario.holdBack, state, emit)) break;
      state.nextWave += 1;
      while (state.phasesFunded <= wave.phase) {
        state.banked += (spec.pacing[state.phasesFunded]?.share ?? 0) * pacingBudget;
        state.phasesFunded += 1;
      }
      // A fire burning as a wave falls due: a rule waiting for one goes first, beside the wave.
      sendOnFire();
      // What is kept in hand for a fire, until the last wave spends it.
      const kept = state.nextWave < schedule.length ? fireReserve(spec, state) : 0;
      const combination = combinationFor(spec, wave.phase, state, kept);
      if (combination) {
        send(...combination, []);
        continue;
      }
      const left = schedule.slice(state.nextWave - 1).filter((w) => w.phase === wave.phase).length;
      const waveBudget = Math.max(0, state.banked - kept) / left;
      const choice = pick(spec.roster, waveBudget, state, rng);
      if (!choice) continue;
      state.lastPaced = choice.enemy;
      const count = waveCount(choice, waveBudget, state.sent);
      state.banked -= enemyTypes[choice.enemy].cost * count;
      state.spent += enemyTypes[choice.enemy].cost * count;
      const id = `${scenario.id}-d${String(state.wavesReleased + 1)}`;
      release(choice.enemy, count, id, rng.range(0, 360));
    }

    if (state.nextWave < schedule.length && state.holdingSince === null) sendOnFire();

    world.wavesToCome =
      state.nextWave < schedule.length || state.setPiecesReleased.length < spec.setPieces.length;
  },
};

/**
 * Carriers' launches. Each carrier still alive launches on its own clock, through the same
 * scheduled-wave path as the director's waves, but from the carrier's position and outside the
 * threat budget: launched craft are part of the carrier's cost. Draws nothing from the
 * director's random stream (the threats system scatters the craft), so a carrier cannot shift
 * the director's other choices.
 */
function launchCraft(world: WorldState, emit: SystemContext["emit"]): void {
  for (const carrier of world.contacts) {
    const type: EnemyType = enemyTypes[carrier.kind];
    const launch = type.launch;
    if (!launch) continue;
    carrier.nextLaunchAt ??= world.time + launch.firstLaunchDelay;
    if (world.time + EPSILON < carrier.nextLaunchAt) continue;
    const launched = carrier.craftLaunched ?? 0;
    const count = Math.min(launch.count, (launch.capacity ?? Infinity) - launched);
    if (count <= 0) continue;
    const launches = (carrier.launches ?? 0) + 1;
    carrier.launches = launches;
    carrier.craftLaunched = launched + count;
    carrier.nextLaunchAt += launch.interval;
    const waveId = `${carrier.id}-l${String(launches)}`;
    // Craft leave on the side facing the ship, fanned either side of it.
    const towardShip = bearingTo(carrier.position, world.ship.position);
    world.scheduledWaves.push({
      id: waveId,
      enemy: launch.craft,
      count,
      bearing: towardShip,
      range: launch.spread,
      origin: { ...carrier.position },
      spread: 60,
      startTime: world.time,
    });
    emit({
      type: "craftLaunched",
      carrierId: carrier.id,
      kind: carrier.kind,
      craft: launch.craft,
      waveId,
      craftIds: Array.from({ length: count }, (_, n) => `${waveId}-${String(n + 1)}`),
      bearing: bearingTo(world.ship.position, carrier.position),
      range: rangeTo(world.ship.position, carrier.position),
      position: { ...carrier.position },
    });
  }
}

/**
 * Whether the director keeps holding the paced wave that is due, starting or ending a hold as
 * the player's state and the longest hold allow. A released hold pushes the rest back with it.
 */
function holding(
  world: WorldState,
  tolerance: HoldBackTolerance,
  state: DirectorState,
  emit: SystemContext["emit"],
): boolean {
  // Read defensively: a narrow test engagement may run without these systems.
  const { hull, damageControl, heat } = world as Partial<WorldState>;
  const hullFraction = hull && hull.entered > 0 ? hull.integrity / hull.entered : 1;
  // Burning and boarded compartments alike, each counted once.
  const fires = damageControl
    ? Object.values(damageControl.compartments).filter((c) => c.fire > 0 || c.boarders > 0).length
    : 0;
  const heatThrottled = heat?.throttled ?? false;
  const overwhelmed =
    hullFraction < tolerance.hullBelow ||
    fires >= tolerance.fires ||
    (tolerance.heatThrottle && heatThrottled);

  if (state.holdingSince === null) {
    if (!overwhelmed) return false;
    state.holdingSince = world.time;
    emit({ type: "waveHeld", hullFraction, fires, heatThrottled });
    return true;
  }
  const heldFor = world.time - state.holdingSince;
  if (overwhelmed && heldFor < tolerance.maxHold - EPSILON) return true;
  state.delay += heldFor;
  state.holdingSince = null;
  emit({ type: "heldWaveReleased", heldFor });
  return false;
}

/** Each arc's centre, degrees off the bow. */
const ARC_CENTRES: Readonly<Record<Arc, number>> = { bow: 0, starboard: 90, stern: 180, port: 270 };
const ARCS = Object.keys(ARC_CENTRES) as Arc[];

/**
 * The arcs facing a fire: those whose boarding point is burning, or if none is, those a burning
 * compartment is exposed to. Empty while nothing burns.
 */
function fireArcs(world: WorldState): Arc[] {
  // Read defensively: a narrow test engagement may run without damage control.
  const { damageControl } = world as Partial<WorldState>;
  if (!damageControl) return [];
  const burning = (id: CompartmentId) => damageControl.compartments[id].fire > 0;
  const atBoardingPoint = ARCS.filter((arc) => burning(boardingPoints[arc]));
  if (atBoardingPoint.length > 0) return atBoardingPoint;
  const exposed = new Set(
    (Object.keys(compartments) as CompartmentId[])
      .filter(burning)
      .flatMap((id) => compartments[id].exposure),
  );
  return ARCS.filter((arc) => exposed.has(arc));
}

/** The compass bearing of the centre of one of `arcs`, picked by `drawn` (0–360). */
function facingBearing(world: WorldState, arcs: readonly Arc[], drawn: number): number {
  const arc = arcs[Math.min(arcs.length - 1, Math.floor((drawn / 360) * arcs.length))] ?? "bow";
  return normaliseDegrees(world.ship.heading + ARC_CENTRES[arc]);
}

/** `rule` sized by `scale`: see `ThreatDirectorSpec.combinationScale`. */
function scaledRule(rule: CombinationRule, scale: number): CombinationRule {
  if (scale === 1) return rule;
  return {
    ...rule,
    cost: rule.cost * scale,
    parts: rule.parts.map((part) =>
      isCapitalShip(part.enemy)
        ? part
        : { ...part, count: Math.max(1, Math.round(part.count * scale)) },
    ),
  };
}

/** Allowed combination rules, sized for difficulty, that are not used yet. */
function unusedRules(
  spec: ThreatDirectorSpec,
  state: DirectorState,
): [CombinationRuleId, CombinationRule][] {
  return (spec.combinations ?? [])
    .filter((id) => !state.combinationsUsed.includes(id))
    .map((id) => [id, scaledRule(combinationRules[id], spec.combinationScale ?? 1)]);
}

/**
 * Budget the paced waves leave in hand, from its earliest phase on, for each unused rule that
 * waits for a fire.
 */
const fireReserve = (spec: ThreatDirectorSpec, state: DirectorState): number =>
  unusedRules(spec, state)
    .filter(([, rule]) => rule.facesFire && state.phasesFunded > rule.earliestPhase)
    .reduce((sum, [, rule]) => sum + rule.cost, 0);

/**
 * The first unused combination rule that a paced wave may become: one that doesn't wait for a
 * fire, whose earliest phase has come, and that the banked budget, less `kept`, pays for.
 */
function combinationFor(
  spec: ThreatDirectorSpec,
  phase: number,
  state: DirectorState,
  kept: number,
): [CombinationRuleId, CombinationRule] | undefined {
  return unusedRules(spec, state).find(
    ([, rule]) =>
      !rule.facesFire && phase >= rule.earliestPhase && rule.cost <= state.banked - kept + EPSILON,
  );
}

/** The first unused rule waiting for a fire whose earliest phase is funded and that is paid for. */
function fireRuleFor(
  spec: ThreatDirectorSpec,
  state: DirectorState,
): [CombinationRuleId, CombinationRule] | undefined {
  return unusedRules(spec, state).find(
    ([, rule]) =>
      rule.facesFire &&
      state.phasesFunded > rule.earliestPhase &&
      rule.cost <= state.banked + EPSILON,
  );
}

/**
 * A roster entry for a wave, by weighted chance, from those the wave budget affords and whose
 * cap isn't reached. The director mixes the roster: it prefers a type other than the last
 * paced wave's, and one that can spend at least `minimumSpend` of the wave budget, in that
 * order, while any such type is left.
 */
function pick(
  roster: readonly RosterEntry[],
  budget: number,
  state: DirectorState,
  rng: Rng,
): RosterEntry | undefined {
  const { sent } = state;
  const prefer = (entries: RosterEntry[], keep: (entry: RosterEntry) => boolean) => {
    const kept = entries.filter(keep);
    return kept.length > 0 ? kept : entries;
  };
  const affordable = roster.filter((entry) => waveSpend(entry, budget, sent) > 0);
  const fresh = prefer(affordable, (entry) => entry.enemy !== state.lastPaced);
  const candidates = prefer(
    fresh,
    (entry) => waveSpend(entry, budget, sent) >= budget * directorTuning.minimumSpend - EPSILON,
  );
  const total = candidates.reduce((sum, entry) => sum + (entry.weight ?? 1), 0);
  let roll = rng.range(0, total);
  for (const entry of candidates) {
    roll -= entry.weight ?? 1;
    if (roll < 0) return entry;
  }
  return candidates.at(-1);
}

/** How many of `entry` a wave budget buys, within its cap. */
function waveCount(entry: RosterEntry, budget: number, sent: DirectorState["sent"]): number {
  const capLeft = (entry.cap ?? Infinity) - (sent[entry.enemy] ?? 0);
  return Math.max(
    0,
    Math.min(
      Math.floor(budget / enemyTypes[entry.enemy].cost + EPSILON),
      capLeft,
      entry.perWave ?? Infinity,
    ),
  );
}

const waveSpend = (entry: RosterEntry, budget: number, sent: DirectorState["sent"]): number =>
  waveCount(entry, budget, sent) * enemyTypes[entry.enemy].cost;
