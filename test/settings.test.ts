import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, loadSettings } from "../src/settings";

describe("settings", () => {
  it("enables block links, heading links, number trimming, and source icons by default", () => {
    expect(loadSettings(null)).toEqual({ blockLinks: true, headingLinks: true, trimHeadingNumbers: true, sourceIcons: true });
  });
  it("retains disabled preferences and supplies defaults for new options", () => {
    expect(loadSettings({ blockLinks: false, trimHeadingNumbers: false, sourceIcons: false }))
      .toEqual({ blockLinks: false, headingLinks: true, trimHeadingNumbers: false, sourceIcons: false });
  });
  it("ignores invalid saved values without mutating the defaults", () => {
    const settings = loadSettings({ blockLinks: "false", headingLinks: null, trimHeadingNumbers: 0, sourceIcons: "true" });
    expect(settings).toEqual(DEFAULT_SETTINGS);
    settings.blockLinks = false;
    expect(DEFAULT_SETTINGS.blockLinks).toBe(true);
  });
});
