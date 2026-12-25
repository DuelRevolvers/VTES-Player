/**
 * Any card tables, step 1: the table setting and the deck path
 * (docs/hand-play-design.md §9.1, built 0.12.31). The engine half, the
 * hand window, is step 2; this file proves an unbuilt card can be dealt,
 * carried by the setup, and refused wherever the rules or §4 say so.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { importDeck, preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import type { DeckList } from "../../src/ui/decks.ts";
import { buildGame, validateDecks } from "../../src/ui/decks.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { buildTable, type TableConfig } from "../../src/ui/newgame.ts";

const index = indexCatalog(catalogFile as unknown as CatalogFile);
const card = (name: string): CatalogCard => {
  const c = index.byName.get(name.toLowerCase());
  expect(c, name).toBeDefined();
  expect(c!.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c!;
};

/** A playable precon, written out as a list, with extra lines added. */
const precon = supportedPrecons().find((p) => p.playable)!;
function deckText(extra: string[] = []): string {
  const deck = preconDeck(precon.set, precon.name, "Alice")!;
  const crypt = new Map<number, number>();
  for (const v of deck.crypt) crypt.set(v.id, (crypt.get(v.id) ?? 0) + 1);
  const library = new Map<string, number>();
  for (const n of deck.library) library.set(n, (library.get(n) ?? 0) + 1);
  const ids = [...crypt].map(([id, n]) => {
    const c = index.byId.get(id)!;
    return `${n} ${c.name}`;
  });
  return ["Crypt:", ...ids, "", "Library:", ...[...library].map(([c, n]) => `${n} ${c}`), ...extra].join(
    "\n",
  );
}

