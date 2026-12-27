/**
 * Any card tables, step 5: vampires the registry lacks, dealt with their
 * printed stats and their ability played by hand (docs/hand-play-design.md
 * §7, §9.5 step 5, built 0.12.46).
 *
 * The reader's verdicts read real vampires from the catalogue; the engine
 * cases use made-up defs, so no test changes the day a real vampire of the
 * same shape is built.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import registry from "../../src/cards/registry.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandVampireDef, MinionState, ReferendumFrame, VampireTitle } from "../../src/engine/index.ts";
import {
  VtesEngine,
  handSizeOf,
  meetsClanAsThough,
  meetsTitleAsThough,
  redactFor,
  titleContestKey,
  vampireVotes,
} from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { importDeck } from "../../src/ui/deckimport.ts";
import { buildGame, validateDecks, type DeckList } from "../../src/ui/decks.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const reg = registry as unknown as CardRegistry;
const unbuilt = catalog.cards.filter((c) => c.kind === "crypt" && reg.entries[c.id] === undefined);

/** The first unbuilt vampire that fits, asserted to exist. */
function vampire(pick: (c: CatalogCard) => boolean, what: string): CatalogCard {
  const c = unbuilt.find(pick);
  if (!c) throw new Error(`no unbuilt vampire is ${what}`);
  return c;
}

function vdef(name: string, extra: Partial<HandVampireDef> = {}): HandVampireDef {
  return {
    id: 999001,
    name,
    clan: "Brujah",
    capacity: 5,
    group: 2,
    disciplines: { pot: "basic" },
    sect: "camarilla",
    title: null,
    text: "",
    ...extra,
  };
}

/** Alice's V1 becomes the hand vampire, with the crypt entry its handler
 *  puts on it, as the deal does. */
