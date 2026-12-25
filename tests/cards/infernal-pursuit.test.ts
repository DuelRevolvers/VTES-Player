/**
 * Bundle D, wave D8: Infernal Pursuit (100980)
 * (docs/brujah-camarilla-design.md §14.4).
 *
 * "[cel] Press. [CEL] For the remainder of the combat, each time you replace
 * a card (including when you draw to replace this card), draw an additional
 * card and discard down to your hand size."
 *
 * Alice's V1 bleeds and Bob's M blocks. Alice's library is l0, l1, l2, …
 * from the top, cards that nobody here can play.
 */
import { describe, expect, it } from "vitest";
import type { GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, can, combat, combatOver, drive, events, give, ids, intoCombat,
  must, offered, pending, pick, seat, stock, strikeTime,
} from "./block-combat.ts";

const PRESS = "play:Infernal Pursuit:basic";
const GRANT = "play:Infernal Pursuit:superior";
const STEP = "play:Stutter-Step:superior";
const DISCARD = "choice:Infernal Pursuit:Alice-h0:replaceExtraDiscard:";

/** V1 at superior Celerity, with Infernal Pursuit first in hand. */
const pursuit =
  (others: string[] = [], tweak: (s: GameState) => void = () => {}, library = 9) =>
  (s: GameState): void => {
    must(s, "V1").disciplines = { cel: "superior" };
    give(s, "Alice", "Infernal Pursuit", ...others);
    stock(s, "Alice", library);
    tweak(s);
  };
const hand = (state: GameState): string[] => seat(state, "Alice").hand.map((c) => c.id);
const drawn = (state: GameState, who = "Alice"): string[] =>
  events(state, "CardDrawn").filter((e) => e.seat === who).map((e) => e.cardId);
const discarded = (state: GameState, who = "Alice"): string[] =>
  events(state, "CardDiscarded").filter((e) => e.seat === who).map((e) => e.cardId);
const asked = (engine: VtesEngine) => (): boolean => offered(engine, DISCARD);

/** Pass until the as-played window is closed, or a question is asked. */
function closeWindow(engine: VtesEngine, state: GameState): void {
  drive(
    engine,
    () => state.frames.at(-1)?.kind === "choice" || !state.frames.some((f) => f.kind === "cardPlay"),
  );
}

/** Play it in the determine range step, resolve it, and stop at the first
 *  question it asks (or wherever `until` says). */
function inEffect(engine: VtesEngine, until: () => boolean = asked(engine)): void {
  drive(engine, can(engine, GRANT));
  pick(engine, GRANT);
  drive(engine, until);
}
const discard = (engine: VtesEngine, id: string): void => pick(engine, DISCARD + id);

describe("Infernal Pursuit [cel]", () => {
  it("presses to continue combat, and to end it", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { cel: "basic" };
      give(s, "Alice", "Infernal Pursuit", "Infernal Pursuit");
      stock(s, "Alice", 3);
    });
    drive(engine, () => {
      expect(offered(engine, GRANT)).toBe(false); // basic Celerity only
      return combat(state)!.step === "press";
    });
    pick(engine, PRESS);
    drive(engine, () => combat(state)!.round === 2);
    // An ordinary replacement: one card, and nothing to discard.
    expect(drawn(state)).toEqual(["Alice-l0"]);

    drive(engine, at(engine, "Alice", "combat.press"));
    combat(state)!.willContinue = true; // a press to continue stands
    expect(ids(engine).find((o) => o.startsWith(PRESS))).toContain(":cancel:");
    pick(engine, PRESS);
    drive(engine, combatOver(state));
    expect(events(state, "CombatEnded").map((e) => e.rounds)).toEqual([2]);
    expect(discarded(state)).toEqual([]);
  });
});

