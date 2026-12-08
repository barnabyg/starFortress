/**
 * Voice playback: speaks an announcement. Each fragment resolves through the voice manifest to
 * a recorded clip (speaker, urgency, a random take). If any fragment has no clip, the whole
 * line is spoken by browser speech synthesis instead, so the game is playable before the clip
 * library exists (ADR 0003 governs the shipped voice). Mixing clips and synthesis within one
 * line would sound worse than either.
 *
 * Audio and speech are behind ports so this logic runs in tests; `browser.ts` has the real ones.
 */
import type { Announcement } from "../announcer.ts";
import {
  clipPath,
  voiceManifest,
  type FragmentId,
  type Speaker,
  type Urgency,
} from "../manifest.ts";

/** Plays clips back to back through the intercom filter. Resolves when done or stopped. */
export interface ClipPlayer {
  play(urls: readonly string[]): Promise<void>;
  stop(): void;
}

/** Browser speech synthesis. Resolves when the utterance ends or is cancelled. */
export interface SpeechPort {
  speak(text: string, speaker: Speaker, urgency: Urgency): Promise<void>;
  cancel(): void;
}

export interface VoicePlaybackOptions {
  /** URL of a clip by its manifest path, or undefined if it is not in the library. */
  clipUrl: (path: string) => string | undefined;
  clips: ClipPlayer;
  speech: SpeechPort;
  /** Picks takes; 0 ≤ value < 1. */
  random?: () => number;
}

export interface VoicePlayback {
  /** Speak a line; resolves when it has been said or was cut off by `stop`. */
  speak(line: Announcement): Promise<void>;
  /** Cut off whatever is being said. */
  stop(): void;
}

export function createVoicePlayback({
  clipUrl,
  clips,
  speech,
  random = Math.random,
}: VoicePlaybackOptions): VoicePlayback {
  /** A clip for the fragment: a random take, else any take, preferring the line's urgency. */
  const resolve = (id: FragmentId, speaker: Speaker, urgency: Urgency): string | undefined => {
    const { takes } = voiceManifest[id];
    const first = Math.floor(random() * takes);
    const urgencies: readonly Urgency[] =
      urgency === "urgent" ? ["urgent", "calm"] : ["calm", "urgent"];
    for (const u of urgencies) {
      for (let i = 0; i < takes; i += 1) {
        const url = clipUrl(clipPath(id, speaker, u, ((first + i) % takes) + 1));
        if (url) return url;
      }
    }
    return undefined;
  };

  return {
    async speak(line) {
      const urls = line.fragments.map((id) => resolve(id, line.speaker, line.urgency));
      if (urls.every((url): url is string => url !== undefined)) {
        await clips.play(urls);
      } else {
        await speech.speak(line.text, line.speaker, line.urgency);
      }
    },
    stop() {
      clips.stop();
      speech.cancel();
    },
  };
}
