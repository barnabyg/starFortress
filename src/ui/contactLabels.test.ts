import { describe, expect, it } from "vitest";
import type { ContactView } from "../engine/index.ts";
import { contactName, groupLabel, plotGlyph } from "./contactLabels.ts";

const origin = { x: 0, y: 0 };

const contact = (over: Partial<ContactView>): ContactView => ({
  id: "w1-1",
  kind: null,
  waveId: "w1",
  position: { x: 30_000, y: 0 },
  velocity: { x: -300, y: 0 },
  detected: true,
  hull: 2,
  identified: false,
  sizeClass: "small",
  ...over,
});

describe("contact labels on the tactical plot", () => {
  it("an unidentified contact shows only its size class, bearing and range", () => {
    const unknown = contact({});
    expect(plotGlyph(unknown)).toBe("unknown");
    expect(contactName(unknown)).toBe("Unknown contact, small");
    expect(groupLabel([unknown, contact({ id: "w1-2" })], origin)).toBe(
      "UNKNOWN SMALL ×2 · 090° · 30 km",
    );
  });

  it("an identified craft shows its type glyph, bearing and range", () => {
    const hornet = contact({ kind: "hornet", identified: true, position: { x: 0, y: 12_400 } });
    expect(plotGlyph(hornet)).toBe("drone");
    expect(contactName(hornet)).toBe("Hornet drone");
    expect(groupLabel([hornet], origin)).toBe("HORNET ×1 · 000° · 12 km");
  });

  it("an identified munition shows time to impact", () => {
    const missile = contact({
      kind: "missile",
      identified: true,
      position: { x: -15_000, y: 0 },
      velocity: { x: 1_500, y: 0 },
    });
    expect(plotGlyph(missile)).toBe("missile");
    expect(groupLabel([missile], origin)).toBe("SALVO ×1 · 270° · TTI 00:10");
  });

  it("an identified jammer shows its own glyph and plot label", () => {
    const jammer = contact({ kind: "jammer", identified: true, sizeClass: "medium" });
    expect(plotGlyph(jammer)).toBe("jammer");
    expect(contactName(jammer)).toBe("Jammer");
    expect(groupLabel([jammer], origin)).toBe("JAMMER ×1 · 090° · 30 km");
  });

  it("fighters and carriers show their own glyphs and plot labels", () => {
    const fighter = contact({ kind: "fighter", identified: true, sizeClass: "small" });
    expect(plotGlyph(fighter)).toBe("fighter");
    expect(contactName(fighter)).toBe("Fighter");
    expect(groupLabel([fighter, fighter], origin)).toBe("FIGHTER ×2 · 090° · 30 km");
    const carrier = contact({ kind: "carrier", identified: true, sizeClass: "capital" });
    expect(plotGlyph(carrier)).toBe("carrier");
    expect(contactName(carrier)).toBe("Carrier");
    expect(groupLabel([carrier], origin)).toBe("CARRIER ×1 · 090° · 30 km");
  });

  it("an identified boarding tender shows its own glyph and plot label", () => {
    const tender = contact({ kind: "tender", identified: true, sizeClass: "medium" });
    expect(plotGlyph(tender)).toBe("tender");
    expect(contactName(tender)).toBe("Boarding tender");
    expect(groupLabel([tender], origin)).toBe("TENDER ×1 · 090° · 30 km");
  });

  it("a phantom seen through is marked false", () => {
    const phantom = contact({ id: "phantom-1", identified: true, falseContact: true });
    expect(plotGlyph(phantom)).toBe("false");
    expect(contactName(phantom)).toBe("False contact");
    expect(groupLabel([phantom], origin)).toBe("FALSE ×1 · 090° · 30 km");
  });
});
