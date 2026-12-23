/**
 * Bundle E, wave E7 (docs/tzimisce-design.md §1 and §8.8): blocks and their
 * aftermath.
 *
 * Read the Winds (101559), Cardinal Sin: Failure of Mission (100295), and
 * Neighborhood Watch Commander (101270). Also the other cards that print
 * "unlock and attempt to block", which one question answers now
 * (`unlockAndBlockUse`) [ANK 20181122-2].
 */

import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentIntercept } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace } from "../engine/fixtures.ts";
import {
  attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;

const WINDS = "Read the Winds";
const BOTH = { ani: "superior", aus: "superior" } as const;

const action = (state: GameState) => {
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  return af?.kind === "action" ? af : undefined;
};
const attempt = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "blockAttempt");
  return f?.kind === "blockAttempt" ? f : undefined;
};
const interceptOf = (state: GameState, minion: string): number =>
  currentIntercept(state, action(state)!.actionId, minion);
/** Until `who` is asked during state A, with no block attempt under way. */
const deciding = (engine: VtesEngine, state: GameState, who: string) => (): boolean =>
  engine.decision()?.seat === who && action(state)?.step === "A" && !attempt(state);
/** Until `who` is asked during the block attempt. */
const inAttempt = (engine: VtesEngine, state: GameState, who: string) => (): boolean =>
  engine.decision()?.seat === who &&
  engine.decision()?.window === "action.effects" &&
  attempt(state) !== undefined;
const actionOver = (state: GameState) => (): boolean => action(state) === undefined;
const blocksBy = (state: GameState, minion: string): number =>
  events(state, "BlockDeclared").filter((e) => e.blocker === minion).length;

/** V1 bleeds Bob, up to Bob's first chance to block. */
function bleeding(tweak: Tweak = () => {}): { state: GameState; engine: VtesEngine } {
  const r = board(tweak);
  runTrace(r.engine, [["Alice", "bleed:V1"]]);
  drive(r.engine, deciding(r.engine, r.state, "Bob"));
  return r;
}

/** Bob's locked M wakes and attempts to block V1's bleed. */
function wokenBlocker(tweak: Tweak): { state: GameState; engine: VtesEngine } {
  const r = bleeding((s) => {
    must(s, "M").locked = true;
    give(s, "Bob", "Wake with Evening's Freshness");
    tweak(s);
  });
  pick(r.engine, "play:Wake with Evening's Freshness");
  drive(r.engine, can(r.engine, "block:M"));
  pick(r.engine, "block:M");
  drive(r.engine, inAttempt(r.engine, r.state, "Bob"));
  expect(must(r.state, "M").locked).toBe(true);
  return r;
}

describe("Read the Winds (101559), [ani][aus]", () => {
  /** M attempts to block a bleed at `stealth` stealth. */
  const blocking = (stealth: number, tweak: Tweak = () => {}) => {
    const r = bleeding((s) => {
      attach(s, "V1", "st", "Blood Doll", { statics: { stealth } });
      must(s, "M").disciplines = { ...BOTH };
      give(s, "Bob", WINDS);
      tweak(s);
    });
    pick(r.engine, "block:M");
    drive(r.engine, inAttempt(r.engine, r.state, "Bob"));
    return r;
  };

  it("gives +1 intercept, and the blocker doesn't lock, even against an older vampire", () => {
    const { state, engine } = blocking(1, (s) => {
      must(s, "V1").capacity = 10;
      must(s, "M").capacity = 5;
      must(s, "M").blood = 4;
    });
    pick(engine, `play:${WINDS}:basic:M`);
    drive(engine, () => combat(state) !== undefined);
    expect(interceptOf(state, "M")).toBe(1);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(must(state, "M").locked).toBe(false);
    expect(blood(state, "M")).toBe(3);
  });

  it("without it, the same blocker locks", () => {
    const { state, engine } = blocking(0);
    drive(engine, () => combat(state) !== undefined);
    expect(must(state, "M").locked).toBe(true);
  });

  it("covers its own blocker only: a second one locks", () => {
    const { state, engine } = blocking(3, (s) => {
      seat(s, "Bob").minions.push(makeMinion("M2", "Bob"));
      attach(s, "M2", "in", "Blood Doll", { statics: { intercept: 5 } });
    });
    pick(engine, `play:${WINDS}:basic:M`);
    drive(engine, can(engine, "block:M2"));
    expect(combat(state)).toBeUndefined();
    pick(engine, "block:M2");
    drive(engine, () => combat(state) !== undefined);
    expect(must(state, "M2").locked).toBe(true);
    expect(must(state, "M").locked).toBe(false);
  });

  it("isn't offered when intercept isn't needed, or without both Disciplines", () => {
    expect(offered(blocking(1).engine, `play:${WINDS}:basic`)).toBe(true);
    expect(offered(blocking(0).engine, `play:${WINDS}`)).toBe(false);
    for (const disciplines of [{ ani: "superior" }, { aus: "superior" }] as const) {
      const { engine } = blocking(1, (s) => {
        must(s, "M").disciplines = { ...disciplines };
      });
      expect(offered(engine, `play:${WINDS}`)).toBe(false);
    }
  });

  it("is replaced after the action, not at once", () => {
    const { state, engine } = blocking(1, (s) => stock(s, "Bob", 3));
    pick(engine, `play:${WINDS}:basic:M`);
    drive(engine, () => combat(state) !== undefined);
    expect(seat(state, "Bob").hand).toEqual([]);
    drive(engine, actionOver(state));
    expect(seat(state, "Bob").hand).toHaveLength(1);
  });
});

