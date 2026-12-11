import type { Session } from "../game/session.ts";
import { h } from "./dom.ts";
import "./gameMenu.css";

export interface GameMenuOptions {
  /** "Restart engagement", after confirmation. The menu is already closed. */
  onRestart: () => void;
  /** "Abandon to title", after confirmation. The menu is already closed. */
  onAbandon: () => void;
  /** The menu opened (true) or closed (false). */
  onOpenChange?: (open: boolean) => void;
  /** Wording for play other than the campaign, e.g. skirmish rounds. */
  wording?: Partial<MenuWording>;
}

export interface MenuWording {
  /** The restart option, e.g. "Restart engagement". */
  restart: string;
  restartQuestion: string;
  abandonQuestion: string;
}

const CAMPAIGN_WORDING: MenuWording = {
  restart: "Restart engagement",
  restartQuestion: "Restart this engagement? Progress in it will be lost.",
  abandonQuestion:
    "Abandon this engagement and return to the title screen? Saved progress is kept.",
};

type Confirming = "restart" | "abandon";

const CONFIRM_LABELS: Record<Confirming, string> = {
  restart: "Confirm restart",
  abandon: "Confirm abandon",
};

/**
 * The in-game menu: a Menu button and the Esc key open it over the control room, pausing the
 * simulation on every difficulty (main.ts also suspends sound via `onOpenChange`). It offers Resume, Restart engagement (or the given `wording`) and Abandon to title;
 * the last two ask for confirmation. Closing restores the pause state from before it opened,
 * so a tactical pause stays on. While it is open no key reaches the control room's shortcuts.
 * Returns a function that removes it.
 */
export function mountGameMenu(
  root: HTMLElement,
  session: Session,
  options: GameMenuOptions,
): () => void {
  const button = h(
    "button",
    {
      type: "button",
      class: "game-menu-button",
      "aria-haspopup": "dialog",
      "aria-expanded": "false",
    },
    "Menu",
  );
  const card = h("div", { class: "game-menu-card" });
  const overlay = h(
    "div",
    {
      class: "game-menu",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": "game-menu-title",
    },
    card,
  );

  const wording = { ...CAMPAIGN_WORDING, ...options.wording };
  let open = false;
  let pausedBefore = false;
  let confirming: Confirming | undefined;

  const action = (label: string, onClick: () => void, kind = "option"): HTMLButtonElement => {
    const el = h("button", { type: "button", class: `game-menu-${kind}` }, label);
    el.addEventListener("click", onClick);
    return el;
  };

  const render = (): void => {
    const title = h("h1", { id: "game-menu-title", class: "game-menu-title" }, "Paused");
    if (!confirming) {
      card.replaceChildren(
        title,
        action("Resume", close),
        action(wording.restart, () => {
          ask("restart");
        }),
        action("Abandon to title", () => {
          ask("abandon");
        }),
      );
    } else {
      const choice = confirming;
      const question = choice === "restart" ? wording.restartQuestion : wording.abandonQuestion;
      const confirmLabel = CONFIRM_LABELS[choice];
      card.replaceChildren(
        title,
        h("p", { class: "game-menu-question" }, question),
        action(
          confirmLabel,
          () => {
            close();
            if (choice === "restart") options.onRestart();
            else options.onAbandon();
          },
          "option danger",
        ),
        action("Cancel", () => {
          ask(undefined);
        }),
      );
    }
    card.querySelector("button")?.focus();
  };

  const ask = (next: Confirming | undefined): void => {
    confirming = next;
    render();
  };

  function show(): void {
    if (open) return;
    open = true;
    pausedBefore = session.paused;
    session.setPaused(true);
    confirming = undefined;
    root.append(overlay);
    button.setAttribute("aria-expanded", "true");
    options.onOpenChange?.(true);
    render();
  }

  function close(): void {
    if (!open) return;
    open = false;
    session.setPaused(pausedBefore);
    overlay.remove();
    button.setAttribute("aria-expanded", "false");
    options.onOpenChange?.(false);
    button.focus();
  }

  // Document capture phase: after the cut-scene's window-capture skip listener (which swallows
  // the key while a full-screen scene plays), before any control-room shortcut.
  const onKey = (event: KeyboardEvent): void => {
    if (!open) {
      if (event.key !== "Escape" || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      show();
      return;
    }
    // Keys still do their default action (Tab moves focus, Enter and Space press buttons) but
    // never reach the control room's handlers.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (confirming) ask(undefined);
      else close();
    } else if (event.key === "Tab") {
      // Keep focus inside the dialog.
      const buttons = [...card.querySelectorAll("button")];
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !card.contains(active))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (active === last || !card.contains(active))) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  button.addEventListener("click", show);
  document.addEventListener("keydown", onKey, { capture: true });
  root.append(button);
  return () => {
    document.removeEventListener("keydown", onKey, { capture: true });
    if (open) {
      session.setPaused(pausedBefore);
      options.onOpenChange?.(false);
    }
    open = false;
    button.remove();
    overlay.remove();
  };
}
