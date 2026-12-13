import {
  compartmentIds,
  compartments,
  dcTeamIds,
  dcTeamStations,
  type CompartmentId,
  type CompartmentSystemId,
  type DcTeamId,
} from "../data/compartments.ts";
import type { WorldState } from "../model.ts";
import type { System, SystemContext } from "../system.ts";
import { damageControlTuning as t } from "../tuning/damageControl.ts";
import { clamp, heatRisk, ignite, pick } from "./ignition.ts";
import { spoilMissiles } from "./launchers.ts";
import { busSystemIds, type BusSystemId } from "./power.ts";
import { airFactor, applyPerformance, staffing } from "./systemPerformance.ts";

export { systemPerformance } from "./systemPerformance.ts";

export interface CompartmentState {
  id: CompartmentId;
  crew: number;
  crewMax: number;
  /** Damage to the systems here, 0 intact to 1 wrecked. */
  damage: number;
  /** Fire intensity, 0 (no fire) to 1. */
  fire: number;
  /** Open to vacuum: nobody survives inside, nothing burns, systems here are dead. */
  vented: boolean;
  /**
   * Filled with inert gas: nobody survives inside, nothing burns, systems here are offline.
   * Flooding seals the doors; opening them again clears the gas.
   */
  flooded: boolean;
  /** Pressure doors shut: fire cannot spread in or out, teams cannot pass. */
  sealed: boolean;
  /** How well this compartment's systems run, 0 to 1 (damage, crew, air). */
  performance: number;
  /** Crew of this compartment sheltering outside it: safe from its fire and venting. */
  evacuated: number;
  /** Crew are being moved out (true) or, if any are outside, back in (false). */
  evacuating: boolean;
  /**
   * Seconds until the magazine cooks off, while a fire burns in a magazine compartment;
   * null otherwise.
   */
  cookOff: number | null;
  /** Fractional crew movement still accumulating. */
  evacuationDebt: number;
  /** Fire deaths not yet reported, and the fractional death toll still accumulating. */
  unreportedCasualties: number;
  casualtyDebt: number;
  /** Enemy boarders fighting their way through this compartment. */
  boarders: number;
  /** Fractional boarder losses and crew losses to boarders still accumulating. */
  boarderLossDebt: number;
  boarderKillDebt: number;
}

/** `repelling`: fighting boarders, which comes before fighting a fire in the same compartment. */
export type DcTeamStatus = "idle" | "moving" | "repelling" | "firefighting" | "repairing" | "lost";

export interface DcTeam {
  id: DcTeamId;
  members: number;
  size: number;
  /** Where the team is (its starting point while moving). */
  location: CompartmentId;
  destination: CompartmentId | null;
  /** Simulation time the team arrives, while moving. */
  arrivesAt: number | null;
  status: DcTeamStatus;
}

export interface CrewState {
  /** Crew alive, including DC team members. */
  total: number;
  max: number;
  /** Breathable air, 0 to 1. Follows life support over minutes. */
  atmosphere: number;
  /** Overall crew effectiveness, 0 to 1: survivors × air. Zero loses the engagement. */
  effectiveness: number;
}

export interface DamageControlState {
  compartments: Record<CompartmentId, CompartmentState>;
  teams: DcTeam[];
  /** Per bus system, 0 to 1: see `systemPerformance` (`systemPerformance.ts`). */
  performance: Record<BusSystemId, number>;
  /** Simulation time of the next batched fire-casualty report. */
  nextCasualtyReport: number;
  /** The magazine compartment that cooked off, destroying the ship; null until then. */
  detonated: CompartmentId | null;
}

export type FireCause = "hit" | "heat" | "boarders";
export type CasualtyCause = "hit" | "fire" | "vent" | "gas" | "boarders";

