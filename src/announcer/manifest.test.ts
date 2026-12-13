import { describe, expect, it } from "vitest";
import {
  busSystemIds,
  compartmentIds,
  compartments as compartmentSpecs,
  damageControlTuning as t,
  enemyTypes,
  polar,
  type Arc,
  type DomainEvent,
} from "../engine/index.ts";
import { createAnnouncer, damageControl, type LineDraft } from "./announcer.ts";
import { isFragmentId, voiceManifest, type FragmentEntry } from "./manifest.ts";
import { contact, detected, identified, kind, snapshot } from "./testing.ts";

/** Kinds the first playable will field; some arrive with later engine tickets. */
const ROSTER = [...Object.keys(enemyTypes), "frigate", "cruiser", "battleship", "jammer"];
const ARCS: readonly Arc[] = ["bow", "starboard", "stern", "port"];

/** Drive the announcer through every situation it can voice and collect what it says. */
function everythingTheAnnouncerCanSay(): Pick<LineDraft, "speaker" | "fragments">[] {
  const lines: Pick<LineDraft, "speaker" | "fragments">[] = [];
  for (const kindName of ROSTER) {
    for (let bearing = 0; bearing < 360; bearing += 45) {
      for (const count of [1, 3]) {
        const contacts = Array.from({ length: count }, (_, i) =>
          contact(`${kindName}-${String(i)}`, kindName, bearing),
        );
        for (const event of [detected, identified]) {
          lines.push(
            ...createAnnouncer().announce(
              contacts.map((c) => event(c)),
              snapshot(),
            ),
          );
        }
      }
    }
    const destroyed: DomainEvent = {
      type: "shipDestroyed",
      time: 10,
      contactId: "x",
      kind: kind(kindName),
      weapon: "pd",
      position: { x: 0, y: 0 },
    };
    lines.push(...createAnnouncer().announce([destroyed], snapshot()));
    const where = { bearing: 0, range: 30_000, position: { x: 0, y: 30_000 } };
    const capital: DomainEvent[] = [
      {
        type: "jumpArrived",
        time: 10,
        contactId: "x",
        kind: kind(kindName),
        sizeClass: "capital",
        ...where,
      },
      {
        type: "mainGunCharging",
        time: 10,
        contactId: "x",
        kind: kind(kindName),
        firesAt: 22,
        ...where,
      },
    ];
    lines.push(...createAnnouncer().announce(capital, snapshot()));
    // Attack runs and called launches, by this kind as attacker and as munition.
    const attacker = contact("a", kindName, 90);
    const runAndLaunch: DomainEvent[] = [
      { type: "attackRunStarted", time: 10, contactId: "a", kind: kind(kindName), ...where },
      { type: "dockingApproach", time: 10, contactId: "a", kind: kind(kindName), ...where },
      ...Object.keys(enemyTypes).map((munition, i): DomainEvent => ({
        type: "munitionLaunched",
        time: 10,
        munitionId: `m${String(i)}`,
        kind: kind(munition),
        launcherId: "a",
        position: { x: 0, y: 0 },
      })),
    ];
    lines.push(...createAnnouncer().announce(runAndLaunch, snapshot({ contacts: [attacker] })));
    // A carrier launch, by this kind as the carrier.
    const craftLaunched: DomainEvent = {
      type: "craftLaunched",
      time: 10,
      carrierId: "x",
      kind: kind(kindName),
      craft: "fighter",
      waveId: "x-l1",
      craftIds: ["x-l1-1", "x-l1-2"],
      ...where,
    };
    lines.push(...createAnnouncer().announce([craftLaunched], snapshot()));
  }
  for (const count of [1, 2]) {
    const launch: DomainEvent = {
      type: "missilesLaunched",
      time: 10,
      targetId: "x",
      count,
      targetPosition: { x: 0, y: 30_000 },
    };
    lines.push(...createAnnouncer().announce([launch], snapshot()));
  }
  for (const arc of ARCS) {
    const hit: DomainEvent = {
      type: "hitTaken",
      time: 10,
      sourceId: "d1",
      sourceKind: "hornet",
      relativeBearing: 0,
      arc,
      rawDamage: 1,
      damage: 1,
      position: { x: 0, y: 0 },
    };
    lines.push(...createAnnouncer().announce([hit], snapshot()));
  }
  const hullAnnouncer = createAnnouncer();
  for (let hull = 100; hull > 0; hull -= 5) {
    lines.push(...hullAnnouncer.announce([], snapshot({ hull })));
  }
  const compartments = Object.keys(voiceManifest)
    .filter((id) => id.startsWith("compartment."))
    .map((id) => id.slice("compartment.".length));
  for (const compartment of [...compartments, "not-a-compartment"]) {
    lines.push(damageControl.fire(compartment));
  }
  for (const compartment of compartmentIds) {
    lines.push(damageControl.fire(compartment));
    lines.push(damageControl.ventRefused(compartment, compartmentSpecs[compartment].systems));
  }
  lines.push(damageControl.ventRefused("engineering", [...busSystemIds, "reactor", "unknown"]));
  for (const compartment of compartmentIds) {
    const boarding: DomainEvent[] = [
      {
        type: "boardingPodAttached",
        time: 10,
        contactId: "b",
        kind: kind("tender"),
        arc: "bow",
        compartment,
        boarders: 8,
        position: { x: 0, y: 250 },
      },
      { type: "boardersSpread", time: 10, from: "engineering", compartment, count: 4 },
      { type: "boardersCleared", time: 10, compartment, by: "fighting" },
    ];
    lines.push(...createAnnouncer().announce(boarding, snapshot()));
  }
  const ftl: DomainEvent[] = [
    { type: "ftlSpoolStarted", time: 10, spoolTime: 90 },
    { type: "ftlSpoolHalfway", time: 55 },
    { type: "ftlSpoolFinalSeconds", time: 90, remaining: 10 },
    { type: "ftlJumped", time: 100 },
  ];
  for (const event of ftl) lines.push(...createAnnouncer().announce([event], snapshot()));
  const cookOff: DomainEvent[] = [
    { type: "cookOffStarted", time: 10, compartment: "magazine", seconds: t.cookOffSeconds },
    ...t.cookOffCallouts.map((seconds): DomainEvent => ({
      type: "cookOffCountdown",
      time: 40,
      compartment: "magazine",
      seconds,
    })),
    { type: "cookOffStopped", time: 20, compartment: "magazine" },
  ];
  for (const event of cookOff) lines.push(...createAnnouncer().announce([event], snapshot()));
  const secured: DomainEvent = { type: "areaSecured", time: 100, seconds: 45 };
  lines.push(...createAnnouncer().announce([secured], snapshot()));
  for (let bearing = 0; bearing < 360; bearing += 45) {
    const position = polar({ x: 0, y: 0 }, bearing, 20_000);
    const jamming: DomainEvent[] = [
      { type: "jammingStarted", time: 10, jammerId: "j", bearing, position },
      ...[1, 2].map((n): DomainEvent => ({
        type: "phantomExposed",
        time: 10,
        contactId: `p${String(n)}`,
        position,
      })),
    ];
    lines.push(...createAnnouncer().announce(jamming, snapshot()));
    lines.push(...createAnnouncer().announce(jamming.slice(0, 2), snapshot()));
  }
  lines.push(...createAnnouncer().announce([{ type: "jammingStopped", time: 10 }], snapshot()));
  return lines;
}

