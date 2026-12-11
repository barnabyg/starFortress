import { describe, expect, it } from "vitest";
import { createEngagement, type DomainEvent } from "../engine/index.ts";
import { createAnnouncer } from "./announcer.ts";
import { contact, detected, identified, snapshot } from "./testing.ts";

const battleship = contact("b1", "battleship", 315, 30_000);

const jumped = (time = 10): DomainEvent => ({
  type: "jumpArrived",
  time,
  contactId: "b1",
  kind: "battleship",
  sizeClass: "capital",
  bearing: 315,
  range: 30_000,
  position: { ...battleship.position },
});

const charging = (time = 20): DomainEvent => ({
  type: "mainGunCharging",
  time,
  contactId: "b1",
  kind: "battleship",
  firesAt: time + 12,
  bearing: 315,
  range: 30_000,
  position: { ...battleship.position },
});

describe("announcer: battleships", () => {
  it("has Tactical call a battleship's jump arrival, ship-relative", () => {
    const lines = createAnnouncer().announce([jumped()], snapshot({ contacts: [battleship] }));
    expect(lines).toEqual([
      expect.objectContaining({
        speaker: "tactical",
        fragments: ["subject.battleship", "bearing.port-bow", "state.jumped-in", "address.captain"],
        text: "Enemy battleship off the port bow dropping out of FTL, Captain.",
        priority: "urgent",
        subjectIds: ["b1"],
      }),
    ]);
  });

  it("does not also call the jumped ship as an unknown contact, or again when identified", () => {
    const announcer = createAnnouncer();
    const scene = snapshot({ contacts: [battleship] });
    const first = announcer.announce([detected(battleship), jumped()], scene);
    expect(first.map((l) => l.fragments[0])).toEqual(["subject.battleship"]);
    expect(announcer.announce([identified(battleship, 12)], scene)).toEqual([]);
  });

  it("warns critically of a main-gun charge, with the bearing relative to our heading", () => {
    const [line] = createAnnouncer().announce(
      [charging()],
      snapshot({ heading: 270, contacts: [battleship] }),
    );
    expect(line).toMatchObject({
      speaker: "tactical",
      fragments: [
        "subject.battleship",
        "bearing.starboard-bow",
        "state.main-gun-charging",
        "address.captain",
      ],
      text: "Enemy battleship off the starboard bow charging her main gun, Captain.",
      priority: "critical",
      subjectIds: ["b1"],
    });
  });

  it("calls a real battleship's arrival and main-gun charge from Tactical", () => {
    const engagement = createEngagement(
      {
        id: "battleship",
        name: "Battleship",
        waves: [
          { id: "b", enemy: "battleship", count: 1, bearing: 90, range: 27_000, startTime: 0 },
        ],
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
    expect(texts).toContain("Enemy battleship to starboard dropping out of FTL, Captain.");
    expect(texts).toContain("Enemy battleship to starboard charging her main gun, Captain.");
  });
});
