/**
 * The Rulings panel and the Judge tab (docs/meialua-ideas-design.md
 * §8.1, §8.2).
 */
import { describe, expect, it } from "vitest";
import catalogJson from "../../src/cards/catalog.json";
import rulingsJson from "../../src/cards/rulings.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { rulingParts, rulingsFor, type Ruling, type RulingsFile } from "../../src/cards/rulings.ts";
import {
  buildNameIndex,
  findCards,
  judgeMarkup,
  MAX_CARDS,
  namesOf,
  normalizeName,
  orderRulings,
  rulingMarkup,
  zoomRulingsLine,
  type JudgeData,
} from "../../src/ui/judge.ts";
import { cardDetailMarkup, rulingsSection } from "../../src/ui/cardsearch.ts";
import { howToPlayPanel, judgeHandNotes } from "../../src/ui/render.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/state.ts";

const catalog = catalogJson as unknown as CatalogFile;
const rulings = rulingsJson as unknown as RulingsFile;
const byId = new Map(catalog.cards.map((c) => [c.id, c]));
const index = buildNameIndex(catalog.cards);
const data: JudgeData = { catalog, byId, index, rulings };
const named = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no card ${name}`);
  return c;
};

describe("the generated rulings file", () => {
  it("lists every card with rulings under an id the catalogue knows", () => {
    const ids = Object.keys(rulings.byId);
    expect(ids.length).toBeGreaterThan(1000);
    for (const id of ids) expect(byId.has(Number(id))).toBe(true);
    for (const [name, id] of Object.entries(rulings.names)) {
      expect(byId.get(id)?.name).toBe(name);
    }
  });

  it("keeps each ruling's citations and named cards inside its text", () => {
    for (const list of Object.values(rulings.byId)) {
      for (const r of list) {
        for (const [text] of r.r ?? []) expect(r.t).toContain(text);
        for (const [text] of r.c ?? []) expect(r.t).toContain(text);
      }
    }
  });
});

describe("rulingParts", () => {
  const r: Ruling = {
    t: "Draws from {Aura Reading} don't count. [LSJ 20011202]",
    r: [["[LSJ 20011202]", "https://example.org/x"]],
    c: [["{Aura Reading}", 100113]],
  };

  it("splits text, cards and citations in order, dropping the braces", () => {
    expect(rulingParts(r)).toEqual([
      { kind: "text", text: "Draws from " },
      { kind: "card", text: "Aura Reading", id: 100113 },
      { kind: "text", text: " don't count. " },
      { kind: "ref", text: "[LSJ 20011202]", url: "https://example.org/x" },
    ]);
  });

  it("escapes the text and draws a non-http citation as plain text", () => {
    const bad: Ruling = { t: "<b>x</b> [A]", r: [["[A]", "javascript:alert(1)"]] };
    const html = rulingMarkup(bad, () => "");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("javascript");
  });
});

describe("finding card names in a question", () => {
  it("normalizes case, accents and punctuation", () => {
    expect(normalizeName("Lázaro's  GAMBIT!")).toBe("lazaro s gambit");
  });

  it("names a crypt card by the part before its comma and without its group", () => {
    const agaitas = named("Agaitas, The Scholar of Antiquities (G2)");
    expect(namesOf(agaitas)).toContain("agaitas");
  });

  it("takes the longest name and keeps the question's order", () => {
    const ids = findCards("Can Deflection redirect a Govern the Unaligned?", index);
    expect(ids.map((id) => byId.get(id)!.name)).toEqual(["Deflection", "Govern the Unaligned"]);
    expect(findCards("does agaitas draw with aura reading", index).map((id) => byId.get(id)!.name)).toEqual([
      "Agaitas, The Scholar of Antiquities (G2)",
      "Aura Reading",
    ]);
  });

  it("names no card in a question about rules alone", () => {
    expect(findCards("what happens if I block and then the action is cancelled", index)).toEqual([]);
  });
});

describe("orderRulings", () => {
  it("puts rulings that name another card from the question first", () => {
    const agaitas = named("Agaitas, The Scholar of Antiquities (G2)");
    const aura = named("Aura Reading");
    const list = rulingsFor(rulings, agaitas.id);
    const ordered = orderRulings(list, [aura]);
    expect(ordered).toHaveLength(list.length);
    expect(ordered[0]!.t).toContain("{Aura Reading}");
    // Negative space: with no other card, KRCG's order stands.
    expect(orderRulings(list, [])).toEqual(list);
  });
});

describe("judgeMarkup", () => {
  it("answers with each card's text and rulings, and links named cards", () => {
    const html = judgeMarkup("agaitas and aura reading", data);
    expect(html).toContain("Agaitas, The Scholar of Antiquities (G2)");
    expect(html).toMatch(/Rulings \(\d+\)/);
    expect(html).toContain('data-judge="Aura Reading"');
    expect(html).toContain('class="ruleref"');
  });

  it("says when no card is named, and when the data is still loading", () => {
    expect(judgeMarkup("how does torpor work", data)).toContain("No card name found");
    expect(judgeMarkup("Majesty", null)).toContain("Loading");
    expect(judgeMarkup("", data)).not.toContain("judgecard");
  });

  it("shows the hand sentence only for the cards it names", () => {
    const hand = new Map([["Majesty", "In your hand: you can play it now."]]);
    const html = judgeMarkup("Majesty and Deflection", data, hand);
    expect(html.match(/judgeplay/g)).toHaveLength(1);
  });

  it("caps the cards answered and offers Back only when asked to", () => {
    const many = catalog.cards
      .filter((c) => c.kind === "library" && /^[A-Za-z]+$/.test(c.name) && c.name.length > 6)
      .slice(0, MAX_CARDS + 2)
      .map((c) => c.name)
      .join(" and ");
    const html = judgeMarkup(many, data);
    expect(html.match(/<article class="judgecard">/g)).toHaveLength(MAX_CARDS);
    expect(html).toContain("more card(s) named");
    expect(html).not.toContain('id="judge-back"');
    expect(judgeMarkup("Majesty", data, new Map(), true)).toContain('id="judge-back"');
  });

  it("links to the rulebook rather than quoting it", () => {
    expect(judgeMarkup("", data)).toContain("vekn.net");
  });
});

describe("judgeHandNotes", () => {
  const state = {
    seats: [
      {
        id: "a",
        hand: [
          { id: "c1", name: "Majesty" },
          { id: "c2", name: "Deflection" },
          { id: "c3", name: "Blood Doll" },
        ],
      },
    ],
  } as unknown as GameState;
  const option = (kind: string, card: string): LegalOption => ({ kind, card, id: `${kind}:${card}` }) as unknown as LegalOption;
  const dp = {
    seat: "a",
    options: [option("playCard", "c1"), option("discard", "c3")],
    unplayable: { c2: { code: "discipline", detail: "basic aus" } },
  } as unknown as DecisionPoint;

  it("says a playable card can be played, and gives the §4.6 reason for one that can't", () => {
    const notes = judgeHandNotes({ state, dp, localSeat: "a", thinking: false, waitingFor: null });
    expect(notes.get("Majesty")).toBe("In your hand: you can play it now.");
    expect(notes.get("Deflection")).toBe("In your hand: you can't play it now. Needs Auspex.");
    // Discarding is not playing.
    expect(notes.get("Blood Doll")).toBe("In your hand: you can't play it now.");
  });

  it("says the decision isn't yours on another seat's decision", () => {
    const notes = judgeHandNotes({ state, dp: { ...dp, seat: "b" } as DecisionPoint, localSeat: "a", thinking: false, waitingFor: null });
    expect(notes.get("Majesty")).toContain("the decision isn't yours");
  });
});

describe("the Rulings panel in the card detail", () => {
  const agaitas = named("Agaitas, The Scholar of Antiquities (G2)");
  const list = rulingsFor(rulings, agaitas.id);

  it("shows Rulings (N) with each named card as a button that opens it", () => {
    const html = cardDetailMarkup(agaitas, [], { list, canGoBack: false });
    expect(html).toContain(`Rulings (${list.length})`);
    expect(html).toContain(`data-rule-card="${named("Aura Reading").id}"`);
    expect(html).not.toContain('id="cs-back"');
  });

  it("offers Back for a card opened through a link, and says when rulings are loading", () => {
    expect(cardDetailMarkup(agaitas, [], { list, canGoBack: true })).toContain('id="cs-back"');
    expect(rulingsSection(null)).toContain("Loading rulings");
    expect(rulingsSection([])).toBe("");
  });
});

describe("the table zoom and the How to Play tabs", () => {
  it("gives a ruled card's count, and nothing for an unruled card or before loading", () => {
    const name = "Agaitas, The Scholar of Antiquities (G2)";
    expect(zoomRulingsLine(name, rulings)).toMatch(/^Rulings \(\d+\)/);
    expect(zoomRulingsLine("No Such Card", rulings)).toBe("");
    expect(zoomRulingsLine(name, null)).toBe("");
  });

  it("draws Rules and Judge tabs, and the Judge body only on its tab", () => {
    const rules = howToPlayPanel("", [], "rules", "JUDGE-BODY");
    expect(rules).toContain('data-helptab="judge"');
    expect(rules).toContain('id="help-search"');
    expect(rules).not.toContain("JUDGE-BODY");
    const judge = howToPlayPanel("", [], "judge", "JUDGE-BODY");
    expect(judge).toContain("JUDGE-BODY");
    expect(judge).not.toContain('id="help-search"');
    // The credit names the rulings (KRCG's permission, owner 2026-12-09).
    expect(judge).toContain("card rulings come from <b>KRCG</b>");
  });
});
