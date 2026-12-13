import {
  bearing,
  enemyTypes,
  range,
  timeToImpact,
  type DeepReadonly,
  type SensorMode,
  type SizeClass,
  type Snapshot,
  type Vec2,
} from "../../engine/index.ts";
import {
  contactName,
  formatBearing as deg,
  groupLabel,
  plotGlyph,
  type PlotContact,
  type PlotGlyph,
} from "../contactLabels.ts";
import type { PanelDefinition } from "../panel.ts";
import { h, isTextField, s, setText } from "../dom.ts";
import { helmOverlay } from "../plot/helmOverlay.ts";
import { mainGunOverlay } from "../plot/mainGunOverlay.ts";
import { shieldBands } from "../plot/shieldBands.ts";
import "./tacticalPlot.css";

/** Plot radius in metres (outer range ring). */
export const PLOT_RANGE = 60_000;
const RINGS = [20_000, 40_000, 60_000];
/** SVG units per metre: the outer ring sits at radius 1000. */
const K = 1000 / PLOT_RANGE;
/** Seconds of threat vector (projected track) drawn ahead of each moving contact. */
const TRACK_SECONDS = 20;

const toPlot = (p: DeepReadonly<Vec2>): { x: number; y: number } => ({ x: p.x * K, y: -p.y * K });

const glyphPaths: Record<Exclude<PlotGlyph, "unknown" | "false">, string> = {
  drone: "M0,-16 L16,0 L0,16 L-16,0 Z",
  missile: "M0,-14 L9,10 L0,5 L-9,10 Z",
  // Longer and thinner than a missile, with a bar for its heavier warhead.
  torpedo: "M0,-22 L5,-12 L5,12 L0,18 L-5,12 L-5,-12 Z M-10,-6 L10,-6 L10,-2 L-10,-2 Z",
  frigate: "M-26,-10 L14,-10 L26,0 L14,10 L-26,10 L-18,0 Z",
  // A long, narrow dart: built for speed.
  destroyer: "M-30,-7 L6,-7 L36,0 L6,7 L-30,7 L-24,0 Z M-30,-14 L-10,-14 M-30,14 L-10,14",
  cruiser: "M-30,-12 L28,-12 L36,0 L28,12 L-30,12 L-22,0 Z M-40,-22 L40,-22",
  // A blunt hull carrying a broad emitter dish, with jagged noise either side.
  jammer:
    "M-24,-10 L18,-10 L24,0 L18,10 L-24,10 Z M-8,-10 L-4,-10 L-4,-20 L-8,-20 Z M-18,-30 L6,-30 L-6,-20 Z M-34,-4 L-29,-16 L-26,-4 Z M28,-4 L31,-16 L36,-4 Z",
  battleship:
    "M-40,-16 L34,-16 L46,0 L34,16 L-40,16 L-30,0 Z M-50,-26 L50,-26 M-50,26 L50,26 M-10,-6 L20,-6 L20,6 L-10,6 Z",
  // An X of swept wings: crewed small craft, unlike the drone's diamond.
  fighter:
    "M-16,-12 L-4,0 L-16,12 L-10,14 L0,4 L10,14 L16,12 L4,0 L16,-12 L10,-14 L0,-4 L-10,-14 Z",
  // A long, flat-topped flight deck with an island to one side and open launch bays forward.
  carrier:
    "M-46,-14 L40,-14 L48,-8 L48,8 L40,14 L-46,14 Z M-30,-26 L-6,-26 L-6,-16 L-30,-16 Z M50,-10 L58,-10 M50,10 L58,10",
  // A stubby hull pushing a boarding pod ahead of it, docking clamps open.
  tender:
    "M-26,-9 L8,-9 L14,0 L8,9 L-26,9 Z M18,-6 L28,-6 L28,6 L18,6 Z M28,-14 L36,-14 L36,-8 M28,14 L36,14 L36,8",
};

/** Our own missile: a slim dart with a split tail, unlike the solid enemy missile arrowhead. */
const OWN_MISSILE_PATH = "M0,-16 L5,4 L9,12 L0,7 L-9,12 L-5,4 Z";

