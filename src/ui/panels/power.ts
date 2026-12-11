import {
  busSystemIds,
  powerTuning,
  type BusSystemId,
  type ReactorMode,
  type Snapshot,
} from "../../engine/index.ts";
import { h, s, setText } from "../dom.ts";
import { guardedSwitch } from "../guardedSwitch.ts";
import type { PanelContext, PanelDefinition } from "../panel.ts";
import "./power.css";

const busLabels: Record<BusSystemId, string> = {
  shieldBow: "Shld bow",
  shieldStarboard: "Shld stbd",
  shieldPort: "Shld port",
  shieldStern: "Shld stern",
  pd: "PD",
  rail: "Rail",
  launchers: "Launchers",
  lance: "Lance",
  drive: "Drive",
  sensors: "Sensors",
  lifeSupport: "Life sup",
  damageControl: "Dmg ctrl",
  ftl: "FTL",
};

/** Column heads under the bus sliders: four characters at most, so 13 columns fit. */
const busShortLabels: Record<BusSystemId, string> = {
  shieldBow: "BOW",
  shieldStarboard: "STBD",
  shieldPort: "PORT",
  shieldStern: "STRN",
  pd: "PD",
  rail: "RAIL",
  launchers: "MSL",
  lance: "LNC",
  drive: "DRV",
  sensors: "SENS",
  lifeSupport: "LIFE",
  damageControl: "DC",
  ftl: "FTL",
};

const modes: readonly { mode: ReactorMode; label: string }[] = [
  { mode: "standby", label: "STBY" },
  { mode: "nominal", label: "NOM" },
  { mode: "overdrive", label: "OVR" },
];

/** Output shown as a percentage of nominal, as on the reactor dial. */
const outputPercent = (output: number): number =>
  Math.round((output / powerTuning.modeOutput.nominal) * 100);

function reactorStatusText(snapshot: Snapshot): string {
  const { reactor } = snapshot.power;
  switch (reactor.status) {
    case "online":
      return reactor.mode.toUpperCase();
    case "scrammed":
      return "SCRAM";
    case "restarting": {
      const remaining = Math.max(0, Math.ceil((reactor.restartAt ?? 0) - snapshot.time));
      return `RESTART ${String(remaining)}s`;
    }
    case "breached":
      return "BREACH";
  }
}

/** Dial from 0 to overdrive output across a 240° sweep. */
function reactorDial(): { element: SVGSVGElement; set(output: number): void } {
  const sweep = 240;
  const start = -120;
  const radius = 52;
  const point = (deg: number, r: number): string => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return `${(70 + r * Math.cos(rad)).toFixed(1)} ${(70 + r * Math.sin(rad)).toFixed(1)}`;
  };
  const arc = (from: number, to: number): string =>
    `M ${point(from, radius)} A ${String(radius)} ${String(radius)} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, radius)}`;
  const max = powerTuning.modeOutput.overdrive;
  const nominalAt = start + (sweep * powerTuning.modeOutput.nominal) / max;
  const needle = s("line", { x1: 70, y1: 70, x2: 70, y2: 24, class: "needle" });
  const element = s(
    "svg",
    { viewBox: "0 0 140 120", class: "dial", "aria-hidden": "true" },
    s("path", { d: arc(start, nominalAt), class: "dial-safe" }),
    s("path", { d: arc(nominalAt, start + sweep), class: "dial-hot" }),
    needle,
    s("circle", { cx: 70, cy: 70, r: 7, class: "hub" }),
  );
  return {
    element,
    set(output) {
      const deg = start + (sweep * Math.min(output, max)) / max;
      needle.setAttribute("transform", `rotate(${deg.toFixed(1)} 70 70)`);
    },
  };
}

function bar(
  label: string,
  tone: string,
): { element: HTMLElement; set(fraction: number, text: string): void } {
  const fill = h("div", { class: `fill ${tone}` });
  const value = h("span", { class: "mono value" });
  return {
    element: h(
      "div",
      { class: "bar-row" },
      h("span", { class: "label" }, label),
      h("div", { class: "bar" }, fill),
      value,
    ),
    set(fraction, text) {
      fill.style.width = `${String(Math.round(Math.max(0, Math.min(1, fraction)) * 100))}%`;
      setText(value, text);
    },
  };
}

