/**
 * Any card tables, step 6: action cards that put themselves in play, by
 * hand (docs/hand-play-design.md §9.8, built 0.12.59).
 *
 * The engine plays the card's OUTSIDE: the action and its printed stealth,
 * and where the card goes on success (p. 27): on the acting minion (the
 * built `attachSelf`) or into its player's region (the built
 * `putInPlayOnSuccess`, with its counters). A line that doesn't place the
 * card resolves as a one-shot action. The rest is used by hand from play
 * (`hand:use`). The engine defs are made up, so no test changes the day a
 * real card of the same shape is built; the reader cases use the catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  expect(c.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c;
};

function def(name: string, modes: Array<Partial<HandMode>>, extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types: ["Action"],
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

const TATTOO = "Hand Tattoo";
const NETWORK = "Hand Network";
const GIFT = "Hand Gift";
const DEFS: HandCardDef[] = [
  def(TATTOO, [{ stealth: 1 }], {
    ability: "This vampire gets +1 strength.",
    staysInPlay: { tags: [], onActor: true },
  }),
  def(NETWORK, [{}], {
    unique: true,
    ability: "Lock this card to move 1 counter from it to your pool.",
    staysInPlay: { tags: [], counters: 2 },
  }),
  def(GIFT, [{ oneShot: true }, { level: "superior" }], {
    ability: "This vampire may burn this card to unlock.",
    staysInPlay: { tags: [], onActor: true },
  }),
];

function game(hand: string[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.hand = hand.map((n, i) => ({ id: `h${i}`, name: n }));
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const onV1 = (state: GameState, name: string): PermanentInPlay | undefined =>
  findMinion(state, "V1")?.attached.find((p) => p.card.name === name);
const inRegion = (state: GameState, name: string): PermanentInPlay | undefined =>
  state.seats[0]!.permanents.find((p) => p.card.name === name);
const inAshHeap = (state: GameState, name: string): boolean => (state.seats[0]!.ashHeap ?? []).some((c) => c.name === name);
const plays = (engine: VtesEngine, name: string, minion = "V1"): string[] =>
  ids(engine.decision()).filter((id) => id.startsWith(`play:${name}:`) && id.includes(`:${minion}:`));

/** Pass or Done until the card's play and its action are over: only the
 *  turn frame is left. */
