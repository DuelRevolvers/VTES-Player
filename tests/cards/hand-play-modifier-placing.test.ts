/**
 * Any card tables, step 6: action modifiers that stay in play, by hand
 * (docs/hand-play-design.md §9.8, built 0.12.64).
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
const DEFS: HandCardDef[] = [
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
    ["Sleep Unseen", /^a card in play that differs by version/],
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
    ["The Red Question", /^its requirement can't be checked yet/],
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
    // "Burn this card when it has no counters."
    expect("def" in handCardDef(card("Cooler"))).toBe(true);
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
