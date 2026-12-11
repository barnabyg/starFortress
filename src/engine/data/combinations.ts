import type { EnemyTypeId } from "./enemies.ts";

/** One group of enemies in a combination, placed relative to the combination's bearing. */
export interface CombinationPart {
  enemy: EnemyTypeId;
  count: number;
  /** Degrees added to the bearing the director draws for the combination. */
  bearingOffset: number;
  /** Distance from the ship, metres; the enemy type's spawn range if absent. */
  range?: number;
}

/**
 * A combination rule: threats the threat director sends together, in one wave, so their
 * overlap makes a dilemma rather than just more to shoot (design doc §7). An engagement's
 * director spec lists the rules it allows; each is used at most once per engagement.
 */
export interface CombinationRule {
  name: string;
  /** Threat-budget points it costs the director. */
  cost: number;
  /** The first pacing phase (0-based) in which the director may use it. */
  earliestPhase: number;
  parts: readonly CombinationPart[];
}

export const combinationRules = {
  /**
   * A cruiser burning one shield arc while a missile salvo comes in on the opposite one. The
   * cruiser arrives just outside its beam range, so the two hit at about the same time.
   */
  cruiserCrossfire: {
    name: "Cruiser crossfire",
    cost: 23,
    earliestPhase: 1,
    parts: [
      { enemy: "cruiser", count: 1, bearingOffset: 0, range: 27_000 },
      { enemy: "missile", count: 8, bearingOffset: 180 },
    ],
  },
  /**
   * A jammer, then a missile salvo: the jammer arrives already inside its jamming range, so PD
   * is thrown off and the plot fills with phantoms just as the salvo comes in beside it.
   */
  jammerSalvo: {
    name: "Jammer and salvo",
    cost: 18,
    earliestPhase: 1,
    parts: [
      { enemy: "jammer", count: 1, bearingOffset: 0, range: 27_000 },
      { enemy: "missile", count: 8, bearingOffset: 20 },
    ],
  },
} as const satisfies Record<string, CombinationRule>;

export type CombinationRuleId = keyof typeof combinationRules;
