/** My decks, reading a deck, starting one, Paste a deck, and the builder (src/ui/libraryview.ts). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import {
  askBar,
  builderBar,
  deckColumn,
  mineBar,
  pasteBar,
  pasteMarkup,
  readBar,
  startBar,
  startMarkup,
  type StartScreen,
} from "../../src/ui/libraryview.ts";

const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
const precons = supportedPrecons().filter((p) => p.playable || p.halfDeck);

/** The button ids a bar offers, in order. */
const ids = (html: string): string[] => [...html.matchAll(/<button id="([^"]+)"/g)].map((m) => m[1]!);

/** The source between two markers. */
function section(from: string, to: string): string {
  const start = shell.indexOf(from);
  const end = shell.indexOf(to, start + from.length);
  expect(start, from).toBeGreaterThan(-1);
  expect(end, to).toBeGreaterThan(start);
  return shell.slice(start, end);
}

describe("each screen's bar", () => {
  it("offers every way to start a deck from My decks", () => {
    expect(ids(mineBar(2, 30))).toEqual(["ld-paste", "ld-precons", "ld-scratch"]);
    for (const id of ["ld-paste", "ld-precons", "ld-scratch"]) expect(shell).toContain(`this.on("#${id}"`);
  });

  it("renames, deletes and edits a deck that is being read", () => {
    const bar = readBar(`A "B"`, "Legal, and playable here", 12, 60);
    expect(bar).toContain("deckrename");
    expect(bar).toContain("deckdelete");
    expect(bar).toContain(`data-deck="A &quot;B&quot;"`);
    expect(ids(bar)).toEqual(["dv-edit"]);
  });

  it("starts a deck, and asks about the guide", () => {
    expect(ids(startBar())).toEqual(["db-paste", "db-scratch"]);
    expect(ids(askBar())).toEqual(["db-scratchplain", "db-scratchguide"]);
  });

  it("closes and saves in the builder, beside both counts", () => {
    const bar = builderBar({ verdict: "Not a legal deck yet", why: "", crypt: 3, library: 70, halfDeck: false });
    expect(ids(bar)).toEqual(["db-close", "db-save"]);
    expect(bar).toContain(`mtr short"><b>3</b>`);
    expect(bar).toContain(`mtr enough"><b>70</b>`);
    const half = builderBar({ verdict: "", why: "", crypt: 6, library: 40, halfDeck: true });
    expect(half).not.toContain("mtr short");
  });
});

describe("the deck column's tabs", () => {
  const column = (over: Partial<Parameters<typeof deckColumn>[0]> = {}): string =>
    deckColumn({ name: "D", sub: "cards", tips: 4, guide: true, checks: 2, error: "", body: "", ...over });
  const tabs = (html: string): string[] => [...html.matchAll(/data-sub="([^"]+)"/g)].map((m) => m[1]!);

  it("are Cards, Checks, Tips, Guide and Details, with counts on Checks and Tips", () => {
    const html = column();
    expect(tabs(html)).toEqual(["cards", "checks", "tips", "guide", "about"]);
    expect(html).toContain(`Checks<i class="checks">2</i>`);
    expect(html).toContain(`Tips<i class="tips">4</i>`);
    expect(column({ checks: 0, tips: 0 })).not.toContain("<i ");
    expect((html.match(/role="tab"/g) ?? []).length).toBe(5);
    expect((html.match(/aria-selected="true"/g) ?? []).length).toBe(1);
  });

  it("leaves out Tips and Guide when their switches are off", () => {
    expect(tabs(column({ tips: null, guide: false }))).toEqual(["cards", "checks", "about"]);
  });

  it("stays on the chosen tab when a card is added", () => {
    // The tab is a field, and adding a card never writes it.
    expect(shell).toContain(`private deckSub: DeckSub = "cards"`);
    expect(section("private bumpCard", "private preconDraft")).not.toContain("deckSub");
    expect(section("private wireCardResults", "private wireLobby")).not.toContain("deckSub");
  });

  it("puts Half deck under Details, beside the description", () => {
    const details = section("private descriptionBox", "private mainAndSideMarkup");
    expect(details).toContain(`id="db-desc"`);
    expect(details).toContain(`id="db-half"`);
    expect((shell.match(/id="db-half"/g) ?? []).length).toBe(1);
  });
});

describe("starting a deck", () => {
  const screen = (set: string): string =>
    startMarkup({ set, saved: 1, savedMarkup: "SAVED", savedToggle: "", precons, older: [], error: "" } satisfies StartScreen);

  it("shows the decks of the set picked in the list on the left", () => {
    const all = screen("all");
    const first = precons[0]!.set;
    expect((all.match(/dbprecon/g) ?? []).length).toBe(precons.length);
    const one = screen(`set:${first}`);
    expect((one.match(/dbprecon/g) ?? []).length).toBe(precons.filter((p) => p.set === first).length);
    expect(one).not.toContain("SAVED");
    const mine = screen("mine");
    expect(mine).toContain("SAVED");
    expect(mine).not.toContain("dbprecon");
  });
});

describe("Paste a deck", () => {
  it("is its own screen, with Cancel and Load in the bar", () => {
    expect(ids(pasteBar())).toEqual(["db-pastecancel", "db-pasteload"]);
    const html = pasteMarkup("\n2x <b>", "");
    // The parser drops the first newline, so the pasted one survives.
    expect(html).toContain("\n\n2x &lt;b&gt;</textarea>");
    expect(section("private deckStart", "private pastePanel")).toContain("this.pastePanel()");
  });

  it("cancels back to the start screen and forgets the text", () => {
    const cancel = section(`this.on("#db-pastecancel"`, `this.on("#db-pasteload"`);
    expect(cancel).toContain("this.pasteOpen = false");
    expect(cancel).toContain(`this.pasteText = ""`);
  });
});

describe("closing with unsaved changes", () => {
  it("asks, from Close and from My decks' bar", () => {
    const close = section(`this.on("#db-close",`, `this.on("#db-close-save"`);
    expect(close).toContain("this.isDraftDirty()");
    expect(close).toContain("this.closeAsk = true");
    const start = section("private startFromMyDecks", "private startScratch");
    expect(start).toContain("this.isDraftDirty()");
    expect(start).toContain("this.closeAsk = true");
    // Backing out of the question also forgets where you were going.
    expect(section(`this.on("#db-close-scrim"`, `this.on("#db-save"`)).toContain("this.pendingStart = null");
  });

  it("forgets where you were going when the save is refused or canceled", () => {
    expect(section(`this.on("#db-close-save"`, `this.on("#db-close-discard"`)).toContain("this.pendingStart = null");
  });

  it("asks before Edit replaces the open deck", () => {
    expect(section(`this.on("#dv-edit"`, `this.on(".dbcard"`)).toContain("this.startFromMyDecks(");
  });
});

describe("opening a saved deck", () => {
  it("uses its name in the list, so saving a renamed deck keeps the new name", () => {
    expect(section("private openSavedDraft", "this.markDraftClean()")).toContain("{ ...draft, name, savedAs: name }");
  });

  it("puts the cursor in the box when My decks opens Paste a deck", () => {
    expect(section(`this.on("#ld-paste"`, `this.on("#ld-precons"`)).toContain("#db-pastebox");
  });
});
