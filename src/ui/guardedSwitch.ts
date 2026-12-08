import { h } from "./dom.ts";
import "./guardedSwitch.css";

export interface GuardedSwitchOptions {
  /** Text on the switch and its accessible name, e.g. "SCRAM". */
  readonly label: string;
  /** Called when the player throws the switch with the cover lifted. */
  readonly onThrow: () => void;
}

export interface GuardedSwitch {
  readonly element: HTMLElement;
  /** Disable the whole control (cover closes) or enable it again. */
  setAvailable(available: boolean): void;
}

/**
 * A two-step control for drastic actions (SCRAM, coolant dump, vent): lift the striped cover,
 * then throw the switch. The cover snaps shut after the switch is thrown.
 */
export function guardedSwitch({ label, onThrow }: GuardedSwitchOptions): GuardedSwitch {
  let lifted = false;
  let available = true;
  const cover = h("button", { type: "button", class: "guard-cover" });
  const toggle = h("button", { type: "button", class: "guard-switch" }, label);
  const element = h("div", { class: "guarded" }, toggle, cover);

  const render = (): void => {
    element.classList.toggle("lifted", lifted);
    cover.setAttribute("aria-label", `${lifted ? "Close" : "Lift"} ${label} cover`);
    cover.setAttribute("aria-pressed", String(lifted));
    cover.disabled = !available;
    toggle.disabled = !lifted || !available;
  };

  cover.addEventListener("click", () => {
    lifted = !lifted;
    render();
  });
  toggle.addEventListener("click", () => {
    if (!lifted || !available) return;
    onThrow();
    lifted = false;
    render();
  });
  render();

  return {
    element,
    setAvailable(next) {
      if (next === available) return;
      available = next;
      if (!available) lifted = false;
      render();
    },
  };
}
