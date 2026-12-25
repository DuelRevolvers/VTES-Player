/**
 * The merge of a vampire played by hand (p. 37, docs/hand-play-merge-design.md).
 *
 * The rule itself is in `tests/engine/merge.test.ts`. This file is about
 * what a hand-played vampire's two cards do after it: whose text is offered,
 * to whom, and when. The defs are made up, so no test changes the day a real
 * vampire of the same shape is built. What the reader makes of the real
 * cards is in `tests/cards/hand-play-merge-reader.test.ts`.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type {
  CardHandler,
  DecisionPoint,
  GameState,
  HandVampireDef,
  HandlerRegistry,
  MinionState,
  ReferendumFrame,
  Sect,
  TurnPhase,
  VampireTitle,
} from "../../src/engine/index.ts";
import { VtesEngine, effectiveTitle, findMinion, handSizeOf, minionTags, redactFor, vampireVotes } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import type { DeckList, GameSetup } from "../../src/ui/decks.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { freshEngine } from "../../src/ui/history.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const BASE = "Test Elder (G2)";
const ADV = "Test Elder (G2 ADV)";

function vdef(name: string, extra: Partial<HandVampireDef> = {}): HandVampireDef {
  return {
    id: name === ADV ? 999002 : 999001,
    name,
    clan: "Brujah",
    capacity: name === ADV ? 6 : 5,
    group: 2,
    disciplines: { pot: "basic" },
    sect: "camarilla",
    title: null,
    text: "",
    ...extra,
  };
}

/** A BUILT advanced card, which no real pair has with a hand-played base. */
const BUILT_ADV: HandlerRegistry = {
  [ADV]: {
    name: ADV,
    bloodCost: 0,
    poolCost: 0,
    isCryptCard: true,
    options: () => [],
    resolve: () => undefined,
    cryptEntry: () => ({ statics: {}, tags: [] }),
    merged: {},
  } as CardHandler,
};