describe("Read the Winds (101559), [ANI][AUS]", () => {
  const locked = (tweak: Tweak = () => {}) =>
    bleeding((s) => {
      Object.assign(must(s, "M"), { locked: true, disciplines: { ...BOTH } });
      give(s, "Bob", WINDS);
      tweak(s);
    });

  it("unlocks and attempts to block with +1 intercept, needed or not", () => {
    const { state, engine } = locked();
    pick(engine, `play:${WINDS}:superior:M`);
    drive(engine, () => attempt(state) !== undefined);
    expect(must(state, "M").locked).toBe(false);
    expect(interceptOf(state, "M")).toBe(1);
    drive(engine, () => combat(state) !== undefined);
    // Only the basic waives the lock.
    expect(must(state, "M").locked).toBe(true);
    expect(blocksBy(state, "M")).toBe(1);
  });

  it("needs both Disciplines at superior", () => {
    expect(offered(locked().engine, `play:${WINDS}:superior`)).toBe(true);
    for (const disciplines of [
      { ani: "superior", aus: "basic" },
      { ani: "basic", aus: "superior" },
      { ani: "superior" },
    ] as const) {
      const { engine } = locked((s) => {
        must(s, "M").disciplines = { ...disciplines };
      });
      expect(offered(engine, `play:${WINDS}`)).toBe(false);
    }
  });

  it("isn't offered to an unlocked vampire", () => {
    const { engine } = locked((s) => {
      must(s, "M").locked = false;
    });
    expect(offered(engine, "block:M")).toBe(true);
    expect(offered(engine, `play:${WINDS}`)).toBe(false);
  });

  it("isn't offered to a vampire that can't attempt to block [LSJ 20010714-2]", () => {
    const { engine } = locked((s) => {
      attach(s, "M", "bar", "Blood Doll", { statics: { cannotBlock: true } });
    });
    expect(offered(engine, `play:${WINDS}`)).toBe(false);
  });

  it("isn't offered while minions can't unlock", () => {
    const { state, engine } = locked();
    expect(offered(engine, `play:${WINDS}:superior`)).toBe(true);
    action(state)!.noUnlock = true;
    expect(offered(engine, `play:${WINDS}`)).toBe(false);
  });

  it("isn't offered past the prey, predator, or target limits [ANK 20180623]", () => {
    const { state, engine } = locked((s) => {
      const n = seat(s, "Carol").minions[0]!;
      Object.assign(n, { locked: true, disciplines: { ...BOTH } });
      give(s, "Carol", WINDS);
    });
    // Alice bleeds Bob, so Carol, her predator, can't block.
    drive(engine, () => engine.decision()?.seat === "Carol" && action(state)?.step === "A");
    expect(offered(engine, `play:${WINDS}`)).toBe(false);
  });

  it("can be used by a woken blocker, for the attempt under way [ANK 20181122-2]", () => {
    const { state, engine } = wokenBlocker((s) => {
      must(s, "M").disciplines = { ...BOTH };
      give(s, "Bob", WINDS);
    });
    pick(engine, `play:${WINDS}:superior:M`);
    drive(engine, () => !must(state, "M").locked);
    expect(interceptOf(state, "M")).toBe(1);
    expect(action(state)!.pendingAutoBlock).toBeUndefined();
    drive(engine, () => combat(state) !== undefined);
    expect(blocksBy(state, "M")).toBe(1);
  });
});