describe("handCardDef", () => {
  it("reads a two-Discipline directed mode from the text", () => {
    const v = handCardDef(card("Feline Saboteur"));
    expect("def" in v).toBe(true);
    if (!("def" in v)) return;
    expect(v.def.types).toEqual(["Action"]);
    // Its basic mode is directed ("Ⓓ"). Its superior mode reads "As
    // [ani][obf] above", so it is directed too: it repeats that line.
    // Neither is a bleed (§9.2: only "Ⓓ Bleed" is). "Choose any Methuselah"
    // allows its own player, so it can also be undirected (§9.9).
    expect(v.def.modes).toEqual([
      { level: "basic", disciplines: ["ani", "obf"], directed: true, aim: "either", bleed: false },
      { level: "superior", disciplines: ["ani", "obf"], directed: true, aim: "either", bleed: false },
    ]);
  });

  it("an 'As above' mode inherits the line it names, not the line above it", () => {
    // Cheat the Fates was this test's card ("[TEM] As [tem] above"), but
    // its [tem] line restricts who can block, which no bar enforces, so it
    // is refused since 0.12.35 (§9.4 owner answer 5). The shape, on a
    // card's text where the named line is NOT the line above: [pre] is a
    // directed bleed, [tem] is neither, and [TEM] says "As [pre] above".
    const cheat = handCardDef(card("Cheat the Fates"));
    expect("refused" in cheat && cheat.refused).toMatch(/^it restricts an opponent .*"Minions without Temporis/);
    const base = card("Feline Saboteur");
    const v = handCardDef({
      ...base,
      text: "[pre] Ⓓ Bleed with +2 bleed.\n[tem] Gain 1 blood.\n[TEM] As [pre] above, and unlock this vampire.",
    });
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def.modes).toEqual([
      { level: "basic", disciplines: ["pre"], directed: true, bleed: true },
      { level: "basic", disciplines: ["tem"], directed: false, bleed: false },
      { level: "superior", disciplines: ["tem"], directed: true, bleed: true },
    ]);
  });

  it("a bare 'As above' inherits the line just before it", () => {
    // Lily Prelude: "[MEL] As above, and choose a Methuselah." Its [mel]
    // line is neither directed nor a bleed, and nothing is invented.
    const v = handCardDef(card("Lily Prelude"));
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def.modes.map((m) => [m.level, m.directed, m.bleed])).toEqual([
      ["basic", false, false],
      ["superior", false, false],
    ]);
  });

  it("marks a mode that prints Ⓓ Bleed as a bleed", () => {
    const bleeders = [...index.byId.values()].filter((c) => {
      if (c.kind !== "library" || c.status === "playable") return false;
      const v = handCardDef(c);
      return "def" in v && v.def.modes.some((m) => m.bleed);
    });
    expect(bleeders.length).toBeGreaterThan(0);
    for (const c of bleeders) {
      const v = handCardDef(c);
      if (!("def" in v)) continue;
      expect(v.def.types, c.name).toEqual(["Action"]);
      // A bleed is always directed.
      for (const m of v.def.modes) if (m.bleed) expect(m.directed, c.name).toBe(true);
    }
  });

  it("reads the titles a Requires sentence names", () => {
    const v = handCardDef(card("Kindred Restructure"));
    expect("def" in v && v.def.requiresTitles.sort()).toEqual(["justicar", "prince"]);
  });

  it("NEGATIVE: refuses each card the engine can't place, with the reason", () => {
    const why = (name: string): string => {
      const v = handCardDef(card(name));
      expect("refused" in v, name).toBe(true);
      return "refused" in v ? v.refused : "";
    };
    // Allies are read since 0.13.47 (§14.10); its burn on a condition isn't.
    expect(why("Abyssal Hunter")).toMatch(/a burn at a set moment or on a condition/);
    // Its Seraph requirement is checked since 0.12.48; its timing is not.
    expect(why("Council of Seraphim")).toMatch(/timing can't be read yet/);
    expect(why("Angel of Berlin")).toMatch(/out-of-turn/);
    // Masters that stay in play are read since 0.12.56; a location's combat
    // clause has no combatant to give the tools.
    expect(why("Police Department")).toMatch(/combat tools need a combatant/);
    // Two types: only Action Modifier/Reaction has a compiler that splits it.
    expect(why("Consume the Dead")).toMatch(/Action\/Reaction cards can't be played by hand yet/);
    // Laibon is a sect since 0.12.47 (§9.7); its Aye count is not checked.
    expect(why("Dusk Work")).toMatch(/requirement can't be checked yet: "Requires a Laibon with three or more Aye\."/);
  });

  it("NEGATIVE: a card that stays in play waits, whatever its text calls it (step 3, finding 4)", () => {
    const why = (name: string): string => {
      const v = handCardDef(card(name));
      return "refused" in v ? v.refused : "ADMITTED";
    };
    // Since 0.12.61 a political action is read by `readPoliticalPlacing`
    // (Anathema and Fanfare for Elysium are refused there, each with its
    // sentence: tests/cards/hand-play-political-placing.test.ts), and since
    // 0.12.65 a reaction by `readModifierPlacing`, each refusal with its
    // sentence (tests/cards/hand-play-modifier-placing.test.ts), and since
    // 0.12.66 a combat card.
    expect(why("Aversion")).toMatch(/^a reaction put on the acting minion, another Methuselah's, .*"Put this card on the acting minion\."/);
    expect(why("Putrefaction")).toMatch(/^a combat card put on the opposing minion .*"Put this card on the opposing minion\."/);
    // The master header names the kind. Since 0.12.56 a location is read
    // by `readMaster` (Tower of London is dealt), so what still waits is a
    // kind with rules of its own, or a placement the engine doesn't make.
    // Abombwe, the case here until wave D3 built it (merged 0.12.58).
    expect(why("Path of the Void")).toBe("path masters have rules of their own, so they can't be played by hand yet");
    expect(why("Hackerspace")).toMatch(/^a master placed this way can't be played by hand yet: "This card comes into play with/);
  });

  it("reads a capacity requirement as a bound on a vampire", () => {
    // Both cards this test read are refused since 0.12.35 for what follows
    // the requirement (§9.4: Momentary Delay's timing names a capacity no
    // rule reads; Notorious Brutality restricts who can block). The
    // requirement sentences are read the same on a plain body.
    const reqOnly = (name: string) => {
      const real = card(name);
      const sentence = /Requires [^.]*\./.exec(real.text)![0];
      const v = handCardDef({ ...real, text: `${sentence}\n+1 bleed.` });
      if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
      return v.def;
    };
    expect(handCardDef(card("Momentary Delay"))).toEqual({
      refused: `its timing can't be read yet: "Only usable after resolution of an action blocked by an ally or a vampire with capacity 5 or less."`,
    });
    // "Requires a vampire with capacity 7 or more."
    expect(reqOnly("Momentary Delay")).toMatchObject({ requiresCapacity: 7, requiresVampire: true });
    expect(reqOnly("Momentary Delay").requiresMaxCapacity).toBeUndefined();
    // "Requires a Sabbat vampire with capacity above 7": 8 or more.
    expect(reqOnly("Notorious Brutality")).toMatchObject({
      requiresSects: ["Sabbat"],
      requiresCapacity: 8,
      requiresVampire: true,
    });
  });

  it("reads 'vampire' and 'Black Hand' in a Requires sentence", () => {
    // "Requires a Black Hand vampire." (Circumspect Revelation, this test's
    // first card, is refused since 0.12.35 for its Sabbat-blocker timing;
    // Recruitment Exercise, its second, since 0.12.36, because no tool
    // reveals a vampire drawn from a crypt.)
    const v = handCardDef(card("Reunion Kamut"));
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def).toMatchObject({ requiresVampire: true, requiresBlackHand: true });
    // NEGATIVE: a master's Black Hand would be its Methuselah's, which the
    // engine can't ask.
    const master = handCardDef(card("Drop Point Network"));
    expect("refused" in master && master.refused).toBe("its requirement can't be checked on a master yet");
  });

  it("NEGATIVE: keeps refusing every trait the engine doesn't model, and says which", () => {
    const why = (name: string): string => {
      const v = handCardDef(card(name));
      return "refused" in v ? v.refused : "ADMITTED";
    };
    // Seraph and infernal are tags since 0.12.48 (§9.7 group 3): the
    // requirement is read, and each card is refused for what is left.
    expect(why("Council of Seraphim")).toMatch(/^its timing can't be read yet/);
    expect(why("Knotted Cord")).toBe(`forcing a vampire to abstain has no tool yet: "abstain"`);
    const seraphCard = handCardDef({ ...card("Knotted Cord"), text: "Requires a ready Seraph.\nGain 1 pool." });
    expect("def" in seraphCard && seraphCard.def.requiresTag).toBe("seraph");
    const both = handCardDef({ ...card("Knotted Cord"), text: "Requires a Black Hand Seraph.\nGain 1 pool." });
    expect("refused" in both && both.refused).toMatch(/requirement can't be checked yet/);
    // Rebirth held this place until J2 built it.
    expect(why("Priority Shift")).toBe(`its requirement can't be checked yet: "Requires a ready, titled, non-Red List vampire."`);
    // Magaji is a title since 0.12.47 (§9.7 group 2), so it is checked now.
    expect(why("Belonging Grants Protection")).toBe("ADMITTED");
    expect(why("Auto-da-fé")).toMatch(/Inquisitor/);
    // "non-Anarch" is a bar the engine asks since 0.13.45 (§13.12); a
    // non-sect word it doesn't know still refuses, with the sentence.
    expect(why("Liberty Club Intrigue")).toBe("ADMITTED");
    expect(why("Public Enemy")).toBe(`its requirement can't be checked yet: "Requires a non-Red List, non-Anarch vampire."`);
  });

  it("NEGATIVE: an 'As [x] above' naming no earlier line is refused, not guessed", () => {
    const base = card("Feline Saboteur");
    const v = handCardDef({ ...base, text: "[ani] Ⓓ Choose a Methuselah.\n[ANI] As [pot] above, and more." });
    expect("refused" in v && v.refused).toBe("a mode that repeats another line can't be read");
  });

  it("admits an Action Modifier/Reaction card", () => {
    const amr = [...index.byId.values()].find((c) => {
      if (c.kind !== "library" || c.status === "playable") return false;
      if (c.types.join("/") !== "Action Modifier/Reaction") return false;
      return "def" in handCardDef(c);
    });
    expect(amr).toBeDefined();
  });
});

describe("importDeck on an Any card table", () => {
  const hand = { byName: index.byName };

  it("keeps an unbuilt card, reports it, and carries its def in the deck", () => {
    const { deck, report } = importDeck(deckText(["2 Feline Saboteur"]), "Alice", hand);
    expect(report.ok).toBe(true);
    expect(report.byHand).toEqual([expect.objectContaining({ name: "Feline Saboteur", copies: 2 })]);
    expect(deck!.library.filter((n) => n === "Feline Saboteur")).toHaveLength(2);
    expect(deck!.handCards!.map((d) => d.name)).toEqual(["Feline Saboteur"]);
  });

  it("NEGATIVE: without the catalogue the same card is unknown, as before", () => {
    const { deck, report } = importDeck(deckText(["2 Feline Saboteur"]), "Alice");
    expect(deck).toBeNull();
    expect(report.unknown.map((u) => u.text)).toEqual(["2 Feline Saboteur"]);
    expect(report.byHand).toBeUndefined();
  });

  it("NEGATIVE: a card that can't be played by hand is unknown, with the reason", () => {
    const { deck, report } = importDeck(deckText(["1 Abyssal Hunter"]), "Alice", hand);
    expect(deck).toBeNull();
    expect(report.unknown[0]!.reason).toMatch(/^can't be played by hand: a burn at a set moment or on a condition/);
  });
});

describe("the setup carries the defs", () => {
  const withHand = (): DeckList =>
    importDeck(deckText(["2 Feline Saboteur"]), "Alice", { byName: index.byName }).deck!;
  const others = ["Bob", "Carol"].map((seat) => preconDeck(precon.set, precon.name, seat)!);

  it("validateDecks admits a hand card only on an Any card table", () => {
    expect(validateDecks([withHand()], new Set(), true).unknown).toEqual([]);
    expect(validateDecks([withHand()], new Set(), false).unknown).toEqual(["Feline Saboteur"]);
  });

  it("buildGame puts the defs on the state, and only on an Any card table", () => {
    const decks = [withHand(), ...others];
    const any = buildGame({ decks, seed: 1, maxTurns: null, handPlay: true });
    expect(Object.keys(any.handPlay!.cards)).toEqual(["Feline Saboteur"]);
    expect(buildGame({ decks, seed: 1, maxTurns: null }).handPlay).toBeUndefined();
  });
});

describe("buildTable", () => {
  const config = (aliceKind: "you" | "ai"): TableConfig => ({
    seats: [
      { name: "Alice", kind: aliceKind, deck: { kind: "paste", text: deckText(["2 Feline Saboteur"]) } },
      { name: "Bob", kind: "ai", deck: { kind: "precon", set: precon.set, name: precon.name } },
    ],
    seed: 1,
    maxTurns: null,
    privateGame: true,
    handPlay: true,
  });

  it("deals an Any card table, with the setting in the setup", () => {
    const build = buildTable(config("you"), { byName: index.byName });
    expect(build.problems).toEqual([]);
    expect(build.setup!.handPlay).toBe(true);
  });

  it("NEGATIVE: waits for the catalogue, and a bot never holds a hand card", () => {
    expect(buildTable(config("you")).problems.map((p) => p.problem)).toContain(
      "loading the card list for an Any card table",
    );
    const bot = buildTable(config("ai"), { byName: index.byName });
    expect(bot.setup).toBeNull();
    expect(bot.problems).toEqual([
      { seat: "Alice", problem: "a bot can't hold a card played by hand: Feline Saboteur" },
    ]);
  });
});
