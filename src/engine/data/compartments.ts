/**
 * The ship's compartments as data: what each holds, its crew, its neighbours and which
 * shield arcs expose it to enemy fire. See design doc §5.8.
 */
import type { Arc } from "../geometry.ts";
import type { BusSystemId } from "../systems/power.ts";

export const compartmentIds = [
  "bridge",
  "sensors",
  "forwardBattery",
  "magazine",
  "pdForward",
  "shieldGenBow",
  "shieldGenStarboard",
  "shieldGenPort",
  "hangar",
  "crewDeckA",
  "crewDeckB",
  "lifeSupport",
  "reactor",
  "engineering",
  "aftBattery",
  "pdAft",
  "shieldGenStern",
] as const;
export type CompartmentId = (typeof compartmentIds)[number];

/** A system that can sit in a compartment: a bus consumer or the reactor itself. */
export type CompartmentSystemId = BusSystemId | "reactor";

export interface CompartmentSpec {
  label: string;
  /** Systems here. Damage and crew losses here degrade them; venting needs them shut down. */
  systems: readonly CompartmentSystemId[];
  /** Crew stationed here at full complement. */
  crew: number;
  /** Compartments joined by a corridor or bulkhead door: fire spreads and teams walk along these. */
  adjacent: readonly CompartmentId[];
  /** Enemy hits from these arcs can strike here. */
  exposure: readonly Arc[];
  /**
   * How likely a hit on an exposed arc strikes here, relative to the arc's other compartments
   * (default 1): an armoured compartment is struck less often.
   */
  hitWeight?: number;
  /**
   * Holds the launchers' missile stock: a fire here starts a cook-off countdown, and flooding
   * or venting it spoils missiles and takes the launchers offline until it is cleared.
   */
  magazine?: true;
}

export const compartments: Readonly<Record<CompartmentId, CompartmentSpec>> = {
  bridge: {
    label: "Bridge",
    systems: [],
    crew: 30,
    adjacent: ["sensors", "forwardBattery", "pdForward", "magazine"],
    exposure: ["bow", "starboard", "port"],
  },
  sensors: {
    label: "Sensors",
    systems: ["sensors"],
    crew: 16,
    adjacent: ["bridge", "shieldGenBow"],
    exposure: ["bow"],
  },
  forwardBattery: {
    label: "Fwd battery",
    systems: ["rail", "launchers", "lance"],
    crew: 34,
    adjacent: ["bridge", "pdForward", "magazine", "shieldGenStarboard", "shieldGenPort", "hangar"],
    exposure: ["bow", "starboard", "port"],
  },
  magazine: {
    label: "Magazine",
    systems: [],
    crew: 10,
    adjacent: ["bridge", "forwardBattery"],
    // Armoured deep in the hull: only now and then does a hit on the bow get through to it.
    exposure: ["bow"],
    hitWeight: 0.2,
    magazine: true,
  },
  pdForward: {
    label: "PD forward",
    systems: ["pd"],
    crew: 18,
    adjacent: ["bridge", "forwardBattery", "shieldGenBow"],
    exposure: ["bow", "starboard", "port"],
  },
  shieldGenBow: {
    label: "Shld gen bow",
    systems: ["shieldBow"],
    crew: 12,
    adjacent: ["sensors", "pdForward"],
    exposure: ["bow"],
  },
  shieldGenStarboard: {
    label: "Shld gen S",
    systems: ["shieldStarboard"],
    crew: 12,
    adjacent: ["forwardBattery", "hangar", "crewDeckA"],
    exposure: ["starboard"],
  },
  shieldGenPort: {
    label: "Shld gen P",
    systems: ["shieldPort"],
    crew: 12,
    adjacent: ["forwardBattery", "hangar", "crewDeckB"],
    exposure: ["port"],
  },
  hangar: {
    label: "Hangar",
    systems: [],
    crew: 24,
    adjacent: ["forwardBattery", "shieldGenStarboard", "shieldGenPort", "crewDeckA", "crewDeckB"],
    exposure: ["starboard", "port"],
  },
  crewDeckA: {
    label: "Crew deck A",
    systems: ["damageControl"],
    crew: 106,
    adjacent: ["hangar", "shieldGenStarboard", "crewDeckB", "lifeSupport"],
    exposure: ["starboard"],
  },
  crewDeckB: {
    label: "Crew deck B",
    systems: [],
    crew: 90,
    adjacent: ["hangar", "shieldGenPort", "crewDeckA", "lifeSupport"],
    exposure: ["port"],
  },
  lifeSupport: {
    label: "Life support",
    systems: ["lifeSupport"],
    crew: 14,
    adjacent: ["crewDeckA", "crewDeckB", "reactor"],
    exposure: ["port", "starboard"],
  },
  reactor: {
    label: "Reactor",
    systems: ["reactor"],
    crew: 22,
    adjacent: ["lifeSupport", "engineering", "aftBattery"],
    exposure: ["starboard", "port"],
  },
  engineering: {
    label: "Engineering",
    systems: ["drive"],
    crew: 22,
    adjacent: ["reactor", "aftBattery", "pdAft", "shieldGenStern"],
    exposure: ["stern", "starboard", "port"],
  },
  aftBattery: {
    label: "Aft battery",
    systems: ["rail"],
    crew: 18,
    adjacent: ["reactor", "engineering", "pdAft"],
    exposure: ["stern", "starboard", "port"],
  },
  pdAft: {
    label: "PD aft",
    systems: ["pd"],
    crew: 16,
    adjacent: ["engineering", "aftBattery", "shieldGenStern"],
    exposure: ["stern", "starboard", "port"],
  },
  shieldGenStern: {
    label: "Shld gen stern",
    systems: ["shieldStern"],
    crew: 12,
    adjacent: ["engineering", "pdAft"],
    exposure: ["stern"],
  },
};

/** DC team ids, in token order. */
export const dcTeamIds = ["A", "B", "C"] as const;
export type DcTeamId = (typeof dcTeamIds)[number];

/** Where each team waits at the start of an engagement. */
export const dcTeamStations: Readonly<Record<DcTeamId, CompartmentId>> = {
  A: "crewDeckA",
  B: "crewDeckA",
  C: "crewDeckB",
};

/**
 * The compartment nearest each shield arc's stretch of hull: where a boarding tender docking on
 * that arc puts its boarders.
 */
export const boardingPoints: Readonly<Record<Arc, CompartmentId>> = {
  bow: "sensors",
  starboard: "crewDeckA",
  stern: "engineering",
  port: "crewDeckB",
};
