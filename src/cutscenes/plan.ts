import type { Arc, EnemyTypeId, Vec2 } from "../engine/index.ts";

/**
 * Shot templates by id. Later tickets add their own (e.g. `capitalArrival`) with
 * `declare module "./plan.ts" { interface ShotTemplateMap { capitalArrival: true } }`.
 */
export interface ShotTemplateMap {
  pdIntercept: true;
  enemyDestroyed: true;
  capitalArrival: true;
  hullHit: true;
}
export type ShotTemplateId = keyof ShotTemplateMap;

/** Full-screen letterboxed (simulation slowed), or the camera-feed inset at full speed. */
export type ShotDisplay = "fullScreen" | "feed";

/** The officer line shown under a full-screen scene. */
export interface Subtitle {
  speaker: "Tactical" | "Damage Control";
  text: string;
}

/**
 * What the director wants shown: the contract between game logic and the renderer. Plain data.
 */
export interface PresentationPlan {
  shot: ShotTemplateId;
  display: ShotDisplay;
  /** Higher is more important. */
  priority: number;
  /** Entities to frame, subject first. Live ones are read from each frame's snapshot. */
  entityIds: string[];
  /** Kind of the subject entity, so the renderer can build its model. */
  subjectKind: EnemyTypeId;
  /** Where the subject was at the event, metres; used once it has left the snapshot. */
  focus: Vec2;
  /** Simulation time of the event. */
  time: number;
  /** For a hit on us: the side it struck, where the interior shot opens the breach. */
  arc?: Arc;
  /** Camera overlay text, e.g. "PD CLUSTER 1 · INTERCEPT RANGE 38 m · T+03:49.3". */
  caption: string;
  subtitle: Subtitle;
  /** Real-time length, seconds. */
  duration: number;
}
