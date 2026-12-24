/**
 * Bundle G, wave G11 (docs/lasombra-design.md §1 and §8.11): the 3 masters
 * that reach into the kernel. Legacy of Caine (101086) changes the hunt,
 * Vicissitude Poisoning (102117) waits for an action or a combat to end, and
 * Political Seizure (101416) contests a location that it's no copy of.
 */
import { describe, expect, it } from "vitest";
import { VtesEngine, redactFor } from "../../src/engine/index.ts";
import type { ActionFrame, GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/derived.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  attach,
  blood,
  board,
  can,
  combat,
  combatOver,
  drive,
  events,
  give,
  ids,
  must,
  offered,
  pick,
  seat,
} from "./block-combat.ts";

const LEGACY = "Legacy of Caine";
const POISON = "Vicissitude Poisoning";
const SEIZURE = "Political Seizure";
const LIBRARY = "Elder Library";
/** Not unique. */
const TEMPLE = "Communal Haven: Temple";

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
const inPlay = (s: GameState, id: string): boolean =>
  s.seats.some((x) => x.minions.some((m) => m.id === id));
/** The board in Alice's master phase, with 1 master phase action. */
const master = (tweak: (s: GameState) => void): Game =>
  board((s) => {
    Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });
    tweak(s);
  });
const heap = (s: GameState, who: string): string[] => (seat(s, who).ashHeap ?? []).map((c) => c.id);

