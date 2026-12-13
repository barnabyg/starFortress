/**
 * The voice manifest: every fragment an officer can say, as data. Announcements are ordered
 * fragment IDs; playback resolves each one to a recorded clip (by speaker, urgency and take)
 * or, while the clip library does not exist yet, to browser speech of the fragment's text.
 *
 * Clip generation (ADR 0003) is scripted from this file: one clip per fragment x speaker x
 * urgency x take, at `clipPath(...)`. Adding a phrase means adding an entry here.
 */

/** Officer roles with a voice in the first playable. Engineering comes later. */
export type Speaker = "tactical" | "damageControl" | "helm";

/** Calm for routine reports, urgent for critical ones. Each fragment is recorded in both. */
export type Urgency = "calm" | "urgent";

/**
 * Where a fragment sits in the phrase grammar `[subject] [bearing] [state] [address]`.
 * `location` and `compartment` are the Damage Control equivalents of a bearing; `size` is the
 * state of a contact not yet identified. `system` names ship systems in a list, joined by a
 * `conjunction` before the last one.
 */
export type Slot =
  | "subject"
  | "bearing"
  | "location"
  | "compartment"
  | "system"
  | "conjunction"
  | "size"
  | "state"
  | "address";

export interface FragmentEntry {
  readonly slot: Slot;
  readonly text: string;
  /** Officers who say this fragment; a clip is generated for each. */
  readonly speakers: readonly Speaker[];
  readonly urgencies: readonly Urgency[];
  /** Number of recorded takes, so repeated fragments don't sound identical. */
  readonly takes: number;
}

const BOTH: readonly Speaker[] = ["tactical", "damageControl"];
const ALL: readonly Speaker[] = ["tactical", "damageControl", "helm"];
const TAC: readonly Speaker[] = ["tactical"];
const DC: readonly Speaker[] = ["damageControl"];
const HELM: readonly Speaker[] = ["helm"];

function fragment(slot: Slot, text: string, speakers: readonly Speaker[]): FragmentEntry {
  return { slot, text, speakers, urgencies: ["calm", "urgent"], takes: 3 };
}

