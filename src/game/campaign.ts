/**
 * Campaign rules between engagements: the ship's condition carried from one engagement to the
 * next, the refit step, difficulty, and progress saved in local storage. Pure data in and out;
 * `main.ts` drives the screens.
 */
import {
  compartmentIds,
  createEngagement,
  dcTeamIds,
  enemyTypes,
  railBatteryIds,
  type CompartmentId,
  type DcTeamId,
  type RailBatteryId,
  type Scenario,
  type Snapshot,
} from "../engine/index.ts";
import { campaignTuning, type Difficulty } from "./tuning.ts";

export { difficulties, type Difficulty } from "./tuning.ts";

/** What carries over from one engagement to the next: damage, crew and ammunition. */
export interface ShipCondition {
  hull: number;
  hullMax: number;
  pdAmmo: number;
  pdAmmoCapacity: number;
  railSlugs: Record<RailBatteryId, number>;
  railSlugCapacity: number;
  compartments: Record<CompartmentId, { damage: number; crew: number; crewMax: number }>;
  /** Members left per DC team. */
  dcTeams: Record<DcTeamId, number>;
  dcTeamSize: number;
}

/** The ship's condition as an engagement left it. */
export function conditionOf(snapshot: Snapshot): ShipCondition {
  const compartments = {} as ShipCondition["compartments"];
  for (const id of compartmentIds) {
    const c = snapshot.damageControl.compartments[id];
    // Evacuated crew return to their posts between engagements.
    compartments[id] = { damage: c.damage, crew: c.crew + c.evacuated, crewMax: c.crewMax };
  }
  const dcTeams = {} as ShipCondition["dcTeams"];
  let dcTeamSize = 0;
  for (const team of snapshot.damageControl.teams) {
    dcTeams[team.id] = team.members;
    dcTeamSize = Math.max(dcTeamSize, team.size);
  }
  const railSlugs = {} as ShipCondition["railSlugs"];
  let railSlugCapacity = 0;
  for (const battery of snapshot.rail.batteries) {
    railSlugs[battery.id] = battery.slugs;
    railSlugCapacity = Math.max(railSlugCapacity, battery.slugCapacity);
  }
  return {
    hull: snapshot.hull.integrity,
    hullMax: snapshot.hull.max,
    pdAmmo: snapshot.pd.ammo,
    pdAmmoCapacity: snapshot.pd.ammoCapacity,
    railSlugs,
    railSlugCapacity,
    compartments,
    dcTeams,
    dcTeamSize,
  };
}

/** The ship as it starts the campaign: what the engine gives an engagement with no carry-over. */
export function freshCondition(): ShipCondition {
  return conditionOf(createEngagement({ id: "fresh", name: "Fresh", waves: [] }, 0).snapshot());
}

/** What the refit did, for the refit screen. */
export interface RefitReport {
  hullRepaired: number;
  pdRoundsLoaded: number;
  slugsLoaded: number;
  crewReplaced: number;
  /** Compartments whose damage was reduced. */
  compartmentsRepaired: number;
}

/** Make good part of what was lost: hull, compartment damage, crew and ammunition. */
export function refit(
  before: ShipCondition,
  difficulty: Difficulty,
): { condition: ShipCondition; report: RefitReport } {
  const t = campaignTuning.refit[difficulty];
  const restore = (value: number, max: number, fraction: number): number =>
    value + (max - value) * fraction;

  const hull = restore(before.hull, before.hullMax, t.repair);
  const pdAmmo = Math.round(restore(before.pdAmmo, before.pdAmmoCapacity, t.restock));
  const railSlugs = { ...before.railSlugs };
  let slugsLoaded = 0;
  for (const id of railBatteryIds) {
    const slugs = Math.round(restore(before.railSlugs[id], before.railSlugCapacity, t.restock));
    slugsLoaded += slugs - before.railSlugs[id];
    railSlugs[id] = slugs;
  }
  const compartments = { ...before.compartments };
  let crewReplaced = 0;
  let compartmentsRepaired = 0;
  for (const id of compartmentIds) {
    const c = before.compartments[id];
    const crew = Math.round(restore(c.crew, c.crewMax, t.crew));
    crewReplaced += crew - c.crew;
    if (c.damage > 0) compartmentsRepaired += 1;
    compartments[id] = { ...c, crew, damage: c.damage * (1 - t.repair) };
  }
  const dcTeams = { ...before.dcTeams };
  for (const id of dcTeamIds) {
    // DC teams are always brought back to strength from the replacement draft.
    crewReplaced += before.dcTeamSize - before.dcTeams[id];
    dcTeams[id] = before.dcTeamSize;
  }
  return {
    condition: { ...before, hull, pdAmmo, railSlugs, compartments, dcTeams },
    report: {
      hullRepaired: hull - before.hull,
      pdRoundsLoaded: pdAmmo - before.pdAmmo,
      slugsLoaded,
      crewReplaced,
      compartmentsRepaired,
    },
  };
}

