/**
 * Any card tables, §14.5 Tool D: Courier
 * (docs/hand-play-design.md §14.5, §14.15, built 0.13.51).
 *
 * Courier: "Mortal with 1 life. 0 strength, 1 bleed. Courier gets -1
 * intercept when attempting to block a vampire. When a minion you control
 * successfully bleeds, you may look at the top card of the library of the
 * Methuselah being bled, and you may lock the Courier to discard that card."
 *
 * The engine plays its outside, as for every hand ally (§14.10). Its
 * trigger is the built `onBleedSuccess` (a bleed of 1 or more that
 * succeeds, p. 21, with the bled Methuselah as its target); the window it
 * opens offers the look once per bleed [LSJ 20001102-2], to a locked
 * Courier too [LSJ 20001102], and after it the lock-to-discard of exactly
 * the card it saw. Only the Courier's player sees the card. "-1 intercept
 * when attempting to block a vampire" is enforced by the engine since
 * §14.16 (0.13.52): the built conditional static Carlton Van Wyk carries
 * (`intercept: -1`, `actingMinion: { kind: "vampire" }`) on the ally's own
 * entry. Every case has its negative space.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import registryFile from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { PreconDeck } from "../../src/cards/types.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import { redactFor } from "../../src/engine/agent.ts";
import type { DecisionPoint, GameEvent, GameState, HandCardDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentIntercept, findMinion } from "../../src/engine/index.ts";
import { sightOf } from "../../src/engine/wire.ts";
import { handCardDef, readLook } from "../../src/ui/handcards.ts";
import { handPrecons } from "../../src/ui/handprecons.ts";
import { makeAlly, makeMinion, registryWithout, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const defOf = (c: CatalogCard): HandCardDef => {
  const v = handCardDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
const why = (c: CatalogCard): string => {
  const v = handCardDef(c);
  return "refused" in v ? v.refused : "ADMITTED";
};

const COURIER = "Courier";
const PENALTY = "Courier gets -1 intercept when attempting to block a vampire.";
const TRIGGER =
  "When a minion you control successfully bleeds, you may look at the top card of the library of the Methuselah being bled, and you may lock the Courier to discard that card.";
/** Courier with another ability: the reader's own sentences under test. */
const variant = (ability: string): CatalogCard => ({ ...card(COURIER), text: `Mortal with 1 life. 0 strength, 1 bleed.\n${ability}` });

const minion = (state: GameState, id: string): MinionState => {
  const m = findMinion(state, id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
};
/** A Courier in play for `seat`, as the built recruit leaves it: an ally
 *  whose own card is its self-attached entry, carrying the statics its
 *  compiled spec gives it (`allyEntryFor` reads `permanent.statics`). */
function courierFor(state: GameState, seat: number, id: string, locked = false): MinionState {
  const s = state.seats[seat]!;
  const m = makeAlly(id, s.id, 1, { name: COURIER, strength: 0, bleedAmount: 1, locked });
  const statics = structuredClone(handSpecFor(defOf(card(COURIER))).permanent?.statics ?? {});
  m.attached.push({ card: { id, name: COURIER }, locked: false, usedThisPhase: false, statics, tags: ["mortal"] });
  s.minions.push(m);
  return m;
}
/** Alice's turn, minion phase, with a Courier dealt by hand. Every library
 *  holds four cards whose names no other zone uses. */
function table(opts: { courier?: boolean; locked?: boolean } = {}): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: { [COURIER]: defOf(card(COURIER)) } };
  for (const s of state.seats) {
    s.library = [1, 2, 3, 4].map((i) => ({ id: `${s.id}-L${i}`, name: `${s.id} Card ${i}` }));
  }
  if (opts.courier !== false) courierFor(state, 0, "cr", opts.locked === true);
  return state;
}

/** Courier is built since Bundle I wave I7; here he stays the hand card. */
const BASE = registryWithout(COURIER);
const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, BASE));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const tool = (id: string, answer: string): string => `choice:${COURIER}:${id}:hand:${answer}`;
/** A Courier's bleed window: one that offers a Courier tool by hand. */
const courierWindow = (dp: DecisionPoint): boolean =>
  dp.options.some((o) => o.id.startsWith(`choice:${COURIER}:`) && o.id.includes(":hand:"));

