/**
 * §4.1's row of cards you can play now (docs/meialua-ideas-design.md §4.1).
 */
import { describe, expect, it } from "vitest";
import type { DecisionPoint, LegalOption } from "../../src/engine/index.ts";
import { playRowFor, rowApplies } from "../../src/ui/playrow.ts";
import { playsByCard } from "../../src/ui/render.ts";

const play = (card: string, name: string, n: number): LegalOption =>
  ({
    id: `play:${name}:-:m1:${n}:${card}`,
    kind: "playCard",
    label: name,
    card,
    name,
    minion: "m1",
    mode: null,
    params: {},
  }) as unknown as LegalOption;
const pass = { id: "pass", kind: "pass", label: "Pass" } as LegalOption;
const strike = { id: "strike:hand", kind: "chooseStrike", label: "Hand strike" } as unknown as LegalOption;
const block = {
  id: "block:m2",
  kind: "declareBlock",
  label: "Block with m2",
  minion: "m2",
  wouldSucceed: true,
} as unknown as LegalOption;
const discard = { id: "discard:c9", kind: "discard", label: "Discard", card: "c9" } as LegalOption;

const dp = (window: string, options: LegalOption[]): DecisionPoint =>
  ({ seq: 3, seat: "Bob", window, options }) as DecisionPoint;
const names: Record<string, string> = { c9: "Spare Card" };
const nameOf = (id: string): string | null => names[id] ?? null;

describe("playRowFor", () => {
  it("lists every card a combat decision can play, once per card", () => {
    const options = [
      strike,
      play("c1", "Torn Signpost", 1),
      play("c1", "Torn Signpost", 2),
      play("c2", "Skin of Rock", 1),
      pass,
    ];
    const d = dp("combat.chooseStrike", options);
    const row = playRowFor(d, playsByCard(d), nameOf);
    expect(row.map((r) => r.card)).toEqual(["c1", "c2"]);
    expect(row[0]).toEqual({ card: "c1", name: "Torn Signpost", plays: 2 });
    // Every playCard option's card is in the row.
    for (const o of options) if (o.kind === "playCard") expect(row.some((r) => r.card === o.card)).toBe(true);
  });

  it("names a card from the hand when its only play carries no name", () => {
    const d = dp("combat.press", [discard, pass]);
    expect(playRowFor(d, playsByCard(d), nameOf)).toEqual([{ card: "c9", name: "Spare Card", plays: 1 }]);
  });

  it("draws for a block question and a vote", () => {
    const b = dp("action.announce", [block, play("c3", "Eagle's Sight", 1), pass]);
    expect(rowApplies(b)).toBe(true);
    expect(playRowFor(b, playsByCard(b), nameOf).map((r) => r.card)).toEqual(["c3"]);
    const v = dp("referendum.polling", [play("c4", "Voter Captivation", 1), pass]);
    expect(playRowFor(v, playsByCard(v), nameOf).map((r) => r.card)).toEqual(["c4"]);
  });

  it("has no row when the decision plays no card", () => {
    const d = dp("combat.chooseStrike", [strike, pass]);
    expect(playRowFor(d, playsByCard(d), nameOf)).toEqual([]);
  });

  it("has no row outside its windows, even with cards to play", () => {
    const d = dp("turn.minion", [play("c5", "Govern the Unaligned", 1), pass]);
    expect(rowApplies(d)).toBe(false);
    expect(playRowFor(d, playsByCard(d), nameOf)).toEqual([]);
  });
});