/** A crypt card as the deal makes it, with its own entry. */
function crypt(registry: HandlerRegistry, def: HandVampireDef, id: string, seat: string, over: Partial<MinionState> = {}): MinionState {
  const entry = registry[def.name]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${def.name}`);
  return makeMinion(id, seat, {
    name: def.name,
    owner: seat,
    clan: def.clan,
    capacity: def.capacity,
    disciplines: { ...def.disciplines },
    sect: def.sect,
    title: def.title,
    ...(def.titleCity !== undefined ? { titleCity: def.titleCity } : {}),
    attached: [
      {
        card: { id, name: def.name },
        controller: seat,
        owner: seat,
        locked: false,
        usedThisPhase: false,
        statics: entry.statics,
        tags: entry.tags,
      },
    ],
    ...over,
  });
}

interface Table {
  state: GameState;
  registry: HandlerRegistry;
  engine: VtesEngine;
}

/** Alice's influence phase, with `first` in play as "a" and `second` in her
 *  uncontrolled region as "b". `built` are handlers for cards with no def. */
function pair(first: HandVampireDef, second: HandVampireDef, over: { a?: Partial<MinionState>; built?: HandlerRegistry } = {}): Table {
  const state = threeSeatGame();
  const vampires: Record<string, HandVampireDef> = {};
  for (const d of [first, second]) if (!over.built?.[d.name]) vampires[String(d.id)] = d;
  state.handPlay = { cards: {}, vampires };
  const registry = registryFor(state, { ...testRegistry, ...over.built });
  const alice = state.seats[0]!;
  alice.hand = [];
  alice.minions = [crypt(registry, first, "a", "Alice", { blood: 4, ...over.a })];
  alice.uncontrolled = [{ card: crypt(registry, second, "b", "Alice", { blood: 0 }), counters: 0 }];
  return at({ state, registry }, "influence");
}

/** The same table, at the start of a phase of `seat`'s turn. */
function at({ state, registry }: Pick<Table, "state" | "registry">, phase: TurnPhase, seat = "Alice"): Table {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  state.frames = [
    {
      ...tf,
      seat,
      phase,
      turnNumber: tf.turnNumber + 3,
      transfersLeft: phase === "influence" ? 4 : 0,
      unlockDone: phase !== "unlock",
      edgeDone: phase !== "unlock",
      unlockAbilitiesDone: phase !== "unlock",
      unlockOthersDone: [],
    },
  ];
  return { state, registry, engine: new VtesEngine(state, registry) };
}

/** `pair`, merged. The vampire is "a". */
function merge(...args: Parameters<typeof pair>): Table {
  const t = pair(...args);
  t.engine.choose("inf:merge:b");
  if (!vampire(t.state).merged) throw new Error("not merged");
  return t;
}

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);
const vampire = (state: GameState): MinionState => {
  const m = findMinion(state, "a");
  if (!m) throw new Error("no vampire a");
  return m;
};
const use = (name: string, id: string): string => `ability:${name}:${id}:hand`;

/** Pass (or close a hand window) until `until` holds. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 200; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

// ---------------------------------------------------------------------------
// The base card joins an advanced card in play
// ---------------------------------------------------------------------------

describe("a hand-played base card that joins an advanced card in play keeps its hand tools (p. 37)", () => {
  const joined = (extra: Partial<HandVampireDef>, a: Partial<MinionState> = {}): Table =>
    merge(vdef(ADV), vdef(BASE, extra), { built: BUILT_ADV, a });

  it("its ability is offered once in a window, and its window reaches the merged vampire", () => {
    const { engine } = at(joined({ ability: "Once each turn, gain 1 pool." }), "minion");
    const option = engine.decision()!.options.find((o) => o.id === use(BASE, "b"));
    expect(option).toMatchObject({ source: "b", label: `${ADV}: use its base card's ability by hand` });
    engine.choose(use(BASE, "b"));
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    // Its own entry's window, with the vampire as the one acting.
    expect(ids(dp)).toContain(`choice:${BASE}:b:hand:pool:Alice:+1`);
    const frame = engine.state.frames.find((f) => f.kind === "choice");
    expect(frame?.kind === "choice" && frame.params["actor"]).toBe("a");
    engine.choose(`choice:${BASE}:b:hand:done`);
    expect(ids(engine.decision())).not.toContain(use(BASE, "b"));
  });

  it("its printed action is taken by the merged vampire", () => {
    const { engine } = at(joined({ ability: "Gain 1 pool as an action.", action: { directed: false } }), "minion");
    const action = `act:${BASE}:b:hand:a`;
    expect(engine.decision()!.options.find((o) => o.id === action)?.label).toBe(`${ADV}: take its base card's action by hand`);
    engine.choose(action);
    const af = engine.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.acting).toBe("a");
    expect(walk(engine, (dp) => ids(dp).includes(`choice:${BASE}:b:hand:done`)).seat).toBe("Alice");
  });

  it("its move out of torpor moves the merged vampire, and burns that vampire's blood", () => {
    const { state, engine } = at(joined({ torporToReady: true }, { inTorpor: true }), "unlock");
    const move = `ability:${BASE}:b:ready`;
    expect(ids(engine.decision())).toContain(move);
    engine.choose(move);
    expect(vampire(state)).toMatchObject({ inTorpor: false, blood: 3 });
    expect(ids(engine.decision())).not.toContain(move);
  });

  it("NEGATIVE: no move while the merged vampire is ready, or has no blood", () => {
    for (const a of [{ inTorpor: false }, { inTorpor: true, blood: 0 }]) {
      const { engine } = at(joined({ torporToReady: true }, a), "unlock");
      expect(ids(engine.decision())).not.toContain(`ability:${BASE}:b:ready`);
    }
  });

  it("its enters-combat window opens when the merged vampire enters combat", () => {
    const { engine } = at(
      joined({ ability: "you may draw 1 card.", entersCombat: true, rush: { targets: "minion", othersOnly: true } }),
      "minion",
    );
    engine.choose(`act:${BASE}:b:W`);
    const dp = walk(engine, (d) => ids(d).includes(`choice:${BASE}:b:hand:done`));
    expect(dp.seat).toBe("Alice");
    expect(engine.state.frames.some((f) => f.kind === "combat")).toBe(true);
  });

  it("NEGATIVE: an unmerged vampire's labels are what they were", () => {
    const { engine } = at(pair(vdef(BASE, { ability: "Gain 1 pool." }), vdef(ADV), { built: BUILT_ADV }), "minion");
    expect(engine.decision()!.options.find((o) => o.id === use(BASE, "a"))?.label).toBe(`${BASE}: use its ability by hand`);
  });
});

// ---------------------------------------------------------------------------
// Who can merge
// ---------------------------------------------------------------------------

