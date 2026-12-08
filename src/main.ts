import { routeVoice } from "./announcer/voice/output.ts";
import { attachAudio, startAudio, volumeSettings } from "./audio/index.ts";
import { mountCutscenes } from "./cutscenes/controller.ts";
import { createSession } from "./game/session.ts";
import { campaign } from "./scenarios/campaign.ts";
import { testScenarios } from "./scenarios/testScenarios.ts";
import type { Scenario } from "./engine/index.ts";
import { mountControlRoom } from "./ui/controlRoom.ts";
import { mountEndScreen } from "./ui/endScreen.ts";
import { mountTitleScreen } from "./ui/titleScreen.ts";
import "./ui/base.css";

const root = document.getElementById("app");
if (!root) throw new Error("#app missing");

/**
 * Test-only hook: `?scenario=<id>&seed=<n>` replaces the first campaign engagement with a
 * short seeded scenario from `testScenarios`, so end-to-end tests are fast and deterministic.
 */
const params = new URLSearchParams(location.search);
const testScenario = testScenarios[params.get("scenario") ?? ""];
const seed = Number(params.get("seed") ?? Date.now()) >>> 0;
/** Test-only hook: `?holdCutscenes=1` keeps full-screen scenes up until skipped, so slow CI can't let them end mid-check. */
const holdFullScreen = params.get("holdCutscenes") === "1";

const firstEngagement = testScenario ?? campaign[0];
if (!firstEngagement) throw new Error("Campaign has no engagements");

/** Run the engagement; when it is won or lost, freeze it and show the end screen. */
function play(engagement: Scenario, app: HTMLElement): void {
  const session = createSession(engagement, seed);
  mountControlRoom(app, session);
  const stopCutscenes = mountCutscenes(app, session, undefined, { holdFullScreen });
  attachAudio(session);
  const stopWatching = session.onFrame((snapshot) => {
    if (!snapshot.outcome) return;
    stopWatching();
    session.stop();
    stopCutscenes();
    mountEndScreen(app, snapshot.outcome, () => {
      play(engagement, app);
    });
  });
  session.start();
}

mountTitleScreen(root, () => {
  const mixer = startAudio();
  if (mixer) {
    // Officers' voices go through the mixer's voice bus and follow its volume setting.
    routeVoice({
      connect: () => ({ context: mixer.context, destination: mixer.voiceInput }),
      speechVolume: () => volumeSettings().get().voice,
    });
  }
  play(firstEngagement, root);
});