function busSlider(id: BusSystemId, ctx: PanelContext) {
  const value = h("span", { class: "mono slider-value", "data-testid": `bus-value-${id}` });
  const input = h("input", {
    type: "range",
    min: 0,
    max: powerTuning.maxAllocation,
    step: 1,
    class: "slider",
    "aria-label": `${busLabels[id]} power`,
    "data-testid": `bus-slider-${id}`,
  });
  input.addEventListener("input", () => {
    setText(value, input.value);
    ctx.submit({ type: "setBusAllocation", system: id, power: Number(input.value) });
  });
  const element = h(
    "div",
    { class: "bus-line", "data-system": id },
    value,
    input,
    h("span", { class: "bus-label", title: busLabels[id] }, busShortLabels[id]),
  );
  return {
    element,
    update(allocation: number, powered: boolean) {
      element.classList.toggle("shed", !powered);
      if (document.activeElement === input) return;
      const text = String(allocation);
      if (input.value !== text) input.value = text;
      setText(value, text);
    },
  };
}

/** Drag-to-reorder brown-out priority list. Arrow keys move the focused item. */
function priorityList(ctx: PanelContext) {
  const list = h("ol", { class: "priority", "aria-label": "Brown-out priority" });
  let order: BusSystemId[] = [];
  let dragging: BusSystemId | undefined;

  const submit = (next: BusSystemId[]): void => {
    order = next;
    ctx.submit({ type: "setBrownOutPriority", order: [...next] });
  };
  const move = (id: BusSystemId, to: number): BusSystemId[] => {
    const next = order.filter((other) => other !== id);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, id);
    return next;
  };

  const items = new Map(
    busSystemIds.map((id) => {
      const item = h(
        "li",
        {
          draggable: "true",
          tabindex: 0,
          "data-testid": "priority-item",
          "data-system": id,
          "aria-label": `${busLabels[id]}; arrow keys to reorder`,
        },
        h("span", { class: "rank mono" }),
        h("span", { class: "name" }, busLabels[id]),
      );
      item.addEventListener("dragstart", (event) => {
        dragging = id;
        event.dataTransfer?.setData("text/plain", id);
      });
      item.addEventListener("dragend", () => {
        dragging = undefined;
      });
      item.addEventListener("dragover", (event) => {
        if (dragging !== undefined) event.preventDefault();
      });
      item.addEventListener("drop", (event) => {
        event.preventDefault();
        if (dragging === undefined || dragging === id) return;
        submit(move(dragging, order.indexOf(id)));
        dragging = undefined;
      });
      item.addEventListener("keydown", (event) => {
        const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
        if (delta === 0) return;
        event.preventDefault();
        submit(move(id, order.indexOf(id) + delta));
        render();
        item.focus();
      });
      return [id, item] as const;
    }),
  );

  const render = (): void => {
    const ordered = order.flatMap((id) => {
      const item = items.get(id);
      return item ? [item] : [];
    });
    ordered.forEach((item, index) => {
      const rank = item.querySelector(".rank");
      if (rank) setText(rank, String(index + 1));
    });
    const current = [...list.children];
    if (ordered.some((item, index) => current[index] !== item)) list.replaceChildren(...ordered);
  };

  return {
    element: list,
    update(snapshot: Snapshot) {
      const next = snapshot.power.priority;
      if (dragging === undefined && next.join() !== order.join()) {
        order = [...next];
        render();
      }
      for (const [id, item] of items) {
        item.classList.toggle("shed", !snapshot.power.bus[id].powered);
      }
    },
  };
}