describe("who can merge", () => {
  const offered = (...args: Parameters<typeof pair>): boolean => ids(pair(...args).engine.decision()).includes("inf:merge:b");

  it("two hand-played versions, in both directions, for 4 transfers and 1 pool", () => {
    expect(offered(vdef(BASE), vdef(ADV, { merged: {} }))).toBe(true);
    expect(offered(vdef(ADV, { merged: {} }), vdef(BASE))).toBe(true);
    const { state } = merge(vdef(BASE), vdef(ADV, { merged: {} }));
    expect(state.seats[0]!.pool).toBe(9);
  });

  it("a hand-played advanced card with a built base card", () => {
    const base = { ...BUILT_ADV[ADV]!, name: BASE };
    delete base.merged;
    expect(offered(vdef(BASE), vdef(ADV, { merged: {} }), { built: { [BASE]: base } })).toBe(true);
    expect(offered(vdef(ADV, { merged: {} }), vdef(BASE), { built: { [BASE]: base } })).toBe(true);
  });

  it("NEGATIVE: not a card whose merge is refused, or that has no reading, and it's a plain vampire", () => {
    for (const extra of [{ mergeRefused: "it has no tool" }, {}]) {
      const adv = vdef(ADV, { ability: "Gain 1 pool.", ...extra });
      expect(offered(vdef(BASE), adv)).toBe(false);
      expect(offered(adv, vdef(BASE))).toBe(false);
      expect(ids(at(pair(adv, vdef(BASE)), "minion").engine.decision())).toContain(use(ADV, "a"));
    }
  });

  it("a game saved before the merge existed, with defs that say nothing, replays the same way", () => {
    // The same start twice: once with an old def and once with a new one.
    const play = (merged: boolean): { options: string[]; log: string[] } => {
      const adv = vdef(ADV, { ability: "Gain 1 pool.", ...(merged ? { merged: {} } : {}) });
      const { state, engine } = pair(vdef(BASE), adv);
      const options: string[] = [];
      for (const answer of ["inf:add:b", "pass"]) {
        options.push(...ids(engine.decision()));
        engine.choose(answer);
      }
      return { options, log: state.eventLog.map((e) => JSON.stringify(e)) };
    };
    const [old, now] = [play(false), play(true)];
    expect(old.options.filter((o) => o.startsWith("inf:merge"))).toEqual([]);
    expect(now.options.filter((o) => !o.startsWith("inf:merge"))).toEqual(old.options);
    expect(now.log).toEqual(old.log);
  });
});

// ---------------------------------------------------------------------------
// The [MERGED] text
// ---------------------------------------------------------------------------