describe("Infernal Pursuit [CEL]: when it's played", () => {
  it("in the determine range, before strikes, and press steps, and no other", () => {
    const { state, engine } = intoCombat(pursuit());
    const where = new Set<string>();
    const steps = new Set<string>();
    drive(engine, () => {
      const c = combat(state);
      if (!c) return true;
      steps.add(c.step);
      if (offered(engine, GRANT)) where.add(c.step);
      return false;
    });
    expect([...where].sort()).toEqual(["beforeStrikes", "press", "range"]);
    // The steps where it wasn't offered were reached.
    for (const s of ["beforeRange", "chooseStrike", "damageResolution", "endOfRound"]) {
      expect(steps).toContain(s);
    }
  });

  it("isn't stopped by a bar on maneuvers and presses, which it isn't", () => {
    const { state, engine } = intoCombat(pursuit());
    combat(state)!.moveDisciplines = { acting: ["obf"], opposing: null };
    drive(engine, at(engine, "Alice", "combat.range"));
    expect(offered(engine, GRANT)).toBe(true);
    drive(engine, at(engine, "Alice", "combat.press"));
    expect(offered(engine, GRANT)).toBe(true);
    expect(offered(engine, PRESS)).toBe(false);
  });
});

describe("Infernal Pursuit [CEL]: the additional card", () => {
  it("reaches its own replacement: two cards once it resolves, then one discard", () => {
    const { state, engine } = intoCombat(pursuit(["Dodge"]));
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    // As played: nothing is drawn yet.
    expect(pending(state)?.card.name).toBe("Infernal Pursuit");
    expect(hand(state)).toEqual(["Alice-h1"]);
    drive(engine, asked(engine));
    expect(engine.decision()!.seat).toBe("Alice");
    // The whole hand is offered [TOM 19950924], and it isn't optional.
    expect(ids(engine)).toEqual(["Alice-h1", "Alice-l0", "Alice-l1"].map((c) => DISCARD + c));
    discard(engine, "Alice-h1");
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l1"]);
    // The discard isn't replaced, and the step goes on where it was.
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    expect(at(engine, "Alice", "combat.range")()).toBe(true);
  });

  it("reaches every later card, in a later round too", () => {
    const { state, engine } = intoCombat(pursuit(["Stutter-Step", "Infernal Pursuit", "Stutter-Step"]));
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STEP);
    closeWindow(engine, state);
    expect(asked(engine)()).toBe(true);
    expect(drawn(state).slice(2)).toEqual(["Alice-l2", "Alice-l3"]);
    discard(engine, "Alice-l3");
    drive(engine, at(engine, "Alice", "combat.press"));
    pick(engine, PRESS);
    closeWindow(engine, state);
    discard(engine, "Alice-l5");
    drive(engine, () => combat(state)!.round === 2);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STEP);
    closeWindow(engine, state);
    discard(engine, "Alice-l7");
    expect(drawn(state)).toHaveLength(8);
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l2", "Alice-l4", "Alice-l6"]);
  });

  it("two copies: all three cards first, then two discards [TOM 19950921-2]", () => {
    const { state, engine } = intoCombat(pursuit(["Infernal Pursuit"]));
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    drive(engine, asked(engine));
    expect(drawn(state).slice(2)).toEqual(["Alice-l2", "Alice-l3", "Alice-l4"]);
    expect(discarded(state)).toEqual(["Alice-l1"]);
    discard(engine, "Alice-l0");
    expect(asked(engine)()).toBe(true);
    expect(ids(engine)).toEqual(["Alice-l2", "Alice-l3", "Alice-l4"].map((c) => DISCARD + c));
    discard(engine, "Alice-l3");
    expect(asked(engine)()).toBe(false);
    expect(hand(state)).toEqual(["Alice-l2", "Alice-l4"]);
  });

  it("two replacements at once are made one at a time [ANK 20180925-1]", () => {
    const { state, engine } = intoCombat(pursuit(["Dodge", "Dodge"]));
    inEffect(engine);
    discard(engine, "Alice-l1");
    // An effect that makes her discard two cards and replace them.
    engine.discardFromHand("Alice", "Alice-h1", true);
    engine.discardFromHand("Alice", "Alice-h2", true);
    expect(asked(engine)()).toBe(true);
    expect(drawn(state).slice(2)).toEqual(["Alice-l2", "Alice-l3"]);
    discard(engine, "Alice-l3");
    expect(asked(engine)()).toBe(true);
    expect(drawn(state).slice(4)).toEqual(["Alice-l4", "Alice-l5"]);
    discard(engine, "Alice-l5");
    expect(asked(engine)()).toBe(false);
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l2", "Alice-l4"]);
    expect(combat(state)!.replaceExtraOwed).toEqual([]);
  });

  it("survives a save in the middle of the discards", () => {
    const { state, engine } = intoCombat(pursuit(["Stutter-Step"]));
    inEffect(engine);
    const copy = JSON.parse(JSON.stringify(state)) as GameState;
    discard(new VtesEngine(copy, testRegistry), "Alice-l0");
    discard(engine, "Alice-l0");
    expect(JSON.stringify(copy)).toBe(JSON.stringify(state));
  });
});

