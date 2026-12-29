/**
 * Any card tables, step 6: action modifiers (built 0.12.64), reactions
 * (built 0.12.65) and combat cards (built 0.12.66) that stay in play, by
 * hand (docs/hand-play-design.md §9.8). A reaction's "this vampire" is the
 * reacting one, a combat card's the combatant: the minion that played it.
 *
 * The engine plays the card's OUTSIDE: the modifier itself, read as a
 * one-shot one is, and, on a line that places it, the built
 * `afterResolutionAttach` as it resolves: the card goes on the minion that
 * played it, the acting one (p. 12). A line that doesn't place it resolves
 * as a one-shot, and the card burns. The card in play is used by hand
 * (`hand:use`). The engine defs are made up, so no test changes the day a
 * real card of the same shape is built; the reader cases use the catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  expect(c.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c;
};
/** A catalogue card with its text replaced: a shape no printed card has. */
const reworded = (text: string): CatalogCard => ({ ...card("Under My Skin"), text });
const rewordedReaction = (text: string): CatalogCard => ({ ...card("Aversion"), text });
const rewordedCombat = (text: string): CatalogCard => ({ ...card("The Black Beast"), text });

function def(name: string, modes: Array<Partial<HandMode>>, extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types: ["Action Modifier"],
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

const SKIN = "Hand Skin";
const COG = "Hand Cog";
const VEIL = "Hand Veil";
const BEAST = "Hand Beast";
const DEFS: HandCardDef[] = [
  def(BEAST, [{ combat: { window: "beforeRange" } }], {
    types: ["Combat"],
    ability: "In combat, this vampire gets +1 strength.",
    exclusive: BEAST,
    staysInPlay: { tags: [], onActor: true },
  }),
  def(VEIL, [{ disciplines: ["dom"] }], {
    types: ["Reaction"],
    ability: "This vampire may burn this card to get +1 intercept.",
    staysInPlay: { tags: [], onActor: true },
  }),
  def(SKIN, [{ disciplines: ["dom"], oneShot: true }, { level: "superior", disciplines: ["dom"] }], {
    ability: "During any action after this one, this vampire can burn this card to get +1 stealth.",
    staysInPlay: { tags: [], onActor: true },
  }),
  def(COG, [{}], {
    ability: "This vampire gets +1 bleed.",
    exclusive: COG,
    staysInPlay: { tags: [], onActor: true },
  }),
];

function game(hand: string[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.minions[0]!.disciplines = { dom: "superior" };
  state.seats[0]!.hand = hand.map((n, i) => ({ id: `h${i}`, name: n }));
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const onV1 = (state: GameState, name: string): PermanentInPlay | undefined =>
  findMinion(state, "V1")?.attached.find((p) => p.card.name === name);
const inAshHeap = (state: GameState, name: string): boolean => (state.seats[0]!.ashHeap ?? []).some((c) => c.name === name);

/** Pass every decision until `until` holds. */
function passUntil(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 300; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    if (!dp.options.some((o) => o.id === "pass")) throw new Error(`${dp.seat} has no pass in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose("pass");
  }
  throw new Error("never reached");
}

const plays = (dp: DecisionPoint, name: string): string[] => ids(dp).filter((id) => id.startsWith(`play:${name}:`));

/** Alice bleeds with V1 and plays `name` at `level` in the action, then
 *  closes its hand window. */
function playInBleed(state: GameState, name: string, level: "basic" | "superior"): VtesEngine {
  const engine = engineFor(state);
  runTrace(engine, [["Alice", "bleed:V1"]]);
  const dp = passUntil(engine, (d) => plays(d, name).length > 0);
  const play = plays(dp, name).find((id) => id.split(":")[2] === level);
  expect(play, `${level} offered`).toBeDefined();
  engine.choose(play!);
  const w = passUntil(engine, (d) => d.options.some((o) => o.id.startsWith(`choice:${name}:`) && o.id.endsWith(":hand:done")));
  engine.choose(w.options.find((o) => o.id.endsWith(":hand:done"))!.id);
  return engine;
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals an action modifier that stays in play by its outside", () => {
  it("a line that places it goes on the acting minion; a line that doesn't is a one-shot", () => {
    const v = handCardDef(card("Under My Skin"));
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.staysInPlay).toEqual({ tags: [], onActor: true });
    expect(v.def.modes.map((m) => [m.level, m.disciplines.join(), m.oneShot === true])).toEqual([
      ["basic", "obf", true],
      ["basic", "thn", false],
      ["superior", "thn", false],
    ]);
    // The card in play is what follows the placement; the window's "+1
    // stealth" is the modifier's, as it resolves.
    expect(v.def.ability).toBe("During any action after this one, this vampire can burn this card to get +1 stealth.");
    expect(v.def.text).toBe(card("Under My Skin").text);
  });

  it("compiles each placing line to the built afterResolutionAttach, after its window", () => {
    const v = handCardDef(card("Under My Skin"));
    if (!("def" in v)) throw new Error(v.refused);
    const spec = handSpecFor(v.def);
    expect(spec.modes.map((m) => m.effects.map((e) => e.kind))).toEqual([
      ["handWindow"],
      ["handWindow", "afterResolutionAttach"],
      ["handWindow", "afterResolutionAttach"],
    ]);
  });

  it("'A vampire can have only one <its name>' is the built exclusiveKey", () => {
    const v = handCardDef(
      reworded("[thn] +1 stealth, and put this card on this vampire. This vampire gets +1 bleed. A vampire can have only one Under My Skin."),
    );
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.exclusive).toBe("Under My Skin");
    expect(v.def.ability).toBe("This vampire gets +1 bleed.");
    expect(handSpecFor(v.def).permanent?.exclusiveKey).toBe("Under My Skin");
  });

  // Each refusal names its sentence.
  it.each([
    ["Marked Path", /^a card in play that differs by version .*"As above, but for \+2 stealth\."/],
    // Sleep Unseen held this place until Bundle J's wave J4 built it.
    ["Taking the Skin: Vulture", /^a card in play that differs by version/],
    ["CrimethInc.", /^no built rule puts an action modifier in its player's region .*"Put this card in play\."/],
    ["Loup", /^no built rule puts an action modifier in its player's region/],
    ["Propaganda of the Deed", /^no built rule puts an action modifier in its player's region/],
    ["Command", /^a card placed this way .*"As above, and put this card on the ally\."/],
    ["Lobotomy", /^a card placed this way .*"Put this card on the ally/],
    ["Forger's Hammer", /^a card placed this way .*"Put this card on the weapon\."/],
    ["Permanency", /^a card placed this way .*"Put this card on the action card\."/],
    ["No Confidence", /^a card placed this way .*"Put this card on a titled non-Anarch vampire/],
    ["Safe Passage", /^a burn at a set moment .*"Burn this card during your unlock phase\."/],
    ["Enkil Cog", /^its timing can't be read yet: "Only usable after resolution of a successful bleed against your prey\."/],
    ["Succulent Vitae", /^its timing can't be read yet/],
    // Its "non-titled non-Anarch" is read since 0.13.45 (§13.12); its
    // "considered Anarch" is not.
    ["The Red Question", /^sect changes are out of scope: "considered Anarch"/],
  ])("NEGATIVE: %s is refused with its sentence", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  it.each([
    ["a penalty on its own bearer", "[thn] Put this card on this vampire. This vampire gets -1 stealth.", /^a penalty on the minion carrying it .*"This vampire gets -1 stealth"/],
    ["a burn on a condition", "[thn] Put this card on this vampire. Burn this card if this vampire is in torpor.", /^a burn at a set moment or on a condition/],
    ["another card's 'only one'", "[thn] Put this card on this vampire. A vampire can have only one skin.", /^a limit no built rule enforces/],
    ["a placement in a referendum", "Only usable during a referendum.\n[thn] Put this card on this vampire. This vampire may burn this card to get +1 vote.", /^a card played in a referendum that stays in play/],
    ["a placement on the acting minion's target", "[thn] Put this card on the target of this action.", /^a card placed this way/],
  ])("NEGATIVE: %s is refused", (_what, text, why) => {
    const v = handCardDef(reworded(text));
    expect("refused" in v && v.refused).toMatch(why);
  });

  // Found by this reader's two new refusals, in cards other readers had
  // dealt: they share PERMANENT_REFUSED, so they are refused there too.
  it.each([
    ["Banshee Ironwail", /^a penalty on the minion carrying it .*"Bearer gets -1 stealth"/],
    ["Glass Walker Pact", /^a burn at a set moment or on a condition .*"Burn this card if another Methuselah controls a werewolf\."/],
  ])("NEGATIVE (defect found by 0.12.64): %s is refused", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  it("positive control: a penalty on an opponent's minion is its player's tool to use, and a counter-out burn its move", () => {
    // "While the employer is bleeding, Camarilla vampires get -1 intercept."
    expect("def" in handCardDef(card("Priestess of Sekhmet"))).toBe(true);
    // "Burn this card when it has no counters." Bundle F wave F7a built
    // Cooler, and no unbuilt card the reader deals prints the sentence, so
    // this reads Cooler's own catalogue entry as if it were still unbuilt.
    const cooler = catalog.cards.find((x) => x.name === "Cooler");
    if (!cooler) throw new Error("no Cooler in the catalogue");
    expect("def" in handCardDef({ ...cooler, status: "absent" } as CatalogCard)).toBe(true);
  });

  it("positive control: the same shape with a bonus and a use of its own is dealt", () => {
    const v = handCardDef(reworded("[thn] +1 bleed, and put this card on this vampire. This vampire may burn this card to get +1 stealth."));
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.ability).toBe("This vampire may burn this card to get +1 stealth.");
    expect(v.def.modes.every((m) => m.oneShot !== true)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("on the minion that played it (the built afterResolutionAttach)", () => {
  it("a placing line: the card goes on the acting minion, not the ash heap, and stays after the action", () => {
    const state = game([SKIN]);
    const engine = playInBleed(state, SKIN, "superior");
    expect(onV1(state, SKIN)).toBeDefined();
    // The action ends; the card is still there.
    passUntil(engine, () => !state.frames.some((f) => f.kind === "action"));
    expect(onV1(state, SKIN)).toBeDefined();
    expect(inAshHeap(state, SKIN)).toBe(false);
  });

  it("is used by hand from that minion, by its controller only", () => {
    const state = game([SKIN]);
    const engine = playInBleed(state, SKIN, "superior");
    passUntil(engine, () => !state.frames.some((f) => f.kind === "action"));
    const entry = onV1(state, SKIN)!;
    const dp = passUntil(engine, (d) => d.seat === "Alice");
    expect(ids(dp)).toContain(`ability:${SKIN}:${entry.card.id}:hand`);
  });

  it("NEGATIVE: a line that doesn't place it is a one-shot: the card burns", () => {
    const state = game([SKIN]);
    const engine = playInBleed(state, SKIN, "basic");
    passUntil(engine, () => !state.frames.some((f) => f.kind === "action"));
    expect(onV1(state, SKIN)).toBeUndefined();
    expect(inAshHeap(state, SKIN)).toBe(true);
  });

  it("NEGATIVE: another Methuselah is never offered its use", () => {
    const state = game([SKIN]);
    const engine = playInBleed(state, SKIN, "superior");
    const id = onV1(state, SKIN)!.card.id;
    let bobAsked = 0;
    passUntil(engine, (d) => {
      if (d.seat !== "Alice") {
        bobAsked++;
        expect(ids(d)).not.toContain(`ability:${SKIN}:${id}:hand`);
      }
      return !state.frames.some((f) => f.kind === "action");
    });
    expect(bobAsked).toBeGreaterThan(0);
  });

  it("NEGATIVE: 'only one' is the built check: not offered to a vampire carrying one; and a bot is offered none", () => {
    const state = game([COG]);
    findMinion(state, "V1")!.attached.push({
      card: { id: "c0", name: COG },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [COG],
    });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let alice = 0;
    passUntil(engine, (d) => {
      if (d.seat === "Alice") alice++;
      expect(plays(d, COG)).toEqual([]);
      return !state.frames.some((f) => f.kind === "action");
    });
    expect(alice).toBeGreaterThan(0);

    // Positive control: without one, it is offered, but never to a bot.
    const fresh = engineFor(game([COG]));
    runTrace(fresh, [["Alice", "bleed:V1"]]);
    const dp = passUntil(fresh, (d) => plays(d, COG).length > 0);
    const kept = botOptions(fresh.state, registryFor(fresh.state, testRegistry), dp.options);
    expect(kept.some((o) => o.id.startsWith(`play:${COG}:`))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Reactions that stay in play (0.12.65)
// ---------------------------------------------------------------------------

describe("the reader deals a reaction that stays in play the same way", () => {
  it("'…and put this card on this vampire' is the reacting vampire, through the same attach", () => {
    const v = handCardDef(
      rewordedReaction("[cel] +1 intercept, and put this card on this vampire. This vampire may burn this card to get +1 intercept."),
    );
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.types).toEqual(["Reaction"]);
    expect(v.def.staysInPlay).toEqual({ tags: [], onActor: true });
    expect(v.def.ability).toBe("This vampire may burn this card to get +1 intercept.");
    expect(handSpecFor(v.def).modes.map((m) => m.effects.map((e) => e.kind))).toEqual([["handWindow", "afterResolutionAttach"]]);
  });

  it("NEGATIVE: 'the acting vampire' on a reaction is another Methuselah's minion, not the one playing it", () => {
    const v = handCardDef(rewordedReaction("[cel] +1 intercept, and put this card on the acting vampire. This vampire gets +1 bleed."));
    expect("refused" in v && v.refused).toMatch(/^a reaction put on the acting minion, another Methuselah's/);
  });

  // Every unbuilt reaction that stays in play, re-derived from the text:
  // none is dealt. Each refusal names its sentence.
  it.each([
    ["Aversion", /^a reaction put on the acting minion, another Methuselah's, .*"Put this card on the acting minion\."/],
    ["Extortion", /^a reaction put on the acting minion, another Methuselah's/],
    ["Sins of the Cauchemar", /^a reaction put on the acting minion, another Methuselah's, .*"Put this card on the acting vampire\."/],
    ["Undying Thirst", /^a reaction put on the acting minion, another Methuselah's/],
    ["Immaculate Vitae", /^a reaction put on the acting minion, another Methuselah's, .*"Put this card on that vampire; that vampire cannot block/],
    ["Elder Michaelis's Hold", /^a card given to another Methuselah .*"Give this card to the controller of the acting minion/],
    ["Salt of Thoth", /^a card placed this way .*"Cause an action directed at a location you control to fail and put this card on that location\."/],
    ["Eyes of the Beast", /^a burn at a set moment or on a condition .*"Burn this card during your discard phase\."/],
    ["Taking the Skin: Vulture", /^a card in play that differs by version .*"As above, and this vampire gets an optional maneuver each combat\."/],
  ])("NEGATIVE: %s is refused with its sentence", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  // Bundle E's wave E7, Bundle G's wave G4, and Bundle K's wave K6 built these,
  // so their own text is read as an unbuilt card's.
  it.each([
    ["King's Favor", /^a card placed this way .*put this card in play\."/],
    ["Cardinal Sin: Failure of Mission", /^a reaction put on the acting minion, another Methuselah's, .*"Put this card on that vampire\."/],
    ["Darksight", /^a reaction put on the acting minion, another Methuselah's, .*"As above, and if this vampire blocks, put this card on the acting minion\."/],
  ])("NEGATIVE: %s's text is refused with its sentence", (name, why) => {
    const real = catalog.cards.find((x) => x.name === name);
    expect(real?.status).toBe("playable");
    const v = handCardDef({ ...real!, status: "absent" });
    expect("refused" in v && v.refused).toMatch(why);
  });
});

describe("a reaction on the vampire that played it", () => {
  /** Alice bleeds with V1; Bob's W plays the reaction and closes its window. */
  function react(state: GameState): VtesEngine {
    state.seats[1]!.hand = [{ id: "b1", name: VEIL }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = passUntil(engine, (d) => plays(d, VEIL).length > 0);
    expect(dp.seat).toBe("Bob");
    // NEGATIVE: the acting V1 is never offered a reaction (p. 12).
    expect(plays(dp, VEIL)).toEqual([`play:${VEIL}:basic:W:b1`]);
    engine.choose(`play:${VEIL}:basic:W:b1`);
    const w = passUntil(engine, (d) => d.options.some((o) => o.id === `choice:${VEIL}:b1:hand:done`));
    engine.choose(w.options.find((o) => o.id === `choice:${VEIL}:b1:hand:done`)!.id);
    return engine;
  }
  const onW = (state: GameState): PermanentInPlay | undefined =>
    findMinion(state, "W")?.attached.find((p) => p.card.name === VEIL);

  it("goes on the reacting vampire, Bob's W, not on the acting V1, and stays after the action", () => {
    const state = game([]);
    const engine = react(state);
    expect(onW(state)).toBeDefined();
    expect(onV1(state, VEIL)).toBeUndefined();
    passUntil(engine, () => !state.frames.some((f) => f.kind === "action"));
    expect(onW(state)).toBeDefined();
    expect((state.seats[1]!.ashHeap ?? []).some((c) => c.name === VEIL)).toBe(false);
  });

  it("is used by hand by Bob, never offered to Alice", () => {
    const state = game([]);
    const engine = react(state);
    const use = `ability:${VEIL}:${onW(state)!.card.id}:hand`;
    const dp = passUntil(engine, (d) => {
      if (d.seat !== "Bob") expect(ids(d)).not.toContain(use);
      return d.seat === "Bob" && ids(d).includes(use);
    });
    expect(dp.seat).toBe("Bob");
  });
});

// ---------------------------------------------------------------------------
// Combat cards that stay in play (0.12.66)
// ---------------------------------------------------------------------------

describe("the reader deals a combat card that stays in play the same way", () => {
  it("'Put this card on this vampire' on a line that isn't a strike is the built attachInCombat self", () => {
    const v = handCardDef(
      rewordedCombat(
        "Only usable before range is determined.\nPut this card on this vampire. In combat, this vampire gets +1 strength. A vampire can have only one Black Beast.",
      ),
    );
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.staysInPlay).toEqual({ tags: [], onActor: true });
    expect(v.def.ability).toBe("In combat, this vampire gets +1 strength.");
    // "only one Black Beast" names The Black Beast: the article dropped.
    expect(v.def.exclusive).toBe("The Black Beast");
    const spec = handSpecFor(v.def);
    expect(spec.modes.map((m) => m.effects)).toEqual([
      [
        { kind: "handCombat", window: "combat.beforeRange" },
        { kind: "attachInCombat", to: "self", when: "beforeRange", tags: [] },
      ],
    ]);
    expect(spec.permanent?.exclusiveKey).toBe("The Black Beast");
  });

  it("NEGATIVE: a strike that places the card is refused; a strike line that doesn't is a one-shot", () => {
    const strike = handCardDef(rewordedCombat("Strike: hand strike, and put this card on this vampire. This vampire may burn this card to get +1 strength."));
    expect("refused" in strike && strike.refused).toMatch(/^a strike that puts its card in play can't be played by hand yet: "Strike: hand strike\."/);
    const w = handCardDef({
      ...card("Withering"),
      text: "[ani] Strike: 1R damage.\n[thn] Only usable before range is determined. Put this card on this vampire. This vampire may burn this card to get +1 strength.",
    });
    if (!("def" in w)) throw new Error(w.refused);
    expect(w.def.modes.map((m) => [m.disciplines.join(), m.combat?.strike === true, m.oneShot === true])).toEqual([
      ["ani", true, true],
      ["thn", false, false],
    ]);
  });

  // Every unbuilt combat card that stays in play, re-derived from the text:
  // none is dealt. Each refusal names its sentence.
  it.each([
    // Bonecraft and Fleshcraft left this list: Bundle E wave E5 built them.
    ["Creeping Infection", /^a combat card put on the opposing minion/],
    ["Infection", /^a combat card put on the opposing minion .*"Put this card on the opposing vampire\."/],
    ["Mercy for Seth", /^a combat card put on the opposing minion/],
    ["Morphean Blow", /^a combat card put on the opposing minion/],
    ["Putrefaction", /^a combat card put on the opposing minion/],
    ["Scorpion's Touch", /^a combat card put on the opposing minion/],
    ["Serpent's Numbing Kiss", /^a combat card put on the opposing minion .*"As above, and if the range is close, this vampire burns 1 blood to put this card on the opposing minion and lock them\."/],
    ["Tracker's Mark", /^a combat card put on the opposing minion/],
    ["Unholy Penance", /^a combat card put on the opposing minion/],
    ["Withering", /^a combat card put on the opposing minion .*"Place this card on the opposing minion\."/],
    ["Chiram's Hold", /^a card given to another Methuselah .*"Give this card to the controller of the acting minion/],
    ["Conquer the Beast", /^no built rule puts a combat card in its player's region yet: "Put this card in play with 3 counters\."/],
    // Darkness Within left this list: Bundle G wave G7 built it. Its sentence
    // is checked in the next test.
    ["Vitae Block", /^no built rule puts a combat card in its player's region yet/],
    ["Mummify", /^a card placed this way .*"This vampire unlocks and goes into torpor; put this card on the vampire\."/],
    ["Brother's Blood", /^its requirement can't be checked yet: "Requires a ready Blood Brother of the same circle as another one in combat\."/],
    ["Righteous Aura", /^its combat timing can't be read yet: "Only usable if this vampire is ready and the opposing minion is not\."/],
    ["The Black Beast", /^its combat timing can't be read yet: "Only usable before range is determined in combat with a Camarilla vampire\."/],
  ])("NEGATIVE: %s is refused with its sentence", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  it("NEGATIVE: Darkness Within's sentence is refused on a card that isn't built", () => {
    const v = handCardDef(
      rewordedCombat(
        "Only usable before range is determined.\nPut this card in play. Move 1 blood or life from the opposing minion to this card even at long range each round this combat during normal strike resolution. After combat ends, move half the blood rounded up from this card to this vampire and burn this card.",
      ),
    );
    expect("refused" in v && v.refused).toMatch(
      /^no built rule puts a combat card in its player's region yet: "Put this card in play\."/,
    );
  });
});

// ---------------------------------------------------------------------------
// The kholo titles (0.12.67): a card that moves itself
// ---------------------------------------------------------------------------

describe("a card that moves itself is refused when it isn't built", () => {
  // Bundle K's wave K7 built the four kholos, so their own cards are read as
  // unbuilt ones, under a name that no built card has.
  it.each(["Akunanse", "Guruhi", "Ishtarri", "Osebo"])("NEGATIVE: the text of %s Kholo is refused with its moving sentence", (clan) => {
    const built = catalog.cards.find((x) => x.name === `${clan} Kholo`)!;
    expect(built.types).toEqual(["Action Modifier", "Reaction"]);
    const v = handCardDef({ ...built, name: `Hand ${clan}`, status: "absent" });
    expect("refused" in v && v.refused).toBe(
      `a card that moves itself to another vampire has no built rule yet: "Whenever this vampire is not a ready Laibon ${clan} or there is an older ready untitled Laibon ${clan}, move this card to (one of) the oldest ready untitled Laibon ${clan} (if any)."`,
    );
  });

  it("positive control: The Eldest Are Kholo, a one-shot vote bonus that names the title, isn't refused for it", () => {
    const v = handCardDef(card("The Eldest Are Kholo"));
    expect("refused" in v ? v.refused : "").not.toMatch(/moves itself/);
  });
});

describe("a combat card on the combatant that played it (the built attachInCombat self)", () => {
  const inCombat = (state: GameState): boolean => state.frames.some((f) => f.kind === "combat");
  /** Pass, a hand strike, end the press or Done, until `until` holds. */
  function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
    for (let i = 0; i < 400; i++) {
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
  /** Alice bleeds with V1, W blocks: the combat, up to Alice's first
   *  decision in it. */
  function toCombat(state: GameState): { engine: VtesEngine; dp: DecisionPoint } {
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    const dp = walk(engine, (d) => inCombat(state) && d.seat === "Alice");
    return { engine, dp };
  }

  it("goes on V1 before range, answering to Alice, and stays after the combat", () => {
    const state = game([BEAST]);
    const { engine, dp } = toCombat(state);
    expect(plays(dp, BEAST)).toEqual([`play:${BEAST}:basic:V1:h0`]);
    engine.choose(`play:${BEAST}:basic:V1:h0`);
    const w = walk(engine, (d) => d.options.some((o) => o.id === `choice:${BEAST}:h0:hand:done`));
    expect(w.seat).toBe("Alice");
    const entry = onV1(state, BEAST);
    expect(entry).toBeDefined();
    expect(entry!.controller ?? "Alice").toBe("Alice");
    // NEGATIVE: not on the opposing W.
    expect(findMinion(state, "W")!.attached.some((p) => p.card.name === BEAST)).toBe(false);
    engine.choose(`choice:${BEAST}:h0:hand:done`);
    walk(engine, () => !inCombat(state));
    expect(onV1(state, BEAST)).toBeDefined();
    expect(inAshHeap(state, BEAST)).toBe(false);
  });

  it("NEGATIVE: 'only one' is the built check: a vampire carrying one isn't offered another; a bot is offered none", () => {
    const state = game([BEAST]);
    findMinion(state, "V1")!.attached.push({
      card: { id: "c0", name: BEAST },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [BEAST],
    });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    walk(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    let alice = 0;
    walk(engine, (d) => {
      if (inCombat(state) && d.seat === "Alice") alice++;
      expect(plays(d, BEAST)).toEqual([]);
      return !inCombat(state) && alice > 0;
    });
    expect(alice).toBeGreaterThan(0);

    // Positive control: without one it is offered, but never to a bot.
    const fresh = game([BEAST]);
    const { engine: e2, dp } = toCombat(fresh);
    expect(plays(dp, BEAST).length).toBe(1);
    const kept = botOptions(e2.state, registryFor(e2.state, testRegistry), dp.options);
    expect(kept.some((o) => o.id.startsWith(`play:${BEAST}:`))).toBe(false);
  });
});
