/**
 * The merge: the base and the advanced version of one vampire become one
 * (p. 37). docs/anarchs-design.md §8.8
 *
 * p. 37: "if you already control the advanced or the associated regular
 * 'base' vampire and the other version of the vampire is in your
 * uncontrolled region, then you can spend 4 transfers and 1 pool counter to
 * move the vampire card from your uncontrolled region to the controlled
 * vampire card." "The counters and cards on the vampire already in play
 * remain, but any counters or cards (if any) on the vampire coming from the
 * uncontrolled region are burned." The two "are treated as a single vampire
 * card, even if sent to the uncontrolled region somehow, until the vampire
 * is burned." "The text on the base card still applies, but the rest of the
 * card is ignored (capacity, Disciplines, etc.). The advanced card applies in
 * full."
 *
 * Jeremy MacNeil was the first pair in the pool. (Bundle J's pairs are in
 * `tests/cards/red-list-bleeds-wave.test.ts`.) His base card has no text, so
 * the tests about the base card's text use Theo Bell, with a stand-in for
 * his advanced card. Jeremy's own abilities are in
 * `tests/cards/anarchs-merge.test.ts`.
 */
import { describe, expect, it } from "vitest";
import registryFile from "../../src/cards/registry.json";
import type {
  CardHandler,
  GameEvent,
  GameState,
  HandlerRegistry,
  MinionState,
  PermanentInPlay,
} from "../../src/engine/index.ts";
import {
  capacityOf,
  effectiveTitle,
  isAdvancedName,
  redactFor,
  viewFor,
  VtesEngine,
} from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "./fixtures.ts";

const BASE = "Jeremy MacNeil (G3)";
const ADV = "Jeremy MacNeil (G3 ADV)";
const THEO = "Theo Bell (G2)";
const THEO_G6 = "Theo Bell (G6)";
const THEO_ADV = "Theo Bell (G2 ADV)";

const PRINTED: Record<string, Partial<MinionState>> = {
  [BASE]: { capacity: 7, clan: "Brujah", sect: "camarilla", disciplines: { cel: "basic", pot: "superior" } },
  [ADV]: { capacity: 8, clan: "Brujah", sect: "independent", disciplines: { cel: "basic", pot: "superior", pre: "superior" } },
  [THEO]: { capacity: 7, clan: "Brujah", sect: "camarilla", disciplines: { pot: "superior" } },
  [THEO_G6]: { capacity: 7, clan: "Brujah", sect: "camarilla", disciplines: { pot: "superior" } },
  [THEO_ADV]: { capacity: 6, clan: "Brujah antitribu", sect: "sabbat", disciplines: { cel: "superior" } },
};

/** The game's registry, and a built advanced Theo Bell with no [MERGED]
 *  line and no ability. */
const registry: HandlerRegistry = {
  ...testRegistry,
  [THEO_ADV]: {
    name: THEO_ADV,
    bloodCost: 0,
    poolCost: 0,
    isCryptCard: true,
    options: () => [],
    resolve: () => undefined,
    cryptEntry: () => ({ statics: {}, tags: ["advancedText"] }),
    merged: {},
  } as CardHandler,
};

/** A crypt card as it's dealt: its printed traits and its own text. */
function card(id: string, seat: string, name: string, over: Partial<MinionState> = {}): MinionState {
  const text = registry[name]?.cryptEntry?.();
  return makeMinion(id, seat, {
    name,
    title: null,
    ...structuredClone(PRINTED[name]),
    attached: text
      ? [{ card: { id, name }, controller: seat, owner: seat, locked: false, usedThisPhase: false, statics: text.statics, tags: text.tags }]
      : [],
    ...over,
  });
}

function gear(id: string, name: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  return { card: { id, name }, locked: false, usedThisPhase: false, statics: {}, tags: ["equipment"], ...over };
}

/** Alice's influence phase: `inPlay` is hers, with ID "a", and `waiting` is
 *  in her uncontrolled region, with ID "b". */
function phase(
  inPlay: string,
  waiting: string,
  over: { a?: Partial<MinionState>; b?: Partial<MinionState>; counters?: number; transfers?: number; pool?: number } = {},
): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  tf.phase = "influence";
  tf.transfersLeft = over.transfers ?? 4;
  tf.turnNumber = 5;
  const alice = state.seats[0]!;
  alice.hand = [];
  if (over.pool !== undefined) alice.pool = over.pool;
  alice.minions.push(card("a", "Alice", inPlay, { blood: 5, owner: "Alice", ...over.a }));
  alice.uncontrolled.push({ card: card("b", "Alice", waiting, { blood: 0, ...over.b }), counters: over.counters ?? 0 });
  return { state, engine: new VtesEngine(state, registry) };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const MERGE = "inf:merge:b";
