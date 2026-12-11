/**
 * Maps simulation terms (relative bearings, enemy kinds, arcs, compartments) to manifest
 * fragment IDs. Every fragment the announcer emits is chosen here; fallbacks keep unknown kinds
 * and compartments speakable, and `manifest.test.ts` checks the manifest covers them all.
 */
import { normaliseDegrees, type Arc, type CompartmentId, type SizeClass } from "../engine/index.ts";
import { isFragmentId, type FragmentId } from "./manifest.ts";

/** Eight 45° sectors, clockwise from dead ahead; sector edges sit half-way between points. */
const BEARINGS = [
  "bearing.bow",
  "bearing.starboard-bow",
  "bearing.starboard",
  "bearing.starboard-quarter",
  "bearing.stern",
  "bearing.port-quarter",
  "bearing.port",
  "bearing.port-bow",
] as const satisfies readonly FragmentId[];

/** Fragment for a bearing relative to our bow (000 dead ahead, clockwise). */
export function bearingFragment(relative: number): FragmentId {
  const sector = Math.floor(normaliseDegrees(relative + 22.5) / 45) % 8;
  return BEARINGS[sector] ?? "bearing.bow";
}

/**
 * Subject for an enemy kind, one or several. Kinds without their own fragment (new enemy types
 * not yet voiced) are announced as unidentified contacts rather than failing.
 */
export function subjectFragment(kind: string, count = 1): FragmentId {
  const id = `subject.${kind}${count > 1 ? "-many" : ""}`;
  if (isFragmentId(id)) return id;
  return count > 1 ? "subject.contact-many" : "subject.contact";
}

/** "launching torpedoes": a launch of a munition kind, generic for kinds not yet voiced. */
export function launchFragment(munitionKind: string): FragmentId {
  const id = `state.launching-${munitionKind}`;
  return isFragmentId(id) ? id : "state.launching";
}

const SIZES: Readonly<Record<SizeClass, FragmentId>> = {
  small: "size.small",
  medium: "size.medium",
  large: "size.large",
  capital: "size.capital",
};

/** Signature size of a contact not yet identified. */
export function sizeFragment(size: SizeClass): FragmentId {
  return SIZES[size];
}

const LOCATIONS: Readonly<Record<Arc, FragmentId>> = {
  bow: "location.bow",
  starboard: "location.starboard",
  stern: "location.stern",
  port: "location.port",
};

/** Damage Control's name for where a hit landed, by shield arc. */
export function locationFragment(arc: Arc): FragmentId {
  return LOCATIONS[arc];
}

/** Spoken names for the engine's compartment IDs (`data/compartments.ts`). */
const COMPARTMENTS: Readonly<Record<CompartmentId, FragmentId>> = {
  bridge: "compartment.bridge",
  sensors: "compartment.sensors",
  forwardBattery: "compartment.forward-battery",
  pdForward: "compartment.pd-1",
  shieldGenBow: "compartment.shield-bow",
  shieldGenStarboard: "compartment.shield-starboard",
  shieldGenPort: "compartment.shield-port",
  hangar: "compartment.hangar",
  crewDeckA: "compartment.crew-decks",
  crewDeckB: "compartment.crew-decks",
  lifeSupport: "compartment.life-support",
  reactor: "compartment.reactor",
  engineering: "compartment.engineering",
  aftBattery: "compartment.aft-battery",
  pdAft: "compartment.pd-2",
  shieldGenStern: "compartment.shield-stern",
  magazine: "compartment.magazine",
};

/**
 * Compartment by its engine ID (e.g. `forwardBattery`) or its fragment name (e.g. `pd-1`).
 * Unknown IDs are "an unmarked compartment".
 */
export function compartmentFragment(compartmentId: string): FragmentId {
  if (Object.hasOwn(COMPARTMENTS, compartmentId)) {
    return COMPARTMENTS[compartmentId as CompartmentId];
  }
  const id = `compartment.${compartmentId}`;
  return isFragmentId(id) ? id : "compartment.unknown";
}

/** "the rail guns", "the rail guns and the lance", "a, b and c". */
export function systemListFragments(systems: readonly string[]): FragmentId[] {
  const names = systems.map((system): FragmentId => {
    const id = `system.${system}`;
    return isFragmentId(id) ? id : "system.unknown";
  });
  const last = names.pop();
  if (last === undefined) return [];
  return names.length === 0 ? [last] : [...names, "conjunction.and", last];
}

/** "forty seconds": seconds left on a countdown. Unvoiced values become "moments". */
export function secondsFragment(seconds: number): FragmentId {
  const id = `seconds.${String(Math.round(seconds))}`;
  return isFragmentId(id) ? id : "seconds.unknown";
}

/** Hull-integrity thresholds Damage Control reports, highest first, in percent. */
export const HULL_THRESHOLDS = [75, 50, 25] as const;
export type HullThreshold = (typeof HULL_THRESHOLDS)[number];

const HULL_STATES: Readonly<Record<HullThreshold, FragmentId>> = {
  75: "state.hull-75",
  50: "state.hull-50",
  25: "state.hull-25",
};

export function hullFragment(threshold: HullThreshold): FragmentId {
  return HULL_STATES[threshold];
}
