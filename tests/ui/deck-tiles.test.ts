/**
 * The 0.11.81 Deck Builder bundle (docs/deck-builder-design.md §18–§19):
 * saved decks as tiles, Paste a deck, the Build tab's new order, click to
 * toggle in the advanced search, the full-width screen, and "Save
 * successful".
 *
 * Behaviour is tested against the REAL catalogue wherever it is pure; the
 * screen is a string-built UI, so what it draws is pinned from the source.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { emptyDraft, indexCatalog, parseDraft, setCount } from "../../src/ui/deckbuild.ts";
import {
  DECK_TILES_KEY,
  deckTileFacts,
  loadDeckTileViews,
  saveDeckTileViews,
} from "../../src/ui/decktiles.ts";

const file = catalog as unknown as CatalogFile;
const { byId, byName, byPrinted } = indexCatalog(file);

/** A card by exact catalogue name, or a loud failure. */
function card(name: string): CatalogCard {
  const found = file.cards.find((c) => c.name === name);
  if (!found) throw new Error(`no card named "${name}" in the catalogue`);
  return found;
}

const read = (...p: string[]): string =>
  readFileSync(join(import.meta.dirname, "..", "..", ...p), "utf8");
const shell = read("src", "ui", "shell.ts");
const loop = read("src", "ui", "loop.ts");
const css = read("src", "ui", "style.css");

/** The slice of the source between two markers — the body of one method. */
function section(src: string, from: string, to: string): string {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start + from.length);
  expect(start, from).toBeGreaterThan(-1);
  expect(end, to).toBeGreaterThan(start);
  return src.slice(start, end);
}

describe("Paste a deck reads what the sites export", () => {
  it("reads a crypt line with its stat columns after the name", () => {
    // VDB and the TWDA print capacity, disciplines, title and clan:group
    // after the name. Only the first words are the card.
    const { draft, unreadable } = parseDraft(
      "2x Ariane            5  CEL POT PRE  prince  Brujah:5",
      byName,
      byPrinted,
    );
    expect(unreadable).toEqual([]);
    expect(draft.counts[card("Ariane (G5)").id]).toBe(2);
  });

  it("takes the printing the GROUP column names", () => {
    const g3 = card("Annabelle Triabell (G3)");
    const g6 = card("Annabelle Triabell (G6)");
    const three = parseDraft("1x Annabelle Triabell  9  AUS CEL  Toreador:3", byName, byPrinted);
    const six = parseDraft("1x Annabelle Triabell  9  AUS CEL  Toreador:6", byName, byPrinted);
    expect(three.draft.counts[g3.id]).toBe(1);
    expect(three.draft.counts[g6.id]).toBeUndefined();
    expect(six.draft.counts[g6.id]).toBe(1);
    expect(six.draft.counts[g3.id]).toBeUndefined();
  });

  it("reads a bare name as the BASE card, and 'adv' as the advanced one", () => {
    // The catalogue lists the advanced printing first, so a bare
    // "Alan Sovereign" used to come out advanced.
    const base = card("Alan Sovereign (G3)");
    const adv = card("Alan Sovereign (G3 ADV)");
    expect(parseDraft("1x Alan Sovereign", byName, byPrinted).draft.counts[base.id]).toBe(1);
    expect(parseDraft("1x Alan Sovereign (ADV)", byName, byPrinted).draft.counts[adv.id]).toBe(1);
    // A full catalogue name is already specific and is taken as written.
    expect(parseDraft("1x Alan Sovereign (G3 ADV)", byName, byPrinted).draft.counts[adv.id]).toBe(1);
  });

  it("finds the deck's name however the site spells it", () => {
    expect(parseDraft("Name: From VDB\n2x Blood Doll", byName, byPrinted).draft.name).toBe("From VDB");
    expect(parseDraft("Deck Name: Saved here", byName, byPrinted).draft.name).toBe("Saved here");
  });

  it("still lists a line that names nothing, rather than dropping it", () => {
    const { unreadable } = parseDraft("3x Not A Real Card At All\n2x Blood Doll", byName, byPrinted);
    expect(unreadable).toEqual(["3x Not A Real Card At All"]);
  });
});

