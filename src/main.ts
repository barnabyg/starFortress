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
  concludeEngagement,
  confirmRefit,
  createCampaignStore,
  engagementScenario,
  freshCondition,
  knownThreats,
  type CampaignProgress,
} from "./game/campaign.ts";
import { createDifficultySetting, tacticalPauseAllowed } from "./game/difficulty.ts";
import { createSession } from "./game/session.ts";
import {
  concludeRound,
  confirmRoundRefit,
  createSkirmishRecords,
  createSkirmishRunStore,
  roundSeed,
  skirmishRound,
  startSkirmish,
  type SkirmishRun,
} from "./game/skirmish.ts";
import type { Scenario, Snapshot } from "./engine/index.ts";
import { browserStorage } from "./settings.ts";
import { campaign, type CampaignEngagement } from "./scenarios/campaign.ts";
import { testScenarios } from "./scenarios/testScenarios.ts";
import {
  mountBriefing,
  mountCampaignComplete,
  mountRefit,
  mountSkirmishOver,
  skirmishScoreLine,
} from "./ui/campaignScreens.ts";
import { mountControlRoom } from "./ui/controlRoom.ts";
import { mountEndScreen } from "./ui/endScreen.ts";
import { mountGameMenu, type MenuWording } from "./ui/gameMenu.ts";
import { mountTacticalPause } from "./ui/tacticalPause.ts";
import { mountTitleScreen } from "./ui/titleScreen.ts";
import "./ui/base.css";

const root = document.getElementById("app");
if (!root) throw new Error("#app missing");
const app: HTMLElement = root;

/**
 * Test-only hook: `?scenario=<id>&seed=<n>` replaces the first campaign engagement with a
 * short seeded scenario from `testScenarios`, so end-to-end tests are fast and deterministic.
 * Adding `&engagement=<n>` replaces engagement n (from 1) instead, and a new campaign starts
 * there with a fresh ship, so a test can reach the campaign's end quickly. In a skirmish every
 * round is that scenario. Progress and skirmish bests are then saved under separate keys so
 * tests never touch a real campaign.
 */
const params = new URLSearchParams(location.search);
const chosen = testScenarios[params.get("scenario") ?? ""];
// Test scenarios end at the last kill unless they ask for a repair window.
const testScenario = chosen && { repairWindow: 0, ...chosen };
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

if (campaign.length === 0) throw new Error("Campaign has no engagements");
/** Where a new campaign starts (0-based): engagement 1, or under the test hook its `engagement`. */
const hookEngagement = Math.trunc(Number(params.get("engagement") ?? 1)) || 1;
const startAt = testScenario ? Math.min(Math.max(hookEngagement, 1), campaign.length) - 1 : 0;
const engagements: readonly CampaignEngagement[] = testScenario
  ? campaign.map((engagement, i) =>
      i === startAt ? { ...engagement, scenario: testScenario } : engagement,
    )
  : campaign;

const store = createCampaignStore(
  browserStorage(),
  testScenario ? "starFortress.campaign.test" : undefined,
);
const difficulty = createDifficultySetting(browserStorage());
const skirmishRecords = createSkirmishRecords(
  browserStorage(),
  testScenario ? "starFortress.skirmish.test" : undefined,
);
/** A skirmish run waiting at its refit, kept so a reload there neither loses nor repeats it. */
const skirmishRun = createSkirmishRunStore(
  browserStorage(),
  testScenario ? "starFortress.skirmishRun.test" : undefined,
);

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
  const savedRun = skirmishRun.load();
  const runAtRefit = savedRun?.pending ? savedRun : null;
  mountTitleScreen(app, {
    difficulty,
    saved: resumable ? (engagements[resumable.next]?.scenario.name ?? null) : null,
    onStart: () => {
      startSound();
      store.clear();
      brief({ next: startAt, condition: freshCondition(), score: 0 });
    },
    onContinue: () => {
      startSound();
      if (resumable) brief(resumable);
    },
    onSkirmish: () => {
      startSound();
      skirmishRun.clear();
      playRound(startSkirmish(seed));
    },
    savedSkirmish: runAtRefit ? roundData(runAtRefit.round).name : null,
    onContinueSkirmish: () => {
      startSound();
      if (runAtRefit) roundRefit(runAtRefit);
    },
    skirmishBest: (level) => skirmishRecords.best(level),
  });
}

/**
 * Save progress and show what comes next: the refit if one is pending, else the briefing for the
 * next engagement, or the campaign's end.
 */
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
  const { pending } = progress;
  if (pending) {
    const name = engagement.scenario.name;
    mountRefit(app, {
      before: progress.condition,
      pending,
      next: { name, threats: knownThreats(engagement.scenario) },
      confirm: {
        label: `Proceed to ${name}`,
        onConfirm: (allocation) => {
          brief(confirmRefit(progress, allocation).progress);
        },
      },
    });
    return;
  }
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

