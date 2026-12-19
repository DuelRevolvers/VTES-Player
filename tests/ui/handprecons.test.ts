/**
 * Half-built legacy precons at an Any card table (hand-play-design.md §11,
 * owner 2026-12-11): the ones hand play can carry are offered, the rest are
 * listed greyed out with what blocks them.
 */
import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import legacy from "../../config/legacy-precons.json";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { importDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { handPreconCards, handPrecons, handPreconSource } from "../../src/ui/handprecons.ts";
import { buildTable, type TableConfig } from "../../src/ui/newgame.ts";

const file = catalogJson as unknown as CatalogFile;
const index = indexCatalog(file);
const all = handPrecons(file);
const find = (set: string, name: string) => all.find((p) => p.set === set && p.name === name);

// Positive control. Third Edition's Brujah antitribu was the one real deck
// hand play could carry, and wave 137 made it whole (0.13.14), so no real
// deck is dealable today. The control is BUILT, not skipped: Anarch Barons
// with each card hand play refuses swapped for another card of the same
// deck and kind, which leaves 22 cards for hand play and nothing blocked.
const DEALABLE = { set: "Anarchs", name: "Anarch Barons" };
const dealableFile: CatalogFile = (() => {
  const f = structuredClone(file);
  const real = all.find((p) => p.set === DEALABLE.set && p.name === DEALABLE.name)!;
  const byName = new Map(f.cards.map((c) => [c.name, c]));
  const refused = new Set(real.blocked.map((b) => byName.get(b.name)!.id));
  const deck = f.handPrecons!.find((p) => p.set === DEALABLE.set && p.name === DEALABLE.name)!;
  const kindOf = (id: number) => f.cards.find((c) => c.id === id)!.kind;
  for (const e of deck.cards) {
    if (!refused.has(e.id)) continue;
    const stand = deck.cards.find((o) => !refused.has(o.id) && kindOf(o.id) === kindOf(e.id))!;
    stand.copies += e.copies;
    e.copies = 0;
  }
  deck.cards = deck.cards.filter((e) => e.copies > 0);
  return f;
})();
const dealableAll = handPrecons(dealableFile);
const findDealable = () => dealableAll.find((p) => p.set === DEALABLE.set && p.name === DEALABLE.name);
// Negative control: 96% built, and Pier 13 is an equipment card that is a
// location in play, which hand play has no rule for.
const BLOCKED = { set: "Sabbat War", name: "Brujah antitribu" };

describe("the half-built legacy precons", () => {
  it("the real Anarch Barons is held back only by the cards the fixture swaps", () => {
    const p = find(DEALABLE.set, DEALABLE.name);
    expect(p).toBeDefined();
    expect(p!.dealable).toBe(false);
    expect(p!.blocked.length).toBeGreaterThan(0);
  });

  // §13.2 (0.13.44): Deploy the Hand is played by hand now, so wave D7's
  // Wooden Stake is the one card left between this deck and the table.
  it("NEGATIVE: Black Hand's Toreador antitribu waits on Wooden Stake alone", () => {
    const p = find("Black Hand", "Toreador antitribu");
    expect(p).toBeDefined();
    expect(p!.dealable).toBe(false);
    expect(p!.blocked.map((b) => b.name)).toEqual(["Wooden Stake"]);
    // And no deck is held back by the three cards Tool 1 carries.
    const tool1 = ["Deploy the Hand", "Sabbat Threat", "Antediluvian Awakening"];
    expect(all.flatMap((d) => d.blocked.map((b) => b.name)).filter((n) => tool1.includes(n))).toEqual([]);
  });

  it("offers a deck whose every card is built or played by hand", () => {
    const p = findDealable();
    expect(p).toBeDefined();
    expect(p!.blocked).toEqual([]);
    expect(p!.problems).toEqual([]);
    expect(p!.byHand).toBeGreaterThan(0);
    expect(p!.dealable).toBe(true);
  });

  it("NEGATIVE: greys out a deck with a card hand play refuses, and says why", () => {
    const p = find(BLOCKED.set, BLOCKED.name);
    expect(p).toBeDefined();
    expect(p!.dealable).toBe(false);
    expect(p!.problems).toEqual([]);
    const pier = p!.blocked.find((b) => b.name === "Pier 13, Port of Baltimore");
    expect(pier?.reason).toBe("an equipment card that is a location in play can't be played by hand yet");
    expect(handPreconSource(file, BLOCKED.set, BLOCKED.name)).toBeNull();
  });

  it("NEGATIVE: a deck short of p. 14's minimums is greyed out for its shape", () => {
    const starter = all.find((p) => p.name.startsWith("Starter Kit"));
    expect(starter).toBeDefined();
    expect(starter!.dealable).toBe(false);
    expect(starter!.problems.some((x) => x.startsWith("only "))).toBe(true);
  });

  it("NEGATIVE: lists no whole precon, no bundle, and no original of a re-release", () => {
    const whole = new Set(supportedPrecons().map((p) => `${p.set}|${p.name}`));
    for (const p of all) expect(whole.has(`${p.set}|${p.name}`), `${p.set} ${p.name}`).toBe(false);
    expect(all.filter((p) => legacy.notDecks.includes(p.set))).toEqual([]);
    for (const [old, newer] of Object.entries(legacy.rereleasedBy)) {
      const names = new Set(all.filter((p) => p.set === newer).map((p) => p.name));
      const whole2 = supportedPrecons().filter((p) => p.set === newer).map((p) => p.name);
      for (const n of whole2) names.add(n);
      expect(all.filter((p) => p.set === old && names.has(p.name))).toEqual([]);
    }
    // Camarilla Edition's Brujah has no First Blood counterpart, so it stays.
    expect(find("Camarilla Edition", "Brujah")).toBeDefined();
  });
});

describe("dealing one", () => {
  const source = handPreconSource(dealableFile, DEALABLE.set, DEALABLE.name)!;
  const config = (kind: "you" | "ai", handPlay: boolean): TableConfig => ({
    seats: [
      { name: "Alice", kind, deck: source },
      { name: "Bob", kind: "ai", deck: { kind: "precon", set: supportedPrecons()[0]!.set, name: supportedPrecons()[0]!.name } },
    ],
    seed: 1,
    maxTurns: null,
    privateGame: true,
    ...(handPlay ? { handPlay: true as const } : {}),
  });

  it("reads back as the printed deck, every copy, named as the precon is", () => {
    expect(source.kind).toBe("paste");
    expect(source.name).toBe("Anarch Barons — Anarchs");
    const { deck, report } = importDeck(source.kind === "paste" ? source.text : "", "Alice", index);
    expect(report.unknown).toEqual([]);
    expect(deck).not.toBeNull();
    const cards = handPreconCards(dealableFile, DEALABLE.set, DEALABLE.name)!;
    const want = (crypt: boolean) =>
      cards.filter((c) => (c.card.kind === "crypt") === crypt).reduce((n, c) => n + c.copies, 0);
    expect(deck!.crypt.length).toBe(want(true));
    expect(deck!.library.length).toBe(want(false));
    // The import's `byHand` is the LIBRARY played by hand; a vampire played
    // by hand sits in the crypt. Together they are the precon's count.
    const unbuilt = (crypt: boolean) =>
      cards
        .filter((c) => (c.card.kind === "crypt") === crypt && c.card.status !== "playable")
        .reduce((n, c) => n + c.copies, 0);
    expect(unbuilt(true)).toBeGreaterThan(0);
    expect(report.byHand!.reduce((n, c) => n + c.copies, 0)).toBe(unbuilt(false));
    expect(unbuilt(false) + unbuilt(true)).toBe(findDealable()!.byHand);
  });

  it("deals at an Any card table", () => {
    const build = buildTable(config("you", true), index);
    expect(build.problems).toEqual([]);
    expect(build.setup!.handPlay).toBe(true);
  });

  it("NEGATIVE: a bot can't hold it, and a Whole cards only table won't deal it", () => {
    const bot = buildTable(config("ai", true), index);
    expect(bot.setup).toBeNull();
    expect(bot.problems.map((p) => p.problem).some((p) => p.startsWith("a bot can't hold a card played by hand: "))).toBe(true);
    const whole = buildTable(config("you", false), index);
    expect(whole.setup).toBeNull();
    expect(whole.problems.some((p) => p.seat === "Alice")).toBe(true);
  });
});