describe("a deck tile", () => {
  it("shows the first vampire IN THE DECK VIEW'S ORDER: biggest capacity first", () => {
    const small = card("Ariane (G5)"); // capacity 5
    const big = card("Annabelle Triabell (G3)"); // capacity 9
    let draft = setCount(emptyDraft("t"), small.id, 3);
    draft = setCount(draft, big.id, 1);
    const facts = deckTileFacts(draft, byId);
    expect(facts.top?.id).toBe(big.id);
    expect(facts.crypt).toBe(4);
    expect(facts.library).toBe(0);
    // Clans by copies: three Brujah beat one Toreador.
    expect(facts.clans).toEqual(["Brujah", "Toreador"]);
  });

  it("has no picture for a deck with no vampires — and says so, not nothing", () => {
    const doll = file.cards.find((c) => c.name === "Blood Doll")!;
    const facts = deckTileFacts(setCount(emptyDraft("t"), doll.id, 4), byId);
    expect(facts.top).toBeNull();
    expect(facts.library).toBe(4);
    expect(shell).toContain(`"No vampires yet"`);
  });

  it("is drawn from the catalogue's scan, through the card-folder switch", () => {
    const tiles = section(shell, "private savedDecksMarkup", "private savedDraft");
    expect(tiles).toContain("scanUrl(facts.top.image)");
    expect(tiles).toContain("deckTileFacts(draft, this.catalogIndex.byId)");
  });

  it("orders the crypt with ONE comparator wherever a crypt is listed", () => {
    const deckbuild = read("src", "ui", "deckbuild.ts");
    expect(deckbuild).toMatch(/\.sort\(byCryptOrder\)/);
    expect(read("src", "ui", "decktiles.ts")).toMatch(/\.sort\(byCryptOrder\)/);
    expect(section(shell, "private deckCardsMarkup", "private deckViewToggle")).toContain(
      ".sort(byCryptOrder)",
    );
  });
});

describe("the grid/list choice for saved decks", () => {
  const store = (): Pick<Storage, "getItem" | "setItem"> => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  };

  it("is stored under vtes-, so a backup carries it", () => {
    expect(DECK_TILES_KEY.startsWith("vtes-")).toBe(true);
  });

  it("starts as grid on both tabs", () => {
    expect(loadDeckTileViews(store())).toEqual({ decks: "grid", build: "grid" });
  });

  it("remembers each tab's choice APART", () => {
    const s = store();
    saveDeckTileViews(s, { decks: "list", build: "grid" });
    expect(loadDeckTileViews(s)).toEqual({ decks: "list", build: "grid" });
    // The failure to catch: one tab's toggle writing the other's field.
    expect(shell).toMatch(/\{ \.\.\.this\.deckTileViews, \[tab\]: view \}/);
    expect(shell).toContain(`this.deckTab === "build" ? "build" : "decks"`);
  });

  it("falls back to grid when what is stored is unreadable", () => {
    const s = store();
    s.setItem(DECK_TILES_KEY, "not json");
    expect(loadDeckTileViews(s)).toEqual({ decks: "grid", build: "grid" });
  });
});

