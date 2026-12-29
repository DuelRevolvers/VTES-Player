/**
 * Bundle K, wave K8: Charming Lobby (100334), docs/laibon-design.md §2, §8.
 *
 * "+1 stealth political action. [pre] This vampire calls a referendum listed
 *  on a political action card in your hand (play that card) or allowed by an
 *  effect in play. If the referendum passes, then the next referendum called
 *  by any vampire thereafter passes automatically. [PRE] As above, and this
 *  vampire gains 2 votes in that first referendum."
 */

import { describe, expect, it } from "vitest";
import type {
  GameState,
  LegalOption,
  MinionState,
  PermanentInPlay,
  ReferendumFrame,
} from "../../src/engine/index.ts";
import {
  VtesEngine,
  currentStealth,
  effectiveTitle,
  handCount,
  handSizeOf,
  playedByHand,
  redactFor,
  viewFor,
} from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, can, drive, events, give, ids, must, offered, pick, seat, stock } from "./block-combat.ts";

const LOBBY = "Charming Lobby";
const FLUX = "Political Flux";
const KRC = "Kine Resources Contested";

type Tweak = (s: GameState) => void;

const actionOf = (s: GameState) => {
  const f = s.frames.find((x) => x.kind === "action");
  return f?.kind === "action" ? f : undefined;
};
const refOf = (s: GameState): ReferendumFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "referendum");
  return f?.kind === "referendum" ? f : undefined;
};
const called = (s: GameState) => (): boolean => events(s, "ReferendumCalled").length > 0;
const over = (s: GameState) => (): boolean => s.frames.length === 1;
const at = (engine: VtesEngine, who: string, window: string) => (): boolean =>
  engine.decision()?.seat === who && engine.decision()?.window === window;
const result = (s: GameState) => events(s, "ReferendumResolved").at(-1);
const inHand = (s: GameState, who: string): string[] => seat(s, who).hand.map((c) => c.name);
const ash = (s: GameState, who: string): string[] => (seat(s, who).ashHeap ?? []).map((c) => c.name);
const played = (s: GameState): string[] => events(s, "CardPlayed").map((e) => e.name);
const plays = (engine: VtesEngine, prefix = `play:${LOBBY}`): Extract<LegalOption, { kind: "playCard" }>[] =>
  (engine.decision()?.options ?? []).flatMap((o) => (o.kind === "playCard" && o.id.startsWith(prefix) ? [o] : []));
/** The referendums that Lobby offers this vampire. */
const callable = (engine: VtesEngine, minion = "V1"): string[] => [
  ...new Set(plays(engine).filter((o) => o.minion === minion).map((o) => o.calls!.name)),
];
/** Take Lobby at this level for the referendum of this card. */
function lobby(engine: VtesEngine, card: string, level = "basic", minion = "V1"): void {
  const o = plays(engine).find((x) => x.mode === level && x.minion === minion && x.calls?.name === card);
  if (!o) throw new Error(`no Lobby for ${card} at ${level}: ${ids(engine).join(", ")}`);
  pick(engine, o.id);
}

/** Alice's V1 has Presence, and holds Lobby, then these cards. */
function table(cards: string[], tweak: Tweak = () => {}) {
  return board((s) => {
    Object.assign(must(s, "V1"), { disciplines: { pre: "superior" } });
    seat(s, "Alice").hand = [];
    give(s, "Alice", LOBBY, ...cards);
    stock(s, "Alice", 9);
    tweak(s);
  });
}
const inPlay = (s: GameState, who: string, name: string, id = name): PermanentInPlay => {
  const h = testRegistry[name]!;
  const aura = cardSpecs.find((x) => x.name === name)?.permanent?.aura;
  const p: PermanentInPlay = {
    card: { id, name },
    controller: who,
    owner: who,
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
    ...(aura ? { aura } : {}),
  };
  seat(s, who).permanents.push(p);
  return p;
};
const vote = (engine: VtesEngine, source: string): number => {
  const o = (engine.decision()?.options ?? []).find((x) => x.id.startsWith(`vote:${source}`));
  return o?.kind === "castVote" ? o.count : 0;
};

/** The set-up at which every rule below starts: V1's Lobby for the first
 *  card, up to Alice's first polling decision. */
function lobbied(card = FLUX, level = "basic", tweak: Tweak = () => {}) {
  const g = table([card], tweak);
  lobby(g.engine, card, level);
  drive(g.engine, at(g.engine, "Alice", "referendum.polling"));
  return g;
}

// ---------------------------------------------------------------------------
// What can be chosen, and when
// ---------------------------------------------------------------------------

