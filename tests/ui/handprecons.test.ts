/**
 * Half-built legacy precons at an Any card table (hand-play-design.md §11,
 * owner 2026-12-11): the ones hand play can carry are offered, the rest are
 * listed greyed out with what blocks them.
 */
import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import registryJson from "../../src/cards/registry.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import type { PreconDeck } from "../../src/cards/types.ts";
import legacy from "../../config/legacy-precons.json";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { importDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { handPreconCards, handPrecons, handPreconSource } from "../../src/ui/handprecons.ts";
import { buildTable, type TableConfig } from "../../src/ui/newgame.ts";

const file = catalogJson as unknown as CatalogFile;
const all = handPrecons(file);
const find = (set: string, name: string) => all.find((p) => p.set === set && p.name === name);

// Positive control: a deck that hand play carries. No half-built precon does
// any more: Bundle I's wave I9 built the last two whole. So this catalogue
// lists those two as half-built, with a vampire and two library cards of
// theirs printed under names that the pool doesn't have. The importer asks
// the registry what's built, so a new name is what makes them unbuilt, and no
// later wave can change that.
const DEALABLE = { set: "Black Hand", name: "Nosferatu antitribu" };
const UNBUILT: Record<string, string> = {
  "Kendrick (G2)": "Unbuilt Kendrick",
  "Brick Laying": "Unbuilt Laying",
  "Deploy the Hand": "Unbuilt Deploy",
};
const precons = (registryJson as unknown as { precons: PreconDeck[] }).precons;
const wholeDeck = (set: string, name: string): PreconDeck => {
  const deck = precons.find((p) => p.set === set && p.name === name);
  if (!deck) throw new Error(`no ${set} ${name}`);
  return deck;
};
const dealableFile: CatalogFile = {
  ...file,
  cards: file.cards.map((c) => {
    const name = UNBUILT[c.name];
    return name === undefined ? c : { ...c, name, printedName: name, status: "absent" as const };
  }),
  handPrecons: [
    ...(file.handPrecons ?? []),
    wholeDeck(DEALABLE.set, DEALABLE.name),
    wholeDeck("Black Hand", "Toreador antitribu"),
  ],
};
const index = indexCatalog(dealableFile);
const listed = handPrecons(dealableFile);
const findDealable = (name = DEALABLE.name) => listed.find((p) => p.set === DEALABLE.set && p.name === name);
// Negative control: Create Gargoyle becomes a minion, which hand play has no
// rule for. (Sabbat War's Brujah antitribu held this place until wave 138
// built it whole.)
const BLOCKED = { set: "Heirs to the Blood", name: "Gargoyles" };

describe("the half-built legacy precons", () => {
  // Anarch Barons was dealable by hand from 0.13.45. Bundle H's wave H8 built
  // its last cards, so it's a whole precon now, and so are the set's others.
  it("the Anarchs decks are whole, and no longer listed here", () => {
    const whole = supportedPrecons().filter((p) => p.set === "Anarchs");
    expect(whole.map((p) => p.name).sort()).toEqual(["Anarch Barons", "Anarch Gang", "Gangrel"]);
    for (const p of whole) {
      expect(p.unsupported, p.name).toEqual([]);
      expect(find("Anarchs", p.name), p.name).toBeUndefined();
    }
    expect(all.flatMap((d) => d.blocked.map((b) => b.name))).not.toContain("Go Anarch");
  });

  // §13.2 (0.13.44): Deploy the Hand is played by hand, and wave 138 built
  // Wooden Stake, the last card between this deck and the table.
  it("Black Hand's Toreador antitribu is dealable, now that Wooden Stake is built", () => {
    const p = findDealable("Toreador antitribu");
    expect(p).toBeDefined();
    expect(p!.byHand).toBeGreaterThan(0);
    expect(p!.dealable).toBe(true);
    expect(p!.blocked).toEqual([]);
    // And no deck is held back by the three cards Tool 1 carries.
    const tool1 = ["Deploy the Hand", "Sabbat Threat", "Antediluvian Awakening"];
    expect(all.flatMap((d) => d.blocked.map((b) => b.name)).filter((n) => tool1.includes(n))).toEqual([]);
  });

  it("lists neither of Black Hand's two decks now that they're whole", () => {
    for (const name of ["Nosferatu antitribu", "Toreador antitribu"]) expect(find("Black Hand", name), name).toBeUndefined();
  });

  it("offers a deck whose every card is built or played by hand", () => {
    const p = findDealable();
    expect(p).toBeDefined();
    expect(p!.blocked).toEqual([]);
    expect(p!.problems).toEqual([]);
    expect(p!.byHand).toBeGreaterThan(0);
    expect(p!.dealable).toBe(true);
    // One of its library cards that is played by hand, because it isn't built.
    const cards = handPreconCards(dealableFile, DEALABLE.set, DEALABLE.name)!;
    expect(cards.find((c) => c.card.name === "Unbuilt Laying")?.card.status).toBe("absent");
  });

  it("NEGATIVE: greys out a deck with a card hand play refuses, and says why", () => {
    const p = find(BLOCKED.set, BLOCKED.name);
    expect(p).toBeDefined();
    expect(p!.dealable).toBe(false);
    expect(p!.problems).toEqual([]);
    const gargoyle = p!.blocked.find((b) => b.name === "Create Gargoyle");
    expect(gargoyle?.reason).toMatch(/^a card that becomes a minion can't be played by hand yet/);
    expect(handPreconSource(file, BLOCKED.set, BLOCKED.name)).toBeNull();
  });

  it("NEGATIVE: a deck short of p. 14's minimums is greyed out for its shape", () => {
    // Bundle E's wave E8 built the last starter kit whole, so no half-built
    // deck is short any more. The kit's own list is read as a half-built one.
    expect(all.filter((p) => p.problems.length > 0)).toEqual([]);
    const kit = (registryJson as unknown as { precons: PreconDeck[] }).precons.find(
      (p) => p.set === "Third Edition" && p.name === "Starter Kit Tzimisce",
    )!;
    const [starter] = handPrecons({ ...file, handPrecons: [kit] });
    expect(starter!.blocked).toEqual([]);
    expect(starter!.dealable).toBe(false);
    expect(starter!.problems).toEqual(["only 6 crypt cards", "only 44 library cards"]);
    expect(handPreconSource({ ...file, handPrecons: [kit] }, kit.set, kit.name)).toBeNull();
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
    // Camarilla Edition's Brujah has no First Blood counterpart, so it isn't
    // dropped as an original. Wave D8 built it whole, so it's offered as a
    // whole precon and no longer listed here.
    expect(whole.has("Camarilla Edition|Brujah")).toBe(true);
    expect(find("Camarilla Edition", "Brujah")).toBeUndefined();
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
    expect(source.name).toBe("Nosferatu antitribu — Black Hand");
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
