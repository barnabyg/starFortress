/**
 * The announcer: turns domain events plus the current snapshot into announcements (voice
 * lines as fragment IDs, with speaker, priority and expiry). Pure presentation logic, no audio
 * or DOM; `queue.ts` decides what is spoken when, `voice/` speaks it.
 *
 * Each domain event type has at most one rule in `rules`. A rule gets every event of its type
 * from one frame, so it can merge them (four drones detected together are one line). To voice
 * a new event (e.g. #8's fire events), add a rule; reuse `damageControl.fire(...)` for fires.
 */
import {
  enemyTypes,
  isMajorWarship,
  relativeBearing,
  type DomainEvent,
  type EnemyType,
  type EnemyTypeId,
  type Snapshot,
  type Vec2,
} from "../engine/index.ts";
import { announcerTuning, type Priority } from "./tuning.ts";
import { lineText, type FragmentId, type Speaker, type Urgency } from "./manifest.ts";
import {
  HULL_THRESHOLDS,
  bearingFragment,
  compartmentFragment,
  hullFragment,
  launchFragment,
  locationFragment,
  secondsFragment,
  sizeFragment,
  subjectFragment,
  systemListFragments,
  type HullThreshold,
} from "./vocabulary.ts";

export interface Announcement {
  /** Unique within one announcer. */
  readonly id: string;
  readonly speaker: Speaker;
  readonly fragments: readonly FragmentId[];
  /** The written line for the transcript. */
  readonly text: string;
  readonly priority: Priority;
  readonly urgency: Urgency;
  /**
   * Contacts the line is about. When none of them is left on the plot the line is stale and
   * is dropped unspoken. Empty for lines that can't go stale that way (hits, hull).
   */
  readonly subjectIds: readonly string[];
  /** Simulation seconds. */
  readonly issuedAt: number;
  /** Simulation seconds after which the line is no longer worth saying. */
  readonly expiresAt: number;
  /**
   * The player's order this line confirms (e.g. `sensorMode`), or null. A confirmation never
   * expires and is said before other lines of its priority: the player must always hear their
   * order acknowledged. A newer confirmation of the same order replaces one still waiting.
   */
  readonly confirms: string | null;
}

/** An announcement before the announcer stamps id, text and times. */
export interface LineDraft {
  speaker: Speaker;
  fragments: readonly FragmentId[];
  priority: Priority;
  subjectIds?: string[];
  /** Set for a line acknowledging a player's order; see `Announcement.confirms`. */
  confirms?: string;
}

/** Ready-made Damage Control lines for compartment events. */
export const damageControl = {
  /** "Fire in engineering, Captain." */
  fire(compartmentId: string): LineDraft {
    return {
      speaker: "damageControl",
      fragments: ["dc.fire", compartmentFragment(compartmentId), "address.captain"],
      priority: "urgent",
    };
  },
  /** "Boarders in engineering, Captain." and the like: `subject` names what is happening. */
  boarders(
    subject: "dc.boarders-in" | "dc.boarders-moving" | "dc.boarders-cleared",
    compartmentId: string,
  ): LineDraft {
    return {
      speaker: "damageControl",
      fragments: [subject, compartmentFragment(compartmentId), "address.captain"],
      priority: "urgent",
    };
  },
  /** "Cannot vent the forward battery, the rail guns still running, Captain." */
  ventRefused(compartmentId: string, running: readonly string[]): LineDraft {
    return {
      speaker: "damageControl",
      fragments: [
        "dc.cannot-vent",
        compartmentFragment(compartmentId),
        ...systemListFragments(running),
        "state.still-running",
        "address.captain",
      ],
      priority: "urgent",
    };
  },
};

/** "Magazine cook-off in ten seconds, Captain." Critical: it loses the ship. */
const cookOffLine = (seconds: number): LineDraft => ({
  speaker: "damageControl",
  fragments: ["dc.cook-off", secondsFragment(seconds), "address.captain"],
  priority: "critical",
});

