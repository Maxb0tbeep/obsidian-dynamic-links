import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, loadSettings } from "../src/settings";

describe("settings", () => {
  it("enables block links, heading links, and number trimming by default", () => {
    expect(loadSettings(null)).toEqual({ blockLinks: true, headingLinks: true, trimHeadingNumbers: true });
  });
  it("retains disabled preferences and supplies defaults for new options", () => {
    expect(loadSettings({ blockLinks: false, trimHeadingNumbers: false }))
      .toEqual({ blockLinks: false, headingLinks: true, trimHeadingNumbers: false });
  });
  it("ignores invalid saved values without mutating the defaults", () => {
    const settings = loadSettings({ blockLinks: "false", headingLinks: null, trimHeadingNumbers: 0 });
    expect(settings).toEqual(DEFAULT_SETTINGS);
    settings.blockLinks = false;
    expect(DEFAULT_SETTINGS.blockLinks).toBe(true);
  });
});
