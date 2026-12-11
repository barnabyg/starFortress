import { describe, expect, it } from "vitest";
import { contact, identified, snapshot } from "../announcer/testing.ts";
import type { VoicePlayback } from "../announcer/voice/playback.ts";
import { createEngagement } from "../engine/index.ts";
import { createComms } from "./comms.ts";

/** Playback that "speaks" until the test says the line is finished. */
function manualPlayback() {
  const said: string[] = [];
  let finishCurrent: (() => void) | undefined;
  let stops = 0;
  const playback: VoicePlayback = {
    speak(line) {
      said.push(line.text);
      return new Promise((resolve) => {
        finishCurrent = resolve;
      });
    },
    stop() {
      stops += 1;
      finishCurrent?.();
    },
  };
  return {
    playback,
    said,
    stops: () => stops,
    finish: async () => {
      finishCurrent?.();
      await Promise.resolve();
    },
  };
}

describe("comms", () => {
  it("puts Tactical's jamming call in the transcript when a jammer gets us in range", () => {
    const voice = manualPlayback();
    const comms = createComms(voice.playback);
    const engagement = createEngagement(
      {
        id: "jam",
        name: "Jam",
        waves: [{ id: "j", enemy: "jammer", count: 1, bearing: 90, range: 25_000, startTime: 0 }],
      },
      1,
    );
    engagement.advance(0.5);
    comms.update(engagement.snapshot(), engagement.drainEvents());

    expect(comms.transcript()).toContainEqual(
      expect.objectContaining({ speaker: "tactical", text: "Jamming to starboard, Captain." }),
    );
  });

  it("puts each line in the transcript as its officer starts saying it", () => {
    const voice = manualPlayback();
    const comms = createComms(voice.playback);
    const cruiser = contact("c1", "cruiser", 45);

    comms.update(snapshot({ contacts: [cruiser] }), [identified(cruiser)]);

    expect(voice.said).toEqual(["Enemy cruiser off the starboard bow, Captain."]);
    expect(comms.transcript()).toMatchObject([
      { speaker: "tactical", text: "Enemy cruiser off the starboard bow, Captain." },
    ]);
    expect(comms.speaking()).toBe("tactical");
  });

  it("keeps the last three lines, oldest first, and goes quiet between lines", async () => {
    const voice = manualPlayback();
    const comms = createComms(voice.playback);
    const contacts = [0, 90, 180, 270].map((b) => contact(`d${String(b)}`, "hornet", b));

    for (const [i, c] of contacts.entries()) {
      comms.update(snapshot({ time: 10 + i, contacts }), [identified(c, 10 + i)]);
      await voice.finish();
      comms.update(snapshot({ time: 10 + i, contacts }), []);
    }

    expect(comms.speaking()).toBe(null);
    expect(comms.transcript().map((l) => l.text)).toEqual([
      "Enemy drone to starboard, Captain.",
      "Enemy drone astern, Captain.",
      "Enemy drone to port, Captain.",
    ]);
  });

  it("cuts off a routine line when a critical one comes in", () => {
    const voice = manualPlayback();
    const comms = createComms(voice.playback);
    const drone = contact("d1", "hornet", 270);
    const missile = contact("m1", "missile", 0, 5_000);

    comms.update(snapshot({ contacts: [drone, missile] }), [identified(drone)]);
    comms.update(snapshot({ contacts: [drone, missile] }), [identified(missile)]);

    expect(voice.stops()).toBe(1);
    expect(voice.said.at(-1)).toBe("Missile inbound off the bow, Captain.");
  });

  it("the Helm officer calls the FTL spool, halfway, the final seconds and the jump", async () => {
    const voice = manualPlayback();
    const comms = createComms(voice.playback);
    const engagement = createEngagement({ id: "ftl", name: "FTL", waves: [], ftlSpoolTime: 30 }, 1);
    engagement.submit({ type: "setBusAllocation", system: "pd", power: 0 });
    engagement.submit({ type: "setBusAllocation", system: "rail", power: 0 });
    engagement.submit({ type: "startFtlSpool" });
    const helm: string[] = [];
    while (!engagement.snapshot().outcome) {
      engagement.advance(0.1);
      comms.update(engagement.snapshot(), engagement.drainEvents());
      for (const line of comms.transcript()) {
        if (line.speaker === "helm" && !helm.includes(line.text)) helm.push(line.text);
      }
      await voice.finish();
    }
    expect(helm).toEqual([
      "Spooling the FTL drive, Captain.",
      "FTL spool at fifty percent, Captain.",
      "Stand by to jump, Captain.",
      "Jumping now, Captain.",
    ]);
  });
});