describe("Infernal Pursuit [CEL] and cancels", () => {
  const bobCancels = (s: GameState): void => give(s, "Bob", "Direct Intervention");

  it("canceled as it's played: one card, no discard, and no effect [LSJ 20021022]", () => {
    const { state, engine } = intoCombat(pursuit(["Stutter-Step"], bobCancels));
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    drive(engine, () => {
      expect(asked(engine)()).toBe(false);
      return at(engine, "Alice", "combat.range")();
    });
    expect(events(state, "CardCanceled").map((e) => e.name)).toEqual(["Infernal Pursuit"]);
    expect(drawn(state)).toEqual(["Alice-l0"]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STEP);
    drive(engine, combatOver(state));
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    expect(discarded(state)).toEqual([]);
  });

  it("a later card that's canceled still brings the additional card [ANK 20191211]", () => {
    const { state, engine } = intoCombat(pursuit(["Stutter-Step"], bobCancels));
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    drive(engine, asked(engine)); // Bob keeps his card
    discard(engine, "Alice-l1");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STEP);
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    closeWindow(engine, state);
    discard(engine, "Alice-l3");
    drive(engine, () => events(state, "CardCanceled").length === 1);
    expect(events(state, "CardCanceled").map((e) => e.name)).toEqual(["Stutter-Step"]);
    expect(drawn(state)).toHaveLength(4);
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l2"]);
  });
});

describe("Infernal Pursuit [CEL]: what it doesn't reach", () => {
  it("a card held until after combat, which leaves the hand short meanwhile", () => {
    const { state, engine } = intoCombat(pursuit(["Dodge", "Infernal Pursuit"]));
    inEffect(engine);
    discard(engine, "Alice-l1");
    expect(hand(state)).toHaveLength(3);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Dodge");
    closeWindow(engine, state);
    expect(asked(engine)()).toBe(false);
    expect(hand(state)).toEqual(["Alice-h2", "Alice-l0"]);
    // Another card now: two in, one out, and the hand stays one short.
    drive(engine, at(engine, "Alice", "combat.press"));
    pick(engine, PRESS);
    closeWindow(engine, state);
    discard(engine, "Alice-l3");
    expect(asked(engine)()).toBe(false);
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l2"]);
    drive(engine, combatOver(state));
    // Dodge's own replacement comes after the combat, alone.
    expect(hand(state)).toEqual(["Alice-l0", "Alice-l2", "Alice-l4"]);
    expect(discarded(state)).toEqual(["Alice-l1", "Alice-l3"]);
  });

  it("Brute Force's replacement, which also waits until after combat", () => {
    const { state, engine } = intoCombat(
      pursuit(["Brute Force"], (s) => {
        must(s, "V1").disciplines = { cel: "superior", pot: "superior" };
      }),
    );
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Brute Force");
    drive(engine, combatOver(state));
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1", "Alice-l2"]);
    expect(discarded(state)).toEqual(["Alice-l1"]);
  });

  it("the opponent's cards", () => {
    const { state, engine } = intoCombat(
      pursuit([], (s) => {
        must(s, "M").disciplines = { cel: "superior" };
        give(s, "Bob", "Stutter-Step");
        stock(s, "Bob", 4);
      }),
    );
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, strikeTime(engine, "Bob"));
    pick(engine, STEP);
    drive(engine, combatOver(state));
    expect(drawn(state, "Bob")).toEqual(["Bob-l0"]);
    expect(discarded(state, "Bob")).toEqual([]);
  });

  it("the combat after it: a new one begins without it", () => {
    const { state, engine } = intoCombat(
      pursuit(["Stutter-Step"], (s) => asVampire(s, "V1", "Akram (G2)")),
    );
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, can(engine, "choice:Akram (G2):V1:rematch:yes"));
    expect(combat(state)!.replaceExtra).toHaveLength(1);
    pick(engine, "choice:Akram (G2):V1:rematch:yes");
    expect(combat(state)!.replaceExtra ?? []).toEqual([]);
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, STEP);
    drive(engine, combatOver(state));
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1", "Alice-l2"]);
    expect(discarded(state)).toEqual(["Alice-l1"]);
  });
});

