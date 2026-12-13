/**
 * How an enemy hurts the ship.
 * - `gun`: fires every `interval` seconds while inside `range` (drones, later frigates' guns).
 * - `impact`: hits once on reaching the hull and is used up (missiles, torpedoes).
 * - `salvo`: launches `count` munitions every `interval` seconds while inside `range`
 *   (frigates' missiles, destroyers' torpedoes). The munitions are new contacts that fly and
 *   strike on their own.
 * - `beam`: while inside `range`, continuously soaks `drain` PU from the generator of the
 *   shield arc facing it, and hits that arc for `damage` every `interval` seconds (cruisers).
 */
export type EnemyAttack =
  | { kind: "gun"; damage: number; interval: number; range: number; damageType?: DamageType }
  | { kind: "impact"; damage: number; damageType?: DamageType }
  | {
      kind: "salvo";
      munition: "missile" | "torpedo";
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
 * blunted, `kinetic` rounds partly bleed through to the hull, `torpedo` warheads pierce shields
 * most of all. Defaults: gun -> kinetic, impact -> missile (see `damageTypeOf`).
 */
export type DamageType = "energy" | "kinetic" | "missile" | "torpedo";

/**
 * Threat tier, as in the design doc's enemy roster (§6). Rules about "how big a deal" an enemy
 * is use the tier (`isCapitalShip`, `isMajorWarship`), never a list of kinds.
 */
export type ThreatTier = "swarm" | "munition" | "light" | "medium" | "heavy" | "boss";

/** Coarse size class: all the player learns about a contact before it is identified. */
export type SizeClass = "small" | "medium" | "large" | "capital";

/**
 * A capital ship's main gun: telegraphed by a visible charge of `chargeTime` seconds, then one
 * heavy shot on the arc facing it at that moment. Damage type and evasion follow the type's
 * `attack` (a battleship's guns are kinetic, so the main gun is too).
 */
export interface MainGun {
  /** Seconds the charge is visible before the shot. */
  chargeTime: number;
  /** Seconds from one shot to the start of the next charge. */
  cooldown: number;
  /** Seconds in range before the first charge starts. */
  firstChargeDelay: number;
  damage: number;
  /** The charge only starts inside this range, metres. */
  range: number;
}

/**
 * How an enemy manoeuvres. Every type closes on the ship to its `standoffRange`; the
 * behaviour adds what it does once it is engaging (inside its attack range) or hit.
 * - `approachAndHold`: closes and holds still (missiles, battleships).
 * - `orbit`: circles the ship at `speed` m/s while engaging (drones), so PD on every quadrant
 *   gets work.
 * - `flankWeakestArc`: while engaging, swings round the ship at `turnRate` degrees per second
 *   towards the centre of the ship's weakest shield arc (cruisers).
 * - `fallBackWhenHit`: when hit, backs off `distance` metres (but no further than that past its
 *   standoff range), then closes again to its standoff range (frigates).
 * - `attackRun`: once inside `runRange`, makes a run straight in towards its standoff range;
 *   when it has launched (see `attack`), breaks off, swinging round the ship at `turnRate`
 *   degrees per second as it opens back out to `runRange`, then starts the next run from
 *   there (destroyers). Each run starting is an `attackRunStarted` event.
 * - `dock`: closes straight in to its standoff range (contact range) on whichever arc it comes
 *   in on and attaches a boarding pod there, putting its `boarders` aboard (boarding tenders).
 *   It is spent on docking. Coming inside `approachCallRange` starts its docking approach, a
 *   `dockingApproach` event.
 */
export type MovementBehaviour =
  | { kind: "approachAndHold" }
  | { kind: "orbit"; speed: number }
  | { kind: "flankWeakestArc"; turnRate: number }
  | { kind: "fallBackWhenHit"; distance: number }
  | { kind: "attackRun"; runRange: number; turnRate: number }
  | { kind: "dock"; approachCallRange: number };

/**
 * Electronic warfare: what an enemy does to our sensors and PD while we are inside `range` of
 * it. The strongest jammer in range sets each effect; active sensors cut every effect by
 * `sensorTuning.mode.active.jamming`.
 */
export interface Jamming {
  /** Metres from the ship within which it jams. */
  range: number;
  /** Seconds between phantom contacts it puts on the plot, near the bearings of real ones. */
  phantomInterval: number;
  /** Most phantoms on the plot at once from jamming. */
  maxPhantoms: number;
  /** Fraction of PD effectiveness lost (0.3 = PD at 70 %). */
  pdPenalty: number;
  /** Fraction of identification speed lost (0.5 = contacts take twice as long). */
  identifyPenalty: number;
}

/** Craft a carrier can launch (see `Launch`). */
export type LaunchedCraft = "fighter";

/**
 * A carrier's launch ability: from `firstLaunchDelay` seconds after it arrives, it launches
 * `count` of `craft` every `interval` seconds, from its own position, until it has launched
 * `capacity` in all (no limit if absent) or is destroyed. Launched craft are part of the
 * carrier's cost, not paid for again out of the threat budget.
 */
export interface Launch {
  craft: LaunchedCraft;
  count: number;
  interval: number;
  firstLaunchDelay: number;
  capacity?: number;
  /** How far from the carrier launched craft appear, metres. */
  spread: number;
}

/** Enemy types as data. Add a type by adding an entry; tune numbers here, not in rules. */
export interface EnemyType {
  name: string;
  tier: ThreatTier;
  /** Sensor signature class: sets detection range and identification speed. Default medium. */
  sizeClass?: SizeClass;
  /** Short upper-case label for the tactical plot. */
  plotLabel: string;
  /** Plot glyph the UI draws for this type. */
  glyph:
    | "drone"
    | "missile"
    | "torpedo"
    | "frigate"
    | "destroyer"
    | "cruiser"
    | "jammer"
    | "battleship"
    | "fighter"
    | "carrier"
    | "tender";
  /**
   * `craft` are ships and drones (killed -> `shipDestroyed`); `munition` are missiles and
   * the like (killed -> `munitionIntercepted`, launched -> `munitionLaunched`).
   */
  category: "craft" | "munition";
  /**
   * Munitions only: Tactical calls each launch of it (torpedoes, which pierce shields). Others
   * are called only once sensors identify them.
   */
  launchCalled?: boolean;
  /** Damage it takes to destroy one, in weapon damage units. */
  hull: number;
  attack: EnemyAttack;
  /** Jammers only: jams our sensors and PD while we are in its range. */
  jamming?: Jamming;
  /** Capital ships only: a telegraphed main gun on top of `attack`. */
  mainGun?: MainGun;
  /** Carriers only: launches craft from its own position (see `Launch`). */
  launch?: Launch;
  /** Boarding tenders only: boarders its pod puts aboard when it docks (`dock` movement). */
  boarders?: number;
  /** `jump`: arrives out of FTL with a grav wake (a `jumpArrived` event), not from the dark. */
  arrival?: "jump";
  /** Metres per second. */
  speed: number;
  /** The range at which it stops closing, metres. 0 flies into the hull. */
  standoffRange: number;
  /** Threat-budget points one costs the threat director; a launcher's own munitions are included. */
  cost: number;
  /** Distance from the ship at which the threat director releases its waves, metres. */
  spawnRange: number;
  movement: MovementBehaviour;
  /** Default half-width of a wave's spawn fan, degrees. */
  spawnSpread: number;
  /** Fractional jitter on a wave's spawn range (0.1 = ±10 %). */
  rangeJitter: number;
}

export const enemyTypes = {
  hornet: {
    tier: "swarm",
    name: "Hornet drone",
    sizeClass: "small",
    plotLabel: "HORNET",
    glyph: "drone",
    category: "craft",
    hull: 2,
    // Outranges PD a little, so every drone gets a shot or two in before PD can reach it.
    attack: { kind: "gun", damage: 1.85, interval: 2, range: 3_000 },
    speed: 300,
    standoffRange: 2_000,
    cost: 1,
    spawnRange: 42_000,
    movement: { kind: "orbit", speed: 250 },
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
  missile: {
    tier: "munition",
    name: "Missile",
    sizeClass: "small",
    plotLabel: "SALVO",
    glyph: "missile",
    category: "munition",
    hull: 1.75,
    attack: { kind: "impact", damage: 4 },
    speed: 1_500,
    standoffRange: 0,
    cost: 1,
    spawnRange: 38_000,
    movement: { kind: "approachAndHold" },
    spawnSpread: 3,
    rangeJitter: 0.03,
  },
  torpedo: {
    tier: "munition",
    name: "Torpedo",
    sizeClass: "small",
    plotLabel: "TORPEDO",
    glyph: "torpedo",
    category: "munition",
    launchCalled: true,
    // Slower and tougher than a missile: PD has longer to work on it, and needs it.
    hull: 2.5,
    attack: { kind: "impact", damage: 6, damageType: "torpedo" },
    speed: 700,
    standoffRange: 0,
    movement: { kind: "approachAndHold" },
    cost: 2,
    spawnRange: 38_000,
    spawnSpread: 3,
    rangeJitter: 0.03,
  },
  frigate: {
    tier: "light",
    name: "Frigate",
    plotLabel: "FRIGATE",
    glyph: "frigate",
    sizeClass: "medium",
    category: "craft",
    hull: 15,
    attack: { kind: "salvo", munition: "missile", count: 4, interval: 20, range: 30_000 },
    speed: 150,
    standoffRange: 18_000,
    cost: 8,
    spawnRange: 45_000,
    movement: { kind: "fallBackWhenHit", distance: 3_000 },
    spawnSpread: 10,
    rangeJitter: 0.05,
  },
  destroyer: {
    tier: "light",
    name: "Destroyer",
    plotLabel: "DESTROYER",
    glyph: "destroyer",
    sizeClass: "medium",
    category: "craft",
    hull: 12,
    // Launches once a run brings it inside 9 km, then breaks off: the interval outlasts the
    // break-off back out of range, so each run launches one salvo.
    attack: { kind: "salvo", munition: "torpedo", count: 2, interval: 10, range: 9_000 },
    speed: 450,
    standoffRange: 6_000,
    movement: { kind: "attackRun", runRange: 24_000, turnRate: 1.5 },
    cost: 10,
    spawnRange: 45_000,
    spawnSpread: 8,
    rangeJitter: 0.05,
  },
  cruiser: {
    tier: "medium",
    name: "Cruiser",
    plotLabel: "CRUISER",
    glyph: "cruiser",
    sizeClass: "large",
    category: "craft",
    hull: 48,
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
    cost: 15,
    spawnRange: 42_000,
    movement: { kind: "flankWeakestArc", turnRate: 1 },
    spawnSpread: 8,
    rangeJitter: 0.05,
  },
  jammer: {
    tier: "medium",
    name: "Jammer",
    plotLabel: "JAMMER",
    glyph: "jammer",
    sizeClass: "medium",
    category: "craft",
    hull: 15,
    // A light self-defence gun: its real threat is the jamming.
    attack: { kind: "gun", damage: 1, interval: 4, range: 18_000, damageType: "energy" },
    jamming: {
      range: 30_000,
      phantomInterval: 3,
      maxPhantoms: 6,
      pdPenalty: 0.4,
      identifyPenalty: 0.5,
    },
    speed: 140,
    standoffRange: 16_000,
    cost: 10,
    spawnRange: 42_000,
    movement: { kind: "approachAndHold" },
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
  battleship: {
    tier: "heavy",
    name: "Battleship",
    plotLabel: "BATTLESHIP",
    glyph: "battleship",
    sizeClass: "capital",
    category: "craft",
    hull: 95,
    // Heavy kinetic secondary batteries.
    // The lance outranges both batteries: lancing it first is a real counter.
    attack: { kind: "gun", damage: 3, interval: 3, range: 25_000, damageType: "kinetic" },
    mainGun: { chargeTime: 12, cooldown: 35, firstChargeDelay: 5, damage: 30, range: 28_000 },
    arrival: "jump",
    speed: 60,
    standoffRange: 20_000,
    cost: 40,
    spawnRange: 36_000,
    movement: { kind: "approachAndHold" },
    spawnSpread: 4,
    rangeJitter: 0.03,
  },
  fighter: {
    tier: "swarm",
    name: "Fighter",
    sizeClass: "small",
    plotLabel: "FIGHTER",
    glyph: "fighter",
    category: "craft",
    // A crewed drone: tougher, faster and harder-hitting than a hornet, still a PD job.
    hull: 3,
    attack: { kind: "gun", damage: 2.2, interval: 2.5, range: 3_500 },
    speed: 380,
    standoffRange: 2_200,
    cost: 2,
    spawnRange: 42_000,
    movement: { kind: "orbit", speed: 300 },
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
  carrier: {
    tier: "heavy",
    name: "Carrier",
    plotLabel: "CARRIER",
    glyph: "carrier",
    sizeClass: "capital",
    category: "craft",
    // Two lance hits (2 x 48) kill her, as with a battleship.
    hull: 90,
    // Light defensive batteries: her real threat is the fighters.
    attack: { kind: "gun", damage: 1.5, interval: 5, range: 27_000, damageType: "kinetic" },
    launch: {
      craft: "fighter",
      count: 4,
      interval: 40,
      firstLaunchDelay: 8,
      capacity: 16,
      spread: 400,
    },
    arrival: "jump",
    speed: 50,
    // Stands off behind every escort (battleships hold at 20 km), inside lance range (30 km).
    standoffRange: 26_000,
    cost: 50,
    spawnRange: 38_000,
    movement: { kind: "approachAndHold" },
    spawnSpread: 4,
    rangeJitter: 0.03,
  },
  tender: {
    tier: "medium",
    name: "Boarding tender",
    plotLabel: "TENDER",
    glyph: "tender",
    sizeClass: "medium",
    category: "craft",
    // Lightly built: killing it on its approach is the clean counter to boarding.
    hull: 14,
    // A light point-defence gun for the last of its approach.
    attack: { kind: "gun", damage: 1, interval: 3, range: 4_000 },
    boarders: 8,
    speed: 320,
    standoffRange: 250,
    movement: { kind: "dock", approachCallRange: 16_000 },
    cost: 12,
    spawnRange: 42_000,
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
} satisfies Record<string, EnemyType>;

export type EnemyTypeId = keyof typeof enemyTypes;

const tierOf = (kind: string): ThreatTier | undefined =>
  (enemyTypes as Readonly<Record<string, EnemyType | undefined>>)[kind]?.tier;

/**
 * A capital ship: heavy tier and up (battleships; later carriers, siege monitors, the
 * dreadnought). Capital ships arrive as set pieces and get the capital-arrival cut-scene.
 */
export function isCapitalShip(kind: string): boolean {
  const tier = tierOf(kind);
  return tier === "heavy" || tier === "boss";
}

/**
 * A major warship: medium tier and up (cruisers and every capital ship). Identifying one is
 * urgent, and destroying one is a major (full-screen) event. Unknown kinds are not.
 */
export function isMajorWarship(kind: string): boolean {
  const tier = tierOf(kind);
  return tier === "medium" || isCapitalShip(kind);
}

/** An enemy type's signature size class (medium unless the type says otherwise). */
export const sizeClassOf = (kind: EnemyTypeId): SizeClass => {
  const type: EnemyType = enemyTypes[kind];
  return type.sizeClass ?? "medium";
};

/** The damage type of an enemy type's attack, applying the per-kind default. */
export function damageTypeOf(kind: EnemyTypeId): DamageType {
  const attack: EnemyAttack = enemyTypes[kind].attack;
  return attack.damageType ?? (attack.kind === "gun" ? "kinetic" : "missile");
}