declare module "../model.ts" {
  interface WorldState {
    damageControl: DamageControlState;
    crew: CrewState;
  }
  interface Scenario {
    /** Fires burning when the engagement starts: compartment -> intensity (0 to 1). */
    startingFires?: Partial<Record<CompartmentId, number>>;
    /** Carried-over compartment damage (0 to 1) and surviving crew. */
    startingCompartments?: Partial<Record<CompartmentId, { damage?: number; crew?: number }>>;
    /**
     * Seconds on the cook-off countdown of a magazine burning from the start (`startingFires`),
     * instead of `cookOffSeconds`: lets a test reach a detonation quickly.
     */
    cookOffLeft?: number;
    /** Boarders aboard when the engagement starts: compartment -> count. */
    startingBoarders?: Partial<Record<CompartmentId, number>>;
    /** Carried-over DC team strength: members left per team (0 = team lost). */
    startingDcTeams?: Partial<Record<DcTeamId, number>>;
  }
  interface DomainEventMap {
    fireStarted: { compartment: CompartmentId; cause: FireCause };
    fireSpread: { from: CompartmentId; compartment: CompartmentId };
    fireExtinguished: { compartment: CompartmentId; by: "team" | "vent" | "flood" };
    /** `team` is set when the dead were a DC team's members. */
    crewCasualties: {
      compartment: CompartmentId;
      count: number;
      cause: CasualtyCause;
      team: DcTeamId | null;
    };
    compartmentVented: { compartment: CompartmentId; crewKilled: number };
    compartmentFlooded: { compartment: CompartmentId; crewKilled: number };
    /** Flooding or venting a magazine destroyed `count` of the stored missiles. */
    missilesSpoiled: { compartment: CompartmentId; count: number };
    /** The last of a compartment's crew left it. */
    compartmentEvacuated: { compartment: CompartmentId };
    /** Venting refused: these systems in the compartment are still running. */
    ventRefused: { compartment: CompartmentId; running: CompartmentSystemId[] };
    compartmentSealed: { compartment: CompartmentId; sealed: boolean };
    compartmentRepaired: { compartment: CompartmentId };
    /** `eta` is the travel time, seconds. */
    dcTeamDispatched: { team: DcTeamId; compartment: CompartmentId; eta: number };
    dcTeamArrived: { team: DcTeamId; compartment: CompartmentId };
    dcTeamLost: { team: DcTeamId; compartment: CompartmentId };
    /**
     * The last boarders in a compartment died: to its crew and DC teams (`fighting`), or to
     * venting or flooding it.
     */
    boardersCleared: { compartment: CompartmentId; by: "fighting" | "vent" | "flood" };
    /** `count` boarders pushed on from `from` into `compartment` through an open door. */
    boardersSpread: { from: CompartmentId; compartment: CompartmentId; count: number };
    /** A fire in a magazine started the cook-off countdown: `seconds` until it detonates. */
    cookOffStarted: { compartment: CompartmentId; seconds: number };
    /** The countdown passed one of Damage Control's callouts: `seconds` left. */
    cookOffCountdown: { compartment: CompartmentId; seconds: number };
    /** The magazine fire is out: the countdown stopped. */
    cookOffStopped: { compartment: CompartmentId };
    /** The countdown ran out: the magazine detonated and the ship is lost. */
    magazineDetonated: { compartment: CompartmentId };
  }
  interface PlayerCommandMap {
    moveDcTeam: { team: DcTeamId; compartment: CompartmentId };
    /** Open a compartment to vacuum. Refused until every system in it is shut down. */
    ventCompartment: { compartment: CompartmentId };
    /**
     * Move a compartment's crew out (over `evacuationTime` seconds), or let them back in.
     * Crew outside survive venting and fire there; the compartment runs unmanned meanwhile.
     */
    evacuateCompartment: { compartment: CompartmentId; evacuate: boolean };
    /**
     * Fill a compartment with inert gas: puts its fire out and kills the crew still inside.
     * Its systems are offline until the gas is cleared by opening the doors.
     */
    floodCompartment: { compartment: CompartmentId };
    /**
     * Shut or open the pressure doors. Opening a vented compartment repressurises it; opening a
     * flooded one clears the gas.
     */
    sealCompartment: { compartment: CompartmentId; sealed: boolean };
  }
}

const isCompartment = (id: unknown): id is CompartmentId =>
  (compartmentIds as readonly unknown[]).includes(id);

/** The parts of the world (or a snapshot of it) that say whether a system is running. */
export interface RunningState {
  readonly power: {
    readonly reactor: { readonly status: string };
    readonly bus: Readonly<Record<BusSystemId, { readonly allocation: number }>>;
  };
  readonly helm?: { readonly driveOnline: boolean };
}

