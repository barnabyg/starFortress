import { routeVoice } from "./announcer/voice/output.ts";
import {
  attachAudio,
  getMixer,
  setAudioSuspended,
  startAudio,
  volumeSettings,
} from "./audio/index.ts";
import { audioTuning } from "./audio/tuning.ts";
import { mountCutscenes } from "./cutscenes/controller.ts";
import {
  conditionOf,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  refit,
  type CampaignProgress,
} from "./game/campaign.ts";
import { createDifficultySetting, tacticalPauseAllowed } from "./game/difficulty.ts";
import { scoreEngagement } from "./game/score.ts";
import { createSession } from "./game/session.ts";
import { browserStorage } from "./settings.ts";
import { campaign, type CampaignEngagement } from "./scenarios/campaign.ts";
import { testScenarios } from "./scenarios/testScenarios.ts";
import { mountBriefing, mountCampaignComplete, mountRefit } from "./ui/campaignScreens.ts";
import { mountControlRoom } from "./ui/controlRoom.ts";
import { mountEndScreen } from "./ui/endScreen.ts";
import { mountGameMenu } from "./ui/gameMenu.ts";
import { mountTacticalPause } from "./ui/tacticalPause.ts";
import { mountTitleScreen } from "./ui/titleScreen.ts";
import "./ui/base.css";

const root = document.getElementById("app");
if (!root) throw new Error("#app missing");
const app: HTMLElement = root;

/**
 * Test-only hook: `?scenario=<id>&seed=<n>` replaces the first campaign engagement with a
 * short seeded scenario from `testScenarios`, so end-to-end tests are fast and deterministic.
 * Progress is then saved under a separate key so tests never touch a real campaign.
 */
const params = new URLSearchParams(location.search);
const testScenario = testScenarios[params.get("scenario") ?? ""];
const seed = Number(params.get("seed") ?? Date.now()) >>> 0;
/** Test-only hook: `?holdCutscenes=1` keeps full-screen scenes up until skipped, so slow CI can't let them end mid-check. */
const holdFullScreen = params.get("holdCutscenes") === "1";
/**
 * Test-only hook: `?mute=1`, or `window.__starFortressMuted = true` set before the page loads
 * (the end-to-end fixture does this), runs all audio, voices included, with no output.
 */
const muted =
  params.get("mute") === "1" ||
  (globalThis as { __starFortressMuted?: unknown }).__starFortressMuted === true;

const [first, ...rest] = campaign;
if (!first) throw new Error("Campaign has no engagements");
const engagements: readonly CampaignEngagement[] = testScenario
  ? [{ ...first, scenario: testScenario }, ...rest]
  : campaign;

const store = createCampaignStore(
  browserStorage(),
  testScenario ? "starFortress.campaign.test" : undefined,
);
const difficulty = createDifficultySetting(browserStorage());

/** Audio must start from a user gesture: the title screen's buttons. */
function startSound(): void {
  const mixer = startAudio({ muted });
  if (mixer) {
    // Officers' voices go through the mixer's voice bus and follow its volume setting.
    routeVoice({
      connect: () => ({ context: mixer.context, destination: mixer.voiceInput }),
      speechVolume: () => (muted ? 0 : volumeSettings().get().voice),
    });
  }
}

/** Fade out the engagement's ambience (reactor hum, ventilation, PD rattle). */
function silenceAmbience(): void {
  getMixer()?.setAmbience({
    humPitch: audioTuning.hum.basePitch,
    humLevel: 0,
    ventilation: 0,
    pdFiring: false,
  });
}

function title(): void {
  // Sound returns on the title screen, so the volume sliders can be heard.
  setAudioSuspended(false);
  const saved = store.load();
  const resumable = saved && engagements[saved.next] ? saved : null;
  mountTitleScreen(app, {
    difficulty,
    saved: resumable ? (engagements[resumable.next]?.scenario.name ?? null) : null,
    onStart: () => {
      startSound();
      store.clear();
      brief({ next: 0, condition: freshCondition(), score: 0 });
    },
    onContinue: () => {
      startSound();
      if (resumable) brief(resumable);
    },
  });
}

/** Save progress and show the briefing for the next engagement (or the campaign's end). */
function brief(progress: CampaignProgress): void {
  // Silent between battles: the briefing, the refit and the campaign's end.
  setAudioSuspended(true);
  const engagement = engagements[progress.next];
  if (!engagement) {
    store.clear();
    mountCampaignComplete(app, progress.score, title);
    return;
  }
  store.save(progress);
  mountBriefing(app, {
    name: engagement.scenario.name,
    number: progress.next + 1,
    total: engagements.length,
    briefing: engagement.briefing,
    condition: progress.condition,
    difficulty: difficulty.get(),
    onBegin: () => {
      play(progress);
    },
  });
}

/** Run the engagement; when it is won or lost, freeze it and show the end screen. */
function play(progress: CampaignProgress): void {
  const engagement = engagements[progress.next];
  if (!engagement) return;
  const level = difficulty.get();
  setAudioSuspended(false);
  const scenario = engagementScenario(engagement.scenario, progress.condition, level);
  const session = createSession(scenario, (seed + progress.next) >>> 0);
  const stopRoom = mountControlRoom(app, session);
  const stopCutscenes = mountCutscenes(app, session, undefined, {
    holdFullScreen,
    onFeedLive: () => {
      getMixer()?.playEffect("feedStatic");
    },
  });
  const stopPause = tacticalPauseAllowed(level) ? mountTacticalPause(app, session) : undefined;
  const detachAudio = attachAudio(session);
  const stopMenu = mountGameMenu(app, session, {
    // Restart replays the engagement from the condition the ship entered it in, like Retry.
    onRestart: () => {
      teardown();
      play(progress);
    },
    // Saved progress is kept, so the title screen offers Continue campaign.
    onAbandon: () => {
      teardown();
      silenceAmbience();
      title();
    },
    // Sound stops with the simulation while the menu is open.
    onOpenChange: (open) => {
      setAudioSuspended(open);
    },
  });
  const stopWatching = session.onFrame((snapshot) => {
    const outcome = snapshot.outcome;
    if (!outcome) return;
    teardown();
    // Silent on the end screen and through the refit and briefing that follow.
    setAudioSuspended(true);
    if (outcome.result === "lost") {
      // Retry replays the engagement from the condition the ship entered it in.
      mountEndScreen(app, outcome, level, [
        {
          label: "Retry",
          onClick: () => {
            play(progress);
          },
        },
      ]);
      return;
    }
    const after = refit(conditionOf(snapshot), level);
    // Only the winning attempt scores: a lost engagement is retried, not banked.
    const next: CampaignProgress = {
      next: progress.next + 1,
      condition: after.condition,
      score: progress.score + scoreEngagement(outcome, level).total,
    };
    const following = engagements[next.next];
    store.save(next);
    mountEndScreen(app, outcome, level, [
      {
        label: "Continue",
        onClick: () => {
          if (!following) {
            brief(next);
            return;
          }
          mountRefit(app, {
            report: after.report,
            condition: after.condition,
            next: following.scenario.name,
            onProceed: () => {
              brief(next);
            },
          });
        },
      },
    ]);
  });
  /** Stop the engagement and everything it drives; the control room stays on screen, frozen. */
  function teardown(): void {
    stopWatching();
    session.stop();
    stopMenu();
    stopCutscenes();
    stopPause?.();
    detachAudio();
    stopRoom();
  }
  session.start();
}

title();
