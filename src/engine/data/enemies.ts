/** Enemy types as data. Add a type by adding an entry; tune numbers here, not in rules. */
export interface EnemyType {
  name: string;
  /** Short upper-case label for the tactical plot. */
  plotLabel: string;
  /** Plot glyph the UI draws for this type. */
  glyph: "drone";
  /** Metres per second. */
  speed: number;
  /** The range at which it stops closing, metres. */
  standoffRange: number;
  /** Default half-width of a wave's spawn fan, degrees. */
  spawnSpread: number;
  /** Fractional jitter on a wave's spawn range (0.1 = ±10 %). */
  rangeJitter: number;
}

export const enemyTypes = {
  hornet: {
    name: "Hornet drone",
    plotLabel: "HORNET",
    glyph: "drone",
    speed: 300,
    standoffRange: 1_500,
    spawnSpread: 6,
    rangeJitter: 0.05,
  },
} satisfies Record<string, EnemyType>;

export type EnemyTypeId = keyof typeof enemyTypes;
