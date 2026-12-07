import {
  bearing,
  enemyTypes,
  range,
  timeToImpact,
  type Contact,
  type EnemyType,
  type DeepReadonly,
  type Snapshot,
  type Vec2,
} from "../../engine/index.ts";
import type { PanelDefinition } from "../panel.ts";
import { h, s, setText } from "../dom.ts";
import "./tacticalPlot.css";

/** Plot radius in metres (outer range ring). */
export const PLOT_RANGE = 60_000;
const RINGS = [20_000, 40_000, 60_000];
/** SVG units per metre: the outer ring sits at radius 1000. */
const K = 1000 / PLOT_RANGE;
/** Seconds of projected track drawn ahead of each contact. */
const TRACK_SECONDS = 20;

const toPlot = (p: DeepReadonly<Vec2>): { x: number; y: number } => ({ x: p.x * K, y: -p.y * K });
const deg = (n: number): string => `${String(Math.round(n) % 360).padStart(3, "0")}°`;

/** Time to impact as mm:ss, rounded up so 00:00 means impact now. */
export function formatTti(seconds: number): string {
  if (!Number.isFinite(seconds)) return "--:--";
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

const glyphPaths: Record<EnemyType["glyph"], string> = {
  drone: "M0,-16 L16,0 L0,16 L-16,0 Z",
  missile: "M0,-14 L9,10 L0,5 L-9,10 Z",
  frigate: "M-26,-10 L14,-10 L26,0 L14,10 L-26,10 L-18,0 Z",
};

function rangeRings(): SVGGElement {
  const g = s("g", { class: "rings" });
  for (const r of RINGS) {
    g.append(s("circle", { cx: 0, cy: 0, r: r * K, class: "ring", "data-testid": "range-ring" }));
    g.append(s("text", { x: 10, y: -r * K + 44, class: "ring-label" }, `${r / 1000} km`));
  }
  for (const b of [0, 90, 180, 270]) {
    const rad = (b * Math.PI) / 180;
    const x = Math.sin(rad) * 1000;
    const y = -Math.cos(rad) * 1000;
    g.append(s("line", { x1: 0, y1: 0, x2: x, y2: y, class: "spoke" }));
    g.append(
      s("text", { x: x * 1.04, y: y * 1.06 + 14, class: "bearing-label" }, deg(b).slice(0, 3)),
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

interface ContactView {
  root: SVGGElement;
  track: SVGLineElement;
  title: SVGTitleElement;
}

function contactView(contact: DeepReadonly<Contact>, onSelect: () => void): ContactView {
  const title = s("title");
  const track = s("line", { class: "track" });
  const root = s(
    "g",
    {
      class: `contact contact-${enemyTypes[contact.kind].glyph}`,
      "data-testid": "contact",
      "data-contact-id": contact.id,
      role: "button",
      "aria-label": `Select ${enemyTypes[contact.kind].name} ${contact.id}`,
    },
    track,
    // A generous invisible click target: glyphs are small at plot scale.
    s("circle", { cx: 0, cy: 0, r: 45, class: "hit" }),
    s("path", { d: glyphPaths[enemyTypes[contact.kind].glyph], class: "glyph" }),
    s("circle", { cx: 0, cy: 0, r: 40, class: "selected-ring" }),
    title,
  );
  root.addEventListener("click", onSelect);
  return { root, track, title };
}

/** Line from the ship to each rail battery's assigned target. */
function railLines(
  snapshot: Snapshot,
  visible: readonly DeepReadonly<Contact>[],
): SVGLineElement[] {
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

/** Centre panel: range rings, the ship at the centre, and detected contacts. */
export const tacticalPlot: PanelDefinition = {
  id: "tactical-plot",
  area: "centre",
  create(ctx) {
    const { selection } = ctx;
    const pdLayer = s("g", { class: "pd-lines" });
    const railLayer = s("g", { class: "rail-lines" });
    const contactLayer = s("g", { class: "contacts" });
    const labelLayer = s("g", { class: "labels" });
    const ship = shipGlyph();
    const svg = s(
      "svg",
      { viewBox: "-1100 -1100 2200 2200", preserveAspectRatio: "xMidYMid meet" },
      rangeRings(),
      pdLayer,
      railLayer,
      contactLayer,
      ship,
      labelLayer,
    );
    const element = h(
      "section",
      { class: "panel tactical-plot", "aria-label": "Tactical plot" },
      h(
        "div",
        { class: "title" },
        h("span", {}, "Tactical plot"),
        h("span", { class: "label" }, `Range ${PLOT_RANGE / 1000} km · North-up`),
      ),
      h("div", { class: "screen plot-screen", "data-testid": "tactical-plot" }, svg),
    );

    const contacts = new Map<string, ContactView>();
    const labels = new Map<string, SVGTextElement>();

    return {
      element,
      update(snapshot) {
        const origin = snapshot.ship.position;
        ship.setAttribute("transform", `rotate(${snapshot.ship.heading}) scale(1.5)`);

        const visible = snapshot.contacts.filter((c) => c.detected);
        const seen = new Set<string>();
        const waves = new Map<string, DeepReadonly<Contact>[]>();
        for (const contact of visible) {
          seen.add(contact.id);
          let view = contacts.get(contact.id);
          if (!view) {
            const id = contact.id;
            view = contactView(contact, () => {
              selection.select(selection.current() === id ? null : id);
            });
            contacts.set(contact.id, view);
            contactLayer.append(view.root);
          }
          const p = toPlot(contact.position);
          view.root.setAttribute("transform", `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
          // Munitions point along their track.
          const glyph = view.root.querySelector(".glyph");
          if (enemyTypes[contact.kind].category === "munition") {
            const heading = Math.atan2(contact.velocity.x, contact.velocity.y) * (180 / Math.PI);
            glyph?.setAttribute("transform", `rotate(${heading.toFixed(1)})`);
          }
          // Project ahead, but not past the ship.
          const ahead = Math.min(
            TRACK_SECONDS,
            timeToImpact(contact.position, contact.velocity, origin),
          );
          view.track.setAttribute("x2", (contact.velocity.x * ahead * K).toFixed(1));
          view.track.setAttribute("y2", (-contact.velocity.y * ahead * K).toFixed(1));
          setText(
            view.title,
            `${enemyTypes[contact.kind].name} · ${deg(bearing(origin, contact.position))} · ${(range(origin, contact.position) / 1000).toFixed(1)} km`,
          );
          const group = waves.get(contact.waveId) ?? [];
          group.push(contact);
          waves.set(contact.waveId, group);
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

        for (const [waveId, group] of waves) {
          let label = labels.get(waveId);
          if (!label) {
            label = s("text", { class: "wave-label", "data-testid": "wave-label" });
            labels.set(waveId, label);
            labelLayer.append(label);
          }
          const centroid = {
            x: group.reduce((sum, c) => sum + c.position.x, 0) / group.length,
            y: group.reduce((sum, c) => sum + c.position.y, 0) / group.length,
          };
          const first = group[0];
          if (!first) continue;
          const p = toPlot(centroid);
          label.setAttribute("x", (p.x + 70).toFixed(1));
          label.setAttribute("y", (p.y + 80).toFixed(1));
          const type = enemyTypes[first.kind];
          const where = `${type.plotLabel} ×${group.length} · ${deg(bearing(origin, centroid))}`;
          if (type.category === "munition") {
            const tti = Math.min(...group.map((c) => timeToImpact(c.position, c.velocity, origin)));
            label.classList.add("munition");
            setText(label, `${where} · TTI ${formatTti(tti)}`);
          } else {
            setText(label, `${where} · ${Math.round(range(origin, centroid) / 1000)} km`);
          }
        }
        for (const [waveId, label] of labels) {
          if (waves.has(waveId)) continue;
          label.remove();
          labels.delete(waveId);
        }
      },
    };
  },
};
