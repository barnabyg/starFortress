import type { Speaker } from "../announcer/manifest.ts";
import type { Comms } from "../game/comms.ts";
import { h, setText } from "./dom.ts";
import "./transcript.css";

const LABEL: Readonly<Record<Speaker, string>> = {
  tactical: "TAC",
  damageControl: "DC",
  helm: "HELM",
};

/**
 * The announcer transcript ticker (last lines, newest at the bottom, colour-coded by speaker)
 * and the "speaking" indicator beside it.
 */
export function transcriptTicker(comms: Comms): {
  ticker: HTMLElement;
  speaking: HTMLElement;
  update(): void;
} {
  const ticker = h("div", { class: "screen ticker mono", "data-testid": "transcript" });
  const who = h("div", { class: "label" });
  const wave = h("div", { class: "wave", "aria-hidden": "true" });
  for (let i = 0; i < 11; i += 1) wave.append(h("i", { style: `--i:${String(i)}` }));
  const speaking = h("div", { class: "speaking", "data-testid": "speaking" }, who, wave);
  let shownIds = "";

  return {
    ticker,
    speaking,
    update() {
      const lines = comms.transcript();
      const current = comms.current();
      const ids = `${lines.map((l) => l.id).join(",")}|${current?.id ?? ""}`;
      if (ids !== shownIds) {
        shownIds = ids;
        ticker.replaceChildren(
          ...lines.map((line, index) =>
            h(
              "div",
              {
                class: `line${index < lines.length - 1 ? " old" : ""}${line.id === current?.id ? " now" : ""}`,
                "data-testid": "transcript-line",
                "data-speaker": line.speaker,
              },
              h("span", { class: "spk" }, LABEL[line.speaker]),
              line.text,
            ),
          ),
        );
      }
      const speaker = comms.speaking();
      speaking.dataset.speaker = speaker ?? "none";
      setText(who, speaker ? `${LABEL[speaker]} speaking` : "");
    },
  };
}