/**
 * Whether a system still runs, so its compartment cannot be vented: the reactor until it is
 * scrammed (or breached); the drive while it is on line with power allocated; any other
 * system while its slider is above zero.
 */
export function isSystemRunning(world: RunningState, system: CompartmentSystemId): boolean {
  if (system === "reactor") {
    const status = world.power.reactor.status;
    return status === "online" || status === "restarting";
  }
  if (system === "drive" && world.helm && !world.helm.driveOnline) return false;
  return world.power.bus[system].allocation > 0;
}

/** Compartments a team walking from `from` passes through to reach `to`; null if no way. */
function hops(world: WorldState, from: CompartmentId, to: CompartmentId): number | null {
  const state = world.damageControl.compartments;
  const passable = (id: CompartmentId): boolean =>
    !state[id].sealed && !state[id].vented && !state[id].flooded;
  if (!passable(to)) return null;
  const distance = new Map<CompartmentId, number>([[from, 0]]);
  const queue: CompartmentId[] = [from];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    const d = distance.get(id) ?? 0;
    if (id === to) return d;
    for (const next of compartments[id].adjacent) {
      if (distance.has(next) || !passable(next)) continue;
      distance.set(next, d + 1);
      queue.push(next);
    }
  }
  return null;
}

/** How fast a team works, 0 to ~1.3: members, DC bus power and air. */
function teamRate(world: WorldState, team: DcTeam): number {
  const power = clamp(world.power.bus.damageControl.delivered / t.dcFullPower, 0, 1.5);
  const powerFactor = t.dcUnpoweredRate + (1 - t.dcUnpoweredRate) * power;
  return (team.members / team.size) * powerFactor * airFactor(world);
}

function loseTeam(ctx: Pick<SystemContext, "emit">, team: DcTeam, where: CompartmentId): void {
  team.members = 0;
  team.status = "lost";
  team.destination = null;
  team.arrivesAt = null;
  ctx.emit({ type: "dcTeamLost", team: team.id, compartment: where });
}

function vent(ctx: SystemContext, id: CompartmentId): void {
  const { world, emit } = ctx;
  const compartment = world.damageControl.compartments[id];
  if (compartment.vented) return;
  const running = compartments[id].systems.filter((system) => isSystemRunning(world, system));
  if (running.length > 0) {
    emit({ type: "ventRefused", compartment: id, running });
    return;
  }
  compartment.vented = true;
  const killed = makeUninhabitable(ctx, id, "vent");
  emit({ type: "compartmentVented", compartment: id, crewKilled: killed });
  if (killed > 0) {
    emit({ type: "crewCasualties", compartment: id, count: killed, cause: "vent", team: null });
  }
  spoilMagazine(ctx, id);
}

/**
 * Seal a compartment that has just been vented or flooded: the crew inside, any DC team working
 * there and any boarders die, teams on their way stop, and the fire goes out. Returns the crew
 * dead.
 */
function makeUninhabitable(ctx: SystemContext, id: CompartmentId, by: "vent" | "flood"): number {
  const { world, emit } = ctx;
  const compartment = world.damageControl.compartments[id];
  let killed = compartment.crew;
  compartment.crew = 0;
  compartment.sealed = true;
  for (const team of world.damageControl.teams) {
    if (team.status === "lost") continue;
    if (team.location === id && team.destination === null) {
      killed += team.members;
      loseTeam(ctx, team, id);
    } else if (team.destination === id) {
      team.destination = null;
      team.arrivesAt = null;
    }
  }
  if (compartment.fire > 0) {
    compartment.fire = 0;
    emit({ type: "fireExtinguished", compartment: id, by });
  }
  killBoarders(ctx, id, compartment.boarders, by);
  return killed;
}

function flood(ctx: SystemContext, id: CompartmentId): void {
  const compartment = ctx.world.damageControl.compartments[id];
  if (compartment.vented || compartment.flooded) return;
  compartment.flooded = true;
  const killed = makeUninhabitable(ctx, id, "flood");
  ctx.emit({ type: "compartmentFlooded", compartment: id, crewKilled: killed });
  if (killed > 0) {
    ctx.emit({ type: "crewCasualties", compartment: id, count: killed, cause: "gas", team: null });
  }
  spoilMagazine(ctx, id);
}