describe("Legacy of Caine", () => {
  const HUNT = `act:${LEGACY}:legacy:stealhunt:V1:`;
  /** Bob's Legacy is on Alice's V1, and Alice acts. */
  const cursed = (tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      attach(s, "V1", "legacy", LEGACY, { controller: "Bob", owner: "Bob" });
      tweak(s);
    });
  const victims = (g: Game): string[] =>
    ids(g.engine).filter((x) => x.startsWith(HUNT)).map((x) => x.slice(HUNT.length));
  /** V1 hunts `victim`, with no block; true if a block was ever offered to
   *  the seats named. */
  const hunt = (g: Game, victim: string): Set<string> => {
    const blockers = new Set<string>();
    pick(g.engine, HUNT + victim);
    drive(g.engine, () => {
      if (offered(g.engine, "block:")) blockers.add(g.engine.decision()!.seat);
      return settled(g.state)();
    });
    return blockers;
  };

  it("goes on another Methuselah's vampire with capacity above 6, ready or in torpor", () => {
    const g = master((s) => {
      seat(s, "Bob").minions.push(
        makeMinion("B6", "Bob", { capacity: 6 }),
        makeMinion("B7", "Bob", { capacity: 7, inTorpor: true }),
        makeAlly("A", "Bob", 9),
      );
      give(s, "Alice", LEGACY);
    });
    const targets = ids(g.engine).filter((x) => x.startsWith(`play:${LEGACY}`)).map((x) => x.split(":")[3]);
    expect(targets.sort()).toEqual(["B7", "M"]);

    pick(g.engine, `play:${LEGACY}:-:M`);
    drive(g.engine, settled(g.state));
    expect(must(g.state, "M").attached.map((p) => [p.card.name, p.controller])).toEqual([[LEGACY, "Alice"]]);
  });

  it("isn't offered with no such vampire", () => {
    const g = master((s) => {
      must(s, "M").capacity = 6;
      give(s, "Alice", LEGACY);
    });
    expect(offered(g.engine, `play:${LEGACY}`)).toBe(false);
  });

  it("bars the basic hunt of its bearer alone, and no hunt action card", () => {
    const g = cursed((s) => {
      must(s, "V1").clan = "Hecata";
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Bob").ashHeap = [{ id: "dead", name: "Mylan Horseed" }];
      give(s, "Alice", "Psychophagia");
    });
    expect(offered(g.engine, "hunt:V1")).toBe(false);
    expect(offered(g.engine, "hunt:V2")).toBe(true);
    expect(offered(g.engine, "play:Psychophagia:basic:V1")).toBe(true);
  });

  it("steals 1 blood at +1 stealth, blocked by the target's controller only", () => {
    const g = cursed();
    expect(victims(g).sort()).toEqual(["M", "N", "W"]);
    pick(g.engine, `${HUNT}M`);
    expect(action(g.state)).toMatchObject({ actionKind: "hunt", directed: true, target: "Bob" });
    expect(currentStealth(g.state, action(g.state)!.actionId)).toBe(1);

    const other = cursed();
    expect([...hunt(other, "M")]).toEqual(["Bob"]);
    expect([blood(other.state, "V1"), blood(other.state, "M")]).toEqual([8, 6]);
  });

  it("takes the hunt value from the target, no more than it has, and loses the excess", () => {
    // +1 hunt: 2 of them. W has 1 blood: 1. V1 has room for 1 only.
    const two = cursed((s) => {
      must(s, "V1").blood = 3;
      must(s, "V1").attached[0]!.statics.hunt = 1;
    });
    hunt(two, "M");
    expect([blood(two.state, "V1"), blood(two.state, "M")]).toEqual([5, 5]);

    const poor = cursed((s) => {
      Object.assign(must(s, "V1"), { blood: 3 });
      must(s, "V1").attached[0]!.statics.hunt = 1;
      must(s, "W").blood = 1;
    });
    hunt(poor, "W");
    expect([blood(poor.state, "V1"), blood(poor.state, "W")]).toEqual([4, 0]);

    const full = cursed((s) => (must(s, "V1").attached[0]!.statics.hunt = 1));
    hunt(full, "M");
    expect([blood(full.state, "V1"), blood(full.state, "M")]).toEqual([8, 5]);
  });

  it("can aim at a vampire of the same Methuselah, and then it's undirected", () => {
    const g = cursed((s) => seat(s, "Alice").minions.push(makeMinion("V2", "Alice")));
    pick(g.engine, `${HUNT}V2`);
    expect(action(g.state)!.directed).toBe(false);
    drive(g.engine, settled(g.state));
    expect([blood(g.state, "V1"), blood(g.state, "V2")]).toEqual([8, 1]);
  });

  it("is once per turn", () => {
    const g = cursed();
    hunt(g, "M");
    must(g.state, "V1").locked = false;
    const again = new VtesEngine(g.state, testRegistry);
    expect(offered(again, HUNT)).toBe(false);
  });

  it("is the mandatory hunt of a bearer with no blood, even off an empty vampire", () => {
    const g = cursed((s) => {
      must(s, "V1").blood = 0;
      must(s, "M").blood = 0;
    });
    expect(offered(g.engine, "bleed:V1")).toBe(false);
    expect(offered(g.engine, "hunt:V1")).toBe(false);
    expect(victims(g)).toContain("M");
    hunt(g, "M");
    expect(events(g.state, "ActionResolved").map((e) => e.success)).toEqual([true]);
    expect(blood(g.state, "V1")).toBe(0);
  });

  it("leaves a bearer with no blood stuck only when there's no other vampire", () => {
    const g = cursed((s) => {
      must(s, "V1").blood = 0;
      seat(s, "Alice").minions.push(makeAlly("A", "Alice", 2));
      seat(s, "Bob").minions = [];
      seat(s, "Carol").minions = [];
    });
    expect(ids(g.engine).filter((x) => x.includes(":V1") || x.includes("V1:"))).toEqual([]);
    // "This does not prevent your other minions from performing actions" (p. 19).
    expect(offered(g.engine, "bleed:A")).toBe(true);
  });

  it("doesn't reach a vampire that can't be a target of others' actions", () => {
    const g = cursed((s) =>
      attach(s, "M", "haven", "Secure Haven", { controller: "Bob", tags: ["Secure Haven", "location", "haven"] }),
    );
    expect(victims(g).sort()).toEqual(["N", "W"]);
  });
});