describe("the Build tab's start screen (owner's order, 2026-11-28)", () => {
  const start = section(shell, "private deckStart", "private pastePanel");

  it("puts Start from scratch and Paste a deck first, then saved decks, then precons", () => {
    const at = (s: string): number => start.indexOf(s);
    expect(at(`id="db-scratch"`)).toBeGreaterThan(-1);
    expect(at(`id="db-paste"`)).toBeGreaterThan(at(`id="db-scratch"`));
    expect(at(`this.savedDecksMarkup("build")`)).toBeGreaterThan(at(`id="db-paste"`));
    expect(at("this.preconSetsMarkup(precons, null)")).toBeGreaterThan(
      at(`this.savedDecksMarkup("build")`),
    );
    // The dropdowns are gone.
    expect(start).not.toContain(`id="db-precon"`);
    expect(start).not.toContain(`id="db-saved"`);
  });

  it("draws the precons with the lobby's own renderer, and seats nobody", () => {
    expect((shell.match(/this\.preconSetsMarkup\(/g) ?? []).length).toBe(2);
    expect(section(shell, "private deckPanel", "private setsNote")).toContain(
      "this.preconSetsMarkup(precons, i)",
    );
    // Builder buttons carry no seat, and the lobby binds only seated ones.
    const sets = section(shell, "private preconSetsMarkup", "private deckPanel");
    expect(sets).toContain(`seat === null ? "precon dbprecon" : "precon"`);
    // A half-built precon (`.hprecon`, hand-play-design.md §11) is bound
    // apart, so this handler never seats one as a registry precon.
    expect(shell).toContain(`this.on(".precon[data-i]:not(.hprecon)"`);
    expect(shell).toContain(`this.on(".hprecon[data-i]"`);
    // Its own folds, all shut until opened.
    expect(sets).toContain("`build:set:${set}`");
  });

  it("opens a pasted list as a NEW, UNSAVED deck", () => {
    const load = section(shell, `this.on("#db-pasteload"`, "// START FROM SCRATCH ASKS");
    expect(load).toContain("parseDraft(text, byName, byPrinted)");
    expect(load).toContain("savedAs: null");
    expect(load).toContain("this.draftUnreadable = unreadable");
    // Not marked clean: closing it asks to save, since it exists nowhere else.
    expect(load).not.toContain("this.markDraftClean()");
    expect(load).toContain("this.draftBaseline = null");
  });
});

describe("My decks", () => {
  it("no longer has a paste box (it moved to Paste a deck)", () => {
    const lib = section(shell, "private deckLibrary", "private deckListToggle");
    expect(lib).not.toContain("pastebox");
    expect(lib).not.toContain("decksave");
    expect(shell).not.toContain("private deckImporter");
    // The lobby keeps its own.
    expect(section(shell, "private deckPanel", "private setsNote")).toContain("pastebox");
  });
});

describe("advanced search lists", () => {
  it("toggle one item per click", () => {
    const multi = section(shell, "const multi = ", "const single = ");
    expect(multi).toContain(`addEventListener("mousedown"`);
    expect(multi).toContain("opt.selected = !opt.selected");
    expect(multi).toContain("ev.preventDefault()");
  });

  it("keep their scroll through the repaint each click makes", () => {
    const keepers = section(shell, "const SCROLL_KEEPERS", ";");
    const search = read("src", "ui", "cardsearch.ts");
    for (const id of ["types", "clans", "disc", "sects", "titles", "sets", "groups"]) {
      expect(keepers).toContain(`"#cs-${id}"`);
      // And each one really is one of the multi-select lists.
      expect(search).toContain(`id="cs-${id}" multiple`);
    }
  });
});

describe("the Deck Builder spans the window", () => {
  it("has no fixed cap on its width", () => {
    expect(css).toContain(".shell .card.deckbuilder { width: 100%; }");
    expect(css).not.toMatch(/\.card\.deckbuilder \{[^}]*1180px/);
  });
});

describe("Save successful (owner request, 2026-11-28)", () => {
  const notice = read("src", "ui", "notice.ts");

  it("lives outside the repainted root, so a save's own repaint cannot remove it", () => {
    expect(notice).toContain("document.body.append(box)");
    expect(notice).toContain(`"Save successful"`);
    expect(notice).toContain(`ok.textContent = "OK"`);
    // Names people typed go in as text, never as markup.
    expect(notice).toContain("p.textContent = detail");
  });

  it("follows every save that is clicked, the overwrite included", () => {
    const save = section(shell, "private async saveDraft", "private wireCardSearch");
    // After the store is written and the screen is clean.
    expect(save.indexOf("showSaved(")).toBeGreaterThan(save.indexOf("this.markDraftClean()"));
    expect(save).toMatch(/replaced === null[\s\S]{0,300}over the old copy/);
    expect(shell).toMatch(/#psave[\s\S]{0,2000}showSaved\("Your profile is saved\."\)/);
    expect(shell).toMatch(/\.savekeep[\s\S]{0,400}showSaved\(/);
    expect(shell).toMatch(/#botnames-save[\s\S]{0,3000}showSaved\(/);
    expect(shell).toMatch(/\.decksave[\s\S]{0,700}showSaved\(/);
    expect(loop).toMatch(/saveAs\(name[\s\S]{0,600}showSaved\(/);
  });

  it("follows the downloads too (the owner's choice)", () => {
    expect(shell).toMatch(/#bk-download[\s\S]{0,400}showSaved\(/);
    expect(loop).toMatch(/#download[\s\S]{0,200}showSaved\(/);
  });

  it("says nothing on the AUTOMATIC saves", () => {
    // The Last game slot, every turn.
    const auto = loop.slice(loop.indexOf("autoSave(history.snapshot()"));
    expect(auto.slice(0, 300)).not.toContain("showSaved");
    // The backup timer writes through autosaveNow, which never shows it;
    // only the Save now button does, once the file is written.
    expect(section(shell, "private async autosaveNow", "private onBackupTab")).not.toContain(
      "showSaved",
    );
    expect(shell).toMatch(/#bk-now[\s\S]{0,400}if \(wrote\) showSaved\(/);
  });
});