/** Flooding or venting a magazine destroys a share of the stored missiles. */
function spoilMagazine({ world, emit }: SystemContext, id: CompartmentId): void {
  if (!compartments[id].magazine) return;
  const count = spoilMissiles(world, t.magazineSpoilage);
  if (count > 0) emit({ type: "missilesSpoiled", compartment: id, count });
}

/**
 * A boarding pod puts `count` boarders into compartment `id`. Into a vented or flooded one,
 * they die at once.
 */
export function boardCompartment(
  ctx: Pick<SystemContext, "world" | "emit">,
  id: CompartmentId,
  count: number,
): void {
  const compartment = ctx.world.damageControl.compartments[id];
  compartment.boarders += count;
  if (compartment.vented) killBoarders(ctx, id, count, "vent");
  else if (compartment.flooded) killBoarders(ctx, id, count, "flood");
}

function moveTeam(ctx: SystemContext, teamId: DcTeamId, target: CompartmentId): void {
  const { world, emit } = ctx;
  const team = world.damageControl.teams.find((candidate) => candidate.id === teamId);
  if (!team || team.status === "lost") return;
  const from = team.location;
  if (world.damageControl.compartments[from].sealed && from !== target) return;
  if (from === target) {
    team.destination = null;
    team.arrivesAt = null;
    return;
  }
  const distance = hops(world, from, target);
  if (distance === null) return;
  const eta = t.travelBase + t.travelPerHop * distance;
  team.destination = target;
  team.arrivesAt = world.time + eta;
  team.status = "moving";
  emit({ type: "dcTeamDispatched", team: team.id, compartment: target, eta });
}

function updateTeams({ world, emit }: SystemContext): void {
  for (const team of world.damageControl.teams) {
    if (team.status === "lost") continue;
    if (
      team.destination !== null &&
      team.arrivesAt !== null &&
      world.time >= team.arrivesAt - 1e-9
    ) {
      team.location = team.destination;
      team.destination = null;
      team.arrivesAt = null;
      emit({ type: "dcTeamArrived", team: team.id, compartment: team.location });
    }
    const here = world.damageControl.compartments[team.location];
    team.status =
      team.destination !== null
        ? "moving"
        : here.boarders > 0
          ? "repelling"
          : here.fire > 0
            ? "firefighting"
            : here.damage > 0
              ? "repairing"
              : "idle";
  }
}

/** Crew walk out of evacuating compartments, and back into ones no longer evacuating. */
function updateEvacuation({ world, dt, emit }: SystemContext): void {
  for (const id of compartmentIds) {
    const compartment = world.damageControl.compartments[id];
    const leaving = compartment.evacuating;
    const uninhabitable = compartment.vented || compartment.flooded;
    const waiting = leaving ? compartment.crew : uninhabitable ? 0 : compartment.evacuated;
    if (waiting <= 0) {
      compartment.evacuationDebt = 0;
      continue;
    }
    compartment.evacuationDebt += (compartment.crewMax / t.evacuationTime) * dt;
    const moved = Math.min(waiting, Math.floor(compartment.evacuationDebt + 1e-9));
    compartment.evacuationDebt -= moved;
    const sign = leaving ? 1 : -1;
    compartment.crew -= sign * moved;
    compartment.evacuated += sign * moved;
    if (leaving && moved > 0 && compartment.crew === 0) {
      emit({ type: "compartmentEvacuated", compartment: id });
    }
  }
}

function updateAtmosphere({ world, dt }: SystemContext): void {
  const plant = world.damageControl.compartments.lifeSupport;
  const plantFactor = plant.vented ? 0 : (1 - plant.damage) * staffing(plant);
  const sustained = clamp(
    (world.power.bus.lifeSupport.delivered / t.lifeSupportFullPower) * plantFactor,
    0,
    1,
  );
  const crew = world.crew;
  const rate = sustained < crew.atmosphere ? t.atmosphereDecay : t.atmosphereRecovery;
  const step = rate * dt;
  crew.atmosphere = clamp(sustained, crew.atmosphere - step, crew.atmosphere + step);
}