/** A one-fragment Helm report to the Captain. */
const helm = (fragment: FragmentId, priority: Priority): LineDraft => ({
  speaker: "helm",
  fragments: [fragment, "address.captain"],
  priority,
});

type EventOf<K extends DomainEvent["type"]> = Extract<DomainEvent, { type: K }>;

interface RuleContext {
  readonly snapshot: Snapshot;
  /** Damage Control cooldown and threshold memory, kept between frames. */
  readonly memory: AnnouncerMemory;
}

interface AnnouncerMemory {
  lastHitLineAt: number;
  /** Contacts whose jump arrival was called: their detection and identification go unsaid. */
  jumped: Set<string>;
}

type Rules = {
  [K in DomainEvent["type"]]?: (events: readonly EventOf<K>[], ctx: RuleContext) => LineDraft[];
};

function relativeSector(snapshot: Snapshot, position: Vec2): FragmentId {
  return bearingFragment(relativeBearing(snapshot.ship.position, snapshot.ship.heading, position));
}

/** Groups items by key, keeping first-seen order. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return [...groups.values()];
}

const isMunition = (kind: string): boolean =>
  (enemyTypes as Readonly<Record<string, { category: string } | undefined>>)[kind]?.category ===
  "munition";

const isLaunchCalled = (kind: EnemyTypeId): boolean =>
  (enemyTypes as Readonly<Record<string, EnemyType | undefined>>)[kind]?.launchCalled === true;

const rules: Rules = {
  /** Sensors know only the size: "Unknown contact off the bow, large signature, Captain." */
  contactDetected(events, { snapshot, memory }) {
    const located = events
      .filter((e) => !memory.jumped.has(e.contactId))
      .map((e) => ({ e, sector: relativeSector(snapshot, e.position) }));
    return groupBy(located, ({ e, sector }) => `${e.sizeClass}|${sector}`).map((group) => {
      const [first] = group;
      if (!first) throw new Error("empty group");
      const size = first.e.sizeClass;
      return {
        speaker: "tactical",
        fragments: [
          subjectFragment("contact", group.length),
          first.sector,
          sizeFragment(size),
          "address.captain",
        ],
        priority: announcerTuning.urgentSizes.has(size) ? "urgent" : "routine",
        subjectIds: group.map(({ e }) => e.contactId),
      };
    });
  },

  /** The type is known: "Enemy cruiser off the starboard bow, Captain." */
  contactIdentified(events, { snapshot, memory }) {
    const located = events
      .filter((e) => !memory.jumped.has(e.contactId))
      .map((e) => ({ e, sector: relativeSector(snapshot, e.position) }));
    return groupBy(located, ({ e, sector }) => `${e.kind}|${sector}`).map((group) => {
      const [first] = group;
      if (!first) throw new Error("empty group");
      const kind: string = first.e.kind;
      const munition = isMunition(kind);
      const subject = subjectFragment(kind, group.length);
      return {
        speaker: "tactical",
        fragments: [subject, first.sector, "address.captain"],
        priority: munition ? "critical" : isMajorWarship(kind) ? "urgent" : "routine",
        subjectIds: group.map(({ e }) => e.contactId),
      };
    });
  },

  /** A grav wake names the ship: "Enemy battleship off the port bow dropping out of FTL, Captain." */
  jumpArrived(events, { snapshot }) {
    return events.map((e) => ({
      speaker: "tactical",
      fragments: [
        subjectFragment(e.kind),
        relativeSector(snapshot, e.position),
        "state.jumped-in",
        "address.captain",
      ],
      priority: "urgent",
      subjectIds: [e.contactId],
    }));
  },

  /** The telegraph: "Enemy battleship to starboard charging her main gun, Captain." */
  mainGunCharging(events, { snapshot }) {
    return events.map((e) => ({
      speaker: "tactical",
      fragments: [
        subjectFragment(e.kind),
        relativeSector(snapshot, e.position),
        "state.main-gun-charging",
        "address.captain",
      ],
      priority: "critical",
      subjectIds: [e.contactId],
    }));
  },

  /**
   * "Enemy destroyer to port starting an attack run, Captain." Only for contacts on the plot;
   * one not yet identified is an unknown contact.
   */
  attackRunStarted(events, { snapshot }) {
    return events.flatMap((e) => {
      const contact = snapshot.contacts.find((c) => c.id === e.contactId);
      if (!contact?.detected) return [];
      return [
        {
          speaker: "tactical",
          fragments: [
            subjectFragment(contact.kind ?? "contact"),
            relativeSector(snapshot, contact.position),
            "state.attack-run",
            "address.captain",
          ],
          priority: "urgent",
          subjectIds: [e.contactId],
        },
      ];
    });
  },

  /**
   * "Enemy boarding tender to port closing to dock, Captain." Only for contacts on the plot;
   * one not yet identified is an unknown contact.
   */
  dockingApproach(events, { snapshot }) {
    return events.flatMap((e) => {
      const contact = snapshot.contacts.find((c) => c.id === e.contactId);
      if (!contact?.detected) return [];
      return [
        {
          speaker: "tactical",
          fragments: [
            subjectFragment(contact.kind ?? "contact"),
            relativeSector(snapshot, contact.position),
            "state.docking",
            "address.captain",
          ],
          priority: "urgent",
          subjectIds: [e.contactId],
        },
      ];
    });
  },

  /**
   * "Enemy destroyer to port launching torpedoes, Captain." Only munitions whose data says
   * their launch is called, and only from launchers on the plot; one line per launcher.
   */
  munitionLaunched(events, { snapshot }) {
    const called = events.filter((e) => e.launcherId !== null && isLaunchCalled(e.kind));
    return groupBy(called, (e) => e.launcherId ?? "").flatMap((group) => {
      const [first] = group;
      const launcher = snapshot.contacts.find((c) => c.id === first?.launcherId);
      if (!first || !launcher?.detected) return [];
      return [
        {
          speaker: "tactical",
          fragments: [
            subjectFragment(launcher.kind ?? "contact"),
            relativeSector(snapshot, launcher.position),
            launchFragment(first.kind),
            "address.captain",
          ],
          priority: "critical",
          subjectIds: [launcher.id, ...group.map((e) => e.munitionId)],
        },
      ];
    });
  },

  /**
   * "Enemy carrier to port launching fighters, Captain." Every launch, like a capital ship's
   * jump: a launch off a carrier's deck is seen whatever sensors say. One line per carrier.
   */
  craftLaunched(events, { snapshot }) {
    return groupBy(events, (e) => e.carrierId).flatMap((group) => {
      const last = group.at(-1);
      if (!last) return [];
      return [
        {
          speaker: "tactical",
          fragments: [
            subjectFragment(last.kind),
            relativeSector(snapshot, last.position),
            launchFragment(last.craft),
            "address.captain",
          ],
          priority: "urgent",
          subjectIds: [last.carrierId, ...group.flatMap((e) => e.craftIds)],
        },
      ];
    });
  },

  /** Our launchers fired: "Missiles away to starboard, Captain." One line per target. */
  missilesLaunched(events, { snapshot }) {
    return groupBy(events, (e) => e.targetId).map((group) => {
      const count = group.reduce((sum, e) => sum + e.count, 0);
      const first = group[0];
      if (!first) throw new Error("empty group");
      return {
        speaker: "tactical",
        fragments: [
          count > 1 ? "launch.missiles-away" : "launch.missile-away",
          relativeSector(snapshot, first.targetPosition),
          "address.captain",
        ],
        priority: "routine",
      };
    });
  },

  /** "Sensors going active, Captain." Only the last switch in a frame counts. */
  sensorModeChanged(events) {
    const last = events.at(-1);
    if (!last) return [];
    return [
      {
        speaker: "tactical",
        fragments: [`sensors.${last.mode}`, "address.captain"],
        priority: "routine",
        confirms: "sensorMode",
      },
    ];
  },

  /** "Jamming to port, Captain." Where the jammer setting the effects is, once per frame. */
  jammingStarted(events, { snapshot }) {
    const last = events.at(-1);
    if (!last) return [];
    return [
      {
        speaker: "tactical",
        fragments: ["jamming.detected", relativeSector(snapshot, last.position), "address.captain"],
        priority: "urgent",
      },
    ];
  },

  /** "Jamming has stopped, Captain." */
  jammingStopped: (events) =>
    events.slice(-1).map(() => ({
      speaker: "tactical",
      fragments: ["jamming.stopped", "address.captain"],
      priority: "routine",
    })),

  /** "False contacts to port, Captain." Phantoms sensors saw through, one line per sector. */
  phantomExposed(events, { snapshot }) {
    const located = events.map((e) => ({ e, sector: relativeSector(snapshot, e.position) }));
    return groupBy(located, ({ sector }) => sector).map((group) => ({
      speaker: "tactical",
      fragments: [
        group.length > 1 ? "jamming.false-contact-many" : "jamming.false-contact",
        group[0]?.sector ?? "bearing.bow",
        "address.captain",
      ],
      priority: "routine",
      subjectIds: group.map(({ e }) => e.contactId),
    }));
  },

  shipDestroyed(events) {
    return groupBy(events, (e) => e.kind).map((group) => ({
      speaker: "tactical",
      fragments: [subjectFragment(group[0]?.kind ?? "contact", group.length), "state.destroyed"],
      priority: "routine",
    }));
  },

  hitTaken(events, { snapshot, memory }) {
    const hit = events.find((e) => e.damage > 0);
    if (!hit || snapshot.time - memory.lastHitLineAt < announcerTuning.hitLineCooldown) return [];
    memory.lastHitLineAt = snapshot.time;
    return [
      {
        speaker: "damageControl",
        fragments: ["dc.hit", locationFragment(hit.arc)],
        priority: "urgent",
      },
    ];
  },

  /** "Fire in engineering, Captain." One line per compartment that caught fire this frame. */
  fireStarted(events) {
    return groupBy(events, (e) => e.compartment).map((group) =>
      damageControl.fire(group[0]?.compartment ?? ""),
    );
  },

  /** "Boarders in engineering, Captain." One line per compartment a pod attached to. */
  boardingPodAttached: (events) =>
    groupBy(events, (e) => e.compartment).map((group) =>
      damageControl.boarders("dc.boarders-in", group[0]?.compartment ?? ""),
    ),

  /** "Boarders moving into the reactor room, Captain." One line per compartment entered. */
  boardersSpread: (events) =>
    groupBy(events, (e) => e.compartment).map((group) =>
      damageControl.boarders("dc.boarders-moving", group[0]?.compartment ?? ""),
    ),

  /** "Boarders cleared from the reactor room, Captain." */
  boardersCleared: (events) =>
    groupBy(events, (e) => e.compartment).map((group) =>
      damageControl.boarders("dc.boarders-cleared", group[0]?.compartment ?? ""),
    ),

  /** "Magazine cook-off in forty seconds, Captain.", then the final seconds. */
  cookOffStarted: (events) => events.slice(-1).map((e) => cookOffLine(e.seconds)),
  cookOffCountdown: (events) => events.slice(-1).map((e) => cookOffLine(e.seconds)),
  cookOffStopped: (events) =>
    events.slice(-1).map(() => ({
      speaker: "damageControl",
      fragments: ["dc.magazine-fire-out", "address.captain"],
      priority: "urgent",
    })),

  /** "Area secure, we jump in forty-five seconds, Captain." The repair window after a victory. */
  areaSecured: (events) =>
    events.slice(-1).map((e) => ({
      speaker: "damageControl",
      fragments: ["dc.area-secure", secondsFragment(e.seconds), "address.captain"],
      priority: "urgent",
    })),

  /** "Spooling the FTL drive, Captain." */
  ftlSpoolStarted: () => [helm("helm.ftl-spooling", "routine")],
  ftlSpoolHalfway: () => [helm("helm.ftl-halfway", "routine")],
  ftlSpoolFinalSeconds: () => [helm("helm.ftl-final", "urgent")],
  /** Critical, so it is said (and transcribed) on the frame the engagement ends. */
  ftlJumped: () => [helm("helm.ftl-jump", "critical")],

  /** "Cannot vent engineering, the drive still running, Captain." Once per compartment. */
  ventRefused(events) {
    return groupBy(events, (e) => e.compartment).map((group) =>
      damageControl.ventRefused(group[0]?.compartment ?? "", group[0]?.running ?? []),
    );
  },
};

