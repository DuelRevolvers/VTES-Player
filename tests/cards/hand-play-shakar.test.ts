/**
 * Any card tables, §14.5 Tool D: Shakar
 * (docs/hand-play-design.md §14.5, §14.14, built 0.13.50).
 *
 * Shakar: "Put this card on a Black Hand vampire. This Black Hand vampire
 * can enter combat with any younger non-Black Hand vampire as a Ⓓ action. A
 * vampire can have only one Shakar."
 *
 * Nothing of it is applied by hand. The placement is the built master
 * `attach` with its qualifier (Dominion's: any Methuselah's Black Hand
 * vampire, in torpor too); the rush is the built `rushGrant` from the
 * bearer, whose target terms `rushTargetOk` asks as the action is offered
 * and again at resolution [LSJ 20070411]; "only one Shakar" is the built
 * `exclusiveKey`. "Younger" is a smaller capacity (p. 5). Every case has its
 * negative space.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import registryFile from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { PreconDeck } from "../../src/cards/types.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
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
/** Shakar with another text: the reader's own sentences under test. */
const variant = (text: string): CatalogCard => ({ ...card(SHAKAR), text });

const SHAKAR = "Shakar";
const RUSH = "This Black Hand vampire can enter combat with any younger non-Black Hand vampire as a Ⓓ action.";

const minion = (state: GameState, id: string): MinionState => {
  const m = findMinion(state, id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
};
/** The Black Hand trait: the `blackHand` tag the vampire's own crypt entry
 *  carries (Mosfair). */
function makeBlackHand(m: MinionState): void {
  m.attached.push({ card: { id: m.id, name: m.name }, locked: false, usedThisPhase: false, statics: {}, tags: ["blackHand"] });
}
/** Shakar in play on `m`, as the built master path leaves it. */
function shakarOn(m: MinionState, id: string, controller: string): PermanentInPlay {
  const p: PermanentInPlay = { card: { id, name: SHAKAR }, locked: false, usedThisPhase: false, statics: {}, tags: [SHAKAR], controller };
  m.attached.push(p);
  return p;
}
function table(): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: { [SHAKAR]: defOf(card(SHAKAR)) } };
  return state;
}
function masterPhase(state: GameState): GameState {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = 1;
  return state;
}

/** Shakar is built since Bundle I wave I2; here it stays the hand card. */
const BASE = registryWithout(SHAKAR);
const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, BASE));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const plays = (dp: DecisionPoint | null): string[] => ids(dp).filter((id) => id.startsWith(`play:${SHAKAR}:`));
const rushes = (dp: DecisionPoint | null, card = "sk"): string[] =>
  ids(dp).filter((id) => id.startsWith(`act:${SHAKAR}:${card}:rush:`));
const combats = (state: GameState) => state.eventLog.flatMap((e) => (e.type === "CombatBegan" ? [e] : []));
const resolved = (state: GameState): boolean[] =>
  state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []));