/**
 * Pass, a hand strike, end the press or any other window's Done until
 * `until` holds; null once the turn frame is all that's left (the action
 * is over).
 */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint | null {
  for (let i = 0; i < 400; i++) {
    if (engine.state.frames.every((f) => f.kind === "turn")) return null;
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

/** `actor` takes `announce`; the decision once a Courier window opens, or
 *  null if the action ends without one. */
function act(engine: VtesEngine, announce: string): DecisionPoint | null {
  expect(ids(engine.decision())).toContain(announce);
  engine.choose(announce);
  return walk(engine, courierWindow);
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the Courier reader (§14.5)", () => {
  it("reads its stats, requirement, trigger, look, lock-to-discard and its intercept penalty", () => {
    const d = defOf(card(COURIER));
    expect(d.types).toEqual(["Ally"]);
    expect(d).toMatchObject({ life: 1, ally: { strength: 0, bleed: 1 }, kinds: ["mortal"], bloodCost: 2 });
    expect(d.requiresClans).toEqual(["Nosferatu antitribu"]);
    expect(d.look).toEqual({ count: 1, whose: "bled" });
    expect(d.bledLook).toEqual({ lockToDiscard: true });
    // §14.16: the printed penalty is read into the static the engine applies.
    expect(card(COURIER).text).toContain(PENALTY);
    expect(d.interceptVsVampires).toBe(-1);
    expect(d.action).toBeUndefined();
  });

  it("compiles the penalty to Carlton Van Wyk's conditional static on the ally's own entry (§14.16)", () => {
    const spec = handSpecFor(defOf(card(COURIER)));
    expect(spec.cardType).toBe("ally");
    expect(spec.permanent?.statics).toEqual({ conditional: [{ intercept: -1, actingMinion: { kind: "vampire" } }] });
  });

  it("reads the look alone, without the discard", () => {
    const d = defOf(
      variant(
        "When a minion you control successfully bleeds, you may look at the top card of the library of the Methuselah being bled.",
      ),
    );
    expect(d.look).toEqual({ count: 1, whose: "bled" });
    expect(d.bledLook).toEqual({});
  });

  it("NEGATIVE: any other shape of the sentence keeps readLook's refusal", () => {
    // Another count, another library, another name, another trigger.
    expect(why(variant(TRIGGER.replace("the top card", "the top two cards")))).toMatch(
      /no tool shows one player a card in a library yet: "look at the top"/,
    );
    expect(why(variant(TRIGGER.replace("the Methuselah being bled", "your prey")))).toMatch(/no tool shows one player a card/);
    expect(why(variant(TRIGGER.replace("lock the Courier", "lock the Messenger")))).toMatch(/no tool shows one player a card/);
    expect(why(variant(TRIGGER.replace("a minion you control", "a vampire you control")))).toMatch(/no tool shows one player a card/);
    // Outside an ally, the bled library is still refused.
    expect(readLook("You may look at the top card of the library of the Methuselah being bled.").refused).toMatch(
      /no tool shows one player a card in a library yet/,
    );
    // Positive control: the printed text.
    expect(why(card(COURIER))).toBe("ADMITTED");
  });

  it("reads the penalty as \"This ally gets …\" too, into the same static (§14.16)", () => {
    const d = defOf(variant(`This ally gets -1 intercept when attempting to block a vampire. ${TRIGGER}`));
    expect(d.interceptVsVampires).toBe(-1);
    expect(d.bledLook).toEqual({ lockToDiscard: true });
    // Positive control: without the sentence, no static.
    expect(defOf(variant(TRIGGER)).interceptVsVampires).toBeUndefined();
    expect(handSpecFor(defOf(variant(TRIGGER))).permanent?.statics).toEqual({});
  });

  it.each([
    // Another trait, another kind of actor, another subject: no static reads
    // them, so the penalty would be its own player's to apply against
    // himself, and the card is refused by the reason (§14.15's question).
    ["its own name, on stealth", "Courier gets -1 stealth."],
    ["its own name, against an ally", "Courier gets -1 intercept when attempting to block an ally."],
    ["its own name, always", "Courier gets -1 intercept."],
    ["\"This ally\", on bleed", "This ally gets -1 bleed."],
  ])("NEGATIVE: a self-penalty no static reads is still refused, by %s", (_what, sentence) => {
    expect(why(variant(`${sentence} ${TRIGGER}`))).toMatch(
      /^a penalty on the minion carrying it is one the engine would have to apply by itself: "(?:Courier|This ally) gets -1 /,
    );
  });
});

// ---------------------------------------------------------------------------
// The window
// ---------------------------------------------------------------------------

describe("Courier's window after a successful bleed (§14.5)", () => {
  it("opens for its player after V1 bleeds Bob, naming Bob, with only the look", () => {
    const state = table();
    const engine = engineFor(state);
    const dp = act(engine, "bleed:V1");
    expect(dp).not.toBeNull();
    expect(dp!.seat).toBe("Alice");
    // The bleed has burned its pool; the action is still on the stack,
    // directly under the window.
    expect(state.seats[1]!.pool).toBe(9);
    expect(state.frames.at(-2)?.kind).toBe("action");
    // It applies the clause and nothing else.
    expect(ids(dp)).toEqual([tool("cr", "done"), tool("cr", "looklib:Bob")]);
    expect(dp!.options[1]!.label).toContain("the top card of Bob's library (the Methuselah being bled)");
  });

  it("shows the top card to Courier's player alone, once, then offers the lock-to-discard", () => {
    const state = table();
    const engine = engineFor(state);
    act(engine, "bleed:V1");
    engine.choose(tool("cr", "looklib:Bob"));
    const look = engine.decision()!;
    expect(look.seat).toBe("Alice");
    expect(ids(look)).toEqual([`choice:${COURIER}:cr:handLook:ok`]);
    expect(look.options[0]!.label).toContain("Bob Card 1");
    expect(look.options[0]!.label).not.toContain("Bob Card 2");
    expect(state.knowledge?.["Alice"]).toEqual(["Bob-L1"]);
    // Only Alice saw it: the event's sight, and every other seat's view.
    const revealed = state.eventLog.filter((e): e is Extract<GameEvent, { type: "CardsRevealed" }> => e.type === "CardsRevealed");
    expect(revealed).toHaveLength(1);
    const sight = sightOf(revealed[0]!);
    if (sight === "public") throw new Error("CardsRevealed is public");
    expect(sight.saw(revealed[0]!, "Alice")).toBe(true);
    expect(sight.saw(revealed[0]!, "Bob")).toBe(false);
    expect(sight.saw(revealed[0]!, "Carol")).toBe(false);
    expect(JSON.stringify(redactFor(state, "Carol"))).not.toMatch(/Bob Card 1/);
    // Bob knows his library's composition (`ownPiles`), never its order:
    // his cards stay unnamed, and no frame names the one Alice saw.
    const bobs = redactFor(state, "Bob");
    expect(bobs.seats[1]!.library.map((c) => c.name)).toEqual(["", "", "", ""]);
    expect(JSON.stringify(bobs.frames)).not.toMatch(/Bob Card/);
    expect(JSON.stringify(bobs.eventLog)).not.toMatch(/Bob Card/);
    expect(state.knowledge?.["Bob"] ?? []).toEqual([]);
    engine.choose(`choice:${COURIER}:cr:handLook:ok`);
    // The card stays where it was; the look is latched; the discard is next.
    expect(state.seats[1]!.library[0]!.id).toBe("Bob-L1");
    const dp = engine.decision()!;
    expect(ids(dp)).toEqual([tool("cr", "done"), tool("cr", "move:lockdiscard:Bob:ashHeap")]);
    expect(dp.options[1]!.label).toBe(`${COURIER} by hand: lock ${COURIER} to discard Bob Card 1 from the top of Bob's library`);
  });

  it("the discard locks the Courier and moves exactly Bob's top card to Bob's ash heap", () => {
    const state = table();
    const engine = engineFor(state);
    act(engine, "bleed:V1");
    engine.choose(tool("cr", "looklib:Bob"));
    engine.choose(`choice:${COURIER}:cr:handLook:ok`);
    const heaps = state.seats.map((s) => (s.ashHeap ?? []).map((c) => c.id));
    engine.choose(tool("cr", "move:lockdiscard:Bob:ashHeap"));
    expect(minion(state, "cr").locked).toBe(true);
    expect(state.seats[1]!.library.map((c) => c.id)).toEqual(["Bob-L2", "Bob-L3", "Bob-L4"]);
    expect((state.seats[1]!.ashHeap ?? []).map((c) => c.id)).toEqual([...heaps[1]!, "Bob-L1"]);
    // Nobody else's piles move.
    expect((state.seats[0]!.ashHeap ?? []).map((c) => c.id)).toEqual(heaps[0]);
    expect((state.seats[2]!.ashHeap ?? []).map((c) => c.id)).toEqual(heaps[2]);
    expect(state.seats[0]!.library).toHaveLength(4);
    expect(state.seats[2]!.library).toHaveLength(4);
    // The discard is public, by the built event.
    const burned = state.eventLog.find((e) => e.type === "LibraryTopBurned");
    expect(burned).toMatchObject({ seat: "Bob", cardId: "Bob-L1", name: "Bob Card 1" });
    expect(sightOf(burned!)).toBe("public");
    // One look per bleed [LSJ 20001102-2], and the Courier is locked:
    // only Done is left, though Bob's new top card is unseen.
    expect(ids(engine.decision())).toEqual([tool("cr", "done")]);
  });

  it("NEGATIVE: a locked Courier still looks [LSJ 20001102], but isn't offered the discard", () => {
    const state = table({ locked: true });
    const engine = engineFor(state);
    const dp = act(engine, "bleed:V1");
    expect(ids(dp)).toEqual([tool("cr", "done"), tool("cr", "looklib:Bob")]);
    engine.choose(tool("cr", "looklib:Bob"));
    engine.choose(`choice:${COURIER}:cr:handLook:ok`);
    expect(ids(engine.decision())).toEqual([tool("cr", "done")]);
    expect(state.seats[1]!.library).toHaveLength(4);
  });

  it("NEGATIVE: the discard isn't offered before the look, nor once the card it saw has left the top", () => {
    const state = table();
    const engine = engineFor(state);
    const dp = act(engine, "bleed:V1");
    expect(ids(dp).some((id) => id.includes(":lockdiscard:"))).toBe(false);
    engine.choose(tool("cr", "looklib:Bob"));
    engine.choose(`choice:${COURIER}:cr:handLook:ok`);
    expect(ids(engine.decision())).toContain(tool("cr", "move:lockdiscard:Bob:ashHeap"));
    // Bob draws the card it saw: there's nothing left to discard.
    state.seats[1]!.hand.push(state.seats[1]!.library.shift()!);
    expect(ids(engine.decision())).toEqual([tool("cr", "done")]);
  });

  it("opens when the Courier itself bleeds (a minion you control)", () => {
    const state = table();
    const engine = engineFor(state);
    const dp = act(engine, "bleed:cr");
    expect(dp?.seat).toBe("Alice");
    expect(ids(dp)).toEqual([tool("cr", "done"), tool("cr", "looklib:Bob")]);
    expect(state.seats[1]!.pool).toBe(9);
  });

  it("names the Methuselah bled after a redirect (Deflection to Carol), not the one first targeted", () => {
    const state = table();
    const engine = engineFor(state);
    engine.choose("bleed:V1");
    const deflect = walk(engine, (d) => d.seat === "Bob" && d.options.some((o) => o.id.startsWith("play:Deflection:")));
    expect(deflect).not.toBeNull();
    engine.choose(deflect!.options.find((o) => o.id.startsWith("play:Deflection:"))!.id);
    const dp = walk(engine, courierWindow);
    expect(state.seats[2]!.pool).toBe(9);
    expect(state.seats[1]!.pool).toBe(10);
    expect(ids(dp)).toEqual([tool("cr", "done"), tool("cr", "looklib:Carol")]);
  });

  it("each Courier gets its own window, and a second can look at and discard the card the first saw [LSJ 20001102]", () => {
    const state = table();
    courierFor(state, 0, "cr2");
    const engine = engineFor(state);
    const first = act(engine, "bleed:V1")!;
    const which = first.options[0]!.id.split(":")[2]!;
    const other = which === "cr" ? "cr2" : "cr";
    expect(ids(first)).toEqual([tool(which, "done"), tool(which, "looklib:Bob")]);
    // The first looks, and doesn't discard.
    engine.choose(tool(which, "looklib:Bob"));
    engine.choose(`choice:${COURIER}:${which}:handLook:ok`);
    engine.choose(tool(which, "done"));
    // The second's window: Alice already knows the card, and it's still
    // offered, then discarded by the second.
    const second = engine.decision()!;
    expect(ids(second)).toEqual([tool(other, "done"), tool(other, "looklib:Bob")]);
    engine.choose(tool(other, "looklib:Bob"));
    engine.choose(`choice:${COURIER}:${other}:handLook:ok`);
    engine.choose(tool(other, "move:lockdiscard:Bob:ashHeap"));
    expect(minion(state, other).locked).toBe(true);
    expect(minion(state, which).locked).toBe(false);
    expect((state.seats[1]!.ashHeap ?? []).map((c) => c.id)).toContain("Bob-L1");
  });

  it("opens once per bleed: Done leaves none for the rest of the action, and the next bleed opens a new one", () => {
    const state = table();
    state.seats[0]!.minions.push(makeMinion("V9", "Alice"));
    const engine = engineFor(state);
    act(engine, "bleed:V1");
    engine.choose(tool("cr", "done"));
    expect(walk(engine, courierWindow)).toBeNull();
    const again = act(engine, "bleed:V9");
    expect(ids(again)).toEqual([tool("cr", "done"), tool("cr", "looklib:Bob")]);
    expect(state.seats[1]!.pool).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// When it doesn't open
// ---------------------------------------------------------------------------

describe("NEGATIVE: no Courier window", () => {
  it("for a blocked bleed (positive control: the same bleed unblocked opens it, above)", () => {
    const state = table();
    const engine = engineFor(state);
    engine.choose("bleed:V1");
    const block = walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    expect(block).not.toBeNull();
    engine.choose("block:W");
    expect(walk(engine, courierWindow)).toBeNull();
    expect(state.seats[1]!.pool).toBe(10);
    expect(state.knowledge?.["Alice"] ?? []).toEqual([]);
  });

  it("for a non-bleed action (a hunt)", () => {
    const state = table();
    const engine = engineFor(state);
    const before = minion(state, "V1").blood;
    expect(act(engine, "hunt:V1")).toBeNull();
    expect(minion(state, "V1").blood).toBe(before + 1);
  });

  it("for an opponent's minion bleeding: Carol's N bleeds Alice, and only Carol's own Courier opens", () => {
    const state = table();
    courierFor(state, 2, "cc");
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn");
    tf.seat = "Carol";
    const engine = engineFor(state);
    const dp = act(engine, "bleed:N");
    expect(state.seats[0]!.pool).toBe(9);
    expect(dp?.seat).toBe("Carol");
    expect(ids(dp)).toEqual([tool("cc", "done"), tool("cc", "looklib:Alice")]);
    engine.choose(tool("cc", "done"));
    // Alice's Courier never opens for Carol's bleed.
    expect(walk(engine, courierWindow)).toBeNull();
  });

  it("when no Courier is in play (one in hand does nothing)", () => {
    const state = table({ courier: false });
    state.seats[0]!.hand = [{ id: "ch", name: COURIER }];
    const engine = engineFor(state);
    expect(act(engine, "bleed:V1")).toBeNull();
    expect(state.seats[1]!.pool).toBe(9);
  });

  it("when the bled Methuselah's library is empty", () => {
    const state = table();
    state.seats[1]!.library = [];
    const engine = engineFor(state);
    expect(act(engine, "bleed:V1")).toBeNull();
    expect(state.seats[1]!.pool).toBe(9);
  });

  it("and the ally's own window never offers the bled look", () => {
    const state = table();
    const engine = engineFor(state);
    const use = `ability:${COURIER}:cr:hand`;
    expect(ids(engine.decision())).toContain(use);
    engine.choose(use);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(ids(dp)).toContain(tool("cr", "done"));
    expect(ids(dp).some((id) => id.includes(":looklib:") || id.includes(":lockdiscard:"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The penalty, enforced by the engine (§14.16)
// ---------------------------------------------------------------------------

describe("'-1 intercept when attempting to block a vampire', by the engine", () => {
  /** Carol's turn: `actor` bleeds Alice, who holds the Courier and V1. The
   *  action's id once it is announced. */
  function bleedAtAlice(actor: "N" | "CA"): { state: GameState; actionId: string } {
    const state = table();
    state.seats[2]!.minions.push(makeAlly("CA", "Carol", 2, { bleedAmount: 1 }));
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn");
    tf.seat = "Carol";
    const engine = engineFor(state);
    expect(ids(engine.decision())).toContain(`bleed:${actor}`);
    engine.choose(`bleed:${actor}`);
    const af = engine.state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(af.acting).toBe(actor);
    return { state: engine.state, actionId: af.actionId };
  }

  it("Courier's intercept is 1 lower against a vampire's action", () => {
    const { state, actionId } = bleedAtAlice("N");
    expect(currentIntercept(state, actionId, "cr")).toBe(-1);
    // Positive control on the same action: V1 has no such static.
    expect(currentIntercept(state, actionId, "V1")).toBe(0);
  });

  it("NEGATIVE: not lower against an ally's action", () => {
    const { state, actionId } = bleedAtAlice("CA");
    expect(currentIntercept(state, actionId, "cr")).toBe(0);
  });

  it("NEGATIVE control: a Courier without the static (its sentence unprinted) is not lowered", () => {
    const { state, actionId } = bleedAtAlice("N");
    for (const p of minion(state, "cr").attached) p.statics = {};
    expect(currentIntercept(state, actionId, "cr")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// The deck
// ---------------------------------------------------------------------------

describe("Black Hand / Nosferatu antitribu", () => {
  // Whole since Bundle I wave I9, so its list is read as a half-built one.
  const { precons } = registryFile as unknown as { precons: PreconDeck[] };
  const list = precons.filter((p) => p.name === "Nosferatu antitribu" && p.set === "Black Hand");
  const deckOf = (file: CatalogFile) => handPrecons({ ...file, handPrecons: list })[0];

  // Dealable from step 5 (0.13.51) until §14.16 (0.13.52), whose audit
  // refused Cailean's "skip the Determine Range step", and dealable again
  // since §14.17.5 (0.13.55): the range tool sets the round's mark, which
  // skips the step (tests/cards/range-set-skips-determine.test.ts).
  it("Courier doesn't block it, nor Cailean since §14.17.5: it is dealable", () => {
    const deck = deckOf(catalog);
    expect(deck).toBeDefined();
    expect(deck!.blocked).toEqual([]);
    expect(deck!.dealable).toBe(true);
  });

  it("NEGATIVE control: with Cailean unbuilt and his skip in other words, Cailean blocks it again", () => {
    // He is built since Bundle I wave I3, and a built card is never read, so
    // this catalogue has him unbuilt.
    const other: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === "Cailean (G2)"
          ? { ...c, status: "absent" as const, text: c.text.replace("for that round. If", "for the combat. If") }
          : c,
      ),
    };
    const deck = deckOf(other)!;
    expect(deck.blocked.map((b) => b.name)).toEqual(["Cailean (G2)"]);
    expect(deck.dealable).toBe(false);
  });

  it("NEGATIVE control: with Courier unbuilt and his look unread, Courier blocks it", () => {
    // He is built since Bundle I wave I7, and a built card is never read, so
    // this catalogue has him unbuilt.
    const unread: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === COURIER ? { ...c, status: "absent" as const, text: c.text.replace("the top card", "the top two cards") } : c,
      ),
    };
    const deck = deckOf(unread)!;
    expect(deck.blocked.map((b) => b.name)).toEqual([COURIER]);
    expect(deck.dealable).toBe(false);
  });
});