/** Left panel: reactor, battery and capacitors, bus sliders, brown-out priority and SCRAM. */
export const powerPanel: PanelDefinition = {
  id: "power",
  area: "left",
  create(ctx) {
    const status = h("span", { class: "label glow-a", "data-testid": "reactor-status" });
    const dial = reactorDial();
    const output = h("div", { class: "mono glow-a dial-value", "data-testid": "reactor-output" });

    const outputBar = bar("Output", "amber");
    const containBar = bar("Contain", "red");
    const batteryBar = bar("Battery", "cyan");
    const capBar = bar("Lance cap", "violet");

    const modeButtons = modes.map(({ mode, label }) => {
      const button = h(
        "button",
        { type: "button", class: "mode", "data-mode": mode, "aria-label": `Reactor ${mode}` },
        label,
      );
      button.addEventListener("click", () => {
        ctx.submit({ type: "setReactorMode", mode });
      });
      return button;
    });
    const scram = guardedSwitch({
      label: "SCRAM",
      onThrow: () => {
        ctx.submit({ type: "scram" });
      },
    });

    const demand = h("span", { class: "glow-a", "data-testid": "bus-demand" });
    const supply = h("span", { class: "glow-c", "data-testid": "bus-supply" });
    const flow = h("span", { class: "flow" });

    const sliders = busSystemIds.map((id) => [id, busSlider(id, ctx)] as const);
    const priority = priorityList(ctx);

    const element = h(
      "section",
      { class: "panel power-panel", "aria-label": "Reactor and power", "data-panel": "power" },
      h("div", { class: "title" }, h("span", {}, "Reactor & power"), status),
      h(
        "div",
        { class: "reactor" },
        h("div", { class: "dial-wrap", title: "Reactor output" }, dial.element, output),
        h(
          "div",
          { class: "bars" },
          outputBar.element,
          containBar.element,
          batteryBar.element,
          capBar.element,
        ),
      ),
      h(
        "div",
        { class: "reactor-controls" },
        h("div", { class: "modes", role: "group", "aria-label": "Reactor mode" }, ...modeButtons),
        scram.element,
      ),
      h(
        "div",
        { class: "screen readout mono" },
        h("span", {}, "DEMAND ", demand),
        h("span", {}, "SUPPLY ", supply, " + BAT"),
        flow,
      ),
      h("div", { class: "screen bus" }, ...sliders.map(([, slider]) => slider.element)),
      h("div", { class: "label priority-label" }, "Brown-out priority · bottom drops first"),
      priority.element,
    );

    return {
      element,
      update(snapshot) {
        const { power } = snapshot;
        const { reactor, battery, capacitor } = power;

        setText(status, reactorStatusText(snapshot));
        status.className = `label ${reactor.status === "online" && reactor.mode !== "overdrive" ? "glow-a" : "glow-r"}`;
        dial.set(reactor.output);
        setText(output, `${String(outputPercent(reactor.output))}%`);

        outputBar.set(
          reactor.output / powerTuning.modeOutput.overdrive,
          String(Math.round(reactor.output)),
        );
        containBar.set(
          reactor.containmentStress,
          `${String(Math.round(reactor.containmentStress * 100))}%`,
        );
        batteryBar.set(
          battery.charge / battery.capacity,
          `${String(Math.round((battery.charge / battery.capacity) * 100))}%`,
        );
        capBar.set(
          capacitor.charge / capacitor.capacity,
          `${String(Math.round((capacitor.charge / capacitor.capacity) * 100))}%`,
        );

        for (const button of modeButtons) {
          button.setAttribute("aria-pressed", String(button.dataset.mode === reactor.mode));
        }
        scram.setAvailable(reactor.status === "online" || reactor.status === "restarting");

        setText(demand, String(Math.round(power.demand)));
        setText(supply, String(Math.round(reactor.output)));
        const net = Math.round(power.batteryFlow);
        setText(
          flow,
          net < 0 ? `▼ ${String(net)} PU/s` : net > 0 ? `▲ +${String(net)} PU/s` : "± 0 PU/s",
        );
        flow.className = `flow ${net < 0 ? "glow-r" : "glow-c"}`;
        element.classList.toggle("overdrawn", power.demand > reactor.output);

        for (const [id, slider] of sliders) {
          const line = power.bus[id];
          slider.update(line.allocation, line.powered);
        }
        priority.update(snapshot);
      },
    };
  },
};
