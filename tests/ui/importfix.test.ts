/**
 * The import fixer (docs/meialua-ideas-design.md §10.1).
 *
 * A pasted line `parseDraft` cannot read becomes a box with up to three
 * "did you mean" names. THE RISKS are not the edit distance:
 *
 *  1. A suggestion `parseDraft` does not read. It would be offered, taken,
 *     and the line reported all over again. So every suggestion is checked
 *     by READING it, on a spread of real cards, not by looking it up in the
 *     list it came from.
 *  2. Suggesting something for nothing. A fixer that always has an answer is
 *     a guesser; gibberish must get no suggestion.
 *  3. Losing the count, or the other lines, when one line is replaced.
 *  4. A fix that wipes what was done in the builder since the paste.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import catalog from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { emptyDraft, indexCatalog, parseDraft, withCard } from "../../src/ui/deckbuild.ts";
import {
  allowedDistance,
  applyImportDelta,
  editDistance,
  editedLine,
  fixerMarkup,
  replaceDeckLine,
  replaceName,
  splitLine,
  suggestNames,
} from "../../src/ui/importfix.ts";

const file = catalog as unknown as CatalogFile;
const { byName, byPrinted } = indexCatalog(file);

function card(name: string): CatalogCard {
  const found = byName.get(name.toLowerCase());
  if (!found) throw new Error(`no card named "${name}" in the catalogue`);
  return found;
}

const read = (text: string) => parseDraft(text, byName, byPrinted);

describe("editDistance", () => {
  it("counts insertions, deletions and substitutions", () => {
    expect(editDistance("kitten", "sitting")).toBe(3);
    expect(editDistance("blood doll", "blood dol")).toBe(1);
    expect(editDistance("doll", "dull")).toBe(1);
    expect(editDistance("", "abc")).toBe(3);
    expect(editDistance("same", "same")).toBe(0);
  });

  it("counts a swap of neighbours as one", () => {
    expect(editDistance("deflection", "deflcetion")).toBe(1);
    expect(editDistance("ab", "ba")).toBe(1);
  });

  it("stops at the cutoff, and says only that it was passed", () => {
    expect(editDistance("abcdefgh", "zzzzzzzz", 2)).toBe(3);
    expect(editDistance("short", "a much longer name", 3)).toBe(4);
    // Within the cutoff it is exact.
    expect(editDistance("blood doll", "blood dol", 2)).toBe(1);
  });
});

describe("allowedDistance", () => {
  it("is one letter in four, from one to four, and none under four letters", () => {
    expect(allowedDistance(3)).toBe(0);
    expect(allowedDistance(4)).toBe(1);
    expect(allowedDistance(7)).toBe(1);
    expect(allowedDistance(10)).toBe(2);
    expect(allowedDistance(16)).toBe(4);
    expect(allowedDistance(60)).toBe(4);
  });
});

describe("splitLine", () => {
  it("separates the count and the SB mark from the name, and keeps what follows", () => {
    expect(splitLine("2x Blood Doll")).toEqual({ lead: "2x ", rest: "Blood Doll" });
    expect(splitLine("3. Deflection")).toEqual({ lead: "3. ", rest: "Deflection" });
    expect(splitLine("SB: 2x Blood Doll")).toEqual({ lead: "SB: 2x ", rest: "Blood Doll" });
    expect(splitLine("1 Ariane 5 cel pot").rest).toBe("Ariane 5 cel pot");
    // No count: all name.
    expect(splitLine("Blood Doll")).toEqual({ lead: "", rest: "Blood Doll" });
  });
});

describe("suggestNames", () => {
  it("puts the right card first for a one-letter typo", () => {
    expect(suggestNames("2x Blood Dol", byName)[0]).toBe("Blood Doll");
    expect(suggestNames("2x Blood Dolll", byName)[0]).toBe("Blood Doll");
    expect(suggestNames("2x Blood Doxl", byName)[0]).toBe("Blood Doll");
    // Two neighbours swapped is one slip.
    expect(suggestNames("3x Deflcetion", byName)[0]).toBe("Deflection");
  });

  it("matches across accents and capitals, and offers the card's own spelling", () => {
    expect(suggestNames("3 auto-da-fe", byName)).toEqual(["Auto-da-fé"]);
    expect(suggestNames("1x KUYEN", byName)).toEqual(["Kuyén"]);
    // And the other way round: an accent the card does not have.
    expect(suggestNames("2x Blóod Dóll", byName)[0]).toBe("Blood Doll");
  });

  it("reads the line the way parseDraft does: count formats, SB mark, stat columns", () => {
    for (const line of [
      "2x Blood Dol",
      "2 Blood Dol",
      "2. Blood Dol",
      "2 - Blood Dol",
      "2 x Blood Dol",
      "SB: 2x Blood Dol",
      "Blood Dol",
    ]) {
      expect(suggestNames(line, byName)[0], line).toBe("Blood Doll");
    }
    // A site prints the vampire's columns after its name.
    const names = suggestNames("1x Arianne 5 cel pot pre prince Brujah:5", byName);
    expect(names[0]).toBe("Ariane");
  });

  it("prefers the name that starts the way the line does", () => {
    // "Dodd" is as far from "Dodg" as "Dodge" is, but it is not what was meant.
    expect(suggestNames("2x Dodg", byName)[0]).toBe("Dodge");
  });

  it("returns at most three, or as many as asked for", () => {
    const line = "1x Arianne";
    const wide = suggestNames(line, byName, 10);
    expect(wide.length).toBeGreaterThan(3);
    expect(suggestNames(line, byName)).toEqual(wide.slice(0, 3));
    expect(suggestNames(line, byName, 1)).toEqual(wide.slice(0, 1));
    expect(suggestNames(line, byName, 0)).toEqual([]);
  });

  it("returns nothing for gibberish, and for a name only vaguely like anything", () => {
    expect(suggestNames("2x Qzxwv Jkplm Ttrr", byName)).toEqual([]);
    expect(suggestNames("3x Not A Real Card At All", byName)).toEqual([]);
    expect(suggestNames("1x", byName)).toEqual([]);
    expect(suggestNames("", byName)).toEqual([]);
    // A short name gets no tolerance: "Fog" is not "Dog".
    expect(suggestNames("1x Xyz", byName)).toEqual([]);
    // Half of a name is not a typo of it.
    expect(suggestNames("2x Blood", byName)).not.toContain("Blood Doll");
  });

  it("only ever offers names parseDraft reads, on a spread of real cards", () => {
    // Every 37th card, a letter dropped from its name: the fixture BUILDS
    // its sample and asserts how big it is, rather than skipping.
    const cards = file.cards.filter((c, i) => i % 37 === 0 && c.printedName.length >= 5);
    let offered = 0;
    let recovered = 0;
    let tried = 0;
    for (const c of cards) {
      const mangled = c.printedName.slice(0, 2) + c.printedName.slice(3);
      const line = `2x ${mangled}`;
      // Only a mangling that really is unreadable is a test of the fixer.
      if (read(line).unreadable.length === 0) continue;
      tried++;
      const names = suggestNames(line, byName);
      expect(names.length).toBeLessThanOrEqual(3);
      for (const name of names) {
        offered++;
        // The name itself is one parseDraft knows...
        expect(byName.has(name.toLowerCase()), name).toBe(true);
        // ...and a line that takes it is READ, not reported again.
        const fixed = replaceName(line, name);
        expect(read(fixed).unreadable, `${line} -> ${fixed}`).toEqual([]);
        expect(fixed.startsWith("2x ")).toBe(true);
      }
      if (names.includes(c.printedName)) recovered++;
    }
    expect(tried).toBeGreaterThan(50);
    expect(offered).toBeGreaterThan(50);
    // One dropped letter is the case the feature is for.
    expect(recovered / tried).toBeGreaterThan(0.9);
  });

  it("keeps a vampire's group column, so the right printing is read", () => {
    const line = "1x Alan Sovereigm (G3 ADV)";
    const name = suggestNames(line, byName)[0]!;
    expect(name).toBe("Alan Sovereign");
    const fixed = replaceName(line, name);
    expect(fixed).toBe("1x Alan Sovereign (G3 ADV)");
    const got = read(fixed);
    expect(got.unreadable).toEqual([]);
    const id = Number(Object.keys(got.draft.counts)[0]);
    expect(file.cards.find((c) => c.id === id)!.name).toBe("Alan Sovereign (G3 ADV)");
  });
});

describe("replaceName", () => {
  it("keeps the count and its separator, and the SB mark", () => {
    expect(replaceName("3x Blood Dol", "Blood Doll")).toBe("3x Blood Doll");
    expect(replaceName("3. Blood Dol", "Blood Doll")).toBe("3. Blood Doll");
    expect(replaceName("SB: 2x Blood Dol", "Blood Doll")).toBe("SB: 2x Blood Doll");
  });

  it("replaces the words that were the name and keeps the rest", () => {
    expect(replaceName("1x Arianne 5 cel pot", "Ariane")).toBe("1x Ariane 5 cel pot");
    // A name of several words takes several.
    expect(replaceName("2x Cloak the Gatherin", "Cloak the Gathering")).toBe(
      "2x Cloak the Gathering",
    );
  });
});

describe("editedLine", () => {
  it("keeps what was typed when it has its own count", () => {
    expect(editedLine("3x Blod Dol", "2x Blood Doll")).toBe("2x Blood Doll");
  });
  it("puts the old count on a bare name, so correcting a name cannot lose how many", () => {
    expect(editedLine("3x Blod Dol", "Blood Doll")).toBe("3x Blood Doll");
    expect(editedLine("SB: 3x Blod Dol", "Blood Doll")).toBe("SB: 3x Blood Doll");
    expect(editedLine("SB: 3x Blod Dol", "SB: Blood Doll")).toBe("SB: 3x Blood Doll");
  });
  it("makes a cleared box an empty line", () => {
    expect(editedLine("3x Blod Dol", "   ")).toBe("");
  });
});

describe("replaceDeckLine", () => {
  const text = "Crypt (2 cards)\n2x Blood Dol\r\n1x Deflection\n\n3x Zzzz Qqqq";

  it("replaces line N and leaves every other line and every break alone", () => {
    const next = replaceDeckLine(text, 1, "2x Blood Doll");
    expect(next).toBe("Crypt (2 cards)\n2x Blood Doll\r\n1x Deflection\n\n3x Zzzz Qqqq");
    // The same line numbering parseDraft reports.
    const { unreadableLines } = read(text);
    expect(unreadableLines.map((l) => l.index)).toEqual([1, 4]);
    expect(replaceDeckLine(text, unreadableLines[1]!.index, "")).toBe(
      "Crypt (2 cards)\n2x Blood Dol\r\n1x Deflection\n\n",
    );
  });

  it("changes nothing for a line that is not there, and keeps one line one line", () => {
    expect(replaceDeckLine(text, 99, "x")).toBe(text);
    expect(replaceDeckLine(text, -1, "x")).toBe(text);
    expect(replaceDeckLine("a\nb", 0, "x\ny")).toBe("x y\nb");
  });

  it("after replacing, parseDraft no longer reports that line, and keeps the count", () => {
    const before = read("2x Blood Dol\n1x Deflection\n3x Qzxwv Jkplm");
    expect(before.unreadable).toEqual(["2x Blood Dol", "3x Qzxwv Jkplm"]);
    const target = before.unreadableLines[0]!;
    const name = suggestNames(target.text, byName)[0]!;
    const next = replaceDeckLine("2x Blood Dol\n1x Deflection\n3x Qzxwv Jkplm", target.index, replaceName(target.text, name));
    const after = read(next);
    // That line is gone from the report; the other one is untouched.
    expect(after.unreadable).toEqual(["3x Qzxwv Jkplm"]);
    expect(after.unreadableLines).toEqual([{ index: 2, text: "3x Qzxwv Jkplm" }]);
    // And it was read with its count.
    expect(after.draft.counts[card("Blood Doll").id]).toBe(2);
    expect(after.draft.counts[card("Deflection").id]).toBe(1);
  });
});

describe("parseDraft's line index", () => {
  it("lists each unreadable line with its place, beside the unchanged strings", () => {
    const text = "Deck: Mine\n\n2x Blood Doll\n3x Nope Nope\nSideboard\n1x Also Nope\n1x Deflection";
    const got = read(text);
    expect(got.unreadable).toEqual(["3x Nope Nope", "1x Also Nope"]);
    expect(got.unreadableLines).toEqual([
      { index: 3, text: "3x Nope Nope" },
      { index: 5, text: "1x Also Nope" },
    ]);
    // The index points at the line in the text, however it is broken.
    const lines = text.split(/\r?\n/);
    for (const l of got.unreadableLines) expect(lines[l.index]!.trim()).toBe(l.text);
  });
  it("is empty for a list that reads whole", () => {
    expect(read("2x Blood Doll\n1x Deflection").unreadableLines).toEqual([]);
  });
});

describe("applyImportDelta", () => {
  const text = "2x Blood Dol\n1x Deflection\nSB: 1x Deflcetion";

  it("adds what the fixed line reads, and keeps what was done in the builder since", () => {
    const first = read(text);
    // The person has already changed the deck: one more Deflection, a name.
    let working = { ...first.draft, name: "Mine" };
    working = withCard(working, card("Deflection").id, 2);
    expect(working.counts[card("Deflection").id]).toBe(3);

    const fixed = replaceDeckLine(text, 0, "2x Blood Doll");
    const next = applyImportDelta(working, first.draft, read(fixed).draft);
    expect(next.counts[card("Blood Doll").id]).toBe(2);
    // Not rebuilt from the text: the extra copies and the name are still there.
    expect(next.counts[card("Deflection").id]).toBe(3);
    expect(next.name).toBe("Mine");
  });

  it("puts a fixed sideboard line in the sideboard, not the deck", () => {
    const first = read(text);
    expect(first.draft.sideboard).toBeUndefined();
    const fixed = replaceDeckLine(text, 2, replaceName("SB: 1x Deflcetion", "Deflection"));
    const next = applyImportDelta(first.draft, first.draft, read(fixed).draft);
    expect(next.sideboard).toEqual({ [card("Deflection").id]: 1 });
    expect(next.counts[card("Deflection").id]).toBe(1);
  });

  it("changes nothing when the edit still names no card, or the box is cleared", () => {
    const first = read(text);
    const still = read(replaceDeckLine(text, 0, "2x Blod Dolll Zzz"));
    expect(still.unreadable).toContain("2x Blod Dolll Zzz");
    expect(applyImportDelta(first.draft, first.draft, still.draft).counts).toEqual(first.draft.counts);
    const cleared = read(replaceDeckLine(text, 0, ""));
    expect(cleared.unreadable).not.toContain("2x Blood Dol");
    expect(applyImportDelta(first.draft, first.draft, cleared.draft).counts).toEqual(
      first.draft.counts,
    );
  });

  it("never holds a zero, and gives a deck with no sideboard no sideboard field", () => {
    const base = emptyDraft();
    const id = card("Deflection").id;
    const before = { ...base, counts: { [id]: 2 } };
    const after = { ...base, counts: {} };
    const out = applyImportDelta({ ...base, counts: { [id]: 2 } }, before, after);
    expect(out.counts).toEqual({});
    expect("sideboard" in out).toBe(false);
  });
});

describe("fixerMarkup", () => {
  it("is nothing when every line was read", () => {
    expect(fixerMarkup([], byName)).toBe("");
  });

  it("makes each line a box holding it, with buttons for the suggested names", () => {
    const html = fixerMarkup([{ index: 4, text: "2x Blood Dol" }], byName);
    expect(html).toContain(`class="fixbox"`);
    expect(html).toContain(`data-ix="4"`);
    expect(html).toContain(`value="2x Blood Dol"`);
    expect(html).toContain(`class="fixpick" data-ix="4" data-name="Blood Doll"`);
    // Keyboard: a real text input and real buttons, each named.
    expect(html).toContain(`aria-label="Line 5 of the list`);
    expect(html).toContain(`<button class="fixpick"`);
  });

  it("has no buttons for a line nothing is close to, and says so", () => {
    const html = fixerMarkup([{ index: 0, text: "2x Qzxwv Jkplm Ttrr" }], byName);
    expect(html).not.toContain(`<button`);
    expect(html).toContain("no close card name");
    expect(html).toContain(`class="fixbox"`);
  });

  it("escapes everything that came from the list", () => {
    const text = `2x <img src=x onerror="alert(1)"> & "Blood Dol`;
    const html = fixerMarkup([{ index: 0, text }], byName);
    expect(html).not.toContain("<img");
    expect(html).not.toContain(`onerror="alert`);
    expect(html).toContain("&lt;img");
    expect(html).toContain("&quot;");
    expect(html).toContain("&amp;");
  });

  it("shows a few boxes at a time and says how many are left", () => {
    const lines = Array.from({ length: 11 }, (_, i) => ({ index: i, text: `1x Zzzz ${i} Qqqq` }));
    const html = fixerMarkup(lines, byName, 8);
    expect(html.match(/class="fixbox"/g)?.length).toBe(8);
    expect(html).toContain("3 more after these");
    expect(fixerMarkup(lines.slice(0, 2), byName, 8)).not.toContain("more after these");
  });
});

/**
 * The screen is a string-built UI with no DOM in the tests, so the wiring is
 * pinned from the source, as `deck-tiles.test.ts` does for the rest of it.
 */
