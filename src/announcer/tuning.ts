/** Announcer tuning. Priorities: critical lines interrupt whatever is being said. */
export type Priority = "critical" | "urgent" | "routine";

export const announcerTuning = {
  /** Simulation seconds a line stays worth saying after it was issued. */
  lifetime: { critical: 4, urgent: 6, routine: 8 } satisfies Record<Priority, number>,
  /** Damage Control reports at most one hit per this many seconds. */
  hitLineCooldown: 6,
  /** Hull reports at or below this percentage are critical. */
  criticalHullPercent: 25,
  /** Enemy kinds whose detection is urgent rather than routine. */
  capitalKinds: new Set<string>(["cruiser", "battleship"]),
  /** Signature sizes whose unidentified detection is urgent rather than routine. */
  urgentSizes: new Set<string>(["large", "capital"]),
};