describe("the [MERGED] text is the advanced card's, and only while merged", () => {
  const MERGED = { ability: "+1 bleed." };
  const both = (): [HandVampireDef, HandVampireDef] => [
    vdef(BASE, { ability: "Gain 1 pool." }),
    vdef(ADV, { merged: MERGED }),
  ];
  const hand = (engine: VtesEngine): string[] => ids(engine.decision()).filter((o) => o.endsWith(":hand"));

  it("isn't offered before the merge, when the card has no other text", () => {
    const [, adv] = both();
    expect(hand(at(pair(adv, vdef(BASE)), "minion").engine)).toEqual([]);
  });

  it("is offered after it, once in a window for each card, in both directions", () => {
    const [base, adv] = both();
    for (const [t, baseId, advId] of [
      [merge(base, adv), "a", "b"],
      [merge(adv, base), "b", "a"],
    ] as const) {
      const { engine } = at(t, "minion");
      expect(hand(engine).sort()).toEqual([use(BASE, baseId), use(ADV, advId)].sort());
      expect(engine.decision()!.options.find((o) => o.id === use(ADV, advId))?.label).toBe(
        `${ADV}: use its advanced card's ability by hand`,
      );
      engine.choose(use(ADV, advId));
      const frame = engine.state.frames.find((f) => f.kind === "choice");
      expect(frame?.kind === "choice" && frame.params["actor"]).toBe("a");
      engine.choose(`choice:${ADV}:${advId}:hand:done`);
      expect(hand(engine)).toEqual([use(BASE, baseId)]);
      engine.choose(use(BASE, baseId));
      engine.choose(`choice:${BASE}:${baseId}:hand:done`);
      expect(hand(engine)).toEqual([]);
    }
  });

  it("no other seat is offered it, and a bot isn't either", () => {
    const { state, registry, engine } = at(merge(...both()), "minion");
    const dp = engine.decision()!;
    expect(hand(engine)).toHaveLength(2);
    expect(botOptions(state, registry, dp.options).filter((o) => o.id.endsWith(":hand"))).toEqual([]);
    const bobs = at({ state, registry }, "minion", "Bob");
    expect(bobs.engine.decision()?.seat).toBe("Bob");
    expect(hand(bobs.engine)).toEqual([]);
  });

  it("is off once the vampire burns, and the advanced card comes back alone", () => {
    const t = merge(...both());
    t.engine.burnMinion("a");
    expect(t.state.seats[0]!.ashHeap!.map((c) => c.id).sort()).toEqual(["a", "b"]);
    t.engine.emit({
      type: "MinionMovedFromAshHeap",
      heapSeat: "Alice",
      cardId: "b",
      name: ADV,
      seat: "Alice",
      region: "ready",
      blood: 1,
      locked: false,
    });
    expect(findMinion(t.state, "b")?.merged).toBeUndefined();
    expect(hand(at(t, "minion").engine)).toEqual([]);
  });

  it("is off while the vampire is contested, and on again when it comes back whole", () => {
    const t = merge(...both());
    t.state.seats[1]!.minions.push(crypt(t.registry, vdef(BASE), "x", "Bob", { blood: 3 }));
    t.engine.decision();
    expect(t.state.seats[0]!.contested?.map((c) => c.card.id)).toEqual(["a"]);
    // Alice has another minion, so that the phase asks her something.
    t.state.seats[0]!.minions.push(makeMinion("V1", "Alice"));
    const during = at(t, "minion");
    expect(ids(during.engine.decision())).toContain("bleed:V1");
    expect(hand(during.engine)).toEqual([]);

    t.state.seats[1]!.contested = [];
    at(t, "unlock").engine.decision();
    expect(vampire(t.state).merged?.advanced.id).toBe("b");
    expect(hand(at(t, "minion").engine)).toHaveLength(2);
  });

  it("goes with the vampire when it's stolen", () => {
    const t = merge(...both());
    t.engine.changeMinionControl("a", "Bob");
    const bobs = at(t, "minion", "Bob");
    expect(bobs.engine.decision()?.seat).toBe("Bob");
    expect(hand(bobs.engine)).toHaveLength(2);
    t.state.seats[0]!.minions.push(makeMinion("V1", "Alice"));
    const alices = at(t, "minion");
    expect(ids(alices.engine.decision())).toContain("bleed:V1");
    expect(hand(alices.engine)).toEqual([]);
  });

  it("traits on both cards count [LSJ 20031121-3]", () => {
    const { state } = merge(vdef(BASE, { blackHand: true }), vdef(ADV, { seraph: true, merged: {} }));
    expect(minionTags(vampire(state))).toEqual(expect.arrayContaining(["blackHand", "seraph"]));
    const lone = pair(vdef(BASE, { blackHand: true }), vdef(ADV, { seraph: true, merged: {} }));
    expect(minionTags(vampire(lone.state))).not.toContain("seraph");
  });
});

// ---------------------------------------------------------------------------
// The sect and the title
// ---------------------------------------------------------------------------

describe("the sect and the title of the [MERGED] line are the engine's", () => {
  const BARON = vdef(ADV, { sect: "anarch", merged: { title: "baron", city: "Chicago" } });
  const votes = (m: MinionState, state: GameState): number =>
    vampireVotes(state, { kind: "referendum" } as unknown as ReferendumFrame, m).votes;

  it("it has the title's votes, and a rival baron of the city contests it (p. 18)", () => {
    const t = merge(vdef(BASE), BARON);
    expect(vampire(t.state)).toMatchObject({ sect: "anarch", title: "baron", titleCity: "Chicago" });
    expect(votes(vampire(t.state), t.state)).toBe(2);
    expect(votes(vampire(pair(vdef(BASE), BARON).state), t.state)).toBe(0);
    Object.assign(t.state.seats[1]!.minions[0]!, { sect: "anarch", title: "baron", titleCity: "Chicago" });
    at(t, "minion").engine.decision();
    expect(vampire(t.state)).toMatchObject({ title: null, titleContest: { title: "baron", city: "Chicago" } });
  });

  it("a title alone doesn't move an advanced vampire that changed sects, so it's dormant (p. 39)", () => {
    const { state } = merge(BARON, vdef(BASE), { a: { sect: "camarilla" } });
    expect(vampire(state)).toMatchObject({ sect: "camarilla", title: "baron" });
    expect(effectiveTitle(vampire(state))).toBeNull();
    expect(votes(vampire(state), state)).toBe(0);
    // The control: with its own sect, it isn't.
    expect(effectiveTitle(vampire(merge(BARON, vdef(BASE)).state))).toBe("baron");
  });
});

