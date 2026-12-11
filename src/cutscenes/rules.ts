import { voiceManifest } from "../announcer/manifest.ts";
import { compartmentFragment } from "../announcer/vocabulary.ts";
import {
  compartments,
  enemyTypes,
  isMajorWarship,
  type DomainEvent,
  type Snapshot,
} from "../engine/index.ts";
import type { PresentationPlan } from "./plan.ts";
import { directorTuning, shotPriority } from "./tuning.ts";
import { clockLabel, numberWords } from "./words.ts";

/** A shot an event asks for, before the director decides where (or whether) it plays. */
export type ShotRequest = Omit<PresentationPlan, "display" | "duration"> & {
  /** Major events want full-screen; minor ones only ever play in the feed. */
  major: boolean;
};

/** Maps one domain event to a shot request, or undefined if it isn't cut-scene worthy. */
export type ShotRule = (event: DomainEvent, snapshot: Snapshot) => ShotRequest | undefined;

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function liveMunitions(snapshot: Snapshot): number {
  return snapshot.contacts.filter(
    (c) => c.detected && c.kind !== null && enemyTypes[c.kind].category === "munition",
  ).length;
}

/** PD kills a munition. Close to the hull it is a major event ("the near miss I survived"). */
const pdIntercept: ShotRule = (event, snapshot) => {
  if (event.type !== "munitionIntercepted") return undefined;
  const distance = Math.round(event.distanceFromHull);
  const close = distance <= directorTuning.closeInterceptRange;
  const mountIndex = snapshot.pd.mounts.findIndex((m) => m.targetId === event.munitionId);
  const cluster = mountIndex >= 0 ? `PD CLUSTER ${String(mountIndex + 1)}` : "PD";
  const remaining = liveMunitions(snapshot);
  const tracks =
    remaining === 0
      ? "Board is clear."
      : `${capitalise(numberWords(remaining))} track${remaining === 1 ? "" : "s"} remaining.`;
  return {
    shot: "pdIntercept",
    major: close,
    priority: close ? shotPriority.closeIntercept : shotPriority.routineIntercept,
    entityIds: [event.munitionId],
    subjectKind: event.kind,
    focus: { ...event.position },
    time: event.time,
    caption: `${cluster} · INTERCEPT RANGE ${String(distance)} m · ${clockLabel(event.time)}`,
    subtitle: {
      speaker: "Tactical",
      text: `Splash one — ${numberWords(distance)} metres! ${tracks}`,
    },
  };
};

/**
 * One of our weapons destroys an enemy craft. Killing a major warship (cruiser or bigger,
 * `isMajorWarship`) is a major event; the rest are routine.
 */
const enemyDestroyed: ShotRule = (event) => {
  if (event.type !== "shipDestroyed") return undefined;
  const major = isMajorWarship(event.kind);
  const name = enemyTypes[event.kind].name;
  return {
    shot: "enemyDestroyed",
    major,
    priority: major ? shotPriority.majorKill : shotPriority.routineKill,
    entityIds: [event.contactId],
    subjectKind: event.kind,
    focus: { ...event.position },
    time: event.time,
    caption: `EXT CAM 1 · TGT ${event.contactId.toUpperCase()} · ${event.weapon.toUpperCase()} KILL · ${clockLabel(event.time)}`,
    subtitle: {
      speaker: "Tactical",
      text: major
        ? `Direct hit! ${name}'s reactor has gone — she's breaking up, Captain.`
        : `${name} destroyed, Captain.`,
    },
  };
};

/** Three-digit compass bearing, spoken digit by digit: 300 -> "three-zero-zero". */
const DIGITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "niner"];
const bearingLabel = (degrees: number): string =>
  String(Math.round(degrees) % 360).padStart(3, "0");
const bearingWords = (degrees: number): string =>
  Array.from({ length: 3 }, (_, i) => DIGITS[Number(bearingLabel(degrees).charAt(i))]).join("-");

/** A capital ship drops out of FTL: always major, and wins over the full-screen limit. */
const capitalArrival: ShotRule = (event) => {
  if (event.type !== "jumpArrived") return undefined;
  const name = enemyTypes[event.kind].name.toLowerCase();
  return {
    shot: "capitalArrival",
    major: true,
    priority: shotPriority.capitalArrival,
    entityIds: [event.contactId],
    subjectKind: event.kind,
    focus: { ...event.position },
    time: event.time,
    caption: `EXT CAM 2 · GRAV WAKE · BRG ${bearingLabel(event.bearing)} · ${(event.range / 1000).toFixed(1)} km · ${clockLabel(event.time)}`,
    subtitle: {
      speaker: "Tactical",
      text: `Grav wake, bearing ${bearingWords(event.bearing)}… Captain, that's a ${name}.`,
    },
  };
};

const SIDES = {
  bow: "the bow",
  stern: "the stern",
  port: "the port side",
  starboard: "the starboard side",
} as const;

/** Where a hit landed, as Damage Control says it: "the forward battery", or the side. */
function hitLocation(event: Extract<DomainEvent, { type: "hitTaken" }>): string {
  return event.compartment
    ? voiceManifest[compartmentFragment(event.compartment)].text
    : SIDES[event.arc];
}

/**
 * A heavy hit on us (`majorHitDamage` of hull or more, after shields): the interior shot,
 * lights failing and air going out through the breach. Lighter hits get no scene.
 */
const hullHit: ShotRule = (event, snapshot) => {
  if (event.type !== "hitTaken" || event.damage < directorTuning.majorHitDamage) return undefined;
  const percent = Math.round((100 * snapshot.hull.integrity) / Math.max(1, snapshot.hull.max));
  const where = event.compartment ? compartments[event.compartment].label : event.arc;
  return {
    shot: "hullHit",
    major: true,
    priority: shotPriority.majorHit,
    entityIds: [event.sourceId],
    subjectKind: event.sourceKind,
    focus: { ...snapshot.ship.position },
    time: event.time,
    arc: event.arc,
    caption: `INT CAM · ${where.toUpperCase()} · ${event.arc.toUpperCase()} ARC · HULL ${String(percent)}% · ${clockLabel(event.time)}`,
    subtitle: {
      speaker: "Damage Control",
      text: `Heavy hit — ${hitLocation(event)}! We're venting atmosphere. Hull at ${numberWords(percent)} percent.`,
    },
  };
};

/**
 * The magazine cooks off and the ship is lost: the same interior shot as a heavy hit, over
 * every other scene. The blast opens on the magazine's exposed side, or the bow for an armoured
 * one.
 */
const magazineDetonation: ShotRule = (event, snapshot) => {
  if (event.type !== "magazineDetonated") return undefined;
  const room = compartments[event.compartment];
  const arc = room.exposure[0] ?? "bow";
  const percent = Math.round((100 * snapshot.hull.integrity) / Math.max(1, snapshot.hull.max));
  return {
    shot: "hullHit",
    major: true,
    priority: shotPriority.magazineDetonation,
    entityIds: [],
    // Our own missiles are what cook off.
    subjectKind: "missile",
    focus: { ...snapshot.ship.position },
    time: event.time,
    arc,
    caption: `INT CAM · ${room.label.toUpperCase()} · ${arc.toUpperCase()} ARC · HULL ${String(percent)}% · ${clockLabel(event.time)}`,
    subtitle: {
      speaker: "Damage Control",
      text: "The magazine's going up — all hands, brace!",
    },
  };
};

/** Every shot template's trigger. Add one line per new template. */
export const shotRules: readonly ShotRule[] = [
  pdIntercept,
  enemyDestroyed,
  capitalArrival,
  hullHit,
  magazineDetonation,
];
