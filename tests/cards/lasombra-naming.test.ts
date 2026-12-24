/**
 * Bundle G, wave G10 (docs/lasombra-design.md §1 and §8.10): cards that name
 * another card or minion. Blind Spot (100188), Song of Pan (101826), Shadow
 * Twin (101746), Goblinism (100841), and Zaire River Ferry (102203).
 */
import { describe, expect, it } from "vitest";
import { findMinion } from "../../src/engine/index.ts";
import type { ActionFrame, GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentBleed, currentStealth } from "../../src/engine/derived.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const SPOT = "Blind Spot";
const PAN = "Song of Pan";
const TWIN = "Shadow Twin";
const GOBLINISM = "Goblinism";
const ZAIRE = "Zaire River Ferry";

type Game = { state: GameState; engine: VtesEngine };

const settled = (s: GameState) => (): boolean => s.frames.every((f) => f.kind === "turn");
const turnOf = (s: GameState) => {
  const f = s.frames.find((x) => x.kind === "turn");
  if (f?.kind !== "turn") throw new Error("no turn");
  return f;
};
const action = (s: GameState): ActionFrame | undefined => {
  const f = s.frames.find((x) => x.kind === "action");
  return f?.kind === "action" ? f : undefined;
};
const stealth = (g: Game): number => currentStealth(g.state, action(g.state)!.actionId);
/** Alice's library: the card on top replaces the action card she plays. */
const library = (s: GameState, ...cards: [id: string, name: string][]): void => {
  seat(s, "Alice").library = [["top", "Conditioning"], ...cards].map(([id, name]) => ({ id: id!, name: name! }));
};
/** A Secure Haven on `m`, tagged as the master puts it in play. */
const secureHaven = (s: GameState, m: string): void => {
  attach(s, m, `haven-${m}`, "Secure Haven", { controller: must(s, m).controller, tags: ["Secure Haven", "location", "haven"] });
};
/** The board in Alice's master phase, with 1 master phase action. */
const master = (tweak: (s: GameState) => void): Game =>
  board((s) => {
    Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });
    tweak(s);
  });
/** On into the minion phase, once what's open is over. */
const toMinionPhase = (g: Game): void =>
  drive(g.engine, () => turnOf(g.state).phase === "minion" && settled(g.state)());

/** A location of `who`'s, not on a minion. */
function location(s: GameState, who: string, id: string, name: string): void {
  seat(s, who).permanents.push({
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: ["location"],
  });
}