function handVampireGame(def: HandVampireDef, v1: Partial<MinionState> = {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
  const registryNow = registryFor(state, testRegistry);
  const entry = registryNow[def.name]!.cryptEntry!();
  state.seats[0]!.minions[0] = makeMinion("V1", "Alice", {
    name: def.name,
    attached: [
      {
        card: { id: "V1", name: def.name },
        controller: "Alice",
        owner: "Alice",
        locked: false,
        usedThisPhase: false,
        statics: entry.statics,
        tags: entry.tags,
      },
    ],
    ...v1,
  });
  return { state, engine: new VtesEngine(state, registryNow) };
}

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

const USE = (name: string): string => `ability:${name}:V1:hand`;

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("which vampires an Any card table deals", () => {
  // §9.7 groups 1 and 2, built 0.12.47.
  it("deals a Laibon magaji as Laibon with the magaji title", () => {
    const card = vampire((c) => c.sect === "Laibon" && c.title === "Magaji" && "def" in handVampireDef(c), "a dealable magaji");
    const v = handVampireDef(card);
    if (!("def" in v)) throw new Error(v.refused);
    expect(v.def.sect).toBe("laibon");
    expect(v.def.title).toBe("magaji");
    const plain = handVampireDef(vampire((c) => c.sect === "Laibon" && c.title === null && "def" in handVampireDef(c), "an untitled Laibon"));
    if (!("def" in plain)) throw new Error(plain.refused);
    expect(plain.def.sect).toBe("laibon");
    expect(plain.def.title).toBeNull();
  });

  it("reads a printed vote count as a title, in both of its printed shapes", () => {
    // "Independent. 2 votes (titled): …"
    const lead = vampire((c) => /^Independent\. 2 votes \(titled\):/.test(c.text) && "def" in handVampireDef(c), "a dealable '2 votes (titled):'");
    const a = handVampireDef(lead);
    if (!("def" in a)) throw new Error(a.refused);
    expect(a.def.sect).toBe("independent");
    expect(a.def.title).toBe("votes2");
    expect(a.def.ability ?? "").not.toMatch(/titled/);
    // "Independent: Xaviar has 2 votes (titled). …": stripped from the ability.
    const has = vampire((c) => /has [12] votes? \(titled\)\./.test(c.text) && "def" in handVampireDef(c), "a dealable 'has N votes (titled).'");
    const b = handVampireDef(has);
    if (!("def" in b)) throw new Error(b.refused);
    expect(b.def.title).toMatch(/^votes[12]$/);
    expect(b.def.ability ?? "").not.toMatch(/titled/);
    const one = handVampireDef(vampire((c) => c.title === "1 vote" && "def" in handVampireDef(c), "a dealable 1 vote"));
    expect("def" in one && one.def.title).toBe("votes1");
  });

  it("NEGATIVE: an untitled Independent stays untitled", () => {
    const v = handVampireDef(vampire((c) => c.sect === "Independent" && c.title === null && "def" in handVampireDef(c), "an untitled Independent"));
    expect("def" in v && v.def.title).toBeNull();
  });

  it("a vote title casts its votes; magaji and kholo cast 2 (p. 40)", () => {
    const rf = { kind: "referendum" } as unknown as ReferendumFrame;
    const votesOf = (title: VampireTitle | null): number => {
      const state = threeSeatGame();
      const m = state.seats[0]!.minions[0]!;
      m.title = title;
      return vampireVotes(state, rf, m).votes;
    };
    expect(votesOf("votes1")).toBe(1);
    expect(votesOf("votes2")).toBe(2);
    expect(votesOf("magaji")).toBe(2);
    expect(votesOf("kholo")).toBe(2);
    expect(votesOf(null)).toBe(0);
  });

  it("a kholo is contested by clan; magaji and vote titles never are (p. 40)", () => {
    const m = (title: VampireTitle, clan: string): MinionState => makeMinion("X", "Alice", { title, clan });
    expect(titleContestKey(m("kholo", "Guruhi"))).toBe("kholo:guruhi");
    expect(titleContestKey(m("kholo", "Osebo"))).not.toBe(titleContestKey(m("kholo", "Guruhi")));
    expect(titleContestKey(m("magaji", "Guruhi"))).toBeNull();
    expect(titleContestKey(m("votes2", "Brujah"))).toBeNull();
    expect(titleContestKey(m("votes1", "Brujah"))).toBeNull();
  });

  it("reads a prince's title and city through the one clause parse", () => {
    const card = vampire(
      (c) => c.title === "Prince" && c.sect === "Camarilla" && "def" in handVampireDef(c),
      "a dealable prince",
    );
    const v = handVampireDef(card);
    if (!("def" in v)) throw new Error("refused");
    expect(v.def.title).toBe("prince");
    expect(v.def.titleCity).toBeTruthy();
    expect(v.def.sect).toBe("camarilla");
  });

  it("reads 'While … is ready, you get +1 hand size' into an enforced static", () => {
    const card = vampire(
      (c) =>
        /(?:While|If) \S+ is ready, (?:you get \+1 hand size|your hand size is increased by (?:1|one))\./.test(c.text) &&
        "def" in handVampireDef(c),
      "a dealable +1 hand size vampire",
    );
    const v = handVampireDef(card);
    expect("def" in v && v.def.handSize).toEqual({ amount: 1, whileReady: true });
  });

  it("refuses a vampire whose ability loosens a rule no engine rule applies", () => {
    // "as if Victor were a Camarilla vampire" is a sect; no sect gate reads an as-though.
    const v = handVampireDef(vampire((c) => c.name === "Victor Gerard (G2)", "Victor Gerard"));
    expect("refused" in v && v.refused).toMatch(/loosens a rule/);
  });

  it("reads the hand-size shape under an accented name (André the Manipulator)", () => {
    const card = vampire((c) => c.name.startsWith("André the Manipulator"), "André the Manipulator");
    const v = handVampireDef(card);
    expect("def" in v && v.def.handSize).toEqual({ amount: 2, whileReady: true });
  });

  it("refuses a clause the engine applies by itself, and a 'cannot' that binds an opponent", () => {
    const hagar = handVampireDef(vampire((c) => c.name.startsWith("Hagar Stone"), "Hagar Stone"));
    expect("refused" in hagar && hagar.refused).toMatch(/do not replace/);
    const ellison = handVampireDef(vampire((c) => c.name.startsWith("Ellison Humboldt"), "Ellison Humboldt"));
    expect("refused" in ellison && ellison.refused).toMatch(/restricts an opponent/);
  });

  it("deals a vampire whose 'cannot' only tightens itself: the table declines the move", () => {
    const card = vampire((c) => /\bGillian cannot perform political actions\./.test(c.text), "Gillian Krader");
    expect("def" in handVampireDef(card)).toBe(true);
  });

  it("reads a printed action's stealth, direction and cost", () => {
    const card = vampire(
      (c) => /as a Ⓓ action that costs 1 pool/.test(c.text) && "def" in handVampireDef(c),
      "a dealable Ⓓ action that costs 1 pool",
    );
    const v = handVampireDef(card);
    expect("def" in v && v.def.action).toEqual({ directed: true, cost: { pool: 1 } });
  });

  it("a vampire with no ability text has no ability to use", () => {
    const card = vampire((c) => /^(?:Camarilla|Sabbat|Independent)\.$/.test(c.text.trim()), "a bare vampire");
    const v = handVampireDef(card);
    expect("def" in v && v.def.ability).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The deck and the deal
// ---------------------------------------------------------------------------

describe("dealing a hand vampire", () => {
  const card = vampire((c) => c.title === "Prince" && "def" in handVampireDef(c), "a dealable prince");
  const deckText = `12 ${card.name}\n60 Deflection`;
  const { byName } = indexCatalog(catalog);

  it("an Any card table imports it with its def; a Whole cards only table refuses it", () => {
    const any = importDeck(deckText, "Alice", { byName });
    expect(any.report.ok, JSON.stringify(any.report.unknown)).toBe(true);
    expect(any.deck?.handVampires?.map((d) => d.id)).toEqual([card.id]);
    const whole = importDeck(deckText, "Alice");
    expect(whole.report.ok).toBe(false);
    expect(validateDecks([any.deck!], new Set(), false).badCryptIds).toEqual([card.id]);
    expect(validateDecks([any.deck!], new Set(), true).ok).toBe(true);
  });

  it("deals it with its printed stats, title and city", () => {
    const deck = importDeck(deckText, "Alice", { byName }).deck!;
    const state = buildGame({ decks: [deck, { ...deck, seat: "Bob" }], seed: 3, maxTurns: null, handPlay: true });
    const def = deck.handVampires![0]!;
    const dealt = [...state.seats[0]!.crypt, ...state.seats[0]!.uncontrolled.map((u) => u.card)][0]!;
    expect(dealt.name).toBe(def.name);
    expect(dealt.capacity).toBe(def.capacity);
    expect(dealt.title).toBe("prince");
    expect(dealt.titleCity).toBe(def.titleCity);
    expect(state.handPlay?.vampires?.[String(card.id)]?.name).toBe(def.name);
  });

  it("a vampire whose id is in the registry is read from the registry, never from a def", () => {
    const built = Object.values(reg.entries).find((e) => e.card.kind === "crypt")!.card;
    // The def's capacity must differ from the real card's, or the capacity
    // check can't tell them apart (the first crypt entry became Adana de
    // Sforza, capacity 11, in Bundle D wave D1).
    const realCapacity = built.kind === "crypt" ? built.capacity : 0;
    const fakeCapacity = realCapacity === 11 ? 3 : 11;
    const deck: DeckList = {
      kind: "deck",
      seat: "Alice",
      crypt: Array.from({ length: 12 }, () => ({ id: built.id })),
      library: [],
      handVampires: [vdef("Impostor", { id: built.id, capacity: fakeCapacity })],
    };
    const state = buildGame({ decks: [deck], seed: 1, maxTurns: null, handPlay: true });
    const dealt = state.seats[0]!.crypt[0] ?? state.seats[0]!.uncontrolled[0]!.card;
    expect(dealt.name).toBe(built.name);
    expect(dealt.capacity).toBe(realCapacity);
    expect(dealt.capacity).not.toBe(fakeCapacity);
  });
});

// ---------------------------------------------------------------------------
// The ability and the action
// ---------------------------------------------------------------------------

describe("a hand vampire's ability", () => {
  it("is offered to its controller once in a window, and opens its hand window", () => {
    const def = vdef("Hand Vampire", { ability: "Once each turn, gain 1 pool." });
    const { engine } = handVampireGame(def);
    const dp = engine.decision();
    expect(dp?.seat).toBe("Alice");
    expect(ids(dp)).toContain(USE(def.name));
    engine.choose(USE(def.name));
    const w = engine.decision();
    expect(ids(w)).toContain(`choice:${def.name}:V1:hand:done`);
    expect(ids(w)).toContain(`choice:${def.name}:V1:hand:pool:Alice:+1`);
    engine.choose(`choice:${def.name}:V1:hand:done`);
    // The same window: not again (§2, the Shilmulo Tarot bug).
    expect(ids(engine.decision())).not.toContain(USE(def.name));
    const line = engine.state.eventLog.find((e) => e.type === "HandToolUsed" && e.tool === "use");
    expect(line).toMatchObject({ seat: "Alice", card: def.name, target: "V1" });
  });

  it("is not offered for a vampire with no ability text, nor to another seat", () => {
    const { engine } = handVampireGame(vdef("Bare Vampire"));
    expect(ids(engine.decision()).some((id) => id.includes(":hand"))).toBe(false);
    const { state } = handVampireGame(vdef("Hand Vampire", { ability: "Gain 1 pool." }));
    state.seats[0]!.minions[0]!.controller = "Bob";
    const e2 = new VtesEngine(state, registryFor(state, testRegistry));
    expect(ids(e2.decision())).not.toContain(USE("Hand Vampire"));
  });

  it("a vampire with no printed action gets no act: option", () => {
    const { engine } = handVampireGame(vdef("Hand Vampire", { ability: "+1 bleed." }));
    expect(ids(engine.decision()).some((id) => id.startsWith("act:Hand Vampire:"))).toBe(false);
  });

  it("a printed Ⓓ action is offered at each other seat, announced directed with its stealth, and opens the window on success", () => {
    const def = vdef("Acting Vampire", {
      ability: "Acting Vampire can burn 1 pool from a Methuselah as a +1 stealth Ⓓ action.",
      action: { directed: true, stealth: 1 },
    });
    const { engine } = handVampireGame(def);
    const base = `act:${def.name}:V1:hand:V1`;
    const acts = ids(engine.decision()).filter((id) => id.startsWith(base));
    expect(acts.sort()).toEqual([`${base}:Bob`, `${base}:Carol`]);
    engine.choose(`${base}:Carol`);
    const af = engine.state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && [af.target, af.directed, af.acting]).toEqual(["Carol", true, "V1"]);
    expect(engine.state.eventLog.some((e) => e.type === "StealthModified" && e.delta === 1)).toBe(true);
    // Nobody blocks: walk to the window.
    for (let i = 0; i < 50; i++) {
      const dp = engine.decision();
      if (dp && ids(dp).includes(`choice:${def.name}:V1:hand:done`)) {
        expect(dp.seat).toBe("Alice");
        return;
      }
      engine.choose(dp!.options.some((o) => o.id === "pass") ? "pass" : dp!.options[0]!.id);
    }
    throw new Error("the window never opened");
  });

  it("its printed cost must be payable", () => {
    const def = vdef("Costly Vampire", {
      ability: "Costly Vampire can gain 1 pool as an action that costs 3 blood.",
      action: { directed: false, cost: { blood: 3 } },
    });
    const { engine } = handVampireGame(def, { blood: 2 });
    expect(ids(engine.decision()).some((id) => id.startsWith("act:Costly Vampire:"))).toBe(false);
    const rich = handVampireGame(def, { blood: 3 });
    expect(ids(rich.engine.decision())).toContain("act:Costly Vampire:V1:hand:V1");
  });

  it("'+1 hand size while ready' is enforced, and lifts in torpor", () => {
    const def = vdef("Wise Vampire", { ability: "", handSize: { amount: 1, whileReady: true } });
    const { state } = handVampireGame(def);
    expect(handSizeOf(state, "Alice")).toBe(8);
    state.seats[0]!.minions[0]!.inTorpor = true;
    expect(handSizeOf(state, "Alice")).toBe(7);
  });

  it("a bot is never offered the ability or the action", () => {
    const def = vdef("Acting Vampire", { ability: "Gain 1 pool as an action.", action: { directed: false } });
    const { state, engine } = handVampireGame(def);
    const dp = engine.decision()!;
    expect(ids(dp)).toContain(USE(def.name));
    const kept = botOptions(state, engine.registry, dp.options).map((o) => o.id);
    expect(kept.some((id) => id.includes(":hand"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §9.7 group 3: traits (0.12.48)
// ---------------------------------------------------------------------------

/** Walk to Alice's next turn: Carol's discard phase ends, Alice's unlock
 *  sweep runs, and her unlock phase asks her. */
function toAliceUnlock(state: GameState, engine: VtesEngine): void {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.seat = "Carol";
  tf.phase = "discard";
  for (let i = 0; i < 80; i++) {
    const t = state.frames[0]!;
    if (t.kind === "turn" && t.seat === "Alice") return;
    const dp = engine.decision()!;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options.find((o) => o.id === "end") ?? dp.options[0]!;
    engine.choose(pick.id);
  }
  throw new Error("never reached Alice's turn");
}

describe("hand vampire traits (§9.7 group 3)", () => {
  it("reads Blood cursed, Infernal, Seraph and a circle off real vampires", () => {
    const read = (trait: RegExp, what: string): HandVampireDef => {
      const v = handVampireDef(vampire((c) => trait.test(c.text) && "def" in handVampireDef(c), what));
      if (!("def" in v)) throw new Error(v.refused);
      return v.def;
    };
    expect(read(/Blood cursed\./, "a dealable Blood cursed").bloodCursed).toBe(true);
    expect(read(/Infernal\./, "a dealable Infernal").infernal).toBe(true);
    const seraph = read(/Seraph[.:]/, "a dealable Seraph");
    expect(seraph.seraph).toBe(true);
    expect(seraph.ability ?? "").not.toMatch(/^Seraph/);
    expect(read(/Budapest circle\./, "a Budapest Blood Brother").circle).toBe("Budapest");
    // A vampire printing none of them carries none.
    const plain = read(/^Camarilla Prince/, "a dealable prince");
    expect([plain.bloodCursed, plain.infernal, plain.seraph, plain.circle]).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("a Blood cursed vampire is offered no diablerie; a plain one is (p. 41)", () => {
    const setUp = (extra: Partial<HandVampireDef>): string[] => {
      const { state, engine } = handVampireGame(vdef("Cursed Vampire", extra));
      state.seats[1]!.minions[0]!.inTorpor = true;
      return ids(engine.decision()).filter((id) => id.startsWith("diablerize:V1:"));
    };
    expect(setUp({}).length).toBeGreaterThan(0);
    expect(setUp({ bloodCursed: true })).toEqual([]);
  });

  it("an infernal vampire stays locked in the sweep, and its controller may burn 1 pool to unlock it (p. 40)", () => {
    const { state, engine } = handVampireGame(vdef("Infernal Vampire", { infernal: true }));
    state.seats[0]!.minions[0]!.locked = true;
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { locked: true }));
    toAliceUnlock(state, engine);
    const v1 = state.seats[0]!.minions.find((m) => m.id === "V1")!;
    expect(v1.locked).toBe(true);
    expect(state.seats[0]!.minions.find((m) => m.id === "V2")!.locked).toBe(false);
    const pay = ids(engine.decision()).filter((id) => id.includes(":payunlock:"));
    expect(pay).toEqual(["ability:Infernal Vampire:V1:payunlock:V1"]);
    const pool = state.seats[0]!.pool;
    engine.choose(pay[0]!);
    expect(v1.locked).toBe(false);
    expect(state.seats[0]!.pool).toBe(pool - 1);
    // Unlocked: nothing more to buy.
    expect(ids(engine.decision()).some((id) => id.includes(":payunlock:"))).toBe(false);
  });

  it("an infernal vampire's unlock may be bought in torpor, and with the last pool (answer 1)", () => {
    const { state, engine } = handVampireGame(vdef("Infernal Vampire", { infernal: true }));
    Object.assign(state.seats[0]!.minions[0]!, { locked: true, inTorpor: true });
    toAliceUnlock(state, engine);
    state.seats[0]!.pool = 1;
    expect(ids(engine.decision())).toContain("ability:Infernal Vampire:V1:payunlock:V1");
  });

  it("NEGATIVE: a plain vampire unlocks in the sweep and is offered no purchase", () => {
    const { state, engine } = handVampireGame(vdef("Plain Vampire"));
    state.seats[0]!.minions[0]!.locked = true;
    toAliceUnlock(state, engine);
    expect(state.seats[0]!.minions[0]!.locked).toBe(false);
    expect(ids(engine.decision()).some((id) => id.includes(":payunlock:"))).toBe(false);
  });

  it("a slave with no ready Tremere is offered no directed action; one with is (p. 41)", () => {
    const slave = vdef("Slave Gargoyle", {
      clan: "Gargoyle",
      slaveOf: "Tremere",
      ability: "Slave Gargoyle can burn 1 pool from a Methuselah as a Ⓓ action.",
      action: { directed: true },
    });
    const offered = (tremere: Partial<MinionState> | null): string[] => {
      const { state, engine } = handVampireGame(slave);
      if (tremere) state.seats[0]!.minions.push(makeMinion("V2", "Alice", { clan: "Tremere", ...tremere }));
      return ids(engine.decision());
    };
    const free = offered({});
    expect(free).toContain("bleed:V1");
    expect(free.filter((id) => id.startsWith("act:Slave Gargoyle:V1:hand:V1:"))).toHaveLength(2);
    for (const barred of [offered(null), offered({ inTorpor: true })]) {
      expect(barred).not.toContain("bleed:V1");
      expect(barred.some((id) => id.startsWith("act:Slave Gargoyle:"))).toBe(false);
      // Undirected actions stay.
      expect(barred).toContain("hunt:V1");
    }
  });

  it("NEGATIVE: a free vampire with no Tremere keeps its directed actions", () => {
    const { engine } = handVampireGame(vdef("Free Gargoyle", { clan: "Gargoyle" }));
    expect(ids(engine.decision())).toContain("bleed:V1");
  });

  /** Alice's Tremere V2 bleeds Bob; Bob's W blocks; walk to the question. */
  function blockedTremere(withSlave: boolean): { state: GameState; engine: VtesEngine } {
    const { state, engine } = handVampireGame(
      vdef(withSlave ? "Slave Gargoyle" : "Free Gargoyle", { clan: "Gargoyle", ...(withSlave ? { slaveOf: "Tremere" } : {}) }),
    );
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { clan: "Tremere" }));
    engine.choose("bleed:V2");
    for (let i = 0; i < 40; i++) {
      const dp = engine.decision()!;
      if (state.frames.some((f) => f.kind === "combat")) return { state, engine };
      if (dp.options.some((o) => o.id.includes(":slaveSwap:"))) return { state, engine };
      const block = dp.options.find((o) => o.id === "block:W");
      engine.choose(block ? block.id : dp.options.some((o) => o.id === "pass") ? "pass" : dp.options[0]!.id);
    }
    throw new Error("the block never resolved");
  }

  it("a blocked Tremere's controller may lock a slave to fight the blocker instead (p. 41)", () => {
    const { state, engine } = blockedTremere(true);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(ids(dp).sort()).toEqual(["choice:Slave:V2:slaveSwap:V1", "choice:Slave:V2:slaveSwap:fight"]);
    expect(state.frames.some((f) => f.kind === "combat")).toBe(false);
    engine.choose("choice:Slave:V2:slaveSwap:V1");
    const find = (id: string): MinionState => state.seats[0]!.minions.find((m) => m.id === id)!;
    expect(find("V1").locked).toBe(true);
    expect(find("V2").locked).toBe(false);
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" && [cf.acting, cf.opposing]).toEqual(["V1", "W"]);
  });

  it("declining the swap fights as normal, the Tremere against the blocker", () => {
    const { state, engine } = blockedTremere(true);
    engine.choose("choice:Slave:V2:slaveSwap:fight");
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" && [cf.acting, cf.opposing]).toEqual(["V2", "W"]);
  });

  it("NEGATIVE: with no slave, a blocked Tremere is asked nothing and fights", () => {
    const { state, engine } = blockedTremere(false);
    expect(ids(engine.decision()).some((id) => id.includes(":slaveSwap:"))).toBe(false);
    const cf = state.frames.find((f) => f.kind === "combat");
    expect(cf?.kind === "combat" && cf.acting).toBe("V2");
  });

  it("reads 'Tremere slave' as a sentence and as a prefix", () => {
    const sentence = handVampireDef(vampire((c) => /Tremere slave\./.test(c.text) && "def" in handVampireDef(c), "a dealable slave"));
    expect("def" in sentence && sentence.def.slaveOf).toBe("Tremere");
    const prefix = handVampireDef(vampire((c) => /Tremere slave:/.test(c.text), "a 'Tremere slave:' vampire"));
    if (!("def" in prefix)) throw new Error(prefix.refused);
    expect(prefix.def.slaveOf).toBe("Tremere");
    expect(prefix.def.ability ?? "").not.toMatch(/slave/);
  });

  it("the Seraph and infernal tags ride on the crypt entry", () => {
    const { state } = handVampireGame(vdef("Tagged Vampire", { seraph: true, infernal: true, blackHand: true }));
    expect(state.seats[0]!.minions[0]!.attached[0]!.tags.sort()).toEqual(["blackHand", "infernal", "seraph"]);
  });
});

// ---------------------------------------------------------------------------
// §9.7 group 4: loosenings enforced through built statics (0.12.50)
// ---------------------------------------------------------------------------

describe("hand vampire loosenings (§9.7 group 4)", () => {
  const read = (name: string): HandVampireDef => {
    const v = handVampireDef(vampire((c) => c.name === name, name));
    if (!("def" in v)) throw new Error(v.refused);
    return v.def;
  };

  it("reads each family off a real vampire", () => {
    // Gem Ghastly, the first example here, is built since Bundle F wave F10;
    // Philip prints the same "You and …" Ventrue clause.
    expect(read("Philip van Vermeer IV (G2)").playsAs).toEqual({ clans: ["Ventrue"], controllerToo: true });
    expect(read("Abraham Mellon (G6)").playsAs).toEqual({ clans: ["Tremere"] });
    expect(read("Lisandro Giovanni (G3)").playsAs?.clans).toEqual(["Samedi", "Ventrue antitribu"]);
    expect(read("Karl Schrekt (G6)").playsAs).toEqual({ titles: ["justicar"] });
    // Ingrid Rossler ("+2 transfers") was read here until Bundle H wave H1
    // built her as a real card; Len prints the same sentence with +1.
    expect(read("Len Konopka (G3)").transfers).toBe(1);
    expect(read("Justine, Elder of Dallas (G1)").noLockForBlocking).toEqual({ vampireCapacityAtMost: 3 });
    // Aristotle de Laurent ("each Methuselah gets +1") was read here until
    // Bundle F wave F2b built him as a real card; Jan is the same family.
    expect(read("Jan Pieterzoon (G2)").handSizeAura).toEqual({ amount: -1, who: "each", whileReady: true });
    expect(read("High Priest Angra Mainyu (G2)").handSizeAura).toEqual({ amount: -1, who: "prey", whileReady: true });
    expect(read("Henri Lavenant (G3)").handSizeAura).toEqual({ amount: 1, who: "you", whileInCombat: true });
    // "Draw back up to your hand size afterward" is p. 7, not a loosening.
    // Uchenna was read here until Bundle K wave K4 built him as a real card;
    // Katherine prints the same sentence.
    expect("def" in handVampireDef(vampire((c) => c.name === "Katherine Stoddard (G3)", "Katherine"))).toBe(true);
  });

  it("plays as a clan: his own cards, and with 'You and', his Methuselah's masters", () => {
    const own = handVampireGame(vdef("Clan Vampire", { clan: "Malkavian", playsAs: { clans: ["Tremere"] } }));
    const m = own.state.seats[0]!.minions[0]!;
    expect(meetsClanAsThough(m, ["Tremere"])).toBe(true);
    expect(meetsClanAsThough(m, ["Tremere"], true)).toBe(false);
    expect(meetsClanAsThough(m, ["Ventrue"])).toBe(false);
    const you = handVampireGame(vdef("You Vampire", { clan: "Malkavian", playsAs: { clans: ["Ventrue"], controllerToo: true } }));
    expect(meetsClanAsThough(you.state.seats[0]!.minions[0]!, ["Ventrue"], true)).toBe(true);
    const karl = handVampireGame(vdef("Title Vampire", { playsAs: { titles: ["justicar"] } }));
    expect(meetsTitleAsThough(karl.state.seats[0]!.minions[0]!, ["justicar"])).toBe(true);
    expect(meetsTitleAsThough(karl.state.seats[0]!.minions[0]!, ["prince"])).toBe(false);
  });

  it("+N transfers if ready at the start of the influence phase; none in torpor", () => {
    const transfers = (torpor: boolean): number => {
      const { state, engine } = handVampireGame(vdef("Transfer Vampire", { transfers: 2 }), { inTorpor: torpor });
      engine.choose("end");
      const tf = state.frames[0]!;
      return tf.kind === "turn" ? tf.transfersLeft : -1;
    };
    expect(transfers(false)).toBe(3);
    expect(transfers(true)).toBe(1);
  });

  it("does not lock for blocking a vampire of capacity 3 or less; locks for a bigger one", () => {
    const blockerLockedAfter = (actorCapacity: number): boolean => {
      const { state, engine } = handVampireGame(vdef("Durable Blocker", { noLockForBlocking: { vampireCapacityAtMost: 3 } }), {
        capacity: actorCapacity,
      });
      // Move the crypt entry onto Bob's W: W blocks Alice's bleed.
      const w = state.seats[1]!.minions.find((x) => x.id === "W")!;
      w.attached.push(state.seats[0]!.minions[0]!.attached.pop()!);
      engine.choose("bleed:V1");
      for (let i = 0; i < 40; i++) {
        if (state.frames.some((f) => f.kind === "combat")) return w.locked;
        const dp = engine.decision()!;
        const block = dp.options.find((o) => o.id === "block:W");
        engine.choose(block ? block.id : dp.options.some((o) => o.id === "pass") ? "pass" : dp.options[0]!.id);
      }
      throw new Error("no combat");
    };
    expect(blockerLockedAfter(3)).toBe(false);
    expect(blockerLockedAfter(4)).toBe(true);
  });

  it("hand-size auras: each Methuselah, your prey, and while in combat", () => {
    const sizes = (aura: NonNullable<HandVampireDef["handSizeAura"]>, v1: Partial<MinionState> = {}): number[] => {
      const { state } = handVampireGame(vdef("Aura Vampire", { handSizeAura: aura }), v1);
      return ["Alice", "Bob", "Carol"].map((s) => handSizeOf(state, s));
    };
    expect(sizes({ amount: 1, who: "each", whileReady: true })).toEqual([8, 8, 8]);
    expect(sizes({ amount: 1, who: "each", whileReady: true }, { inTorpor: true })).toEqual([7, 7, 7]);
    expect(sizes({ amount: -1, who: "prey", whileReady: true })).toEqual([7, 6, 7]);
    expect(sizes({ amount: 1, who: "you", whileInCombat: true })).toEqual([7, 7, 7]);
    const { state } = handVampireGame(vdef("Aura Vampire", { handSizeAura: { amount: 1, who: "you", whileInCombat: true } }));
    state.frames.push({ kind: "combat", acting: "V1", opposing: "W" } as unknown as GameState["frames"][number]);
    expect(handSizeOf(state, "Alice")).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// The wire
// ---------------------------------------------------------------------------

describe("who is sent a hand vampire's def", () => {
  it("not while it is face down in another seat's crypt or uncontrolled region; once it is in play", () => {
    const def = vdef("Secret Vampire", { ability: "Gain 1 pool." });
    const state = threeSeatGame();
    state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
    const hidden = makeMinion("B9", "Bob", { name: def.name, blood: 0 });
    state.seats[1]!.uncontrolled = [{ card: hidden, counters: 0 }];
    const book = new AliasBook();
    const sent = (seat: string): GameState => book.state(redactFor(state, seat), seat);
    expect(sent("Alice").handPlay?.vampires?.[String(def.id)]).toBeUndefined();
    expect(JSON.stringify(sent("Alice"))).not.toContain("Secret Vampire");
    expect(sent("Bob").handPlay?.vampires?.[String(def.id)]?.name).toBe(def.name);
    state.seats[1]!.uncontrolled = [];
    state.seats[1]!.minions.push({ ...hidden, blood: 5 });
    expect(sent("Alice").handPlay?.vampires?.[String(def.id)]?.name).toBe(def.name);
  });
});