// ---------------------------------------------------------------------------
// The real pairs
// ---------------------------------------------------------------------------

const catalog = (catalogFile as unknown as CatalogFile).cards;

/** The vampire that the two cards become, read by hand from both: the base
 *  card's name, the advanced card's, and the merged sect, title, and city. */
type Pair = [base: string, advanced: string, sect: Sect, title: VampireTitle | null, city?: string];
const PAIRS: Pair[] = [
  ["Al-Ashrad, Amr of Alamut (G2)", "Al-Ashrad, Amr of Alamut (G2 ADV)", "camarilla", "innerCircle"],
  ["Alan Sovereign (G3)", "Alan Sovereign (G3 ADV)", "camarilla", null],
  ["Alfred Benezri (G3)", "Alfred Benezri (G3 ADV)", "sabbat", "archbishop", "Montreal"],
  // The base card's 1 vote.
  ["Ambrogino Giovanni (G2)", "Ambrogino Giovanni (G2 ADV)", "independent", "votes1"],
  ["Appolonius (G1)", "Appolonius (G1 ADV)", "anarch", "baron", "London"],
  ["Batsheva (G4)", "Batsheva (G4 ADV)", "laibon", null],
  ["Boss Callihan (G3)", "Boss Callihan (G3 ADV)", "anarch", "baron", "New York"],
  ["Cesewayo (G4)", "Cesewayo (G4 ADV)", "laibon", "magaji"],
  ["Dancin' Dana (G1)", "Dancin' Dana (G1 ADV)", "anarch", null],
  ["Danielle Diron (G3)","Danielle Diron (G3 ADV)", "anarch", "baron", "Berlin"],
  ["Dominique (G2)", "Dominique (G2 ADV)", "anarch", "baron", "Paris"],
  ["Dr. Julius Sutphen (G3)", "Dr. Julius Sutphen (G3 ADV)", "sabbat", "archbishop", "Atlanta"],
  ["Dylan (G2)", "Dylan (G2 ADV)", "sabbat", null],
  [
    "Enzo Giovanni, Pentex Board of Directors (G2)",
    "Enzo Giovanni, Pentex Board of Directors (G2 ADV)",
    "independent",
    null,
  ],
  ["Gengis (G3)", "Gengis (G3 ADV)", "anarch", null],
  ["Goratrix (G2)","Goratrix (G2 ADV)", "camarilla", null],
  ["Hannibal (G2)", "Hannibal (G2 ADV)", "sabbat", "cardinal"],
  ["Ivan Krenyenko (G2)", "Ivan Krenyenko (G2 ADV)", "independent", null],
  // A Prince of Barcelona who becomes its Baron.
  ["Javier Montoya (G2)", "Javier Montoya (G2 ADV)", "anarch", "baron", "Barcelona"],
  ["Jessica (G2)", "Jessica (G2 ADV)", "sabbat", "archbishop", "Brussels"],
  ["Jibade el-Bahrawi (G4)", "Jibade el-Bahrawi (G4 ADV)", "laibon", null],
  ["Kamiri wa Itherero (G4)", "Kamiri wa Itherero (G4 ADV)", "laibon", null],
  ["Louis Fortier (G4)", "Louis Fortier (G4 ADV)", "anarch", null],
  ["Maldavis (G3)","Maldavis (G3 ADV)", "anarch", "baron", "Chicago"],
  ["Marguerite Foccart (G4)", "Marguerite Foccart (G4 ADV)", "anarch", null],
  ["Maria Stone (G3)", "Maria Stone (G3 ADV)", "sabbat", null],
  ["Melinda Galbraith (G4)","Melinda Galbraith (G4 ADV)", "sabbat", "regent"],
  // The base card's.
  ["Quentin King III (G3)", "Quentin King III (G3 ADV)", "camarilla", "prince", "Boston"],
  ["Ramona (G2)", "Ramona (G2 ADV)", "camarilla", null],
  ["Sascha Vykos, The Angel of Caine (G2)", "Sascha Vykos, The Angel of Caine (G2 ADV)", "sabbat", "cardinal"],
  ["Sela (G2)", "Sela (G2 ADV)", "sabbat", "archbishop", "Rome"],
  ["Tegyrius, Vizier (G6)", "Tegyrius, Vizier (G2 ADV)", "camarilla", "justicar"],
  ["Tusk, The Talebearer (G1)", "Tusk, The Talebearer (G1 ADV)", "camarilla", null],
  ["Xaviar (G3)", "Xaviar (G3 ADV)", "camarilla", "justicar"],
  ["Yazid Tamari (G3)", "Yazid Tamari (G3 ADV)", "anarch", null],
  ["Yong-Sun, Harmonist (G2)", "Yong-Sun, Harmonist (G2 ADV)", "sabbat", "cardinal"],
];

