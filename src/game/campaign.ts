/**
 * Campaign rules between engagements: the ship's condition carried from one engagement to the
 * next, the refit step, difficulty, and progress saved in local storage. Pure data in and out;
 * `main.ts` drives the screens.
 */
import {
  compartmentIds,
  createEngagement,
  dcTeamIds,
  isCapitalShip,
  railBatteryIds,
  setPieceCost,
  type CompartmentId,
  type DcTeamId,
  type EnemyTypeId,
  type RailBatteryId,
  type Scenario,
  type Snapshot,
  type ThreatDirectorSpec,
} from "../engine/index.ts";
import { scoreEngagement } from "./score.ts";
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
  /** Ship missiles in the launchers' magazine. */
  missiles: number;
  missileCapacity: number;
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
    missiles: snapshot.launchers.missiles,
    missileCapacity: snapshot.launchers.capacity,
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
  missilesLoaded: number;
  crewReplaced: number;
  /** Compartments whose damage was reduced. */
  compartmentsRepaired: number;
}

/**
 * Make good part of what was lost: hull, compartment damage, crew and ammunition (PD rounds,
 * rail slugs and missiles). Compartment damage left below `refitClearsDamageBelow` is cleared.
 */
export function refit(
  before: ShipCondition,
  difficulty: Difficulty,
): { condition: ShipCondition; report: RefitReport } {
  const t = campaignTuning.refit[difficulty];
  const restore = (value: number, max: number, fraction: number): number =>
    value + (max - value) * fraction;

  const hull = restore(before.hull, before.hullMax, t.repair);
  const pdAmmo = Math.round(restore(before.pdAmmo, before.pdAmmoCapacity, t.restock));
  const missiles = Math.round(restore(before.missiles, before.missileCapacity, t.restock));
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
    const repaired = c.damage * (1 - t.repair);
    const damage = repaired < campaignTuning.refitClearsDamageBelow ? 0 : repaired;
    compartments[id] = { ...c, crew, damage };
  }
  const dcTeams = { ...before.dcTeams };
  for (const id of dcTeamIds) {
    // DC teams are always brought back to strength from the replacement draft.
    crewReplaced += before.dcTeamSize - before.dcTeams[id];
    dcTeams[id] = before.dcTeamSize;
  }
  return {
    condition: { ...before, hull, pdAmmo, railSlugs, missiles, compartments, dcTeams },
    report: {
      hullRepaired: hull - before.hull,
      pdRoundsLoaded: pdAmmo - before.pdAmmo,
      slugsLoaded,
      missilesLoaded: missiles - before.missiles,
      crewReplaced,
      compartmentsRepaired,
    },
  };
}

/**
 * The scenario to run: the engagement's data, the ship's condition, and difficulty (enemy count,
 * enemy fire and FTL spool time). Ship state the scenario sets itself (e.g. a test scenario's `startingHull`
 * or `pdAmmo`) wins over the carried-over condition.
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
    launcherMissiles: condition.missiles,
    startingCompartments: compartments,
    startingDcTeams: { ...condition.dcTeams },
    enemyFire: { ...campaignTuning.enemyFire[difficulty] },
    ftlSpoolTime: campaignTuning.ftlSpoolTime[difficulty],
    repairWindow: campaignTuning.repairWindow,
  };
  const holdBack = campaignTuning.holdBack[difficulty];
  if (holdBack) carried.holdBack = { ...holdBack };
  // A scenario that sets its own hull also sets its maximum (see the hull system).
  if (scenario.startingHull === undefined) carried.hullMax = condition.hullMax;
  return {
    ...carried,
    ...scenario,
    waves: scenario.waves.map((wave) => ({ ...wave, count: scaledCount(wave, scale) })),
    ...(scenario.director && { director: scaledDirector(scenario.director, scale) }),
  };
}

/** Capital ships are set pieces: difficulty changes how many escorts come, not them. */
const scaledCount = (wave: { enemy: EnemyTypeId; count: number }, scale: number): number =>
  isCapitalShip(wave.enemy) ? wave.count : Math.max(1, Math.round(wave.count * scale));

/**
 * A director with its set pieces' escorts, its paced budget, its per-wave limits and its
 * combinations scaled for difficulty.
 */
function scaledDirector(spec: ThreatDirectorSpec, scale: number): ThreatDirectorSpec {
  const setPieces = spec.setPieces.map((piece) => ({ ...piece, count: scaledCount(piece, scale) }));
  const roster = spec.roster.map((entry) =>
    entry.perWave === undefined
      ? entry
      : { ...entry, perWave: Math.max(1, Math.round(entry.perWave * scale)) },
  );
  const paced = Math.max(0, spec.budget - setPieceCost(spec));
  const budget = setPieceCost({ ...spec, setPieces }) + Math.round(paced * scale);
  if (scale === 1) return { ...spec, roster, setPieces, budget };
  const combinationScale = (spec.combinationScale ?? 1) * scale;
  return { ...spec, roster, setPieces, budget, combinationScale };
}

/**
 * Where the campaign stands: the next engagement (0-based), the ship's condition for it, and
 * the running score (the sum of the won and withdrawn engagements' scores).
 */
export interface CampaignProgress {
  next: number;
  condition: ShipCondition;
  score: number;
}

/**
 * Where the campaign goes after a finished engagement. A victory or a withdrawal advances it: the
 * ship's condition goes through the refit and the engagement's score is banked. A defeat (or an
 * engagement still running) returns null: it is retried from the condition the ship entered with.
 */
