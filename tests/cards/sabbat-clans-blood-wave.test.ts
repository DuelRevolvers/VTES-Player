/**
 * Bundle I, wave I6 (docs/sabbat-clans-design.md §8): blood, pool, and
 * unlocking. Kyle Strathcona (200797), Venere Carboni (201435), Ventrue
 * Investment (102110), Bay and Howl (100143), Patronage (101375), and
 * Zillah's Tears (102206). The printed "only one each turn" limit that
 * Patronage needed is tested with Instability's too.
 *
 * It starts in Alice's turn. Her prey is Bob (W and M), and Carol (N) is
 * Bob's prey. In the unlock-phase tests, Bob's M is the named vampire.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { ActionFrame, GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { asVampire, at, attach, blood, board, can, drive, events, give, ids, must, offered, pick, seat, stock } from "./block-combat.ts";

const KYLE = "Kyle Strathcona, Cardinal of Canada (G2)";
const VENERE = "Venere Carboni (G3)";
const INVESTMENT = "Ventrue Investment";
const HOWL = "Bay and Howl";
const PATRONAGE = "Patronage";
const TEARS = "Zillah's Tears";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
/** One more vampire for `who`. */
const vamp = (id: string, who: string, over: Parameters<typeof makeMinion>[2] = {}): Tweak => (s) =>
  void seat(s, who).minions.push(makeMinion(id, who, { capacity: 6, blood: 3, ...over }));

const minionPhase = (engine: VtesEngine, who: string) => at(engine, who, "turn.minion");
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, dp.seat));
};
const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(engine.state, dp.seat));
};

/** Bob's M is `name`. Walks from Alice's turn to the first offer of its
 *  ability, or to Bob's minion phase. */
function unlock(name: string, tweak: Tweak = () => {}) {
  const ability = `ability:${name}:M:`;
  // A library, so that Bob isn't offered a withdrawal.
  const { state, engine } = board(all((s) => asVampire(s, "M", name), (s) => stock(s, "Bob", 3), tweak));
  const seen: string[] = [];
  drive(
    engine,
    () => {
      if (offered(engine, ability)) {
        seen.push(`${engine.decision()!.seat} ${engine.decision()!.window}`);
        return true;
      }
      return minionPhase(engine, "Bob")();
    },
    ["end"],
  );
  return { state, engine, seen, offers: ids(engine).filter((o) => o.startsWith(ability)).map((o) => o.slice(ability.length)) };
}
/** Is `prefix` offered from here to when `until` holds? */
function ever(engine: VtesEngine, prefix: string, until: () => boolean): boolean {
  let found = false;
  drive(
    engine,
    () => {
      found ||= offered(engine, prefix);
      return until();
    },
    ["end"],
  );
  return found;
}
/** Alice's master phase, with `n` master phase actions. */
const master = (n = 1): Tweak => (s) => {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  Object.assign(tf, { phase: "master", masterActionsLeft: n });
};
const action = (s: GameState): ActionFrame => {
  const f = s.frames.find((x): x is ActionFrame => x.kind === "action");
  if (!f) throw new Error("no action");
  return f;
};

// ---------------------------------------------------------------------------