const find = (state: GameState, id: string): MinionState => {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
};
const ofType = <T extends GameEvent["type"]>(state: GameState, type: T): Extract<GameEvent, { type: T }>[] =>
  state.eventLog.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const heap = (state: GameState, seat: number): string[] => (state.seats[seat]!.ashHeap ?? []).map((c) => c.id);

function merged(...args: Parameters<typeof phase>): { state: GameState; engine: VtesEngine; m: MinionState } {
  const { state, engine } = phase(...args);
  runTrace(engine, [["Alice", MERGE]]);
  return { state, engine, m: find(state, "a") };
}

// ---------------------------------------------------------------------------

describe("who can merge", () => {
  it("a base in play with its advanced version, and an advanced one in play with its base", () => {
    for (const [first, second] of [[BASE, ADV], [ADV, BASE]] as const) {
      const { engine } = phase(first, second);
      expect(ids(engine), `${second} onto ${first}`).toContain(MERGE);
      expect(ids(engine)).not.toContain("inf:out:b");
    }
  });

  it("not two base cards, two advanced cards, or two different vampires", () => {
    for (const [first, second] of [[BASE, BASE], [ADV, ADV], [THEO, ADV], [ADV, THEO], [THEO, THEO_G6]] as const) {
      expect(ids(phase(first, second).engine), `${second} onto ${first}`).not.toContain(MERGE);
    }
  });

  it("a base of any group is a base [ANK 20220805-2]", () => {
    expect(ids(phase(THEO_G6, THEO_ADV).engine)).toContain(MERGE);
  });

  it("in torpor too, because the vampire is still controlled", () => {
    const { state, engine } = phase(BASE, ADV, { a: { inTorpor: true } });
    runTrace(engine, [["Alice", MERGE]]);
    expect(find(state, "a").inTorpor).toBe(true);
    expect(find(state, "a").name).toBe(ADV);
  });

  it("a borrowed or stolen one too: 'if you already control'", () => {
    const { state, engine } = phase(BASE, ADV, { a: { owner: "Bob", controlRevertsTo: "Bob" } });
    runTrace(engine, [["Alice", MERGE]]);
    expect(find(state, "a").controlRevertsTo).toBe("Bob");
  });

  it("not while the vampire is face down in a contest, or controlled by somebody else", () => {
    const contested = phase(BASE, ADV);
    contested.state.seats[1]!.minions.push(card("x", "Bob", BASE));
    expect(ids(contested.engine)).not.toContain(MERGE);
    expect(contested.state.seats[0]!.contested?.map((c) => c.card.id)).toEqual(["a"]);

    const theirs = phase(BASE, ADV);
    const [m] = theirs.state.seats[0]!.minions.splice(1, 1);
    theirs.state.seats[1]!.minions.push({ ...m!, controller: "Bob" });
    expect(ids(theirs.engine)).not.toContain(MERGE);
  });

  it("not two cards that are both in the uncontrolled region", () => {
    const { state, engine } = phase(BASE, ADV);
    const [m] = state.seats[0]!.minions.splice(1, 1);
    state.seats[0]!.uncontrolled.push({ card: m!, counters: 0 });
    expect(ids(engine).filter((i) => i.startsWith("inf:merge"))).toEqual([]);
  });

  it("not a third card: the vampire is merged already", () => {
    const { state, engine } = phase(BASE, ADV);
    state.seats[0]!.uncontrolled.push({ card: card("c", "Alice", BASE), counters: 0 });
    state.seats[0]!.uncontrolled.push({ card: card("d", "Alice", ADV), counters: 0 });
    runTrace(engine, [["Alice", MERGE]]);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    tf.transfersLeft = 4;
    const now = ids(new VtesEngine(state, registry));
    expect(now).toContain("inf:add:c"); // the control: the phase goes on
    expect(now.filter((i) => i.startsWith("inf:merge") || i.startsWith("inf:out"))).toEqual([]);
  });

  it("not with an advanced vampire whose handler declares no merge: it's a plain vampire", () => {
    const { state } = phase(THEO, THEO_ADV);
    expect(ids(new VtesEngine(state, testRegistry))).not.toContain(MERGE);
    expect(ids(new VtesEngine(state, registry))).toContain(MERGE); // the control
  });

  it("every advanced vampire in the pool declares its merge", () => {
    const pool = Object.values(registryFile.entries).map((e) => e.card.name).filter(isAdvancedName);
    expect(pool.sort()).toEqual(
      [
        ADV,
        "Jessica (G2 ADV)",
        "Yong-Sun, Harmonist (G2 ADV)",
        "Count Germaine (G4 ADV)",
        "Marcus Vitel (G3 ADV)",
      ].sort(),
    );
    expect(pool.filter((n) => testRegistry[n]?.merged === undefined)).toEqual([]);
  });
});