/** Alice's influence phase in a game DEALT with both cards, as a deck deals
 *  them, with `first` in play and `second` in her uncontrolled region. */
function dealt(first: string, second: string): { engine: VtesEngine; state: GameState; a: string; b: string } {
  const cards = [first, second].map((n) => {
    const c = catalog.find((x) => x.name === n);
    if (!c) throw new Error(`no card "${n}"`);
    return c;
  });
  const handVampires = cards.flatMap((c) => {
    const v = handVampireDef(c);
    return c.status !== "playable" && "def" in v ? [v.def] : [];
  });
  const deck = (seat: string, crypt: number[]): DeckList => ({
    kind: "deck",
    seat,
    crypt: crypt.map((id) => ({ id })),
    library: Array.from({ length: 20 }, () => "Conditioning"),
    ...(seat === "Alice" ? { handVampires } : {}),
  });
  const plain = catalog.find((c) => c.name === "Pug Jackson (G3)")!.id;
  const setup: GameSetup = {
    decks: [deck("Alice", cards.map((c) => c.id)), deck("Bob", [plain])],
    seed: 1,
    maxTurns: 20,
    handPlay: true,
    firstSeat: "Alice",
  };
  const state = freshEngine(setup).state;
  const alice = state.seats[0]!;
  expect(alice.id).toBe("Alice");
  const i = alice.uncontrolled.findIndex((u) => u.card.name === first);
  const [mine] = alice.uncontrolled.splice(i, 1);
  mine!.card.blood = 2;
  alice.minions.push(mine!.card);
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  Object.assign(tf, { phase: "influence", transfersLeft: 4, unlockDone: true, edgeDone: true, unlockAbilitiesDone: true });
  const engine = new VtesEngine(state, registryFor(state, testRegistry));
  return { engine, state, a: mine!.card.id, b: alice.uncontrolled[0]!.card.id };
}

describe("the real pairs merge, in both directions", () => {
  for (const [base, advanced, sect, title, city] of PAIRS) {
    it(`${advanced}: ${sect}, ${title ?? "no title"}${city ? ` of ${city}` : ""}`, () => {
      for (const [first, second] of [[base, advanced], [advanced, base]] as const) {
        const { engine, state, a, b } = dealt(first, second);
        const option = engine.decision()!.options.find((o) => o.id === `inf:merge:${b}`);
        expect(option, `${second} onto ${first}`).toBeDefined();
        engine.choose(option!.id);
        const m = findMinion(state, a)!;
        expect(m.merged).toMatchObject({ base: { name: base }, advanced: { name: advanced } });
        expect({ sect: m.sect, title: m.title, inForce: effectiveTitle(m), city: m.titleCity }).toEqual({
          sect,
          title,
          inForce: title,
          city,
        });
        // Both texts are offered, where there's text to use.
        const tf = state.frames[0]!;
        if (tf.kind !== "turn") throw new Error("no turn frame");
        tf.phase = "minion";
        const now = new VtesEngine(state, engine.registry);
        const offered = ids(now.decision()).filter((o) => o.startsWith("ability:") && o.endsWith(":hand"));
        const want = [base, advanced].flatMap((name) => {
          // A pair that's built whole, such as Jessica's, has no hand vampires.
          const def = Object.values(state.handPlay?.vampires ?? {}).find((d) => d.name === name);
          return def?.ability !== undefined || def?.merged?.ability !== undefined ? [use(name, name === first ? a : b)] : [];
        });
        expect(offered.sort()).toEqual(want.sort());
      }
    });
  }
});

/** The phase of the game that `dealt` made, for Alice. */
function phase(state: GameState, engine: VtesEngine, name: TurnPhase): VtesEngine {
  return at({ state, registry: engine.registry }, name).engine;
}

/** The vampire of a dealt pair burns, and its advanced card comes back
 *  alone, under its own ID. */
function advancedAlone(state: GameState, engine: VtesEngine, vampireId: string, advanced: string): string {
  engine.burnMinion(vampireId);
  const cardId = state.seats[0]!.ashHeap!.find((c) => c.name === advanced)!.id;
  engine.emit({ type: "MinionMovedFromAshHeap", heapSeat: "Alice", cardId, name: advanced, seat: "Alice", region: "ready", blood: 1, locked: false });
  if (findMinion(state, cardId)?.merged) throw new Error("still merged");
  return cardId;
}