/** Run the campaign engagement; when it is won, withdrawn or lost, show the end screen. */
function play(progress: CampaignProgress): void {
  const engagement = engagements[progress.next];
  if (!engagement) return;
  const level = difficulty.get();
  const scenario = engagementScenario(engagement.scenario, progress.condition, level);
  fight(scenario, (seed + progress.next) >>> 0, {
    // Restart replays the engagement from the condition the ship entered it in, like Retry.
    onRestart: () => {
      play(progress);
    },
    // Saved progress is kept, so the title screen offers Continue campaign.
    onAbandon: title,
    onEnd: (snapshot, outcome) => {
      const after = concludeEngagement(progress, snapshot, level);
      if (!after) {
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
      // A victory or withdrawal scores and moves on to the refit; a lost attempt is retried,
      // not banked. Saved now, so a reload at the end screen or the refit keeps the refit pending.
      store.save(after);
      mountEndScreen(app, outcome, level, [
        {
          label: "Continue",
          onClick: () => {
            brief(after);
          },
        },
      ]);
    },
  });
}

/** Round `round` of a skirmish; under the test hook, the test scenario. */
function roundData(round: number): Scenario {
  const data = skirmishRound(round);
  return testScenario ? { ...testScenario, id: data.id, name: data.name } : data;
}

/** End a skirmish run: keep its score if it is a best and show the run's end. */
function endRun(final: SkirmishRun): void {
  const level = difficulty.get();
  skirmishRun.clear();
  const newBest = skirmishRecords.record(level, final.score);
  mountSkirmishOver(app, {
    score: final.score,
    rounds: final.round - 1,
    seed: final.seed,
    difficulty: level,
    best: skirmishRecords.best(level) ?? final.score,
    newBest,
    onDone: title,
  });
}

/** The refit between skirmish rounds: confirm it for the next round, or end the run. */
function roundRefit(run: SkirmishRun): void {
  const { pending } = run;
  if (!pending) {
    playRound(run);
    return;
  }
  const next = roundData(run.round);
  mountRefit(app, {
    before: run.condition,
    pending,
    next: { name: next.name, threats: knownThreats(next) },
    extra: [skirmishScoreLine(run.score)],
    confirm: {
      label: "Next round",
      onConfirm: (allocation) => {
        skirmishRun.clear();
        playRound(confirmRoundRefit(run, allocation).run);
      },
    },
    actions: [
      {
        label: "End run",
        onClick: () => {
          endRun(run);
        },
      },
    ],
  });
}

/**
 * Run a skirmish round. A victory goes to the refit, where the player goes on to the next round
 * or ends the run; a withdrawal (its score banked) or a defeat ends the run. Under the test hook
 * every round is the test scenario.
 */
function playRound(run: SkirmishRun): void {
  const level = difficulty.get();
  const scenario = engagementScenario(roundData(run.round), run.condition, level);
  fight(scenario, roundSeed(run.seed, run.round), {
    onRestart: () => {
      playRound(run);
    },
    // Abandoning ends the run; the score banked in earlier rounds still counts towards the best.
    onAbandon: () => {
      skirmishRecords.record(level, run.score);
      title();
    },
    wording: {
      restart: "Restart round",
      restartQuestion: "Restart this round? Progress in it will be lost.",
      abandonQuestion:
        "Abandon this round and end the run? The score banked in earlier rounds still counts.",
    },
    onEnd: (snapshot, outcome) => {
      const after = concludeRound(run, snapshot, level);
      // A run at the refit is saved now, so a reload there keeps the refit pending.
      if (!after.ended) skirmishRun.save(after.run);
      mountEndScreen(app, outcome, level, [
        {
          label: after.ended ? "End run" : "Continue",
          onClick: () => {
            if (after.ended) endRun(after.run);
            else roundRefit(after.run);
          },
        },
      ]);
    },
  });
}

interface FightOptions {
  /** The in-game menu's restart, after teardown. */
  onRestart: () => void;
  /** The in-game menu's abandon, after teardown and with the ambience silenced. */
  onAbandon: () => void;
  /** The in-game menu's wording, if not the campaign's. */
  wording?: Partial<MenuWording>;
  /** The engagement ended: it is torn down and sound is suspended; show the end screen. */
  onEnd: (snapshot: Snapshot, outcome: NonNullable<Snapshot["outcome"]>) => void;
}

/** Run one engagement with the control room, cut-scenes, audio and in-game menu. */
function fight(scenario: Scenario, engagementSeed: number, options: FightOptions): void {
  const level = difficulty.get();
  setAudioSuspended(false);
  const session = createSession(scenario, engagementSeed);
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
    onRestart: () => {
      teardown();
      options.onRestart();
    },
    onAbandon: () => {
      teardown();
      silenceAmbience();
      options.onAbandon();
    },
    // Sound stops with the simulation while the menu is open.
    onOpenChange: (open) => {
      setAudioSuspended(open);
    },
    ...(options.wording && { wording: options.wording }),
  });
  const stopWatching = session.onFrame((snapshot) => {
    const outcome = snapshot.outcome;
    if (!outcome) return;
    // The scene of the ship's last moments (e.g. a magazine detonation) plays out first.
    if (stopCutscenes.playingFullScreen()) return;
    teardown();
    // Silent on the end screen and through the refit and briefing that follow.
    setAudioSuspended(true);
    options.onEnd(snapshot, outcome);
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
