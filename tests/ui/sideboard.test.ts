/**
 * The sideboard and the deck description (docs/deck-builder-design.md
 * §21, 0.11.84).
 *
 * The rules have no sideboard (p. 14), so the one thing that must never
 * happen is a sideboard card being DEALT. That is tested through the real
 * importer, the function the lobby runs, with a positive control: the
 * same card in the main deck IS dealt, so its absence means something.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { MIN_CRYPT, MIN_LIBRARY } from "../../src/ui/decks.ts";
import { importDeck, isSideboardHeader, sideboardLine } from "../../src/ui/deckimport.ts";
import {
  draftToText,
  emptyDraft,
  indexCatalog,
  isUnique,
  moveCard,
  parseDraft,
  reviewDraft,
  setCount,
  withSideCard,
  type DeckDraft,
} from "../../src/ui/deckbuild.ts";
import { deckTileFacts } from "../../src/ui/decktiles.ts";

const file = catalog as unknown as CatalogFile;
const { byId, byName, byPrinted } = indexCatalog(file);

const playable = (kind: "crypt" | "library"): CatalogCard[] =>
  file.cards.filter(
    (c) =>
      c.kind === kind &&
      c.status === "playable" &&
      !isUnique(c) &&
      !c.banned &&
      c.disciplines.length === 0 &&
      c.requiresClans.length === 0 &&
      c.requiresSects.length === 0,
  );

/**
 * A legal deck plus a sideboard of cards that are NOT in it: one more
 * vampire from the same group and one more library card, both playable,
 * so the importer could deal them if it read them.
 */
function deckWithSideboard(): { draft: DeckDraft; sideVampire: CatalogCard; sideCard: CatalogCard } {
  const vampires = file.cards.filter((c) => c.kind === "crypt" && c.group === "6" && c.status === "playable");
  expect(vampires.length).toBeGreaterThanOrEqual(5);
  const libs = playable("library");
  expect(libs.length).toBeGreaterThanOrEqual(7);
  let draft = emptyDraft("Test deck");
  for (const v of vampires.slice(0, 4)) draft = setCount(draft, v.id, 3); // 12 crypt
  for (const l of libs.slice(0, 6)) draft = setCount(draft, l.id, 10); // 60 library
  const sideVampire = vampires[4]!;
  const sideCard = libs[6]!;
  draft = withSideCard(draft, sideVampire.id, 1);
  draft = withSideCard(draft, sideCard.id, 2);
  return { draft, sideVampire, sideCard };
}

describe("the importer never deals a sideboard", () => {
  it("deals the main deck and nothing from the sideboard", () => {
    const { draft, sideVampire, sideCard } = deckWithSideboard();
    const text = draftToText(draft, byId);
    expect(text).toContain(`SB: 1x ${sideVampire.name}`);
    expect(text).toContain(`SB: 2x ${sideCard.name}`);
    const { deck, report } = importDeck(text, "You");
    expect(report.unknown).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.cryptCount).toBe(MIN_CRYPT);
    expect(report.libraryCount).toBe(MIN_LIBRARY);
    const names = [...report.crypt, ...report.library].map((c) => c.name);
    expect(names).not.toContain(sideVampire.name);
    expect(names).not.toContain(sideCard.name);
    expect(deck).not.toBeNull();
  });

  it("positive control: the same cards in the main deck ARE dealt", () => {
    const { draft, sideVampire, sideCard } = deckWithSideboard();
    const back = moveCard(moveCard(draft, sideVampire.id, "main"), sideCard.id, "main");
    const { report } = importDeck(draftToText(back, byId), "You");
    expect(report.cryptCount).toBe(MIN_CRYPT + 1);
    expect(report.libraryCount).toBe(MIN_LIBRARY + 1);
    const names = [...report.crypt, ...report.library].map((c) => c.name);
    expect(names).toContain(sideVampire.name);
    expect(names).toContain(sideCard.name);
  });

  it("stops dealing at a Sideboard header, for a list from another tool", () => {
    const { draft, sideVampire, sideCard } = deckWithSideboard();
    // Plain "2x Name" lines with no SB: mark, under a header only.
    const text = draftToText(draft, byId).replace(/^SB: /gm, "");
    expect(text).toMatch(/^Sideboard \(3 cards\)$/m);
    const { report } = importDeck(text, "You");
    expect(report.ok).toBe(true);
    expect(report.cryptCount).toBe(MIN_CRYPT);
    expect(report.libraryCount).toBe(MIN_LIBRARY);
    const names = [...report.crypt, ...report.library].map((c) => c.name);
    expect(names).not.toContain(sideVampire.name);
    expect(names).not.toContain(sideCard.name);
  });

  it("a sideboard card the player cannot deal does not stop the deck being dealt", () => {
    const missing = file.cards.find((c) => c.kind === "library" && c.status !== "playable");
    expect(missing).toBeDefined();
    const { draft } = deckWithSideboard();
    const text = draftToText(withSideCard(draft, missing!.id, 1), byId);
    const { report } = importDeck(text, "You");
    expect(report.unknown).toEqual([]);
    expect(report.unsupported).toEqual([]);
    expect(report.ok).toBe(true);
  });
});