export function concludeEngagement(
  progress: CampaignProgress,
  snapshot: Snapshot,
  difficulty: Difficulty,
): { progress: CampaignProgress; report: RefitReport } | null {
  const outcome = snapshot.outcome;
  if (!outcome || outcome.result === "lost") return null;
  const after = refit(conditionOf(snapshot), difficulty);
  return {
    progress: {
      next: progress.next + 1,
      condition: after.condition,
      score: progress.score + scoreEngagement(outcome, difficulty).total,
    },
    report: after.report,
  };
}

export type ProgressStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface CampaignStore {
  load(): CampaignProgress | null;
  save(progress: CampaignProgress): void;
  clear(): void;
}

/** The save format this build writes. Bump it and add a migration when the format changes. */
const SAVE_VERSION = 2;
export const CAMPAIGN_STORAGE_KEY = "starFortress.campaign";

type SaveData = Record<string, unknown>;

/**
 * Save migrations: `migrations[n]` turns a version-n save into version n + 1. A save is
 * migrated step by step up to the current version, then validated, so old campaigns keep
 * loading.
 */
export const saveMigrations: Readonly<Record<number, (save: SaveData) => SaveData>> = {
  // Version 2 adds the campaign's running score; earlier campaigns start it at 0.
  1: (save) => ({ ...save, score: 0 }),
};

const isRecord = (value: unknown): value is SaveData =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finite = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * A current-version condition from saved data: every key the engine needs is present and in
 * range; anything missing or malformed is taken from a fresh ship.
 */
function validCondition(saved: unknown): ShipCondition {
  const fresh = freshCondition();
  const data = isRecord(saved) ? saved : {};
  const hullMax = Math.max(1, finite(data.hullMax, fresh.hullMax));
  const pdAmmoCapacity = Math.max(0, finite(data.pdAmmoCapacity, fresh.pdAmmoCapacity));
  const railSlugCapacity = Math.max(0, finite(data.railSlugCapacity, fresh.railSlugCapacity));
  const dcTeamSize = Math.max(1, finite(data.dcTeamSize, fresh.dcTeamSize));
  // Saves from before the launchers have no missiles: they load with a full magazine.
  const missileCapacity = Math.max(0, finite(data.missileCapacity, fresh.missileCapacity));

  const savedSlugs = isRecord(data.railSlugs) ? data.railSlugs : {};
  const railSlugs = {} as ShipCondition["railSlugs"];
  for (const id of railBatteryIds) {
    railSlugs[id] = clamp(finite(savedSlugs[id], fresh.railSlugs[id]), 0, railSlugCapacity);
  }

  const savedRooms = isRecord(data.compartments) ? data.compartments : {};
  const compartments = {} as ShipCondition["compartments"];
  for (const id of compartmentIds) {
    const base = fresh.compartments[id];
    const room = savedRooms[id];
    if (!isRecord(room)) {
      compartments[id] = { ...base };
      continue;
    }
    // crewMax is ship data, not progress: the current ship's complement wins.
    compartments[id] = {
      damage: clamp(finite(room.damage, base.damage), 0, 1),
      crew: clamp(Math.round(finite(room.crew, base.crew)), 0, base.crewMax),
      crewMax: base.crewMax,
    };
  }

  const savedTeams = isRecord(data.dcTeams) ? data.dcTeams : {};
  const dcTeams = {} as ShipCondition["dcTeams"];
  for (const id of dcTeamIds) {
    dcTeams[id] = clamp(Math.round(finite(savedTeams[id], fresh.dcTeams[id])), 0, dcTeamSize);
  }

  return {
    hull: clamp(finite(data.hull, fresh.hull), 0, hullMax),
    hullMax,
    pdAmmo: clamp(finite(data.pdAmmo, fresh.pdAmmo), 0, pdAmmoCapacity),
    pdAmmoCapacity,
    railSlugs,
    railSlugCapacity,
    missiles: clamp(finite(data.missiles, missileCapacity), 0, missileCapacity),
    missileCapacity,
    compartments,
    dcTeams,
    dcTeamSize,
  };
}

export interface SaveFormat {
  /** The version this build reads and writes. */
  version: number;
  migrations: Readonly<Record<number, (save: SaveData) => SaveData>>;
}

/**
 * Reads a saved campaign: older versions are migrated forward, then the data is validated and
 * completed. Null for no save, unreadable JSON, a version this build can't migrate (e.g. one
 * from a newer build), or no valid `next`.
 */
export function parseCampaignSave(
  text: string | null,
  format: SaveFormat = { version: SAVE_VERSION, migrations: saveMigrations },
): CampaignProgress | null {
  if (text === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  let version = data.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return null;
  if (version > format.version) return null;
  let save: SaveData = data;
  while (version < format.version) {
    const migrate = format.migrations[version];
    if (!migrate) return null;
    save = migrate(save);
    version += 1;
  }
  const { next } = save;
  if (typeof next !== "number" || !Number.isInteger(next) || next < 0) return null;
  return { next, condition: validCondition(save.condition), score: finite(save.score, 0) };
}

/**
 * Campaign progress in local storage (format version 2: `{ version, next, condition, score }`;
 * version 1 had no `score`).
 * Older versions are migrated and partial saves completed (`parseCampaignSave`); saves that
 * are missing, corrupt or from a newer build load as null (start afresh).
 */
export function createCampaignStore(
  storage: ProgressStorage | undefined,
  key = CAMPAIGN_STORAGE_KEY,
): CampaignStore {
  return {
    load() {
      try {
        return parseCampaignSave(storage?.getItem(key) ?? null);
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