describe("Infernal Pursuit [CEL] and a short library", () => {
  it("one card left: the replacement alone; none: nothing at all", () => {
    for (const [library, got] of [[1, ["Alice-l0"]], [0, []]] as const) {
      const { state, engine } = intoCombat(pursuit(["Dodge"], () => {}, library));
      drive(engine, can(engine, GRANT));
      pick(engine, GRANT);
      drive(engine, () => {
        expect(asked(engine)()).toBe(false);
        return events(state, "CardResolved").length === 1;
      });
      expect(combat(state)!.replaceExtra).toHaveLength(1);
      expect(asked(engine)()).toBe(false);
      expect(drawn(state)).toEqual(got);
      expect(hand(state)).toEqual(["Alice-h1", ...got]);
    }
  });

  it("two copies and one card short: as many discards as cards arrived", () => {
    const { state, engine } = intoCombat(pursuit(["Infernal Pursuit"], () => {}, 4));
    inEffect(engine);
    discard(engine, "Alice-l1");
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    drive(engine, asked(engine));
    expect(drawn(state)).toHaveLength(4); // l2 the replacement, l3 the only extra
    discard(engine, "Alice-l3");
    expect(asked(engine)()).toBe(false);
  });
});

describe("Infernal Pursuit [CEL] and other readers of a draw", () => {
  const inPlay = (name: string, id: string, over: Partial<PermanentInPlay>) => (s: GameState) => {
    seat(s, "Alice").permanents.push({
      card: { id, name },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [],
      ...over,
    });
  };

  it("Visit from the Capuchin takes the replacement, and no card is added", () => {
    const { state, engine } = intoCombat(
      pursuit(
        ["Dodge"],
        inPlay("Visit from the Capuchin", "cap", {
          counters: 1,
          counterSink: { instead: "replacement", burnWhenEmpty: true },
        }),
      ),
    );
    drive(engine, can(engine, GRANT));
    pick(engine, GRANT);
    drive(engine, () => {
      expect(asked(engine)()).toBe(false);
      return events(state, "CardResolved").length === 1;
    });
    expect(asked(engine)()).toBe(false);
    expect(drawn(state)).toEqual([]);
    expect(seat(state, "Alice").permanents).toEqual([]);
    expect(combat(state)!.replaceExtraOwed).toEqual([]);
  });

  it("Black Market Cache may supply the replacement, and then the additional card", () => {
    const DRAW = "choice:Black Market Cache:bmc:drawFrom:";
    const { state, engine } = intoCombat(
      pursuit(
        [],
        inPlay("Black Market Cache", "bmc", {
          stored: [{ id: "s1", name: ".44 Magnum" }, { id: "s2", name: ".44 Magnum" }],
          storedFaceUp: true,
        }),
      ),
    );
    inEffect(engine, can(engine, DRAW));
    pick(engine, `${DRAW}s1`);
    // The additional card is a question of its own.
    expect(hand(state)).toEqual(["s1"]);
    expect(offered(engine, `${DRAW}s1`)).toBe(false);
    pick(engine, `${DRAW}s2`);
    expect(ids(engine)).toEqual([DISCARD + "s1", DISCARD + "s2"]);
    discard(engine, "s1");
    expect([hand(state), drawn(state)]).toEqual([["s2"], []]);
  });

  it("Learjet is asked before the additional card, and its own card adds none", () => {
    const JET = "choice:Learjet:lj:";
    const { state, engine } = intoCombat(
      pursuit([], (s) => void attach(s, "V1", "lj", "Learjet", { controller: "Alice" })),
    );
    inEffect(engine, can(engine, `${JET}replaceBonus:draw`));
    expect(drawn(state)).toEqual(["Alice-l0"]);
    pick(engine, `${JET}replaceBonus:draw`);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1"]);
    pick(engine, `${JET}replaceBonusDiscard:Alice-l0`);
    expect(asked(engine)()).toBe(true);
    expect(drawn(state)).toEqual(["Alice-l0", "Alice-l1", "Alice-l2"]);
    discard(engine, "Alice-l1");
    expect(hand(state)).toEqual(["Alice-l2"]);
    expect(at(engine, "Alice", "combat.range")()).toBe(true);
  });
});
