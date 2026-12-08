import { createBrowserVoice } from "../announcer/voice/browser.ts";
import { createComms } from "../game/comms.ts";
import type { Session } from "../game/session.ts";
import { h } from "./dom.ts";
import type { PanelArea, PanelContext } from "./panel.ts";
import { panels } from "./panels/index.ts";
import { createContactSelection } from "./selection.ts";
import "./controlRoom.css";

const AREAS: readonly PanelArea[] = ["alert", "left", "centre", "right", "bottom", "helm"];

/**
 * Lays out every registered panel and feeds them the session's frames. Returns a function that
 * stops the feed and silences the officers' voices.
 */
export function mountControlRoom(root: HTMLElement, session: Session): () => void {
  const room = h("main", { class: "room", "data-testid": "control-room" });
  const areas = new Map(
    AREAS.map((area) => [area, h("div", { class: `area area-${area}` })] as const),
  );
  room.append(...areas.values());

  const comms = createComms(createBrowserVoice());
  const ctx: PanelContext = {
    comms,
    scenario: session.scenario,
    submit: (command) => {
      session.submit(command);
    },
    selection: createContactSelection(),
  };
  const mounted = panels.map((definition) => {
    const panel = definition.create(ctx);
    areas.get(definition.area)?.append(panel.element);
    return panel;
  });

  root.replaceChildren(room);
  const unsubscribe = session.onFrame((snapshot, events) => {
    comms.update(snapshot, events);
    if (snapshot.outcome) comms.stop();
    room.dataset.alert = snapshot.alert;
    room.dataset.brownout = String(snapshot.power.brownOut);
    for (const panel of mounted) panel.update(snapshot, events);
  });
  return () => {
    unsubscribe();
    comms.stop();
  };
}
