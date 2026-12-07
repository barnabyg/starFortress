import { createSession } from "./game/session.ts";
import { campaign } from "./scenarios/campaign.ts";
import { testScenarios } from "./scenarios/testScenarios.ts";
import { mountControlRoom } from "./ui/controlRoom.ts";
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

const firstEngagement = testScenario ?? campaign[0];
if (!firstEngagement) throw new Error("Campaign has no engagements");

mountTitleScreen(root, () => {
  const session = createSession(firstEngagement, seed);
  mountControlRoom(root, session);
  session.start();
});
