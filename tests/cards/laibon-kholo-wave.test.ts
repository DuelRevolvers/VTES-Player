/**
 * Bundle K, wave K7 (docs/laibon-design.md §8): the four kholo titles, whose
 * card moves by itself. Akunanse Kholo (100034), Guruhi Kholo (100874),
 * Ishtarri Kholo (101011), and Osebo Kholo (101332).
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, MinionState, ReferendumFrame } from "../../src/engine/index.ts";
import { VtesEngine, effectiveTitle } from "../../src/engine/index.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { attach, blood, board, can, combat, drive, events, give, ids, must, pick, seat } from "./block-combat.ts";

type Tweak = (s: GameState) => void;

const CLANS = ["Akunanse", "Guruhi", "Ishtarri", "Osebo"] as const;
const KHOLO = "Guruhi Kholo";

const refOf = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
const polling = (engine: VtesEngine, who: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === "referendum.polling";
const options = (engine: VtesEngine, prefix: string): LegalOption[] =>
  (engine.decision()?.options ?? []).filter((o) => o.id.startsWith(prefix));
const over = (s: GameState) => (): boolean => s.frames.length === 1;
const result = (s: GameState) => events(s, "ReferendumResolved").at(-1);

/** A Laibon of this clan. */
const laibon = (capacity: number, more: Partial<MinionState> = {}): Partial<MinionState> => ({
  clan: "Guruhi",
  sect: "laibon",
  capacity,
  blood: Math.min(4, capacity),
  title: null,
  ...more,
});
const is = (id: string, capacity: number, more: Partial<MinionState> = {}): Tweak => (s) =>
  void Object.assign(must(s, id), laibon(capacity, more));
const joins = (id: string, who: string, capacity: number, more: Partial<MinionState> = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, laibon(capacity, more)));
const all = (...t: Tweak[]): Tweak => (s) => t.forEach((f) => f(s));

/** `id` is the kholo of the Guruhi by a card that `who` owns. Its controller is
 *  the bearer's (p. 10), so none is written down. */
const kholo = (id: string, who: string, card = "K", name = KHOLO): Tweak => (s) => {
  const p = attach(s, id, card, name, { owner: who });
  if (!p.tags.includes("title")) p.tags.push("title");
  must(s, id).title = "kholo";
};

const everybody = (s: GameState): MinionState[] => s.seats.flatMap((x) => x.minions);
/** Whom this card is on, or null. */
const bearer = (s: GameState, card = "K"): string | null =>
  everybody(s).find((m) => m.attached.some((p) => p.card.id === card))?.id ?? null;
const kholos = (s: GameState): string[] => everybody(s).filter((m) => effectiveTitle(m) === "kholo").map((m) => m.id);
const entry = (s: GameState, card = "K") => everybody(s).flatMap((m) => m.attached).find((p) => p.card.id === card)!;
const ash = (s: GameState, who: string): string[] => (seat(s, who).ashHeap ?? []).map((c) => c.id);
/** The card is on `id`, who is the only kholo. */
function onlyOn(s: GameState, id: string, card = "K"): void {
  expect(bearer(s, card)).toBe(id);
  expect(kholos(s)).toEqual([id]);
}

/** A board that has settled. */
function settled(...t: Tweak[]) {
  const g = board(all(...t));
  g.engine.decision();
  return g;
}
/** Change the table through the engine's own events, and let it settle. */
function then(engine: VtesEngine, f: () => void): void {
  f();
  engine.decision();
}

/** The polling step of the Political Flux that Alice's V1 called, at her first
 *  decision. */
function called(tweak: Tweak = () => {}) {
  const g = board((s) => {
    give(s, "Alice", "Political Flux");
    tweak(s);
  });
  pick(g.engine, "play:Political Flux");
  drive(g.engine, can(g.engine, "terms:"));
  pick(g.engine, "terms:9");
  drive(g.engine, polling(g.engine, "Alice"));
  return g;
}

/** The turn of this seat, from its unlock phase on. */
function turn(s: GameState, who: string): VtesEngine {
  s.frames = [
    {
      kind: "turn",
      seat: who,
      phase: "unlock",
      turnNumber: 5,
      unlockDone: false,
      edgeDone: false,
      unlockAbilitiesDone: false,
      unlockOthersDone: [],
      transfersLeft: 0,
      masterActionsLeft: 0,
      trifleGained: false,
    } as unknown as GameState["frames"][number],
  ];
  return new VtesEngine(s, testRegistry);
}
/** In this seat's next unlock phase, they answer their first contest. */
function contest(s: GameState, who: string, answer: "pay" | "yield"): void {
  const engine = turn(s, who);
  const dp = engine.decision();
  const o = dp?.options.find((x) => x.id.endsWith(`:${answer}`));
  if (dp?.seat !== who || !o) throw new Error(`${who} can't ${answer}: ${ids(engine).join(", ")}`);
  engine.choose(o.id);
  engine.decision();
}

