import {
  compartmentIds,
  compartments,
  dcTeamIds,
  isSystemRunning,
  type CompartmentId,
  type CompartmentSystemId,
  type DcTeamId,
  type DeepReadonly,
  type DcTeam,
  type Snapshot,
} from "../../engine/index.ts";
import { h, s, setText } from "../dom.ts";
import { guardedSwitch } from "../guardedSwitch.ts";
import type { PanelDefinition } from "../panel.ts";
import "./damageControl.css";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Schematic layout, bow to the right, starboard at the top (as in the mock-up). */
const rows = { top: 50, mid: 102, bottom: 154 } as const;
const rowHeight = 47;
const layout: Record<CompartmentId, Rect> = {
  shieldGenStern: { x: 42, y: rows.mid, w: 50, h: rowHeight },
  aftBattery: { x: 97, y: rows.top, w: 110, h: rowHeight },
  engineering: { x: 97, y: rows.mid, w: 110, h: rowHeight },
  pdAft: { x: 97, y: rows.bottom, w: 110, h: rowHeight },
  lifeSupport: { x: 212, y: rows.top, w: 110, h: rowHeight },
  reactor: { x: 212, y: rows.mid, w: 110, h: rowHeight },
  crewDeckA: { x: 327, y: rows.top, w: 125, h: rowHeight },
  hangar: { x: 327, y: rows.mid, w: 125, h: rowHeight },
  crewDeckB: { x: 327, y: rows.bottom, w: 125, h: rowHeight },
  shieldGenStarboard: { x: 457, y: rows.top, w: 110, h: rowHeight },
  forwardBattery: { x: 457, y: rows.mid, w: 110, h: rowHeight },
  shieldGenPort: { x: 457, y: rows.bottom, w: 110, h: rowHeight },
  pdForward: { x: 572, y: rows.top, w: 105, h: rowHeight },
  bridge: { x: 572, y: rows.mid, w: 105, h: rowHeight },
  shieldGenBow: { x: 682, y: rows.top + 6, w: 95, h: rowHeight - 6 },
  sensors: { x: 682, y: rows.mid, w: 95, h: rowHeight },
  magazine: { x: 572, y: rows.bottom, w: 105, h: rowHeight },
};

/** Names too long for their box on the schematic. */
const shortNames: Partial<Record<CompartmentId, string>> = {
  shieldGenStern: "AFT SG",
  shieldGenBow: "SHLD BOW",
  shieldGenStarboard: "SHLD STBD",
  shieldGenPort: "SHLD PORT",
  lifeSupport: "LIFE SUP",
};

const hullPath = "M 18 126 L 90 40 L 690 38 L 800 58 L 880 126 L 800 194 L 690 212 L 90 210 Z";

const systemLabels: Record<CompartmentSystemId, string> = {
  shieldBow: "SHIELD BOW",
  shieldStarboard: "SHIELD STBD",
  shieldPort: "SHIELD PORT",
  shieldStern: "SHIELD STERN",
  pd: "PD",
  rail: "RAIL",
  launchers: "LAUNCHERS",
  lance: "LANCE",
  drive: "DRIVE",
  sensors: "SENSORS",
  lifeSupport: "LIFE SUPPORT",
  damageControl: "DC",
  ftl: "FTL",
  reactor: "REACTOR",
};

type CompartmentView = DeepReadonly<Snapshot["damageControl"]["compartments"][CompartmentId]>;

const pct = (value: number): string => `${String(Math.round(value * 100))}%`;

function stateOf(room: CompartmentView): string {
  if (room.vented) return "vented";
  if (room.flooded) return "flooded";
  if (room.fire > 0) return "fire";
  if (room.damage > 0) return "damaged";
  return "ok";
}

/**
 * Cook-off, boarders, fire or damage, most pressing first (a fire still shows in the room's
 * colour); the pressure doors have their own marker (`doorsOf`).
 */
