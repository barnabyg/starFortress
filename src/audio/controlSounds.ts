import type { ControlSound } from "./director.ts";

/** The part of a DOM element `controlSoundFor` needs; `Element` satisfies it. */
export interface ControlTarget {
  closest(selector: string): { getAttribute(name: string): string | null } | null;
}

/**
 * Which sound a control interaction makes. Listens at the document level so panels get
 * switch sounds without wiring each control. Runs in the capture phase, before the control's
 * own handler, so a guard cover's `aria-pressed` still shows its state before the click.
 */
export function controlSoundFor(
  eventType: "click" | "change",
  target: ControlTarget,
): ControlSound | null {
  if (eventType === "change") return target.closest('input[type="range"]') ? "slider" : null;
  const cover = target.closest(".guard-cover");
  if (cover) return cover.getAttribute("aria-pressed") === "true" ? "coverClose" : "coverLift";
  if (target.closest(".guard-switch")) return "guardedThrow";
  if (target.closest("button")) return "switch";
  return null;
}

/** Play control sounds for every click and slider release in `root`. Returns a detach. */
export function listenForControlSounds(
  root: Document | HTMLElement,
  play: (sound: ControlSound) => void,
): () => void {
  const handler = (event: Event): void => {
    if (!(event.target instanceof Element)) return;
    const type = event.type === "change" ? "change" : "click";
    const sound = controlSoundFor(type, event.target);
    if (sound) play(sound);
  };
  root.addEventListener("click", handler, true);
  root.addEventListener("change", handler, true);
  return () => {
    root.removeEventListener("click", handler, true);
    root.removeEventListener("change", handler, true);
  };
}