// ---------------------------------------------------------------------------
// Playing it
// ---------------------------------------------------------------------------

describe.each(CLANS)("%s Kholo, played", (clan) => {
  const name = `${clan} Kholo`;
  const plays = (who: string, id: string, more: Partial<MinionState> = {}, rest: Tweak = () => {}) => {
    const g = called((s) => {
      give(s, who, name);
      is(id, 5, { clan, ...more })(s);
      rest(s);
    });
    drive(g.engine, polling(g.engine, who));
    return options(g.engine, `play:${name}:`);
  };

  it("makes a kholo of the acting vampire, whose 2 votes count in this referendum", () => {
    const { state, engine } = called((s) => {
      give(s, "Alice", name);
      is("V1", 5, { clan })(s);
    });
    expect(must(state, "V1").locked).toBe(true);
    expect(options(engine, "vote:V1")).toEqual([]);
    pick(engine, `play:${name}:`);
    drive(engine, can(engine, "vote:V1:for"));
    const vote = options(engine, "vote:V1:for")[0]!;
    expect(vote.kind === "castVote" && vote.count).toBe(2);
    expect(must(state, "V1")).toMatchObject({ title: "kholo", blood: 4 });
    const [card] = must(state, "V1").attached;
    expect(card).toMatchObject({ card: { name }, owner: "Alice" });
    expect(engine.controllerOfEntry(card!.card.id)).toBe("Alice");
    expect(card!.tags).toContain("title");
    pick(engine, "vote:V1:for");
    drive(engine, over(state));
    // It stays when the referendum is over.
    expect(kholos(state)).toEqual(["V1"]);
    expect(result(state)).toMatchObject({ passed: true, votesFor: 2 });
  });

  it("is a reaction too, by a locked vampire", () => {
    for (const locked of [false, true]) expect(plays("Bob", "W", { locked }).map((o) => o.id.includes(":W:"))).toEqual([true]);
  });

  it("NEGATIVE: not as a reaction by one who can't play reaction cards", () => {
    // Expulsion, whose vampire is locked as well.
    for (const locked of [false, true]) expect(plays("Bob", "W", { locked, expelledThisTurn: true })).toEqual([]);
    // Unleashing the Bestial Soul's bar for the action, and Blind Spot's for
    // the turn, which both reach the referendum inside the action.
    const bars: ((e: VtesEngine) => void)[] = [
      (e) => e.barReactionsFrom("W"),
      (e) => e.emit({ type: "MinionBarredThisTurn", acting: "V1", minion: "W", card: "spot", name: "Blind Spot" }),
    ];
    for (const bar of bars) {
      const { engine } = called((s) => {
        give(s, "Bob", name);
        is("W", 5, { clan })(s);
      });
      drive(engine, polling(engine, "Bob"));
      expect(options(engine, `play:${name}:`)).toHaveLength(1);
      bar(engine);
      expect(options(engine, `play:${name}:`)).toEqual([]);
    }
  });

  it("the acting vampire's is an action modifier, so a bar on reaction cards doesn't touch it", () => {
    const { engine } = called((s) => {
      give(s, "Alice", name);
      is("V1", 5, { clan })(s);
    });
    engine.barReactionsFrom("V1");
    expect(options(engine, `play:${name}:`)).toHaveLength(1);
  });

  it("NEGATIVE: only by a ready Laibon of the clan", () => {
    expect(plays("Alice", "V1", { clan: "Kinyonyi" })).toEqual([]);
    expect(plays("Alice", "V1", { clan: null })).toEqual([]);
    expect(plays("Alice", "V1", { sect: "camarilla" })).toEqual([]);
    expect(plays("Alice", "V1", { sect: "independent" })).toEqual([]);
    expect(plays("Bob", "W", { inTorpor: true })).toEqual([]);
  });

  it("NEGATIVE: not while an older ready untitled one is in play, whoever controls them", () => {
    const with_ = (more: Partial<MinionState>, capacity = 6): number =>
      plays("Alice", "V1", {}, joins("O", "Carol", capacity, { clan, ...more })).length;
    expect(with_({})).toBe(0);
    // Of the same age, titled, in torpor, of another clan, or not a Laibon.
    expect(with_({}, 5)).toBe(1);
    expect(with_({ title: "magaji" })).toBe(1);
    expect(with_({ inTorpor: true })).toBe(1);
    expect(with_({ clan: "Nagaraja" })).toBe(1);
    expect(with_({ sect: "independent" })).toBe(1);
    // A title that their sect makes dormant is no title [ANK 20190211].
    expect(with_({ title: "prince" })).toBe(0);
  });
});