function statusLine(room: CompartmentView): string {
  if (room.cookOff !== null) return `COOK-OFF ${String(Math.ceil(room.cookOff))}s`;
  if (room.boarders > 0) return `BOARDERS ${String(room.boarders)}`;
  if (room.fire > 0) return `FIRE ${pct(room.fire)}`;
  if (room.damage > 0) return `DAMAGED ${pct(room.damage)}`;
  return "";
}

type Doors = "vented" | "flooded" | "sealed" | "open";

/**
 * A vented or flooded compartment is sealed too; opening its doors repressurises it or clears
 * the gas.
 */
function doorsOf(room: CompartmentView): Doors {
  if (room.vented) return "vented";
  if (room.flooded) return "flooded";
  return room.sealed ? "sealed" : "open";
}

const doorMarkers: Record<Doors, string> = {
  vented: "VENTED",
  flooded: "FLOODED",
  sealed: "SEALED",
  open: "",
};

/** What throwing the seal switch will do to the compartment's doors. */
const sealFaces: Record<Doors, string> = {
  vented: "REPRESSURISE",
  flooded: "CLEAR GAS",
  sealed: "OPEN DOORS",
  open: "SEAL DOORS",
};

function formatEta(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

function teamText(team: DeepReadonly<DcTeam>, time: number): string {
  const where = compartments[team.location].label.toUpperCase();
  switch (team.status) {
    case "lost":
      return `TEAM ${team.id} · LOST`;
    case "moving": {
      const to = team.destination ? compartments[team.destination].label.toUpperCase() : where;
      return `TEAM ${team.id} → ${to} · ETA ${formatEta((team.arrivesAt ?? time) - time)}`;
    }
    case "repelling":
      return `TEAM ${team.id} · REPELLING BOARDERS · ${where}`;
    case "firefighting":
      return `TEAM ${team.id} · FIREFIGHTING · ${where}`;
    case "repairing":
      return `TEAM ${team.id} · REPAIRING · ${where}`;
    case "idle":
      return `TEAM ${team.id} · RESERVE · ${where}`;
  }
}

/** Where team `index` waits in compartment `rect`: a row of tokens along its bottom edge. */
const tokenSpot = (rect: Rect, index: number): { x: number; y: number } => ({
  x: rect.x + rect.w - 13 - index * 25,
  y: rect.y + rect.h - 12,
});

/**
 * Bottom panel: the damage-control schematic. Compartments coloured by state with crew
 * counts; DC team tokens to drag (or click, then click a compartment) to dispatch; guarded
 * vent, flood and seal switches for the selected compartment; crew total and effectiveness.
 * A burning magazine shows its cook-off countdown in place of the fire; a boarded compartment
 * is outlined and shows how many boarders are in it.
 */
export const damageControlPanel: PanelDefinition = {
  id: "damage-control",
  area: "bottom",
  create(ctx) {
    let selected: CompartmentId = "engineering";
    let armedTeam: DcTeamId | null = null;
    let dragging: DcTeamId | null = null;
    let latest: Snapshot | null = null;
    /**
     * Compartments whose vent was refused: the reason shows by the VENT switch whenever one is
     * selected, until its systems are all down (or it is vented).
     */
    const refused = new Set<CompartmentId>();

    const dispatch = (team: DcTeamId, compartment: CompartmentId): void => {
      ctx.submit({ type: "moveDcTeam", team, compartment });
      armedTeam = null;
    };

    const crewTotal = h("span", { class: "mono glow-c", "data-testid": "crew-total" });
    const crewEffect = h("span", { class: "label", "data-testid": "crew-effectiveness" });

    // --- schematic ---
    const fireHatch = s(
      "pattern",
      {
        id: "dc-fire",
        width: 10,
        height: 10,
        patternUnits: "userSpaceOnUse",
        patternTransform: "rotate(45)",
      },
      s("rect", { width: 10, height: 10, fill: "#4a1405" }),
      s("rect", { width: 5, height: 10, fill: "#a8320a" }),
    );
    const svg = s(
      "svg",
      {
        viewBox: "12 34 872 182",
        preserveAspectRatio: "xMidYMid meet",
        class: "dc-schematic",
      },
      s("defs", {}, fireHatch),
      s("path", { d: hullPath, class: "dc-hull" }),
    );

    const rooms = new Map<
      CompartmentId,
      { group: SVGGElement; status: SVGTextElement; doors: SVGTextElement; crew: SVGTextElement }
    >();
    for (const id of compartmentIds) {
      const rect = layout[id];
      const cx = rect.x + rect.w / 2;
      // Three lines, large enough to read at 1280×720: name, fire or damage, then the pressure
      // doors' marker when they are shut, or else the crew.
      const status = s("text", { x: cx, y: rect.y + rect.h / 2 + 6, class: "dc-status" });
      const doors = s("text", { x: cx, y: rect.y + rect.h - 3, class: "dc-doors" });
      const crew = s("text", { x: cx, y: rect.y + rect.h - 3, class: "dc-crew" });
      const group = s(
        "g",
        {
          class: "dc-room",
          role: "button",
          tabindex: 0,
          "aria-label": `${compartments[id].label} compartment`,
          "data-compartment": id,
          "data-testid": `compartment-${id}`,
        },
        s("rect", { x: rect.x, y: rect.y, width: rect.w, height: rect.h, rx: 2 }),
        s(
          "text",
          { x: cx, y: rect.y + 14, class: "dc-name" },
          shortNames[id] ?? compartments[id].label.toUpperCase(),
        ),
        status,
        doors,
        crew,
      );
      const choose = (): void => {
        if (armedTeam) dispatch(armedTeam, id);
        else if (id !== selected) {
          selected = id;
          // A cover lifted for the last compartment must not carry over to this one.
          vent.reset();
          flood.reset();
          seal.reset();
        }
        render();
      };
      group.addEventListener("click", choose);
      group.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        choose();
      });
      svg.append(group);
      rooms.set(id, { group, status, doors, crew });
    }

    const routes = s("g", { class: "dc-routes" });
    svg.append(routes);

    const toSvg = (event: PointerEvent): { x: number; y: number } => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return { x: 0, y: 0 };
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      return { x: point.x, y: point.y };
    };

    const tokens = new Map<DcTeamId, SVGGElement>();
    for (const id of dcTeamIds) {
      const token = s(
        "g",
        {
          class: "dc-team",
          role: "button",
          tabindex: 0,
          "aria-label": `DC team ${id}`,
          "data-team": id,
          "data-testid": `dc-team-${id}`,
        },
        s("circle", { r: 11 }),
        s("text", { y: 5 }, id),
      );
      let start: { x: number; y: number } | null = null;
      let moved = false;
      token.addEventListener("pointerdown", (event) => {
        if (latest?.damageControl.teams.find((t) => t.id === id)?.status === "lost") return;
        token.setPointerCapture(event.pointerId);
        start = { x: event.clientX, y: event.clientY };
        moved = false;
        dragging = id;
        token.classList.add("dragging");
      });
      token.addEventListener("pointermove", (event) => {
        if (dragging !== id || !start) return;
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) moved = true;
        const at = toSvg(event);
        token.setAttribute("transform", `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
      });
      const finish = (event: PointerEvent, drop: boolean): void => {
        if (dragging !== id) return;
        dragging = null;
        start = null;
        token.classList.remove("dragging");
        if (!drop) return;
        if (!moved) {
          armedTeam = armedTeam === id ? null : id;
        } else {
          // The token itself is under the pointer: look through it for a compartment.
          const target = document
            .elementsFromPoint(event.clientX, event.clientY)
            .map((el) => el.closest<SVGGElement>("[data-compartment]"))
            .find((el) => el !== null);
          const compartment = target?.dataset.compartment as CompartmentId | undefined;
          if (compartment) dispatch(id, compartment);
        }
        render();
      };
      token.addEventListener("pointerup", (event) => {
        finish(event, true);
      });
      token.addEventListener("pointercancel", (event) => {
        finish(event, false);
      });
      token.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        armedTeam = armedTeam === id ? null : id;
        render();
      });
      svg.append(token);
      tokens.set(id, token);
    }

    // --- side column: teams, selected compartment, guarded controls ---
    const teamLines = new Map<DcTeamId, HTMLElement>();
    const teamList = h("ul", { class: "dc-teams mono" });
    for (const id of dcTeamIds) {
      const line = h("li", { "data-testid": `dc-team-${id}-status` });
      teamLines.set(id, line);
      teamList.append(line);
    }

    const selectedName = h("div", { class: "dc-selected mono", "data-testid": "dc-selected" });
    const requirement = h("div", { class: "dc-requirement mono", "data-testid": "dc-vent-req" });
    const refusal = h("div", {
      class: "dc-refused mono",
      role: "status",
      "data-testid": "dc-vent-refused",
    });
    const ventPlate = h("span", { class: "label dc-plate", "data-testid": "dc-vent-plate" });
    const sealPlate = h("span", { class: "label dc-plate", "data-testid": "dc-seal-plate" });
    const floodPlate = h("span", { class: "label dc-plate", "data-testid": "dc-flood-plate" });
    const vent = guardedSwitch({
      label: "VENT",
      onThrow: () => {
        ctx.submit({ type: "ventCompartment", compartment: selected });
      },
    });
    const flood = guardedSwitch({
      label: "FLOOD",
      onThrow: () => {
        ctx.submit({ type: "floodCompartment", compartment: selected });
      },
    });
    const seal = guardedSwitch({
      label: "SEAL",
      onThrow: () => {
        const sealed = latest?.damageControl.compartments[selected].sealed ?? false;
        ctx.submit({ type: "sealCompartment", compartment: selected, sealed: !sealed });
      },
    });
    const evacuate = h(
      "button",
      {
        type: "button",
        class: "btn dc-evacuate",
        "aria-pressed": "false",
        "data-testid": "dc-evacuate",
      },
      "Evacuate",
    );
    evacuate.addEventListener("click", () => {
      const evacuating = latest?.damageControl.compartments[selected].evacuating ?? false;
      ctx.submit({ type: "evacuateCompartment", compartment: selected, evacuate: !evacuating });
    });

    const element = h(
      "section",
      { class: "panel dc-panel", "aria-label": "Damage control", "data-panel": "damage-control" },
      h("div", { class: "title" }, h("span", {}, "Damage Control · Crew ", crewTotal), crewEffect),
      h("div", { class: "screen dc-screen", "data-testid": "dc-schematic" }, svg),
      h(
        "div",
        { class: "dc-controls" },
        teamList,
        h("div", { class: "dc-target" }, selectedName, requirement, evacuate),
        h("div", { class: "dc-switch dc-vent" }, vent.element, ventPlate, refusal),
        h("div", { class: "dc-switch dc-flood" }, flood.element, floodPlate),
        h("div", { class: "dc-switch dc-seal" }, seal.element, sealPlate),
      ),
    );

    function render(): void {
      const snapshot = latest;
      if (!snapshot) return;
      const dc = snapshot.damageControl;
      const { crew } = snapshot;

      setText(crewTotal, `${String(crew.total)} / ${String(crew.max)}`);
      setText(crewEffect, `Eff ${pct(crew.effectiveness)} · Air ${pct(crew.atmosphere)}`);
      crewEffect.classList.toggle("warn", crew.effectiveness < 0.5);

      for (const id of compartmentIds) {
        const room = dc.compartments[id];
        const view = rooms.get(id);
        if (!view) continue;
        const doors = doorsOf(room);
        view.group.dataset.state = stateOf(room);
        view.group.dataset.doors = doors;
        view.group.classList.toggle("sealed", room.sealed);
        view.group.classList.toggle("boarded", room.boarders > 0);
        view.group.classList.toggle("selected", id === selected);
        view.group.classList.toggle("target", armedTeam !== null);
        setText(view.status, statusLine(room));
        setText(view.doors, doorMarkers[doors]);
        // The doors' marker takes the crew's place while they are shut.
        // A narrow compartment has room for the count alone.
        const count = layout[id].w < 70 ? String(room.crew) : `CREW ${String(room.crew)}`;
        const crewLine = room.crewMax > 0 && doors === "open" ? count : "";
        setText(view.crew, crewLine);
      }

      routes.replaceChildren();
      const waiting = new Map<CompartmentId, number>();
      for (const team of dc.teams) {
        const token = tokens.get(team.id);
        const line = teamLines.get(team.id);
        if (!token || !line) continue;
        setText(line, teamText(team, snapshot.time));
        line.className = team.status;
        token.classList.toggle("lost", team.status === "lost");
        token.classList.toggle("armed", armedTeam === team.id);
        token.setAttribute("aria-pressed", String(armedTeam === team.id));
        const index = waiting.get(team.location) ?? 0;
        waiting.set(team.location, index + 1);
        const spot = tokenSpot(layout[team.location], index);
        if (dragging !== team.id) {
          token.setAttribute("transform", `translate(${String(spot.x)} ${String(spot.y)})`);
        }
        if (team.destination) {
          const to = layout[team.destination];
          routes.append(
            s("line", {
              x1: spot.x,
              y1: spot.y,
              x2: to.x + to.w / 2,
              y2: to.y + to.h / 2,
              class: "dc-route",
            }),
          );
        }
      }

      const room = dc.compartments[selected];
      const spec = compartments[selected];
      setText(
        selectedName,
        `${spec.label.toUpperCase()} · ${String(room.crew)} crew inside${room.evacuated > 0 ? ` · ${String(room.evacuated)} out` : ""}${room.vented ? " · VENTED" : room.flooded ? " · FLOODED" : ""}`,
      );
      setText(evacuate, room.evacuating ? "Return crew" : "Evacuate");
      evacuate.setAttribute("aria-pressed", String(room.evacuating));
      evacuate.toggleAttribute("disabled", room.crewMax <= 0);
      const running = spec.systems.filter((system) => isSystemRunning(snapshot, system));
      setText(
        requirement,
        spec.systems.length === 0
          ? "No systems to shut down"
          : `Requires ${spec.systems.map((system) => systemLabels[system]).join(", ")} OFFLINE ${running.length === 0 ? "✓" : "✗"}`,
      );
      requirement.classList.toggle("ready", running.length === 0);

      // A refusal holds while its cause does: any of the compartment's systems still running.
      for (const id of refused) {
        const stillRunning = compartments[id].systems.some((system) =>
          isSystemRunning(snapshot, system),
        );
        if (dc.compartments[id].vented || !stillRunning) refused.delete(id);
      }
      setText(
        refusal,
        refused.has(selected)
          ? `Take ${running.map((system) => systemLabels[system]).join(", ")} offline first`
          : "",
      );

      const name = spec.label.toUpperCase();
      const doors = doorsOf(room);
      setText(ventPlate, `VENT · ${name}`);
      vent.setAvailable(!room.vented);
      vent.setEngaged(room.vented);
      vent.setFace(room.vented ? "VENTED" : "VENT");
      setText(floodPlate, `FLOOD · ${name}`);
      flood.setAvailable(!room.vented && !room.flooded);
      flood.setEngaged(room.flooded);
      flood.setFace(room.flooded ? "FLOODED" : "FLOOD");
      setText(sealPlate, `${sealFaces[doors]} · ${name}`);
      seal.setFace(sealFaces[doors]);
    }

    return {
      element,
      update(snapshot, events) {
        latest = snapshot;
        for (const event of events) {
          if (event.type === "ventRefused") refused.add(event.compartment);
        }
        render();
      },
    };
  },
};
