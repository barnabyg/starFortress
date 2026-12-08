import { h, setText } from "./dom.ts";
import "./guardedSwitch.css";

export interface GuardedSwitchOptions {
  /** Text on the switch and its accessible name, e.g. "SCRAM". Also names the cover. */
  readonly label: string;
  /** Called when the player throws the switch with the cover lifted. */
  readonly onThrow: () => void;
}

export interface GuardedSwitch {
  readonly element: HTMLElement;
  /** Disable the whole control (cover closes) or enable it again. */
  setAvailable(available: boolean): void;
  /** Close the cover without throwing the switch, e.g. when the switch's target changes. */
  reset(): void;
  /**
   * Text on the switch face and its accessible name, e.g. the action the switch will take.
   * The cover keeps the name given by `label`.
   */
  setFace(text: string): void;
  /** Show the switch as engaged: cover flipped open and the face lit, e.g. "VENTED". */
  setEngaged(engaged: boolean): void;
}

/** A guarded switch's cover state, apart from the DOM. */
export interface GuardState {
  readonly lifted: boolean;
  readonly available: boolean;
}

export type GuardAction = "toggleCover" | "throw" | "reset" | "enable" | "disable";

export const initialGuardState: GuardState = { lifted: false, available: true };

/** Whether the switch under the cover can be thrown. */
export const canThrow = (state: GuardState): boolean => state.lifted && state.available;

/** The cover state after `action`. Throwing or resetting closes the cover; disabling does too. */
export function nextGuardState(state: GuardState, action: GuardAction): GuardState {
  switch (action) {
    case "toggleCover":
      return state.available ? { ...state, lifted: !state.lifted } : state;
    case "throw":
    case "reset":
      return state.lifted ? { ...state, lifted: false } : state;
    case "enable":
      return state.available ? state : { ...state, available: true };
    case "disable":
      return state.available || state.lifted ? { lifted: false, available: false } : state;
  }
}

/**
 * A two-step control for drastic actions (SCRAM, coolant dump, vent): lift the striped cover,
 * then throw the switch. The cover snaps shut after the switch is thrown.
 */
export function guardedSwitch({ label, onThrow }: GuardedSwitchOptions): GuardedSwitch {
  let state = initialGuardState;
  let engaged = false;
  const cover = h("button", { type: "button", class: "guard-cover" });
  const toggle = h("button", { type: "button", class: "guard-switch" }, label);
  const element = h("div", { class: "guarded" }, toggle, cover);

  const render = (): void => {
    element.classList.toggle("lifted", state.lifted);
    element.classList.toggle("engaged", engaged);
    cover.setAttribute("aria-label", `${state.lifted ? "Close" : "Lift"} ${label} cover`);
    cover.setAttribute("aria-pressed", String(state.lifted));
    cover.disabled = !state.available;
    toggle.disabled = !canThrow(state);
  };
  const apply = (action: GuardAction): void => {
    const next = nextGuardState(state, action);
    if (next === state) return;
    state = next;
    render();
  };

  cover.addEventListener("click", () => {
    apply("toggleCover");
  });
  toggle.addEventListener("click", () => {
    if (!canThrow(state)) return;
    onThrow();
    apply("throw");
  });
  render();

  return {
    element,
    setAvailable(next) {
      apply(next ? "enable" : "disable");
    },
    reset() {
      apply("reset");
    },
    setFace(text) {
      setText(toggle, text);
    },
    setEngaged(next) {
      if (next === engaged) return;
      engaged = next;
      render();
    },
  };
}
