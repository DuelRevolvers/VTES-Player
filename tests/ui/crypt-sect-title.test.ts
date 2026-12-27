/**
 * Every crypt card's SECT and TITLE, checked against its printed text.
 *
 * Titles are votes (p. 28, `TITLE_VOTES`), so a title the importer fails
 * to read is a vampire who silently votes with one fewer ballot than the
 * card says — the kind of wrong that never throws and never looks broken.
 * Sect matters for the same reason: half the political pool filters on it.
 *
 * Both are the only two crypt facts NOT read straight from the KRCG data:
 * they are parsed out of the card text, so they are the two that can rot.
 * This walks all 217 and reads the text back independently.
 */

import { describe, expect, it } from "vitest";
import registry from "../../src/cards/registry.json";
import type { CardRegistry } from "../../src/cards/types.ts";
import { importCryptCard, readCryptClause } from "../../src/ui/cardinfo.ts";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { CITY_TITLES, TITLE_VOTES, titleContestKey } from "../../src/engine/index.ts";
import type { VampireTitle } from "../../src/engine/index.ts";
import { makeMinion } from "../engine/fixtures.ts";

const reg = registry as unknown as CardRegistry;
const crypt = Object.values(reg.entries)
  .map((e) => e.card)
  .filter((c) => c.kind === "crypt");

/**
 * The sect/title clause: everything before the first "." or ":".
 *
 * The leading "Advanced," is dropped first, exactly as `importCryptCard`
 * does — it is a card-type marker, not part of the clause (p. 6). Reading
 * it as part of the clause is what hid the sect and the title on every
 * advanced vampire until the legacy groups brought some into the pool.
 */
const clauseOf = (text: string): string =>
  (/^[^.:]*/.exec(text.trim().replace(/^Advanced,\s*/i, ""))?.[0] ?? "").trim();

/** Every title word the rulebook prints, read from the ENGINE's own vote
 *  table rather than a second list here — one question, one place.
 *
 *  LONGEST FIRST, and on word boundaries: "Archbishop" contains "bishop",
 *  and a naive substring scan reads six real archbishops as bishops —
 *  which is the 1-vote-vs-2-vote error this file exists to catch, so it
 *  had better not be the test making it. */
const TITLE_WORDS: Array<{ word: string; title: VampireTitle }> = (
  Object.keys(TITLE_VOTES) as VampireTitle[]
)
  .map((t) => ({ word: t === "innerCircle" ? "inner circle" : t, title: t }))
  .sort((a, b) => b.word.length - a.word.length);

/** The title a card PRINTS, read independently of the importer: a title word
 *  in the clause, or "Xaviar has 2 votes (titled)", which page 40 treats as a
 *  title and which comes after the clause. */
function printedTitle(text: string): VampireTitle | null {
  const lower = clauseOf(text).toLowerCase();
  const votes = /\b([12]) votes? \(titled\)/.exec(text)?.[1];
  return (
    TITLE_WORDS.find((t) => new RegExp(`\\b${t.word}\\b`).test(lower))?.title ??
    (votes === undefined ? null : votes === "1" ? "votes1" : "votes2")
  );
}

describe("every crypt card's sect", () => {
  it("is read for all 217, or the card prints no sect at all", () => {
    const missing = crypt.filter((c) => {
      const clause = clauseOf(c.cardText).toLowerCase();
      const printsSect = /^(camarilla|sabbat|anarch|independent|laibon)\b/.test(clause);
      return printsSect && importCryptCard(c.id).sect === null;
    });
    expect(missing.map((c) => `${c.name}: ${clauseOf(c.cardText)}`)).toEqual([]);
  });

  it("invents no sect for a card that prints none", () => {
    // The negative space. A parse that defaulted to "camarilla" would pass
    // the test above and quietly make every sect filter wrong.
    const invented = crypt.filter((c) => {
      const clause = clauseOf(c.cardText).toLowerCase();
      const printsSect = /^(camarilla|sabbat|anarch|independent|laibon)\b/.test(clause);
      return !printsSect && importCryptCard(c.id).sect !== null;
    });
    expect(invented.map((c) => c.name)).toEqual([]);
  });
});