describe("Blind Spot", () => {
  /** Alice's V1 (8) and V2 (5); Bob's W (5), M (8), and the ally A. */
  const game = (tweak: (s: GameState) => void = () => {}): Game =>
    master((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Bob").minions.push(makeAlly("A", "Bob", 2));
      give(s, "Alice", SPOT);
      tweak(s);
    });
  const picks = (g: Game): string[] =>
    ids(g.engine).filter((x) => x.includes(":prePlayPick:")).map((x) => x.split(":prePlayPick:")[1]!);
  const play = (g: Game, vampire: string, other: string): void => {
    pick(g.engine, `play:${SPOT}:-:${vampire}:`);
    pick(g.engine, `choice:${SPOT}:Alice-h0:prePlayPick:${other}`);
    toMinionPhase(g);
  };
  /** What Bob is offered while this vampire bleeds him. */
  const bobSees = (g: Game, actor: string): string[] => {
    const seen = new Set<string>();
    pick(g.engine, `bleed:${actor}`);
    drive(g.engine, () => {
      const dp = g.engine.decision();
      if (dp?.seat === "Bob") for (const o of dp.options) seen.add(o.id);
      return settled(g.state)();
    });
    return [...seen];
  };

  it("names a younger vampire or an ally of the prey, and nobody else", () => {
    const g = game();
    pick(g.engine, `play:${SPOT}:-:V1:`);
    expect(picks(g).sort()).toEqual(["A", "W"]); // M is the same age; N is the predator's
    const h = game();
    pick(h.engine, `play:${SPOT}:-:V2:`);
    expect(picks(h)).toEqual(["A"]); // W is as old as V2, and M is older
  });

  it("isn't offered for a vampire with nobody to name", () => {
    const g = game((s) => seat(s, "Bob").minions.pop());
    expect(offered(g.engine, `play:${SPOT}:-:V1:`)).toBe(true);
    expect(offered(g.engine, `play:${SPOT}:-:V2:`)).toBe(false);
  });

  it("stops that minion's blocks and reactions against that vampire only", () => {
    const deflect = (s: GameState): void => give(s, "Bob", "Deflection");
    const g = game(deflect);
    play(g, "V1", "W");
    const first = bobSees(g, "V1");
    expect(first.some((x) => x.startsWith("block:W"))).toBe(false);
    expect(first.some((x) => x.startsWith("play:Deflection"))).toBe(false);
    expect(first).toContain("block:M"); // the rest of Bob's minions can
    const second = bobSees(g, "V2");
    expect(second).toContain("block:W");
    expect(second.some((x) => x.startsWith("play:Deflection"))).toBe(true);
  });

  it("is over with the turn", () => {
    const g = game();
    play(g, "V1", "W");
    expect(bobSees(g, "V1")).not.toContain("block:W");
    drive(g.engine, () => turnOf(g.state).seat === "Alice" && turnOf(g.state).turnNumber > 1 && turnOf(g.state).phase === "minion" && settled(g.state)(), ["pass", "end"]);
    expect(bobSees(g, "V1")).toContain("block:W");
  });

  it("costs 1 more pool for each named minion in a Secure Haven", () => {
    const spent = (tweak: (s: GameState) => void): number => {
      const g = game(tweak);
      play(g, "V1", "W");
      return 10 - seat(g.state, "Alice").pool;
    };
    expect(spent(() => {})).toBe(0);
    expect(spent((s) => secureHaven(s, "W"))).toBe(1);
    expect(spent((s) => secureHaven(s, "M"))).toBe(0);
  });
});

