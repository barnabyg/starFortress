import { volumeSettings } from "../audio/index.ts";
import { h } from "./dom.ts";
import { volumeControls } from "./volumeControls.ts";
import "./titleScreen.css";

/** The title screen. Calls `onStart` when the player chooses "Start campaign". */
export function mountTitleScreen(root: HTMLElement, onStart: () => void): void {
  const start = h("button", { type: "button", class: "start" }, "Start campaign");
  start.addEventListener("click", onStart, { once: true });
  root.replaceChildren(
    h(
      "main",
      { class: "title-screen" },
      h("h1", { class: "glow-c" }, "Star Fortress"),
      h("p", { class: "label" }, "Command the ship from its control room"),
      start,
      volumeControls(volumeSettings()),
    ),
  );
  start.focus();
}