describe("the price", () => {
  it("4 transfers and 1 pool, both spent", () => {
    const { state, engine } = phase(BASE, ADV);
    const pool = state.seats[0]!.pool;
    runTrace(engine, [["Alice", MERGE]]);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    expect(tf.transfersLeft).toBe(0);
    expect(state.seats[0]!.pool).toBe(pool - 1);
  });

  it("not with 3 transfers, and not with 0 pool", () => {
    expect(ids(phase(BASE, ADV, { transfers: 3 }).engine)).not.toContain(MERGE);
    expect(ids(phase(BASE, ADV, { pool: 0 }).engine)).not.toContain(MERGE);
  });

  it("the last pool may pay it (p. 9), and that ousts", () => {
    const { state, engine } = phase(BASE, ADV, { pool: 1 });
    runTrace(engine, [["Alice", MERGE]]);
    engine.decision();
    expect(state.seats[0]!.ousted).toBe(true);
  });

  it("nothing else: King's Rising bars moving counters, and a merge isn't a vampire coming out [LSJ 20030527]", () => {
    const { state, engine } = phase(BASE, ADV);
    state.seats[0]!.permanents.push(gear("kr", "King's Rising", { statics: { barsUncontrolledTransfers: true }, tags: [] }));
    state.seats[1]!.permanents.push(gear("me", "Masquerade Enforcement", { statics: { influenceOutPoolTax: 1 }, tags: [] }));
    const pool = state.seats[0]!.pool;
    expect(ids(engine)).not.toContain("inf:add:b"); // King's Rising is there
    runTrace(engine, [["Alice", MERGE]]);
    expect(state.seats[0]!.pool).toBe(pool - 1);
  });
});

describe("what stays, and what burns", () => {
  it("the vampire in play keeps its ID, blood, lock, counters, cards, and effects", () => {
    const { m } = merged(BASE, ADV, {
      a: {
        blood: 3,
        locked: true,
        counters: { stun: 1 },
        corruption: { Bob: 2 },
        capacityLoss: 1,
        attached: [gear("ride", ".44 Magnum")],
      },
    });
    expect(m).toMatchObject({ id: "a", blood: 3, locked: true, counters: { stun: 1 }, corruption: { Bob: 2 }, capacityLoss: 1 });
    expect(m.attached.map((p) => p.card.id)).toEqual(["ride", "b"]);
    expect(capacityOf(m)).toBe(7); // 8 printed, less 1
  });

  it("the counters on the card that joins are burned, and its cards go to their owners' ash heaps", () => {
    const { state, m } = merged(BASE, ADV, {
      counters: 6,
      b: { attached: [gear("mine", ".44 Magnum"), gear("theirs", "Flak Jacket", { owner: "Bob" })] },
    });
    expect(m.blood).toBe(5);
    expect(ofType(state, "UncontrolledBloodBurned")).toMatchObject([{ minion: "b", amount: 6 }]);
    expect(heap(state, 0)).toEqual(["mine"]);
    expect(heap(state, 1)).toEqual(["theirs"]);
    expect(state.seats[0]!.uncontrolled.map((u) => u.card.id)).not.toContain("b");
  });

  it("isn't entering play [LSJ 20030519-2]: no such event, and no stamp", () => {
    const { state, m } = merged(BASE, ADV);
    expect(ofType(state, "VampireEnteredPlay")).toEqual([]);
    expect(m.enteredPlayTurn).toBeUndefined();
    expect(ofType(state, "VampireMerged")).toEqual([
      { type: "VampireMerged", seat: "Alice", minion: "a", cardId: "b", base: BASE, advanced: ADV, capacity: 8, newTitle: true },
    ]);
  });

  it("blood above the new capacity drains", () => {
    const { state, engine } = phase(THEO, THEO_ADV, { a: { blood: 7 } });
    runTrace(engine, [["Alice", MERGE]]);
    engine.decision();
    expect(capacityOf(find(state, "a"))).toBe(6);
    expect(find(state, "a").blood).toBe(6);
  });

  it("a card about the uncontrolled vampire that joins sees it leave (Tomb of Rameses III)", () => {
    const { state, engine } = phase(BASE, ADV);
    const h = testRegistry["Tomb of Rameses III"]!;
    state.seats[0]!.permanents.push(
      gear("tomb", "Tomb of Rameses III", { statics: h.permanentStatics ?? {}, tags: h.permanentTags ?? [], linkedUncontrolled: "b", controller: "Alice" }),
    );
    runTrace(engine, [["Alice", MERGE]]);
    expect(state.seats[0]!.permanents.map((p) => p.card.id)).not.toContain("tomb");
  });
});