describe("Shadow Twin", () => {
  const twin = (level: "basic" | "superior", tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      must(s, "V1").disciplines = { obt: level };
      attach(s, "M", "raven", "Raven Spy", { life: 1 });
      give(s, "Alice", TWIN);
      tweak(s);
    });
  const at = (level: string, target: string): string => `play:${TWIN}:${level}:V1:${target}:`;

  it("hits any minion or retainer: in torpor, and its own side too", () => {
    const g = twin("basic", (s) => {
      Object.assign(must(s, "W"), { inTorpor: true });
      seat(s, "Carol").minions.push(makeAlly("A", "Carol", 2));
    });
    for (const t of ["V1", "W", "M", "raven", "N", "A"]) expect(offered(g.engine, at("basic", t)), t).toBe(true);
  });

  it("isn't offered against other cards, or without Obtenebration", () => {
    const g = twin("basic", (s) => {
      attach(s, "M", "gun", ".44 Magnum");
      location(s, "Bob", "loc", "Arcane Library");
    });
    expect(offered(g.engine, at("basic", "gun"))).toBe(false);
    expect(offered(g.engine, at("basic", "loc"))).toBe(false);
    expect(offered(g.engine, `play:${TWIN}:superior`)).toBe(false);
    const none = twin("basic", (s) => (must(s, "V1").disciplines = {}));
    expect(offered(none.engine, `play:${TWIN}`)).toBe(false);
  });

  it("inflicts 1 damage at basic, at +1 stealth, and burns", () => {
    const g = twin("basic");
    pick(g.engine, at("basic", "M"));
    drive(g.engine, () => action(g.state) !== undefined);
    expect(stealth(g)).toBe(1);
    drive(g.engine, settled(g.state));
    expect(blood(g.state, "M")).toBe(6);
    expect(must(g.state, "M").attached.map((p) => p.card.id)).toEqual(["raven"]);
    expect(seat(g.state, "Alice").ashHeap?.map((c) => c.name)).toEqual([TWIN]);
  });

  it("does nothing when it's blocked", () => {
    const g = twin("superior");
    pick(g.engine, at("superior", "W"));
    must(g.state, "M").attached.push({
      card: { id: "eyes", name: "Raven Spy" }, locked: false, usedThisPhase: false, statics: { intercept: 2 }, tags: [],
    });
    drive(g.engine, settled(g.state), ["block:M"]);
    expect(blood(g.state, "W")).toBe(3);
    expect(must(g.state, "W").attached).toEqual([]);
  });

  it("kills a retainer, and the superior does no more to one [LSJ 20010303]", () => {
    const g = twin("superior");
    pick(g.engine, at("superior", "raven"));
    drive(g.engine, settled(g.state));
    expect(must(g.state, "M").attached).toEqual([]);
    expect(blood(g.state, "M")).toBe(7);
    expect(seat(g.state, "Alice").ashHeap?.map((c) => c.name)).toEqual([TWIN]);
    const tough = twin("superior", (s) => (must(s, "M").attached[0]!.life = 2));
    pick(tough.engine, at("superior", "raven"));
    drive(tough.engine, settled(tough.state));
    expect(must(tough.state, "M").attached.map((p) => [p.card.id, p.life])).toEqual([["raven", 1]]);
    expect(seat(tough.state, "Alice").ashHeap?.map((c) => c.name)).toEqual([TWIN]);
  });

  it("rides the target at superior until your unlock phase, not theirs", () => {
    const g = twin("superior");
    pick(g.engine, at("superior", "M"));
    drive(g.engine, settled(g.state));
    const onM = (): string[] => must(g.state, "M").attached.map((p) => p.card.name);
    expect(blood(g.state, "M")).toBe(6);
    expect(onM()).toContain(TWIN);
    expect(must(g.state, "M").attached.find((p) => p.card.name === TWIN)!.controller).toBe("Alice");
    drive(g.engine, () => turnOf(g.state).seat === "Bob" && turnOf(g.state).phase === "minion" && settled(g.state)(), ["pass", "end"]);
    expect(onM()).toContain(TWIN); // Bob's own unlock phase has passed
    pick(g.engine, "bleed:M");
    expect(stealth(g)).toBe(-1);
    drive(g.engine, () => turnOf(g.state).seat === "Alice" && turnOf(g.state).phase !== "unlock", ["pass", "end"]);
    expect(onM()).not.toContain(TWIN);
  });

  it("burns when the damage kills its target", () => {
    const g = twin("superior", (s) => seat(s, "Bob").minions.push(makeAlly("A", "Bob", 1)));
    pick(g.engine, at("superior", "A"));
    drive(g.engine, settled(g.state));
    expect(findMinion(g.state, "A")).toBeNull();
    expect(must(g.state, "V1").attached).toEqual([]);
    expect(seat(g.state, "Alice").ashHeap?.map((c) => c.name)).toEqual([TWIN]);
  });
});