describe("Vicissitude Poisoning", () => {
  const counters = (s: GameState): number => must(s, "V1").attached.find((p) => p.card.id === "poison")!.counters ?? 0;
  /** Bob's poison is on Alice's V1 (capacity 4), 1 card from too much. */
  const poisoned = (n: number, tweak: (s: GameState) => void = () => {}): Game =>
    board((s) => {
      Object.assign(must(s, "V1"), {
        clan: "Tzimisce",
        capacity: 4,
        blood: 4,
        disciplines: { vic: "superior", dom: "superior" },
      });
      attach(s, "V1", "poison", POISON, { controller: "Bob", owner: "Bob", counters: n });
      tweak(s);
    });
  const bleedInto = (g: Game, card: string): void => {
    pick(g.engine, "bleed:V1");
    drive(g.engine, can(g.engine, card), ["block:M"]);
    pick(g.engine, card);
  };

  it("goes on any Tzimisce, and on nobody else", () => {
    const g = master((s) => {
      must(s, "M").clan = "Tzimisce";
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { clan: "Tzimisce", inTorpor: true }));
      give(s, "Alice", POISON);
    });
    const targets = ids(g.engine).filter((x) => x.startsWith(`play:${POISON}`)).map((x) => x.split(":")[3]);
    expect(targets.sort()).toEqual(["M", "V2"]);
    pick(g.engine, `play:${POISON}:-:M`);
    drive(g.engine, settled(g.state));
    expect(must(g.state, "M").attached.map((p) => [p.card.name, p.controller])).toEqual([[POISON, "Alice"]]);
  });

  it("burns the vampire when the combat ends, not during it", () => {
    const g = poisoned(4, (s) => give(s, "Alice", "Inner Essence"));
    bleedInto(g, "play:Inner Essence:basic:V1");
    drive(g.engine, () => counters(g.state) === 5);
    expect(combat(g.state)).toBeDefined();
    expect(inPlay(g.state, "V1")).toBe(true);

    drive(g.engine, combatOver(g.state));
    expect(inPlay(g.state, "V1")).toBe(false);
    // The poison was Bob's: a burned card goes to its owner's ash heap (p. 16).
    expect(heap(g.state, "Bob")).toContain("poison");
  });

  it("burns the vampire when the action ends, after the bleed", () => {
    const g = poisoned(4, (s) => give(s, "Alice", "Changeling"));
    bleedInto2(g);
    drive(g.engine, () => counters(g.state) === 5);
    const before = seat(g.state, "Bob").pool;
    drive(g.engine, () => events(g.state, "ActionResolved").length > 0);
    drive(g.engine, settled(g.state));
    expect(seat(g.state, "Bob").pool).toBe(before - 2);
    expect(inPlay(g.state, "V1")).toBe(false);
  });

  /** V1 bleeds and plays Changeling, unblocked. */
  function bleedInto2(g: Game): void {
    pick(g.engine, "bleed:V1");
    drive(g.engine, can(g.engine, "play:Changeling:basic:V1"));
    pick(g.engine, "play:Changeling:basic:V1");
  }

  it("spares a vampire with no more counters than capacity", () => {
    const g = poisoned(3, (s) => give(s, "Alice", "Changeling"));
    bleedInto2(g);
    drive(g.engine, settled(g.state));
    expect(counters(g.state)).toBe(4);
    expect(inPlay(g.state, "V1")).toBe(true);
  });

  it("counts a canceled card", () => {
    // "A cancelled card has no effect, but it is still considered played"
    // [ANK 20190104].
    const g = poisoned(4, (s) => {
      give(s, "Alice", "Changeling");
      give(s, "Carol", "Direct Intervention");
    });
    bleedInto2(g);
    drive(g.engine, can(g.engine, "play:Direct Intervention"));
    pick(g.engine, "play:Direct Intervention");
    drive(g.engine, settled(g.state));
    expect(events(g.state, "CardCanceled").map((e) => e.name)).toEqual(["Changeling"]);
    expect(seat(g.state, "Bob").pool).toBe(9);
    expect(inPlay(g.state, "V1")).toBe(false);
  });

  it("doesn't count a card that requires another Discipline, or another vampire's", () => {
    const g = poisoned(4, (s) => {
      give(s, "Alice", "Conditioning");
      must(s, "M").disciplines = { vic: "basic" };
      give(s, "Bob", "Inner Essence");
    });
    pick(g.engine, "bleed:V1");
    drive(g.engine, can(g.engine, "play:Conditioning:basic:V1"));
    pick(g.engine, "play:Conditioning:basic:V1");
    drive(g.engine, settled(g.state));
    expect(counters(g.state)).toBe(4);

    const other = poisoned(4, (s) => {
      must(s, "M").disciplines = { vic: "basic" };
      give(s, "Bob", "Inner Essence");
    });
    bleedInto(other, "play:Inner Essence:basic:M");
    drive(other.engine, settled(other.state));
    expect(events(other.state, "CardPlayed").map((e) => e.name)).toEqual(["Inner Essence"]);
    expect(counters(other.state)).toBe(4);
    expect(inPlay(other.state, "V1")).toBe(true);
  });

  it("asks for the capacity as the action ends", () => {
    const g = poisoned(4, (s) => give(s, "Alice", "Changeling"));
    bleedInto2(g);
    drive(g.engine, () => counters(g.state) === 5);
    must(g.state, "V1").capacity = 5;
    drive(g.engine, settled(g.state));
    expect(inPlay(g.state, "V1")).toBe(true);
  });
});