function updateFires(ctx: SystemContext): void {
  const { world, rng, dt, emit } = ctx;
  const state = world.damageControl.compartments;

  const risk = heatRisk(world);
  if (risk > 0 && rng.next() < t.heatFireRate * risk * dt) {
    const candidates = compartmentIds.filter(
      (id) => !state[id].vented && !state[id].flooded && state[id].fire <= 0,
    );
    const id = pick(rng, candidates);
    if (id) ignite(ctx, id, "heat");
  }

  const burning = compartmentIds.filter((id) => state[id].fire > 0);
  for (const id of burning) {
    const compartment = state[id];
    const fire = compartment.fire;

    compartment.damage = Math.min(1, compartment.damage + t.fireDamageRate * fire * dt);
    compartment.casualtyDebt += t.fireCrewKillRate * fire * dt;
    const deaths = Math.min(compartment.crew, Math.floor(compartment.casualtyDebt));
    compartment.casualtyDebt -= Math.floor(compartment.casualtyDebt);
    compartment.crew -= deaths;
    compartment.unreportedCasualties += deaths;

    let suppression = 0;
    for (const team of world.damageControl.teams) {
      if (team.status !== "firefighting" || team.location !== id) continue;
      suppression += t.extinguishRate * teamRate(world, team);
      if (rng.next() < t.teamCasualtyRate * fire * dt) {
        team.members -= 1;
        emit({ type: "crewCasualties", compartment: id, count: 1, cause: "fire", team: team.id });
        if (team.members <= 0) loseTeam(ctx, team, id);
      }
    }

    compartment.fire = Math.min(1, fire + (t.fireGrowth - suppression) * dt);
    if (compartment.fire <= 0) {
      compartment.fire = 0;
      emit({ type: "fireExtinguished", compartment: id, by: "team" });
      continue;
    }

    if (fire >= t.fireSpreadThreshold && !compartment.sealed) {
      if (rng.next() < t.fireSpreadRate * fire * dt) {
        const neighbours = compartments[id].adjacent.filter(
          (next) => !state[next].sealed && !state[next].vented && state[next].fire <= 0,
        );
        const next = pick(rng, neighbours);
        if (next) {
          state[next].fire = t.fireStartIntensity;
          emit({ type: "fireSpread", from: id, compartment: next });
        }
      }
    }
  }

  if (world.time >= world.damageControl.nextCasualtyReport - 1e-9) {
    world.damageControl.nextCasualtyReport = world.time + t.casualtyReportInterval;
    for (const id of compartmentIds) {
      const count = state[id].unreportedCasualties;
      if (count <= 0) continue;
      state[id].unreportedCasualties = 0;
      emit({ type: "crewCasualties", compartment: id, count, cause: "fire", team: null });
    }
  }
}

/** Magazine fires run the cook-off countdown; reaching zero detonates the magazine. */
function updateCookOff({ world, scenario, dt, emit }: SystemContext): void {
  for (const id of compartmentIds) {
    if (!compartments[id].magazine) continue;
    const compartment = world.damageControl.compartments[id];
    if (compartment.fire <= 0) {
      if (compartment.cookOff !== null) {
        compartment.cookOff = null;
        emit({ type: "cookOffStopped", compartment: id });
      }
      continue;
    }
    if (compartment.cookOff === null) {
      // A fire burning from the start is seen on the first tick.
      const seconds = (world.tick === 1 ? scenario.cookOffLeft : undefined) ?? t.cookOffSeconds;
      compartment.cookOff = seconds;
      emit({ type: "cookOffStarted", compartment: id, seconds });
    }
    const before = compartment.cookOff;
    const left = Math.max(0, before - dt);
    compartment.cookOff = left;
    // Float countdown: compare against each callout with the same tolerance on both sides.
    const crossed = (seconds: number): boolean => before > seconds + 1e-9 && left <= seconds + 1e-9;
    for (const seconds of t.cookOffCallouts) {
      if (seconds > 0 && crossed(seconds)) {
        emit({ type: "cookOffCountdown", compartment: id, seconds });
      }
    }
    // In the repair window the ship jumps out first (see `outcome`).
    if (left <= 1e-9 && world.damageControl.detonated === null && !world.repairWindow) {
      compartment.cookOff = 0;
      world.damageControl.detonated = id;
      emit({ type: "magazineDetonated", compartment: id });
    }
  }
}

