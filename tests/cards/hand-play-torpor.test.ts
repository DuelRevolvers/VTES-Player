/**
 * Any card tables, §12.5 path 1: a vampire's own way out of torpor, by
 * hand (docs/hand-play-design.md §12.5, 0.12.97).
 *
 * Venere Carboni: "If Venere is in torpor during your unlock phase, he may
 * burn 1 blood to move to your ready region." It's an ability, not the
 * leave-torpor action (p. 34), so it can't be blocked. The reader takes the
 * sentence out and the handler offers it as a built ability option, only in
 * its controller's unlock phase, only from that seat's torpor, and only
 * with 1 blood to burn. Any other wording keeps its refusal.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, SeatId } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, registryWithout, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const VENERE = card("Venere Carboni (G3)");
const venere = ((): HandVampireDef => {
  const v = handVampireDef(VENERE);
  if ("refused" in v) throw new Error(`Venere refused: ${v.refused}`);
  return v.def;
})();
/** Venere is built since Bundle I wave I6; here he stays a hand vampire. */
const BASE = registryWithout(venere.name);
const MOVE = `ability:${venere.name}:VC:ready`;

/**
 * Venere as `holder`'s minion VC, with the crypt entry the deal puts on
 * it, in the unlock phase of `turn`'s turn.
 */
function game(holder: SeatId, turn: SeatId, at: { inTorpor: boolean; blood: number }): VtesEngine {
  const state: GameState = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(venere.id)]: venere } };
  const registryNow = registryFor(state, BASE);
  const entry = registryNow[venere.name]!.cryptEntry!();
  state.seats
    .find((s) => s.id === holder)!
    .minions.push(
      makeMinion("VC", holder, {
        name: venere.name,
        capacity: 3,
        blood: at.blood,
        inTorpor: at.inTorpor,
        attached: [
          {
            card: { id: "VC", name: venere.name },
            controller: holder,
            owner: holder,
            locked: false,
            usedThisPhase: false,
            statics: entry.statics,
            tags: entry.tags,
          },
        ],
      }),
    );
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn");
  state.frames = [{ ...tf, seat: turn, phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }];
  return new VtesEngine(state, registryNow);
}

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

/** Every option offered while the unlock phase lasts, passing each window. */
function unlockOptions(engine: VtesEngine): string[] {
  const seen: string[] = [];
  for (let i = 0; i < 20; i++) {
    const dp = engine.decision();
    if (!dp || dp.window !== "turn.unlock") return seen;
    seen.push(...ids(dp));
    if (!ids(dp).includes("pass")) throw new Error(`no pass in ${dp.seat}'s unlock window: ${ids(dp).join(", ")}`);
    engine.choose("pass");
  }
  throw new Error("the unlock phase never ended");
}

describe("the reader deals Venere's move out of torpor", () => {
  it("reads the sentence into torporToReady and leaves no ability for hand:use", () => {
    expect(venere.torporToReady).toBe(true);
    expect(venere.ability).toBeUndefined();
  });

  it("NEGATIVE: another cost, another phase or another region keeps the 'into play' refusal", () => {
    const base = VENERE.text.split(":")[0]!;
    for (const tail of [
      "If Venere is in torpor during your unlock phase, he may burn 2 blood to move to your ready region.",
      "If Venere is in torpor during any Methuselah's unlock phase, he may burn 1 blood to move to your ready region.",
      "During your unlock phase, Venere may burn 1 blood to move a vampire you control from torpor to your ready region.",
    ]) {
      const v = handVampireDef({ ...VENERE, text: `${base}: ${tail}` });
      expect("refused" in v ? v.refused : "dealt", tail).toMatch(/^putting a card into play needs a hand tool that isn.t built yet \(§12\.5 path 3\): /);
    }
  });
});

describe("Venere moves himself out of torpor only as printed", () => {
  it("in his controller's unlock phase, from torpor, he burns 1 blood and is ready, with no action to block", () => {
    const engine = game("Alice", "Alice", { inTorpor: true, blood: 2 });
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.window).toBe("turn.unlock");
    expect(ids(dp).filter((id) => id.endsWith(":ready"))).toEqual([MOVE]);
    engine.choose(MOVE);
    const m = findMinion(engine.state, "VC")!;
    expect(m.inTorpor).toBe(false);
    expect(m.blood).toBe(1);
    expect(engine.state.seats.find((s) => s.id === "Alice")!.minions.some((x) => x.id === "VC")).toBe(true);
    // Not an action (p. 34): no action, so no block attempt, is under way.
    expect(engine.state.frames.some((f) => f.kind === "action" || f.kind === "blockAttempt")).toBe(false);
    // NEGATIVE: once ready, it isn't offered again.
    expect(ids(engine.decision())).not.toContain(MOVE);
  });

  it("NEGATIVE: not when he is ready", () => {
    expect(unlockOptions(game("Alice", "Alice", { inTorpor: false, blood: 2 }))).not.toContain(MOVE);
  });

  it("NEGATIVE: not without 1 blood to burn", () => {
    expect(unlockOptions(game("Alice", "Alice", { inTorpor: true, blood: 0 }))).not.toContain(MOVE);
  });

  it("NEGATIVE: not in another Methuselah's unlock phase", () => {
    expect(unlockOptions(game("Alice", "Bob", { inTorpor: true, blood: 2 }))).not.toContain(MOVE);
  });

  it("NEGATIVE: not in his controller's minion phase", () => {
    const engine = game("Alice", "Alice", { inTorpor: true, blood: 2 });
    unlockOptions(engine);
    for (let i = 0; i < 20 && engine.decision()?.window !== "turn.minion"; i++) engine.choose("pass");
    expect(engine.decision()?.window).toBe("turn.minion");
    expect(ids(engine.decision())).not.toContain(MOVE);
  });

  it("NEGATIVE: a vampire in another seat's torpor can't be moved, and its own controller can (positive control)", () => {
    // Bob's Venere in Alice's unlock phase: no seat is offered the move.
    expect(unlockOptions(game("Bob", "Alice", { inTorpor: true, blood: 2 }))).not.toContain(MOVE);
    // In Bob's own unlock phase, Bob is.
    const engine = game("Bob", "Bob", { inTorpor: true, blood: 2 });
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Bob");
    expect(ids(dp)).toContain(MOVE);
  });
});
