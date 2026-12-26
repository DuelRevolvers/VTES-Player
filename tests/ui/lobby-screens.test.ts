/** The lobby, Join a game, and Choose a deck (src/ui/lobbyview.ts). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { supportedPrecons } from "../../src/ui/deckimport.ts";
import {
  deckSets,
  deckWindowMarkup,
  guestBar,
  hostBar,
  hostRulesMarkup,
  joinBar,
  parseProblems,
  playableMarkup,
  problemNotices,
  sourceLines,
  type DeckWindow,
} from "../../src/ui/lobbyview.ts";
import { buildTable, defaultTable } from "../../src/ui/newgame.ts";

const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
const precons = supportedPrecons().filter((p) => p.playable || p.halfDeck);

describe("the table rules", () => {
  it("come in the owner's order", () => {
    const html = hostRulesMarkup({
      legalDecks: false,
      tournament: null,
      handPlay: false,
      online: true,
      hints: false,
      dropWaitMs: 60_000,
    });
    const at = ["ng-legaldecks", "ng-tournament", "ng-handplay", "ng-hints", "ng-dropwait"].map((id) =>
      html.indexOf(`id="${id}"`),
    );
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});

describe("why the game can't start", () => {
  it("names a missing deck first, and still shows every other problem", () => {
    const table = defaultTable("Tester");
    table.seats[1]!.name = "Tester";
    table.seats[3]!.deck = null;
    const { problems } = buildTable(table);
    expect(hostBar(table.seats, problems).q).toBe("Bot 3 needs a deck");
    expect(problemNotices(problems).map((n) => n.title)).toEqual(["Two seats are named Tester"]);
  });

  it("names an open seat by its number", () => {
    const table = defaultTable("Tester");
    table.seats[2] = { name: "Bot 2", kind: "open", deck: null };
    const { problems } = buildTable(table);
    expect(hostBar(table.seats, problems).why).toContain("Seat 3 is open");
    expect(problemNotices(problems)).toEqual([]);
  });

  it("is ready when there are no problems", () => {
    const table = defaultTable("Tester");
    expect(hostBar(table.seats, buildTable(table).problems)).toMatchObject({ ready: true, q: "4 seats, all set" });
  });

  it("puts a guest's sentences back beside their seats, whole", () => {
    const problems = parseProblems(["A: B: banned in tournaments: X", "loading the card list"], ["A: B"]);
    expect(problemNotices(problems)).toEqual([
      { title: "A: B's deck can't be used at this table", detail: "Banned in tournaments: X" },
      { title: "Loading the card list", detail: "" },
    ]);
    expect(guestBar([], problems, "Morgan").q).toBe("You're watching this table");
  });
});

describe("what you can play here", () => {
  it("lists every set with a ready-made deck", () => {
    const sets = new Set(precons.map((p) => p.set));
    expect(deckSets(precons).map(([s]) => s)).toEqual([...sets]);
    expect(deckSets(precons).reduce((n, [, c]) => n + c, 0)).toBe(precons.length);
    for (const set of sets) expect(playableMarkup(precons)).toContain(set.replace(/&/g, "&amp;"));
  });
});

describe("Choose a deck", () => {
  const window: DeckWindow = {
    who: "Tester",
    tab: "paste",
    set: "",
    notYet: false,
    mine: [],
    precons,
    older: null,
    inUse: new Set(),
    paste: "\n2x <Blood Doll>",
    pasteName: 'My "deck"',
    error: "",
  };

  it("draws the pasted list and its name back, so a repaint keeps them", () => {
    const html = deckWindowMarkup(window);
    expect(html).toContain(">\n\n2x &lt;Blood Doll&gt;</textarea>");
    expect(html).toContain('value="My &quot;deck&quot;"');
    expect(shell).toContain("this.seatPaste = pasteBox.value");
    expect(shell).toContain("this.seatPasteName = pasteNameBox.value");
  });

  it("names an older ready-made deck and its set, though it travels as a list", () => {
    const list = { kind: "paste", text: "Crypt", name: "Samedi — Heirs to the Blood" } as const;
    const older = { set: "Heirs to the Blood", name: "Samedi" };
    expect(sourceLines(list, "AB12", "Your deck", older)).toEqual({ title: "Samedi", sub: "Heirs to the Blood · AB12" });
    expect(sourceLines({ ...list, name: "Mine" }, null, "Your deck")).toEqual({ title: "Mine", sub: "Your deck" });
    // The match is on the name the list travels under, not the deck's own.
    expect(shell).toContain("source.name === deck.name && source.text === deck.text");
  });

  it("clears a bot's deck when its seat is opened, so nobody's seat is dealt", () => {
    expect(shell).toContain(`if (kind === "open") seat.deck = null;`);
  });

  it("keeps its buttons apart from the Build tab's", () => {
    const html = deckWindowMarkup({ ...window, tab: "pre" });
    expect(html).toContain('data-pick="precon"');
    expect(html).not.toMatch(/precon dbprecon|class="precon/);
    expect(shell).toContain(`this.on(".dtile[data-pick]"`);
    expect(shell).toContain(`this.on(".dbprecon"`);
  });
});

describe("Join a game", () => {
  it("waits for a code", () => {
    expect(joinBar("  ", false, false).off).toBe(true);
    expect(joinBar("k7m2qp", true, false)).toMatchObject({ off: false, q: "Watch table K7M2QP" });
  });
});
