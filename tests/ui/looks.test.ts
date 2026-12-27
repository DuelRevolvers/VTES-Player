/**
 * The four looks (src/ui/looks.ts): what a stored blob may choose, which
 * variables and classes reach `<html>`, and the Look tab both Settings
 * screens share. The page itself has no Node equivalent, so `applyLook`
 * gets a stand-in element.
 */

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { threeSeatGame } from "../engine/fixtures.ts";
import {
  applyLook,
  colorRows,
  fontOptions,
  FONTS,
  lookTiles,
  inkFor,
  LOOK_COLORS,
  LOOK_DEFAULTS,
  lookPane,
  withColor,
  withFont,
  type LookSettings,
} from "../../src/ui/looks.ts";
import { lookScreenMarkup } from "../../src/ui/menuview.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";
import { DEFAULT_SETTINGS, loadSettings } from "../../src/ui/settings.ts";

afterEach(() => vi.unstubAllGlobals());

const stored = (blob: unknown): void => {
  const raw = blob === undefined ? null : typeof blob === "string" ? blob : JSON.stringify(blob);
  vi.stubGlobal("localStorage", { getItem: () => raw, setItem: () => {} });
};

const settings = (over: Partial<LookSettings> = {}): LookSettings => ({
  look: "classic",
  lookColors: {},
  lookFonts: {},
  ...over,
});

function page() {
  const classes = new Set<string>();
  const vars = new Map<string, string>();
  const el = {
    classList: {
      toggle: (name: string, on: boolean) => void (on ? classes.add(name) : classes.delete(name)),
    },
    style: {
      setProperty: (name: string, value: string) => void vars.set(name, value),
      removeProperty: (name: string) => void vars.delete(name),
    },
  } as unknown as HTMLElement;
  return { el, classes, vars };
}

describe("a stored look is untrusted", () => {
  it("is Classic with nothing changed when there is none, or it can't be read", () => {
    for (const blob of [undefined, "not json"]) {
      stored(blob);
      const s = loadSettings();
      expect(s.look).toBe("classic");
      expect(s.lookColors).toEqual({});
      expect(s.lookFonts).toEqual({});
      // Never the defaults' own objects.
      expect(s.lookColors).not.toBe(DEFAULT_SETTINGS.lookColors);
      expect(s.lookFonts).not.toBe(DEFAULT_SETTINGS.lookFonts);
    }
  });

  it("drops unknown looks, ids, fonts and anything that isn't #rrggbb", () => {
    stored({
      look: "neon",
      lookColors: {
        classic: { bg: "red", mine: "#fff", hi: "#12345g", nope: "#000000", btn: "#A0b1C2" },
        nights: "junk",
        neon: { bg: "#000000" },
      },
      lookFonts: { classic: "comic", nights: "bahnschrift", elysium: "constantia", neon: "georgia" },
    });
    const s = loadSettings();
    expect(s.look).toBe("classic");
    expect(s.lookColors).toEqual({ classic: { btn: "#A0b1C2" } });
    // Modern Nights' own font is not a change.
    expect(s.lookFonts).toEqual({ elysium: "constantia" });
  });

  it("keeps a good choice", () => {
    stored({ look: "elysium", lookColors: { elysium: { bg: "#010203" } } });
    expect(loadSettings().look).toBe("elysium");
    expect(loadSettings().lookColors).toEqual({ elysium: { bg: "#010203" } });
  });
});

describe("applying a look", () => {
  it("sets no color or font on Classic with nothing changed", () => {
    const { el, classes, vars } = page();
    applyLook(settings(), el);
    expect([...classes]).toEqual(["look-classic"]);
    expect(vars.size).toBe(0);
  });

  it("sets all seven colors on the other looks", () => {
    const { el, classes, vars } = page();
    applyLook(settings({ look: "candlelit" }), el);
    for (const { id } of LOOK_COLORS) {
      expect(vars.get(`--c-${id}`)).toBe(LOOK_DEFAULTS.candlelit[id]);
      expect(vars.get(`--ink-${id}`)).toBe(inkFor(LOOK_DEFAULTS.candlelit[id]));
      expect(classes.has(`set-${id}`)).toBe(true);
    }
    // The look's accent stands until a button color is picked.
    expect(vars.has("--accent")).toBe(false);
  });

  it("removes what the last look set", () => {
    const { el, classes, vars } = page();
    applyLook(settings({ look: "nights", lookColors: { nights: { btn: "#00ff00" } } }), el);
    expect(vars.get("--accent")).toBe("#00ff00");
    applyLook(settings(), el);
    expect([...classes]).toEqual(["look-classic"]);
    expect(vars.size).toBe(0);
  });

  it("gives Classic only the color that was changed, with readable text", () => {
    const { el, classes, vars } = page();
    applyLook(settings({ lookColors: { classic: { mine: "#ffffee" } } }), el);
    expect([...vars]).toEqual([
      ["--c-mine", "#ffffee"],
      ["--ink-mine", "#17130f"],
    ]);
    expect(classes.has("set-mine")).toBe(true);
    expect(inkFor("#101013")).toBe("#ffffff");
  });

  it("uses a look's own font until another is chosen", () => {
    const { el, classes, vars } = page();
    applyLook(settings({ look: "elysium" }), el);
    expect(vars.get("--look-font")).toContain("Georgia");
    applyLook(settings({ look: "elysium", lookFonts: { elysium: "trebuchet" } }), el);
    expect(vars.get("--look-font")).toContain("Trebuchet MS");
    applyLook(settings({ lookFonts: { classic: "constantia" } }), el);
    expect(classes.has("set-font")).toBe(true);
    expect(vars.get("--look-font")).toContain("Constantia");
    for (const f of FONTS) expect(f.stack).toMatch(/(serif|sans-serif)$/);
  });
});

