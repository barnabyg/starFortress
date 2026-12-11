import {
  lanceTuning,
  normaliseDegrees,
  type DeepReadonly,
  type DriveStatus,
  type FtlState,
  type HelmState,
  type LanceState,
  type LanceStatus,
} from "../engine/index.ts";
import { formatBearing } from "./contactLabels.ts";

type Tone = "ok" | "warn" | "off";

const heading = (deg: number): string => formatBearing(Math.round(normaliseDegrees(deg)) % 360);

/** The helm's one-line readout, e.g. `HDG 012° → 038° · THRUST 42%`. */
export function helmLine(shipHeading: number, helm: DeepReadonly<HelmState>): string {
  const order = helm.targetHeading === null ? "" : ` → ${heading(helm.targetHeading)}`;
  return `HDG ${heading(shipHeading)}${order} · THRUST ${String(Math.round(helm.thrust * 100))}%`;
}

const heldBecause: Record<Exclude<DriveStatus, "online">, string> = {
  offline: "DRIVE OFF",
  unpowered: "NO POWER",
  damaged: "DRIVE DAMAGED",
};

/** Label for the plot's rotation-intent arc, or null when no turn is ordered. */
export function rotationIntent(helm: DeepReadonly<HelmState>): string | null {
  if (helm.targetHeading === null) return null;
  const intent = `ROTATE → ${heading(helm.targetHeading)}`;
  return helm.status === "online" ? intent : `${intent} · HELD (${heldBecause[helm.status]})`;
}

/** Drive state as the helm's status chip shows it. */
export const driveStatus: Record<DriveStatus, { text: string; tone: Tone }> = {
  online: { text: "DRIVE ONLINE", tone: "ok" },
  offline: { text: "DRIVE OFFLINE", tone: "off" },
  unpowered: { text: "DRIVE UNPOWERED", tone: "off" },
  damaged: { text: "DRIVE DAMAGED", tone: "off" },
};

/** The FTL spool as the helm shows it: `FTL SPOOLING 42% · 52s`, and its progress, 0 to 1. */
export function ftlReadout(ftl: DeepReadonly<FtlState>): { text: string; fraction: number } {
  const fraction = Math.min(1, ftl.progress / ftl.spoolTime);
  switch (ftl.status) {
    case "idle":
      return { text: "FTL READY", fraction: 0 };
    case "jumped":
      return { text: "FTL JUMPED", fraction: 1 };
    case "spooling": {
      const left = Math.ceil(ftl.spoolTime - ftl.progress);
      return {
        text: `FTL SPOOLING ${String(Math.floor(fraction * 100))}% · ${String(left)}s`,
        fraction,
      };
    }
  }
}

const lanceStatus: Record<LanceStatus, { text: string; tone: Tone }> = {
  unassigned: { text: "HOLD", tone: "warn" },
  outOfRange: { text: "OUT OF RANGE", tone: "warn" },
  offAxis: { text: "NOT ON TARGET", tone: "warn" },
  capacitorsEmpty: { text: "CAPS EMPTY", tone: "off" },
  damaged: { text: "DAMAGED", tone: "off" },
  charging: { text: "CHARGING", tone: "ok" },
};

export interface LanceReadout {
  status: { text: string; tone: Tone };
  /** Capacitor level, time to a full shot, target: `CAP 64% · 04s · TGT CRUISER`. */
  detail: string;
  /** `OFF-AXIS 38°`, `ON AXIS`, or empty without a target. */
  axis: string;
}

/** What the lance card shows. `targetLabel` is the target's plot label, null without one. */
export function lanceReadout(
  lance: DeepReadonly<LanceState>,
  capacitor: DeepReadonly<{ charge: number; capacity: number }>,
  targetLabel: string | null,
): LanceReadout {
  const cap = Math.round((capacitor.charge / capacitor.capacity) * 100);
  const left = Math.ceil(((1 - lance.charge) * lanceTuning.shotEnergy) / lance.chargeRate);
  const time = lance.charge >= 1 ? "READY" : `${String(left).padStart(2, "0")}s`;
  const target = targetLabel === null ? "NO TARGET" : `TGT ${targetLabel}`;
  const axis =
    lance.offAxis === null
      ? ""
      : lance.offAxis <= lanceTuning.axisTolerance
        ? "ON AXIS"
        : `OFF-AXIS ${String(Math.round(lance.offAxis))}°`;
  return {
    status: lanceStatus[lance.status],
    detail: `CAP ${String(cap)}% · ${time} · ${target}`,
    axis,
  };
}