describe("a merged rush: Appolonius", () => {
  const B = "Appolonius (G1)";
  const A = "Appolonius (G1 ADV)";
  const rushes = (engine: VtesEngine): string[] => ids(engine.decision()).filter((o) => o.startsWith(`act:${A}:`));
  /** Bob gets a minion to rush. */
  const table = (first: string, second: string): ReturnType<typeof dealt> => {
    const t = dealt(first, second);
    t.state.seats[1]!.minions.push(makeMinion("W", "Bob"));
    return t;
  };

  it("is a Ⓓ action of the merged vampire that starts a combat, in both directions", () => {
    for (const [first, second] of [[B, A], [A, B]] as const) {
      const { state, engine, a, b } = table(first, second);
      expect(rushes(phase(state, engine, "minion"))).toEqual([]);
      phase(state, engine, "influence").choose(`inf:merge:${b}`);
      expect(findMinion(state, a)).toMatchObject({ sect: "anarch", title: "baron", titleCity: "London" });
      const now = phase(state, engine, "minion");
      const option = `act:${A}:${first === A ? a : b}:W`;
      expect(rushes(now)).toEqual([option]);
      now.choose(option);
      walk(now, () => state.frames.some((f) => f.kind === "combat"));
      expect(state.frames.find((f) => f.kind === "combat")).toMatchObject({ acting: a, opposing: "W" });
    }
  });

  it("NEGATIVE: not by the advanced card alone, after the merged vampire burned", () => {
    const { state, engine, a, b } = table(B, A);
    engine.choose(`inf:merge:${b}`);
    const alone = advancedAlone(state, engine, a, A);
    const now = phase(state, engine, "minion");
    expect(ids(now.decision())).toContain(`bleed:${alone}`);
    expect(rushes(now)).toEqual([]);
  });
});

describe("a merged hand size: Dancin' Dana", () => {
  const B = "Dancin' Dana (G1)";
  const A = "Dancin' Dana (G1 ADV)";
  const inCombat = (state: GameState, id: string): number => {
    state.frames.push({ kind: "combat", acting: id, opposing: "W" } as unknown as GameState["frames"][number]);
    const size = handSizeOf(state, "Alice");
    state.frames.pop();
    return size;
  };

  it("is +1 while the merged vampire is in combat, and at no other time, in both directions", () => {
    for (const [first, second] of [[B, A], [A, B]] as const) {
      const { state, engine, a, b } = dealt(first, second);
      expect(inCombat(state, a)).toBe(7);
      engine.choose(`inf:merge:${b}`);
      expect(handSizeOf(state, "Alice")).toBe(7);
      expect(inCombat(state, a)).toBe(8);
      expect(inCombat(state, "somebody")).toBe(7);
      expect(handSizeOf(state, "Bob")).toBe(7);
      const alone = advancedAlone(state, engine, a, A);
      expect(inCombat(state, alone)).toBe(7);
    }
  });
});

