/**
 * Bundle E, wave E8: the extra draw (docs/tzimisce-design.md §8.9).
 *
 * - Count Vladimir Rustovitch (G4), 200296: "After you replace a combat card
 *   Vladimir played, you can draw 1 additional card (discard down afterward).
 *   He gets +1 strength in combat with a werewolf. Flight."
 * - Duality (G4), 200391: the same for "a card requiring Vicissitude [vic]".
 * - Learjet, whose question they share, still counts only cards that the
 *   minion "played as an acting minion".
 *
 * Alice's V1 bleeds Bob, and Bob's M may block.
 */
import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, at, attach, board, can, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, stock, strikeTime, taken,
} from "./block-combat.ts";
import { makeAlly, testRegistry } from "../engine/fixtures.ts";

const VLAD = "Count Vladimir Rustovitch (G4)";
const DUALITY = "Duality (G4)";
const draw = (name: string, m: string): string => `choice:${name}:${m}:replaceBonus:draw`;
/** The extra-draw question, whoever's card asks it. */
const isBonus = (o: string): boolean => o.includes(":replaceBonus");

/** Drive until `until`, and return every option offered on the way. */
function watch(engine: VtesEngine, until: () => boolean, prefer: string[] = []): string[] {
  const seen: string[] = [];
  drive(engine, () => {
    seen.push(...ids(engine));
    return until();
  }, prefer);
  return seen;
}

/** Pass until the as-played window is closed, or a question is asked. */
function closeWindow(engine: VtesEngine, state: GameState): void {
  drive(
    engine,
    () => state.frames.at(-1)?.kind === "choice" || !state.frames.some((f) => f.kind === "cardPlay"),
  );
}

/** V1 bleeds and M blocks. `who` is the named vampire, holding `cards`. */
function fight(
  who: "V1" | "M",
  name: string,
  cards: string[],
  tweak: (s: GameState) => void = () => {},
): { state: GameState; engine: VtesEngine } {
  const owner = who === "V1" ? "Alice" : "Bob";
  const { state, engine } = board((s) => {
    asVampire(s, who, name);
    must(s, who).disciplines = { pro: "superior", vic: "superior" };
    give(s, owner, ...cards);
    stock(s, owner, 5);
    tweak(s);
  });
  pick(engine, "bleed:V1");
  drive(engine, () => combat(state) !== undefined, ["block:M"]);
  return { state, engine };
}