describe("which card's traits apply", () => {
  it("the advanced card in full, and the base card's text, in both directions", () => {
    for (const [first, second] of [[THEO, THEO_ADV], [THEO_ADV, THEO]] as const) {
      const { state, engine } = phase(first, second);
      runTrace(engine, [["Alice", MERGE]]);
      const m = find(state, "a");
      expect(m, first).toMatchObject({
        id: "a",
        name: THEO_ADV,
        capacity: 6,
        clan: "Brujah antitribu",
        sect: "sabbat",
        disciplines: { cel: "superior" },
      });
      expect(Object.keys(m.disciplines)).toEqual(["cel"]);
      // Both texts ride on it: Theo Bell's rush is still his.
      expect(m.attached.map((p) => p.card.name).sort()).toEqual([THEO_ADV, THEO]);
      const tf = state.frames[0]!;
      if (tf.kind !== "turn") throw new Error("fixture");
      tf.phase = "minion";
      const own = m.attached.find((p) => p.card.name === THEO)!.card.id;
      expect(ids(new VtesEngine(state, registry)).filter((i) => i.startsWith(`act:${THEO}:${own}:`)), first).not.toEqual([]);
    }
  });

  it("levels gained in play stay, on top of the advanced card's", () => {
    const { state, engine } = phase(BASE, ADV);
    for (const d of ["cel", "obf"]) engine.emit({ type: "DisciplineGained", minion: "a", discipline: d });
    runTrace(engine, [["Alice", MERGE]]);
    expect(find(state, "a").disciplines).toEqual({ cel: "superior", pot: "superior", pre: "superior", obf: "basic" });
  });

  it("a base that changed sects takes the advanced card's, and its sect token is burned [ANK 20180524]", () => {
    const { state, m } = merged(THEO, THEO_ADV, {
      a: { sect: "anarch", printedSect: "camarilla", attached: [gear("go", "Go Anarch", { statics: { burnOnSectChange: true }, tags: [] })] },
    });
    expect(m.sect).toBe("sabbat");
    expect(heap(state, 0)).toEqual(["go"]);
  });

  it("an advanced vampire in play keeps the sect it changed to, and its token", () => {
    const { m } = merged(THEO_ADV, THEO, {
      a: { sect: "anarch", printedSect: "sabbat", attached: [gear("go", "Go Anarch", { statics: { burnOnSectChange: true }, tags: [] })] },
    });
    expect(m.sect).toBe("anarch");
    expect(m.attached.map((p) => p.card.id)).toContain("go");
  });

  it("the [MERGED] line gives its sect and title in both directions", () => {
    for (const [first, second] of [[BASE, ADV], [ADV, BASE]] as const) {
      const { m } = merged(first, second);
      expect(m, first).toMatchObject({ sect: "anarch", title: "baron", titleCity: "Los Angeles", capacity: 8 });
      expect(effectiveTitle(m)).toBe("baron");
    }
  });

  it("a vampire that's an Anarch already keeps Go Anarch: its sect doesn't change", () => {
    const { m } = merged(BASE, ADV, {
      a: { sect: "anarch", printedSect: "camarilla", attached: [gear("go", "Go Anarch", { statics: { burnOnSectChange: true }, tags: [] })] },
    });
    expect(m.attached.map((p) => p.card.id)).toContain("go");
  });
});