export const voiceManifest = {
  // Tactical subjects: one and many of each first-playable enemy type, plus unknowns.
  "subject.hornet": fragment("subject", "enemy drone", TAC),
  "subject.hornet-many": fragment("subject", "enemy drones", TAC),
  "subject.missile": fragment("subject", "missile inbound", TAC),
  "subject.missile-many": fragment("subject", "missiles inbound", TAC),
  "subject.torpedo": fragment("subject", "torpedo inbound", TAC),
  "subject.torpedo-many": fragment("subject", "torpedoes inbound", TAC),
  "subject.frigate": fragment("subject", "enemy frigate", TAC),
  "subject.frigate-many": fragment("subject", "enemy frigates", TAC),
  "subject.destroyer": fragment("subject", "enemy destroyer", TAC),
  "subject.destroyer-many": fragment("subject", "enemy destroyers", TAC),
  "subject.cruiser": fragment("subject", "enemy cruiser", TAC),
  "subject.cruiser-many": fragment("subject", "enemy cruisers", TAC),
  "subject.jammer": fragment("subject", "enemy jammer", TAC),
  "subject.jammer-many": fragment("subject", "enemy jammers", TAC),
  "subject.battleship": fragment("subject", "enemy battleship", TAC),
  "subject.battleship-many": fragment("subject", "enemy battleships", TAC),
  "subject.fighter": fragment("subject", "enemy fighter", TAC),
  "subject.fighter-many": fragment("subject", "enemy fighters", TAC),
  "subject.carrier": fragment("subject", "enemy carrier", TAC),
  "subject.carrier-many": fragment("subject", "enemy carriers", TAC),
  "subject.tender": fragment("subject", "enemy boarding tender", TAC),
  "subject.tender-many": fragment("subject", "enemy boarding tenders", TAC),
  "subject.contact": fragment("subject", "unknown contact", TAC),
  "subject.contact-many": fragment("subject", "unknown contacts", TAC),

  // Our own missile launches.
  "launch.missile-away": fragment("subject", "missile away", TAC),
  "launch.missiles-away": fragment("subject", "missiles away", TAC),

  // Sensor mode switches.
  "sensors.active": fragment("subject", "sensors going active", TAC),
  "sensors.passive": fragment("subject", "sensors back to passive", TAC),

  // Enemy jamming: it starts, it stops, and phantoms that sensors see through.
  "jamming.detected": fragment("subject", "jamming", TAC),
  "jamming.stopped": fragment("subject", "jamming has stopped", TAC),
  "jamming.false-contact": fragment("subject", "false contact", TAC),
  "jamming.false-contact-many": fragment("subject", "false contacts", TAC),

  // Signature size of contacts not yet identified.
  "size.small": fragment("size", "small signature", TAC),
  "size.medium": fragment("size", "medium signature", TAC),
  "size.large": fragment("size", "large signature", TAC),
  "size.capital": fragment("size", "capital-ship signature", TAC),

  // Ship-relative bearings, eight sectors.
  "bearing.bow": fragment("bearing", "off the bow", BOTH),
  "bearing.starboard-bow": fragment("bearing", "off the starboard bow", BOTH),
  "bearing.starboard": fragment("bearing", "to starboard", BOTH),
  "bearing.starboard-quarter": fragment("bearing", "off the starboard quarter", BOTH),
  "bearing.stern": fragment("bearing", "astern", BOTH),
  "bearing.port-quarter": fragment("bearing", "off the port quarter", BOTH),
  "bearing.port": fragment("bearing", "to port", BOTH),
  "bearing.port-bow": fragment("bearing", "off the port bow", BOTH),

  // Tactical states.
  "state.destroyed": fragment("state", "destroyed", TAC),
  "state.jumped-in": fragment("state", "dropping out of FTL", TAC),
  "state.main-gun-charging": fragment("state", "charging her main gun", TAC),
  "state.attack-run": fragment("state", "starting an attack run", TAC),
  "state.launching-torpedo": fragment("state", "launching torpedoes", TAC),
  "state.launching": fragment("state", "launching", TAC),
  "state.launching-fighter": fragment("state", "launching fighters", TAC),
  "state.docking": fragment("state", "closing to dock", TAC),

  // Damage Control subjects.
  "dc.hit": fragment("subject", "we're hit", DC),
  "dc.hull": fragment("subject", "hull integrity at", DC),
  "dc.fire": fragment("subject", "fire in", DC),
  "dc.cannot-vent": fragment("subject", "cannot vent", DC),
  "dc.cook-off": fragment("subject", "magazine cook-off in", DC),
  "dc.magazine-fire-out": fragment("subject", "magazine fire is out", DC),
  "dc.area-secure": fragment("subject", "area secure, we jump in", DC),
  "dc.boarders-in": fragment("subject", "boarders in", DC),
  "dc.boarders-moving": fragment("subject", "boarders moving into", DC),
  "dc.boarders-cleared": fragment("subject", "boarders cleared from", DC),

  // Seconds left on a countdown (the magazine cook-off): every value its tuning can call.
  "seconds.60": fragment("state", "sixty seconds", DC),
  "seconds.45": fragment("state", "forty-five seconds", DC),
  "seconds.40": fragment("state", "forty seconds", DC),
  "seconds.30": fragment("state", "thirty seconds", DC),
  "seconds.20": fragment("state", "twenty seconds", DC),
  "seconds.15": fragment("state", "fifteen seconds", DC),
  "seconds.10": fragment("state", "ten seconds", DC),
  "seconds.5": fragment("state", "five seconds", DC),
  "seconds.unknown": fragment("state", "moments", DC),

  // Ship systems, by bus line (and the reactor): what stops a compartment being vented.
  "system.shieldBow": fragment("system", "the bow shields", DC),
  "system.shieldStarboard": fragment("system", "the starboard shields", DC),
  "system.shieldPort": fragment("system", "the port shields", DC),
  "system.shieldStern": fragment("system", "the stern shields", DC),
  "system.pd": fragment("system", "point defence", DC),
  "system.rail": fragment("system", "the rail guns", DC),
  "system.launchers": fragment("system", "the missile launchers", DC),
  "system.lance": fragment("system", "the lance", DC),
  "system.drive": fragment("system", "the drive", DC),
  "system.sensors": fragment("system", "sensors", DC),
  "system.lifeSupport": fragment("system", "life support", DC),
  "system.damageControl": fragment("system", "damage-control gear", DC),
  "system.ftl": fragment("system", "the FTL drive", DC),
  "system.reactor": fragment("system", "the reactor", DC),
  "system.unknown": fragment("system", "a system", DC),
  "conjunction.and": fragment("conjunction", "and", DC),
  "state.still-running": fragment("state", "still running", DC),

  // Where a hit landed, by shield arc.
  "location.bow": fragment("location", "bow", DC),
  "location.starboard": fragment("location", "starboard side", DC),
  "location.stern": fragment("location", "stern", DC),
  "location.port": fragment("location", "port side", DC),

  // Hull integrity thresholds.
  "state.hull-75": fragment("state", "seventy-five percent", DC),
  "state.hull-50": fragment("state", "fifty percent", DC),
  "state.hull-25": fragment("state", "twenty-five percent", DC),

  // Compartments (design doc §5.6). Damage control (#8) keys its compartments by these IDs.
  "compartment.bridge": fragment("compartment", "the bridge", DC),
  "compartment.reactor": fragment("compartment", "the reactor room", DC),
  "compartment.engineering": fragment("compartment", "engineering", DC),
  "compartment.forward-battery": fragment("compartment", "the forward battery", DC),
  "compartment.aft-battery": fragment("compartment", "the aft battery", DC),
  "compartment.magazine": fragment("compartment", "the missile magazine", DC),
  "compartment.shield-bow": fragment("compartment", "the bow shield room", DC),
  "compartment.shield-starboard": fragment("compartment", "the starboard shield room", DC),
  "compartment.shield-port": fragment("compartment", "the port shield room", DC),
  "compartment.shield-stern": fragment("compartment", "the stern shield room", DC),
  "compartment.pd-1": fragment("compartment", "PD cluster one", DC),
  "compartment.pd-2": fragment("compartment", "PD cluster two", DC),
  "compartment.pd-3": fragment("compartment", "PD cluster three", DC),
  "compartment.pd-4": fragment("compartment", "PD cluster four", DC),
  "compartment.sensors": fragment("compartment", "the sensor bay", DC),
  "compartment.life-support": fragment("compartment", "life support", DC),
  "compartment.crew-decks": fragment("compartment", "the crew decks", DC),
  "compartment.hangar": fragment("compartment", "the hangar", DC),
  "compartment.unknown": fragment("compartment", "an unmarked compartment", DC),

  // Helm: the FTL spool, from starting it to the jump.
  "helm.ftl-spooling": fragment("subject", "spooling the FTL drive", HELM),
  "helm.ftl-halfway": fragment("subject", "FTL spool at fifty percent", HELM),
  "helm.ftl-final": fragment("subject", "stand by to jump", HELM),
  "helm.ftl-jump": fragment("subject", "jumping now", HELM),

  "address.captain": fragment("address", "Captain", ALL),
} as const satisfies Record<string, FragmentEntry>;