describe("a kholo's window", () => {
  const guruhi = (s: GameState): void => {
    give(s, "Alice", KHOLO);
    is("V1", 5)(s);
  };

  it("NEGATIVE: not outside a referendum", () => {
    const { state, engine } = board(guruhi);
    expect(options(engine, `play:${KHOLO}`)).toEqual([]);
    pick(engine, "bleed:V1");
    for (let i = 0; i < 40 && state.frames.length > 1; i++) {
      expect(options(engine, `play:${KHOLO}`)).toEqual([]);
      pick(engine, "pass");
    }
    expect(state.frames).toHaveLength(1);
  });

  it("NEGATIVE: not while the referendum passes automatically [PIB 20150105]", () => {
    const { state, engine } = board((s) => {
      give(s, "Alice", "Political Flux");
      guruhi(s);
      seat(s, "Alice").autoPassReferendum = {};
    });
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, () => {
      expect(options(engine, `play:${KHOLO}`)).toEqual([]);
      return state.frames.length === 1;
    });
    expect(result(state)?.passed).toBe(true);
  });

  it("NEGATIVE: never in a blood hunt's referendum (p. 35)", () => {
    const { state, engine } = board((s) => {
      guruhi(s);
      Object.assign(must(s, "W"), { inTorpor: true, blood: 0 });
    });
    pick(engine, "diablerize:V1:W");
    drive(engine, () => refOf(state)?.variant === "bloodHunt" && polling(engine, "Alice")());
    expect(options(engine, `play:${KHOLO}`)).toEqual([]);
    expect(ids(engine)).toContain("pass");
  });

  it("another title that they had goes, with its card (p. 39)", () => {
    const { state, engine } = called((s) => {
      guruhi(s);
      attach(s, "V1", "OLD", "Overseer", { controller: "Alice", owner: "Alice", tags: ["title"] });
      must(s, "V1").title = "magaji";
    });
    pick(engine, `play:${KHOLO}`);
    drive(engine, polling(engine, "Bob"));
    expect(must(state, "V1").title).toBe("kholo");
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([KHOLO]);
    expect(ash(state, "Alice")).toContain("OLD");
  });
});

// ---------------------------------------------------------------------------
// The card moves by itself
// ---------------------------------------------------------------------------

describe("the card moves to the oldest ready untitled one", () => {
  it("when an older one comes into play, whoever controls them, and it answers to their controller (p. 10)", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"));
    onlyOn(state, "V1");
    then(engine, () => joins("O", "Bob", 7)(state));
    onlyOn(state, "O");
    expect(engine.controllerOfEntry("K")).toBe("Bob");
    expect(entry(state).owner).toBe("Alice");
    expect(must(state, "V1").title).toBeNull();
    expect(events(state, "PermanentMoved")).toEqual([
      { type: "PermanentMoved", cardId: "K", to: "O", controller: "Bob", from: "V1", because: "older" },
    ]);
    // It isn't a loop: the oldest keeps it.
    engine.decision();
    expect(events(state, "PermanentMoved")).toHaveLength(1);
    // It burns to its owner's ash heap (p. 16).
    then(engine, () => engine.burnPermanent("K"));
    expect(ash(state, "Alice")).toContain("K");
    expect(ash(state, "Bob")).not.toContain("K");
    expect(kholos(state)).toEqual([]);
  });

  it("NEGATIVE: not to one of the same age or younger, or to one who isn't a ready untitled Laibon Guruhi", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"));
    then(engine, () => {
      joins("a", "Bob", 5)(state);
      joins("b", "Bob", 4)(state);
      joins("c", "Bob", 9, { title: "magaji" })(state);
      joins("d", "Bob", 9, { inTorpor: true })(state);
      joins("e", "Bob", 9, { clan: "Osebo" })(state);
      joins("f", "Bob", 9, { sect: "independent" })(state);
      seat(state, "Bob").minions.push(makeAlly("g", "Bob", 9, { clan: "Guruhi", sect: "laibon" }));
    });
    onlyOn(state, "V1");
    // Each of the three who only has to change does take it.
    then(engine, () => engine.emit({ type: "TitleLost", minion: "c" }));
    onlyOn(state, "c");
  });

  it("when an older one leaves torpor", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("O", "Bob", 7, { inTorpor: true }));
    onlyOn(state, "V1");
    then(engine, () => engine.emit({ type: "LeftTorpor", minion: "O" }));
    onlyOn(state, "O");
  });

  it("when its bearer goes to torpor, to a younger one", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3), joins("b", "Carol", 4));
    then(engine, () => engine.sendToTorpor("V1"));
    onlyOn(state, "b");
    expect(events(state, "PermanentMoved").at(-1)).toMatchObject({ from: "V1", because: "unfit" });
  });

  it("with nobody to take it, it stays on a bearer in torpor, and moves as soon as somebody can", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"));
    then(engine, () => engine.sendToTorpor("V1"));
    expect(bearer(state)).toBe("V1");
    then(engine, () => joins("a", "Bob", 2)(state));
    onlyOn(state, "a");
  });

  it("when its bearer changes sect", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3));
    onlyOn(state, "V1");
    then(engine, () => engine.changeSect("V1", "anarch"));
    onlyOn(state, "a");
    expect(must(state, "V1").title).toBeNull();
  });

});

