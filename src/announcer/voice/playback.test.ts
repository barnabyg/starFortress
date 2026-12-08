import { describe, expect, it } from "vitest";
import { createAnnouncer, type Announcement } from "../announcer.ts";
import { clipPath, voiceManifest, type FragmentId } from "../manifest.ts";
import { contact, identified, snapshot } from "../testing.ts";
import { createVoicePlayback, type ClipPlayer, type SpeechPort } from "./playback.ts";

const cruiser = contact("c1", "cruiser", 45);
const line: Announcement = (() => {
  const [first] = createAnnouncer().announce([identified(cruiser)], snapshot());
  if (!first) throw new Error("no line");
  return first;
})();

function fakes() {
  const spoken: { text: string; speaker: string }[] = [];
  const played: string[][] = [];
  const speech: SpeechPort = {
    speak(text, speaker) {
      spoken.push({ text, speaker });
      return Promise.resolve();
    },
    cancel() {
      // Nothing to cancel: fake speech ends at once.
    },
  };
  const clips: ClipPlayer = {
    play(urls) {
      played.push([...urls]);
      return Promise.resolve();
    },
    stop() {
      // Nothing to stop: fake clips end at once.
    },
  };
  return { spoken, played, speech, clips };
}

/** A clip library holding every take of the given fragments, for the line's speaker. */
function libraryWith(fragments: readonly FragmentId[]): (path: string) => string | undefined {
  const paths = new Set(
    fragments.flatMap((id) =>
      (["calm", "urgent"] as const).flatMap((urgency) =>
        Array.from({ length: voiceManifest[id].takes }, (_, take) =>
          clipPath(id, line.speaker, urgency, take + 1),
        ),
      ),
    ),
  );
  return (path) => (paths.has(path) ? `/assets/${path}` : undefined);
}

describe("voice playback", () => {
  it("falls back to speech synthesis of the line's text when there are no clips", async () => {
    const { spoken, played, speech, clips } = fakes();
    const playback = createVoicePlayback({ clipUrl: () => undefined, clips, speech });

    await playback.speak(line);

    expect(spoken).toEqual([{ text: line.text, speaker: "tactical" }]);
    expect(played).toEqual([]);
  });

  it("falls back to speech for the whole line when any one fragment's clip is missing", async () => {
    const { spoken, played, speech, clips } = fakes();
    const clipUrl = libraryWith(line.fragments.slice(0, -1));
    const playback = createVoicePlayback({ clipUrl, clips, speech });

    await playback.speak(line);

    expect(spoken).toHaveLength(1);
    expect(played).toEqual([]);
  });

  it("plays one clip per fragment, in order, when the library has them all", async () => {
    const { spoken, played, speech, clips } = fakes();
    const playback = createVoicePlayback({
      clipUrl: libraryWith(line.fragments),
      clips,
      speech,
      random: () => 0,
    });

    await playback.speak(line);

    expect(spoken).toEqual([]);
    expect(played).toEqual([
      [
        "/assets/tactical/subject.cruiser.urgent.1.ogg",
        "/assets/tactical/bearing.starboard-bow.urgent.1.ogg",
        "/assets/tactical/address.captain.urgent.1.ogg",
      ],
    ]);
  });
});
