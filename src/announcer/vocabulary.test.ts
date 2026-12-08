import { describe, expect, it } from "vitest";
import { bearingFragment } from "./vocabulary.ts";
import { lineText } from "./manifest.ts";

describe("ship-relative bearing phrasing", () => {
  it.each([
    [0, "bearing.bow", "off the bow"],
    [20, "bearing.bow", "off the bow"],
    [45, "bearing.starboard-bow", "off the starboard bow"],
    [90, "bearing.starboard", "to starboard"],
    [135, "bearing.starboard-quarter", "off the starboard quarter"],
    [180, "bearing.stern", "astern"],
    [225, "bearing.port-quarter", "off the port quarter"],
    [270, "bearing.port", "to port"],
    [315, "bearing.port-bow", "off the port bow"],
    [340, "bearing.bow", "off the bow"],
  ] as const)("%i° relative is %s (%s)", (relative, fragment, text) => {
    expect(bearingFragment(relative)).toBe(fragment);
    expect(lineText([fragment])).toBe(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`);
  });

  it("puts sector boundaries half-way between the eight points", () => {
    expect(bearingFragment(22.4)).toBe("bearing.bow");
    expect(bearingFragment(22.5)).toBe("bearing.starboard-bow");
    expect(bearingFragment(337.4)).toBe("bearing.port-bow");
    expect(bearingFragment(337.5)).toBe("bearing.bow");
  });
});