/** Boarders killed: off the compartment's count, and scored at the intercept rate. */
function killBoarders(
  { world, emit }: Pick<SystemContext, "world" | "emit">,
  id: CompartmentId,
  count: number,
  by: "fighting" | "vent" | "flood",
): void {
  const compartment = world.damageControl.compartments[id];
  const killed = Math.min(count, compartment.boarders);
  if (killed <= 0) return;
  compartment.boarders -= killed;
  world.stats.intercepts += killed;
  if (compartment.boarders === 0) {
    compartment.boarderLossDebt = 0;
    compartment.boarderKillDebt = 0;
    emit({ type: "boardersCleared", compartment: id, by });
  }
}

/**
 * Boarders and the crew and DC teams in their compartment kill each other; boarders wreck its
 * systems as they go, can set the missile magazine alight, and push on through open doors.
 */
function updateBoarders(ctx: SystemContext): void {
  const { world, dt, emit } = ctx;
  // Boarders that push on move after every compartment has acted, so they don't act twice in
  // one tick in a compartment later in the order.
  const moves: BoarderMove[] = [];
  for (const id of compartmentIds) {
    const compartment = world.damageControl.compartments[id];
    const boarders = compartment.boarders;
    if (boarders <= 0) continue;

    compartment.damage = Math.min(1, compartment.damage + t.boarderDamageRate * boarders * dt);

    compartment.boarderKillDebt += t.boarderKillRate * boarders * dt;
    const deaths = Math.min(compartment.crew, Math.floor(compartment.boarderKillDebt));
    compartment.boarderKillDebt -= Math.floor(compartment.boarderKillDebt);
    const defenders = compartment.crew;
    if (deaths > 0) {
      compartment.crew -= deaths;
      emit({
        type: "crewCasualties",
        compartment: id,
        count: deaths,
        cause: "boarders",
        team: null,
      });
    }

    let repel = t.crewRepelRate * defenders;
    for (const team of world.damageControl.teams) {
      if (team.status !== "repelling" || team.location !== id) continue;
      repel += t.teamRepelRate * teamRate(world, team);
      if (ctx.rng.next() < t.teamBoarderCasualtyRate * boarders * dt) {
        team.members -= 1;
        emit({
          type: "crewCasualties",
          compartment: id,
          count: 1,
          cause: "boarders",
          team: team.id,
        });
        if (team.members <= 0) loseTeam(ctx, team, id);
      }
    }
    compartment.boarderLossDebt += repel * dt;
    const losses = Math.floor(compartment.boarderLossDebt);
    compartment.boarderLossDebt -= losses;
    killBoarders(ctx, id, losses, "fighting");

    // Fighting among the missile stock can set it alight.
    if (compartments[id].magazine && compartment.fire <= 0 && compartment.boarders > 0) {
      if (ctx.rng.next() < t.boarderMagazineFireRate * compartment.boarders * dt) {
        ignite(ctx, id, "boarders");
      }
    }

    const move = spreadBoarders(ctx, id);
    if (move) moves.push(move);
  }
  const state = world.damageControl.compartments;
  for (const { from, to, count } of moves) {
    state[from].boarders -= count;
    state[to].boarders += count;
    emit({ type: "boardersSpread", from, compartment: to, count });
  }
}

interface BoarderMove {
  from: CompartmentId;
  to: CompartmentId;
  count: number;
}

/**
 * Now and then half of a compartment's boarders push on into a neighbour, as fire spreads:
 * only through doors that are open on both sides, and never into a vented or flooded room.
 * Returns the move, for `updateBoarders` to make once every compartment has acted; null if
 * they stay.
 */
function spreadBoarders(ctx: SystemContext, id: CompartmentId): BoarderMove | null {
  const { world, rng, dt } = ctx;
  const state = world.damageControl.compartments;
  const compartment = state[id];
  if (compartment.boarders < 2 || compartment.sealed) return null;
  if (rng.next() >= t.boarderSpreadRate * dt) return null;
  const neighbours = compartments[id].adjacent.filter(
    (next) => !state[next].sealed && !state[next].vented && !state[next].flooded,
  );
  const next = pick(rng, neighbours);
  if (!next) return null;
  return { from: id, to: next, count: Math.ceil(compartment.boarders / 2) };
}

