/**
 * What the deck reader makes of an advanced vampire's `[MERGED]` line
 * (docs/hand-play-merge-design.md §2).
 *
 * THE TABLE IS WRITTEN BY HAND from the printed cards, never copied from the
 * reader's output: a wrong title changes votes without anybody noticing, and
 * the catalogue's own `title` field holds only the unmerged one. A new or
 * changed line fails here until somebody reads it.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { HandMergedLine } from "../../src/engine/index.ts";
import { isAdvancedName, vampireNameOf } from "../../src/engine/index.ts";
import { cardState, type CardState } from "../../src/ui/cardstate.ts";
import { handVampireDef, readMergedLine, type MergedLineVerdict } from "../../src/ui/handcards.ts";

const catalog = catalogFile as unknown as CatalogFile;
const crypt = catalog.cards.filter((c) => c.kind === "crypt");
const advanced = crypt.filter((c) => isAdvancedName(c.name));

const card = (id: number): CatalogCard => {
  const c = crypt.find((x) => x.id === id);
  if (!c) throw new Error(`no crypt card ${id}`);
  return c;
};
const named = (name: string): CatalogCard => {
  const c = crypt.find((x) => x.name === name);
  if (!c) throw new Error(`no crypt card "${name}"`);
  return c;
};
/** The printed line, without its marker. */
const lineOf = (c: CatalogCard): string | null => /^\[MERGED\] (.+)$/m.exec(c.text)?.[1] ?? null;

type Row = [id: number, line: string, reads: HandMergedLine | RegExp];

/** Every `[MERGED]` line, and what it gives. A pattern is the reason for a
 *  refusal. "Text" is what the player applies. */