describe("voice manifest", () => {
  const said = everythingTheAnnouncerCanSay();

  it("covers every fragment the announcer can emit, for the officer who says it", () => {
    expect(said.length).toBeGreaterThan(100);
    const missing = said.flatMap(({ speaker, fragments }) =>
      fragments
        .filter((id) => {
          if (!isFragmentId(id)) return true;
          const entry: FragmentEntry = voiceManifest[id];
          return !entry.speakers.includes(speaker);
        })
        .map((id) => `${speaker}:${id}`),
    );
    expect(missing).toEqual([]);
  });

  it("has text, a speaker, both urgencies and at least one take for every fragment", () => {
    for (const [id, entry] of Object.entries<FragmentEntry>(voiceManifest)) {
      expect(entry.text, id).not.toBe("");
      expect(entry.speakers.length, id).toBeGreaterThan(0);
      expect([...entry.urgencies].sort(), id).toEqual(["calm", "urgent"]);
      expect(entry.takes, id).toBeGreaterThan(0);
    }
  });

  it("voices every cook-off callout the tuning asks for with its own number", () => {
    const numbers = said.flatMap((line) =>
      line.fragments.filter((id) => id.startsWith("seconds.")),
    );
    for (const seconds of [t.cookOffSeconds, ...t.cookOffCallouts]) {
      expect(numbers).toContain(`seconds.${String(seconds)}`);
    }
  });

  it("voices a tender's docking approach and boarders aboard, spreading and cleared", () => {
    const fragments = new Set(said.flatMap((line) => line.fragments));
    for (const id of [
      "state.docking",
      "dc.boarders-in",
      "dc.boarders-moving",
      "dc.boarders-cleared",
      "subject.tender",
    ]) {
      expect(fragments).toContain(id);
    }
  });

  it("voices jamming, its end, and phantoms seen through", () => {
    const subjects = new Set(said.map((line) => line.fragments[0]));
    for (const id of ["jamming.detected", "jamming.stopped", "jamming.false-contact"]) {
      expect(subjects).toContain(id);
    }
    expect(subjects).toContain("jamming.false-contact-many");
  });

  it("voices our missile launches", () => {
    const subjects = new Set(said.map((line) => line.fragments[0]));
    expect(subjects).toContain("launch.missile-away");
    expect(subjects).toContain("launch.missiles-away");
  });

  it("voices first-playable kinds by name once identified, not as unknown contacts", () => {
    const subjects = new Set(said.map((line) => line.fragments[0]));
    for (const kindName of [
      "hornet",
      "missile",
      "torpedo",
      "frigate",
      "destroyer",
      "cruiser",
      "jammer",
      "battleship",
    ]) {
      expect(subjects, kindName).toContain(`subject.${kindName}`);
    }
  });
});
