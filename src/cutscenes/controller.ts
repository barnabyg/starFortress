import type { Session } from "../game/session.ts";
import type { Snapshot } from "../engine/index.ts";
import { h, setText } from "../ui/dom.ts";
import { createDirector } from "./director.ts";
import type { PresentationPlan } from "./plan.ts";
import type { ShotRenderer } from "./renderer.ts";
import { cinematicsSetting, type CinematicsSetting } from "./settings.ts";
import { directorTuning } from "./tuning.ts";
import "./cutscene.css";

type RendererFactory = (canvas: HTMLCanvasElement) => ShotRenderer | null;

/** One surface a shot plays on: the full-screen stage or the camera-feed inset. */
interface Screen {
  canvas: HTMLCanvasElement;
  renderer: ShotRenderer | null | undefined;
  playing: { plan: PresentationPlan; start: number } | undefined;
}

/** Three.js is loaded on first use so the control room never waits for it. */
let rendererModule: Promise<RendererFactory | undefined> | undefined;
function loadRenderer(): Promise<RendererFactory | undefined> {
  rendererModule ??= import("./renderer.ts").then(
    (m) => m.createShotRenderer,
    () => undefined,
  );
  return rendererModule;
}

/** Tears the cut-scenes down when called. */
export interface CutsceneMount {
  (): void;
  /** A full-screen scene is on screen (until it ends or is skipped). */
  playingFullScreen(): boolean;
}

export interface CutsceneOptions {
  /** Keep a full-screen scene up until skipped (end-to-end tests). */
  holdFullScreen?: boolean;
  /** Called when the camera feed goes live from idle, e.g. to play its static cue. */
  onFeedLive?: () => void;
}

/**
 * Wires the cut-scene director to a session: full-screen scenes (letterboxed, simulation
 * slowed, any key skips) and camera-feed scenes in a picture-in-picture inset on the tactical
 * plot, which appears only while a scene plays, with a LIVE light and a border flash. Without
 * WebGL the scenes still play, slow-motion and skip included, showing only caption and
 * subtitle. Returns a function that tears everything down, which also says whether a
 * full-screen scene is still playing (so the end screen can wait for the last one).
 */