const LINES: Row[] = [
  [200036, "Assamite Inner Circle: +1 bleed.", { title: "innerCircle", ability: "+1 bleed." }],
  [
    200041,
    "During your master phase, if Alan is ready, you may move a counter from any investment card to your pool.",
    { ability: "During your master phase, if Alan is ready, you may move a counter from any investment card to your pool." },
  ],
  [
    200052,
    "Archbishop of Montreal: During the polling step of any referendum, he can burn 1 blood to get +1 vote.",
    {
      title: "archbishop",
      city: "Montreal",
      ability: "During the polling step of any referendum, he can burn 1 blood to get +1 vote.",
    },
  ],
  [200069, "+1 stealth.", { ability: "+1 stealth." }],
  [
    200126,
    "Baron of London: Appolonius can enter combat with a minion as a Ⓓ action.",
    { title: "baron", city: "London", rush: { targets: "minion" } },
  ],
  [
    200177,
    "+1 strength (in addition to her bonus against Malkavian and Tzimisce).",
    { ability: "+1 strength (in addition to her bonus against Malkavian and Tzimisce)." },
  ],
  [200213, "Baron of New York.", { title: "baron", city: "New York" }],
  // "A non-Anarch vampire" is a target that the built rush can't check.
  [200224, "Brunhilde can enter combat with a non-Anarch vampire as a Ⓓ action.", /rush target can't be checked/],
  [200227, "Prince of Budapest.", { title: "prince", city: "Budapest" }],
  [200263, "Cesewayo gets two additional votes.", { ability: "Cesewayo gets two additional votes." }],
  [200279, "Claudio can burn 1 blood to get +1 stealth.", { ability: "Claudio can burn 1 blood to get +1 stealth." }],
  [
    200293,
    "Anarch: Germaine gets 1 optional press each combat.",
    { sect: "anarch", ability: "Germaine gets 1 optional press each combat." },
  ],
  [
    200314,
    "While Dancin' Dana is in combat, you get +1 hand size.",
    { handSizeAura: { amount: 1, who: "you", whileInCombat: true } },
  ],
  [200317, "Baron of Berlin.", { title: "baron", city: "Berlin" }],
  [200358, "Anarch Baron of Paris.", { sect: "anarch", title: "baron", city: "Paris" }],
  [
    200379,
    "Archbishop of Atlanta: Julius gets +1 strength in combat with a Camarilla vampire.",
    { title: "archbishop", city: "Atlanta", ability: "Julius gets +1 strength in combat with a Camarilla vampire." },
  ],
  [200426, "If a referendum fails, your prey burns 1 pool.", { ability: "If a referendum fails, your prey burns 1 pool." }],
  [
    200465,
    "Ferox gets +1 intercept when attempting to block directed actions.",
    { ability: "Ferox gets +1 intercept when attempting to block directed actions." },
  ],
  [200503, "Gengis gets +1 level of Auspex [aus] and Celerity [cel].", { disciplines: { aus: 1, cel: 1 } }],
  [
    200529,
    "Once each action, Goratrix may burn 1 blood to get an additional +1 bleed.",
    { ability: "Once each action, Goratrix may burn 1 blood to get an additional +1 bleed." },
  ],
  // Immunity to demons is a rule of its own, so the levels alone aren't enough.
  [
    200587,
    "Helena is immune to damage from demons and gets +1 level of Daimoinon [dai] and Obtenebration [obt].",
    /Discipline grant can't be played/,
  ],
  [200649, "+1 strength.", { ability: "+1 strength." }],
  [
    200670,
    "While Jan is Independent or Anarch and there are any Gehenna cards in play, he gets +3 votes.",
    { ability: "While Jan is Independent or Anarch and there are any Gehenna cards in play, he gets +3 votes." },
  ],
  [200681, "Baron of Barcelona.", { title: "baron", city: "Barcelona" }],
  [200694, "Anarch Baron of Los Angeles.", { sect: "anarch", title: "baron", city: "Los Angeles" }],
  [200700, "Archbishop of Brussels.", { title: "archbishop", city: "Brussels" }],
  [
    200750,
    "Once each action, Kamiri may burn 1 blood to give an acting Laibon +1 stealth.",
    { ability: "Once each action, Kamiri may burn 1 blood to give an acting Laibon +1 stealth." },
  ],
  // Two titles that the engine doesn't have.
  [200758, "Imperator (3 votes): +1 intercept.", /sect or title can't be read/],
  [
    200770,
    "3 votes (titled): Kemintiri can play minion cards requiring a Camarilla vampire, a Ventrue, and/or a justicar title as if she met that/those requirement(s).",
    /sect or title can't be read/,
  ],
  // The line gives an unlock, and names an action that puts a card in play.
  [200811, "Lambach can unlock after successfully performing an action to put a vampire in play.", /putting a card into play/],
  [
    200821,
    "Once each combat, Lazarus may burn 1 blood to get one press, only usable to continue combat.",
    { ability: "Once each combat, Lazarus may burn 1 blood to get one press, only usable to continue combat." },
  ],
  [200863, "Louis gets +1 level of Dominate [dom] and Presence [pre].", { disciplines: { dom: 1, pre: 1 } }],
  [200875, "Archbishop of Aragon.", { title: "archbishop", city: "Aragon" }],
  // No sect is kept: it would move a Maldavis that changed sects.
  [200904, "Baron of Chicago.", { title: "baron", city: "Chicago" }],
  [
    200916,
    "While he is ready and Sabbat, Sabbat vampires you control get +1 bleed against a Methuselah who controls a ready Camarilla vampire.",
    {
      ability:
        "While he is ready and Sabbat, Sabbat vampires you control get +1 bleed against a Methuselah who controls a ready Camarilla vampire.",
    },
  ],
  [200921, "+1 strength.", { ability: "+1 strength." }],
  [
    200923,
    "Maria doesn't suffer -1 strength from her special text, and she has superior Spiritus [SPI].",
    { disciplines: { spi: "superior" }, ability: "Maria doesn't suffer -1 strength from her special text." },
  ],
  [200951, "Prince of Lisbon.", { title: "prince", city: "Lisbon" }],
  [200971, "Sabbat regent: +2 bleed.", { sect: "sabbat", title: "regent", ability: "+2 bleed." }],
  [
    200976,
    "Menele can strike: steal 2 blood or life (becoming blood).",
    { ability: "Menele can strike: steal 2 blood or life (becoming blood)." },
  ],
  [201520, "During your minion phase, Nefertiti can unlock.", { ability: "During your minion phase, Nefertiti can unlock." }],
  [
    201142,
    "If Quentin is ready during your unlock phase, you may move 1 blood from the blood bank to a ready older vampire. Once each action, Quentin can burn 1 blood to get +1 bleed.",
    {
      ability:
        "If Quentin is ready during your unlock phase, you may move 1 blood from the blood bank to a ready older vampire. Once each action, Quentin can burn 1 blood to get +1 bleed.",
    },
  ],
  [
    201159,
    "During your master phase, you may move 1 blood from Ramona to your pool.",
    { ability: "During your master phase, you may move 1 blood from Ramona to your pool." },
  ],
  [
    201243,
    "If Sarrasine is ready during your unlock phase, you can put 1 corruption counter on a minion controlled by your prey.",
    /counters that mean something on a minion/,
  ],
  [201245, "Sabbat cardinal.", { sect: "sabbat", title: "cardinal" }],
  [201258, "He can steal an ally or retainer as a +1 stealth Ⓓ action.", /taking control of a minion or a card/],
  [
    201326,
    "If Sundown is ready during the polling step of any referendum, you can discard a political action card to force any vampire to abstain.",
    /forcing a vampire to abstain/,
  ],
  [201345, "Independent: Tariq's capacity is not reduced by his card text.", /capacity/],
  [201353, "Assamite Justicar.", { title: "justicar" }],
  [
    201422,
    "Independent: Valerius becomes non-infernal and non-Red List as he merges. While merged, his capacity is reduced by 2.",
    /capacity/,
  ],
  [201486, "Anarch.", { sect: "anarch" }],
  [
    201499,
    "Once each round of combat, Zack can burn 1 blood to make the damage from his hand strikes aggravated that round.",
    /hand strikes aggravated/,
  ],
];

describe("the [MERGED] lines", () => {
  it("are all in the table, as printed, and no more", () => {
    const printed = advanced.filter((c) => lineOf(c) !== null).map((c) => [c.id, lineOf(c)] as const);
    expect(printed).toHaveLength(52);
    expect(Object.fromEntries(LINES.map(([id, line]) => [id, line]))).toEqual(Object.fromEntries(printed));
    expect(LINES).toHaveLength(52);
  });

  for (const [id, line, reads] of LINES) {
    it(`${id}: ${line}`, () => {
      const verdict = readMergedLine(card(id));
      if (reads instanceof RegExp) expect("refused" in verdict ? verdict.refused : verdict).toMatch(reads);
      else expect(verdict).toEqual({ merged: reads });
    });
  }

  it("a card with no line merges with nothing to add", () => {
    const none = advanced.filter((c) => !c.text.includes("[MERGED]"));
    expect(none).toHaveLength(13);
    for (const c of none) expect(readMergedLine(c), c.name).toEqual({ merged: {} });
  });
});

describe("a line that isn't printed anywhere is refused unless it's exact", () => {
  const MALDAVIS = named("Maldavis (G3 ADV)");
  const read = (line: string, c = MALDAVIS): MergedLineVerdict => readMergedLine({ ...c, text: `Anarch.\n[MERGED] ${line}` });
  const refused = (line: string): string | MergedLineVerdict => {
    const v = read(line);
    return "refused" in v ? v.refused : v;
  };

  it("reads the shapes that cards print", () => {
    expect(read("Camarilla prince of Mexico City: +1 bleed.")).toEqual({
      merged: { sect: "camarilla", title: "prince", city: "Mexico City", ability: "+1 bleed." },
    });
    expect(read("Independent.")).toEqual({ merged: { sect: "independent" } });
  });

  it("a title that isn't the whole opening", () => {
    for (const line of [
      "Prince of Chicago or Baron of Gary.",
      "Prince and Justicar.",
      "Former Prince of Chicago.",
      "Baron.",
      "Justicar of Chicago.",
      "2 votes (titled): +1 bleed.",
      "Archbishop of Washington, D.C.: +1 bleed.",
      "Sabbat or Anarch.",
      "Ravnos Justicar.",
    ]) {
      expect(refused(line), line).toMatch(/sect or title can't be read/);
    }
  });

  it("a title in the text, a trait, an action, or a rule with no place in the merged text", () => {
    expect(refused("Maldavis gets +1 bleed. She becomes a prince.")).toMatch(/title change/);
    expect(refused("Black Hand.")).toMatch(/applies only while merged/);
    expect(refused("Maldavis can gain 1 pool as a +1 stealth action.")).toMatch(/applies only while merged/);
    expect(refused("Allies cannot block her.")).toMatch(/applies only while merged/);
    expect(refused("Maldavis has superior Dominate [DOM] and +1 bleed.")).toMatch(/Discipline grant/);
  });
});

describe("what a deck gets", () => {
  it("an advanced vampire has a merge or the reason it has none, and nothing else has either", () => {
    const versions = new Set(advanced.map((c) => vampireNameOf(c.name)));
    const dealt = crypt
      .filter((c) => versions.has(vampireNameOf(c.name)))
      .flatMap((c) => {
        const v = handVampireDef(c);
        return "def" in v ? [v.def] : [];
      });
    for (const d of dealt) {
      const fields = [d.merged, d.mergeRefused].filter((x) => x !== undefined).length;
      expect(fields, d.name).toBe(isAdvancedName(d.name) ? 1 : 0);
    }
    expect(dealt.filter((d) => isAdvancedName(d.name)).length).toBeGreaterThan(40);
    expect(dealt.filter((d) => !isAdvancedName(d.name)).length).toBeGreaterThan(20);
  });

  it("a refused line refuses the merge, never the card", () => {
    for (const name of ["Sébastien Goulet (G3 ADV)", "Sundown (G3 ADV)", "Zack North (G1 ADV)"]) {
      const v = handVampireDef(named(name));
      expect("def" in v && v.def.mergeRefused, name).toBeTruthy();
      expect("def" in v && v.def.merged, name).toBeUndefined();
    }
  });

  it("a line with a second action or hand-size rule has nowhere to go", () => {
    const v = handVampireDef({
      ...named("Appolonius (G1 ADV)"),
      text: "Anarch: Appolonius can gain 1 pool as an action.\n[MERGED] Appolonius can enter combat with a minion as a Ⓓ action.",
    });
    expect("def" in v && v.def.action).toBeTruthy();
    expect("def" in v && v.def.mergeRefused).toMatch(/second action/);
  });

  // The design's §1. A pair is an advanced card whose base can be in the
  // same deck: both are built or dealt by hand.
  it("37 hand-played advanced vampires have a base to merge with, and three of them can't", () => {
    const basesOf = (c: CatalogCard, state: CardState): CatalogCard[] =>
      crypt.filter((b) => !isAdvancedName(b.name) && vampireNameOf(b.name) === vampireNameOf(c.name) && cardState(b) === state);
    const hand = advanced.filter((c) => cardState(c) === "hand");
    const pairs = hand.filter((c) => basesOf(c, "built").length + basesOf(c, "hand").length > 0);
    // 38 until Bundle I's wave I4 built Yong-Sun's advanced card.
    expect(pairs).toHaveLength(37);
    // Dylan and Maria Stone's base cards came in with Bundle I's openings, and
    // wave I8 built Dominique's. Bundle K's wave K1 built Batsheva's and
    // Cesewayo's, its wave K2 built Jibade's, and its wave K4 built Kamiri's.
    expect(pairs.filter((c) => basesOf(c, "built").length > 0)).toHaveLength(17);
    const refused = pairs.filter((c) => {
      const v = handVampireDef(c);
      return "def" in v && v.def.mergeRefused !== undefined;
    });
    expect(refused.map((c) => vampireNameOf(c.name)).sort()).toEqual(["Sundown", "Sébastien Goulet", "Zack North"]);
  });
});