describe("Political Seizure", () => {
  function location(s: GameState, who: string, id: string, name: string, over: Partial<PermanentInPlay> = {}): void {
    seat(s, who).permanents.push({
      card: { id, name },
      owner: who,
      locked: false,
      usedThisPhase: false,
      statics: { ...(testRegistry[name]!.permanentStatics ?? {}) },
      tags: ["location"],
      ...over,
    });
  }
  const contested = (s: GameState, who: string): string[] => (seat(s, who).contested ?? []).map((c) => c.card.id);
  const mine = (s: GameState, who: string): string[] => seat(s, who).permanents.map((p) => p.card.id);
  /** Alice plays it on `target`. */
  const seize = (target: string, tweak: (s: GameState) => void): Game => {
    const g = master((s) => {
      give(s, "Alice", SEIZURE);
      tweak(s);
    });
    pick(g.engine, `play:${SEIZURE}:-:${target}:`);
    drive(g.engine, settled(g.state));
    return g;
  };
  const onLibrary = (tweak: (s: GameState) => void = () => {}): Game =>
    seize("lib", (s) => {
      location(s, "Bob", "lib", LIBRARY);
      tweak(s);
    });
  /** The named seat's unlock phase starts; its contest answers, in order. */
  const unlock = (g: Game, who: string, ...answers: ("pay" | "yield")[]): Game => {
    const tf = turnOf(g.state);
    g.state.frames = [tf];
    Object.assign(tf, {
      seat: who,
      phase: "unlock",
      unlockDone: false,
      edgeDone: false,
      unlockAbilitiesDone: false,
      unlockOthersDone: [],
    });
    delete tf.contestsDone;
    delete tf.contestsHandled;
    const next = { state: g.state, engine: new VtesEngine(g.state, testRegistry) };
    for (const a of answers) {
      const o = ids(next.engine).find((x) => x.startsWith("choice:contest:") && x.endsWith(`:${a}`));
      if (!o) throw new Error(`${who} isn't asked to ${a}: ${ids(next.engine).join(", ")}`);
      next.engine.choose(o);
    }
    next.engine.decision();
    return next;
  };

  it("names a location of another Methuselah's, on a minion or not, and nothing else", () => {
    const g = master((s) => {
      give(s, "Alice", SEIZURE);
      location(s, "Alice", "own", LIBRARY);
      location(s, "Bob", "b", "Channel 10");
      attach(s, "N", "pier", "Pier 13, Port of Baltimore");
      attach(s, "M", "bike", "Sport Bike");
    });
    const targets = ids(g.engine).filter((x) => x.startsWith(`play:${SEIZURE}`)).map((x) => x.split(":")[3]);
    expect(targets.sort()).toEqual(["b", "pier"]);

    const none = master((s) => {
      give(s, "Alice", SEIZURE);
      location(s, "Alice", "own", LIBRARY);
    });
    expect(offered(none.engine, `play:${SEIZURE}`)).toBe(false);
  });

  it("costs 2 pool and asks for no Lasombra", () => {
    // A clan icon on a master is no requirement (p. 10).
    const g = onLibrary();
    expect(seat(g.state, "Alice").pool).toBe(8);
    expect(testRegistry[SEIZURE]!.requiresClans?.() ?? []).toEqual([]);
  });

  it("turns both cards face down and out of play, where everybody can see what's contested", () => {
    const g = onLibrary();
    expect(mine(g.state, "Bob")).toEqual([]);
    expect(contested(g.state, "Bob")).toEqual(["lib"]);
    expect(contested(g.state, "Alice")).toEqual(["Alice-h0"]);
    expect(heap(g.state, "Alice")).toEqual([]);
    const seen = redactFor(g.state, "Carol").seats.find((s) => s.id === "Alice")!.contested;
    expect(seen).toEqual([{ card: { id: "Alice-h0", name: SEIZURE }, contests: { id: "lib", name: LIBRARY } }]);
  });

  it("costs each side 1 pool in its own unlock phase", () => {
    let g = onLibrary();
    g = unlock(g, "Bob", "pay");
    expect(seat(g.state, "Bob").pool).toBe(9);
    g = unlock(g, "Alice", "pay");
    expect(seat(g.state, "Alice").pool).toBe(7);
    expect([contested(g.state, "Bob"), contested(g.state, "Alice")]).toEqual([["lib"], ["Alice-h0"]]);
  });

  it("takes the last copy, face up and unlocked at once, when it would be yielded", () => {
    const g = unlock(onLibrary((s) => (seat(s, "Bob").permanents[0]!.locked = true)), "Bob", "yield");
    expect(seat(g.state, "Alice").permanents).toMatchObject([
      { card: { id: "lib" }, controller: "Alice", owner: "Bob", locked: false },
    ]);
    expect([contested(g.state, "Bob"), contested(g.state, "Alice")]).toEqual([[], []]);
    expect([heap(g.state, "Alice"), heap(g.state, "Bob")]).toEqual([["Alice-h0"], []]);
    expect(seat(g.state, "Bob").pool).toBe(10);
  });

  it("gives nothing to its player when it's yielded itself", () => {
    // "The location does not come under your control" [LSJ 19980223].
    let g = unlock(onLibrary(), "Alice", "yield");
    expect(heap(g.state, "Alice")).toEqual(["Alice-h0"]);
    expect([mine(g.state, "Alice"), mine(g.state, "Bob")]).toEqual([[], []]);
    // The holder's next unlock phase turns it face up (p. 17).
    g = unlock(g, "Bob");
    expect(mine(g.state, "Bob")).toEqual(["lib"]);
    expect(contested(g.state, "Bob")).toEqual([]);
  });

  it("doesn't take a copy while another one is contested", () => {
    // Carol's own library joins, so Bob's isn't the last copy.
    let g = onLibrary();
    location(g.state, "Carol", "lib2", LIBRARY);
    g = unlock(g, "Bob", "yield");
    expect(heap(g.state, "Bob")).toEqual(["lib"]);
    expect(contested(g.state, "Alice")).toEqual(["Alice-h0"]);
    expect(contested(g.state, "Carol")).toEqual(["lib2"]);
    // Now Carol's is.
    g = unlock(g, "Carol", "yield");
    expect(mine(g.state, "Alice")).toEqual(["lib2"]);
    expect(heap(g.state, "Alice")).toEqual(["Alice-h0"]);
  });

  it("leaves another copy of a location that isn't unique in play", () => {
    expect(testRegistry[TEMPLE]!.isUnique ?? false).toBe(false);
    let g = seize("b1", (s) => {
      location(s, "Bob", "b1", TEMPLE);
      location(s, "Carol", "c1", TEMPLE);
    });
    expect(contested(g.state, "Bob")).toEqual(["b1"]);
    expect(mine(g.state, "Carol")).toEqual(["c1"]);
    g = unlock(g, "Bob", "yield");
    expect(mine(g.state, "Alice")).toEqual(["b1"]);
    expect(mine(g.state, "Carol")).toEqual(["c1"]);
  });

  it("burns when the holder is ousted, and gives the location back when its player is", () => {
    const holder = onLibrary();
    holder.engine.emit({ type: "Ousted", seat: "Bob" });
    holder.engine.decision();
    expect(contested(holder.state, "Alice")).toEqual([]);
    expect(heap(holder.state, "Alice")).toEqual(["Alice-h0"]);
    expect(mine(holder.state, "Alice")).toEqual([]);

    let player = onLibrary();
    player.engine.emit({ type: "Ousted", seat: "Alice" });
    player = unlock(player, "Bob");
    expect(mine(player.state, "Bob")).toEqual(["lib"]);
  });

  it("puts a location that was on a minion on any minion of its player's", () => {
    const g = unlock(
      seize("pier", (s) => {
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
        attach(s, "M", "pier", "Pier 13, Port of Baltimore", { owner: "Bob" });
      }),
      "Bob",
      "yield",
    );
    const asked = ids(g.engine);
    expect(asked.map((x) => x.split(":rehome:")[1])).toEqual(["V1", "V2"]);
    g.engine.choose(asked[1]!);
    expect(must(g.state, "M").attached).toEqual([]);
    expect(must(g.state, "V2").attached.map((p) => [p.card.id, p.controller])).toEqual([["pier", "Alice"]]);
  });

  it("burns a location from a minion when its player has no minions, and follows one whose minion is gone", () => {
    const pier = (over: (s: GameState) => void): Game => {
      const g = seize("pier", (s) => attach(s, "M", "pier", "Pier 13, Port of Baltimore", { owner: "Bob" }));
      over(g.state);
      return unlock(g, "Bob", "yield");
    };
    const none = pier((s) => (seat(s, "Alice").minions = []));
    expect(heap(none.state, "Bob")).toEqual(["pier"]);
    expect(must(none.state, "M").attached).toEqual([]);

    const gone = pier((s) => (seat(s, "Bob").minions = seat(s, "Bob").minions.filter((m) => m.id !== "M")));
    pick(gone.engine, "choice:Pier 13, Port of Baltimore:pier:rehome:V1");
    expect(must(gone.state, "V1").attached.map((p) => p.card.id)).toEqual(["pier"]);
    expect(mine(gone.state, "Alice")).toEqual([]);
  });

  it("lets a second Political Seizure contest on after the first has won", () => {
    for (const name of [LIBRARY, TEMPLE]) {
      let g = seize("lib", (s) => location(s, "Bob", "lib", name));
      // Carol's stands for one played in the same turn, before this one.
      seat(g.state, "Carol").contested = [{ card: { id: "second", name: SEIZURE }, contests: { id: "lib", name } }];
      // Carol sits first after Bob, so Carol's takes it, and Alice's contests on.
      g = unlock(g, "Bob", "yield");
      expect(heap(g.state, "Carol"), name).toEqual(["second"]);
      expect([contested(g.state, "Carol"), contested(g.state, "Alice")], name).toEqual([["lib"], ["Alice-h0"]]);
    }
  });

  it("pays High Museum of Art's player once for losing it, and its new one for gaining it", () => {
    const MUSEUM = "High Museum of Art, Atlanta";
    const g = seize("lib", (s) => location(s, "Bob", "lib", MUSEUM));
    expect(seat(g.state, "Bob").pool).toBe(6);
    const after = unlock(g, "Bob", "yield");
    expect([seat(after.state, "Bob").pool, seat(after.state, "Alice").pool]).toEqual([6, 12]);
  });

  it("does nothing once the location has left play, or if it's canceled", () => {
    const g = master((s) => {
      give(s, "Alice", SEIZURE);
      // Something Carol could play, so that the as-played period is open.
      give(s, "Carol", "Sudden Reversal");
      location(s, "Bob", "lib", LIBRARY);
    });
    pick(g.engine, `play:${SEIZURE}`);
    drive(g.engine, can(g.engine, "play:Sudden Reversal"));
    seat(g.state, "Bob").permanents = [];
    drive(g.engine, settled(g.state));
    expect(heap(g.state, "Alice")).toEqual(["Alice-h0"]);
    expect(contested(g.state, "Alice")).toEqual([]);

    const canceled = master((s) => {
      give(s, "Alice", SEIZURE);
      give(s, "Carol", "Sudden Reversal");
      location(s, "Bob", "lib", LIBRARY);
    });
    pick(canceled.engine, `play:${SEIZURE}`);
    drive(canceled.engine, can(canceled.engine, "play:Sudden Reversal"));
    pick(canceled.engine, "play:Sudden Reversal");
    drive(canceled.engine, settled(canceled.state));
    expect(mine(canceled.state, "Bob")).toEqual(["lib"]);
    expect(heap(canceled.state, "Alice")).toEqual(["Alice-h0"]);
  });
});
