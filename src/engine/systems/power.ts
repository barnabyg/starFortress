import type { WorldState } from "../model.ts";
import type { System, SystemContext } from "../system.ts";
import { powerTuning } from "../tuning/power.ts";

/**
 * Every consumer on the bus, in slider order. Systems that other tickets build read their
 * power from `world.power.bus[id]`.
 */
export const busSystemIds = [
  "shieldBow",
  "shieldStarboard",
  "shieldPort",
  "shieldStern",
  "pd",
  "rail",
  "launchers",
  "lance",
  "drive",
  "sensors",
  "lifeSupport",
  "damageControl",
  "ftl",
] as const;
export type BusSystemId = (typeof busSystemIds)[number];

export type ReactorMode = "standby" | "nominal" | "overdrive";
/** `restarting` counts down to `restartAt`; `breached` is permanent. */
export type ReactorStatus = "online" | "scrammed" | "restarting" | "breached";

export interface ReactorState {
  /** Selected mode; while scrammed, the mode the reactor restarts into. */
  mode: ReactorMode;
  status: ReactorStatus;
  /** PU currently produced. */
  output: number;
  /** Simulation time the restart completes, while restarting. */
  restartAt: number | null;
  /** 0 to 1. At 1 the containment breaches. */
  containmentStress: number;
  /** True once a containment warning has been given and not yet re-armed. */
  warningGiven: boolean;
}

export interface BusLine {
  /** PU the player allocated with the slider: the most this system may draw. */
  allocation: number;
  /**
   * PU the system itself asks for, or null for its whole allocation. A system that needs
   * less than its slider (the drive at low thrust, or off line) sets this with `requestPower`.
   */
  request: number | null;
  /** PU actually delivered this tick; 0 when shed in a brown-out. */
  delivered: number;
  /** False while shed in a brown-out. */
  powered: boolean;
}

export interface Store {
  /** PU·s held. */
  charge: number;
  capacity: number;
}

export interface PowerState {
  reactor: ReactorState;
  battery: Store;
  /** Lance capacitors, charged by power delivered to the lance. */
  capacitor: Store;
  bus: Record<BusSystemId, BusLine>;
  /** Brown-out priority, most important first; systems are shed from the end. */
  priority: BusSystemId[];
  /** Sum of what each line draws (its allocation, or less if it asks for less), PU. */
  demand: number;
  /** Battery charge rate this tick, PU/s: positive charging, negative draining. */
  batteryFlow: number;
  brownOut: boolean;
}

declare module "../model.ts" {
  interface WorldState {
    power: PowerState;
  }
  interface Scenario {
    /** Reactor mode at the start of the engagement; defaults to nominal. */
    reactorMode?: ReactorMode;
  }
  interface DomainEventMap {
    reactorScrammed: NoPayload;
    reactorRestarted: { mode: ReactorMode };
    containmentWarning: { stress: number };
    containmentFault: { stress: number };
    containmentBreached: NoPayload;
    /** `systems` are the systems shed, first shed first. */
    brownOutStarted: { systems: BusSystemId[] };
    brownOutEnded: NoPayload;
  }
  interface PlayerCommandMap {
    setReactorMode: { mode: ReactorMode };
    /** Emergency shutdown: output to zero until restarted with setReactorMode. */
    scram: NoPayload;
    setBusAllocation: { system: BusSystemId; power: number };
    /** A full ordering of every bus system, most important first. */
    setBrownOutPriority: { order: BusSystemId[] };
  }
}

const defaultAllocation: Record<BusSystemId, number> = {
  shieldBow: 10,
  shieldStarboard: 10,
  shieldPort: 10,
  shieldStern: 10,
  pd: 15,
  rail: 6,
  launchers: 3,
  lance: 0,
  drive: 8,
  sensors: 8,
  lifeSupport: 8,
  damageControl: 5,
  // Draws nothing until the FTL drive spools; the slider caps the spool's draw.
  ftl: powerTuning.maxAllocation,
};

const defaultPriority: BusSystemId[] = [
  "lifeSupport",
  "pd",
  "shieldBow",
  "shieldStarboard",
  "shieldPort",
  "shieldStern",
  "sensors",
  "damageControl",
  "rail",
  "launchers",
  "lance",
  "drive",
  "ftl",
];

const isBusSystem = (id: unknown): id is BusSystemId =>
  (busSystemIds as readonly unknown[]).includes(id);

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** PU a bus line draws: its allocation, or less when the system asks for less. */
export const drawOf = (line: BusLine): number =>
  line.request === null ? line.allocation : Math.min(line.allocation, line.request);

/**
 * A consumer asks the bus for `pu` (it never gets more than its slider allows); null asks for
 * the whole allocation. Takes effect on the next power tick.
 */
export function requestPower(world: WorldState, id: BusSystemId, pu: number | null): void {
  const power = world.power;
  const line = power.bus[id];
  const before = drawOf(line);
  line.request = pu === null ? null : Math.max(0, pu);
  power.demand += drawOf(line) - before;
}

