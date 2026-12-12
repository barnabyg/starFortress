import { damageTypeOf, type DamageType } from "../data/enemies.ts";
import type { Arc } from "../geometry.ts";
import type { System, SystemContext } from "../system.ts";
import { powerTuning } from "../tuning/power.ts";
import { shieldTuning } from "../tuning/shields.ts";
import { systemPerformance } from "./systemPerformance.ts";
import type { BusSystemId } from "./power.ts";

/** The four arcs, clockwise from the bow; also the order of the 1–4 shortcuts. */
export const arcs = ["bow", "starboard", "stern", "port"] as const satisfies readonly Arc[];

/** The bus line that powers each arc's generator. */
export const arcBusLine: Record<Arc, BusSystemId> = {
  bow: "shieldBow",
  starboard: "shieldStarboard",
  stern: "shieldStern",
  port: "shieldPort",
};

export interface ShieldArc {
  /** Effective strength: 1 is the arc's rating; above 1 only while overloaded. */
  strength: number;
  /** The strength the generator is ramping towards at its current power (0 to 1). */
  target: number;
  /** Simulation time an overload burst ends, while overloaded. */
  overloadUntil: number | null;
  /** Simulation time a burned-out generator comes back, while burned out. */
  burnedOutUntil: number | null;
  /** 0 to 1: each overload adds stress; the chance of burning out when a burst ends. */
  generatorStress: number;
  /** The generator's ramped level without any overload bonus. */
  charge: number;
  /** Generator power soaked by enemy beams this tick, PU (set by `enemyAttacks`). */
  drain: number;
}

export interface ShieldState {
  arcs: Record<Arc, ShieldArc>;
}

declare module "../model.ts" {
  interface WorldState {
    shields: ShieldState;
  }
  interface DomainEventMap {
    shieldOverloaded: { arc: Arc };
    /** The overload burnt the generator out; the arc is down until `until`. */
    shieldBurnedOut: { arc: Arc; until: number };
    shieldRestored: { arc: Arc };
  }
  interface PlayerCommandMap {
    /** Push an arc past its rating for a short burst, risking its generator. */
    overloadShieldArc: { arc: Arc };
    /** Move a step of power from the other three arcs into this one. */
    boostShieldArc: { arc: Arc };
    /** Share the total shield power equally between the arcs. */
    balanceShieldArcs: NoPayload;
  }
}

const isArc = (value: unknown): value is Arc => (arcs as readonly unknown[]).includes(value);

/** Strength an arc's generator settles at with `power` PU delivered. */
const targetFor = (power: number): number =>
  Math.min(1, Math.max(0, power) / shieldTuning.ratedPower);

/** Hull damage left after a hit of `rawDamage` of `type` strikes an arc of `strength`. */
export function shieldedDamage(rawDamage: number, type: DamageType, strength: number): number {
  const stopped = Math.min(1, Math.max(0, strength) * shieldTuning.blockPerStrength[type]);
  return rawDamage * (1 - stopped);
}

function boost({ world }: SystemContext, arc: Arc): void {
  const bus = world.power.bus;
  const line = bus[arcBusLine[arc]];
  let room = powerTuning.maxAllocation - line.allocation;
  for (const other of arcs) {
    if (other === arc || room <= 0) continue;
    const donor = bus[arcBusLine[other]];
    const moved = Math.min(shieldTuning.boostStep, donor.allocation, room);
    donor.allocation -= moved;
    line.allocation += moved;
    room -= moved;
  }
}

/**
 * The allocation each arc gets when the shield power is balanced: the arcs' total shared
 * equally in whole PU, like the sliders, with any remainder going to the first arcs (bow first).
 */
export function balancedShieldAllocation(
  bus: Readonly<Record<BusSystemId, { readonly allocation: number }>>,
): Record<Arc, number> {
  const total = arcs.reduce((sum, arc) => sum + bus[arcBusLine[arc]].allocation, 0);
  const share = Math.floor(total / arcs.length);
  const remainder = total - share * arcs.length;
  const result = {} as Record<Arc, number>;
  arcs.forEach((arc, i) => {
    result[arc] = share + Math.max(0, Math.min(1, remainder - i));
  });
  return result;
}

