/**
 * How an enemy hurts the ship.
 * - `gun`: fires every `interval` seconds while inside `range` (drones, later frigates' guns).
 * - `impact`: hits once on reaching the hull and is used up (missiles, torpedoes).
 * - `salvo`: launches `count` munitions every `interval` seconds while inside `range`
 *   (frigates). The munitions are new contacts that fly and strike on their own.
 * - `beam`: while inside `range`, continuously soaks `drain` PU from the generator of the
 *   shield arc facing it, and hits that arc for `damage` every `interval` seconds (cruisers).
 */
export type EnemyAttack =
  | { kind: "gun"; damage: number; interval: number; range: number; damageType?: DamageType }
  | { kind: "impact"; damage: number; damageType?: DamageType }
  | {
      kind: "salvo";
      munition: "missile";
      count: number;
      interval: number;
      range: number;
      damageType?: DamageType;
    }
  | {
      kind: "beam";
      damage: number;
      interval: number;
      range: number;
      /** Shield generator power the beam soaks from the arc it strikes, PU. */
      drain: number;
      damageType?: DamageType;
    };

/**
 * How shields treat a hit: `energy` is stopped outright by a strong arc, `missile` warheads are
 * blunted, `kinetic` rounds partly bleed through to the hull. Defaults: gun -> kinetic,
 * impact -> missile (see `damageTypeOf`).
 */
export type DamageType = "energy" | "kinetic" | "missile";

/** Coarse size class: all the player learns about a contact before it is identified. */
export type SizeClass = "small" | "medium" | "large" | "capital";

/** Enemy types as data. Add a type by adding an entry; tune numbers here, not in rules. */
export interface EnemyType {
  name: string;
  /** Sensor signature class: sets detection range and identification speed. Default medium. */
  sizeClass?: SizeClass;
  /** Short upper-case label for the tactical plot. */
  plotLabel: string;
  /** Plot glyph the UI draws for this type. */
  glyph: "drone" | "missile" | "frigate" | "cruiser";
  /**
   * `craft` are ships and drones (killed -> `shipDestroyed`); `munition` are missiles and
   * the like (killed -> `munitionIntercepted`, launched -> `munitionLaunched`).
   */
  category: "craft" | "munition";
  /** Damage it takes to destroy one, in weapon damage units. */
  hull: number;
  attack: EnemyAttack;
  /** Metres per second. */
  speed: number;
  /** The range at which it stops closing, metres. 0 flies into the hull. */
  standoffRange: number;
  /** Default half-width of a wave's spawn fan, degrees. */
  spawnSpread: number;
  /** Fractional jitter on a wave's spawn range (0.1 = ±10 %). */
  rangeJitter: number;
}

export const enemyTypes = {
  hornet: {
    name: "Hornet drone",
    sizeClass: "small",
    plotLabel: "HORNET",
    glyph: "drone",
    category: "craft",
    hull: 2,
    attack: { kind: "gun", damage: 1, interval: 2, range: 2_000 },
    speed: 300,
    standoffRange: 1_500,
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
  missile: {
    name: "Missile",
    sizeClass: "small",
    plotLabel: "SALVO",
    glyph: "missile",
    category: "munition",
    hull: 1,
    attack: { kind: "impact", damage: 8 },
    speed: 1_500,
    standoffRange: 0,
    spawnSpread: 3,
    rangeJitter: 0.03,
  },
  frigate: {
    name: "Frigate",
    plotLabel: "FRIGATE",
    glyph: "frigate",
    sizeClass: "medium",
    category: "craft",
    hull: 10,
    attack: { kind: "salvo", munition: "missile", count: 4, interval: 20, range: 30_000 },
    speed: 150,
    standoffRange: 18_000,
    spawnSpread: 10,
    rangeJitter: 0.05,
  },
  cruiser: {
    name: "Cruiser",
    plotLabel: "CRUISER",
    glyph: "cruiser",
    sizeClass: "large",
    category: "craft",
    hull: 25,
    attack: {
      kind: "beam",
      damage: 2,
      interval: 1,
      range: 25_000,
      drain: 12,
      damageType: "energy",
    },
    speed: 120,
    standoffRange: 15_000,
    spawnSpread: 8,
    rangeJitter: 0.05,
  },
} satisfies Record<string, EnemyType>;

export type EnemyTypeId = keyof typeof enemyTypes;

/** The damage type of an enemy type's attack, applying the per-kind default. */
export function damageTypeOf(kind: EnemyTypeId): DamageType {
  const attack: EnemyAttack = enemyTypes[kind].attack;
  return attack.damageType ?? (attack.kind === "gun" ? "kinetic" : "missile");
}
