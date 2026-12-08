import { describe, expect, it } from "vitest";
import type { HelmState, LanceState } from "../engine/index.ts";
import { helmLine, lanceReadout, rotationIntent } from "./helmStatus.ts";

const helm = (over: Partial<HelmState> = {}): HelmState => ({
  targetHeading: null,
  turnRate: 0,
  thrustOrder: 0,
  thrust: 0,
  evasion: 0,
  driveOnline: true,
  driveDamage: 0,
  status: "online",
  ...over,
});

const lance = (over: Partial<LanceState> = {}): LanceState => ({
  targetId: "k-1",
  status: "charging",
  charge: 0.5,
  chargeRate: 15,
  offAxis: 0,
  ...over,
});

describe("helm readout", () => {
  it("shows heading, ordered heading and thrust", () => {
    expect(helmLine(359.7, helm())).toBe("HDG 000° · THRUST 0%");
    expect(helmLine(12, helm({ targetHeading: 38, thrust: 0.42 }))).toBe(
      "HDG 012° → 038° · THRUST 42%",
    );
  });

  it("states the rotation intent, and why it is held", () => {
    expect(rotationIntent(helm())).toBeNull();
    expect(rotationIntent(helm({ targetHeading: 38 }))).toBe("ROTATE → 038°");
    expect(rotationIntent(helm({ targetHeading: 38, status: "offline" }))).toBe(
      "ROTATE → 038° · HELD (DRIVE OFF)",
    );
    expect(rotationIntent(helm({ targetHeading: 38, status: "unpowered" }))).toBe(
      "ROTATE → 038° · HELD (NO POWER)",
    );
  });
});

describe("lance card readout", () => {
  const capacitor = { charge: 154, capacity: 240 };

  it("shows capacitor charge, time to a full shot, target and axis", () => {
    const off = lanceReadout(lance({ status: "offAxis", offAxis: 38.4 }), capacitor, "CRUISER");
    expect(off).toEqual({
      status: { text: "NOT ON TARGET", tone: "warn" },
      detail: "CAP 64% · 04s · TGT CRUISER",
      axis: "OFF-AXIS 38°",
    });
    const on = lanceReadout(lance(), capacitor, "CRUISER");
    expect(on.status).toEqual({ text: "CHARGING", tone: "ok" });
    expect(on.axis).toBe("ON AXIS");
  });

  it("reads empty capacitors and no target", () => {
    const empty = lanceReadout(
      lance({ status: "capacitorsEmpty" }),
      { charge: 0, capacity: 240 },
      "CRUISER",
    );
    expect(empty.status).toEqual({ text: "CAPS EMPTY", tone: "off" });
    const idle = lanceReadout(
      lance({ targetId: null, status: "unassigned", offAxis: null, charge: 1 }),
      capacitor,
      null,
    );
    expect(idle).toEqual({
      status: { text: "HOLD", tone: "warn" },
      detail: "CAP 64% · READY · NO TARGET",
      axis: "",
    });
  });
});