describe("the card answers to its bearer's controller, whoever they are by now (p. 10)", () => {
  /** On Alice's V1, or moved from there to Bob's O. */
  const from = (moved: boolean) => {
    const g = settled(is("V1", 5), kholo("V1", "Alice"));
    if (moved) then(g.engine, () => joins("O", "Bob", 7)(g.state));
    const id = moved ? "O" : "V1";
    onlyOn(g.state, id);
    expect(g.engine.controllerOfEntry("K")).toBe(must(g.state, id).controller);
    return { ...g, id };
  };

  it.each([false, true])("stolen (moved before: %s)", (moved) => {
    const { state, engine, id } = from(moved);
    then(engine, () => engine.changeMinionControl(id, "Carol"));
    onlyOn(state, id);
    expect(engine.controllerOfEntry("K")).toBe("Carol");
    expect(entry(state).owner).toBe("Alice");
  });

  it.each([false, true])("borrowed for the turn, and returned (moved before: %s)", (moved) => {
    const { state, engine, id } = from(moved);
    const home = must(state, id).controller;
    then(engine, () => engine.borrowMinion(id, "Carol"));
    expect(engine.controllerOfEntry("K")).toBe("Carol");
    drive(engine, () => must(state, id).controller === home, ["end"]);
    onlyOn(state, id);
    expect(engine.controllerOfEntry("K")).toBe(home);
  });

  it("banished while stolen, with nobody to take it: it's their owner's when they come back", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("O", "Bob", 7, { owner: "Bob" }));
    onlyOn(state, "O");
    then(engine, () => {
      engine.changeSect("V1", "anarch");
      engine.changeMinionControl("O", "Carol");
      engine.emit({ type: "MovedToUncontrolled", seat: "Carol", minion: "O" });
    });
    expect(bearer(state)).toBeNull();
    then(engine, () => engine.emit({ type: "VampireEnteredPlay", seat: "Bob", minion: "O", blood: 4 }));
    onlyOn(state, "O");
    expect(engine.controllerOfEntry("K")).toBe("Bob");
  });
});