describe("Kyle Strathcona (200797): 1 blood to another controlled Sabbat vampire", () => {
  /** Everybody else is no Sabbat vampire until a test says so. */
  const base: Tweak = (s) => {
    for (const id of ["V1", "W", "N"]) Object.assign(must(s, id), { sect: "camarilla", capacity: 8, blood: 3 });
    must(s, "M").sect = "sabbat";
  };
  const kyle = (tweak: Tweak) => unlock(KYLE, all(base, tweak));

  it("goes to any Methuselah's Sabbat vampire, once, in his controller's unlock phase", () => {
    const { state, engine, seen, offers } = kyle((s) => {
      for (const id of ["V1", "W", "N"]) must(s, id).sect = "sabbat";
    });
    expect(seen).toEqual(["Bob turn.unlock"]);
    expect(offers).toEqual(["bloodto:V1", "bloodto:W", "bloodto:N"]);
    pick(engine, `ability:${KYLE}:M:bloodto:N`);
    expect([blood(state, "M"), blood(state, "N")]).toEqual([6, 4]);
    expect(ever(engine, `ability:${KYLE}`, minionPhase(engine, "Bob"))).toBe(false);
  });

  it("works from torpor and into torpor, because neither says 'ready' [LSJ 20011022]", () => {
    const { state, engine, offers } = kyle((s) => {
      must(s, "M").inTorpor = true;
      Object.assign(must(s, "W"), { sect: "sabbat", inTorpor: true });
    });
    expect(offers).toEqual(["bloodto:W"]);
    pick(engine, `ability:${KYLE}:M:bloodto:W`);
    expect(blood(state, "W")).toBe(4);
  });

  it.each<[string, Tweak]>([
    ["himself", () => {}],
    ["a full vampire", (s) => { Object.assign(must(s, "W"), { sect: "sabbat", blood: 8 }); }],
    ["a vampire of another sect", (s) => { must(s, "W").sect = "anarch"; }],
    ["an uncontrolled vampire", (s) => {
      seat(s, "Bob").uncontrolled.push({ card: makeMinion("U", "Bob", { sect: "sabbat", capacity: 6 }), counters: 1 });
    }],
    ["an ally", (s) => { seat(s, "Bob").minions.push(makeAlly("A", "Bob", 1, { sect: "sabbat", capacity: 4 })); }],
    ["anybody, with no blood to give", (s) => { must(s, "W").sect = "sabbat"; must(s, "M").blood = 0; }],
  ])("NEGATIVE SPACE: not to %s", (_what, tweak) => {
    expect(kyle(tweak).offers).toEqual([]);
  });

  it("the bot feeds its own poorer vampire, never a rival's, and never empties him", () => {
    const mine = kyle((s) => { must(s, "W").sect = "sabbat"; must(s, "N").sect = "sabbat"; });
    expect(bot(mine.state, mine.engine)).toBe(`ability:${KYLE}:M:bloodto:W`);
    const theirs = kyle((s) => { must(s, "N").sect = "sabbat"; });
    expect(theirs.offers).toEqual(["bloodto:N"]);
    expect(bot(theirs.state, theirs.engine)).toBe("pass");
    const poor = kyle((s) => { must(s, "W").sect = "sabbat"; must(s, "M").blood = 4; });
    expect(bot(poor.state, poor.engine)).toBe("pass");
  });
});

// ---------------------------------------------------------------------------

describe("Venere Carboni (201435): 1 blood to leave torpor in your unlock phase", () => {
  const down: Tweak = (s) => { Object.assign(must(s, "M"), { inTorpor: true, blood: 1 }); };

  it("moves him to the ready region without an action, so nobody can block it", () => {
    const { state, engine, seen, offers } = unlock(VENERE, down);
    expect([seen, offers]).toEqual([["Bob turn.unlock"], ["leavetorpor"]]);
    pick(engine, `ability:${VENERE}:M:leavetorpor`);
    expect(must(state, "M")).toMatchObject({ inTorpor: false, blood: 0 });
    expect(events(state, "LeftTorpor").map((e) => e.minion)).toEqual(["M"]);
    expect(events(state, "ActionAnnounced")).toEqual([]);
    expect(ever(engine, `ability:${VENERE}`, minionPhase(engine, "Bob"))).toBe(false);
  });

  it("may be declined", () => {
    const { state, engine } = unlock(VENERE, down);
    pick(engine, "pass");
    drive(engine, minionPhase(engine, "Bob"));
    expect(must(state, "M")).toMatchObject({ inTorpor: true, blood: 1 });
  });

  it("NEGATIVE SPACE: not while he's ready, with no blood, or for another vampire in torpor", () => {
    expect(unlock(VENERE).seen).toEqual([]);
    expect(unlock(VENERE, all(down, (s) => { must(s, "M").blood = 0; })).seen).toEqual([]);
    expect(unlock(VENERE, (s) => { must(s, "W").inTorpor = true; }).seen).toEqual([]);
  });

  it("the bot does it", () => {
    const { state, engine } = unlock(VENERE, down);
    expect(bot(state, engine)).toBe(`ability:${VENERE}:M:leavetorpor`);
  });
});

// ---------------------------------------------------------------------------