function tickReactor({ world, rng, dt, emit }: SystemContext): void {
  const reactor = world.power.reactor;
  const t = powerTuning;

  if (reactor.status === "restarting" && reactor.restartAt !== null) {
    if (world.time >= reactor.restartAt - 1e-9) {
      reactor.status = "online";
      reactor.restartAt = null;
      emit({ type: "reactorRestarted", mode: reactor.mode });
    }
  }

  const online = reactor.status === "online";
  const target = online ? t.modeOutput[reactor.mode] : 0;
  const step = t.outputRampRate * dt;
  reactor.output = online ? clamp(target, reactor.output - step, reactor.output + step) : 0;

  const rate = t.stressRate[online ? reactor.mode : "offline"];
  reactor.containmentStress = clamp(reactor.containmentStress + rate * dt, 0, 1);

  const excess = reactor.containmentStress - t.stressThreshold;
  if (online && excess > 0 && rng.next() < excess * t.faultChancePerStress * dt) {
    reactor.containmentStress = Math.min(1, reactor.containmentStress + t.faultStressSpike);
    emit({ type: "containmentFault", stress: reactor.containmentStress });
  }

  if (!reactor.warningGiven && reactor.containmentStress >= t.stressThreshold) {
    reactor.warningGiven = true;
    emit({ type: "containmentWarning", stress: reactor.containmentStress });
  } else if (reactor.containmentStress < t.stressThreshold - t.warningHysteresis) {
    reactor.warningGiven = false;
  }

  if (reactor.status !== "breached" && reactor.containmentStress >= 1) {
    reactor.status = "breached";
    reactor.output = 0;
    reactor.restartAt = null;
    emit({ type: "containmentBreached" });
  }
}

function tickBus({ world, dt, emit }: SystemContext): void {
  const power = world.power;
  const { battery, bus } = power;
  const output = power.reactor.output;
  const demand = busSystemIds.reduce((sum, id) => sum + drawOf(bus[id]), 0);
  power.demand = demand;

  const restoreLevel = powerTuning.brownOutRestoreFraction * battery.capacity;
  if (power.brownOut && (demand <= output || battery.charge >= restoreLevel)) {
    power.brownOut = false;
    emit({ type: "brownOutEnded" });
  }

  const charge = (surplus: number): number => {
    const flow = Math.min(surplus, powerTuning.batteryChargeRate);
    battery.charge = Math.min(battery.capacity, battery.charge + flow * dt);
    return flow;
  };

  const shed: BusSystemId[] = [];
  let startingBrownOut = false;
  if (!power.brownOut) {
    const deficit = demand - output;
    if (deficit <= 0) {
      power.batteryFlow = charge(-deficit);
    } else if (battery.charge >= deficit * dt) {
      battery.charge -= deficit * dt;
      power.batteryFlow = -deficit;
    } else {
      battery.charge = 0;
      power.brownOut = true;
      startingBrownOut = true;
    }
  }

  if (power.brownOut) {
    let load = demand;
    for (const id of [...power.priority].reverse()) {
      if (load <= output) break;
      const draw = drawOf(bus[id]);
      if (draw <= 0) continue;
      shed.push(id);
      load -= draw;
    }
    power.batteryFlow = charge(output - load);
    if (startingBrownOut) emit({ type: "brownOutStarted", systems: [...shed] });
  }

  for (const id of busSystemIds) {
    const line = bus[id];
    line.powered = !shed.includes(id);
    line.delivered = line.powered ? drawOf(line) : 0;
  }

  const capacitor = power.capacitor;
  capacitor.charge = Math.min(capacitor.capacity, capacitor.charge + bus.lance.delivered * dt);
}

/** Reactor, battery, lance capacitors, bus allocation and brown-out. Ticks first. */
export const power: System = {
  id: "power",
  runsInRepairWindow: true,

  init(world, scenario) {
    const mode = scenario.reactorMode ?? "nominal";
    const bus = {} as Record<BusSystemId, BusLine>;
    for (const id of busSystemIds) {
      const allocation = defaultAllocation[id];
      bus[id] = { allocation, request: null, delivered: allocation, powered: true };
    }
    world.power = {
      reactor: {
        mode,
        status: "online",
        output: powerTuning.modeOutput[mode],
        restartAt: null,
        containmentStress: 0,
        warningGiven: false,
      },
      battery: { charge: powerTuning.batteryCapacity, capacity: powerTuning.batteryCapacity },
      capacitor: { charge: 0, capacity: powerTuning.capacitorCapacity },
      bus,
      priority: [...defaultPriority],
      demand: busSystemIds.reduce((sum, id) => sum + drawOf(bus[id]), 0),
      batteryFlow: 0,
      brownOut: false,
    };
  },

  command(command, { world, emit }) {
    const power = world.power;
    const reactor = power.reactor;
    switch (command.type) {
      case "setReactorMode":
        reactor.mode = command.mode;
        if (reactor.status === "scrammed") {
          reactor.status = "restarting";
          reactor.restartAt = world.time + powerTuning.restartDelay;
        }
        break;
      case "scram":
        if (reactor.status === "breached") break;
        reactor.status = "scrammed";
        reactor.output = 0;
        reactor.restartAt = null;
        emit({ type: "reactorScrammed" });
        break;
      case "setBusAllocation":
        if (!isBusSystem(command.system) || !Number.isFinite(command.power)) break;
        power.bus[command.system].allocation = clamp(command.power, 0, powerTuning.maxAllocation);
        break;
      case "setBrownOutPriority": {
        const order = command.order;
        const complete =
          order.length === busSystemIds.length &&
          new Set(order).size === order.length &&
          order.every(isBusSystem);
        if (complete) power.priority = [...order];
        break;
      }
      default:
        break;
    }
  },

  tick(ctx) {
    tickReactor(ctx);
    tickBus(ctx);
  },
};