describe("the Look tab", () => {
  it("shows a Reset only for a changed color, and Reset all only then", () => {
    const plain = lookPane(settings());
    expect(plain.match(/data-lookreset="[a-z]+" style="visibility:hidden"/g)).toHaveLength(7);
    expect(plain).toContain(`data-lookreset="*" disabled`);
    const changed = lookPane(settings({ lookColors: { classic: { hi: "#112233" } } }));
    expect(changed).toContain(`data-lookreset="hi">`);
    expect(changed).not.toContain(`data-lookreset="*" disabled`);
    expect(changed).toContain(`value="#112233"`);
  });

  it("puts one color back, and leaves other looks alone", () => {
    const s = settings({ lookColors: { classic: { hi: "#112233" }, nights: { bg: "#000000" } } });
    expect(withColor(s, "hi", null)).toEqual({ classic: {}, nights: { bg: "#000000" } });
  });

  it("stores a font only when it isn't the look's own", () => {
    const s = settings({ look: "candlelit", lookFonts: { candlelit: "georgia" } });
    expect(withFont(s, "")).toEqual({});
    expect(withFont(s, "palatino")).toEqual({});
    expect(withFont(s, "constantia")).toEqual({ candlelit: "constantia" });
  });

  it("names the look's own font, and says what Modern Nights' font reaches", () => {
    const nights = lookPane(settings({ look: "nights" }));
    expect(nights).toContain("The look's own (Bahnschrift)");
    expect(nights).toContain("Changes titles, names, and most other text.");
    expect(lookPane(settings())).toContain("Changes titles and names.");
  });

  const table = (over: Partial<RenderInput> = {}): string =>
    render({
      state: threeSeatGame(),
      dp: null,
      eventFilter: "",
      canUndo: false,
      canRewind: false,
      omniscient: false,
      selectedCard: null,
      handOrder: [],
      settingsOpen: true,
      helpOpen: false,
      helpOpenSections: [],
      helpQuery: "",
      autoPass: {},
      aiSeats: {},
      thinking: false,
      waitingFor: null,
      notices: [],
      finished: null,
      aiDelayMs: 0,
      cardTextPx: 15,
      seatFaces: {},
      localSeat: "Alice",
      ashOpen: null,
      canLeave: true,
      canChat: false,
      canModerate: false,
      moderation: null,
      chatColor: "#c9a227",
      chatSettingsOpen: false,
      emojiOpen: false,
      emojiCategory: "vtes",
      ...over,
    });

  it("is the same in a game as on the main menu, and guests have it", () => {
    const chosen = settings({ look: "elysium" });
    const html = table({ settingsTab: "look", lookSettings: chosen });
    expect(html).toContain(lookPane(chosen));
    expect(html).toContain(`<div class="settings looking" id="settings"`);
    expect(html).toContain(`<div class="scrim looking"`);
    expect(table()).not.toContain("looking");
    const shell = readFileSync("src/ui/shell.ts", "utf8");
    // The menu lays the same choices out its own way (menuview.ts).
    expect(shell).toContain("lookScreenMarkup(loadSettings())");
    const menu = lookScreenMarkup(chosen);
    for (const part of [lookTiles(chosen), fontOptions(chosen), colorRows(chosen)]) {
      expect(html).toContain(part);
      expect(menu).toContain(part);
    }
    expect(menu).toContain(`data-stab="look"`);
  });

  it("marks your own mat, and draws the Leave icon", () => {
    const html = table();
    expect(html).toMatch(/<section class="mat[^"]* own" data-seat="Alice"/);
    expect(html.match(/<section class="mat[^"]* own"/g)).toHaveLength(1);
    expect(html).toContain(`<svg class="powericon"`);
    expect(html).not.toContain("⏻");
  });
});