/** Pass, or Done, until `until` holds. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint | null {
  for (let i = 0; i < 300; i++) {
    const dp = engine.decision();
    if (!dp) return null;
    if (until(dp)) return dp;
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}
/** Pass until the action under way has left the stack. */
function finishAction(engine: VtesEngine): void {
  walk(engine, () => !engine.state.frames.some((f) => f.kind === "action") || combats(engine.state).length > 0);
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader: Shakar", () => {
  it("is dealt with every sentence read and nothing left to apply by hand", () => {
    const d = defOf(card(SHAKAR));
    expect(d.staysInPlay).toEqual({ tags: [], attach: { scope: "any", kind: "vampire", blackHand: true } });
    // "This BLACK HAND vampire": the bearer is asked again (§14.16).
    expect(d.bearerRush).toEqual({ blackHand: true, targets: "vampire", youngerOnly: true, notBlackHand: true });
    expect(d.exclusive).toBe(SHAKAR);
    expect(d.ability).toBeUndefined();
    expect(d.action).toBeUndefined();
    expect(d.poolCost).toBe(1);
  });

  it("compiles to the built master attach, rushGrant and exclusive key", () => {
    const spec = handSpecFor(defOf(card(SHAKAR)));
    expect(spec.cardType).toBe("master");
    expect(spec.permanent?.attach).toEqual({ scope: "any", kind: "vampire", blackHand: true });
    expect(spec.permanent?.exclusiveKey).toBe(SHAKAR);
    expect(spec.permanent?.rushGrant).toEqual({
      who: { scope: "bearer", blackHand: true },
      target: { scope: "any", kind: "vampire", youngerOnly: true, notBlackHand: true },
    });
  });

  it("NEGATIVE: a bearer qualifier other than Black Hand has no term to ask, so it is refused (§14.16)", () => {
    expect(
      why(variant(`Master.\nPut this card on a Sabbat vampire you control. This Sabbat vampire can enter combat with any younger vampire as a Ⓓ action.`)),
    ).toMatch(/^its rush's acting vampire can't be checked yet: "This Sabbat vampire/);
    // Positive control: "This vampire" names the bearer and asks nothing more.
    expect(
      defOf(variant(`Master.\nPut this card on a Sabbat vampire you control. This vampire can enter combat with any younger vampire as a Ⓓ action.`))
        .bearerRush,
    ).toEqual({ targets: "vampire", youngerOnly: true });
  });

  it.each([
    ["Put this card on a Toreador you control.", { scope: "own", kind: "vampire", clan: "Toreador" }],
    ["Put this card on a Sabbat vampire you control.", { scope: "own", kind: "vampire", sect: "sabbat" }],
    ["Put this card on an Anarch you control.", { scope: "own", kind: "vampire", sect: "anarch" }],
    ["Put this card on a ready Black Hand vampire you control.", { scope: "own", kind: "vampire", blackHand: true, readyOnly: true }],
    ["Put this card on a Gangrel or Gangrel antitribu you control.", { scope: "own", kind: "vampire", clans: ["Gangrel", "Gangrel antitribu"] }],
    // The registry's clan name, not the card's (CLAUDE.md).
    ["Put this card on an Assamite you control.", { scope: "own", kind: "vampire", clan: "Banu Haqim" }],
    ["Put this card on a Ventrue with capacity 8 or more.", { scope: "any", kind: "vampire", clan: "Ventrue", minCapacity: 8 }],
    ["Put this card on a vampire with capacity above 6.", { scope: "any", kind: "vampire", minCapacity: 7 }],
  ])("a qualified placement is the built attach filter: %s", (sentence, attach) => {
    expect(defOf(variant(`Master.\n${sentence}`)).staysInPlay).toEqual({ tags: [], attach });
  });

  it.each([
    // A qualifier about what the vampire did, or when.
    ["Legendary Vampire", /^a placement that depends on what the vampire did, or when, .*who entered your ready region/],
    ["The Treatment", /^a placement that depends on what the vampire did, or when, .*has successfully bled you/],
    ["Paragon", /^a placement that depends on what the vampire did, or when, /],
    // A title, a negation, a trait or a bound the built attach has no filter for.
    ["Galaric's Legacy", /^a placement target the engine doesn't check .*non-titled, non-Anarch vampire/],
    ["Infamous Warlock", /^a placement target the engine doesn't check .*Tremere antitribu with a title/],
    ["Maleficia", /^a placement target the engine doesn't check .*an infernal vampire/],
    ["The Damned", /^a placement target the engine doesn't check .*capacity below 5/],
    ["Oath of Loyalty", /^a placement target the engine doesn't check .*controlled by another Methuselah/],
  ])("NEGATIVE: %s keeps a refusal at its placement, by reason", (name, reason) => {
    expect(why(card(name))).toMatch(reason);
  });

  it.each([
    ["an ally", "Put this card on a Black Hand ally.", /^a placement target the engine doesn't check /],
    ["a time qualifier", "Put this card on a Black Hand vampire who entered play this turn.", /^a placement that depends on what the vampire did, or when, /],
  ])("NEGATIVE: Shakar's text on %s is refused at its placement", (_what, placement, reason) => {
    expect(why(variant(`Master.\n${placement} ${RUSH} A vampire can have only one Shakar.`))).toMatch(reason);
  });

  it.each([
    // A rush the reader can't turn into the filter keeps the refusal a card
    // in play had for it before (the one-shot reader's is "a card that starts
    // a combat is played by hand only as a plain rush").
    ["an older target", "This Black Hand vampire can enter combat with any older non-Black Hand vampire as a Ⓓ action.", /^its enter combat action is played as a plain action by hand, so its kind can.t be kept yet/],
    ["a locked minion", "This Black Hand vampire can enter combat with a locked minion as a Ⓓ action.", /^its enter combat action is played as a plain action by hand, so its kind can.t be kept yet/],
    ["a stealth rush", "This Black Hand vampire can enter combat with any younger non-Black Hand vampire as a +1 stealth Ⓓ action.", /^its enter combat action is played as a plain action by hand, so its kind can.t be kept yet/],
    ["a younger minion", "This Black Hand vampire can enter combat with any younger minion as a Ⓓ action.", /^its rush target can't be checked yet/],
  ])("NEGATIVE: a granted rush with %s is refused", (_what, rush, reason) => {
    expect(why(variant(`Master.\nPut this card on a Black Hand vampire you control. ${rush}`))).toMatch(reason);
  });

  it("NEGATIVE: the rush must be the bearer's own, on a vampire", () => {
    // Its subject names another kind of vampire than the one it is on.
    expect(why(variant(`Master.\nPut this card on a Toreador you control. ${RUSH}`))).toMatch(
      /^a rush granted to a minion other than the vampire this card is on /,
    );
    // On a minion, which may be an ally.
    expect(why(variant(`Master.\nPut this card on a minion you control. This vampire can enter combat with any younger vampire as a Ⓓ action.`))).toMatch(
      /^a rush granted to a minion other than the vampire this card is on /,
    );
    // The same sentence on a vampire is read.
    expect(defOf(variant(`Master.\nPut this card on a vampire you control. This vampire can enter combat with any younger vampire as a Ⓓ action.`)).bearerRush).toEqual({
      targets: "vampire",
      youngerOnly: true,
    });
  });

  it("NEGATIVE: on another Methuselah's vampire, a card with text used by hand is still refused", () => {
    // Society of Leopold's burn would be its player's to apply.
    expect(why(card("Society of Leopold"))).toMatch(/^a master put on another Methuselah's minion/);
    // Shakar's text with one clause left for the hand.
    expect(why(variant(`Master.\nPut this card on a Black Hand vampire. ${RUSH} This vampire gets +1 bleed.`))).toMatch(
      /^a master put on another Methuselah's minion/,
    );
  });

  // Two of §14.5's have been built since: Vicissitude Poisoning, whose refusal
  // Tragic Love Affair has too, and Talons of the Dead, whose refusal
  // Failsafe has too.
  it("the masters §14.5 names keep a refusal past their placement (none is dealt)", () => {
    expect(why(card("Galaric's Legacy"))).toMatch(/^a placement target the engine doesn't check /);
    expect(why(card("Blooding by the Code"))).toMatch(/^a Discipline grant can't be played by hand: "level of Valeren"/);
    expect(why(card("Houngan"))).toMatch(/^a master placed this way .*Any other Samedi may move this card/);
    expect(why(card("Failsafe"))).toMatch(/^spending a master phase action from a card in play has no tool yet/);
    expect(why(card("Tragic Love Affair"))).toMatch(/^a master put on another Methuselah's minion/);
  });

  it("Ishtarri Warlord is dealt: its placement is the engine's, its clause its player's", () => {
    const d = defOf(card("Ishtarri Warlord"));
    expect(d.staysInPlay).toEqual({ tags: [], attach: { scope: "own", kind: "vampire", clan: "Ishtarri" } });
    expect(d.exclusive).toBe("Ishtarri Warlord");
    expect(d.ability).toBe("This Ishtarri gets an optional maneuver or press each combat.");
  });
});

// ---------------------------------------------------------------------------
// The placement
// ---------------------------------------------------------------------------

describe("Shakar goes only on a Black Hand vampire", () => {
  /** Alice's V1 and Bob's W (in torpor) are Black Hand; Bob's M and Carol's
   *  N aren't; Carol's ally CA carries the tag but isn't a vampire. */
  function placing(): GameState {
    const state = masterPhase(table());
    makeBlackHand(minion(state, "V1"));
    makeBlackHand(minion(state, "W"));
    minion(state, "W").inTorpor = true;
    const ca = makeAlly("CA", "Carol", 2);
    makeBlackHand(ca);
    state.seats[2]!.minions.push(ca);
    state.seats[0]!.hand.push({ id: "sk", name: SHAKAR });
    return state;
  }

  it("any Methuselah's Black Hand vampire, in torpor too, and no other minion (NEGATIVE)", () => {
    const engine = engineFor(placing());
    const dp = walk(engine, (d) => d.seat === "Alice" && plays(d).length > 0);
    const offered = plays(dp);
    expect(offered.some((id) => id.includes(":V1:"))).toBe(true);
    expect(offered.some((id) => id.includes(":W:"))).toBe(true);
    for (const not of ["M", "N", "CA"]) expect(offered.some((id) => id.includes(`:${not}:`)), not).toBe(false);
  });

  it("on another Methuselah's vampire it stays its player's card (p. 16)", () => {
    const engine = engineFor(placing());
    const dp = walk(engine, (d) => d.seat === "Alice" && plays(d).length > 0);
    engine.choose(plays(dp).find((id) => id.includes(":W:"))!);
    walk(engine, () => minion(engine.state, "W").attached.some((p) => p.card.id === "sk"));
    const p = minion(engine.state, "W").attached.find((x) => x.card.id === "sk")!;
    expect(p.controller).toBe("Alice");
    expect(p.tags).toContain(SHAKAR);
    expect(engine.state.seats[0]!.pool).toBe(9);
  });

  it("NEGATIVE: a vampire can have only one Shakar", () => {
    const state = placing();
    shakarOn(minion(state, "V1"), "sk0", "Alice");
    const engine = engineFor(state);
    const dp = walk(engine, (d) => d.seat === "Alice" && d.window === "turn.master");
    const offered = plays(dp);
    expect(offered.some((id) => id.includes(":W:"))).toBe(true);
    expect(offered.some((id) => id.includes(":V1:"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The granted rush
// ---------------------------------------------------------------------------

describe("the rush Shakar grants", () => {
  /**
   * Alice's V1 (capacity 6, Black Hand) carries Shakar. Younger non-Black
   * Hand vampires: Bob's W (4) and Alice's own V2 (3). Not targets: Bob's M
   * (6, the same age), Carol's N (8, older), Carol's NB (3, Black Hand),
   * Carol's NT (3, in torpor), Carol's ally CA, and V1 itself.
   */
  function rushing(): GameState {
    const state = table();
    const v1 = minion(state, "V1");
    Object.assign(v1, { capacity: 6, blood: 3 });
    makeBlackHand(v1);
    shakarOn(v1, "sk", "Alice");
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { capacity: 3 }));
    Object.assign(minion(state, "W"), { capacity: 4 });
    Object.assign(minion(state, "M"), { capacity: 6 });
    Object.assign(minion(state, "N"), { capacity: 8 });
    const nb = makeMinion("NB", "Carol", { capacity: 3 });
    makeBlackHand(nb);
    state.seats[2]!.minions.push(nb, makeMinion("NT", "Carol", { capacity: 3, inTorpor: true }), makeAlly("CA", "Carol", 1));
    return state;
  }

  it("is offered to the bearer against a younger non-Black Hand vampire only (NEGATIVE space)", () => {
    const dp = engineFor(rushing()).decision();
    expect(dp?.seat).toBe("Alice");
    expect(rushes(dp).sort()).toEqual([`act:${SHAKAR}:sk:rush:V1:V2`, `act:${SHAKAR}:sk:rush:V1:W`]);
    // Never the same age, older, Black Hand, in torpor, an ally, or itself.
    for (const not of ["M", "N", "NB", "NT", "CA", "V1"]) {
      expect(rushes(dp).some((id) => id.endsWith(`:${not}`)), not).toBe(false);
    }
    // Only the vampire Shakar is on: V2 is not offered it.
    expect(ids(dp).some((id) => id.includes(":rush:V2:"))).toBe(false);
    // Nothing of it is applied by hand, so it opens no window from play.
    expect(ids(dp).some((id) => id.startsWith(`ability:${SHAKAR}:`))).toBe(false);
  });

  it("positive control: the rush starts a combat with the target", () => {
    const engine = engineFor(rushing());
    engine.choose(`act:${SHAKAR}:sk:rush:V1:W`);
    expect(engine.state.frames.some((f) => f.kind === "action" && f.acting === "V1" && f.targetMinion === "W")).toBe(true);
    finishAction(engine);
    expect(combats(engine.state)).toEqual([{ type: "CombatBegan", acting: "V1", opposing: "W" }]);
  });

  it("fizzles if the target becomes Black Hand before it resolves [LSJ 20070411]", () => {
    const engine = engineFor(rushing());
    engine.choose(`act:${SHAKAR}:sk:rush:V1:W`);
    makeBlackHand(minion(engine.state, "W"));
    finishAction(engine);
    expect(combats(engine.state)).toEqual([]);
    expect(resolved(engine.state)).toEqual([true]);
  });

  it("fizzles if the target is no longer younger when it resolves", () => {
    const engine = engineFor(rushing());
    engine.choose(`act:${SHAKAR}:sk:rush:V1:W`);
    minion(engine.state, "W").capacity = 6;
    finishAction(engine);
    expect(combats(engine.state)).toEqual([]);
    expect(resolved(engine.state)).toEqual([true]);
  });

  it("NEGATIVE: gone once Shakar leaves the vampire, and fizzles if it leaves mid-action", () => {
    const off = rushing();
    const v1 = minion(off, "V1");
    v1.attached = v1.attached.filter((p) => p.card.id !== "sk");
    expect(rushes(engineFor(off).decision())).toEqual([]);

    const engine = engineFor(rushing());
    engine.choose(`act:${SHAKAR}:sk:rush:V1:W`);
    const bearer = minion(engine.state, "V1");
    bearer.attached = bearer.attached.filter((p) => p.card.id !== "sk");
    finishAction(engine);
    expect(combats(engine.state)).toEqual([]);
  });

  it("needs its bearer to still be Black Hand when it is offered [LSJ 2008] (§14.16)", () => {
    // Positive: V1 is Black Hand, and is offered the rush.
    expect(rushes(engineFor(rushing()).decision()).length).toBeGreaterThan(0);
    // V1 stops being Black Hand (the card that made it so left play) while
    // Shakar stays on it: no rush by Shakar is offered to anyone.
    const lapsed = rushing();
    const v1 = minion(lapsed, "V1");
    v1.attached = v1.attached.filter((p) => !(p.card.id === "V1" && p.tags.includes("blackHand")));
    expect(v1.attached.some((p) => p.card.id === "sk")).toBe(true);
    const dp = engineFor(lapsed).decision();
    expect(dp?.seat).toBe("Alice");
    expect(ids(dp).some((id) => id.startsWith(`act:${SHAKAR}:sk:rush:`))).toBe(false);
    // The rest of Alice's options are still there: her bleed with V1.
    expect(ids(dp)).toContain("bleed:V1");
  });

  it("on another Methuselah's vampire, the rush is that vampire's controller's", () => {
    // Alice's Shakar on Bob's Black Hand W, in Bob's turn.
    const state = rushing();
    const v1 = minion(state, "V1");
    v1.attached = v1.attached.filter((p) => p.card.id !== "sk");
    const w = minion(state, "W");
    Object.assign(w, { capacity: 7 });
    makeBlackHand(w);
    shakarOn(w, "sk", "Alice");
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn frame");
    tf.seat = "Bob";
    const dp = engineFor(state).decision();
    expect(dp?.seat).toBe("Bob");
    // Younger non-Black Hand vampires: M (6), V2 (3); V1 (6) is Black Hand.
    expect(rushes(dp).sort()).toEqual([`act:${SHAKAR}:sk:rush:W:M`, `act:${SHAKAR}:sk:rush:W:V2`]);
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
  // refused Cailean, and dealable again since §14.17.5 (0.13.55) carries
  // his set-the-range out (tests/cards/range-set-skips-determine.test.ts).
  it("is not blocked by Shakar, or by anything: dealable again since §14.17.5", () => {
    const deck = deckOf(catalog);
    expect(deck).toBeDefined();
    expect(deck!.blocked).toEqual([]);
    expect(deck!.dealable).toBe(true);
  });

  it("NEGATIVE control: with Shakar unbuilt and its rush unread, Shakar blocks it again", () => {
    // Shakar is built since Bundle I wave I2, and a built card is never
    // read, so this catalogue has it unbuilt.
    const unread: CatalogFile = {
      ...catalog,
      cards: catalog.cards.map((c) =>
        c.name === SHAKAR ? { ...c, status: "absent" as const, text: c.text.replace(" any younger ", " any older ") } : c),
    };
    const deck = deckOf(unread)!;
    expect(deck.blocked.map((b) => b.name)).toEqual([SHAKAR]);
    expect(deck.dealable).toBe(false);
  });
});