/**
 * The scenario to run: the engagement's data, the ship's condition, and difficulty. Ship state
 * the scenario sets itself (e.g. a test scenario's `startingHull` or `pdAmmo`) wins over the
 * carried-over condition.
 */
export function engagementScenario(
  scenario: Scenario,
  condition: ShipCondition,
  difficulty: Difficulty,
): Scenario {
  const scale = campaignTuning.enemyCount[difficulty];
  const compartments: NonNullable<Scenario["startingCompartments"]> = {};
  for (const id of compartmentIds) {
    const { damage, crew } = condition.compartments[id];
    compartments[id] = { damage, crew };
  }
  const carried: Partial<Scenario> = {
    startingHull: condition.hull,
    pdAmmo: condition.pdAmmo,
    railSlugs: { ...condition.railSlugs },
    startingCompartments: compartments,
    startingDcTeams: { ...condition.dcTeams },
  };
  // A scenario that sets its own hull also sets its maximum (see the hull system).
  if (scenario.startingHull === undefined) carried.hullMax = condition.hullMax;
  return {
    ...carried,
    ...scenario,
    waves: scenario.waves.map((wave) => {
      // Capital ships are set pieces: difficulty changes how many escorts come, not them.
      const capital = enemyTypes[wave.enemy].sizeClass === "capital";
      const count = capital ? wave.count : Math.max(1, Math.round(wave.count * scale));
      return { ...wave, count };
    }),
  };
}

/** Where the campaign stands: the next engagement (0-based) and the ship's condition for it. */
export interface CampaignProgress {
  next: number;
  condition: ShipCondition;
}

export type ProgressStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CampaignStore {
  load(): CampaignProgress | null;
  save(progress: CampaignProgress): void;
  clear(): void;
}

const SAVE_VERSION = 1;
export const CAMPAIGN_STORAGE_KEY = "starFortress.campaign";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function parse(text: string | null): CampaignProgress | null {
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || data.version !== SAVE_VERSION) return null;
  const { next, condition } = data;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0) return null;
  if (!isRecord(condition) || typeof condition.hull !== "number") return null;
  if (!isRecord(condition.compartments) || !isRecord(condition.railSlugs)) return null;
  if (!isRecord(condition.dcTeams)) return null;
  return { next, condition: condition as unknown as ShipCondition };
}

/**
 * Campaign progress in local storage (format version 1: `{ version, next, condition }`).
 * Saves that are missing, corrupt or from another version load as null (start afresh).
 */
export function createCampaignStore(
  storage: ProgressStorage | undefined,
  key = CAMPAIGN_STORAGE_KEY,
): CampaignStore {
  return {
    load() {
      try {
        return parse(storage?.getItem(key) ?? null);
      } catch {
        return null;
      }
    },
    save(progress) {
      try {
        storage?.setItem(key, JSON.stringify({ version: SAVE_VERSION, ...progress }));
      } catch {
        // Storage full or blocked: progress holds for this visit only.
      }
    },
    clear() {
      try {
        storage?.removeItem(key);
      } catch {
        // Blocked storage: nothing to clear.
      }
    },
  };
}