function balance({ world }: SystemContext): void {
  const bus = world.power.bus;
  const balanced = balancedShieldAllocation(bus);
  for (const arc of arcs) bus[arcBusLine[arc]].allocation = balanced[arc];
}

function overload({ world, emit }: SystemContext, arc: Arc): void {
  const state = world.shields.arcs[arc];
  const powered = world.power.bus[arcBusLine[arc]].delivered > 0;
  if (!powered || state.overloadUntil !== null || state.burnedOutUntil !== null) return;
  state.overloadUntil = world.time + shieldTuning.overloadDuration;
  state.generatorStress = Math.min(1, state.generatorStress + shieldTuning.overloadStress);
  emit({ type: "shieldOverloaded", arc });
}

function tickArc({ world, rng, dt, emit }: SystemContext, arc: Arc): void {
  const state = world.shields.arcs[arc];
  const t = shieldTuning;
  state.generatorStress = Math.max(0, state.generatorStress - t.stressDecayRate * dt);

  if (state.burnedOutUntil !== null) {
    if (world.time + 1e-9 < state.burnedOutUntil) {
      state.target = 0;
      state.charge = 0;
      state.strength = 0;
      return;
    }
    state.burnedOutUntil = null;
    emit({ type: "shieldRestored", arc });
  }

  if (state.overloadUntil !== null && world.time + 1e-9 >= state.overloadUntil) {
    state.overloadUntil = null;
    if (rng.next() < state.generatorStress) {
      state.burnedOutUntil = world.time + t.burnoutDuration;
      state.generatorStress = 0;
      state.target = 0;
      state.charge = 0;
      state.strength = 0;
      emit({ type: "shieldBurnedOut", arc, until: state.burnedOutUntil });
      return;
    }
  }

  // A damaged or short-handed generator room holds a weaker arc; enemy beams soak its power.
  state.target =
    targetFor(world.power.bus[arcBusLine[arc]].delivered - state.drain) *
    systemPerformance(world, arcBusLine[arc]);
  state.charge =
    state.charge < state.target
      ? Math.min(state.target, state.charge + t.rampUpRate * dt)
      : Math.max(state.target, state.charge - t.rampDownRate * dt);
  state.strength = state.charge + (state.overloadUntil !== null ? t.overloadBonus : 0);
}

/**
 * Shield arcs: four generators powered from the bus, ramping towards strength, plus overload
 * and burn-out. Also a hit-resolution stage: ticks between `enemyAttacks` and `hull` and
 * reduces each queued hit by the strength of the arc facing its source.
 */
export const shields: System = {
  id: "shields",

  init(world) {
    const state = {} as Record<Arc, ShieldArc>;
    for (const arc of arcs) {
      const target = targetFor(world.power.bus[arcBusLine[arc]].allocation);
      state[arc] = {
        strength: target,
        target,
        overloadUntil: null,
        burnedOutUntil: null,
        generatorStress: 0,
        charge: target,
        drain: 0,
      };
    }
    world.shields = { arcs: state };
  },

  command(command, ctx) {
    switch (command.type) {
      case "overloadShieldArc":
        if (isArc(command.arc)) overload(ctx, command.arc);
        break;
      case "boostShieldArc":
        if (isArc(command.arc)) boost(ctx, command.arc);
        break;
      case "balanceShieldArcs":
        balance(ctx);
        break;
      default:
        break;
    }
  },

  tick(ctx) {
    for (const arc of arcs) tickArc(ctx, arc);
    for (const hit of ctx.world.pendingHits) {
      const strength = ctx.world.shields.arcs[hit.arc].strength;
      hit.damage = shieldedDamage(hit.damage, damageTypeOf(hit.sourceKind), strength);
    }
  },
};
