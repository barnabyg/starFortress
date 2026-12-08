import type { ShotTemplateId } from "./plan.ts";

/** Cut-scene director tuning. Starting values; expect to tune. */
export const directorTuning = {
  /** Minimum simulation seconds between the starts of two full-screen scenes. */
  fullScreenCooldown: 20,
  /** A PD kill at or inside this distance from the hull (metres) is a "close intercept". */
  closeInterceptRange: 500,
  /** On "reduced" cinematics only plans at or above this priority go full-screen. */
  reducedMinPriority: 3,
  /** Simulation speed while a full-screen scene plays. */
  slowMotionScale: 0.1,
  /** Enemy kinds whose destruction is a major event (full-screen). Ids may not exist yet. */
  capitalKinds: new Set<string>(["cruiser", "battleship"]),
  /**
   * Major events at or above this priority go full-screen even inside `fullScreenCooldown`
   * (a capital arrival is never downgraded for an earlier, lesser scene).
   */
  cooldownExemptPriority: 4,
} as const;

/** Event priorities: higher wins a frame and pre-empts a playing feed scene. */
export const shotPriority = {
  routineIntercept: 0,
  routineKill: 1,
  closeIntercept: 2,
  capitalKill: 3,
  capitalArrival: 4,
} as const;

/** Real-time length of each shot, seconds. */
export const shotDuration = {
  fullScreen: 4.5,
  feed: 3,
  /** Full-screen lengths for templates that need longer than `fullScreen`. */
  fullScreenByShot: { capitalArrival: 6 } as Partial<Record<ShotTemplateId, number>>,
} as const;