function updateRepairs({ world, dt, emit }: SystemContext): void {
  for (const team of world.damageControl.teams) {
    if (team.status !== "repairing") continue;
    const compartment = world.damageControl.compartments[team.location];
    if (compartment.damage <= 0) continue;
    compartment.damage -= t.repairRate * teamRate(world, team) * dt;
    if (compartment.damage <= 0) {
      compartment.damage = 0;
      emit({ type: "compartmentRepaired", compartment: compartment.id });
    }
  }
}

/**
 * Compartments, fire, crew, DC teams and life support. Ticks after `heat` and before the
 * systems it degrades: they read `systemPerformance` (sensors get it as `sensors.damage`).
 */
export const damageControl: System = {
  id: "damageControl",
  runsInRepairWindow: true,

  init(world, scenario) {
    const state = {} as Record<CompartmentId, CompartmentState>;
    for (const id of compartmentIds) {
      const crewMax = compartments[id].crew;
      const carried = scenario.startingCompartments?.[id];
      const sensorDamage = id === "sensors" ? (scenario.sensorDamage ?? 0) : 0;
      state[id] = {
        id,
        crew: Math.round(clamp(carried?.crew ?? crewMax, 0, crewMax)),
        crewMax,
        damage: clamp(Math.max(carried?.damage ?? 0, sensorDamage), 0, 1),
        fire: clamp(scenario.startingFires?.[id] ?? 0, 0, 1),
        vented: false,
        flooded: false,
        sealed: false,
        performance: 1,
        evacuated: 0,
        evacuating: false,
        cookOff: null,
        evacuationDebt: 0,
        unreportedCasualties: 0,
        casualtyDebt: 0,
        boarders: Math.max(0, Math.round(scenario.startingBoarders?.[id] ?? 0)),
        boarderLossDebt: 0,
        boarderKillDebt: 0,
      };
    }
    const teams = dcTeamIds.map((id): DcTeam => {
      const members = Math.round(
        clamp(scenario.startingDcTeams?.[id] ?? t.teamSize, 0, t.teamSize),
      );
      return {
        id,
        members,
        size: t.teamSize,
        location: dcTeamStations[id],
        destination: null,
        arrivesAt: null,
        status: members > 0 ? "idle" : "lost",
      };
    });
    world.damageControl = {
      compartments: state,
      teams,
      performance: Object.fromEntries(busSystemIds.map((id) => [id, 1])) as Record<
        BusSystemId,
        number
      >,
      nextCasualtyReport: t.casualtyReportInterval,
      detonated: null,
    };
    const max =
      compartmentIds.reduce((sum, id) => sum + compartments[id].crew, 0) +
      teams.length * t.teamSize;
    const total =
      compartmentIds.reduce((sum, id) => sum + state[id].crew, 0) +
      teams.reduce((sum, team) => sum + team.members, 0);
    world.crew = { total, max, atmosphere: 1, effectiveness: total / max };
  },

  command(command, ctx) {
    const state = ctx.world.damageControl.compartments;
    switch (command.type) {
      case "moveDcTeam":
        if (isCompartment(command.compartment)) moveTeam(ctx, command.team, command.compartment);
        break;
      case "evacuateCompartment":
        if (isCompartment(command.compartment)) {
          state[command.compartment].evacuating = command.evacuate;
        }
        break;
      case "ventCompartment":
        if (isCompartment(command.compartment)) vent(ctx, command.compartment);
        break;
      case "floodCompartment":
        if (isCompartment(command.compartment)) flood(ctx, command.compartment);
        break;
      case "sealCompartment": {
        if (!isCompartment(command.compartment)) break;
        const compartment = state[command.compartment];
        if (compartment.sealed === command.sealed) break;
        compartment.sealed = command.sealed;
        if (!command.sealed) {
          compartment.vented = false;
          compartment.flooded = false;
        }
        ctx.emit({
          type: "compartmentSealed",
          compartment: command.compartment,
          sealed: command.sealed,
        });
        break;
      }
      default:
        break;
    }
  },

  tick(ctx) {
    updateTeams(ctx);
    updateEvacuation(ctx);
    updateAtmosphere(ctx);
    updateFires(ctx);
    updateBoarders(ctx);
    updateCookOff(ctx);
    updateRepairs(ctx);
    applyPerformance(ctx.world);
  },
};