describe("a tie is its controller's choice, who is the bearer's", () => {
  const tie = () => settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 4), joins("b", "Carol", 4));
  /** Alice's card on Bob's W, with two to choose from once W is unfit. */
  const away = () => settled(is("W", 6), kholo("W", "Alice"), joins("a", "Alice", 4), joins("b", "Carol", 4));
  const leave = [
    ["goes to torpor", (e: VtesEngine): void => e.sendToTorpor("W")],
    ["burns", (e: VtesEngine): void => e.burnMinion("W")],
  ] as const;

  it("between the oldest, and only them", () => {
    const { state, engine } = tie();
    joins("c", "Carol", 3)(state);
    then(engine, () => engine.sendToTorpor("V1"));
    expect(engine.decision()?.seat).toBe("Alice");
    expect(ids(engine)).toEqual([`choice:${KHOLO}:K:titleMove:a`, `choice:${KHOLO}:K:titleMove:b`]);
    pick(engine, `choice:${KHOLO}:K:titleMove:b`);
    onlyOn(state, "b");
    expect(engine.controllerOfEntry("K")).toBe("Carol");
  });

  it.each(leave)("the bearer's Methuselah chooses, not the card's owner: it %s", (_, f) => {
    const { state, engine } = away();
    then(engine, () => f(engine));
    expect(engine.decision()?.seat).toBe("Bob");
    pick(engine, `choice:${KHOLO}:K:titleMove:b`);
    onlyOn(state, "b");
    expect(engine.controllerOfEntry("K")).toBe("Carol");
    expect(entry(state).owner).toBe("Alice");
  });

  it.each(leave)("the choosing Methuselah is ousted first: the card goes with them (p. 37), after it %s", (_, f) => {
    const { state, engine } = away();
    then(engine, () => f(engine));
    expect(options(engine, `choice:${KHOLO}`)).toHaveLength(2);
    then(engine, () => engine.emit({ type: "Ousted", seat: "Bob" }));
    expect(options(engine, `choice:${KHOLO}`)).toEqual([]);
    expect(state.frames.map((x) => x.kind)).toEqual(["turn"]);
    expect(kholos(state)).toEqual([]);
    expect(state.seats.flatMap((s) => s.permanents)).toEqual([]);
    expect(bearer(state)).toBeNull();
    expect(events(state, "PermanentMoved")).toEqual([]);
    expect(ash(state, "Alice")).not.toContain("K");
  });

  it("out of pool, they still answer before they're ousted, and the card stays where it went", () => {
    const { state, engine } = away();
    then(engine, () => {
      engine.burnMinion("W");
      seat(state, "Bob").pool = 0;
    });
    expect(engine.decision()?.seat).toBe("Bob");
    pick(engine, `choice:${KHOLO}:K:titleMove:a`);
    engine.decision();
    expect(seat(state, "Bob").ousted).toBe(true);
    onlyOn(state, "a");
  });

  it("set aside, with nobody left to take it when it's asked: it burns", () => {
    const { state, engine } = tie();
    // One effect takes all three away, so nothing settles between them.
    then(engine, () => {
      engine.burnMinion("V1");
      for (const id of ["a", "b"]) engine.sendToTorpor(id);
    });
    expect(events(state, "PermanentSetAside")).toHaveLength(1);
    expect(ash(state, "Alice")).toContain("K");
    expect(state.seats.flatMap((s) => s.permanents)).toEqual([]);
    expect(options(engine, "choice:")).toEqual([]);
  });

  it("after the bearer burns: the card waits, and nobody is the kholo", () => {
    const { state, engine } = tie();
    then(engine, () => engine.burnMinion("V1"));
    expect(kholos(state)).toEqual([]);
    expect(ash(state, "Alice")).not.toContain("K");
    expect(engine.decision()?.seat).toBe("Alice");
    pick(engine, `choice:${KHOLO}:K:titleMove:a`);
    onlyOn(state, "a");
    expect(seat(state, "Alice").permanents).toEqual([]);
    expect(entry(state)).not.toHaveProperty("cameOff");
    expect(events(state, "PermanentMoved").at(-1)).toMatchObject({ from: "V1", to: "a", because: "unfit" });
  });
});

describe("the bearer leaves play", () => {
  it("burned: the card moves first if somebody can take it, and burns with them if not", () => {
    const moved = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3));
    then(moved.engine, () => moved.engine.burnMinion("V1"));
    onlyOn(moved.state, "a");
    expect(ash(moved.state, "Alice")).not.toContain("K");

    const alone = settled(is("V1", 5), kholo("V1", "Alice"));
    then(alone.engine, () => alone.engine.burnMinion("V1"));
    expect(kholos(alone.state)).toEqual([]);
    expect(ash(alone.state, "Alice")).toContain("K");
  });

  it("removed from the game: the card moves first, and burns if nobody can take it (p. 16)", () => {
    const moved = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3));
    then(moved.engine, () => moved.engine.removeMinionFromGame("V1"));
    onlyOn(moved.state, "a");
    expect(ash(moved.state, "Alice")).not.toContain("K");

    const alone = settled(is("V1", 5), kholo("V1", "Alice"));
    then(alone.engine, () => alone.engine.removeMinionFromGame("V1"));
    expect(ash(alone.state, "Alice")).toContain("K");
  });

  it("banished: the card moves, and goes with them if nobody can take it", () => {
    const moved = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3));
    then(moved.engine, () => moved.engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" }));
    onlyOn(moved.state, "a");
    expect(seat(moved.state, "Alice").uncontrolled[0]!.card.attached).toEqual([]);

    const alone = settled(is("V1", 5), kholo("V1", "Alice"));
    then(alone.engine, () => alone.engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" }));
    expect(kholos(alone.state)).toEqual([]);
    expect(seat(alone.state, "Alice").uncontrolled[0]!.card.attached.map((p) => p.card.id)).toEqual(["K"]);
  });

  it("mid-combat: a kholo who goes to torpor passes it on before the combat is over", () => {
    const { state, engine } = settled(
      is("V1", 5, { strength: 1 }),
      kholo("V1", "Alice"),
      joins("a", "Carol", 3),
    );
    must(state, "V1").blood = 1;
    must(state, "M").strength = 3;
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, () => must(state, "V1").inTorpor);
    engine.decision();
    onlyOn(state, "a");
    drive(engine, over(state));
    onlyOn(state, "a");
  });
});

/** The two ways that a Methuselah leaves the game. Either way, their cards
 *  leave it too (docs/engine-bugs-stage-1-design.md §4). */