describe("titles (p. 39)", () => {
  it("a title gained in play stays", () => {
    const gained = merged(THEO, THEO_ADV, { a: { title: "votes1", printedTitle: { title: null } } }).m;
    expect(gained.title).toBe("votes1");
  });

  // "The text on the base card still applies" (p. 37), and a title is
  // printed there (owner, 2026-12-24; docs/hand-play-merge-design.md §7).
  // The advanced Theo Bell is Sabbat, and prints no title.
  describe("the base card's printed title", () => {
    const MIAMI = { title: "archbishop", titleCity: "Miami" } as const;
    const joins = (a: Partial<MinionState>, b: Partial<MinionState> = MIAMI) => merged(THEO_ADV, THEO, { a, b });

    it("still applies, with its city, in both directions", () => {
      const inPlay = merged(THEO, THEO_ADV, { a: { ...MIAMI } });
      const joined = joins({});
      for (const { m } of [inPlay, joined]) {
        expect(m).toMatchObject(MIAMI);
        expect(effectiveTitle(m)).toBe("archbishop");
      }
      // The option and the log say so when it's a change.
      expect(ofType(joined.state, "TitleGranted")).toMatchObject([{ minion: "a", title: "archbishop", city: "Miami" }]);
      expect(ofType(inPlay.state, "TitleGranted")).toEqual([]);
      const option = phase(THEO_ADV, THEO, { b: { ...MIAMI } }).engine.decision()!.options.find((o) => o.id === MERGE);
      expect(option).toMatchObject({ title: "archbishop", city: "Miami" });
    });

    it("can be contested by another vampire of its city", () => {
      const { state, engine } = phase(THEO_ADV, THEO, { b: { ...MIAMI } });
      Object.assign(state.seats[1]!.minions[0]!, { sect: "sabbat", ...MIAMI });
      runTrace(engine, [["Alice", MERGE]]);
      engine.decision();
      expect(find(state, "a")).toMatchObject({ title: null, titleContest: { title: "archbishop", city: "Miami" } });
    });

    it("stays in a contest that it was in before", () => {
      const { m } = merged(THEO, THEO_ADV, {
        a: { sect: "sabbat", title: null, titleCity: "Miami", printedTitle: { ...MIAMI }, titleContest: { title: "archbishop", city: "Miami" } },
      });
      expect(m).toMatchObject({ title: null, titleContest: { title: "archbishop", city: "Miami" } });
    });

    it("gives nothing while it doesn't fit the sect, and comes back with it (p. 39)", () => {
      for (const { state, engine, m } of [
        merged(THEO, THEO_ADV, { a: { title: "prince", titleCity: "Paris" } }),
        joins({}, { title: "prince", titleCity: "Paris" }),
      ]) {
        expect(m.title).toBe("prince");
        expect(effectiveTitle(m)).toBeNull();
        engine.changeSect("a", "camarilla");
        expect(effectiveTitle(find(state, "a"))).toBe("prince");
      }
    });

    it("isn't given back by the merge once it's lost: 'for the remainder of the game' (p. 18)", () => {
      // Yielded, in play.
      const { state, engine } = phase(THEO, THEO_ADV, { a: { sect: "sabbat", ...MIAMI } });
      engine.emit({ type: "TitleYielded", minion: "a", title: "archbishop" });
      runTrace(engine, [["Alice", MERGE]]);
      expect(find(state, "a").title).toBeNull();
      expect(find(state, "a").titleCity).toBeUndefined();

      // Lost in play, then sent to the uncontrolled region: it remembers
      // [LSJ 20010809-3]. The control is the same card with its title.
      const lost = { ...MIAMI, title: null, printedTitle: { ...MIAMI } };
      expect(joins({}, lost).m.title).toBeNull();
      expect(ofType(joins({}, lost).state, "TitleGranted")).toEqual([]);
      expect(joins({}).m.title).toBe("archbishop");
    });

    it("isn't given back when another title replaced it, in play or before the card joins (p. 39)", () => {
      const replaced = { title: "bishop", printedTitle: { ...MIAMI } } as const;
      expect(merged(THEO, THEO_ADV, { a: { ...replaced } }).m.title).toBe("bishop");
      // What the joining card gained in play isn't text on it.
      expect(joins({}, { ...replaced }).m.title).toBeNull();
    });

    it("doesn't replace another title that the vampire has", () => {
      const { m } = joins({ title: "priscus", printedTitle: { title: null } });
      expect(m).toMatchObject({ title: "priscus" });
      expect(m.titleCity).toBeUndefined();
    });

    it("replaces a contested title, which is no title (p. 18), and a dormant one [ANK 20190211], only if it fits", () => {
      const contested = { title: null, printedTitle: { title: null }, titleContest: { title: "archbishop", city: "Boston" } } as const;
      const dormant = { title: "baron", titleCity: "Boston", printedTitle: { title: null } } as const;
      for (const a of [contested, dormant]) {
        const { m } = joins({ ...a });
        expect(m).toMatchObject(MIAMI);
        expect(m.titleContest).toBeUndefined();
      }
      const misfit = { title: "prince", titleCity: "Paris" } as const;
      expect(joins({ ...contested }, misfit).m).toMatchObject({ title: null, titleContest: { city: "Boston" } });
      expect(joins({ ...dormant }, misfit).m).toMatchObject({ title: "baron", titleCity: "Boston" });
    });

    it("gives way to a title that the advanced card prints, even one that the vampire has lost", () => {
      expect(merged(THEO, THEO_ADV, { a: { ...MIAMI }, b: { title: "cardinal" } }).m).toMatchObject({ title: "cardinal" });
      expect(merged(THEO, THEO_ADV, { a: { ...MIAMI }, b: { title: "cardinal" } }).m.titleCity).toBeUndefined();
      expect(joins({ title: "cardinal" }).m.title).toBe("cardinal");
      expect(joins({ title: null, printedTitle: { title: "cardinal" } }).m.title).toBeNull();
      // The advanced card lost it in play, and was sent back.
      const back = merged(THEO, THEO_ADV, { a: { ...MIAMI }, b: { title: null, printedTitle: { title: "cardinal" } } });
      expect(back.m.title).toBeNull();
    });

    it("gives way to the [MERGED] line's", () => {
      expect(merged(ADV, BASE, { b: { title: "prince", titleCity: "Boston" } }).m).toMatchObject({
        title: "baron",
        titleCity: "Los Angeles",
      });
    });

    it("is the base card's own again once the vampire burns", () => {
      const { state, engine } = joins({});
      engine.burnMinion("a");
      const [advanced, base] = ["a", "b"].map((id) => state.seats[0]!.ashHeap!.find((c) => c.id === id));
      expect(advanced).toMatchObject({ name: THEO_ADV });
      engine.emit({ type: "MinionMovedFromAshHeap", heapSeat: "Alice", cardId: "b", name: base!.name, seat: "Alice", region: "ready", blood: 1, locked: false });
      expect(find(state, "b")).toMatchObject({ name: THEO, ...MIAMI });
      engine.emit({ type: "MinionMovedFromAshHeap", heapSeat: "Alice", cardId: "a", name: advanced!.name, seat: "Alice", region: "ready", blood: 1, locked: false });
      expect(find(state, "a").title).toBeNull();
    });
  });

  it("a card about becoming titled sees the title that the vampire had before (Sela)", () => {
    // Her advanced card is played by hand, so a stand-in declares its merge.
    const SELA_ADV = "Sela (G2 ADV)";
    const withSela: HandlerRegistry = { ...registry, [SELA_ADV]: { ...registry[THEO_ADV]!, name: SELA_ADV } };
    const burned = (before: Partial<MinionState>): string[] => {
      const { state } = phase("Sela (G2)", THEO_ADV, {
        a: { sect: "sabbat", ...before },
        b: { name: SELA_ADV, title: "archbishop", titleCity: "Rome" },
      });
      // Bob is her prey, with two bishops, and Carol isn't.
      for (const s of state.seats.slice(1)) for (const m of s.minions) Object.assign(m, { sect: "sabbat", title: "bishop", blood: 3 });
      runTrace(new VtesEngine(state, withSela), [["Alice", MERGE]]);
      expect(find(state, "a")).toMatchObject({ title: "archbishop", titleCity: "Rome" });
      return ofType(state, "BloodBurned").map((e) => e.minion);
    };
    expect(burned({ title: "bishop" })).toEqual(["W", "M"]);
    expect(burned({ title: "archbishop", titleCity: "Miami", printedTitle: { title: "bishop" } })).toEqual([]);
  });

  it("the advanced card's printed title applies when it joins", () => {
    const { m } = merged(THEO, THEO_ADV, {
      a: { title: "votes1", printedTitle: { title: null } },
      b: { title: "archbishop", titleCity: "Miami" },
    });
    expect(m).toMatchObject({ title: "archbishop", titleCity: "Miami" });
  });

  it("a new title replaces a gained one, whose card burns and takes nothing away", () => {
    const { state, m } = merged(BASE, ADV, {
      a: {
        sect: "anarch",
        printedSect: "camarilla",
        title: "baron",
        titleCity: "Boston",
        printedTitle: { title: null },
        attached: [gear("fee", "Fee Stake: Boston", { tags: ["title"] })],
      },
    });
    expect(m).toMatchObject({ title: "baron", titleCity: "Los Angeles" });
    expect(m.attached.map((p) => p.card.id)).not.toContain("fee");
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "fee")).toBe(true);
    expect(state.eventLog.some((e) => e.type === "TitleLost")).toBe(false);
  });

  it("an advanced card that prints a title, but has lost it, ends the claim of a title card that's face down", () => {
    const CRUSADE = "Crusade: Chicago";
    const crusade = (id: string) => gear(id, CRUSADE, { tags: ["title"] });
    const archbishop = { sect: "sabbat", title: "archbishop", titleCity: "Chicago" } as const;
    // Each version is a cardinal by print, and became an archbishop in play.
    // The advanced one was then sent back to the uncontrolled region.
    const { state, engine } = phase("Yong-Sun, Harmonist (G2)", "Yong-Sun, Harmonist (G2 ADV)", {
      a: { ...archbishop, capacity: 10, printedTitle: { title: "cardinal" }, attached: [crusade("mine")] },
      b: { sect: "sabbat", capacity: 10, title: null, printedTitle: { title: "cardinal" } },
    });
    Object.assign(state.seats[1]!.minions[0]!, { ...archbishop, attached: [crusade("bobs")] });
    engine.decision();
    expect(state.seats[0]!.contested?.map((c) => c.card.id)).toEqual(["mine"]);

    runTrace(engine, [["Alice", MERGE]]);
    expect(find(state, "a").title).toBeNull();
    expect(state.seats[0]!.contested).toEqual([]);
    expect(heap(state, 0)).toContain("mine");
  });

  it("a contested title is yielded when the merge brings one", () => {
    const { m } = merged(BASE, ADV, { a: { title: null, titleContest: { title: "baron", city: "Boston" } } });
    expect(m.titleContest).toBeUndefined();
    expect(m).toMatchObject({ title: "baron", titleCity: "Los Angeles" });
  });

  it("another Baron of Los Angeles contests it, and the winner keeps the city", () => {
    const { state, engine } = phase(BASE, ADV);
    Object.assign(state.seats[1]!.minions[0]!, { sect: "anarch", title: "baron", titleCity: "Los Angeles" });
    runTrace(engine, [["Alice", MERGE]]);
    engine.decision();
    expect(find(state, "a")).toMatchObject({ title: null, titleContest: { title: "baron", city: "Los Angeles" } });
    engine.emit({ type: "TitleYielded", minion: state.seats[1]!.minions[0]!.id, title: "baron" });
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false, unlockOthersDone: [] });
    new VtesEngine(state, registry).decision();
    expect(find(state, "a")).toMatchObject({ title: "baron", titleCity: "Los Angeles" });
    expect(find(state, "a").titleContest).toBeUndefined();
  });
});