export type FragmentId = keyof typeof voiceManifest;

export function isFragmentId(id: string): id is FragmentId {
  return Object.hasOwn(voiceManifest, id);
}

/** What goes between the previous fragment and this one. */
const SEPARATOR: Readonly<Record<Slot, string>> = {
  subject: " ",
  bearing: " ",
  compartment: " ",
  system: ", ",
  conjunction: " ",
  state: " ",
  location: ", ",
  size: ", ",
  address: ", ",
};

/** The written line for a sequence of fragments, e.g. "Enemy cruiser off the starboard bow, Captain." */
export function lineText(fragments: readonly FragmentId[]): string {
  const text = fragments
    .map((id, index) => {
      const entry: FragmentEntry = voiceManifest[id];
      if (index === 0) return entry.text;
      const previous = fragments[index - 1];
      // "the rail guns and the lance": just a space after a conjunction.
      const afterConjunction =
        previous !== undefined && voiceManifest[previous].slot === "conjunction";
      return `${afterConjunction ? " " : SEPARATOR[entry.slot]}${entry.text}`;
    })
    .join("");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * Where the clip for one take of a fragment lives, relative to `src/assets/voice/`.
 * `take` counts from 1.
 */
export function clipPath(id: FragmentId, speaker: Speaker, urgency: Urgency, take: number): string {
  return `${speaker}/${id}.${urgency}.${String(take)}.ogg`;
}