const LEAVING = [
  ["ousted", (s: GameState, who: string): VtesEngine => {
    seat(s, who).pool = 0;
    const engine = new VtesEngine(s, testRegistry);
    engine.decision();
    expect(events(s, "Ousted")).toEqual([{ type: "Ousted", seat: who }]);
    return engine;
  }],
  ["withdrawn", (s: GameState, who: string): VtesEngine => {
    seat(s, who).withdrawing = true;
    const engine = turn(s, who);
    engine.decision();
    expect(events(s, "Withdrew")).toHaveLength(1);
    return engine;
  }],
] as const;

describe.each(LEAVING)("a Methuselah is %s (pp. 37, 38)", (_, leaves) => {
  /** Those who are still in the game. */
  const inGame = (s: GameState): string[] => s.seats.filter((x) => !x.ousted).map((x) => x.id);
  const kholosInGame = (s: GameState): string[] => kholos(s).filter((id) => inGame(s).includes(must(s, id).controller));

  it("the owner, whose card another Methuselah controls: it stays, and burns to its owner's ash heap later", () => {
    const { state } = settled(is("W", 6), kholo("W", "Alice"));
    const engine = leaves(state, "Alice");
    onlyOn(state, "W");
    expect(engine.controllerOfEntry("K")).toBe("Bob");
    then(engine, () => engine.burnMinion("W"));
    expect(ash(state, "Alice")).toContain("K");
    expect(ash(state, "Bob")).not.toContain("K");
  });

  it("the bearer's Methuselah: the card leaves the game with them, and never moves", () => {
    const { state } = settled(is("W", 6), kholo("W", "Alice"), joins("a", "Carol", 3));
    const engine = leaves(state, "Bob");
    expect(kholosInGame(state)).toEqual([]);
    // Not even to somebody older who comes later.
    then(engine, () => joins("O", "Carol", 9)(state));
    expect(kholosInGame(state)).toEqual([]);
    expect(events(state, "PermanentMoved")).toEqual([]);
    expect(ash(state, "Alice")).not.toContain("K");
  });

  it("the same face down in a contest, which the other kholo then wins", () => {
    const { state } = settled(is("W", 6), is("V1", 5), kholo("W", "Alice"), kholo("V1", "Alice", "K2"), joins("a", "Carol", 3));
    expect(must(state, "W").turnedDown).toHaveLength(1);
    leaves(state, "Bob");
    turn(state, "Alice").decision();
    expect(kholosInGame(state)).toEqual(["V1"]);
    expect(bearer(state, "K2")).toBe("V1");
    expect(bearer(state)).toBeNull();
    expect(events(state, "PermanentMoved")).toEqual([]);
    expect(ash(state, "Alice")).not.toContain("K");
  });

  it("NEGATIVE: a kholo never moves to a vampire of one who has left", () => {
    const { state } = settled(is("V1", 6), kholo("V1", "Alice"), joins("a", "Bob", 5), joins("b", "Carol", 3));
    const engine = leaves(state, "Bob");
    then(engine, () => engine.sendToTorpor("V1"));
    onlyOn(state, "b");
  });
});

// ---------------------------------------------------------------------------
// Contests
// ---------------------------------------------------------------------------