/** Our missiles in flight, each pointing along its track. */
function ownMissiles(snapshot: Snapshot): SVGGElement[] {
  return snapshot.launchers.inFlight.map((missile) => {
    const p = toPlot(missile.position);
    const heading = Math.atan2(missile.velocity.x, missile.velocity.y) * (180 / Math.PI);
    return s(
      "g",
      {
        class: "own-missile",
        "data-testid": "own-missile",
        "data-target": missile.targetId,
        transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${heading.toFixed(1)})`,
      },
      s("path", { d: OWN_MISSILE_PATH }),
    );
  });
}

/** Radius of the unknown-contact marker by size class, SVG units. */
const unknownRadius: Record<SizeClass, number> = { small: 12, medium: 18, large: 24, capital: 30 };

/** The marker for a contact: its type glyph, or a hollow ring with `?` sized by size class. */
function glyphFor(contact: PlotContact): SVGGElement {
  const glyph = plotGlyph(contact);
  if (glyph === "false") {
    // A phantom seen through: a dashed ring struck out.
    return s(
      "g",
      { class: "glyph", "data-testid": "false-glyph" },
      s("circle", { cx: 0, cy: 0, r: 18, class: "false-ring" }),
      s("path", { d: "M-13,-13 L13,13 M13,-13 L-13,13", class: "false-cross" }),
    );
  }
  if (glyph === "unknown") {
    const r = unknownRadius[contact.sizeClass];
    return s(
      "g",
      { class: "glyph", "data-testid": "unknown-glyph" },
      s("circle", { cx: 0, cy: 0, r, class: "unknown-ring" }),
      s("text", { x: 0, y: r * 0.45, class: "unknown-mark", "font-size": r * 1.3 }, "?"),
    );
  }
  return s("g", { class: "glyph" }, s("path", { d: glyphPaths[glyph] }));
}

/** The plot's viewBox side, in plot units. */
const VIEW_SIDE = 2200;

/**
 * Keep the plot's text legible however small the plot is drawn: `--plot-unit` on the drawing
 * is plot units per CSS pixel, which the stylesheet uses to set a minimum drawn text size.
 */
function keepTextLegible(svg: SVGSVGElement): void {
  if (typeof ResizeObserver === "undefined") return;
  const screen = svg.parentElement;
  if (!screen) return;
  new ResizeObserver(() => {
    const side = Math.min(screen.clientWidth, screen.clientHeight);
    if (side > 0) svg.style.setProperty("--plot-unit", (VIEW_SIDE / side).toFixed(3));
  }).observe(screen);
}

function rangeRings(): SVGGElement {
  const g = s("g", { class: "rings" });
  for (const r of RINGS) {
    g.append(s("circle", { cx: 0, cy: 0, r: r * K, class: "ring", "data-testid": "range-ring" }));
    // Inside the ring, left of the north spoke (the north bearing label sits to its right).
    g.append(s("text", { x: -16, y: -r * K + 12, class: "ring-label" }, `${r / 1000} km`));
  }
  // Bearing labels sit just inside the outer ring beside their spoke, so however large the
  // text is drawn it stays inside the plot.
  const bearingLabels = [
    { b: 0, x: 16, y: -988, anchor: "start", baseline: "hanging" },
    { b: 90, x: 988, y: -16, anchor: "end", baseline: "alphabetic" },
    { b: 180, x: 16, y: 988, anchor: "start", baseline: "alphabetic" },
    { b: 270, x: -988, y: -16, anchor: "start", baseline: "alphabetic" },
  ] as const;
  for (const { b, x, y, anchor, baseline } of bearingLabels) {
    const rad = (b * Math.PI) / 180;
    g.append(
      s("line", {
        x1: 0,
        y1: 0,
        x2: Math.sin(rad) * 1000,
        y2: -Math.cos(rad) * 1000,
        class: "spoke",
      }),
    );
    g.append(
      s(
        "text",
        { x, y, "text-anchor": anchor, "dominant-baseline": baseline, class: "bearing-label" },
        deg(b).slice(0, 3),
      ),
    );
  }
  return g;
}

function shipGlyph(): SVGGElement {
  return s(
    "g",
    { class: "ship", "data-testid": "ship" },
    s("circle", { cx: 0, cy: 0, r: 46, class: "ship-halo" }),
    s("path", { d: "M0,-34 L12,-12 L12,26 L0,34 L-12,26 L-12,-12 Z", class: "ship-hull" }),
  );
}

interface ContactMarker {
  root: SVGGElement;
  track: SVGLineElement;
  title: SVGTitleElement;
  glyph: SVGGElement;
  /** What the glyph currently shows; it is rebuilt when identification changes this. */
  glyphKey: string;
}

const glyphKey = (contact: PlotContact): string => `${plotGlyph(contact)}-${contact.sizeClass}`;

function contactMarker(contact: PlotContact, onSelect: () => void): ContactMarker {
  const title = s("title");
  const track = s("line", { class: "track", "data-testid": "threat-vector" });
  const glyph = glyphFor(contact);
  const root = s(
    "g",
    { class: "contact", "data-testid": "contact", "data-contact-id": contact.id, role: "button" },
    track,
    // A generous invisible click target: glyphs are small at plot scale.
    s("circle", { cx: 0, cy: 0, r: 45, class: "hit" }),
    glyph,
    s("circle", { cx: 0, cy: 0, r: 40, class: "selected-ring" }),
    title,
  );
  root.addEventListener("click", onSelect);
  return { root, track, title, glyph, glyphKey: "" };
}

/** Line from the ship to each rail battery's assigned target. */
function railLines(snapshot: Snapshot, visible: readonly PlotContact[]): SVGLineElement[] {
  const o = toPlot(snapshot.ship.position);
  return snapshot.rail.batteries.flatMap((battery) => {
    const target = visible.find((c) => c.id === battery.targetId);
    if (!target) return [];
    const p = toPlot(target.position);
    return [
      s("line", {
        x1: o.x.toFixed(1),
        y1: o.y.toFixed(1),
        x2: p.x.toFixed(1),
        y2: p.y.toFixed(1),
        class: `rail-line rail-${battery.status}`,
        "data-testid": "rail-line",
        "data-battery": battery.id,
      }),
    ];
  });
}

/** Swap the glyph when identification changes what the contact looks like. */
function refreshGlyph(marker: ContactMarker, contact: PlotContact): void {
  const key = glyphKey(contact);
  if (key === marker.glyphKey) return;
  if (marker.glyphKey !== "") {
    const glyph = glyphFor(contact);
    marker.glyph.replaceWith(glyph);
    marker.glyph = glyph;
  }
  marker.glyphKey = key;
  marker.root.setAttribute("class", `contact contact-${plotGlyph(contact)}`);
  marker.root.dataset.identified = String(contact.identified);
  marker.root.setAttribute("aria-label", `Select ${contactName(contact)} ${contact.id}`);
}

/**
 * Centre panel: range rings, sensor reach, the ship at the centre, and detected contacts. Its
 * title bar holds the sensor mode switch (also the S key).
 */
export const tacticalPlot: PanelDefinition = {
  id: "tactical-plot",
  area: "centre",
  create(ctx) {
    const { selection } = ctx;
    const sensorRing = s("circle", { cx: 0, cy: 0, r: 0, class: "sensor-ring" });
    const pdLayer = s("g", { class: "pd-lines" });
    const railLayer = s("g", { class: "rail-lines" });
    const contactLayer = s("g", { class: "contacts" });
    const ownMissileLayer = s("g", { class: "own-missiles" });
    const labelLayer = s("g", { class: "labels" });
    const ship = shipGlyph();
    const bands = shieldBands();
    const helm = helmOverlay(K);
    const mainGuns = mainGunOverlay(K);
    const svg = s(
      "svg",
      { viewBox: "-1100 -1100 2200 2200", preserveAspectRatio: "xMidYMid meet" },
      rangeRings(),
      sensorRing,
      pdLayer,
      railLayer,
      helm.element,
      mainGuns.element,
      contactLayer,
      ownMissileLayer,
      bands.element,
      ship,
      labelLayer,
    );
    const sensorLabel = h("span", { "data-testid": "sensor-range" });
    const modeButton = h(
      "button",
      {
        type: "button",
        class: "btn sensor-mode",
        "aria-pressed": "false",
        "aria-label": "Sensors passive",
        title: "Switch sensors passive / active (S)",
        "data-testid": "sensor-mode",
      },
      "Passive",
    );
    let mode: SensorMode = "passive";
    const toggleMode = (): void => {
      ctx.submit({ type: "setSensorMode", mode: mode === "active" ? "passive" : "active" });
    };
    modeButton.addEventListener("click", toggleMode);
    const element = h(
      "section",
      { class: "panel tactical-plot", "aria-label": "Tactical plot" },
      h(
        "div",
        { class: "title" },
        h("span", {}, "Tactical plot"),
        h(
          "span",
          { class: "label" },
          `Range ${PLOT_RANGE / 1000} km · North-up · Sensors `,
          sensorLabel,
          " ",
          modeButton,
        ),
      ),
      h("div", { class: "screen plot-screen", "data-testid": "tactical-plot" }, svg),
    );
    keepTextLegible(svg);

    const contacts = new Map<string, ContactMarker>();
    const labels = new Map<string, SVGTextElement>();

    const onKey = (event: KeyboardEvent): void => {
      if (!element.isConnected) {
        // The control room was torn down (e.g. retry): stop listening.
        document.removeEventListener("keydown", onKey);
        return;
      }
      if (event.code !== "KeyS" || event.repeat) return;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      if (isTextField(event.target)) return;
      event.preventDefault();
      toggleMode();
    };
    document.addEventListener("keydown", onKey);

    return {
      element,
      update(snapshot) {
        const origin = snapshot.ship.position;
        ship.setAttribute("transform", `rotate(${snapshot.ship.heading}) scale(1.5)`);
        // Sensor reach for a medium contact; capped just outside the plot edge.
        const sensorRange = snapshot.sensors.detectionRange;
        sensorRing.setAttribute("r", (Math.min(sensorRange, PLOT_RANGE * 1.05) * K).toFixed(1));
        setText(sensorLabel, `${Math.round(sensorRange / 1000)} km`);
        if (snapshot.sensors.mode !== mode) {
          mode = snapshot.sensors.mode;
          const active = mode === "active";
          modeButton.setAttribute("aria-pressed", String(active));
          modeButton.setAttribute("aria-label", `Sensors ${mode}`);
          setText(modeButton, active ? "Active" : "Passive");
          element.dataset.sensorMode = mode;
          svg.classList.toggle("sensors-active", active);
        }
        bands.update(snapshot.ship.heading, snapshot.shields.arcs);
        helm.update(snapshot);
        mainGuns.update(snapshot);

        const visible = snapshot.contacts.filter((c) => c.detected);
        const seen = new Set<string>();
        const groups = new Map<string, PlotContact[]>();
        for (const contact of visible) {
          seen.add(contact.id);
          let view = contacts.get(contact.id);
          if (!view) {
            const id = contact.id;
            view = contactMarker(contact, () => {
              selection.select(selection.current() === id ? null : id);
            });
            contacts.set(contact.id, view);
            contactLayer.append(view.root);
          }
          refreshGlyph(view, contact);
          const p = toPlot(contact.position);
          view.root.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
          // Identified munitions point along their track.
          if (contact.kind !== null && enemyTypes[contact.kind].category === "munition") {
            const heading = Math.atan2(contact.velocity.x, contact.velocity.y) * (180 / Math.PI);
            view.glyph.setAttribute("transform", `rotate(${heading.toFixed(1)})`);
          }
          // Threat vector: project ahead along its velocity, but not past the ship. A contact
          // holding still has none.
          const moving = contact.velocity.x !== 0 || contact.velocity.y !== 0;
          const ahead = Math.min(
            TRACK_SECONDS,
            timeToImpact(contact.position, contact.velocity, origin),
          );
          if (moving) view.track.removeAttribute("display");
          else view.track.setAttribute("display", "none");
          view.track.setAttribute("x2", moving ? (contact.velocity.x * ahead * K).toFixed(1) : "0");
          view.track.setAttribute(
            "y2",
            moving ? (-contact.velocity.y * ahead * K).toFixed(1) : "0",
          );
          setText(
            view.title,
            `${contactName(contact)} · ${deg(bearing(origin, contact.position))} · ${(range(origin, contact.position) / 1000).toFixed(1)} km`,
          );
          // One label per wave and look: a part-identified wave splits into two labels.
          const key = `${contact.waveId}|${glyphKey(contact)}`;
          const group = groups.get(key) ?? [];
          group.push(contact);
          groups.set(key, group);
        }
        for (const [id, view] of contacts) {
          if (seen.has(id)) continue;
          view.root.remove();
          contacts.delete(id);
        }
        const selected = selection.current();
        if (selected !== null && !seen.has(selected)) selection.select(null);
        for (const [id, view] of contacts) {
          view.root.classList.toggle("selected", id === selection.current());
        }
        railLayer.replaceChildren(...railLines(snapshot, visible));
        ownMissileLayer.replaceChildren(...ownMissiles(snapshot));

        const lines = snapshot.pd.mounts.flatMap((mount) => {
          const target = visible.find((c) => c.id === mount.targetId);
          if (!target) return [];
          const p = toPlot(target.position);
          const o = toPlot(origin);
          return [
            s("line", {
              x1: o.x.toFixed(1),
              y1: o.y.toFixed(1),
              x2: p.x.toFixed(1),
              y2: p.y.toFixed(1),
              class: "pd-line",
              "data-testid": "pd-line",
              "data-mount": mount.id,
            }),
          ];
        });
        pdLayer.replaceChildren(...lines);

        for (const [key, group] of groups) {
          let label = labels.get(key);
          if (!label) {
            label = s("text", { class: "wave-label", "data-testid": "wave-label" });
            labels.set(key, label);
            labelLayer.append(label);
          }
          const first = group[0];
          if (!first) continue;
          const centroid = {
            x: group.reduce((sum, c) => sum + c.position.x, 0) / group.length,
            y: group.reduce((sum, c) => sum + c.position.y, 0) / group.length,
          };
          const p = toPlot(centroid);
          label.setAttribute("x", (p.x + 70).toFixed(1));
          label.setAttribute("y", (p.y + 80).toFixed(1));
          const glyph = plotGlyph(first);
          const munition = first.kind !== null && enemyTypes[first.kind].category === "munition";
          label.classList.toggle("munition", munition);
          label.classList.toggle("unknown", glyph === "unknown");
          label.classList.toggle("false", glyph === "false");
          setText(label, groupLabel(group, origin));
        }
        for (const [key, label] of labels) {
          if (groups.has(key)) continue;
          label.remove();
          labels.delete(key);
        }
      },
    };
  },
};
