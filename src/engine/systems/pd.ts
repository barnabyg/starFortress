import { damageContact } from "../combat.ts";
import { enemyTypes } from "../data/enemies.ts";
import { range } from "../geometry.ts";
import type { Contact, WorldState } from "../model.ts";
import type { System } from "../system.ts";
import { pdTuning } from "../tuning/pd.ts";
import { systemPerformance } from "./systemPerformance.ts";
import { addHeat } from "./heat.ts";

/** How auto PD picks targets. */
export const pdRules = ["missilesFirst", "nearest"] as const;
export type PdRule = (typeof pdRules)[number];

export interface PdMount {
  /** Cluster name as shown to the player, e.g. "PD-1". */
  id: string;
  /** Contact this cluster is firing at this tick, or null when idle. */
  targetId: string | null;
}

export interface PdState {
  rule: PdRule;
  /** Rounds left. */
  ammo: number;
  ammoCapacity: number;
  /** Effectiveness this tick from bus power: 0 unpowered, 1 full, up to `maxBoost`. */
  effectiveness: number;
  mounts: PdMount[];
}

declare module "../model.ts" {
  interface WorldState {
    pd: PdState;
  }
  interface Scenario {
    /** PD rounds at the start; defaults to `pdTuning.ammoCapacity`. */
    pdAmmo?: number;
  }
  interface PlayerCommandMap {
    setPdRule: { rule: PdRule };
  }
}

const isRule = (rule: unknown): rule is PdRule => (pdRules as readonly unknown[]).includes(rule);

/** Target priority: lower sorts first. */
function priority(rule: PdRule, contact: Contact, distance: number): [number, number] {
  const munitionFirst =
    rule === "missilesFirst" && enemyTypes[contact.kind].category === "munition" ? 0 : 1;
  return [munitionFirst, distance];
}

/**
 * PD cannons on automatic. Each tick every cluster picks a target by the rule (spreading over
 * the best targets, doubling up when there are fewer targets than clusters), spends rounds
 * and deals damage scaled by bus power.
 */
export const pd: System = {
  id: "pd",

  init(world, scenario) {
    const ammo = scenario.pdAmmo ?? pdTuning.ammoCapacity;
    world.pd = {
      rule: "missilesFirst",
      ammo,
      ammoCapacity: Math.max(ammo, pdTuning.ammoCapacity),
      effectiveness: 1,
      mounts: Array.from({ length: pdTuning.mounts }, (_, i) => ({
        id: `PD-${String(i + 1)}`,
        targetId: null,
      })),
    };
  },

  command(command, { world }) {
    if (command.type === "setPdRule" && isRule(command.rule)) world.pd.rule = command.rule;
  },

  tick(ctx) {
    const { world, dt } = ctx;
    const state = world.pd;
    const ship = world.ship.position;
    state.effectiveness =
      Math.min(pdTuning.maxBoost, Math.max(0, world.power.bus.pd.delivered / pdTuning.fullPower)) *
      systemPerformance(world, "pd") *
      // Jamming throws PD fire off (read defensively: narrow test engagements may lack it).
      ((world as Partial<WorldState>).jamming?.pdFactor ?? 1);
    for (const mount of state.mounts) mount.targetId = null;
    if (state.effectiveness <= 0 || state.ammo <= 0) return;

    const targets = world.contacts
      .filter((c) => c.detected)
      .map((c) => ({ contact: c, key: priority(state.rule, c, range(c.position, ship)) }))
      .filter(({ key }) => key[1] <= pdTuning.range)
      .sort(
        (a, b) =>
          a.key[0] - b.key[0] || a.key[1] - b.key[1] || (a.contact.id < b.contact.id ? -1 : 1),
      )
      .map(({ contact }) => contact.id);
    if (targets.length === 0) return;

    const damage = new Map<string, number>();
    state.mounts.forEach((mount, i) => {
      const rounds = pdTuning.roundsPerSecond * dt;
      if (state.ammo <= 0) return;
      const fired = Math.min(rounds, state.ammo);
      state.ammo = Math.max(0, state.ammo - fired);
      world.stats.pdRoundsFired += fired;
      addHeat(world, fired * pdTuning.heatPerRound);
      const target = targets[i % targets.length];
      if (target === undefined) return;
      mount.targetId = target;
      const dealt = pdTuning.damagePerSecond * state.effectiveness * dt * (fired / rounds);
      damage.set(target, (damage.get(target) ?? 0) + dealt);
    });
    for (const [target, dealt] of damage) damageContact(ctx, target, dealt, "pd");
  },
};