describe("every crypt card's title", () => {
  it("is read whenever the card prints one — a missed title is a lost vote", () => {
    const missed: string[] = [];
    for (const c of crypt) {
      const printed = printedTitle(c.cardText);
      if (!printed) continue;
      const got = importCryptCard(c.id).title;
      if (got !== printed) {
        missed.push(
          `${c.name}: printed "${printed}" (${TITLE_VOTES[printed]} votes), parsed ${String(got)} — "${clauseOf(c.cardText)}"`,
        );
      }
    }
    expect(missed).toEqual([]);
  });

  it("invents no title for a card that prints none", () => {
    const invented = crypt.filter(
      (c) => printedTitle(c.cardText) === null && importCryptCard(c.id).title !== null,
    );
    expect(invented.map((c) => `${c.name}:${clauseOf(c.cardText)}`)).toEqual([]);
  });

  it("reads the city for every city title, and for no other title", () => {
    // "prince of Melbourne" is contestable by another claim to Melbourne
    // (p. 39-40); a title with no city is not. Both directions matter.
    for (const c of crypt) {
      const v = importCryptCard(c.id);
      if (v.title === null) continue;
      const hasOf = / of \w/i.test(clauseOf(c.cardText));
      if (CITY_TITLES.includes(v.title) && hasOf) {
        expect(v.titleCity, `${c.name} should name a city`).toBeTruthy();
      }
      if (!CITY_TITLES.includes(v.title)) {
        expect(v.titleCity, `${c.name} is not a city title`).toBeUndefined();
      }
    }
  });
});

describe("a city with full stops in it", () => {
  const all = (catalogFile as unknown as CatalogFile).cards.filter((c) => c.kind === "crypt");
  const DC = "Washington, D.C.";

  it("Washington, D.C. is read whole, and none of it is left in the ability", () => {
    const read = all
      .filter((c) => c.text.includes(DC))
      .map((c) => {
        const { title, titleCity, ability } = readCryptClause(c.text);
        return [c.name, title, titleCity, ability?.split(" ").slice(0, 3).join(" ")];
      });
    expect(read).toEqual([
      ["Armin Brenner (G4)", "archbishop", DC, "When a referendum"],
      ["Benjamin Rose (G5)", "prince", DC, "Benjamin can call"],
      ["Marcus Vitel (G3)", "prince", DC, "Marcus can burn"],
      ["Sascha Vykos, The Angel of Caine (G2 ADV)", "archbishop", DC, "If Sascha is"],
    ]);
    expect(readCryptClause(`Camarilla Prince of ${DC}`)).toMatchObject({ titleCity: DC, ability: null });
  });

  it("Emerson Bridges prints it without the stops, and is prince of the same city", () => {
    const emerson = all.find((c) => c.id === 200419)!;
    expect(emerson.text).toBe("Camarilla Prince of Washington, DC.");
    expect(readCryptClause(emerson.text)).toEqual({ sect: "camarilla", title: "prince", titleCity: DC, ability: null });
    const v = handVampireDef(emerson);
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    const key = (city: string): string | null =>
      titleContestKey(makeMinion("P", "Alice", { sect: "camarilla", title: "prince", titleCity: city }));
    expect(key(v.def.titleCity!)).not.toBeNull();
    expect(key(v.def.titleCity!)).toBe(key(importCryptCard(200190).titleCity!)); // Benjamin Rose
    // NEGATIVE: only initials after a comma gain stops.
    expect(readCryptClause("Camarilla Prince of Washington.").titleCity).toBe("Washington");
    expect(readCryptClause("Camarilla Prince of DC.").titleCity).toBe("DC");
  });

  it("NEGATIVE: any other clause still ends at its first full stop or colon", () => {
    let checked = 0;
    for (const c of all) {
      if (c.text.includes(DC) || c.id === 200419) continue; // Emerson Bridges, tested alone
      const { sect, titleCity } = readCryptClause(c.text);
      if (sect === null) continue;
      checked++;
      if (titleCity !== undefined) expect(clauseOf(c.text).endsWith(` of ${titleCity}`), c.name).toBe(true);
    }
    expect(checked).toBeGreaterThan(1000);
  });

  // Marcus Vitel was the hand-played one until Bundle J's wave J3 built him.
  it("a hand-played prince contests the same city as the built ones and Praxis Seizure", () => {
    expect(reg.entries[200419]).toBeUndefined();
    const v = handVampireDef(all.find((c) => c.id === 200419)!); // Emerson Bridges
    const marcus = importCryptCard(200915);
    expect(marcus).toMatchObject({ title: "prince", titleCity: DC });
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def.titleCity).toBe(DC);
    const built = importCryptCard(200190); // Benjamin Rose
    const key = (city: string | undefined): string | null =>
      titleContestKey(makeMinion("P", "Alice", { sect: "camarilla", title: "prince", ...(city ? { titleCity: city } : {}) }));
    expect(key(v.def.titleCity)).not.toBeNull();
    expect(key(v.def.titleCity)).toBe(key(built.titleCity));
    expect(key(v.def.titleCity)).toBe(key(marcus.titleCity));
    expect(key(v.def.titleCity)).toBe(key("Praxis Seizure: Washington, D.C.".split(": ")[1]));
    // NEGATIVE: another city isn't contested.
    expect(key(v.def.titleCity)).not.toBe(key("Chicago"));
  });
});