describe("Goblinism", () => {
  const goblin = (disciplines: Record<string, "basic" | "superior">, tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      Object.assign(must(s, "V1"), { disciplines });
      location(s, "Bob", "theirs", "Arcane Library");
      give(s, "Alice", GOBLINISM);
      tweak(s);
    });
  const search = (g: Game): string[] =>
    ids(g.engine).filter((x) => x.includes(":searchEquip:")).map((x) => x.split(":searchEquip:")[1]!);
  const searching = (g: Game) => (): boolean => search(g).length > 0;
  /** The [myt] action, up to the search. */
  const searched = (level: "basic" | "superior", tweak: (s: GameState) => void): Game => {
    const g = goblin({ myt: level }, tweak);
    pick(g.engine, `play:${GOBLINISM}:${level}:V1:${level === "basic" ? "myt:" : ""}`);
    expect(ids(g.engine).filter((x) => x.includes(":searchEquip:"))).toEqual([]); // only on success
    drive(g.engine, searching(g));
    return g;
  };

  it("burns any location with Potence: directed at theirs, not at your own [LSJ 20090324]", () => {
    const mine = (s: GameState): void => location(s, "Alice", "mine", "The Barrens");
    for (const [id, directed] of [["theirs", true], ["mine", false]] as const) {
      const g = goblin({ pot: "basic" }, mine);
      pick(g.engine, `play:${GOBLINISM}:basic:V1:pot:${id}:`);
      drive(g.engine, () => action(g.state) !== undefined);
      expect(action(g.state)!.directed).toBe(directed);
      expect(stealth(g)).toBe(0);
      drive(g.engine, settled(g.state));
      const left = g.state.seats.flatMap((s) => s.permanents.map((p) => p.card.id));
      expect(left).toEqual([id === "mine" ? "theirs" : "mine"]);
    }
  });

  it("reaches a location on a minion with Potence, and no equipment", () => {
    const g = goblin({ pot: "basic" }, (s) => {
      attach(s, "M", "zaire", ZAIRE);
      attach(s, "M", "gun", ".44 Magnum");
    });
    expect(offered(g.engine, `play:${GOBLINISM}:basic:V1:pot:zaire:`)).toBe(true);
    expect(offered(g.engine, `play:${GOBLINISM}:basic:V1:pot:gun:`)).toBe(false);
    expect(ids(g.engine).filter((x) => x.includes(":myt:") || x.includes(":superior:"))).toEqual([]);
  });

  it("finds a location or an equipment location for the hand, shown, then discards", () => {
    const g = searched("basic", (s) => {
      library(s, ["gun", ".44 Magnum"], ["lib", "Arcane Library"], ["ferry", ZAIRE]);
      give(s, "Alice", ...Array<string>(6).fill("Conditioning"));
    });
    expect(seat(g.state, "Alice").hand).toHaveLength(7);
    expect(search(g).sort()).toEqual(["ferry:hand", "lib:hand", "none"]); // not the gun
    pick(g.engine, `choice:${GOBLINISM}:Alice-h0:searchEquip:ferry:hand`);
    expect(seat(g.state, "Alice").hand.map((c) => c.name)).toContain(ZAIRE);
    expect(events(g.state, "CardSearchedToHand").map((e) => e.name)).toEqual([ZAIRE]);
    expect(events(g.state, "CardSearchedToHand")[0]).not.toHaveProperty("hidden");
    expect(seat(g.state, "Alice").hand).toHaveLength(8); // over by 1, so one is discarded
    drive(g.engine, settled(g.state));
    expect(seat(g.state, "Alice").hand).toHaveLength(7);
    expect(must(g.state, "V1").attached).toEqual([]);
  });

  it("may fail to find (p. 48)", () => {
    const g = searched("basic", (s) => library(s, ["lib", "Arcane Library"]));
    pick(g.engine, `choice:${GOBLINISM}:Alice-h0:searchEquip:none`);
    drive(g.engine, settled(g.state));
    expect(seat(g.state, "Alice").hand.map((c) => c.name)).toEqual(["Conditioning"]);
  });

  const intoPlay = (g: Game): string[] => search(g).filter((x) => x !== "none" && !x.endsWith(":hand")).sort();
  const havens = (s: GameState): void => library(s, ["ferry", ZAIRE], ["haven", "Secure Haven"], ["lib", "Arcane Library"]);

  it("puts a haven on this vampire at superior, its cost paid", () => {
    const g = searched("superior", (s) => {
      must(s, "V1").clan = "Lasombra";
      havens(s);
    });
    expect(intoPlay(g)).toEqual(["ferry", "haven"]); // the library isn't one
    pick(g.engine, `choice:${GOBLINISM}:Alice-h0:searchEquip:ferry`);
    drive(g.engine, settled(g.state));
    expect(must(g.state, "V1").attached.map((p) => p.card.name)).toEqual([ZAIRE]);
    expect(blood(g.state, "V1")).toBe(5);
  });

  it("asks the haven's requirement, its cost, and one haven each", () => {
    const kiasyd = searched("superior", (s) => {
      must(s, "V1").clan = "Kiasyd";
      havens(s);
    });
    expect(intoPlay(kiasyd)).toEqual(["haven"]); // the ferry is a Lasombra's
    const poor = searched("superior", (s) => {
      Object.assign(must(s, "V1"), { clan: "Lasombra", blood: 1 });
      havens(s);
    });
    expect(intoPlay(poor)).toEqual(["haven"]); // the ferry costs 2 blood
    const housed = searched("superior", (s) => {
      must(s, "V1").clan = "Lasombra";
      secureHaven(s, "V1");
      havens(s);
    });
    expect(intoPlay(housed)).toEqual([]);
    expect(search(housed).sort()).toEqual(["ferry:hand", "haven:hand", "lib:hand", "none"]);
    const basic = searched("basic", (s) => {
      must(s, "V1").clan = "Lasombra";
      havens(s);
    });
    expect(intoPlay(basic)).toEqual([]);
  });
});