describe("the deck text keeps the sideboard and the description", () => {
  const description = [
    "",
    "Rush early, bleed late.   ",
    "",
    "2 Taste of Vitae is plenty.",
    "Name: not the deck's name",
    "Sideboard",
    "",
  ].join("\n");

  it("round-trips both, and a description line is never a card or a name", () => {
    const { draft } = deckWithSideboard();
    const text = draftToText({ ...draft, description }, byId);
    const { draft: back, unreadable } = parseDraft(text, byName, byPrinted);
    expect(unreadable).toEqual([]);
    expect(back.name).toBe("Test deck");
    expect(back.counts).toEqual(draft.counts);
    expect(back.sideboard).toEqual(draft.sideboard);
    // Trailing spaces and the blank lines at either end go; the blank
    // line between paragraphs stays.
    expect(back.description).toBe(
      "Rush early, bleed late.\n\n2 Taste of Vitae is plenty.\nName: not the deck's name\nSideboard",
    );
    // Written once more, it is the same text: Close's unsaved-changes
    // check compares texts, so a reopened deck must not look edited.
    expect(draftToText(back, byId)).toBe(text);

    // And the importer reads the same text with no unknown line, the
    // real deck name, and a full main deck: the "Sideboard" line inside
    // the description did not start the sideboard.
    const { report } = importDeck(text, "You");
    expect(report.unknown).toEqual([]);
    expect(report.deckName).toBe("Test deck");
    expect(report.cryptCount).toBe(MIN_CRYPT);
    expect(report.libraryCount).toBe(MIN_LIBRARY);
  });

  it("a deck with neither reads back exactly as before", () => {
    let d = emptyDraft("Plain");
    d = setCount(d, playable("library")[0]!.id, 2);
    const text = draftToText(d, byId);
    expect(text).not.toMatch(/sideboard|description/i);
    const { draft: back } = parseDraft(text, byName, byPrinted);
    expect("sideboard" in back).toBe(false);
    expect("description" in back).toBe(false);
  });

  it("reads both sideboard shapes from other tools (§21.3)", () => {
    const [a, b] = playable("library");
    const header = `1 ${a!.name}\n\nSideboard:\n2 ${b!.name}`;
    const marked = `1 ${a!.name}\nSB: 2 ${b!.name}`;
    for (const text of [header, marked]) {
      const { draft, unreadable } = parseDraft(text, byName, byPrinted);
      expect(unreadable).toEqual([]);
      expect(draft.counts).toEqual({ [a!.id]: 1 });
      expect(draft.sideboard).toEqual({ [b!.id]: 2 });
    }
  });

  it("recognises the header and the mark, and nothing that merely mentions them", () => {
    for (const h of ["Sideboard", "SIDEBOARD:", "Sideboard (4 cards)", "Side board", "side-board (1)"]) {
      expect(isSideboardHeader(h), h).toBe(true);
    }
    for (const h of ["Sideboard tech for the mirror", "2x Sideboard", "Description: Sideboard"]) {
      expect(isSideboardHeader(h), h).toBe(false);
    }
    expect(sideboardLine("SB: 2x Deflection")).toBe("2x Deflection");
    expect(sideboardLine("sb:1 Deflection")).toBe("1 Deflection");
    expect(sideboardLine("2x Deflection")).toBeNull();
  });
});