describe("Count Vladimir Rustovitch's extra draw", () => {
  it("is asked after a combat card he played is replaced, and is optional", () => {
    const { state, engine } = fight("V1", VLAD, ["Rapid Change"]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    closeWindow(engine, state);
    // The replacement is in hand before the question [LSJ 20050224-4].
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
    expect(ids(engine).sort()).toEqual([draw(VLAD, "V1"), "pass"].sort());
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, draw(VLAD, "V1"));
    // Two cards don't exceed a hand size of 7, so nothing is discarded.
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0", "Alice-l1"]);
    expect(ids(engine).some((o) => o.includes("replaceBonusDiscard"))).toBe(false);
    // Asked once for the card: the extra card replaces nothing.
    expect(watch(engine, combatOver(state)).some(isBonus)).toBe(false);
  });

  it("declined, draws nothing more", () => {
    const { state, engine } = fight("V1", VLAD, ["Rapid Change"]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    closeWindow(engine, state);
    pick(engine, "pass");
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
  });

  it("discards down when the extra card takes the hand over its size", () => {
    const { state, engine } = fight("V1", VLAD, ["Rapid Change", ...Array<string>(6).fill("Conditioning")]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    closeWindow(engine, state);
    pick(engine, draw(VLAD, "V1"));
    const { hand } = seat(state, "Alice");
    expect(hand).toHaveLength(8);
    // Any card, the new one included, and no way out.
    expect(ids(engine).sort()).toEqual(
      hand.map((c) => `choice:${VLAD}:V1:replaceBonusDiscard:${c.id}`).sort(),
    );
    pick(engine, `choice:${VLAD}:V1:replaceBonusDiscard:Alice-l1`);
    expect(seat(state, "Alice").hand).toHaveLength(7);
    expect(seat(state, "Alice").library).toHaveLength(3);
    expect(ids(engine).some((o) => o.includes("replaceBonusDiscard"))).toBe(false);
  });

  it("is asked while he blocks, on another Methuselah's turn", () => {
    const { state, engine } = fight("M", VLAD, ["Rapid Change"]);
    drive(engine, strikeTime(engine, "Bob"), ["strike:hand"]);
    pick(engine, "play:Rapid Change:superior");
    closeWindow(engine, state);
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, draw(VLAD, "M"));
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["Bob-l0", "Bob-l1"]);
  });

  it("waits for a card that isn't replaced until after combat [PIB 20110718]", () => {
    const { state, engine } = fight("V1", VLAD, ["Dodge"]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    closeWindow(engine, state);
    expect(offered(engine, draw(VLAD, "V1"))).toBe(false);
    expect(seat(state, "Alice").hand).toEqual([]);
    const seen = watch(engine, can(engine, draw(VLAD, "V1")));
    expect(seen.filter(isBonus)).toEqual([draw(VLAD, "V1")]);
    expect(combat(state)).toBeUndefined();
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
  });

  it("isn't asked for his opponent's combat card", () => {
    const { state, engine } = fight("V1", VLAD, [], (s) => {
      must(s, "M").disciplines = { pro: "superior" };
      give(s, "Bob", "Rapid Change");
      stock(s, "Bob", 3);
    });
    const seen = watch(engine, combatOver(state), ["play:Rapid Change:superior"]);
    expect(events(state, "CardPlayed").map((e) => e.name)).toContain("Rapid Change");
    expect(seen.some(isBonus)).toBe(false);
  });

  it("isn't asked for a combat card that another of your minions played", () => {
    const { state, engine } = board((s) => {
      s.seats[0]!.minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2" });
      asVampire(s, "V2", VLAD);
      must(s, "V1").disciplines = { pro: "superior" };
      give(s, "Alice", "Rapid Change");
      stock(s, "Alice", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    const seen = watch(engine, combatOver(state), ["play:Rapid Change:superior"]);
    expect(events(state, "CardPlayed").map((e) => e.name)).toContain("Rapid Change");
    expect(seen.some(isBonus)).toBe(false);
  });

  it("isn't asked for the action modifier half of a dual card", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", VLAD);
      must(s, "V1").disciplines = { pro: "basic" };
      give(s, "Alice", "Rapid Change");
      stock(s, "Alice", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Rapid Change:basic"), ["block:M"]);
    pick(engine, "play:Rapid Change:basic");
    const seen = watch(engine, at(engine, "Alice", "turn.minion"));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0"]);
    expect(seen.some(isBonus)).toBe(false);
  });

  it("isn't asked with an empty library", () => {
    const { state, engine } = fight("V1", VLAD, ["Rapid Change"], (s) => {
      seat(s, "Alice").library = [{ id: "only", name: "Conditioning" }];
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    const seen = watch(engine, combatOver(state));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["only"]);
    expect(seen.some(isBonus)).toBe(false);
  });
});

describe("Count Vladimir Rustovitch in combat", () => {
  it("gets +1 strength against a werewolf, and against nobody else", () => {
    const strength = (foe: "werewolf" | "ally" | "vampire"): number => {
      const { state, engine } = board((s) => {
        asVampire(s, "V1", VLAD);
        if (foe === "vampire") return;
        const name = foe === "werewolf" ? "Double Deuce" : "Nephandus";
        const stats = testRegistry[name]?.allyEntry?.(null);
        if (!stats) throw new Error(`no ally entry for ${name}`);
        expect(stats.tags?.includes("werewolf") ?? false).toBe(foe === "werewolf");
        seat(s, "Bob").minions.push(
          makeAlly("dd", "Bob", 4, {
            name,
            strength: 1,
            attached: [
              { card: { id: "dd", name }, locked: false, usedThisPhase: false, statics: {}, tags: stats.tags ?? [] },
            ],
          }),
        );
      });
      const blocker = foe === "vampire" ? "M" : "dd";
      pick(engine, "bleed:V1");
      drive(engine, () => combat(state) !== undefined, [`block:${blocker}`]);
      // Both strike with their hands. M's own strike stays at 1: the bonus is
      // his, not his opponent's.
      drive(engine, combatOver(state));
      expect(taken(state, "V1")).toEqual([[1, false]]);
      const hits = taken(state, blocker);
      expect(hits).toHaveLength(1);
      return hits[0]![0];
    };
    expect(strength("werewolf")).toBe(2);
    expect(strength("ally")).toBe(1);
    expect(strength("vampire")).toBe(1);
  });

  it("has flight, and Duality doesn't", () => {
    expect(testRegistry[VLAD]!.cryptEntry!().tags).toContain("flight");
    expect(testRegistry[DUALITY]!.cryptEntry!().tags).not.toContain("flight");
  });
});

describe("Duality's extra draw", () => {
  it.each(["Chiropteran Marauder", "Plasmic Form"])("is asked for %s, which requires Vicissitude", (card) => {
    const { state, engine } = fight("V1", DUALITY, [card]);
    drive(engine, can(engine, `play:${card}:`));
    pick(engine, `play:${card}:`);
    drive(engine, can(engine, draw(DUALITY, "V1")));
    pick(engine, draw(DUALITY, "V1"));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0", "Alice-l1"]);
  });

  it("is asked for an action modifier too: any card type counts", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", DUALITY);
      must(s, "V1").disciplines = { vic: "basic" };
      give(s, "Alice", "Plasmic Form");
      stock(s, "Alice", 3);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Plasmic Form:basic"), ["block:M"]);
    pick(engine, "play:Plasmic Form:basic");
    closeWindow(engine, state);
    expect(offered(engine, draw(DUALITY, "V1"))).toBe(true);
  });

  it("isn't asked for a combat card that doesn't require Vicissitude", () => {
    const { state, engine } = fight("V1", DUALITY, ["Rapid Change", "Dodge"]);
    const seen = watch(engine, at(engine, "Bob", "turn.minion"), ["play:Rapid Change:superior", "play:Dodge"]);
    expect(events(state, "CardPlayed").length).toBeGreaterThan(0);
    expect(seen.some(isBonus)).toBe(false);
  });
});

describe("Learjet (regression)", () => {
  it("is still silent for a blocker's plays", () => {
    const { state, engine } = fight("M", DUALITY, ["Rapid Change"], (s) => attach(s, "M", "lj", "Learjet"));
    const seen = watch(engine, combatOver(state), ["play:Rapid Change:superior"]);
    expect(events(state, "CardPlayed").map((e) => e.name)).toContain("Rapid Change");
    expect(seen.some(isBonus)).toBe(false);
  });

  it("asks beside the vampire's own ability when both count the card", () => {
    const { state, engine } = fight("V1", VLAD, ["Rapid Change"], (s) => attach(s, "V1", "lj", "Learjet"));
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    const seen = watch(engine, combatOver(state), [draw(VLAD, "V1")]);
    expect(seen).toContain("choice:Learjet:lj:replaceBonus:draw");
    expect(seen).toContain(draw(VLAD, "V1"));
  });
});