describe("merged Discipline levels", () => {
  /** The advanced card's name without "ADV)", and the levels printed on it
   *  and then those of the merged vampire, both read by hand. */
  const LEVELS: [string, Record<string, string>, Record<string, string>][] = [
    [
      "Gengis (G3",
      { aus: "basic", cel: "basic", pot: "basic" },
      { aus: "superior", cel: "superior", pot: "basic" },
    ],
    [
      "Louis Fortier (G4",
      { aus: "basic", dom: "basic", for: "basic", obf: "basic", pre: "basic" },
      { aus: "basic", dom: "superior", for: "basic", obf: "basic", pre: "superior" },
    ],
    [
      "Maria Stone (G3",
      { cel: "basic", for: "superior", obf: "basic", pre: "basic", pro: "basic", spi: "basic" },
      { cel: "basic", for: "superior", obf: "basic", pre: "basic", pro: "basic", spi: "superior" },
    ],
  ];
  for (const [name, printed, merged] of LEVELS) {
    it(`${name} ADV): on with the merge, off when the cards come apart, in both directions`, () => {
      const [base, adv] = [`${name})`, `${name} ADV)`];
      for (const [first, second] of [[base, adv], [adv, base]] as const) {
        const { state, engine, a, b } = dealt(first, second);
        engine.choose(`inf:merge:${b}`);
        expect(findMinion(state, a)!.disciplines).toEqual(merged);
        // Each level is one gain, told to every seat once.
        const gains = state.eventLog.filter((e) => e.type === "DisciplineGained").map((e) => e.discipline);
        expect(gains.sort()).toEqual(Object.keys(merged).filter((d) => merged[d] !== printed[d]).sort());
        const alone = advancedAlone(state, engine, a, adv);
        expect(findMinion(state, alone)!.disciplines).toEqual(printed);
      }
    });
  }

  const LINE = { disciplines: { pot: 1, cel: 1, dom: "superior" } } as const;

  it("+1 of a missing one is basic, and superior of a missing one is superior", () => {
    const { state } = merge(vdef(BASE), vdef(ADV, { merged: LINE }));
    expect(vampire(state).disciplines).toEqual({ pot: "superior", cel: "basic", dom: "superior" });
  });

  it("superior is the ceiling, and levels gained in play stay under the merged ones", () => {
    const t = pair(vdef(BASE), vdef(ADV, { disciplines: { pot: "superior" }, merged: LINE }));
    for (const discipline of ["cel", "ani"]) t.engine.emit({ type: "DisciplineGained", minion: "a", discipline });
    t.engine.choose("inf:merge:b");
    expect(vampire(t.state).disciplines).toEqual({ pot: "superior", cel: "superior", ani: "basic", dom: "superior" });
    expect(t.state.eventLog.filter((e) => e.type === "DisciplineGained" && e.discipline === "pot")).toEqual([]);
  });

  it("NEGATIVE: the advanced card alone in play has only its printed ones", () => {
    const { state } = pair(vdef(ADV, { merged: LINE }), vdef(BASE));
    expect(vampire(state).disciplines).toEqual({ pot: "basic" });
  });
});

describe("the three that can't", () => {
  for (const name of ["Sébastien Goulet (G3", "Sundown (G3", "Zack North (G1"]) {
    it(`${name} ADV) is dealt, and offers no merge`, () => {
      for (const [first, second] of [[`${name})`, `${name} ADV)`], [`${name} ADV)`, `${name})`]] as const) {
        const { engine, b } = dealt(first, second);
        expect(ids(engine.decision())).toContain("inf:add:" + b);
        expect(ids(engine.decision())).not.toContain(`inf:merge:${b}`);
      }
    });
  }
});

// ---------------------------------------------------------------------------
// What the other seats see
// ---------------------------------------------------------------------------

describe("what another seat is sent", () => {
  const sent = (state: GameState, seat: string): GameState => new AliasBook().state(redactFor(state, seat), seat);
  const names = (state: GameState): string[] => Object.values(state.handPlay?.vampires ?? {}).map((d) => d.name);

  it("before the merge: no def, name, reason, or option of the card in the uncontrolled region", () => {
    for (const extra of [{ merged: { ability: "Secret text." } }, { mergeRefused: "a secret reason" }]) {
      const adv = vdef(ADV, { text: "Secret text.", ...extra });
      const { state, engine } = pair(vdef(BASE), adv);
      engine.decision();
      const bobs = sent(state, "Bob");
      expect(names(bobs)).toEqual([BASE]);
      expect(JSON.stringify(bobs)).not.toMatch(/ADV|[Ss]ecret|inf:merge/);
      expect(names(sent(state, "Alice"))).toEqual([BASE, ADV]); // the control
    }
    // The advanced card in play is public, and says only what it prints.
    const { state } = pair(vdef(ADV, { merged: {} }), vdef(BASE, { text: "Secret text." }));
    expect(names(sent(state, "Bob"))).toEqual([ADV]);
    expect(JSON.stringify(sent(state, "Bob"))).not.toMatch(/Secret|Elder \(G2\)/);
  });

  it("after it: both", () => {
    const { state } = merge(vdef(BASE), vdef(ADV, { merged: {} }));
    expect(names(sent(state, "Bob")).sort()).toEqual([BASE, ADV].sort());
  });

  it("a game sent to another seat, or saved and loaded, still knows the merge", () => {
    const { state } = merge(vdef(BASE), vdef(ADV, { merged: { ability: "+1 bleed." } }));
    const loaded = JSON.parse(JSON.stringify(state)) as GameState;
    expect(loaded).toEqual(state);
    const t = at({ state: loaded, registry: registryFor(loaded, testRegistry) }, "minion");
    expect(ids(t.engine.decision())).toContain(use(ADV, "b"));
  });
});