describe("S and M move one copy", () => {
  it("moves one copy each way, and the last copy takes its row with it", () => {
    const lib = playable("library")[0]!;
    let d = setCount(emptyDraft(), lib.id, 2);
    d = moveCard(d, lib.id, "side");
    expect(d.counts[lib.id]).toBe(1);
    expect(d.sideboard?.[lib.id]).toBe(1);
    d = moveCard(d, lib.id, "side");
    expect(lib.id in d.counts).toBe(false);
    expect(d.sideboard?.[lib.id]).toBe(2);
    d = moveCard(d, lib.id, "main");
    expect(d.counts[lib.id]).toBe(1);
    expect(d.sideboard?.[lib.id]).toBe(1);
  });

  it("does nothing when the side it comes from has no copy", () => {
    const lib = playable("library")[0]!;
    const d = setCount(emptyDraft(), lib.id, 1);
    expect(moveCard(d, lib.id, "main")).toBe(d);
    const none = emptyDraft();
    expect(moveCard(none, lib.id, "side")).toBe(none);
  });
});

describe("nothing that judges a deck reads the sideboard (§21.5)", () => {
  it("the review and the tile count the main deck only", () => {
    const { draft } = deckWithSideboard();
    const review = reviewDraft(draft, byId);
    expect(review.counts).toEqual({ crypt: MIN_CRYPT, library: MIN_LIBRARY });
    expect(review.illegal).toEqual([]);
    const tile = deckTileFacts(draft, byId);
    expect(tile.crypt).toBe(MIN_CRYPT);
    expect(tile.library).toBe(MIN_LIBRARY);
  });

  it("a sideboard card the player cannot deal is not reported as unplayable", () => {
    const missing = file.cards.find((c) => c.kind === "library" && c.status !== "playable")!;
    const { draft } = deckWithSideboard();
    const review = reviewDraft(withSideCard(draft, missing.id, 1), byId);
    expect(review.unplayable).toEqual([]);
  });

  it("only the deck list draws it: no judge, advisor or tile reads it", () => {
    // PIN THE REASON, not a count: the sideboard is a second bag, and
    // every reader that judges a deck reads the first one. A new reader of
    // `.sideboard` in any of these files is a decision to revisit §21.5.
    const src = (...p: string[]): string => readFileSync(join(import.meta.dirname, "..", "..", ...p), "utf8");
    for (const f of ["deckadvice.ts", "decktiles.ts", "decknorms.ts", "deckthemes.ts", "decks.ts"]) {
      expect(src("src", "ui", f), f).not.toMatch(/\.sideboard\b|sideboardCards/);
    }
    const shell = src("src", "ui", "shell.ts");
    expect(shell.match(/sideboardCards\(/g)?.length).toBe(1);
    expect(shell).toMatch(/private mainAndSideMarkup[\s\S]*?sideboardCards\(draft, byId\)/);
  });

  it("draws MAIN DECK, SIDEBOARD, S, M and the description box", () => {
    const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
    expect(shell).toContain(`<div class="dbtitle">Main deck</div>`);
    expect(shell).toContain(`<div class="dbtitle">Sideboard`);
    expect(shell).toMatch(/class="dbswap dbtoside"[^>]*>S<\/button>/);
    expect(shell).toMatch(/class="dbswap dbtomain"[^>]*>M<\/button>/);
    // The description is the deck column's Details tab (owner, 2026-12-27).
    expect(shell).toMatch(/private descriptionBox[\s\S]*?<span>Description<\/span>[\s\S]*?id="db-desc"/);
    // In the viewer too, read only.
    expect(shell).toMatch(/private deckViewer[\s\S]*?class="dvdesc"/);
  });
});
