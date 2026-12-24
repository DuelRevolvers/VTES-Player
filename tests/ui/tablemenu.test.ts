/**
 * The header's Menu: what stays in the header, what each group holds for a
 * host, a guest, a shared table and the report viewer, and the settings and
 * buttons that went with it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameState } from "../../src/engine/index.ts";
import { KEY_BUTTONS, DEFAULT_KEYBINDS, type KeyAction } from "../../src/ui/keybinds.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";
import { loadSettings } from "../../src/ui/settings.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

function screen(over: Partial<RenderInput> = {}, state: GameState = threeSeatGame()): string {
  return render({
    state,
    dp: null,
    eventFilter: "",
    canUndo: true,
    canRewind: true,
    omniscient: false,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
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
}

const SIZE_BUTTONS = ["pfsize-auto", "pfsize-large", "pfsize-medium", "pfsize-small"];
const header =(html: string): string => html.slice(html.indexOf(`<div class="top">`), html.indexOf(`<div class="nowbar">`));
const panel = (html: string): string => {
  const top = header(html);
  return top.slice(top.indexOf(`id="tmenu"`));
};
const ids = (html: string): string[] => [...html.matchAll(/<button id="([^"]+)"/g)].map((m) => m[1]!);
const groups = (html: string): string[] => [...panel(html).matchAll(/<h4>([^<]+)<\/h4>/g)].map((m) => m[1]!);
/** The opening tag of one button. */
const tag = (html: string, id: string): string => new RegExp(`<button id="${id}"[^>]*>`).exec(html)?.[0] ?? "";

const report = { position: 0, total: 1, still: false, next: null, failure: null, description: "", platformVersion: "0", createdAt: "", seats: [], handSeat: "Alice" };

describe("the header's Menu", () => {
  it("keeps Undo, Undo action, Menu and Leave in the header, the rest in the panel", () => {
    const top = header(screen({ canOfferDraw: true, concedeTo: ["Bob"], canModerate: true }));
    expect(ids(top.slice(0, top.indexOf(`id="tmenu"`)))).toEqual(["undo", "undo-action", "menu-btn"]);
    expect(ids(top).at(-1)).toBe("leave-btn");
  });

  it("gives a host all four groups, in order", () => {
    const html = screen({ canOfferDraw: true, concedeTo: ["Bob"], canModerate: true });
    expect(groups(html)).toEqual(["This game", "Table", "Card size", "Help"]);
    expect(ids(panel(html)).filter((i) => i !== "leave-btn")).toEqual([
      "save", "load", "restart", "offer-draw", "concede-open", "settings-btn", "mod-btn", ...SIZE_BUTTONS,
      "help-btn", "report",
    ]);
  });

  it("leaves out This game for a guest with nothing in it", () => {
    const html = screen({ canRewind: false, canUndo: false });
    expect(groups(html)).toEqual(["Table", "Card size", "Help"]);
    expect(ids(panel(html)).filter((i) => i !== "leave-btn")).toEqual(["settings-btn", ...SIZE_BUTTONS, "help-btn", "report"]);
    expect(header(html)).not.toContain(`id="undo"`);
  });

  it("gives a guest the draw and the concession the table offers", () => {
    const html = screen({ canRewind: false, canOfferDraw: true, concedeTo: ["Bob"] });
    expect(groups(html)).toEqual(["This game", "Table", "Card size", "Help"]);
    expect(ids(panel(html))).toContain("offer-draw");
    expect(ids(panel(html))).toContain("concede-open");
    expect(ids(panel(html))).not.toContain("save");
  });

  it("hides Load at a shared table", () => {
    const html = screen({ shared: true });
    expect(ids(panel(html))).toContain("save");
    expect(ids(panel(html))).not.toContain("load");
  });

  it("disables what a rewind or a draw holds up", () => {
    const rewinding = screen({
      rewind: { text: "Undo?", undoing: 0, toEvent: 0, secondsLeft: 30, canAnswer: false, status: "" },
    });
    expect(tag(rewinding, "restart")).toContain("disabled");
    const drawing = screen({
      canOfferDraw: true,
      concedeTo: ["Bob"],
      draw: { winner: null, from: "Bob", mine: false, canAnswer: false, answered: null, waiting: 1, expiresAt: 0 },
    });
    expect(tag(drawing, "offer-draw")).toContain("disabled");
    expect(tag(drawing, "concede-open")).toContain("disabled");
  });

  it("has no Report or Leave in the report viewer, and Close instead", () => {
    const html = screen({ replay: report, canRewind: false });
    expect(groups(html)).toEqual(["Table", "Card size", "Help"]);
    expect(ids(panel(html))).not.toContain("report");
    expect(header(html)).toContain(`id="rv-close"`);
    expect(header(html)).not.toContain(`id="leave-btn"`);
  });

  it("is closed until the table says it's open, and keeps its buttons either way", () => {
    const closed = screen();
    const open = screen({ menuOpen: true });
    expect(tag(closed, "menu-btn")).toContain(`aria-expanded="false"`);
    expect(closed).toContain(`id="tmenu" hidden`);
    expect(tag(open, "menu-btn")).toContain(`aria-expanded="true"`);
    expect(open).not.toContain(`id="tmenu" hidden`);
    expect(ids(panel(closed))).toEqual(ids(panel(open)));
  });

  it("shows a key only beside an item that a shortcut presses, as bound", () => {
    const html = panel(screen({ canModerate: true, canOfferDraw: true, keybinds: { ...DEFAULT_KEYBINDS, load: "" } }));
    const keyed = [...html.matchAll(/<button id="([^"]+)"[^>]*><span>[^<]*<\/span><kbd>([^<]+)<\/kbd>/g)];
    expect(keyed.map((m) => [m[1], m[2]])).toEqual([["save", "S"], ["settings-btn", "O"], ["mod-btn", "M"], ["help-btn", "H"]]);
    for (const [, id] of keyed) {
      expect(Object.values(KEY_BUTTONS as Record<KeyAction, string>)).toContain(`#${id}`);
    }
  });

  it("has no log download, and no codes under the minions", () => {
    const html = screen();
    expect(html).not.toContain("Download Log");
    expect(html).not.toContain(`id="download"`);
    expect(html).not.toContain(`<span class="mid">V1</span>`);
  });
});

describe("the removed Windows setting", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("isn't in Settings", () => {
    const html = screen({ settingsOpen: true });
    expect(html).toContain(`id="alerts"`);
    expect(html).not.toContain("stage-windows");
    expect(html).not.toContain("Combat and vote windows");
  });

  it("is ignored when an old stored setting has it", () => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ stageWindows: false, alerts: false }) });
    const settings = loadSettings();
    expect(settings.alerts).toBe(false);
    expect("stageWindows" in settings).toBe(false);
  });
});

describe("a nudge", () => {
  it("takes the bottom bar's reason line", () => {
    const dp = { seat: "Alice", window: "turn.minion", seq: 1, options: [{ id: "end", kind: "pass", label: "End" }] };
    const html = screen({ dp: dp as never, nudgedFrom: "Bob" });
    expect(html).toContain("Bob nudged you: the table is waiting for your decision.");
  });
});