describe("Ventrue Investment (102110): 1 blood for each Ventrue antitribu you control", () => {
  const VA = { clan: "Ventrue antitribu" as const };
  const TAKE = `ability:${INVESTMENT}:Alice-h0:store:0`;
  /** Alice plays it in her master phase, with `n` master phase actions. */
  function played(n: number, tweak: Tweak) {
    const { state, engine } = board(all(master(n), (s) => give(s, "Alice", INVESTMENT), tweak));
    pick(engine, `play:${INVESTMENT}`);
    drive(engine, at(engine, "Alice", "turn.master"));
    return { state, engine };
  }
  const card = (s: GameState) => seat(s, "Alice").permanents.find((p) => p.card.name === INVESTMENT);

  it("counts them in torpor too, and pays 1 pool for each master phase action", () => {
    const { state, engine } = played(2, all(vamp("A1", "Alice", VA), vamp("A2", "Alice", { ...VA, inTorpor: true }), vamp("A3", "Alice", VA)));
    expect(card(state)).toMatchObject({ counters: 3, tags: ["investment"] });
    pick(engine, TAKE);
    expect(card(state)!.counters).toBe(2);
    expect(seat(state, "Alice").pool).toBe(11);
    // The play and the move have spent both actions.
    expect(offered(engine, TAKE)).toBe(false);
  });

  it("NEGATIVE SPACE: no move without a master phase action", () => {
    const { engine } = played(1, vamp("A1", "Alice", VA));
    expect(offered(engine, TAKE)).toBe(false);
  });

  it("burns with its last blood", () => {
    const { state, engine } = played(2, vamp("A1", "Alice", VA));
    pick(engine, TAKE);
    expect(card(state)).toBeUndefined();
    expect(seat(state, "Alice").ashHeap!.map((c) => c.name)).toContain(INVESTMENT);
  });

  it("burns at once with none, and a plain Ventrue or a rival's doesn't count", () => {
    const { state } = played(1, all(vamp("P", "Alice", { clan: "Ventrue" }), vamp("B1", "Bob", VA)));
    expect(events(state, "PermanentEnteredPlay").map((e) => e.name)).toEqual([INVESTMENT]);
    expect(card(state)).toBeUndefined();
    expect(seat(state, "Alice").ashHeap!.map((c) => c.name)).toContain(INVESTMENT);
  });

  it("the bot cashes it", () => {
    const { state, engine } = played(2, vamp("A1", "Alice", VA));
    expect(bot(state, engine)).toBe(TAKE);
  });
});

// ---------------------------------------------------------------------------

describe("Bay and Howl (100143): 1 blood from each ready Gangrel antitribu", () => {
  const GA = { clan: "Gangrel antitribu" as const };
  const region = (id: string, over: Parameters<typeof makeMinion>[2] = {}, counters = 0): Tweak => (s) =>
    void seat(s, "Alice").uncontrolled.push({ card: makeMinion(id, "Alice", { ...GA, capacity: 9, ...over }), counters });
  const howl = (...tweaks: Tweak[]) =>
    board(all(master(), (s) => give(s, "Alice", HOWL), vamp("G1", "Alice", GA), vamp("G2", "Alice", GA), ...tweaks));
  const targets = (engine: VtesEngine): string[] =>
    (engine.decision()!.options as LegalOption[]).flatMap((o) =>
      o.kind === "playCard" && o.name === HOWL ? [o.params["target"]!] : [],
    );

  it("takes 1 from each and gives it all to the one chosen, older or younger", () => {
    const { state, engine } = howl(region("U1", {}, 1), region("U2", { capacity: 2 }));
    expect(targets(engine)).toEqual(["U1", "U2"]);
    pick(engine, engine.decision()!.options.find((o) => o.kind === "playCard" && o.params["target"] === "U1")!.id);
    drive(engine, at(engine, "Alice", "turn.master"));
    expect([blood(state, "G1"), blood(state, "G2")]).toEqual([2, 2]);
    expect(seat(state, "Alice").uncontrolled.map((u) => u.counters)).toEqual([3, 0]);
  });

  it("NEGATIVE SPACE: nothing from one in torpor, one with no blood, another clan, or a rival's", () => {
    const { state, engine } = howl(
      region("U1"),
      vamp("G3", "Alice", { ...GA, inTorpor: true }),
      vamp("G4", "Alice", { ...GA, blood: 0 }),
      vamp("P", "Alice", { clan: "Gangrel" }),
      vamp("B1", "Bob", GA),
    );
    pick(engine, `play:${HOWL}`);
    drive(engine, at(engine, "Alice", "turn.master"));
    expect(["G1", "G2", "G3", "G4", "P", "B1"].map((id) => blood(state, id))).toEqual([2, 2, 3, 0, 3, 3]);
    expect(seat(state, "Alice").uncontrolled[0]!.counters).toBe(2);
  });

  it("NEGATIVE SPACE: not to another clan or one that is full, and not with nobody to give", () => {
    expect(targets(howl(region("U1", { clan: "Gangrel" }), region("U2", { capacity: 3 }, 3)).engine)).toEqual([]);
    expect(targets(howl(region("U1"), (s) => { must(s, "G1").blood = 0; must(s, "G2").inTorpor = true; }).engine)).toEqual([]);
  });

  it("the bot plays it", () => {
    const { state, engine } = howl(region("U1"));
    expect(bot(state, engine)).toContain(`play:${HOWL}`);
  });
});