function resolve(engine: VtesEngine): void {
  for (let i = 0; i < 400; i++) {
    if (engine.state.frames.every((f) => f.kind === "turn")) return;
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("the action never ended");
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals an action card that puts itself in play by its outside", () => {
  it("on the acting minion: the placement is the engine's, the rest is used by hand", () => {
    const v = handCardDef(card("Zip Line"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: [], onActor: true });
    expect("def" in v && v.def.modes.map((m) => m.stealth)).toEqual([2]);
    expect("def" in v && v.def.ability).toBe("This minion may burn this card to get +1 stealth.");
  });

  it("in the region: unique, and a rider in the text is applied by hand", () => {
    const v = handCardDef(card("SchreckNET"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: [] });
    expect("def" in v && v.def.unique).toBe(true);
    expect("def" in v && v.def.ability).not.toMatch(/Put this card/);
  });

  it("a line that doesn't place the card is a one-shot; 'locked' rides on the placement", () => {
    const v = handCardDef(card("Clotho's Gift"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: [], onActor: true, locked: true });
    expect("def" in v && v.def.modes.map((m) => [m.level, m.disciplines.join(), m.oneShot === true])).toEqual([
      ["basic", "obf", true],
      ["basic", "tem", true],
      ["superior", "tem", false],
    ]);
  });

  it("'As above' places the card as the line it repeats does; 'only one <its name>' is the built check", () => {
    const v = handCardDef(card("Black Metamorphosis"));
    expect("def" in v && v.def.modes.every((m) => m.oneShot !== true)).toBe(true);
    expect("def" in v && v.def.ability).not.toMatch(/only one/);
  });

  // Each refusal names its sentence. The first is a placement the engine
  // doesn't make; the rest were found by reading every dealt card, and are
  // refused for every reader that shares the list.
  it.each([
    ["Condemnation: Mute", /^a directed action that puts itself in play/],
    ["Illusory Resources", /^a card placed this way .*comes into play with 2 counters/],
    ["Masochism", /^a change to what a card costs .*"reduce that card's blood cost"/],
    ["Repair the Undead Flesh", /^healing is applied by the engine/],
    ["Patagia: Flaps Allowing Limited Flight", /^flight is a rule the engine applies/],
    // Vaulderie was the example until Bundle G's wave G3 built it.
    ["Ahrimane Protectorate", /^making an action or a block fail/],
    ["Resilient Mind", /^making a card have no effect/],
    ["419 Operation", /^a clause another Methuselah uses .*"Your prey can"/],
    ["Dual Form", /^a card that becomes a minion/],
    ["Masai Blood Milk", /^an effect that lasts the rest of the game/],
    // Since 0.12.94 "does not unlock" is read after `NO_TOOL` (§12.6), so
    // its burn sentence is named first; "choose not to unlock" stays refused.
    ["Anima Gathering", /^a burn at a set moment or on a condition is one the engine would have to make by itself/],
    // Its damage is read since 0.12.93 (§12.2); "unblockable" still refuses it.
    ["Sunrise Service", /^an unblockable action is one the engine would have to apply by itself/],
    ["Renewed Vigor", /^no tool takes a vampire out of torpor/],
    ["Despiral", /^a cost of X can't be paid by hand/],
  ])("NEGATIVE: %s is refused with its sentence", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v && v.refused).toMatch(why);
  });

  // Blooding was the one real card with this sentence, and F6 (0.13.24)
  // built it. No unbuilt card is left that gives its bearer "is Black
  // Hand", so the reader is given Blooding's own text as an unbuilt card:
  // the refusal is the reader's, and the status is all that changed.
  it("NEGATIVE: a trait given to the bearer is refused with its sentence (Blooding's text)", () => {
    const real = catalog.cards.find((x) => x.name === "Blooding");
    expect(real?.status).toBe("playable");
    const v = handCardDef({ ...real!, status: "absent" });
    expect("refused" in v && v.refused).toMatch(/^a trait a card gives its bearer .*"is Black Hand"/);
  });

  // Pulse of the Canaille was the one unbuilt card with this refusal, and
  // Bundle E's wave E8 built it, so its own text is read as an unbuilt card.
  it("NEGATIVE: an effect that outlasts its window is refused with its sentence (Pulse of the Canaille's text)", () => {
    const real = catalog.cards.find((x) => x.name === "Pulse of the Canaille");
    expect(real?.status).toBe("playable");
    const v = handCardDef({ ...real!, status: "absent" });
    expect("refused" in v && v.refused).toMatch(/^an effect that outlasts its window/);
  });

  it("NEGATIVE: 'any Methuselah's discard phase' is another Methuselah's phase too (found by 0.12.59)", () => {
    const v = handVampireDef(card("Masika (G1)"));
    expect("refused" in v && v.refused).toMatch(/another Methuselah's unlock, master, influence or discard phase/);
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("on the acting minion (the built attachSelf)", () => {
  // Its stealth is the one-shot action's (`actionEffects`, 0.12.35).
  it("is an action, and on success goes on the actor, not the ash heap", () => {
    const state = game([TATTOO]);
    const engine = engineFor(state);
    const [play] = plays(engine, TATTOO);
    expect(play).toBeDefined();
    engine.choose(play!);
    resolve(engine);
    expect(state.eventLog.some((e) => e.type === "ActionAnnounced")).toBe(true);
    expect(onV1(state, TATTOO)).toBeDefined();
    expect(inAshHeap(state, TATTOO)).toBe(false);
  });

  it("is used by hand from play, by its controller", () => {
    const state = game([TATTOO]);
    const engine = engineFor(state);
    engine.choose(plays(engine, TATTOO)[0]!);
    resolve(engine);
    const id = onV1(state, TATTOO)!.card.id;
    expect(ids(engine.decision())).toContain(`ability:${TATTOO}:${id}:hand`);
  });

  it("NEGATIVE: a second copy isn't offered to a vampire carrying one (the built check), and a bot is offered none", () => {
    const state = game([TATTOO]);
    findMinion(state, "V1")!.attached.push({
      card: { id: "t0", name: TATTOO },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [TATTOO],
    });
    const engine = engineFor(state);
    expect(plays(engine, TATTOO)).toEqual([]);
    const fresh = engineFor(game([TATTOO]));
    const dp = fresh.decision()!;
    const kept = botOptions(fresh.state, registryFor(fresh.state, testRegistry), dp.options);
    expect(kept.some((o) => o.id.startsWith(`play:${TATTOO}:`))).toBe(false);
  });
});

describe("in the region (the built putInPlayOnSuccess)", () => {
  it("enters with its counters, is not a location, and is used by hand from the region", () => {
    const state = game([NETWORK]);
    const engine = engineFor(state);
    engine.choose(plays(engine, NETWORK)[0]!);
    resolve(engine);
    const entry = inRegion(state, NETWORK);
    expect(entry?.counters).toBe(2);
    // `putInPlayOnSuccess` calls a card a location unless told its tags.
    expect(entry?.tags).not.toContain("location");
    expect(ids(engine.decision())).toContain(`ability:${NETWORK}:${entry!.card.id}:hand`);
  });

  it("NEGATIVE: unique, so not played while its player has one in play (p. 17)", () => {
    const state = game([NETWORK]);
    state.seats[0]!.permanents.push({
      card: { id: "n0", name: NETWORK },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: [NETWORK],
    });
    expect(plays(engineFor(state), NETWORK)).toEqual([]);
  });
});

describe("a line that doesn't place the card", () => {
  const played = (level: "basic" | "superior"): GameState => {
    const state = game([GIFT]);
    const engine = engineFor(state);
    const play = plays(engine, GIFT).find((id) => id.split(":")[2] === level);
    expect(play, `${level} offered`).toBeDefined();
    engine.choose(play!);
    resolve(engine);
    return state;
  };

  it("resolves as a one-shot: the card goes to the ash heap", () => {
    const state = played("basic");
    expect(onV1(state, GIFT)).toBeUndefined();
    expect(inAshHeap(state, GIFT)).toBe(true);
  });

  it("while the line that places it puts it on the actor", () => {
    const state = played("superior");
    expect(onV1(state, GIFT)).toBeDefined();
    expect(inAshHeap(state, GIFT)).toBe(false);
  });
});