describe("the deck builder's wiring of the fixer", () => {
  const shell = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "shell.ts"), "utf8");
  const css = readFileSync(join(import.meta.dirname, "..", "..", "src", "ui", "style.css"), "utf8");
  const body = (from: string, to: string): string => {
    const start = shell.indexOf(from);
    const end = shell.indexOf(to, start + from.length);
    expect(start, from).toBeGreaterThan(-1);
    expect(end, to).toBeGreaterThan(start);
    return shell.slice(start, end);
  };

  it("keeps the text each deck was read from, from both ways in", () => {
    const paste = body(`this.on("#db-pasteload"`, "// --- the import fixer");
    expect(paste).toContain("unreadableLines");
    expect(paste).toContain("this.draftFix = ");
    const saved = body("private openSavedDraft", "private fixImportLine");
    expect(saved).toContain("this.draftFix = ");
    // And lets go of it wherever a deck is replaced or closed.
    expect((shell.match(/this\.draftFix = null;/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(body("private closeDraft", "private closeDialog")).toContain("this.draftFix = null");
  });

  it("a click or an edit replaces that line, reads the text again, and keeps the builder's work", () => {
    const fix = body("private fixImportLine", "private async saveDraft");
    expect(fix).toContain("replaceDeckLine(fix.source, index, line)");
    expect(fix).toContain("parseDraft(source, idx.byName, idx.byPrinted)");
    expect(fix).toContain("applyImportDelta(this.draft, before.draft, after.draft)");
    expect(fix).not.toContain("this.draft = after.draft");
    const wire = body(`this.on(".fixpick"`, "// START FROM SCRATCH ASKS");
    expect(wire).toContain("replaceName(line.text, name)");
    expect(wire).toContain(`addEventListener("change"`);
    expect(wire).toContain("editedLine(line.text, box.value)");
  });

  it("draws the boxes through fixerMarkup, which escapes, and styles them", () => {
    expect(body("private unreadableNote", "/** The deck itself")).toContain("fixerMarkup(");
    for (const cls of [".fixbox", ".fixpick", ".fixrow"]) expect(css).toContain(cls);
  });
});
