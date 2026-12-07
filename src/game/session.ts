import {
  createEngagement,
  type DomainEvent,
  type Engagement,
  type PlayerCommand,
  type Scenario,
  type Snapshot,
} from "../engine/index.ts";

/** Receives every frame's snapshot plus the domain events emitted since the previous frame. */
export type FrameListener = (snapshot: Snapshot, events: readonly DomainEvent[]) => void;

export interface Session {
  readonly scenario: Scenario;
  submit(command: PlayerCommand): void;
  setTimeScale(scale: number): void;
  /** Subscribe a presentation consumer (UI, announcer, cut-scene director, audio). */
  onFrame(listener: FrameListener): () => void;
  start(): void;
  stop(): void;
}

/** Longest real-time step taken in one frame, so a backgrounded tab doesn't fast-forward. */
const MAX_FRAME_SECONDS = 0.25;

/**
 * Runs one engagement in real time: advances the engine each animation frame and fans the
 * snapshot and events out to subscribers.
 */
export function createSession(scenario: Scenario, seed: number): Session {
  const engagement: Engagement = createEngagement(scenario, seed);
  const listeners = new Set<FrameListener>();
  let frame = 0;
  let running = false;
  let last: number | undefined;

  const publish = (): void => {
    const snapshot = engagement.snapshot();
    const events = engagement.drainEvents();
    for (const listener of listeners) listener(snapshot, events);
  };

  const loop = (now: number): void => {
    const seconds = last === undefined ? 0 : Math.min((now - last) / 1000, MAX_FRAME_SECONDS);
    last = now;
    engagement.advance(seconds);
    publish();
    // A listener may have stopped the session (e.g. on the engagement ending).
    if (running) frame = requestAnimationFrame(loop);
  };

  return {
    scenario,
    submit: (command) => {
      engagement.submit(command);
    },
    setTimeScale: (scale) => {
      engagement.setTimeScale(scale);
    },
    onFrame(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      running = true;
      last = undefined;
      frame = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
  };
}