describe("two kholos of one clan contest the title (p. 18)", () => {
  /** V1 is the kholo by Alice's card, and W by Bob's. */
  const rivals = (...more: Tweak[]) => settled(is("V1", 5), is("W", 5), kholo("V1", "Alice"), kholo("W", "Bob", "K2"), ...more);

  it("each vampire pays 1 blood, and nobody pays pool", () => {
    const { state } = rivals();
    expect(kholos(state)).toEqual([]);
    for (const id of ["V1", "W"]) expect(must(state, id).titleContest).toMatchObject({ title: "kholo" });
    const pool = state.seats.map((s) => s.pool);
    contest(state, "Alice", "pay");
    expect([blood(state, "V1"), blood(state, "W")]).toEqual([3, 4]);
    contest(state, "Bob", "pay");
    expect([blood(state, "V1"), blood(state, "W")]).toEqual([3, 3]);
    expect(state.seats.map((s) => s.pool)).toEqual(pool);
  });

  it("both cards are face down, out of play, so neither moves [LSJ 20070808-2]", () => {
    const { state, engine } = rivals();
    expect([bearer(state), bearer(state, "K2")]).toEqual([null, null]);
    expect(must(state, "V1").turnedDown?.map((p) => p.card.id)).toEqual(["K"]);
    expect(must(state, "W").turnedDown?.map((p) => p.card.id)).toEqual(["K2"]);
    then(engine, () => joins("O", "Carol", 9)(state));
    expect(kholos(state)).toEqual([]);
    expect(must(state, "V1").turnedDown).toHaveLength(1);
  });

  it("one who yields burns their card, and the last one has the title and its card back", () => {
    const { state } = rivals();
    contest(state, "Bob", "yield");
    expect(ash(state, "Bob")).toContain("K2");
    expect(must(state, "W").title).toBeNull();
    expect(must(state, "W").turnedDown ?? []).toEqual([]);
    turn(state, "Alice").decision();
    onlyOn(state, "V1");
    expect(entry(state).owner).toBe("Alice");
    expect(entry(state).tags).toContain("title");
    expect(must(state, "V1").turnedDown ?? []).toEqual([]);
  });

  it("the bearer is stolen during the contest: the card comes back under their new Methuselah", () => {
    // The card moved to O first, so its controller is written down.
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("O", "Bob", 7));
    expect(engine.controllerOfEntry("K")).toBe("Bob");
    then(engine, () => kholo("V1", "Alice", "K2")(state));
    expect(must(state, "O").turnedDown).toHaveLength(1);
    then(engine, () => engine.changeMinionControl("O", "Carol"));
    contest(state, "Alice", "yield");
    const carols = turn(state, "Carol");
    carols.decision();
    onlyOn(state, "O");
    expect(carols.controllerOfEntry("K")).toBe("Carol");
    expect(entry(state).owner).toBe("Alice");
  });

  it("only the title's own card is face down, and it stays so when an action ends", () => {
    const { state, engine } = settled(
      is("V1", 5),
      is("W", 5),
      kholo("V1", "Alice"),
      (s) => void attach(s, "V1", "G", "IR Goggles", { owner: "Alice" }),
      kholo("W", "Bob", "K2"),
    );
    const isDown = (): void => {
      expect(must(state, "V1").attached.map((p) => p.card.id)).toEqual(["G"]);
      expect(must(state, "V1").turnedDown?.map((p) => p.card.id)).toEqual(["K"]);
    };
    isDown();
    pick(engine, "bleed:V1");
    drive(engine, over(state));
    expect(events(state, "ActionResolved")).toHaveLength(1);
    isDown();
  });

  it("a card that's back in play moves again: an older one takes it", () => {
    const { state, engine } = rivals();
    then(engine, () => joins("O", "Carol", 9)(state));
    contest(state, "Bob", "yield");
    turn(state, "Alice").decision();
    onlyOn(state, "O");
  });

  it("one in torpor has to yield, and so does one with no blood", () => {
    for (const more of [{ inTorpor: true }, { blood: 0 }]) {
      const { state } = rivals();
      Object.assign(must(state, "V1"), more);
      turn(state, "Alice").decision();
      expect(must(state, "V1").titleContest).toBeUndefined();
      expect(ash(state, "Alice")).toContain("K");
    }
  });

  it("two of one Methuselah's vampires contest it too", () => {
    const { state } = settled(is("V1", 5), joins("V2", "Alice", 5), kholo("V1", "Alice"), kholo("V2", "Alice", "K2"));
    for (const id of ["V1", "V2"]) expect(must(state, id).titleContest).toMatchObject({ title: "kholo" });
    expect(blood(state, "V1")).toBe(4);
  });

  it("NEGATIVE: not the kholo of another clan", () => {
    const { state } = settled(is("V1", 5), is("W", 5, { clan: "Osebo" }), kholo("V1", "Alice"), kholo("W", "Bob", "K2", "Osebo Kholo"));
    expect(kholos(state)).toEqual(["V1", "W"]);
    expect([bearer(state), bearer(state, "K2")]).toEqual(["V1", "W"]);
  });

  it("played against a kholo in play: the title is contested at once", () => {
    const { state, engine } = called((s) => {
      give(s, "Alice", KHOLO);
      all(is("V1", 5), is("W", 5), kholo("W", "Bob", "K2"))(s);
    });
    pick(engine, `play:${KHOLO}`);
    drive(engine, polling(engine, "Bob"));
    for (const id of ["V1", "W"]) expect(must(state, id).titleContest).toMatchObject({ title: "kholo" });
    expect(options(engine, "vote:W")).toEqual([]);
  });

  it("a contested vampire who burns takes their face-down card along", () => {
    const { state, engine } = rivals();
    then(engine, () => engine.burnMinion("V1"));
    expect(ash(state, "Alice")).toContain("K");
    turn(state, "Bob").decision();
    onlyOn(state, "W", "K2");
  });

  it("a contested vampire who is yielded takes their face-down card along (p. 17)", () => {
    const { state, engine } = rivals();
    // Another copy of V1, so that V1 is contested as a card too.
    then(engine, () => seat(state, "Carol").minions.push(makeMinion("copy", "Carol", { name: "V1" })));
    expect(seat(state, "Alice").contested?.map((c) => c.card.id)).toEqual(["V1"]);
    contest(state, "Alice", "yield");
    expect(ash(state, "Alice").sort()).toEqual(["K", "V1"]);
  });
});

