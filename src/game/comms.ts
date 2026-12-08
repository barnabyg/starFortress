/**
 * Ship's comms: the announcer pipeline for one engagement. Each frame it turns domain events
 * into announcements, queues them, has the officers speak them, and keeps the transcript the
 * alert-bar ticker shows. Cut-scene subtitles can read `current()`.
 */
import { createAnnouncer, type Announcement } from "../announcer/announcer.ts";
import type { Speaker } from "../announcer/manifest.ts";
import { createAnnouncementQueue } from "../announcer/queue.ts";
import type { VoicePlayback } from "../announcer/voice/playback.ts";
import type { DomainEvent, Snapshot } from "../engine/index.ts";

export interface TranscriptLine {
  readonly id: string;
  readonly speaker: Speaker;
  readonly text: string;
  /** Simulation seconds when it was spoken. */
  readonly time: number;
}

export interface Comms {
  /** Feed one frame. */
  update(snapshot: Snapshot, events: readonly DomainEvent[]): void;
  /** The most recent spoken lines, oldest first. */
  transcript(): readonly TranscriptLine[];
  /** The line being spoken now, if any. */
  current(): Announcement | null;
  /** Who is speaking now, if anyone. */
  speaking(): Speaker | null;
  /** Fall silent (engagement over). */
  stop(): void;
}

/** How many lines the transcript keeps; the ticker shows all of them. */
export const TRANSCRIPT_LINES = 3;

export function createComms(playback: VoicePlayback): Comms {
  const announcer = createAnnouncer();
  const queue = createAnnouncementQueue();
  let transcript: TranscriptLine[] = [];

  return {
    update(snapshot, events) {
      queue.offer(announcer.announce(events, snapshot));
      const { speak, interrupt } = queue.update(snapshot);
      if (!speak) return;
      if (interrupt) playback.stop();
      transcript = [
        ...transcript,
        { id: speak.id, speaker: speak.speaker, text: speak.text, time: snapshot.time },
      ].slice(-TRANSCRIPT_LINES);
      void playback.speak(speak).finally(() => {
        queue.finished(speak.id);
      });
    },
    transcript: () => transcript,
    current: () => queue.current,
    speaking: () => queue.current?.speaker ?? null,
    stop() {
      playback.stop();
    },
  };
}
