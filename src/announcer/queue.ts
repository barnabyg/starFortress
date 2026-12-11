/**
 * Decides which announcement is spoken when. One line is spoken at a time; waiting lines are
 * ordered by priority, then age. A critical line interrupts a non-critical one. Lines whose
 * subject has left the plot, or that have expired, are dropped unspoken: officers never talk
 * about the past. A newer line about the same contacts replaces one still waiting.
 * Confirmations of the player's own orders never go stale and jump ahead of other lines of
 * their priority; a newer confirmation of the same order replaces one still waiting.
 */
import type { Snapshot } from "../engine/index.ts";
import { PRIORITY_RANK, type Announcement } from "./announcer.ts";

export interface QueueStep {
  /** A line to start speaking now, or null to carry on as before. */
  readonly speak: Announcement | null;
  /** True when `speak` cuts off the line that was being spoken. */
  readonly interrupt: boolean;
}

export interface AnnouncementQueue {
  offer(lines: readonly Announcement[]): void;
  /** Call every frame: drops stale lines and says what, if anything, to start speaking. */
  update(snapshot: Snapshot): QueueStep;
  /** Playback reports that a line has finished being spoken. */
  finished(id: string): void;
  readonly current: Announcement | null;
  readonly waiting: readonly Announcement[];
}

const IDLE: QueueStep = { speak: null, interrupt: false };

function isStale(line: Announcement, snapshot: Snapshot): boolean {
  if (snapshot.time > line.expiresAt) return true;
  if (line.subjectIds.length === 0) return false;
  return !snapshot.contacts.some((c) => line.subjectIds.includes(c.id));
}

const confirmationRank = (line: Announcement): number => (line.confirms === null ? 1 : 0);

const before = (a: Announcement, b: Announcement): number =>
  PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
  confirmationRank(a) - confirmationRank(b) ||
  a.issuedAt - b.issuedAt;

export function createAnnouncementQueue(): AnnouncementQueue {
  let waiting: Announcement[] = [];
  let current: Announcement | null = null;

  return {
    offer(lines) {
      // Newer news about exactly the same contacts (e.g. identification after detection)
      // replaces a line still waiting to be said.
      // Likewise a newer confirmation of the same order (active, then passive again).
      const supersedes = (older: Announcement): boolean =>
        (older.confirms !== null && lines.some((newer) => newer.confirms === older.confirms)) ||
        (older.subjectIds.length > 0 &&
          lines.some((newer) => older.subjectIds.every((id) => newer.subjectIds.includes(id))));
      waiting = [...waiting.filter((line) => !supersedes(line)), ...lines].sort(before);
    },

    update(snapshot) {
      waiting = waiting.filter((line) => !isStale(line, snapshot));
      const [next] = waiting;
      if (!next) return IDLE;
      const interrupt =
        current !== null && next.priority === "critical" && current.priority !== "critical";
      if (current !== null && !interrupt) return IDLE;
      waiting = waiting.slice(1);
      current = next;
      return { speak: next, interrupt };
    },

    finished(id) {
      if (current?.id === id) current = null;
    },

    get current() {
      return current;
    },
    get waiting() {
      return waiting;
    },
  };
}
