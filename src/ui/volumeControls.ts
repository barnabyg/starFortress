import { audioBuses, type AudioBus, type VolumeSettings } from "../audio/index.ts";
import { h, setText } from "./dom.ts";
import "./volumeControls.css";

const labels: Record<AudioBus, string> = {
  voice: "Voice",
  effects: "Effects",
  ambience: "Ambience",
};

/** One slider per audio bus, 0–100 %, bound to the persisted volume settings. */
export function volumeControls(settings: VolumeSettings): HTMLElement {
  const rows = audioBuses.map((bus) => {
    const percent = Math.round(settings.get()[bus] * 100);
    const value = h("span", { class: "mono volume-value" }, `${String(percent)}%`);
    const input = h("input", {
      type: "range",
      min: 0,
      max: 100,
      step: 5,
      value: percent,
      "aria-label": `${labels[bus]} volume`,
      "data-testid": `volume-${bus}`,
    });
    input.addEventListener("input", () => {
      settings.set(bus, Number(input.value) / 100);
      setText(value, `${input.value}%`);
    });
    return h(
      "label",
      { class: "volume-row" },
      h("span", { class: "label" }, labels[bus]),
      input,
      value,
    );
  });
  return h(
    "fieldset",
    { class: "volume-controls" },
    h("legend", { class: "label" }, "Volume"),
    ...rows,
  );
}
