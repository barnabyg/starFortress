/**
 * Audio director (event consumer, seam B): turns each frame's snapshot and domain events into
 * an `AudioPlan` of plain data. No Web Audio here; `mixer.ts` plays the plan.
 */
import type { DomainEvent, Snapshot } from "../engine/index.ts";
import type { AlarmClass } from "./tones.ts";
import { audioTuning } from "./tuning.ts";

/** Sounds triggered by control-room input (see `controlSounds.ts`). */
export type ControlSound = "switch" | "coverLift" | "coverClose" | "guardedThrow" | "slider";

/** Played when the camera feed goes live (see `cutscenes/controller.ts`). */
export type FeedSound = "feedStatic";

export type SoundId =
  `alarm.${AlarmClass}` | "pdBurst" | "hullHit" | "distantExplosion" | ControlSound | FeedSound;

/** One-shot sound to play now. `muffled` sounds are heard through the hull (low-passed). */
export interface SoundCue {
  sound: SoundId;
  bus: "effects";
  muffled?: true;
}

/** Continuous bridge ambience for this frame. */
export interface Ambience {
  /** Reactor hum fundamental, Hz. Follows reactor output. */
  humPitch: number;
  /** 0 to 1. Zero with the reactor producing nothing. */
  humLevel: number;
  /** 0 to 1. Life-support fans; fades as life support is throttled. */
  ventilation: number;
  /** True while any PD mount is engaging: a muffled rattle through the hull. */
  pdFiring: boolean;
}

export interface AudioPlan {
  cues: SoundCue[];
  ambience: Ambience;
}

type EventType = DomainEvent["type"];
type EventOf<K extends EventType> = Extract<DomainEvent, { type: K }>;
type EventSound<K extends EventType> =
  SoundCue | ((event: EventOf<K>, snapshot: Snapshot) => SoundCue | null);

/**
 * Domain event -> sound. Adding a mapping is one line here. Events not listed are silent.
 * Fire alarms on fire started or spread; the breach alarm on venting.
 */
export const eventSounds: { [K in EventType]?: EventSound<K> } = {
  munitionLaunched: alarm("incoming"),
  mainGunCharging: alarm("incoming"),
  containmentWarning: alarm("containment"),
  containmentFault: alarm("containment"),
  containmentBreached: alarm("containment"),
  munitionIntercepted: throughHull("pdBurst"),
  hitTaken: throughHull("hullHit"),
  shipDestroyed: throughHull("distantExplosion"),
  fireStarted: alarm("fire"),
  fireSpread: alarm("fire"),
  compartmentVented: alarm("breach"),
};

export function alarm(alarmClass: AlarmClass): SoundCue {
  return { sound: `alarm.${alarmClass}`, bus: "effects" };
}

export function throughHull(sound: SoundId): SoundCue {
  return { sound, bus: "effects", muffled: true };
}

function cueFor<K extends EventType>(event: EventOf<K>, snapshot: Snapshot): SoundCue | null {
  const mapping = eventSounds[event.type];
  if (mapping === undefined) return null;
  return typeof mapping === "function" ? mapping(event, snapshot) : mapping;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

export function ambienceFor(snapshot: Snapshot): Ambience {
  const { hum, lifeSupportFullPower } = audioTuning;
  const output = snapshot.power.reactor.output;
  return {
    humPitch: hum.basePitch + hum.pitchPerPu * output,
    humLevel: clamp01(output / hum.fullOutput),
    ventilation: clamp01(snapshot.power.bus.lifeSupport.delivered / lifeSupportFullPower),
    pdFiring: snapshot.pd.mounts.some((mount) => mount.targetId !== null),
  };
}

export interface AudioDirector {
  frame(snapshot: Snapshot, events: readonly DomainEvent[]): AudioPlan;
}

/** One director per engagement: cooldowns run on simulation time, which restarts at zero. */
export function createAudioDirector(): AudioDirector {
  const lastPlayed = new Map<SoundId, number>();
  const cooldowns: Partial<Record<SoundId, number>> = audioTuning.cooldown;

  return {
    frame(snapshot, events) {
      const cues: SoundCue[] = [];
      for (const event of events) {
        const cue = cueFor(event, snapshot);
        if (!cue) continue;
        const last = lastPlayed.get(cue.sound);
        if (last !== undefined && event.time - last < (cooldowns[cue.sound] ?? 0)) continue;
        if (last === event.time) continue;
        lastPlayed.set(cue.sound, event.time);
        cues.push(cue);
      }
      return { cues, ambience: ambienceFor(snapshot) };
    },
  };
}