describe("Song of Pan", () => {
  /** V1 and V2 are Alice's Kiasyd, V3 isn't one; W is Bob's Kiasyd. */
  const pan = (tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      must(s, "V1").clan = "Kiasyd";
      must(s, "W").clan = "Kiasyd";
      seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice", { clan: "Kiasyd", blood: 4 }),
        makeMinion("V3", "Alice", { clan: "Lasombra", blood: 4 }),
      );
      give(s, "Alice", PAN);
      tweak(s);
    });
  const sung = (tweak: (s: GameState) => void = () => {}): Game => {
    const g = pan(tweak);
    pick(g.engine, `play:${PAN}`);
    drive(g.engine, settled(g.state));
    return g;
  };
  const bleedFor = (g: Game, m: string): number => {
    pick(g.engine, `bleed:${m}`);
    const n = currentBleed(g.state, action(g.state)!);
    drive(g.engine, settled(g.state));
    return n;
  };
  /** Alice's turn ends; Bob's minion phase opens. */
  const nextTurn = (g: Game): void =>
    drive(g.engine, () => turnOf(g.state).seat === "Bob" && turnOf(g.state).phase === "minion" && settled(g.state)(), ["end"]);
  const inPlay = (g: Game): boolean => seat(g.state, "Alice").permanents.some((p) => p.card.name === PAN);

  it("needs a Kiasyd, costs 1 pool, and unlocks them", () => {
    const none = pan((s) => {
      must(s, "V1").clan = "Lasombra";
      must(s, "V2").clan = "Lasombra";
    });
    expect(offered(none.engine, `play:${PAN}`)).toBe(false);
    const g = sung();
    expect(inPlay(g)).toBe(true);
    expect(seat(g.state, "Alice").pool).toBe(9);
    expect(must(g.state, "V1").locked).toBe(false);
    expect(offered(g.engine, "bleed:V1")).toBe(true);
  });

  it("gives every Kiasyd +1 bleed, another Methuselah's too, and nobody else", () => {
    const g = sung();
    expect(bleedFor(g, "V1")).toBe(2);
    expect(bleedFor(g, "V3")).toBe(1);
    // In play in Bob's turn only by a tweak: it burns before one can come.
    const theirs = sung();
    turnOf(theirs.state).seat = "Bob";
    expect(bleedFor(theirs, "W")).toBe(2);
    expect(bleedFor(theirs, "M")).toBe(1);
  });

  it("gives changeling allies +1 bleed, and no other ally", () => {
    const g = sung((s) => {
      seat(s, "Alice").minions.push(makeAlly("C", "Alice", 2), makeAlly("A", "Alice", 2));
      attach(s, "C", "C", "Mylan Horseed", { tags: ["changeling"] });
    });
    expect(bleedFor(g, "C")).toBe(2);
    expect(bleedFor(g, "A")).toBe(1);
  });

  it("burns as your discard phase begins, and hurts your Kiasyd who didn't bleed", () => {
    const g = sung();
    bleedFor(g, "V1");
    nextTurn(g);
    expect(inPlay(g)).toBe(false);
    expect(blood(g.state, "V1")).toBe(7);
    expect(blood(g.state, "V2")).toBe(3);
    expect(blood(g.state, "V3")).toBe(4); // not a Kiasyd
    expect(blood(g.state, "W")).toBe(3); // not yours
  });

  it("hurts one who was blocked, one who bled for 0, and one in torpor", () => {
    const blocked = sung();
    pick(blocked.engine, "bleed:V1");
    drive(blocked.engine, settled(blocked.state), ["block:M", "strike:dodge"]);
    const before = blood(blocked.state, "V1");
    nextTurn(blocked);
    expect(blood(blocked.state, "V1")).toBe(before - 1);

    const zero = sung((s) => (must(s, "V1").bleedAmount = -1));
    expect(bleedFor(zero, "V1")).toBeLessThanOrEqual(0);
    nextTurn(zero);
    expect(blood(zero.state, "V1")).toBe(6);

    const torpor = sung((s) => (must(s, "V2").inTorpor = true));
    nextTurn(torpor);
    expect(blood(torpor.state, "V2")).toBe(3);
  });

  it("hurts a changeling ally who didn't bleed", () => {
    const g = sung((s) => {
      seat(s, "Alice").minions.push(makeAlly("C", "Alice", 2));
      attach(s, "C", "C", "Mylan Horseed", { tags: ["changeling"] });
    });
    nextTurn(g);
    expect(blood(g.state, "C")).toBe(1);
  });

  it("asks for a bleed this turn, not an earlier one", () => {
    const g = sung((s) => (must(s, "V2").bledSuccessfullyThisTurn = true));
    bleedFor(g, "V1");
    nextTurn(g);
    expect(must(g.state, "V1").bledSuccessfullyThisTurn).toBeUndefined();
    expect(blood(g.state, "V2")).toBe(4);
  });
});