describe("Charming Lobby: the choice", () => {
  it("[RTR 19991001] offers each political action card in hand as the action is announced", () => {
    const { engine } = table([FLUX, KRC, "Conditioning"]);
    expect(callable(engine)).toEqual([FLUX, KRC]);
    expect(new Set(plays(engine).map((o) => o.mode))).toEqual(new Set(["basic", "superior"]));
  });

  it("two copies of a card are one choice", () => {
    const { engine } = table([KRC, KRC, FLUX]);
    expect(plays(engine).filter((o) => o.mode === "basic").map((o) => o.calls!.name)).toEqual([KRC, FLUX]);
  });

  it("a vampire with basic Presence has the first line only, and one without it has none", () => {
    const basic = table([FLUX], (s) => Object.assign(must(s, "V1"), { disciplines: { pre: "basic" } }));
    expect(new Set(plays(basic.engine).map((o) => o.mode))).toEqual(new Set(["basic"]));
    const none = table([FLUX], (s) => Object.assign(must(s, "V1"), { disciplines: { dom: "superior" } }));
    expect(plays(none.engine)).toEqual([]);
  });

  it("NEGATIVE: not with nothing to call", () => {
    expect(plays(table([]).engine)).toEqual([]);
    expect(plays(table(["Conditioning"]).engine)).toEqual([]);
    // Two of them: Lobby "is not a political action card" [LSJ 20050407].
    expect(plays(table([LOBBY]).engine)).toEqual([]);
  });

  it("NEGATIVE: one political action a turn (p. 24), and not the same card twice in one (p. 20)", () => {
    const spent = table([FLUX], (s) => Object.assign(must(s, "V1"), { calledPoliticalThisTurn: true }));
    expect(plays(spent.engine)).toEqual([]);
    const again = table([FLUX], (s) => must(s, "V1").playedSinceUnlock.push(LOBBY));
    expect(plays(again.engine)).toEqual([]);
  });

  it("NEGATIVE: not where the vampire can't attempt political actions (Beyond Reproach)", () => {
    const { engine } = table([FLUX], (s) => {
      Object.assign(must(s, "V1"), { title: "primogen", sect: "camarilla" });
      inPlay(s, "Bob", "Beyond Reproach");
    });
    expect(plays(engine)).toEqual([]);
  });

  it("requirements apply [ANK 20220704]: a card that V1 can't play isn't offered", () => {
    // "Requires a titled Camarilla vampire", and costs 1 blood.
    const iron = "Camarilla's Iron Fist";
    const prince: Tweak = (s) => Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" });
    expect(callable(table([iron, FLUX]).engine)).toEqual([FLUX]);
    expect(callable(table([iron, FLUX], prince).engine)).toEqual([iron, FLUX]);
    // …and the cost: "Requires an Independent or Anarch vampire with
    // capacity 5 or more", for 2 blood.
    const reckless = (over: Partial<MinionState>) =>
      callable(table(["Reckless Agitation", FLUX], (s) => Object.assign(must(s, "V1"), { sect: "independent", ...over })).engine);
    expect(reckless({ blood: 2 })).toEqual(["Reckless Agitation", FLUX]);
    expect(reckless({ blood: 1 })).toEqual([FLUX]);
    expect(reckless({ capacity: 4, blood: 4 })).toEqual([FLUX]);
  });

  it("a limit on playing the card at all applies too", () => {
    const { engine } = table([FLUX, KRC], (s) => {
      (s.frames[0] as unknown as { barredNames: string[] }).barredNames = [KRC];
    });
    expect(callable(engine)).toEqual([FLUX]);
  });

  it("so does a card on the vampire that stops them from playing one", () => {
    const { engine } = table([FLUX], (s) => {
      attach(s, "V1", "bar", "Blood Doll", { statics: { cannotPlayCardTypes: ["politicalAction"] } });
      inPlay(s, "Bob", "Rumors of Gehenna", "RG");
    });
    expect(callable(engine)).toEqual(["Rumors of Gehenna"]);
  });

  it("NEGATIVE: no card that isn't a political action card, of every one in the pool", () => {
    const others = Object.values(testRegistry).filter((h) => !h.isPoliticalAction && h.name !== LOBBY).map((h) => h.name);
    expect(others.length).toBeGreaterThan(500);
    const { engine } = table([FLUX, ...others]);
    expect(callable(engine)).toEqual([FLUX]);
  });

  it("\"as if she were\" meets no requirement of a card that isn't played normally [LSJ 20050119] [ANK 20180628]", () => {
    // "You and Mata Hari can play cards requiring a sect and/or clan as if
    // she were of that required sect and/or clan."
    const card = "Reckless Agitation";
    const { engine } = table([card, FLUX], (s) => {
      asVampire(s, "V1", "Mata Hari (G4)");
      must(s, "V1").sect = "camarilla";
    });
    expect(offered(engine, `play:${card}`)).toBe(true);
    expect(callable(engine)).toEqual([FLUX]);
    // A sect of her own does.
    const real = table([card, FLUX], (s) => {
      asVampire(s, "V1", "Mata Hari (G4)");
      must(s, "V1").sect = "independent";
    });
    expect(callable(real.engine)).toEqual([card, FLUX]);
  });

  it("NEGATIVE: not a card stored in play, which is only played \"as if from hand\" [ANK 20201029]", () => {
    const { engine } = table([FLUX], (s) => {
      attach(s, "V1", "GIFT", "Gift of Proteus", { stored: [{ id: "K9", name: KRC }], storedFaceUp: true });
    });
    expect(callable(engine)).toEqual([FLUX]);
  });

  it("an ally that plays cards \"as a vampire\" can use it [RTR 20020501]", () => {
    const { state, engine } = table([FLUX], (s) => {
      seat(s, "Alice").minions = [makeAlly("GHOUL", "Alice", 3, { playsAsVampire: { pre: "basic" } })];
    });
    expect(callable(engine, "GHOUL")).toEqual([FLUX]);
    // It can't play the political action card itself (p. 24).
    expect(offered(engine, `play:${FLUX}`)).toBe(false);
    lobby(engine, FLUX, "basic", "GHOUL");
    drive(engine, over(state), ["vote:caller:for"]);
    expect(events(state, "ReferendumCalled").map((e) => e.cardName)).toEqual([FLUX]);
    expect(result(state)?.passed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The action, and the card set aside
// ---------------------------------------------------------------------------

describe("Charming Lobby: the action", () => {
  it("is an undirected +1 stealth political action, and uses up the vampire's one", () => {
    const { state, engine } = table([FLUX]);
    lobby(engine, FLUX);
    drive(engine, () => actionOf(state) !== undefined);
    const af = actionOf(state)!;
    expect(currentStealth(state, af.actionId)).toBe(1);
    expect(af).toMatchObject({ political: true, directed: false, target: null });
    expect(must(state, "V1").calledPoliticalThisTurn).toBe(true);
    expect(events(state, "ActionAnnounced")[0]).toMatchObject({ cardName: LOBBY, cardTypes: ["action", "politicalAction"] });
    // What it calls is announced as set aside, and not named.
    expect(events(state, "ActionAnnounced")[0]!.callsReferendumOf).toBeUndefined();
  });

  it("the chosen card is set aside before Lobby is replaced [LSJ 20101210], and stays in the hand", () => {
    const { state, engine } = table([FLUX, KRC, ...Array<string>(5).fill("Conditioning")]);
    expect(handCount(state, "Alice")).toBe(8);
    seat(state, "Alice").hand.pop();
    lobby(engine, FLUX);
    drive(engine, () => actionOf(state) !== undefined);
    expect(seat(state, "Alice").setAside?.card.name).toBe(FLUX);
    expect(inHand(state, "Alice")).not.toContain(FLUX);
    // 7 cards, with the one that replaced Lobby. Were it out of the hand,
    // an eighth would have been drawn.
    expect(handCount(state, "Alice")).toBe(handSizeOf(state, "Alice"));
    expect(events(state, "CardSetAside")).toEqual([{ type: "CardSetAside", seat: "Alice" }]);
    // It isn't played yet.
    expect(played(state)).toEqual([LOBBY]);
  });

  it("a hand that's refilled while it's set aside counts it", () => {
    const { state, engine } = table([FLUX], (s) => give(s, "Alice", ...Array<string>(5).fill("Conditioning")));
    lobby(engine, FLUX);
    drive(engine, () => actionOf(state) !== undefined);
    engine.drawUpToHandSize("Alice");
    expect(handCount(state, "Alice")).toBe(7);
    expect(seat(state, "Alice").hand).toHaveLength(6);
  });

  it("a hand size that changes while it's set aside counts it too, up and down", () => {
    const change = (handSize: number) => {
      const { state, engine } = table([FLUX], (s) => {
        give(s, "Alice", ...Array<string>(5 + handSize).fill("Conditioning"));
        inPlay(s, "Alice", "Rumors of Gehenna", "size").statics = { handSize };
      });
      lobby(engine, FLUX);
      drive(engine, () => actionOf(state) !== undefined);
      expect(handCount(state, "Alice")).toBe(7 + handSize);
      engine.burnPermanent("size");
      return { state, engine };
    };
    expect(handCount(change(-1).state, "Alice")).toBe(7);
    // One card over: a discard, and never of the card that's set aside.
    const { state, engine } = change(1);
    expect(engine.decision()).toMatchObject({ seat: "Alice", window: "choice" });
    expect(ids(engine)).toHaveLength(7);
    expect(ids(engine).join()).not.toContain("Alice-h1");
    engine.choose(ids(engine)[0]!);
    expect(handCount(state, "Alice")).toBe(7);
    expect(engine.decision()!.window).not.toBe("choice");
  });

  it("nothing can discard or play the card that's set aside", () => {
    const { state, engine } = table([FLUX]);
    lobby(engine, FLUX);
    drive(engine, () => actionOf(state) !== undefined);
    const id = seat(state, "Alice").setAside!.card.id;
    expect(() => engine.discardFromHand("Alice", id, false)).toThrow();
  });

  it("blocked: the card stays in the hand, in its place [ANK 20220704]", () => {
    const { state, engine } = table([KRC, FLUX, "Conditioning"], (s) => {
      attach(s, "M", "EYE", "Leather Jacket", { statics: { intercept: 1 } });
      seat(s, "Alice").library = [];
    });
    lobby(engine, FLUX);
    drive(engine, over(state), ["block:M"]);
    expect(events(state, "ReferendumCalled")).toEqual([]);
    expect(inHand(state, "Alice")).toEqual([KRC, FLUX, "Conditioning"]);
    expect(seat(state, "Alice").setAside).toBeUndefined();
    expect(events(state, "SetAsideReturned")).toHaveLength(1);
    expect(ash(state, "Alice")).toEqual([LOBBY]);
    expect(played(state)).toEqual([LOBBY]);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
  });

  it("canceled as played (Direct Intervention): the card stays in the hand", () => {
    const { state, engine } = table([FLUX], (s) => {
      give(s, "Bob", "Direct Intervention");
      seat(s, "Alice").library = [];
    });
    lobby(engine, FLUX);
    drive(engine, over(state), ["play:Direct Intervention"]);
    expect(played(state)).toEqual([LOBBY, "Direct Intervention"]);
    expect(inHand(state, "Alice")).toEqual([FLUX]);
    expect(must(state, "V1").locked).toBe(false);
  });

  it("the vampire is burned as Lobby is played, so it fails: the card stays in the hand", () => {
    const { state, engine } = table([FLUX], (s) => void (seat(s, "Alice").library = []));
    lobby(engine, FLUX);
    engine.burnMinion("V1");
    drive(engine, () => events(state, "CardFailed").length > 0);
    expect(inHand(state, "Alice")).toEqual([FLUX]);
    expect(seat(state, "Alice").setAside).toBeUndefined();
    expect(ash(state, "Alice")).toContain(LOBBY);
  });

  it("a blocked action that goes on as if unblocked (Go-getter) still calls it", () => {
    const { state, engine } = table([FLUX, "Go-getter"], (s) => {
      // "Requires a Ravnos".
      Object.assign(must(s, "V1"), { clan: "Ravnos", disciplines: { pre: "basic", obf: "superior" } });
      attach(s, "M", "EYE", "Leather Jacket", { statics: { intercept: 1 } });
    });
    lobby(engine, FLUX);
    drive(engine, called(state), ["play:Go-getter:superior", "block:M"]);
    expect(played(state)).toEqual([LOBBY, "Go-getter", FLUX]);
    expect(refOf(state)).toMatchObject({ cardName: FLUX, calledThrough: LOBBY });
  });
});

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

describe("Charming Lobby: the referendum", () => {
  it("the chosen card is played as the action succeeds, and calls its own referendum [ANK 20220704]", () => {
    const { state, engine } = lobbied();
    expect(events(state, "CardPlayed").map((e) => [e.name, e.through])).toEqual([
      [LOBBY, undefined],
      [FLUX, LOBBY],
    ]);
    const order = state.eventLog.map((e) => e.type);
    expect(order.lastIndexOf("CardPlayed")).toBeGreaterThan(order.indexOf("ActionResolved"));
    expect(order.lastIndexOf("CardPlayed")).toBeLessThan(order.indexOf("ReferendumCalled"));
    expect(refOf(state)).toMatchObject({ cardName: FLUX, calledThrough: LOBBY, callingMinion: "V1", caller: "Alice" });
    expect(refOf(state)!.terms).not.toEqual({});
    drive(engine, over(state), ["vote:caller:for"]);
    expect(state.nextOustPool).toBeDefined();
    expect(ash(state, "Alice").sort()).toEqual([LOBBY, FLUX].sort());
  });

  it("gives the card's own vote, and no card vote after it", () => {
    const { state, engine } = lobbied(FLUX, "basic", (s) => give(s, "Alice", KRC));
    expect(vote(engine, "caller:for")).toBe(1);
    expect(offered(engine, "vote:card:")).toBe(true);
    pick(engine, "vote:caller:for");
    drive(engine, at(engine, "Alice", "referendum.polling"));
    expect(offered(engine, "vote:card:")).toBe(false);
    expect(offered(engine, "vote:caller")).toBe(false);
    void state;
  });

  it("NEGATIVE: a second Lobby can't be burned for a vote [LSJ 20050407]", () => {
    const { engine } = lobbied(FLUX, "basic", (s) => give(s, "Alice", LOBBY));
    expect(offered(engine, "vote:card:")).toBe(false);
    const own = lobbied(FLUX, "basic", (s) => give(s, "Alice", KRC, LOBBY));
    expect(ids(own.engine).filter((x) => x.startsWith("vote:card:") && x.endsWith(":for"))).toHaveLength(1);
  });

  it("[PRE] this vampire gains 2 votes, and [pre] none", () => {
    expect(vote(lobbied(FLUX, "basic").engine, "V1:for")).toBe(0);
    expect(vote(lobbied(FLUX, "superior").engine, "V1:for")).toBe(2);
    // The vampire's own, with a title's.
    const prince = lobbied(FLUX, "superior", (s) => Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" }));
    expect(vote(prince.engine, "V1:for")).toBe(4);
  });

  it("the 2 votes are for \"that first referendum\" alone", () => {
    const { state, engine } = lobbied(FLUX, "superior");
    drive(engine, over(state), ["vote:V1:for", "vote:caller:for"]);
    expect(result(state)).toMatchObject({ passed: true, votesFor: 3 });
    state.frames = [state.frames[0]!];
    delete state.nextReferendumAutoPasses;
    Object.assign(must(state, "V1"), { locked: false, calledPoliticalThisTurn: false });
    give(state, "Alice", KRC);
    pick(engine, `play:${KRC}`);
    drive(engine, at(engine, "Alice", "referendum.polling"));
    expect(vote(engine, "V1:for")).toBe(0);
  });

  it("nobody can cancel it as it's played [LSJ 20090113-3]", () => {
    const { state, engine } = table([FLUX], (s) => give(s, "Bob", "Direct Intervention"));
    lobby(engine, FLUX);
    let asked = 0;
    drive(engine, () => {
      const top = state.frames.at(-1);
      if (top?.kind === "cardPlay" && top.card.name === FLUX) throw new Error("an as-played window");
      if (offered(engine, "play:Direct Intervention") && actionOf(state)) asked++;
      return called(state)();
    });
    expect(asked).toBe(0);
  });

  it("is replaced, once for each of the two cards", () => {
    const { state, engine } = table([FLUX, ...Array<string>(5).fill("Conditioning")]);
    expect(handCount(state, "Alice")).toBe(7);
    lobby(engine, FLUX);
    drive(engine, at(engine, "Alice", "referendum.polling"));
    expect(seat(state, "Alice").library).toHaveLength(7);
    expect(handCount(state, "Alice")).toBe(7);
  });

  it("pays the card's own cost as it's played, and not before", () => {
    const iron = "Camarilla's Iron Fist";
    const { state, engine } = table([iron], (s) => Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" }));
    expect(plays(engine)[0]!.more).toEqual({ blood: 1, pool: 0 });
    lobby(engine, iron);
    drive(engine, () => actionOf(state) !== undefined);
    expect(blood(state, "V1")).toBe(7);
    drive(engine, called(state));
    expect(blood(state, "V1")).toBe(6);
  });

  it("its cost isn't the action's cost [LSJ 20091021]: only Lobby pays what political actions cost more", () => {
    const iron = "Camarilla's Iron Fist";
    const { state, engine } = table([iron], (s) => {
      Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" });
      inPlay(s, "Bob", "Bureaucratic Overload");
    });
    const o = plays(engine)[0]!;
    // "Political actions cost 1 additional blood": Lobby's action is one.
    expect([o.cost?.blood, o.more?.blood]).toEqual([1, 1]);
    lobby(engine, iron);
    drive(engine, called(state));
    expect(events(state, "BloodBurned").map((e) => e.amount)).toEqual([1, 1]);
    expect(blood(state, "V1")).toBe(5);
  });

  it("no room for both costs: the card isn't offered", () => {
    const iron = "Camarilla's Iron Fist";
    const { engine } = table([iron], (s) => {
      Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla", blood: 1 });
      inPlay(s, "Bob", "Bureaucratic Overload");
    });
    expect(callable(engine)).toEqual(["Bureaucratic Overload"]);
  });

  it("its requirements aren't the action's [LSJ 20100725]", () => {
    const { state, engine } = table(["Camarilla's Iron Fist"], (s) =>
      Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" }),
    );
    lobby(engine, "Camarilla's Iron Fist");
    drive(engine, () => actionOf(state) !== undefined);
    const e = events(state, "ActionAnnounced")[0]!;
    expect(e.cardDisciplines).toEqual(["pre"]);
    expect(JSON.stringify(e)).not.toMatch(/Iron Fist|camarilla|prince/);
    expect(testRegistry[LOBBY]!.requiresTitles?.() ?? []).toEqual([]);
    expect(testRegistry[LOBBY]!.requiresSects?.() ?? []).toEqual([]);
  });

  it("can't be paid for any more: no referendum, the card stays, and nothing passes automatically (§5 question 20)", () => {
    const iron = "Camarilla's Iron Fist";
    const { state, engine } = table([iron], (s) => {
      Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla", blood: 1 });
      seat(s, "Alice").library = [];
    });
    lobby(engine, iron);
    drive(engine, () => actionOf(state) !== undefined);
    must(state, "V1").blood = 0;
    drive(engine, over(state));
    expect(events(state, "ActionResolved")[0]!.success).toBe(true);
    expect(events(state, "ReferendumNotCalled")).toHaveLength(1);
    expect(events(state, "ReferendumCalled")).toEqual([]);
    expect(played(state)).toEqual([LOBBY]);
    expect(inHand(state, "Alice")).toEqual([iron]);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
  });

  it("isn't allowed any more: the same, with a title lost during the action", () => {
    const iron = "Camarilla's Iron Fist";
    const { state, engine } = table([iron], (s) => {
      Object.assign(must(s, "V1"), { title: "prince", sect: "camarilla" });
      seat(s, "Alice").library = [];
    });
    lobby(engine, iron);
    drive(engine, () => actionOf(state) !== undefined);
    must(state, "V1").title = null;
    drive(engine, over(state));
    expect(events(state, "ReferendumNotCalled")).toHaveLength(1);
    expect(inHand(state, "Alice")).toEqual([iron]);
    expect(blood(state, "V1")).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Cards that a passed referendum leaves in play
// ---------------------------------------------------------------------------

describe("Charming Lobby: cards that go into play", () => {
  const sure: Tweak = (s) => void s;

  it("Overseer goes on the acting vampire, as when it's played itself", () => {
    const { state, engine } = table(["Overseer"], (s) =>
      Object.assign(must(s, "V1"), { sect: "laibon", clan: "Guruhi" }),
    );
    lobby(engine, "Overseer", "superior");
    drive(engine, over(state), ["vote:caller:for", "vote:V1:for"]);
    expect(result(state)?.passed).toBe(true);
    expect(effectiveTitle(must(state, "V1"))).toBe("magaji");
    expect(must(state, "V1").attached.map((p) => p.card.name)).toContain("Overseer");
    // One card, in one place.
    expect(ash(state, "Alice")).toEqual([LOBBY]);
    expect(inHand(state, "Alice")).not.toContain("Overseer");
  });

  it("a Praxis Seizure makes the acting vampire prince, and burns if the referendum fails", () => {
    const praxis = "Praxis Seizure: Athens";
    const go = (prefer: string[]) => {
      const g = table([praxis], (s) => Object.assign(must(s, "V1"), { sect: "camarilla" }));
      lobby(g.engine, praxis);
      drive(g.engine, over(g.state), prefer);
      return g.state;
    };
    const won = go(["vote:caller:for"]);
    expect(must(won, "V1")).toMatchObject({ title: "prince", titleCity: "Athens" });
    expect(ash(won, "Alice")).toEqual([LOBBY]);
    const lost = go([]);
    expect(must(lost, "V1").title).toBeNull();
    expect(ash(lost, "Alice").sort()).toEqual([LOBBY, praxis].sort());
    // "If the referendum PASSES".
    expect(lost.nextReferendumAutoPasses).toBeUndefined();
  });

  it("Rumors of Gehenna goes into play, and Political Flux changes the next oust", () => {
    const { state, engine } = table(["Rumors of Gehenna"], sure);
    lobby(engine, "Rumors of Gehenna");
    drive(engine, over(state), ["vote:caller:for"]);
    const all = state.seats.flatMap((s) => s.permanents.map((p) => p.card.name));
    expect(all).toEqual(["Rumors of Gehenna"]);
    expect(ash(state, "Alice")).toEqual([LOBBY]);
  });
});

// ---------------------------------------------------------------------------
// An effect in play
// ---------------------------------------------------------------------------

describe("Charming Lobby: a referendum allowed by an effect in play", () => {
  it("burns a card that any vampire can call a referendum to burn, whoever controls it", () => {
    const { state, engine } = table([], (s) => inPlay(s, "Bob", "Rumors of Gehenna", "RG"));
    const o = plays(engine)[0]!;
    expect(o.calls).toMatchObject({ name: "Rumors of Gehenna", inPlayOf: "Bob" });
    pick(engine, o.id);
    drive(engine, called(state));
    // The choice is announced [RTR 19991001], and a card in play is public.
    expect(events(state, "ActionAnnounced")[0]!.callsReferendumOf).toBe("Rumors of Gehenna");
    expect(events(state, "CardSetAside")).toEqual([]);
    expect(refOf(state)).toMatchObject({ cardInstanceId: "RG", fromCardInPlay: true, calledThrough: LOBBY });
    drive(engine, over(state), ["vote:caller:for"]);
    expect(seat(state, "Bob").permanents).toEqual([]);
    expect(played(state)).toEqual([LOBBY]);
    expect(state.nextReferendumAutoPasses).toBe(true);
  });

  it("gone before the action succeeds: no referendum", () => {
    const { state, engine } = table([], (s) => inPlay(s, "Bob", "Rumors of Gehenna", "RG"));
    pick(engine, plays(engine)[0]!.id);
    drive(engine, () => actionOf(state) !== undefined);
    engine.burnPermanent("RG");
    drive(engine, over(state));
    expect(events(state, "ReferendumNotCalled")).toHaveLength(1);
    expect(events(state, "ReferendumCalled")).toEqual([]);
  });

  it("\"once each turn, a Sabbat vampire\" (Black Forest Base) still holds, and is spent", () => {
    const base = (sect: MinionState["sect"], used = false) =>
      table([], (s) => {
        must(s, "V1").sect = sect;
        const p = inPlay(s, "Alice", "Black Forest Base", "BFB");
        if (used) p.usedThisTurn = true;
      });
    expect(callable(base("camarilla").engine)).toEqual([]);
    expect(callable(base("sabbat", true).engine)).toEqual([]);
    const { state, engine } = base("sabbat");
    lobby(engine, "Black Forest Base");
    drive(engine, () => actionOf(state) !== undefined);
    expect(seat(state, "Alice").permanents[0]!.usedThisTurn).not.toBe(true);
    drive(engine, over(state), ["vote:caller:for"]);
    expect(seat(state, "Alice").pool).toBe(12);
    expect(seat(state, "Alice").permanents[0]!.usedThisTurn).toBe(true);
  });

  it("pays what the effect costs (a referendum that costs 1 pool)", () => {
    const { state, engine } = table([], (s) => inPlay(s, "Bob", "War of Ages", "WA"));
    const o = plays(engine)[0]!;
    expect(o.more).toEqual({ blood: 0, pool: 1 });
    pick(engine, o.id);
    drive(engine, () => actionOf(state) !== undefined);
    expect(seat(state, "Alice").pool).toBe(10);
    drive(engine, called(state));
    expect(seat(state, "Alice").pool).toBe(9);
  });
});

// ---------------------------------------------------------------------------
// Delaying Tactics and other cancels
// ---------------------------------------------------------------------------

describe("Charming Lobby: a canceled referendum", () => {
  function delayed(cards: string[], tweak: Tweak) {
    const g = table(cards, (s) => {
      give(s, "Bob", "Delaying Tactics");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { pre: "basic" }, blood: 3 }));
      seat(s, "Alice").library = [];
      tweak(s);
    });
    return g;
  }

  it("Delaying Tactics: the card goes back to the hand, and Lobby is the action that's barred [ANK 20201029-2] [LSJ 20030426]", () => {
    const { state, engine } = delayed([FLUX, LOBBY], () => {});
    lobby(engine, FLUX);
    drive(engine, over(state), ["play:Delaying Tactics"]);
    expect(events(state, "ReferendumCancelled")).toHaveLength(1);
    expect(inHand(state, "Alice").sort()).toEqual([LOBBY, FLUX].sort());
    expect(ash(state, "Alice")).toEqual([LOBBY]);
    expect(must(state, "V1").locked).toBe(false);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
    // V2 can call the referendum itself, and can't perform Lobby again.
    expect(plays(engine, `play:${FLUX}`).map((o) => o.minion)).toEqual(["V2"]);
    expect(plays(engine)).toEqual([]);
  });

  it("…of a card in play: it stays there, and nothing goes to the hand [LSJ 20041130]", () => {
    const { state, engine } = delayed([], (s) => inPlay(s, "Bob", "Rumors of Gehenna", "RG"));
    pick(engine, plays(engine)[0]!.id);
    drive(engine, over(state), ["play:Delaying Tactics"]);
    expect(events(state, "ReferendumCancelled")).toHaveLength(1);
    expect(seat(state, "Bob").permanents.map((p) => p.card.id)).toEqual(["RG"]);
    expect(seat(state, "Alice").hand).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The next referendum
// ---------------------------------------------------------------------------

describe("Charming Lobby: the next referendum passes automatically", () => {
  /** Alice's referendum has passed, and one is waiting. */
  function armed(tweak: Tweak = () => {}) {
    const g = lobbied(FLUX, "basic", tweak);
    drive(g.engine, over(g.state), ["vote:caller:for"]);
    expect(g.state.nextReferendumAutoPasses).toBe(true);
    return g;
  }
  function turnOf(state: GameState, who: string, turnNumber = 2): void {
    state.frames = [{ ...state.frames[0]!, seat: who, phase: "minion", turnNumber } as GameState["frames"][number]];
  }

  it("another Methuselah's vampire can call it [PIB 20110719], and it uses the pass up", () => {
    const { state, engine } = armed();
    expect(events(state, "NextReferendumAutoPassSet").map((e) => e.on)).toEqual([true]);
    turnOf(state, "Carol");
    give(state, "Carol", KRC);
    pick(engine, `play:${KRC}`);
    let polled = false;
    drive(engine, over(state), []);
    polled = state.commandLog.some((c) => c.option.startsWith("vote:") && c.seat !== "Alice");
    expect(polled).toBe(false);
    expect(result(state)).toMatchObject({ passed: true, votesFor: 0, votesAgainst: 0 });
    // Its terms were chosen all the same.
    expect(state.seats.reduce((n, s) => n + s.pool, 0)).toBe(26);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
    expect(events(state, "NextReferendumAutoPassSet").map((e) => e.on)).toEqual([true, false]);
  });

  it("nothing for a referendum can be played in it, and Voter Captivation counts no votes [LSJ 19980107]", () => {
    const { state, engine } = armed();
    turnOf(state, "Carol");
    give(state, "Carol", KRC, "Voter Captivation", "Bewitching Oration");
    give(state, "Bob", "Delaying Tactics");
    Object.assign(must(state, "N"), { disciplines: { pre: "superior" }, blood: 1 });
    pick(engine, `play:${KRC}`);
    const seen = new Set<string>();
    drive(engine, () => {
      for (const id of ids(engine)) if (refOf(state)) seen.add(id.split(":").slice(0, 2).join(":"));
      return over(state)();
    });
    expect([...seen].filter((x) => /Delaying|Bewitching|vote/.test(x))).toEqual([]);
    expect(blood(state, "N")).toBe(1);
  });

  it("NEGATIVE: the referendum that Lobby calls doesn't pass by itself", () => {
    const { state, engine } = lobbied();
    expect(refOf(state)!.autoPass).toBeUndefined();
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(false);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
  });

  it("a blood hunt isn't called by a vampire, so it doesn't use the pass up [TOM 19950921]", () => {
    const { state, engine } = armed();
    turnOf(state, "Carol");
    Object.assign(must(state, "V1"), { inTorpor: true, blood: 0 });
    pick(engine, "diablerize:N:V1");
    drive(engine, over(state));
    expect(events(state, "ReferendumResolved")).toHaveLength(2);
    expect(result(state)!.passed).toBe(false);
    expect(must(state, "N")).toBeDefined();
    expect(state.nextReferendumAutoPasses).toBe(true);
  });

  it("a second Lobby's referendum uses it up, and arms the next one", () => {
    const { state, engine } = armed((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { pre: "superior" }, blood: 3 }));
      give(s, "Alice", LOBBY, KRC);
    });
    lobby(engine, KRC, "basic", "V2");
    drive(engine, over(state));
    expect(result(state)).toMatchObject({ passed: true, votesFor: 0 });
    expect(events(state, "NextReferendumAutoPassSet").map((e) => e.on)).toEqual([true, false, true]);
    expect(state.nextReferendumAutoPasses).toBe(true);
  });

  it("a Methuselah's own grant names the same \"next\" referendum, so both are used up", () => {
    const { state, engine } = armed();
    turnOf(state, "Carol");
    seat(state, "Carol").autoPassReferendum = {};
    give(state, "Carol", KRC);
    pick(engine, `play:${KRC}`);
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(true);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
    expect(seat(state, "Carol").autoPassReferendum).toBeUndefined();
  });

  it("…and a grant that this referendum doesn't meet, or another Methuselah's, waits", () => {
    const { state, engine } = armed();
    turnOf(state, "Carol");
    seat(state, "Carol").autoPassReferendum = { sect: "sabbat" };
    seat(state, "Bob").autoPassReferendum = {};
    give(state, "Carol", KRC);
    pick(engine, `play:${KRC}`);
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(true);
    expect(seat(state, "Carol").autoPassReferendum).toEqual({ sect: "sabbat" });
    expect(seat(state, "Bob").autoPassReferendum).toEqual({});
  });

  it("the other way round: a grant passes Lobby's referendum, which arms the next one", () => {
    const { state, engine } = table([FLUX], (s) => void (seat(s, "Alice").autoPassReferendum = {}));
    lobby(engine, FLUX);
    drive(engine, over(state));
    expect(result(state)?.passed).toBe(true);
    expect(state.nextReferendumAutoPasses).toBe(true);
  });

  it("waits for as long as it takes, and through a save", () => {
    const { state } = armed();
    const saved = JSON.parse(JSON.stringify(state)) as GameState;
    turnOf(saved, "Carol", 9);
    give(saved, "Carol", KRC);
    const engine = new VtesEngine(saved, testRegistry);
    pick(engine, `play:${KRC}`);
    drive(engine, over(saved));
    expect(result(saved)?.passed).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Other cards that ask about it
// ---------------------------------------------------------------------------

describe("Charming Lobby: what other cards see", () => {
  it("Yawp Court is asked once the card is played, before the referendum", () => {
    const { state, engine } = table([FLUX], (s) => {
      inPlay(s, "Bob", "Yawp Court", "yc");
      Object.assign(must(s, "W"), { sect: "sabbat", blood: 4 });
    });
    lobby(engine, FLUX);
    drive(engine, can(engine, "ability:Yawp Court:yc:ambush:W"));
    expect(engine.decision()!.window).toBe("action.beforeReferendum");
    expect(played(state)).toEqual([LOBBY, FLUX]);
    expect(events(state, "ReferendumCalled")).toEqual([]);
  });

  it("Epikasta can take back Lobby, and not the card that it played [LSJ 20090430] [ANK 20180628]", () => {
    const { state, engine } = table([FLUX], (s) => {
      asVampire(s, "V1", "Epikasta Rigatos (G4)");
      seat(s, "Alice").library = [];
    });
    lobby(engine, FLUX);
    drive(engine, can(engine, "ability:Epikasta"), ["vote:caller:for"]);
    // Both cards are in the ash heap, and only Lobby's is offered.
    expect(ash(state, "Alice").sort()).toEqual([LOBBY, FLUX].sort());
    expect(ids(engine).filter((x) => x.startsWith("ability:Epikasta"))).toEqual(["ability:Epikasta Rigatos (G4):V1:Alice-h0"]);
    pick(engine, "ability:Epikasta");
    expect(seat(state, "Alice").library.map((c) => c.name)).toEqual([LOBBY]);
    expect(ash(state, "Alice")).toEqual([FLUX]);
  });

  it("…and nothing for a political action card that she plays herself, or a referendum with no card", () => {
    const never = (start: string, tweak: Tweak, cards: string[] = []) => {
      const { state, engine } = table(cards, (s) => {
        asVampire(s, "V1", "Epikasta Rigatos (G4)");
        tweak(s);
      });
      pick(engine, start);
      drive(engine, () => {
        expect(offered(engine, "ability:Epikasta")).toBe(false);
        return over(state)();
      }, ["vote:caller:for"]);
      expect(events(state, "ReferendumCalled")).toHaveLength(1);
    };
    never(`play:${FLUX}`, () => {}, [FLUX]);
    never("act:Rumors of Gehenna:RG", (s) => inPlay(s, "Bob", "Rumors of Gehenna", "RG"));
  });

  it("isn't a political action card: Kasim Bayar can't discard it, and its type is Action", () => {
    const h = testRegistry[LOBBY]!;
    expect(h.isPoliticalAction).toBeUndefined();
    expect(h.costTypes?.("basic", undefined)).toEqual(["action"]);
  });
});

// ---------------------------------------------------------------------------
// Hidden information
// ---------------------------------------------------------------------------

describe("Charming Lobby: other seats learn that a card is set aside, not which", () => {
  const strip = (s: GameState): string => JSON.stringify(s);

  it("in the view, the wire, the log, and the frames, until it's played [ANK 20220704]", () => {
    const { state, engine } = table([FLUX, KRC]);
    lobby(engine, KRC);
    const secret = seat(state, "Alice").setAside!.card.id;
    const check = (): void => {
      for (const who of ["Bob", "Carol"]) {
        const seen = redactFor(state, who);
        const hand = seen.seats[0]!.hand;
        // Every card of the hand, in its place, face down.
        expect(hand).toHaveLength(handCount(state, "Alice"));
        expect(hand.every((c) => c.name !== KRC && c.name !== FLUX)).toBe(true);
        expect(seen.seats[0]!.setAside).toBeUndefined();
        expect(JSON.stringify(seen.frames)).not.toContain(secret);
        expect(JSON.stringify(seen.commandLog)).not.toContain(secret);
        expect(JSON.stringify(seen.eventLog)).not.toContain(secret);
        expect(strip(seen).includes(KRC)).toBe(false);
        const view = viewFor(state, who);
        expect(view.seats[0]!.hand).toMatchObject({ count: handCount(state, "Alice"), known: [] });
        expect(JSON.stringify(view)).not.toContain(KRC);
        const wire = JSON.stringify(new AliasBook().state(seen, who));
        expect(wire).not.toContain(secret);
        expect(wire).not.toContain(KRC);
        expect(wire).toContain("CardSetAside");
      }
      const mine = redactFor(state, "Alice").seats[0]!;
      expect(mine.setAside?.card.name).toBe(KRC);
    };
    check();
    drive(engine, () => actionOf(state) !== undefined);
    check();
    drive(engine, called(state));
    expect(JSON.stringify(viewFor(state, "Bob"))).toContain(KRC);
  });

  it("a viewer who knew the card doesn't learn that it's the one set aside", () => {
    const { state, engine } = table([FLUX, KRC]);
    state.knowledge = { Bob: seat(state, "Alice").hand.map((c) => c.id) };
    lobby(engine, KRC);
    const seen = redactFor(state, "Bob");
    expect(seen.seats[0]!.hand.map((c) => c.name)).toEqual([FLUX, KRC]);
    expect(JSON.stringify([seen.frames, seen.commandLog])).not.toContain(seat(state, "Alice").setAside!.card.id);
  });

  it("a seat that looks at the whole hand sees it too", () => {
    const { state, engine } = table([FLUX, KRC]);
    lobby(engine, KRC);
    const id = seat(state, "Alice").setAside!.card.id;
    engine.openAllHandsTo("Bob");
    expect(state.knowledge?.["Bob"]).toContain(id);
  });
});

// ---------------------------------------------------------------------------
// Replays, saves, and playing by hand
// ---------------------------------------------------------------------------

describe("Charming Lobby: replays, saves, and by hand", () => {
  it("a game saved while the card is set aside goes on, and a replay is the same", () => {
    const { state, engine } = table([FLUX]);
    lobby(engine, FLUX);
    drive(engine, () => actionOf(state) !== undefined);
    const saved = JSON.parse(JSON.stringify(state)) as GameState;
    const again = new VtesEngine(saved, testRegistry);
    for (const [s, e] of [[state, engine], [saved, again]] as const) drive(e, over(s), ["vote:caller:for"]);
    expect(saved).toEqual(JSON.parse(JSON.stringify(state)));
  });

  const byHand = () => {
    const { state } = table([FLUX], (s) => void (s.handPlayBuilt = { on: true }));
    return { state, engine: new VtesEngine(state, registryFor(state, testRegistry), (s) => registryFor(s, testRegistry)) };
  };

  it("by hand, it calls the referendum, and its window gives the votes and names the pass that it can't", () => {
    const { state, engine } = byHand();
    const o = plays(engine).find((x) => playedByHand(x.params) && x.mode === "superior")!;
    expect(o.calls?.name).toBe(FLUX);
    pick(engine, o.id);
    drive(engine, can(engine, `choice:${LOBBY}:Alice-h0:callVersion:`));
    pick(engine, ids(engine).find((x) => !x.includes("hand"))!);
    expect(called(state)()).toBe(true);
    // Lobby is played by hand here, and the card that it plays isn't.
    expect(refOf(state)!.byHand).toBeUndefined();
    // The window, before the terms are chosen.
    const frame = state.frames.at(-1)!;
    expect(frame.kind === "choice" && frame.params?.["cantDo"]).toMatch(/passes automatically/);
    pick(engine, ids(engine).find((x) => x.endsWith("votes:V1:+1"))!);
    pick(engine, ids(engine).find((x) => x.endsWith("votes:V1:+1"))!);
    pick(engine, ids(engine).find((x) => x.endsWith(":done"))!);
    drive(engine, at(engine, "Alice", "referendum.polling"));
    expect(vote(engine, "V1:for")).toBe(2);
    drive(engine, over(state), ["vote:caller:for"]);
    expect(result(state)?.passed).toBe(true);
    expect(state.nextReferendumAutoPasses).toBeUndefined();
  });

  it("with hand play on, the chosen card can be played as built or by hand, and that's asked at resolution", () => {
    for (const hand of [false, true]) {
      const { state: start, engine } = byHand();
      lobby(engine, FLUX);
      const ask = `choice:${LOBBY}:Alice-h0:callVersion:`;
      drive(engine, can(engine, ask));
      expect(ids(engine)).toHaveLength(2);
      expect(played(start)).toEqual([LOBBY]);
      pick(engine, ids(engine).find((x) => x.includes("hand") === hand)!);
      drive(engine, called(start));
      expect(refOf(start)).toMatchObject({ cardName: FLUX, calledThrough: LOBBY });
      expect(refOf(start)!.byHand).toBe(hand ? true : undefined);
    }
  });
});
