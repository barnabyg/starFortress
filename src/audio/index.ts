/**
 * Public interface of the audio module.
 *
 * - `startAudio()` from a user gesture (browsers only allow audio after one).
 * - `attachAudio(session)` per engagement: plays ambience and event sounds from its frames.
 * - `getMixer()?.voiceInput` is where voice playback connects; it goes through the voice bus.
 * - `volumeSettings()` reads and changes the persisted per-bus volumes.
 */
import type { Session } from "../game/session.ts";
import { listenForControlSounds } from "./controlSounds.ts";
import { createAudioDirector } from "./director.ts";
import { createMixer, type Mixer } from "./mixer.ts";
import { createVolumeSettings, type VolumeSettings, type VolumeStorage } from "./volume.ts";

export type { Mixer } from "./mixer.ts";
export { audioBuses, type AudioBus, type Volumes, type VolumeSettings } from "./volume.ts";

let settings: VolumeSettings | undefined;
let mixer: Mixer | null = null;

/** Local storage, or a throwaway store where it is unavailable (e.g. blocked by the browser). */
function storage(): VolumeStorage {
  try {
    return window.localStorage;
  } catch {
    const data = new Map<string, string>();
    return {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    };
  }
}

export function volumeSettings(): VolumeSettings {
  settings ??= createVolumeSettings(storage());
  return settings;
}

/** The mixer once audio has started, else null. */
export function getMixer(): Mixer | null {
  return mixer;
}

/**
 * Create (or resume) the audio graph. Call from a click or key handler. Safe to call again;
 * returns null where Web Audio is unavailable, and the game runs silently.
 */
export function startAudio(): Mixer | null {
  if (mixer) {
    void mixer.context.resume();
    return mixer;
  }
  if (typeof AudioContext === "undefined") return null;
  const created = createMixer(new AudioContext(), volumeSettings().get());
  volumeSettings().onChange((volumes) => {
    created.setVolumes(volumes);
  });
  listenForControlSounds(document, (sound) => {
    created.playEffect(sound);
  });
  void created.context.resume();
  mixer = created;
  return mixer;
}

/** Play ambience and event sounds for one engagement. Returns a detach. */
export function attachAudio(session: Session): () => void {
  const director = createAudioDirector();
  return session.onFrame((snapshot, events) => {
    if (!mixer) return;
    const plan = director.frame(snapshot, events);
    mixer.setAmbience(plan.ambience);
    for (const cue of plan.cues) mixer.play(cue);
  });
}