describe("Zaire River Ferry", () => {
  const FAIL = `ability:${ZAIRE}:ferry:lockfail`;
  const STEALTH = `ability:${ZAIRE}:ferry:stealth`;
  /** Alice acts; the ferry is on Bob's M, a Lasombra. */
  const ferry = (tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      must(s, "M").clan = "Lasombra";
      attach(s, "M", "ferry", ZAIRE);
      give(s, "Alice", TWIN);
      must(s, "V1").disciplines = { obt: "basic" };
      tweak(s);
    });
  const aimed = (g: Game, target: string): void => pick(g.engine, `play:${TWIN}:basic:V1:${target}:`);
  /** Is Bob ever offered the fail, until the action is over? */
  const everOffered = (g: Game): boolean => {
    let seen = false;
    drive(g.engine, () => {
      seen = seen || offered(g.engine, FAIL);
      return settled(g.state)();
    });
    return seen;
  };

  it("is equipped by a Lasombra for 2 blood, and is a unique location, not equipment", () => {
    const g = board((s) => {
      must(s, "V1").clan = "Lasombra";
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Kiasyd" }));
      give(s, "Alice", ZAIRE);
    });
    expect(offered(g.engine, `play:${ZAIRE}:basic:V1`)).toBe(true);
    expect(offered(g.engine, `play:${ZAIRE}:basic:V2`)).toBe(false);
    pick(g.engine, `play:${ZAIRE}:basic:V1`);
    drive(g.engine, settled(g.state));
    expect(blood(g.state, "V1")).toBe(5);
    expect(must(g.state, "V1").attached[0]!.tags).toEqual(expect.arrayContaining(["location", "haven", "notEquipment"]));
  });

  it("isn't equipped by a vampire with a haven, and leaves no room for another", () => {
    const g = board((s) => {
      must(s, "V1").clan = "Lasombra";
      secureHaven(s, "V1");
      give(s, "Alice", ZAIRE);
    });
    expect(offered(g.engine, `play:${ZAIRE}`)).toBe(false);
    const other = master((s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      attach(s, "V1", "ferry", ZAIRE);
      give(s, "Alice", "Secure Haven");
    });
    expect(offered(other.engine, "play:Secure Haven:-:V2")).toBe(true);
    expect(offered(other.engine, "play:Secure Haven:-:V1")).toBe(false);
  });

  it("makes an action directed at its Lasombra fail, unblocked", () => {
    const g = ferry();
    aimed(g, "M");
    drive(g.engine, can(g.engine, FAIL));
    pick(g.engine, FAIL);
    let fought = false;
    drive(g.engine, () => {
      fought = fought || combat(g.state) !== undefined;
      return settled(g.state)();
    });
    expect(blood(g.state, "M")).toBe(7);
    expect(must(g.state, "M").attached[0]!.locked).toBe(true);
    expect(fought).toBe(false);
    expect(events(g.state, "ActionResolved").map((e) => e.success)).toEqual([false]);
    expect(must(g.state, "V1").locked).toBe(true);
  });

  it("isn't offered against an action at you, at another minion, or at nobody, or when it's locked", () => {
    const bleed = ferry();
    pick(bleed.engine, "bleed:V1");
    expect(everOffered(bleed)).toBe(false);
    const other = ferry();
    aimed(other, "W");
    expect(everOffered(other)).toBe(false);
    const hunt = ferry();
    pick(hunt.engine, "hunt:V1");
    expect(everOffered(hunt)).toBe(false);
    const spent = ferry((s) => (must(s, "M").attached[0]!.locked = true));
    aimed(spent, "M");
    expect(everOffered(spent)).toBe(false);
  });

  it("isn't offered against its own side's action, which isn't directed", () => {
    const g = ferry((s) => {
      const own = must(s, "M");
      seat(s, "Bob").minions = seat(s, "Bob").minions.filter((m) => m.id !== "M");
      own.controller = "Alice";
      seat(s, "Alice").minions.push(own);
    });
    aimed(g, "M");
    expect(everOffered(g)).toBe(false);
  });

  it("comes before any modifier that isn't as announced [ANK 20190425]", () => {
    const g = ferry((s) => {
      must(s, "V1").disciplines = { obt: "basic", obf: "basic" };
      attach(s, "M", "eyes", "Raven Spy", { statics: { intercept: 1 } });
      give(s, "Alice", "Cloak the Gathering");
    });
    aimed(g, "M");
    drive(g.engine, can(g.engine, "play:Cloak the Gathering"), ["block:M"]);
    pick(g.engine, "play:Cloak the Gathering");
    expect(everOffered(g)).toBe(false);
  });

  it("does neither for a bearer who isn't a Lasombra, who still has a haven", () => {
    const g = ferry((s) => (must(s, "M").clan = "Kiasyd"));
    aimed(g, "M");
    expect(everOffered(g)).toBe(false);
    expect(must(g.state, "M").attached[0]!.tags).toContain("haven");
  });

  it("gives +1 stealth to its Lasombra's own action, when it's needed", () => {
    const mine = (tweak: (s: GameState) => void = () => {}): Game =>
      board((s) => {
        must(s, "V1").clan = "Lasombra";
        attach(s, "V1", "ferry", ZAIRE);
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Lasombra" }));
        tweak(s);
      });
    const g = mine();
    pick(g.engine, "bleed:V1");
    expect(offered(g.engine, STEALTH)).toBe(false); // nobody has tried to block
    drive(g.engine, can(g.engine, STEALTH), ["block:M"]);
    pick(g.engine, STEALTH);
    drive(g.engine, settled(g.state));
    expect(seat(g.state, "Bob").pool).toBe(9);
    const other = mine();
    pick(other.engine, "bleed:V2");
    let seen = false;
    drive(other.engine, () => {
      seen = seen || offered(other.engine, STEALTH);
      return settled(other.state)();
    }, ["block:M"]);
    expect(seen).toBe(false);
  });

  it("isn't reached by an effect that burns equipment", () => {
    const g = board((s) => {
      must(s, "V1").disciplines = { obf: "superior" };
      must(s, "M").clan = "Lasombra";
      attach(s, "M", "ferry", ZAIRE);
      attach(s, "M", "gun", ".44 Magnum");
      give(s, "Alice", "Conceal");
    });
    // [obf] burns an equipment; [OBF] burns a location.
    expect(ids(g.engine).filter((x) => x.startsWith("play:Conceal"))).toEqual([
      "play:Conceal:basic:V1:gun:Alice-h0",
      "play:Conceal:superior:V1:ferry:Alice-h0",
    ]);
  });
});