// The bearer's seat comes before the copy's, and after it.
describe.each([
  ["V1", "Alice", "Carol"],
  ["W", "Bob", "Alice"],
])("the bearer is contested as a card (p. 17): %s of %s, and a copy of %s", (id, who, other) => {
  /** Another Guruhi of the same name, who could have the card otherwise. */
  const contested = (...more: Tweak[]) => {
    const g = settled(is(id, 5), kholo(id, who), ...more);
    then(g.engine, () => joins("copy", other, 5, { name: id })(g.state));
    for (const s of [who, other]) expect(seat(g.state, s).contested).toHaveLength(1);
    return g;
  };

  it("the card never goes to the copy: it's face down with its bearer, and comes back with them", () => {
    const { state } = contested();
    expect(events(state, "PermanentMoved")).toEqual([]);
    expect(seat(state, who).contested![0]!.minion!.attached.map((p) => p.card.id)).toEqual(["K"]);
    contest(state, other, "yield");
    turn(state, who).decision();
    onlyOn(state, id);
  });

  it("a third one who qualifies takes it", () => {
    const { state } = contested(joins("y", "Bob", 3));
    onlyOn(state, "y");
    expect(events(state, "PermanentMoved")).toEqual([
      { type: "PermanentMoved", cardId: "K", to: "y", controller: "Bob", from: id, because: "unfit" },
    ]);
  });

  it("on a tie, the bearer's Methuselah chooses, and the copy isn't one of them", () => {
    const { state, engine } = contested(joins("y", "Bob", 3), joins("z", "Carol", 3));
    expect(engine.decision()?.seat).toBe(who);
    expect(ids(engine)).toEqual([`choice:${KHOLO}:K:titleMove:y`, `choice:${KHOLO}:K:titleMove:z`]);
    pick(engine, `choice:${KHOLO}:K:titleMove:z`);
    onlyOn(state, "z");
  });
});

// ---------------------------------------------------------------------------
// Other titles, votes, and saves
// ---------------------------------------------------------------------------

describe("the title and its card", () => {
  it("the card burns when its bearer gains another title (p. 39)", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 3));
    then(engine, () => engine.emit({ type: "TitleGranted", minion: "V1", title: "magaji" }));
    expect(ash(state, "Alice")).toContain("K");
    expect(must(state, "V1").title).toBe("magaji");
    expect(kholos(state)).toEqual([]);
  });

  it("burning the card takes the title away", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"));
    then(engine, () => engine.burnPermanent("K"));
    expect(must(state, "V1").title).toBeNull();
  });

  it("the votes cast stay when it moves, and the new kholo has 2 of their own", () => {
    const { state, engine } = called((s) => {
      all(is("V1", 5), kholo("V1", "Alice"))(s);
    });
    pick(engine, "vote:V1:for");
    joins("O", "Bob", 7)(state);
    drive(engine, polling(engine, "Bob"));
    onlyOn(state, "O");
    const vote = options(engine, "vote:O:against")[0]!;
    expect(vote.kind === "castVote" && vote.count).toBe(2);
    pick(engine, "vote:O:against");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ votesFor: 2, votesAgainst: 2, passed: false });
  });

  it("a game saved while the choice is open goes on the same", () => {
    const { state, engine } = settled(is("V1", 5), kholo("V1", "Alice"), joins("a", "Bob", 4), joins("b", "Carol", 4));
    then(engine, () => engine.burnMinion("V1"));
    const saved = JSON.parse(JSON.stringify(state)) as GameState;
    const again = new VtesEngine(saved, testRegistry);
    expect(ids(again)).toEqual(ids(engine));
    for (const e of [engine, again]) pick(e, `choice:${KHOLO}:K:titleMove:b`);
    onlyOn(saved, "b");
    expect(JSON.parse(JSON.stringify(state))).toEqual(JSON.parse(JSON.stringify(saved)));
  });

  it("played by hand, it does what the built card does, and moves", () => {
    const { state } = board((s) => {
      s.handPlayBuilt = { on: true };
      give(s, "Alice", "Political Flux", KHOLO);
      is("V1", 5)(s);
    });
    const engine = new VtesEngine(state, registryFor(state, testRegistry), (s) => registryFor(s, testRegistry));
    pick(engine, "play:Political Flux:");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, polling(engine, "Alice"));
    const mine = options(engine, `play:${KHOLO}:`).find((o) => o.id.includes("hand"))!;
    pick(engine, mine.id);
    drive(engine, polling(engine, "Bob"));
    expect(kholos(state)).toEqual(["V1"]);
    joins("O", "Bob", 7)(state);
    drive(engine, over(state));
    expect(kholos(state)).toEqual(["O"]);
  });
});