describe("one vampire until it's burned", () => {
  it("burned: two cards again, each in its owner's ash heap, and each comes back alone", () => {
    const { state, engine } = merged(BASE, ADV, { a: { owner: "Bob" } });
    engine.burnMinion("a");
    expect(heap(state, 1)).toEqual(["a"]);
    expect(heap(state, 0)).toEqual(["b"]);
    expect(state.seats[1]!.ashHeap![0]).toMatchObject({ name: BASE, crypt: true, capacity: 7 });
    expect(state.seats[0]!.ashHeap![0]).toMatchObject({ name: ADV, crypt: true, capacity: 8 });
    engine.emit({ type: "MinionMovedFromAshHeap", heapSeat: "Alice", cardId: "b", name: ADV, seat: "Alice", region: "ready", blood: 1, locked: false });
    const back = find(state, "b");
    expect(back.merged).toBeUndefined();
    expect(back).toMatchObject({ name: ADV, capacity: 8, sect: "independent", title: null });
    expect(back.attached.map((p) => p.card.id)).toEqual(["b"]);
  });

  it("a base card comes back from the ash heap as printed, without what it gained", () => {
    const { state, engine } = phase(BASE, ADV);
    engine.emit({ type: "DisciplineGained", minion: "a", discipline: "obf" });
    runTrace(engine, [["Alice", MERGE]]);
    engine.burnMinion("a");
    engine.emit({ type: "MinionMovedFromAshHeap", heapSeat: "Alice", cardId: "a", name: BASE, seat: "Alice", region: "ready", blood: 1, locked: false });
    expect(find(state, "a")).toMatchObject({ name: BASE, capacity: 7, sect: "camarilla", title: null });
    expect(find(state, "a").disciplines).toEqual({ cel: "basic", pot: "superior" });
  });

  it("removed from the game: neither card is in an ash heap, and its equipment is", () => {
    const { state, engine } = merged(ADV, BASE, { a: { attached: [gear("ride", ".44 Magnum", { owner: "Alice" })] } });
    engine.removeMinionFromGame("a");
    expect(heap(state, 0)).toEqual(["ride"]);
    expect(state.seats[0]!.minions.map((m) => m.id)).toEqual(["V1"]);
  });

  it("stolen, and given back: it moves whole, and doesn't contest itself", () => {
    const { state, engine } = merged(BASE, ADV);
    engine.changeMinionControl("a", "Bob");
    engine.decision();
    expect(state.seats[1]!.minions.map((m) => m.id)).toContain("a");
    expect(find(state, "a").merged?.base.id).toBe("a");
    engine.changeMinionControl("a", "Alice");
    engine.decision();
    expect(state.seats[0]!.minions.map((m) => m.id)).toContain("a");
    expect(ofType(state, "ContestBegan")).toEqual([]);
  });

  it("stolen by a Methuselah who has a copy: it's the incoming copy, and both its cards burn (p. 17)", () => {
    const { state, engine } = merged(BASE, ADV);
    state.seats[1]!.minions.push(card("x", "Bob", BASE));
    engine.changeMinionControl("a", "Bob");
    expect(heap(state, 0).sort()).toEqual(["a", "b"]);
    expect(state.seats[1]!.minions.map((m) => m.id)).toContain("x");
  });

  it("borrowed: it goes home at the end of the turn, still merged", () => {
    const { state, engine } = merged(BASE, ADV);
    engine.borrowMinion("a", "Bob");
    expect(state.seats[1]!.minions.map((m) => m.id)).toContain("a");
    for (let i = 0; i < 40 && find(state, "a").controller === "Bob"; i++) {
      const dp = engine.decision()!;
      runTrace(engine, [[dp.seat, dp.options.some((o) => o.id === "pass") ? "pass" : dp.options[0]!.id]]);
    }
    expect(find(state, "a").controller).toBe("Alice");
    expect(find(state, "a").merged?.advanced.id).toBe("b");
  });

  it("contests the other copies of the vampire (p. 37), comes back whole, and yields both cards", () => {
    const contest = (): { state: GameState; engine: VtesEngine } => {
      const { state, engine } = merged(BASE, ADV, { a: { owner: "Carol" } });
      state.seats[1]!.minions.push(card("x", "Bob", ADV, { owner: "Bob" }));
      engine.decision();
      expect(state.seats[0]!.contested?.map((c) => c.card.id)).toEqual(["a"]);
      expect(state.seats[0]!.contested![0]!.minion!.merged).toBeDefined();
      return { state, engine };
    };
    const unlock = (state: GameState): VtesEngine => {
      const tf = state.frames[0]!;
      if (tf.kind !== "turn") throw new Error("fixture");
      Object.assign(tf, { phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false, unlockOthersDone: [], contestsHandled: [] });
      return new VtesEngine(state, registry);
    };

    const won = contest();
    won.state.seats[1]!.contested = [];
    unlock(won.state).decision();
    expect(find(won.state, "a").merged?.advanced.id).toBe("b");

    const yielded = contest();
    runTrace(unlock(yielded.state), [["Alice", "choice:contest:a:contest:yield"]]);
    // Each in its owner's ash heap (p. 16).
    expect([heap(yielded.state, 0), heap(yielded.state, 2)]).toEqual([["b"], ["a"]]);
  });

  it("sent to the uncontrolled region: still one card there, and it comes out merged", () => {
    const { state, engine, m } = merged(BASE, ADV);
    m.blood = 8;
    engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "a" });
    expect(state.seats[0]!.uncontrolled.filter((u) => u.card.id === "a" || u.card.id === "b").map((u) => u.card.id)).toEqual(["a"]);
    const now = new VtesEngine(state, registry);
    expect(ids(now).filter((i) => i.startsWith("inf:merge"))).toEqual([]);
    runTrace(now, [["Alice", "inf:out:a"]]);
    expect(find(state, "a")).toMatchObject({ name: ADV, blood: 8 });
    expect(find(state, "a").merged?.base.name).toBe(BASE);
  });
});