/** Runs the rule for one event type over that type's events from the frame. */
function applyRule(
  type: DomainEvent["type"],
  events: readonly DomainEvent[],
  ctx: RuleContext,
): LineDraft[] {
  // Each rule takes only its own event type; the filter below guarantees that.
  const rule = rules[type] as
    ((events: readonly DomainEvent[], ctx: RuleContext) => LineDraft[]) | undefined;
  if (!rule) return [];
  return rule(
    events.filter((e) => e.type === type),
    ctx,
  );
}

/** Highest hull threshold at or above `percent`'s band, i.e. the first one crossed. */
function hullBand(percent: number): HullThreshold | null {
  let band: HullThreshold | null = null;
  for (const threshold of HULL_THRESHOLDS) if (percent <= threshold) band = threshold;
  return band;
}

export interface Announcer {
  /** New announcements for this frame's events, in priority order (most important first). */
  announce(events: readonly DomainEvent[], snapshot: Snapshot): Announcement[];
}

const PRIORITY_RANK: Readonly<Record<Priority, number>> = { critical: 0, urgent: 1, routine: 2 };

export function createAnnouncer(): Announcer {
  const memory: AnnouncerMemory = {
    lastHitLineAt: Number.NEGATIVE_INFINITY,
    jumped: new Set<string>(),
  };
  let reportedHullBand: HullThreshold | null = null;
  let sequence = 0;

  const stamp = (draft: LineDraft, now: number): Announcement => {
    sequence += 1;
    return {
      id: `a${String(sequence)}`,
      speaker: draft.speaker,
      fragments: draft.fragments,
      text: lineText(draft.fragments),
      priority: draft.priority,
      urgency: draft.priority === "routine" ? "calm" : "urgent",
      subjectIds: draft.subjectIds ?? [],
      issuedAt: now,
      expiresAt:
        draft.confirms === undefined
          ? now + announcerTuning.lifetime[draft.priority]
          : Number.POSITIVE_INFINITY,
      confirms: draft.confirms ?? null,
    };
  };

  return {
    announce(events, snapshot) {
      // Sensors report before the jump in the same frame; the jump line covers both.
      for (const e of events) if (e.type === "jumpArrived") memory.jumped.add(e.contactId);
      const ctx: RuleContext = { snapshot, memory };
      const types = [...new Set(events.map((e) => e.type))];
      const drafts = types.flatMap((type) => applyRule(type, events, ctx));

      const percent = (snapshot.hull.integrity / snapshot.hull.max) * 100;
      const band = hullBand(percent);
      if (band !== null && (reportedHullBand === null || band < reportedHullBand)) {
        reportedHullBand = band;
        drafts.push({
          speaker: "damageControl",
          fragments: ["dc.hull", hullFragment(band), "address.captain"],
          priority: band <= announcerTuning.criticalHullPercent ? "critical" : "urgent",
        });
      }

      return drafts
        .map((draft) => stamp(draft, snapshot.time))
        .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    },
  };
}

export { PRIORITY_RANK };
