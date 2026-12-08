import type { Session } from "../game/session.ts";
import { h } from "./dom.ts";
import "./tacticalPause.css";

/**
 * Tactical pause (easiest difficulty only): a button and the P key stop simulated time while
 * the player keeps full use of the controls; orders queue and take effect on resume.
 * Returns a function that removes it.
 */
export function mountTacticalPause(root: HTMLElement, session: Session): () => void {
  const button = h(
    "button",
    { type: "button", class: "tactical-pause", "aria-pressed": "false" },
    "Pause",
  );
  const banner = h("div", { class: "pause-banner", role: "status", hidden: "" }, "Tactical pause");

  const toggle = (): void => {
    session.setPaused(!session.paused);
    button.setAttribute("aria-pressed", String(session.paused));
    button.textContent = session.paused ? "Resume" : "Pause";
    banner.hidden = !session.paused;
    document.body.dataset.paused = String(session.paused);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.code !== "KeyP" || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type === "text") return;
    event.preventDefault();
    toggle();
  };
  button.addEventListener("click", toggle);
  document.addEventListener("keydown", onKey);
  root.append(button, banner);
  return () => {
    document.removeEventListener("keydown", onKey);
    delete document.body.dataset.paused;
    button.remove();
    banner.remove();
  };
}