// ---------------------------------------------------------------------------

describe("Patronage (101375): unlock a younger Toreador antitribu and this vampire", () => {
  const TA = { clan: "Toreador antitribu" as const };
  /** V1 is a Toreador antitribu of capacity 8, and Y a locked one of 4. */
  const base = all((s) => { must(s, "V1").clan = TA.clan; give(s, "Alice", PATRONAGE, PATRONAGE); }, vamp("Y", "Alice", { ...TA, capacity: 4, locked: true }));
  const plays = (engine: VtesEngine): string[] =>
    engine.decision()!.options.flatMap((o) => (o.kind === "playCard" && o.name === PATRONAGE ? [`${o.minion}>${o.params["target"]}`] : []));
  const patronage = (...tweaks: Tweak[]) => board(all(base, ...tweaks));

  it("unlocks both as a +1 stealth undirected action, for 1 pool", () => {
    const { state, engine } = patronage();
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect(action(state).directed).toBe(false);
    drive(engine, () => viewFor(state, "Alice").action !== undefined);
    expect(viewFor(state, "Alice").action!.stealth).toBe(1);
    expect(must(state, "V1").locked).toBe(true);
    drive(engine, minionPhase(engine, "Alice"));
    expect([must(state, "V1").locked, must(state, "Y").locked]).toEqual([false, false]);
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("can unlock another Methuselah's, and is then directed at them (p. 25)", () => {
    const { state, engine } = patronage((s) => {
      Object.assign(must(s, "N"), { ...TA, capacity: 4, locked: true });
      must(s, "Y").locked = false;
    });
    expect(plays(engine)).toEqual(["V1>N", "V1>N"]);
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect(action(state)).toMatchObject({ directed: true, target: "Carol" });
    drive(engine, minionPhase(engine, "Alice"));
    expect([must(state, "V1").locked, must(state, "N").locked]).toEqual([false, false]);
  });

  it("NEGATIVE SPACE: not for one of the same capacity, an unlocked one, another clan, or an ally", () => {
    expect(plays(patronage().engine)).toEqual(["V1>Y", "V1>Y"]);
    for (const over of [{ capacity: 8 }, { locked: false }, { clan: "Toreador" as const }, { kind: "ally" as const }]) {
      expect(plays(patronage((s) => { Object.assign(must(s, "Y"), over); }).engine), JSON.stringify(over)).toEqual([]);
    }
  });

  it("NEGATIVE SPACE: only a Toreador antitribu can play it", () => {
    expect(plays(patronage((s) => { must(s, "V1").clan = "Toreador"; }).engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: a blocked one unlocks nobody", () => {
    const { state, engine } = patronage((s) => { attach(s, "M", "eyes", "Double Deuce", { statics: { intercept: 1 } }); });
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, minionPhase(engine, "Alice"), ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect([must(state, "V1").locked, must(state, "Y").locked]).toEqual([true, true]);
  });

  /** A second Toreador antitribu who could play the second copy. */
  const two = all(vamp("V2", "Alice", { ...TA, capacity: 9 }), vamp("Z", "Alice", { ...TA, capacity: 3, locked: true }));

  it("you may play only one each turn, with any vampire", () => {
    const { engine } = patronage(two);
    expect(plays(engine)).toContain("V2>Z");
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, minionPhase(engine, "Alice"));
    // Positive control: V2 can still act.
    expect(offered(engine, "bleed:V2")).toBe(true);
    expect(plays(engine)).toEqual([]);
  });

  it("a canceled one still counts: it was played [ANK 20190104]", () => {
    const { state, engine } = patronage(two, (s) => give(s, "Carol", "Direct Intervention"));
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, minionPhase(engine, "Alice"), ["play:Direct Intervention"]);
    expect(events(state, "CardCanceled").map((e) => e.name)).toEqual([PATRONAGE]);
    // The action was never performed, so V1 is free to act.
    expect(must(state, "V1").locked).toBe(false);
    expect(plays(engine)).toEqual([]);
  });

  it("'you' is the player: another Methuselah has their own, and so do you next turn", () => {
    const { engine } = patronage(two, vamp("B1", "Bob", { ...TA, capacity: 5 }), vamp("B2", "Bob", { ...TA, capacity: 2, locked: true, skipNextUnlock: true }), (s) => {
      give(s, "Bob", PATRONAGE);
    });
    pick(engine, `play:${PATRONAGE}`);
    drive(engine, minionPhase(engine, "Bob"), ["end"]);
    expect(plays(engine)).toContain("B1>B2");
  });

  it("the bot unlocks its own, and never a rival's", () => {
    const { engine } = patronage((s) => { Object.assign(must(s, "N"), { ...TA, capacity: 4, locked: true }); });
    const dp = engine.decision()!;
    const worth = (target: string): number =>
      new HeuristicAgent({ seed: 4 }).score(
        dp.options.find((o) => o.kind === "playCard" && o.params["target"] === target)!, dp, viewFor(engine.state, "Alice"));
    // Before V1's own bleed, which it still has afterward.
    expect(worth("Y")).toBeGreaterThan(score(engine, "bleed:V1"));
    expect(worth("N")).toBeLessThan(score(engine, "end"));
    // Not when the pool is short, or for one in torpor.
    const poor = patronage((s) => { seat(s, "Alice").pool = 3; });
    expect(score(poor.engine, `play:${PATRONAGE}`)).toBeLessThan(score(poor.engine, "bleed:V1"));
    const down = patronage((s) => { must(s, "Y").inTorpor = true; });
    expect(score(down.engine, `play:${PATRONAGE}`)).toBeLessThan(score(down.engine, "end"));
  });
});

// ---------------------------------------------------------------------------

describe("Instability (100993): only one each turn, by anybody", () => {
  const plays = (engine: VtesEngine): boolean => offered(engine, "play:Instability");
  const game = (...tweaks: Tweak[]) => board(all(master(2), (s) => give(s, "Alice", "Instability", "Instability"), ...tweaks));

  it("bars a second copy this turn, and is back on the next", () => {
    const { engine } = game((s) => give(s, "Bob", "Instability"));
    pick(engine, "play:Instability");
    drive(engine, at(engine, "Alice", "turn.master"));
    expect(plays(engine)).toBe(false);
    drive(engine, at(engine, "Bob", "turn.master"), ["end"]);
    expect(plays(engine)).toBe(true);
  });

  it("a canceled one still counts [ANK 20190104]", () => {
    const { state, engine } = game((s) => give(s, "Carol", "Wash"));
    pick(engine, "play:Instability");
    drive(engine, at(engine, "Alice", "turn.master"), ["play:Wash"]);
    expect(events(state, "CardCanceled").map((e) => e.name)).toEqual(["Instability"]);
    expect(plays(engine)).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Zillah's Tears (102206): 1 blood, and an unlock later", () => {
  const USE = `ability:${TEARS}:Alice-h0:unlock`;
  const base: Tweak = (s) => { must(s, "V1").sect = "sabbat"; give(s, "Alice", TEARS, TEARS); };
  function played(tweak: Tweak = () => {}) {
    const { state, engine } = board(all(base, tweak));
    pick(engine, `play:${TEARS}`);
    drive(engine, minionPhase(engine, "Alice"));
    return { state, engine };
  }
  /** It's in play on V1 since an earlier turn. */
  const older = (...tweaks: Tweak[]) =>
    board(all((s) => { must(s, "V1").sect = "sabbat"; attach(s, "V1", "Alice-h0", TEARS); }, ...tweaks));

  it("goes on the acting vampire with 1 blood from the bank, as a +1 stealth action", () => {
    const { state, engine } = board(base);
    pick(engine, `play:${TEARS}`);
    drive(engine, () => viewFor(state, "Alice").action !== undefined);
    expect(viewFor(state, "Alice").action!.stealth).toBe(1);
    drive(engine, minionPhase(engine, "Alice"));
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([TEARS]);
    expect(blood(state, "V1")).toBe(8);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("can't be burned until this turn ends, and unlocks him in the next one in time to block", () => {
    const { state, engine } = played();
    expect(ever(engine, USE, () => engine.decision()!.seat === "Bob" && minionPhase(engine, "Bob")())).toBe(false);
    // Bob's hunt is undirected, and Alice, his predator, may block it.
    must(state, "M").blood = 1;
    pick(engine, "hunt:M");
    drive(engine, can(engine, USE));
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, USE);
    drive(engine, can(engine, "block:V1"));
  });

  it("burns, unlocks him, and he blocks an action directed at his controller", () => {
    const { state, engine } = played();
    drive(engine, minionPhase(engine, "Carol"), ["end"]);
    // Carol's prey is Alice.
    pick(engine, "bleed:N");
    drive(engine, can(engine, USE));
    expect(offered(engine, "block:V1")).toBe(false);
    pick(engine, USE);
    expect(must(state, "V1")).toMatchObject({ locked: false, attached: [] });
    expect(seat(state, "Alice").ashHeap!.map((c) => c.name)).toContain(TEARS);
    drive(engine, can(engine, "block:V1"));
    drive(engine, () => events(state, "BlockSucceeded").length > 0, ["block:V1"]);
  });

  it("gives him a second action in his own turn", () => {
    const { state, engine } = older();
    pick(engine, "hunt:V1");
    drive(engine, minionPhase(engine, "Alice"));
    pick(engine, USE);
    expect(must(state, "V1").locked).toBe(false);
    expect(offered(engine, "bleed:V1")).toBe(true);
  });

  it("NEGATIVE SPACE: not while he's unlocked, no longer Sabbat, or for another seat", () => {
    expect(offered(older().engine, USE)).toBe(false);
    const locked: Tweak = (s) => { must(s, "V1").locked = true; };
    expect(offered(older(locked).engine, USE)).toBe(true);
    expect(offered(older(locked, (s) => { must(s, "V1").sect = "camarilla"; }).engine, USE)).toBe(false);
    // Bob controls V1's card, and Alice, who controls V1, is still the one asked.
    const { engine } = older(locked, (s) => { must(s, "V1").attached[0]!.controller = "Bob"; });
    expect(offered(engine, USE)).toBe(true);
    drive(engine, minionPhase(engine, "Bob"), ["end"]);
    expect(offered(engine, USE)).toBe(false);
  });

  it("NEGATIVE SPACE: one on a vampire, and only a Sabbat vampire plays it", () => {
    expect(offered(board(base).engine, `play:${TEARS}`)).toBe(true);
    // Played, and V1 unlocked again with the second copy in hand.
    const { state, engine } = played();
    engine.emit({ type: "MinionUnlocked", minion: "V1" });
    expect(seat(state, "Alice").hand.map((c) => c.name)).toEqual([TEARS]);
    expect(offered(engine, "bleed:V1")).toBe(true);
    expect(offered(engine, `play:${TEARS}`)).toBe(false);
    expect(offered(board(all(base, (s) => { must(s, "V1").sect = "camarilla"; })).engine, `play:${TEARS}`)).toBe(false);
  });

  it("the bot burns it to act again or to block a bleed at it, and otherwise keeps it", () => {
    const again = older((s) => { must(s, "V1").locked = true; });
    expect(bot(again.state, again.engine)).toBe(USE);
    const guard = played();
    drive(guard.engine, at(guard.engine, "Alice", "turn.discard"), ["end"]);
    drive(guard.engine, minionPhase(guard.engine, "Bob"));
    pick(guard.engine, "bleed:M");
    drive(guard.engine, can(guard.engine, USE));
    expect(bot(guard.state, guard.engine)).not.toBe(USE);
    drive(guard.engine, minionPhase(guard.engine, "Carol"), ["end"]);
    pick(guard.engine, "bleed:N");
    drive(guard.engine, can(guard.engine, USE));
    expect(bot(guard.state, guard.engine)).toBe(USE);
  });
});
