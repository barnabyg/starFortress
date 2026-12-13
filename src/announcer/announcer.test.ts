import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent } from "../engine/index.ts";
import { createAnnouncer, damageControl } from "./announcer.ts";
import { lineText } from "./manifest.ts";
import { contact, detected, identified, snapshot } from "./testing.ts";

describe("announcer", () => {
  it("reports a cruiser identified off the starboard bow to the Captain, from Tactical", () => {
    const cruiser = contact("c1", "cruiser", 45);
    const lines = createAnnouncer().announce(
      [identified(cruiser)],
      snapshot({ contacts: [cruiser] }),
    );

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      speaker: "tactical",
      fragments: ["subject.cruiser", "bearing.starboard-bow", "address.captain"],
      text: "Enemy cruiser off the starboard bow, Captain.",
    });
  });

  it("has Tactical announce our missile launches, with the target's bearing", () => {
    const launch = (count: number): DomainEvent => ({
      type: "missilesLaunched",
      time: 10,
      targetId: "f1",
      count,
      targetPosition: { x: 30_000, y: 0 },
    });
    const [salvo] = createAnnouncer().announce([launch(2)], snapshot());
    expect(salvo).toMatchObject({
      speaker: "tactical",
      fragments: ["launch.missiles-away", "bearing.starboard", "address.captain"],
      text: "Missiles away to starboard, Captain.",
    });
    const [last] = createAnnouncer().announce([launch(1)], snapshot());
    expect(last?.text).toBe("Missile away to starboard, Captain.");
  });

  it("calls a real cruiser's detection and identification from Tactical", () => {
    const engagement = createEngagement(
      {
        id: "cruiser",
        name: "Cruiser",
        waves: [{ id: "k", enemy: "cruiser", count: 1, bearing: 45, range: 40_000, startTime: 0 }],
      },
      1,
    );
    const announcer = createAnnouncer();
    const texts: string[] = [];
    for (let frame = 0; frame < 300; frame++) {
      engagement.advance(0.1);
      const lines = announcer.announce(engagement.drainEvents(), engagement.snapshot());
      texts.push(...lines.filter((l) => l.speaker === "tactical").map((l) => l.text));
    }
    expect(texts).toContain("Unknown contact off the starboard bow, large signature, Captain.");
    expect(texts).toContain("Enemy cruiser off the starboard bow, Captain.");
  });

  it("calls a carrier's jump and each fighter launch from Tactical", () => {
    const engagement = createEngagement(
      {
        id: "carrier",
        name: "Carrier",
        startingHull: 10_000,
        waves: [{ id: "c", enemy: "carrier", count: 1, bearing: 90, range: 30_000, startTime: 0 }],
      },
      1,
    );
    const announcer = createAnnouncer();
    const lines: { text: string; priority: string }[] = [];
    for (let frame = 0; frame < 600; frame++) {
      engagement.advance(0.1);
      lines.push(...announcer.announce(engagement.drainEvents(), engagement.snapshot()));
    }
    const texts = lines.map((l) => l.text);
    expect(texts).toContain("Enemy carrier to starboard dropping out of FTL, Captain.");
    const launches = lines.filter(
      (l) => l.text === "Enemy carrier to starboard launching fighters, Captain.",
    );
    expect(launches).toHaveLength(2);
    expect(launches[0]?.priority).toBe("urgent");
  });

  it("calls a destroyer's attack run and its torpedo launch from Tactical", () => {
    const engagement = createEngagement(
      {
        id: "destroyer",
        name: "Destroyer",
        waves: [
          { id: "d", enemy: "destroyer", count: 1, bearing: 90, range: 30_000, startTime: 0 },
        ],
      },
      1,
    );
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    const announcer = createAnnouncer();
    const lines: { text: string; priority: string }[] = [];
    for (let frame = 0; frame < 900; frame++) {
      engagement.advance(0.1);
      lines.push(...announcer.announce(engagement.drainEvents(), engagement.snapshot()));
    }
    const texts = lines.map((l) => l.text);
    expect(texts).toContain("Enemy destroyer to starboard starting an attack run, Captain.");
    expect(lines).toContainEqual(
      expect.objectContaining({
        text: "Enemy destroyer to starboard launching torpedoes, Captain.",
        priority: "critical",
      }),
    );
  });

  it("has Tactical announce each sensor mode switch", () => {
    const announcer = createAnnouncer();
    const lines = (mode: "passive" | "active") =>
      announcer.announce([{ type: "sensorModeChanged", mode, time: 10 }], snapshot({}));

    expect(lines("active")).toMatchObject([
      { speaker: "tactical", text: "Sensors going active, Captain.", priority: "routine" },
    ]);
    expect(lines("passive")).toMatchObject([
      { speaker: "tactical", text: "Sensors back to passive, Captain.", priority: "routine" },
    ]);
  });

  it("has Tactical announce jamming, its end, and phantoms seen through", () => {
    const announcer = createAnnouncer();
    const say = (event: DomainEvent) => announcer.announce([event], snapshot({}));
    const port = { x: -20_000, y: 0 };

    expect(
      say({ type: "jammingStarted", time: 10, jammerId: "j1", bearing: 270, position: port }),
    ).toMatchObject([
      { speaker: "tactical", text: "Jamming to port, Captain.", priority: "urgent" },
    ]);
    expect(
      announcer.announce(
        [
          { type: "phantomExposed", time: 12, contactId: "phantom-1", position: port },
          { type: "phantomExposed", time: 12, contactId: "phantom-2", position: port },
        ],
        snapshot({}),
      ),
    ).toMatchObject([
      { speaker: "tactical", text: "False contacts to port, Captain.", priority: "routine" },
    ]);
    expect(say({ type: "jammingStopped", time: 20 })).toMatchObject([
      { speaker: "tactical", text: "Jamming has stopped, Captain.", priority: "routine" },
    ]);
  });

  it("reports a contact sensors can't yet identify as unknown, with its signature size", () => {
    const cruiser = contact("c1", "cruiser", 45);
    const [line] = createAnnouncer().announce(
      [detected(cruiser)],
      snapshot({ contacts: [cruiser] }),
    );
    expect(line).toMatchObject({
      speaker: "tactical",
      text: "Unknown contact off the starboard bow, large signature, Captain.",
      subjectIds: ["c1"],
    });
  });

  it("reports contacts relative to the bow, not to north", () => {
    const cruiser = contact("c1", "cruiser", 90);
    const [line] = createAnnouncer().announce(
      [identified(cruiser)],
      snapshot({ heading: 90, contacts: [cruiser] }),
    );
    expect(line?.text).toBe("Enemy cruiser off the bow, Captain.");
  });

  it("merges contacts of one kind identified together on one bearing into one line", () => {
    const drones = ["d1", "d2", "d3"].map((id) => contact(id, "hornet", 270));
    const lines = createAnnouncer().announce(
      drones.map((d) => identified(d)),
      snapshot(),
    );
    expect(lines.map((l) => l.text)).toEqual(["Enemy drones to port, Captain."]);
    expect(lines[0]?.subjectIds).toEqual(["d1", "d2", "d3"]);
  });

  it("calls an inbound missile salvo as critical", () => {
    const missiles = ["m1", "m2"].map((id) => contact(id, "missile", 200));
    const [line] = createAnnouncer().announce(
      missiles.map((m) => identified(m)),
      snapshot(),
    );
    expect(line).toMatchObject({
      text: "Missiles inbound astern, Captain.",
      priority: "critical",
      urgency: "urgent",
    });
  });

  it("gives a Damage Control line naming the compartment on fire", () => {
    const line = damageControl.fire("engineering");
    expect(line.speaker).toBe("damageControl");
    expect(lineText(line.fragments)).toBe("Fire in engineering, Captain.");
  });

  it("announces a fire starting, once per compartment per frame, from Damage Control", () => {
    const fire = (compartment: string): DomainEvent =>
      ({ type: "fireStarted", time: 10, compartment, cause: "hit" }) as DomainEvent;
    const lines = createAnnouncer().announce(
      [fire("engineering"), fire("engineering"), fire("magazine")],
      snapshot(),
    );
    expect(lines.map((l) => l.text)).toEqual([
      "Fire in engineering, Captain.",
      "Fire in the missile magazine, Captain.",
    ]);
    expect(lines[0]).toMatchObject({ speaker: "damageControl", priority: "urgent" });
  });

  it("has Damage Control call a magazine fire's cook-off countdown and its end", () => {
    const at = (event: DomainEvent) => createAnnouncer().announce([event], snapshot());
    const [started] = at({
      type: "cookOffStarted",
      time: 10,
      compartment: "magazine",
      seconds: 40,
    });
    expect(started).toMatchObject({
      speaker: "damageControl",
      fragments: ["dc.cook-off", "seconds.40", "address.captain"],
      text: "Magazine cook-off in forty seconds, Captain.",
      priority: "critical",
    });
    const [final] = at({ type: "cookOffCountdown", time: 40, compartment: "magazine", seconds: 5 });
    expect(final).toMatchObject({
      text: "Magazine cook-off in five seconds, Captain.",
      priority: "critical",
    });
    const [stopped] = at({ type: "cookOffStopped", time: 20, compartment: "magazine" });
    expect(stopped).toMatchObject({
      speaker: "damageControl",
      text: "Magazine fire is out, Captain.",
      priority: "urgent",
    });
  });

  it("names engine compartments by their spoken names", () => {
    const fire = (compartment: string): DomainEvent =>
      ({ type: "fireStarted", time: 10, compartment, cause: "hit" }) as DomainEvent;
    const lines = createAnnouncer().announce(
      [fire("forwardBattery"), fire("shieldGenStern"), fire("crewDeckA")],
      snapshot(),
    );
    expect(lines.map((l) => l.text)).toEqual([
      "Fire in the forward battery, Captain.",
      "Fire in the stern shield room, Captain.",
      "Fire in the crew decks, Captain.",
    ]);
  });

  it("has Damage Control refuse a vent, naming the systems still running", () => {
    const engagement = createEngagement({ id: "vent", name: "Vent", waves: [] }, 1);
    engagement.submit({ type: "ventCompartment", compartment: "forwardBattery" });
    engagement.advance(0.05);
    const lines = createAnnouncer().announce(engagement.drainEvents(), engagement.snapshot());
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      speaker: "damageControl",
      priority: "urgent",
      text: "Cannot vent the forward battery, the rail guns and the missile launchers still running, Captain.",
    });

    const refused: DomainEvent = {
      type: "ventRefused",
      time: 10,
      compartment: "forwardBattery",
      running: ["rail", "lance"],
    };
    const [both] = createAnnouncer().announce([refused], snapshot());
    expect(both?.text).toBe(
      "Cannot vent the forward battery, the rail guns and the lance still running, Captain.",
    );
  });

  it("has Damage Control report a hit and where it landed, at most once per few seconds", () => {
    const announcer = createAnnouncer();
    const hit = (time: number): DomainEvent => ({
      type: "hitTaken",
      time,
      sourceId: "d1",
      sourceKind: "hornet",
      relativeBearing: 270,
      arc: "port",
      rawDamage: 1,
      damage: 1,
      position: { x: -1000, y: 0 },
    });

    const first = announcer.announce([hit(10)], snapshot({ time: 10, hull: 99 }));
    const soon = announcer.announce([hit(12)], snapshot({ time: 12, hull: 98 }));
    const later = announcer.announce([hit(20)], snapshot({ time: 20, hull: 97 }));

    expect(first.map((l) => [l.speaker, l.text])).toEqual([
      ["damageControl", "We're hit, port side."],
    ]);
    expect(soon).toEqual([]);
    expect(later).toHaveLength(1);
  });

  it("reports each hull-integrity threshold once, critical at twenty-five percent", () => {
    const announcer = createAnnouncer();
    const texts = [90, 74, 70, 49, 24].map((hull) =>
      announcer.announce([], snapshot({ hull })).map((l) => `${l.priority}: ${l.text}`),
    );
    expect(texts).toEqual([
      [],
      ["urgent: Hull integrity at seventy-five percent, Captain."],
      [],
      ["urgent: Hull integrity at fifty percent, Captain."],
      ["critical: Hull integrity at twenty-five percent, Captain."],
    ]);
  });

  it("announces a kill without addressing the Captain", () => {
    const [line] = createAnnouncer().announce(
      [
        {
          type: "shipDestroyed",
          time: 10,
          contactId: "d1",
          kind: "hornet",
          weapon: "pd",
          position: { x: 0, y: 1000 },
        },
      ],
      snapshot(),
    );
    expect(line).toMatchObject({ speaker: "tactical", text: "Enemy drone destroyed." });
  });

  it("has Tactical call a boarding tender's docking approach", () => {
    const tender = contact("b1", "tender", 270, 15_000);
    const [line] = createAnnouncer().announce(
      [
        {
          type: "dockingApproach",
          time: 10,
          contactId: "b1",
          kind: "tender",
          position: tender.position,
        },
      ],
      snapshot({ contacts: [tender] }),
    );
    expect(line).toMatchObject({
      speaker: "tactical",
      text: "Enemy boarding tender to port closing to dock, Captain.",
      priority: "urgent",
      subjectIds: ["b1"],
    });
  });

  it("has Damage Control call a pod attaching, boarders spreading and boarders cleared", () => {
    const at = (event: DomainEvent) =>
      createAnnouncer()
        .announce([event], snapshot())
        .map((l) => `${l.speaker} ${l.priority}: ${l.text}`);
    expect(
      at({
        type: "boardingPodAttached",
        time: 10,
        contactId: "b1",
        kind: "tender",
        arc: "stern",
        compartment: "engineering",
        boarders: 8,
        position: { x: 0, y: -250 },
      }),
    ).toEqual(["damageControl urgent: Boarders in engineering, Captain."]);
    expect(
      at({
        type: "boardersSpread",
        time: 10,
        from: "engineering",
        compartment: "reactor",
        count: 4,
      }),
    ).toEqual(["damageControl urgent: Boarders moving into the reactor room, Captain."]);
    expect(
      at({ type: "boardersCleared", time: 10, compartment: "reactor", by: "fighting" }),
    ).toEqual(["damageControl urgent: Boarders cleared from the reactor room, Captain."]);
  });
});
