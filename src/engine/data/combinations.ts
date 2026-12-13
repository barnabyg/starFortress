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
  /**
   * Allowed only while a compartment burns, and sent on the bearing facing one: the centre of
   * the arc whose boarding point is burning or, failing that, an arc a burning compartment is
   * exposed to. The director's draw for the bearing picks between such arcs.
   */
  facesFire?: true;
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
  /**
   * Boarding tenders running in on the arc facing a fire, while the fire burns: DC teams have to
   * choose between the fire and the boarders it lets in beside it. They start close, so there is
   * less time to kill them before they dock.
   */
  boardingDuringFire: {
    name: "Boarding during a fire",
    cost: 24,
    earliestPhase: 2,
    facesFire: true,
    parts: [{ enemy: "tender", count: 2, bearingOffset: 0, range: 10_000 }],
  },
  /**
   * A carrier jumping in just outside lance range with two destroyers already on their attack
   * runs as her screen: turning the bow to lance her opens a flank to their torpedoes, and every
   * minute spent on the screen is another launch of fighters.
   */
  screenedCarrier: {
    name: "Screened carrier",
    cost: 70,
    earliestPhase: 1,
    parts: [
      { enemy: "carrier", count: 1, bearingOffset: 0, range: 31_000 },
      // Ahead of her, already inside their run range.
      { enemy: "destroyer", count: 2, bearingOffset: 15, range: 22_000 },
    ],
  },
} as const satisfies Record<string, CombinationRule>;

export type CombinationRuleId = keyof typeof combinationRules;