describe("saved, replayed, and sent", () => {
  it("a snapshot survives a save and a load, and the vampire burns the same after it", () => {
    const { state } = merged(BASE, ADV);
    const loaded = JSON.parse(JSON.stringify(state)) as GameState;
    expect(loaded).toEqual(state);
    const engine = new VtesEngine(loaded, registry);
    expect(engine.decision()).toEqual(new VtesEngine(state, registry).decision());
    engine.burnMinion("a");
    expect(heap(loaded, 0)).toEqual(["a", "b"]);
  });

  it("the same commands give the same state", () => {
    const start = phase(BASE, ADV, { counters: 2 }).state;
    const copy = JSON.parse(JSON.stringify(start)) as GameState;
    for (const s of [start, copy]) runTrace(new VtesEngine(s, registry), [["Alice", MERGE], ["Alice", "pass"]]);
    expect(copy).toEqual(start);
    expect(ofType(copy, "VampireMerged")).toHaveLength(1);
  });

  it("before the merge, no other seat learns that the two could merge", () => {
    const { state, engine } = phase(BASE, ADV, { counters: 1 });
    expect(ids(engine)).toContain(MERGE);
    for (const seen of [redactFor(state, "Bob"), viewFor(state, "Bob"), new AliasBook().state(redactFor(state, "Bob"), "Bob")]) {
      expect(JSON.stringify(seen)).not.toContain("ADV");
    }
    expect(JSON.stringify(viewFor(state, "Alice"))).toContain("ADV"); // the control
  });

  it("after it, everybody sees both cards, under stand-in IDs", () => {
    const { state } = merged(BASE, ADV);
    for (const viewer of ["Bob", null]) {
      const sent = new AliasBook().state(redactFor(state, viewer ?? "nobody"), viewer);
      const m = sent.seats[0]!.minions.find((x) => x.name === ADV)!;
      expect(m.merged?.base.name).toBe(BASE);
      expect(m.merged?.base.id).toBe(m.id);
      const text = JSON.stringify(sent);
      expect(text).not.toMatch(/"b"/);
      expect(text).not.toMatch(/"a"/);
    }
  });

  it("face down in the uncontrolled region, it says nothing, on a host that has just started again too", () => {
    const { state, engine } = merged(BASE, ADV);
    engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "a" });
    const masked = redactFor(state, "Bob");
    const there = masked.seats[0]!.uncontrolled.find((u) => u.card.id === "a")!;
    expect(there.card.merged).toBeUndefined();
    expect(there.card.name).not.toContain("Jeremy");
    // A new `AliasBook`, with only the masked state to learn the IDs from.
    const sent = new AliasBook().state(masked, "Bob");
    expect(JSON.stringify(sent)).not.toMatch(/"b"/);
    const line = sent.eventLog.find((e) => e.type === "VampireMerged")!;
    expect(line).toMatchObject({ base: BASE, advanced: ADV });
  });
});