export function mountCutscenes(
  root: HTMLElement,
  session: Session,
  setting: CinematicsSetting = cinematicsSetting,
  options: CutsceneOptions = {},
): CutsceneMount {
  const director = createDirector({ cinematics: () => setting.get() });
  let factory: RendererFactory | undefined;
  let rendererState: "loading" | "ready" | "webgl" | "none" = "loading";
  void loadRenderer().then((loaded) => {
    factory = loaded;
    rendererState = loaded ? "ready" : "none";
  });

  const caption = h("div", { class: "cutscene-caption mono", "data-testid": "cutscene-caption" });
  const speaker = h("div", { class: "cutscene-speaker" });
  const subtitle = h("div", { class: "cutscene-subtitle", "data-testid": "cutscene-subtitle" });
  const stageCanvas = h("canvas", { class: "cutscene-canvas" });
  const overlay = h(
    "div",
    {
      class: "cutscene",
      role: "dialog",
      "aria-modal": "true",
      "aria-label": "Cut-scene",
      "data-testid": "cutscene",
    },
    h("div", { class: "cutscene-bar cutscene-top" }, caption),
    h("div", { class: "cutscene-stage" }, stageCanvas),
    h(
      "div",
      { class: "cutscene-bar cutscene-bottom" },
      speaker,
      subtitle,
      h("div", { class: "cutscene-skip label" }, "Any key to skip"),
    ),
  );
  overlay.hidden = true;
  root.append(overlay);

  const feedCanvas = h("canvas", { class: "feed-canvas" });
  const feedCaption = h("div", { class: "feed-caption mono", "data-testid": "feed-caption" });
  const feedHost = h(
    "div",
    {
      class: "feed-pip",
      role: "img",
      "aria-label": "Camera feed",
      "data-testid": "camera-feed-screen",
    },
    feedCanvas,
    feedCaption,
    h("div", { class: "feed-live mono" }, h("span", { class: "feed-tally" }), "LIVE"),
  );
  feedHost.hidden = true;
  root.querySelector('[data-testid="tactical-plot"]')?.append(feedHost);

  const stage: Screen = { canvas: stageCanvas, renderer: undefined, playing: undefined };
  const feed: Screen = { canvas: feedCanvas, renderer: undefined, playing: undefined };

  /** Create the screen's renderer once Three.js has loaded. Undefined while still loading. */
  const rendererFor = (screen: Screen): ShotRenderer | null | undefined => {
    if (screen.renderer === undefined && factory) {
      screen.renderer = factory(screen.canvas);
      rendererState = screen.renderer ? "webgl" : "none";
      if (screen.playing) screen.renderer?.play(screen.playing.plan);
    }
    return screen.renderer;
  };

  const start = (screen: Screen, plan: PresentationPlan): void => {
    screen.playing = { plan, start: performance.now() };
    rendererFor(screen)?.play(plan);
  };

  const endFullScreen = (): void => {
    if (!stage.playing) return;
    stage.playing = undefined;
    overlay.hidden = true;
    delete overlay.dataset.shot;
    session.setTimeScale(1);
  };

  const playFullScreen = (plan: PresentationPlan): void => {
    start(stage, plan);
    overlay.hidden = false;
    overlay.dataset.shot = plan.shot;
    setText(caption, plan.caption);
    setText(speaker, plan.subtitle.speaker.toUpperCase());
    setText(subtitle, `“${plan.subtitle.text}”`);
    session.setTimeScale(directorTuning.slowMotionScale);
  };

  const playFeed = (plan: PresentationPlan): void => {
    const wasIdle = !feed.playing;
    start(feed, plan);
    feedHost.hidden = false;
    feedHost.dataset.shot = plan.shot;
    setText(feedCaption, plan.caption);
    if (wasIdle) {
      // Restart the border flash: drop the attribute, force a style flush, set it again.
      delete feedHost.dataset.flash;
      feedHost.getBoundingClientRect();
      feedHost.dataset.flash = "";
      options.onFeedLive?.();
    }
  };

  const onKey = (event: KeyboardEvent): void => {
    if (!stage.playing) return;
    // The skip key must not also reach the control room's shortcuts.
    event.preventDefault();
    event.stopImmediatePropagation();
    endFullScreen();
  };
  window.addEventListener("keydown", onKey, { capture: true });
  overlay.addEventListener("pointerdown", endFullScreen);

  const draw = (screen: Screen, snapshot: Snapshot, now: number): number | undefined => {
    if (!screen.playing) return undefined;
    const elapsed = (now - screen.playing.start) / 1000;
    rendererFor(screen)?.render(snapshot, elapsed);
    return elapsed;
  };

  const unsubscribe = session.onFrame((snapshot, events) => {
    for (const plan of director.direct(events, snapshot)) {
      if (plan.display === "fullScreen") playFullScreen(plan);
      else playFeed(plan);
    }
    const now = performance.now();
    const stageElapsed = draw(stage, snapshot, now);
    if (
      !options.holdFullScreen &&
      stage.playing &&
      stageElapsed !== undefined &&
      stageElapsed >= stage.playing.plan.duration
    ) {
      endFullScreen();
    }
    overlay.dataset.renderer = rendererState;
    // The feed is hidden behind a full-screen scene; it carries on once that ends.
    if (!stage.playing) {
      const feedElapsed = draw(feed, snapshot, now);
      if (feed.playing && feedElapsed !== undefined && feedElapsed >= feed.playing.plan.duration) {
        feed.playing = undefined;
        feedHost.hidden = true;
        delete feedHost.dataset.shot;
        delete feedHost.dataset.flash;
        setText(feedCaption, "");
      }
    }
  });

  const teardown = (): void => {
    unsubscribe();
    window.removeEventListener("keydown", onKey, { capture: true });
    endFullScreen();
    overlay.remove();
    feedHost.remove();
    stage.renderer?.dispose();
    feed.renderer?.dispose();
  };
  return Object.assign(teardown, { playingFullScreen: () => stage.playing !== undefined });
}
