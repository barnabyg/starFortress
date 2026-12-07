import { describe, expect, it } from "vitest";
import { createAnnouncer, type Announcement } from "./announcer.ts";
import { createAnnouncementQueue } from "./queue.ts";
import { contact, detected, identified, snapshot } from "./testing.ts";

const hornet = contact("d1", "hornet", 270);
const cruiser = contact("c1", "cruiser", 45);
const missile = contact("m1", "missile", 0, 5_000);

/** One line from the announcer for a detection at `time`. */
function lineAbout(c: typeof hornet, time = 10): Announcement {
  const [line] = createAnnouncer().announce(
    [identified(c, time)],
    snapshot({ time, contacts: [c] }),
  );
  if (!line) throw new Error("no line");
  return line;
}

const all = [hornet, cruiser, missile];

describe("announcement queue", () => {
  it("speaks a line when nothing else is being said", () => {
    const queue = createAnnouncementQueue();
    queue.offer([lineAbout(hornet)]);
    expect(queue.update(snapshot({ contacts: all }))).toMatchObject({
      speak: { text: "Enemy drone to port, Captain." },
      interrupt: false,
    });
  });

  it("lets a critical line pre-empt a routine one", () => {
    const queue = createAnnouncementQueue();
    queue.offer([lineAbout(hornet)]);
    queue.update(snapshot({ contacts: all }));

    queue.offer([lineAbout(missile)]);
    const step = queue.update(snapshot({ contacts: all }));

    expect(step.interrupt).toBe(true);
    expect(step.speak?.priority).toBe("critical");
    expect(queue.current?.priority).toBe("critical");
  });

  it("does not interrupt for a non-critical line, but speaks it before older routine lines", () => {
    const queue = createAnnouncementQueue();
    const routineA = lineAbout(hornet);
    const routineB = { ...lineAbout(contact("d2", "hornet", 90)), id: "b" };
    queue.offer([routineA, routineB]);
    queue.update(snapshot({ contacts: [...all, contact("d2", "hornet", 90)] }));

    const urgent = lineAbout(cruiser);
    queue.offer([urgent]);
    const busy = queue.update(snapshot({ contacts: [...all, contact("d2", "hornet", 90)] }));
    expect(busy).toEqual({ speak: null, interrupt: false });

    queue.finished(routineA.id);
    const next = queue.update(snapshot({ contacts: [...all, contact("d2", "hornet", 90)] }));
    expect(next.speak?.text).toBe("Enemy cruiser off the starboard bow, Captain.");
  });

  it("drops a waiting line once the contact it is about has been destroyed", () => {
    const queue = createAnnouncementQueue();
    const speaking = lineAbout(cruiser);
    queue.offer([speaking, lineAbout(hornet)]);
    queue.update(snapshot({ contacts: all }));

    queue.finished(speaking.id);
    const withoutDrone = snapshot({ contacts: [cruiser, missile] });

    expect(queue.update(withoutDrone)).toEqual({ speak: null, interrupt: false });
    expect(queue.waiting).toHaveLength(0);
  });

  it("replaces a waiting unknown-contact line once the contact is identified", () => {
    const queue = createAnnouncementQueue();
    const speaking = lineAbout(cruiser);
    queue.offer([speaking]);
    queue.update(snapshot({ contacts: all }));

    const announcer = createAnnouncer();
    queue.offer(announcer.announce([detected(hornet)], snapshot({ contacts: all })));
    queue.offer(announcer.announce([identified(hornet)], snapshot({ contacts: all })));

    expect(queue.waiting.map((l) => l.text)).toEqual(["Enemy drone to port, Captain."]);
  });

  it("drops a waiting line that has gone past its expiry time", () => {
    const queue = createAnnouncementQueue();
    const speaking = lineAbout(cruiser, 10);
    const waiting = lineAbout(hornet, 10);
    queue.offer([speaking, waiting]);
    queue.update(snapshot({ time: 10, contacts: all }));

    queue.finished(speaking.id);
    expect(queue.update(snapshot({ time: waiting.expiresAt + 0.1, contacts: all })).speak).toBe(
      null,
    );
  });
});
