import { bearing, normaliseDegrees, type Snapshot } from "../../engine/index.ts";
import { h, s, setText } from "../dom.ts";
import { guardedSwitch } from "../guardedSwitch.ts";
import { driveStatus, ftlReadout, helmLine } from "../helmStatus.ts";
import type { PanelDefinition } from "../panel.ts";
import "./helm.css";

/** Dial radius in SVG units; the dial's viewBox is centred on 0,0. */
const R = 42;

const needle = (deg: number, length: number): { x2: string; y2: string } => {
  const rad = (deg * Math.PI) / 180;
  return { x2: (Math.sin(rad) * length).toFixed(1), y2: (-Math.cos(rad) * length).toFixed(1) };
};

/**
 * Helm (bottom right, above the cinematics setting): heading dial (click to order a heading), heading entry, "bow
 * to target", main-drive thrust, the drive on-line switch, and the FTL spool: a guarded switch
 * that starts (or cancels) it, with its progress.
 */
export const helmPanel: PanelDefinition = {
  id: "helm",
  area: "right",
  create(ctx) {
    const order = (heading: number): void => {
      ctx.submit({ type: "setHeading", heading: normaliseDegrees(Math.round(heading)) });
    };

    const bow = s("line", { x1: 0, y1: 0, class: "dial-bow", "data-testid": "helm-bow" });
    const intent = s("line", { x1: 0, y1: 0, class: "dial-intent" });
    const dial = s(
      "svg",
      {
        viewBox: `${String(-R - 4)} ${String(-R - 4)} ${String(2 * R + 8)} ${String(2 * R + 8)}`,
        class: "dial",
        role: "img",
        "aria-label": "Heading dial: click to order a heading",
        "data-testid": "helm-dial",
      },
      s("circle", { cx: 0, cy: 0, r: R, class: "dial-face" }),
      s("text", { x: 0, y: -R + 12, class: "dial-n" }, "N"),
      intent,
      bow,
      s("circle", { cx: 0, cy: 0, r: 5, class: "dial-hub" }),
    );
    dial.addEventListener("click", (event) => {
      const box = dial.getBoundingClientRect();
      const at = {
        x: event.clientX - (box.left + box.width / 2),
        y: box.top + box.height / 2 - event.clientY,
      };
      order(bearing({ x: 0, y: 0 }, at));
    });

    const line = h("div", { class: "mono helm-line", "data-testid": "helm-readout" });
    const headingInput = h("input", {
      type: "number",
      min: 0,
      max: 359,
      step: 1,
      class: "mono",
      "aria-label": "Ordered heading",
    });
    headingInput.addEventListener("change", () => {
      const value = Number(headingInput.value);
      if (headingInput.value !== "" && Number.isFinite(value)) order(value);
      headingInput.value = "";
    });
    const toTarget = h(
      "button",
      { type: "button", class: "btn", "aria-label": "Bow to selected contact" },
      "Bow to target",
    );
    let lastSnapshot: Snapshot | null = null;
    toTarget.addEventListener("click", () => {
      const id = ctx.selection.current();
      const target = lastSnapshot?.contacts.find((c) => c.id === id);
      if (lastSnapshot && target) order(bearing(lastSnapshot.ship.position, target.position));
    });

    const thrust = h("input", {
      type: "range",
      min: 0,
      max: 100,
      step: 5,
      value: 0,
      "aria-label": "Thrust",
      "data-testid": "helm-thrust",
    });
    thrust.addEventListener("input", () => {
      ctx.submit({ type: "setThrust", thrust: Number(thrust.value) / 100 });
    });
    const offline = h(
      "button",
      { type: "button", class: "btn", "aria-pressed": "false", "data-testid": "drive-offline" },
      "Drive offline",
    );
    let online = true;
    offline.addEventListener("click", () => {
      ctx.submit({ type: "setDriveOnline", online: !online });
    });
    const status = h("span", { class: "label drive-status", "data-testid": "drive-status" });

    let spooling = false;
    const ftlSwitch = guardedSwitch({
      label: "FTL",
      onThrow: () => {
        ctx.submit({ type: spooling ? "cancelFtlSpool" : "startFtlSpool" });
      },
    });
    const ftlFill = h("div", { class: "fill" });
    const ftlText = h("span", { class: "mono ftl-text", "data-testid": "ftl-progress" });
    const ftlRow = h(
      "div",
      { class: "helm-row helm-ftl" },
      ftlText,
      h("div", { class: "bar" }, ftlFill),
    );

    const element = h(
      "section",
      { class: "panel helm", "aria-label": "Helm", "data-panel": "helm" },
      h("div", { class: "title" }, h("span", {}, "Helm"), status),
      h(
        "div",
        { class: "helm-body" },
        dial,
        h(
          "div",
          { class: "helm-controls" },
          line,
          h("div", { class: "helm-row" }, headingInput, toTarget),
          h("label", { class: "helm-row label" }, "Thrust ", thrust),
          h("div", { class: "helm-row" }, offline, ftlSwitch.element),
          ftlRow,
        ),
      ),
    );

    return {
      element,
      update(snapshot) {
        lastSnapshot = snapshot;
        const helm = snapshot.helm;
        const heading = snapshot.ship.heading;
        const b = needle(heading, R - 8);
        bow.setAttribute("x2", b.x2);
        bow.setAttribute("y2", b.y2);
        intent.style.display = helm.targetHeading === null ? "none" : "";
        if (helm.targetHeading !== null) {
          const i = needle(helm.targetHeading, R - 4);
          intent.setAttribute("x2", i.x2);
          intent.setAttribute("y2", i.y2);
        }
        setText(line, helmLine(heading, helm));
        const chip = driveStatus[helm.status];
        setText(status, chip.text);
        status.className = `label drive-status ${chip.tone === "ok" ? "glow-c" : "glow-r"}`;
        online = helm.driveOnline;
        offline.setAttribute("aria-pressed", String(!online));
        offline.classList.toggle("on-r", !online);
        toTarget.disabled = ctx.selection.current() === null;
        const ftl = ftlReadout(snapshot.ftl);
        spooling = snapshot.ftl.status === "spooling";
        ftlSwitch.setFace(spooling ? "CANCEL FTL" : "SPOOL FTL");
        ftlSwitch.setEngaged(spooling);
        ftlSwitch.setAvailable(snapshot.ftl.status !== "jumped");
        setText(ftlText, ftl.text);
        ftlFill.style.width = `${String(Math.round(ftl.fraction * 100))}%`;
        ftlRow.classList.toggle("spooling", spooling);
        const ordered = String(Math.round(helm.thrustOrder * 100));
        if (document.activeElement !== thrust && thrust.value !== ordered) thrust.value = ordered;
      },
    };
  },
};
