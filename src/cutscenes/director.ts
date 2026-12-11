import type { DomainEvent, Snapshot } from "../engine/index.ts";
import type { PresentationPlan } from "./plan.ts";
import { shotRules as defaultRules, type ShotRequest, type ShotRule } from "./rules.ts";
import type { Cinematics } from "./settings.ts";
import { directorTuning, shotDuration } from "./tuning.ts";

export interface DirectorOptions {
  /** Read on every call, so a settings change applies to the next event. */
  cinematics: () => Cinematics;
  /** Override the shot rules (tests only). */
  rules?: readonly ShotRule[];
}

export interface Director {
  /**
   * Turn one frame's domain events (plus the snapshot after them) into presentation plans:
   * at most one full-screen and one camera-feed plan, most important first.
   */
  direct(events: readonly DomainEvent[], snapshot: Snapshot): PresentationPlan[];
}

/**
 * The cut-scene director. Picks a shot template per event and decides where it plays:
 * - major events go full-screen, at most one per `fullScreenCooldown` seconds;
 * - the "reduced" setting keeps all but the highest-priority events in the feed, and
 *   "feed only" never goes full-screen;
 * - everything else plays in the camera feed, one scene at a time, where a playing scene is
 *   only replaced by one at least as important; lesser events are dropped.
 */
export function createDirector(options: DirectorOptions): Director {
  const rules = options.rules ?? defaultRules;
  let lastFullScreen = Number.NEGATIVE_INFINITY;
  let feedBusyUntil = Number.NEGATIVE_INFINITY;
  let feedPriority = Number.NEGATIVE_INFINITY;

  const mayGoFullScreen = (request: ShotRequest): boolean => {
    if (!request.major) return false;
    const cinematics = options.cinematics();
    if (cinematics === "feedOnly") return false;
    if (cinematics === "reduced" && request.priority < directorTuning.reducedMinPriority) {
      return false;
    }
    if (request.priority >= directorTuning.cooldownExemptPriority) return true;
    return request.time - lastFullScreen >= directorTuning.fullScreenCooldown;
  };

  const plan = (request: ShotRequest, display: PresentationPlan["display"]): PresentationPlan => {
    const { shot, priority, entityIds, subjectKind, focus, time, arc, caption, subtitle } = request;
    const duration =
      display === "fullScreen"
        ? (shotDuration.fullScreenByShot[shot] ?? shotDuration.fullScreen)
        : shotDuration.feed;
    return {
      shot,
      display,
      priority,
      entityIds,
      subjectKind,
      focus,
      time,
      ...(arc ? { arc } : {}),
      caption,
      subtitle,
      duration,
    };
  };

  return {
    direct(events, snapshot) {
      const requests = events
        .flatMap((event) => rules.map((rule) => rule(event, snapshot)))
        .filter((r): r is ShotRequest => r !== undefined)
        // Stable: equal priorities keep event order.
        .sort((a, b) => b.priority - a.priority);

      const plans: PresentationPlan[] = [];
      let feedTaken = false;
      for (const request of requests) {
        if (!plans.some((p) => p.display === "fullScreen") && mayGoFullScreen(request)) {
          lastFullScreen = request.time;
          plans.push(plan(request, "fullScreen"));
          continue;
        }
        if (feedTaken) continue;
        const feedBusy = request.time < feedBusyUntil && request.priority < feedPriority;
        if (feedBusy) continue;
        feedTaken = true;
        feedBusyUntil = request.time + shotDuration.feed;
        feedPriority = request.priority;
        plans.push(plan(request, "feed"));
      }
      return plans;
    },
  };
}
