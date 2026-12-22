/**
 * Brunhilde (G3 ADV) at an Any card table (docs/hand-play-design.md
 * §14.17.15, 0.13.60): refused.
 *
 * "The action to become Anarch costs vampires you control 0 blood." The
 * action is the rulebook's (p. 23, p. 38: +1 stealth, undirected, 2 blood,
 * or 1 with another ready Anarch). The engine has no such action (sect
 * change is a recorded deviation), and Go Anarch, the one way to become
 * Anarch by hand (§13.12), costs no blood. So there is no cost for the
 * sentence to change, and the owner's ruling refuses her rather than deal
 * her with a sentence nothing reads.
 *
 * Pinned by the REASON, with a positive control (the same card without the
 * sentence is dealt), a control that her base version is untouched, and a
 * control that Go Anarch itself is still dealt.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const why = (c: CatalogCard): string => {
  const v = handVampireDef(c);
  return "refused" in v ? v.refused : "DEALT";
};
const SENTENCE = "The action to become Anarch costs vampires you control 0 blood.";

describe("Brunhilde (G3 ADV) by hand (§14.17.15)", () => {
  it("prints the sentence this refusal is about", () => {
    expect(card("Brunhilde (G3 ADV)").text).toContain(SENTENCE);
  });

  it("is refused, for the action to become Anarch the engine doesn't have", () => {
    expect(why(card("Brunhilde (G3 ADV)"))).toBe(
      `the action to become Anarch (p. 23) isn't built, so its cost can't be changed (Go Anarch, the one way to become Anarch by hand, costs no blood): "${SENTENCE}"`,
    );
  });

  it("positive control: the same card without that sentence is dealt", () => {
    const c = card("Brunhilde (G3 ADV)");
    const v = handVampireDef({ ...c, text: c.text.replace(SENTENCE, "").replace(/\s+$/, "") });
    expect("def" in v).toBe(true);
    if (!("def" in v)) return;
    // Her Anarch baron title is still read, and the merged rush isn't.
    expect(v.def.sect).toBe("anarch");
    expect(v.def.title).toBe("baron");
    expect(v.def.rush).toBeUndefined();
    expect(v.def.ability ?? "").not.toMatch(/become Anarch/);
  });

  it("her base version, which doesn't print the sentence, keeps its own verdict", () => {
    const base = card("Brunhilde (G3)");
    expect(base.text).not.toMatch(/become Anarch/);
    expect(why(base)).not.toMatch(/action to become Anarch/);
  });

  it("Go Anarch, the one way to become Anarch by hand, is still dealt and costs no blood", () => {
    const go = handCardDef(card("Go Anarch"));
    expect("def" in go).toBe(true);
    if (!("def" in go)) return;
    expect(go.def.bloodCost).toBe(0);
    expect(go.def.poolCost).toBe(0);
  });
});