/** Every other built card with the ruling, and what lets `M` use it. Each is
 *  asked in the same four places as Read the Winds. */
const FAMILY: Array<{
  name: string;
  option: string;
  intercept: number;
  setup: Tweak;
  /** An unlocked blocker may use it for the intercept. */
  unlockedToo?: boolean;
}> = [
  {
    name: "Second Tradition: Domain",
    option: "play:Second Tradition: Domain:basic:M:block",
    intercept: 2,
    setup: (s) => {
      Object.assign(must(s, "M"), { title: "prince", sect: "camarilla" });
      give(s, "Bob", "Second Tradition: Domain");
    },
  },
  {
    name: "Eluding the Arms of Morpheus",
    option: "play:Eluding the Arms of Morpheus:basic:M",
    intercept: 0,
    setup: (s) => give(s, "Bob", "Eluding the Arms of Morpheus"),
  },
  {
    name: "Eternal Vigilance",
    option: "ability:Eternal Vigilance:ev:payunlock:M",
    intercept: 0,
    setup: (s) => {
      must(s, "M").sect = "sabbat";
      attach(s, "M", "ev", "Eternal Vigilance", { controller: "Bob" });
    },
  },
  {
    // "Can be used for intercept even if the vampire is already unlocked"
    // [PIB 20150216].
    name: "Under Siege",
    option: "ability:Under Siege:us:M",
    intercept: 1,
    unlockedToo: true,
    setup: (s) => {
      must(s, "M").sect = "sabbat";
      seat(s, "Bob").permanents.push({
        card: { id: "us", name: "Under Siege" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["Under Siege", "location"],
        counters: 3,
      });
    },
  },
  {
    name: "Organized Resistance",
    option: "play:Organized Resistance:basic:B0:unlock:M",
    intercept: 1,
    setup: (s) => {
      must(s, "M").sect = "anarch";
      const baron = makeMinion("B0", "Bob");
      Object.assign(baron, { title: "baron", sect: "anarch", locked: true });
      seat(s, "Bob").minions.push(baron);
      give(s, "Bob", "Organized Resistance");
    },
  },
];

describe.each(FAMILY)("$name: unlock and attempt to block", ({ option, intercept, setup, unlockedToo }) => {
  const locked = (tweak: Tweak = () => {}) =>
    bleeding((s) => {
      must(s, "M").locked = true;
      setup(s);
      tweak(s);
    });

  it("a woken blocker uses it in the attempt under way, and starts no second one", () => {
    const { state, engine } = wokenBlocker(setup);
    pick(engine, option);
    drive(engine, () => !must(state, "M").locked);
    expect(interceptOf(state, "M")).toBe(intercept);
    expect(action(state)!.pendingAutoBlock).toBeUndefined();
    drive(engine, () => combat(state) !== undefined);
    expect(blocksBy(state, "M")).toBe(1);
  });

  it(`an unlocked blocker ${unlockedToo ? "can" : "can't"}, and a vampire that isn't the blocker can't`, () => {
    const unlocked = bleeding((s) => {
      setup(s);
      must(s, "M").locked = false;
    });
    pick(unlocked.engine, "block:M");
    drive(unlocked.engine, inAttempt(unlocked.engine, unlocked.state, "Bob"));
    expect(offered(unlocked.engine, option)).toBe(unlockedToo === true);
    if (unlockedToo) {
      pick(unlocked.engine, option);
      expect(interceptOf(unlocked.state, "M")).toBe(intercept);
      expect(action(unlocked.state)!.pendingAutoBlock).toBeUndefined();
      expect(events(unlocked.state, "MinionUnlocked")).toEqual([]);
    }

    const other = locked((s) => {
      seat(s, "Bob").minions.push(makeMinion("M2", "Bob"));
    });
    pick(other.engine, "block:M2");
    drive(other.engine, inAttempt(other.engine, other.state, "Bob"));
    expect(offered(other.engine, option)).toBe(false);
  });

  it("a seat that declined to block can't, and neither can a barred vampire", () => {
    const { state, engine } = locked();
    expect(offered(engine, option)).toBe(true);
    // "That decision is final" (p. 25). Alice or Carol acting again would
    // bring the question back to Bob.
    action(state)!.declinedBlocks.push("Bob");
    expect(offered(engine, option)).toBe(false);

    const barred = locked((s) => {
      attach(s, "M", "bar", "Blood Doll", { statics: { cannotBlock: true } });
    });
    expect(offered(barred.engine, option)).toBe(false);
  });
});

describe("Special Report (101841), on a woken blocker", () => {
  it("unlocks it in the attempt under way, unless minions can't unlock", () => {
    for (const noUnlock of [false, true]) {
      const { state, engine } = wokenBlocker((s) => give(s, "Bob", "Special Report"));
      action(state)!.noUnlock = noUnlock;
      pick(engine, "play:Special Report:-:M");
      drive(engine, () => action(state)!.interceptBurnGrants.length > 0);
      expect(must(state, "M").locked).toBe(noUnlock);
      expect(action(state)!.pendingAutoBlock).toBeUndefined();
      expect(blocksBy(state, "M")).toBe(1);
    }
  });
});

describe("Eagle's Sight (100598), superior", () => {
  const sight = (tweak: Tweak = () => {}) =>
    bleeding((s) => {
      const n = seat(s, "Carol").minions[0]!;
      n.disciplines = { aus: "superior" };
      give(s, "Carol", "Eagle's Sight");
      tweak(s);
    });
  const carolAsked = (r: { state: GameState; engine: VtesEngine }) => {
    drive(r.engine, () => r.engine.decision()?.seat === "Carol" && action(r.state)?.step === "A");
  };

  it("ignores the target limit, but not a bar or a decision not to block [RTR 20020501]", () => {
    const n = "play:Eagle's Sight:superior";
    const free = sight();
    carolAsked(free);
    expect(offered(free.engine, n)).toBe(true);
    action(free.state)!.declinedBlocks.push("Carol");
    expect(offered(free.engine, n)).toBe(false);

    const barred = sight((s) => {
      attach(s, seat(s, "Carol").minions[0]!.id, "bar", "Blood Doll", { statics: { cannotBlock: true } });
    });
    carolAsked(barred);
    expect(offered(barred.engine, n)).toBe(false);
  });
});

describe("Cardinal Sin: Failure of Mission (100295)", () => {
  const SIN = "Cardinal Sin: Failure of Mission";
  /** V1 (Sabbat, no title) is blocked by Bob's cardinal M, up to combat. */
  const blocked = (tweak: Tweak = () => {}) => {
    const r = board((s) => {
      must(s, "V1").sect = "sabbat";
      Object.assign(must(s, "M"), { sect: "sabbat", title: "cardinal" });
      give(s, "Bob", SIN);
      tweak(s);
    });
    runTrace(r.engine, [["Alice", "bleed:V1"]]);
    drive(r.engine, () => combat(r.state) !== undefined, ["block:M"]);
    drive(r.engine, () => r.engine.decision()?.seat === "Bob" && r.engine.decision()?.window === "combat.beforeRange");
    return r;
  };
  const entryOn = (state: GameState, minion: string) =>
    must(state, minion).attached.find((p) => p.card.name === SIN);

  it("goes on the blocked vampire, and its player still controls it", () => {
    const { state, engine } = blocked();
    pick(engine, `play:${SIN}`);
    drive(engine, () => entryOn(state, "V1") !== undefined);
    expect(entryOn(state, "V1")!.controller).toBe("Bob");
    expect(blood(state, "M")).toBe(5);
  });

  it("is offered to an archbishop, a cardinal, and a regent, and to nobody else", () => {
    for (const title of ["archbishop", "cardinal", "regent"] as const) {
      const { engine } = blocked((s) => void (must(s, "M").title = title));
      expect(offered(engine, `play:${SIN}`), title).toBe(true);
    }
    for (const title of ["bishop", "priscus", null] as const) {
      const { engine } = blocked((s) => void (must(s, "M").title = title));
      expect(offered(engine, `play:${SIN}`), String(title)).toBe(false);
    }
  });

  it("isn't offered against a titled vampire, another sect's, or an ally", () => {
    const cases: Tweak[] = [
      (s) => void (must(s, "V1").title = "bishop"),
      (s) => void (must(s, "V1").sect = "camarilla"),
    ];
    for (const tweak of cases) expect(offered(blocked(tweak).engine, `play:${SIN}`)).toBe(false);

    const r = board((s) => {
      Object.assign(must(s, "M"), { sect: "sabbat", title: "cardinal" });
      seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 1));
      give(s, "Bob", SIN);
    });
    runTrace(r.engine, [["Alice", "bleed:AL"]]);
    drive(r.engine, () => combat(r.state) !== undefined, ["block:M"]);
    drive(r.engine, () => r.engine.decision()?.seat === "Bob");
    expect(r.engine.decision()?.window).toBe("combat.beforeRange");
    expect(offered(r.engine, `play:${SIN}`)).toBe(false);
  });

  it("isn't offered without a block, or in the combat's second round", () => {
    const { state, engine } = bleeding((s) => {
      must(s, "V1").sect = "sabbat";
      Object.assign(must(s, "M"), { sect: "sabbat", title: "cardinal" });
      give(s, "Bob", SIN);
    });
    while (action(state)) {
      expect(offered(engine, `play:${SIN}`)).toBe(false);
      pick(engine, "pass");
    }

    const second = blocked();
    combat(second.state)!.round = 2;
    expect(offered(second.engine, `play:${SIN}`)).toBe(false);
  });

  it("is offered to a blocker that didn't lock (Read the Winds)", () => {
    const { state, engine } = blocked((s) => {
      attach(s, "V1", "st", "Blood Doll", { statics: { stealth: 1 } });
      attach(s, "M", "in", "Blood Doll", { statics: { intercept: 1, noLockForBlocking: {} } });
    });
    expect(must(state, "M").locked).toBe(false);
    expect(offered(engine, `play:${SIN}`)).toBe(true);
  });

  /** V1 carries Bob's Cardinal Sin, in `who`'s minion phase. */
  const marked = (who: string, tweak: Tweak = () => {}) =>
    board((s) => {
      const turn = s.frames[0]!;
      if (turn.kind !== "turn") throw new Error("no turn frame");
      turn.seat = who;
      for (const x of s.seats) for (const m of x.minions) if (m.kind === "vampire") m.sect = "sabbat";
      attach(s, "V1", "sin", SIN, { controller: "Bob", owner: "Bob" });
      tweak(s);
    });

  it("lets every other Methuselah's Sabbat vampires rush the bearer, the player's included", () => {
    for (const [who, actor] of [["Bob", "M"], ["Carol", "N"]] as const) {
      const { state, engine } = marked(who);
      const rush = `act:${SIN}:sin:rush:${actor}:V1`;
      expect(ids(engine)).toContain(rush);
      pick(engine, rush);
      // Directed at the bearer's controller, who alone may block.
      expect(action(state)).toMatchObject({ directed: true, target: "Alice" });

      const other = marked(who, (s) => void (must(s, actor).sect = "camarilla"));
      expect(offered(other.engine, rush)).toBe(false);
    }
  });

  it("doesn't let the bearer's controller rush it, but lets them burn the card", () => {
    const { state, engine } = marked("Alice", (s) => {
      const v2 = makeMinion("V2", "Alice");
      v2.sect = "sabbat";
      seat(s, "Alice").minions.push(v2);
    });
    expect(offered(engine, `act:${SIN}:sin:rush`)).toBe(false);
    // The bearer and any other Sabbat vampire [LSJ 20080604].
    expect(offered(engine, `act:${SIN}:sin:burn:V1`)).toBe(true);
    pick(engine, `act:${SIN}:sin:burn:V2`);
    // The card is Bob's, so the action is directed at Bob (p. 25).
    expect(action(state)).toMatchObject({ directed: true, target: "Bob" });
    drive(engine, actionOver(state));
    expect(entryOn(state, "V1")).toBeUndefined();
  });

  it("stays when the blocker that played it is burned", () => {
    const { state, engine } = blocked();
    pick(engine, `play:${SIN}`);
    drive(engine, () => entryOn(state, "V1") !== undefined);
    drive(engine, () => action(state) === undefined);
    seat(state, "Bob").minions = seat(state, "Bob").minions.filter((m) => m.id !== "M");
    drive(engine, () => engine.decision()?.window === "turn.unlock" && engine.decision()?.seat === "Bob");
    expect(entryOn(state, "V1")?.controller).toBe("Bob");
  });
});

describe("Neighborhood Watch Commander (101270)", () => {
  const NWC = "Neighborhood Watch Commander";
  const watch = (s: GameState, who: string, id: string): void => {
    seat(s, who).minions.push(makeAlly(id, who, 1, { name: NWC, bleedAmount: 0 }));
    attach(s, id, `${id}-card`, NWC, { controller: who, owner: who });
  };
  const lockIt = (id: string): string => `ability:${NWC}:${id}-card:damage`;
  const everOffered = (engine: VtesEngine, state: GameState, prefix: string, prefer: string[]): boolean => {
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, prefix);
      return action(state) === undefined;
    }, prefer);
    return seen;
  };

  it("after a blocked action, locks to inflict 1 damage on the acting vampire", () => {
    const { state, engine } = board((s) => watch(s, "Carol", "W1"));
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, can(engine, lockIt("W1")), ["block:M"]);
    // Carol took no part in the action: anyone's will do.
    expect(engine.decision()?.seat).toBe("Carol");
    const before = blood(state, "V1");
    pick(engine, lockIt("W1"));
    expect(must(state, "W1").locked).toBe(true);
    expect(blood(state, "V1")).toBe(before - 1);
    // The ally's damage, not the environment's (p. 31).
    expect(events(state, "DamageInflicted").at(-1)).toMatchObject({ minion: "V1", amount: 1, source: "W1" });
  });

  it("only one can lock for one action, whoever controls it", () => {
    const { state, engine } = board((s) => {
      watch(s, "Carol", "W1");
      watch(s, "Bob", "W2");
    });
    runTrace(engine, [["Alice", "bleed:V1"]]);
    drive(engine, can(engine, `ability:${NWC}`), ["block:M"]);
    pick(engine, `ability:${NWC}`);
    expect(everOffered(engine, state, `ability:${NWC}`, [])).toBe(false);
    expect(["W1", "W2"].filter((w) => must(state, w).locked)).toHaveLength(1);
  });

  it("isn't offered after a success, or by a locked Commander", () => {
    const success = board((s) => watch(s, "Carol", "W1"));
    runTrace(success.engine, [["Alice", "bleed:V1"]]);
    expect(everOffered(success.engine, success.state, `ability:${NWC}`, [])).toBe(false);

    const spent = board((s) => {
      watch(s, "Carol", "W1");
      must(s, "W1").locked = true;
    });
    runTrace(spent.engine, [["Alice", "bleed:V1"]]);
    expect(everOffered(spent.engine, spent.state, `ability:${NWC}`, ["block:M"])).toBe(false);
  });

  it("isn't offered after a fizzle, which isn't unsuccessful [ANK 20210124]", () => {
    const { state, engine } = board((s) => {
      watch(s, "Carol", "W1");
      attach(s, "M", "bh", "Blood Hunt", { controller: "Alice" });
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    });
    runTrace(engine, [["Alice", "act:Blood Hunt:bh:rush:V1:M"]]);
    // The target leaves the ready region before the rush resolves.
    must(state, "M").inTorpor = true;
    expect(everOffered(engine, state, `ability:${NWC}`, [])).toBe(false);
    expect(events(state, "CombatBegan")).toHaveLength(0);
    expect(events(state, "ActionResolved").at(-1)).toMatchObject({ success: true });
  });

  it("isn't offered when an ally acted, or when the actor has left play", () => {
    const ally = board((s) => {
      watch(s, "Carol", "W1");
      seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 3));
    });
    runTrace(ally.engine, [["Alice", "bleed:AL"]]);
    expect(everOffered(ally.engine, ally.state, `ability:${NWC}`, ["block:M"])).toBe(false);
    expect(events(ally.state, "BlockSucceeded")).toHaveLength(1);

    const gone = board((s) => {
      watch(s, "Carol", "W1");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    });
    runTrace(gone.engine, [["Alice", "bleed:V1"]]);
    drive(gone.engine, can(gone.engine, lockIt("W1")), ["block:M"]);
    seat(gone.state, "Alice").minions = seat(gone.state, "Alice").minions.filter((m) => m.id !== "V1");
    expect(offered(gone.engine, `ability:${NWC}`)).toBe(false);
  });
});
