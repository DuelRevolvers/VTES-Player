/**
 * Bundle H, wave H7: how an action ends (docs/anarchs-design.md §8.7).
 *
 * Uncontrollable Rage (102058), Force of Will (100759), and The Kiss of Ra
 * (101062).
 *
 * Alice's V1 acts, and Bob's M or W blocks. V1 and M have 7 blood and
 * strength 1.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { ActionFrame, GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, at, attach, blood, board, can, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, strikeTime, taken,
} from "./block-combat.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";

type Tweak = (s: GameState) => void;
const FOR = { for: "basic" } as const;
const FORTITUDE = { for: "superior" } as const;
const PROTEAN = { pro: "superior" } as const;

const action = (state: GameState): ActionFrame => {
  const f = state.frames.find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const noAction = (state: GameState) => (): boolean => !state.frames.some((f) => f.kind === "action");
const attempt = (state: GameState) => (): boolean => state.frames.at(-1)?.kind === "blockAttempt";
/** Alice plays an action card, and it's announced. */
function act(state: GameState, engine: VtesEngine, prefix: string): void {
  pick(engine, prefix);
  drive(engine, () => !noAction(state)());
}
const inTorpor = (state: GameState, id: string): boolean => must(state, id).inTorpor;
const heap = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.name);

/** Alice's V1 with these Disciplines and this hand. */
function alice(disciplines: Record<string, "basic" | "superior">, hand: string[], more: Tweak = () => {}) {
  return board((s) => {
    must(s, "V1").disciplines = { ...disciplines };
    give(s, "Alice", ...hand);
    more(s);
  });
}

// ---------------------------------------------------------------------------

describe("Uncontrollable Rage (102058)", () => {
  const RAGE = "play:Uncontrollable Rage";
  /** V1 announces a bleed, plays Rage at `level`, and M blocks. */
  function raging(level: "basic" | "superior", more: Tweak = () => {}, hand: string[] = []) {
    const r = alice(PROTEAN, ["Uncontrollable Rage", ...hand], more);
    pick(r.engine, "bleed:V1");
    drive(r.engine, can(r.engine, RAGE));
    pick(r.engine, `${RAGE}:${level}`);
    drive(r.engine, () => combat(r.state) !== undefined, ["block:M"]);
    return r;
  }

  it.each([["basic", 2], ["superior", 3]] as const)("%s: a hand strike does %i, all of it aggravated", (level, n) => {
    const { state, engine } = raging(level);
    expect(blood(state, "V1")).toBe(5);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[n, true]]);
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  // Aggravated damage sends a vampire to torpor, which ends the combat, so
  // the second round needs an ally.
  it("covers a second round", () => {
    const { state, engine } = raging("basic", (s) => {
      must(s, "M").kind = "ally";
      must(s, "M").capacity = 0;
    }, ["Trap"]);
    drive(engine, combatOver(state), ["play:Trap"]);
    expect(taken(state, "M").length).toBeGreaterThan(1);
    expect(taken(state, "M").every(([n, agg]) => n === 2 && agg)).toBe(true);
  });

  it("covers a second combat in the same action, and not the next action", () => {
    const bikes: Tweak = (s) => ["W", "M"].forEach((m) => attach(s, m, `bike-${m}`, "Sport Bike"));
    const { state, engine } = raging("superior", bikes, ["Form of Mist"]);
    // Form of Mist ends the first combat and continues the action, and W
    // blocks it again.
    drive(engine, () => action(state).step === "A" && combat(state) === undefined, ["play:Form of Mist:superior"]);
    drive(engine, () => combat(state) !== undefined, ["block:W"]);
    expect(combat(state)!.opposing).toBe("W");
    drive(engine, combatOver(state));
    expect(taken(state, "W")).toEqual([[3, true]]);

    drive(engine, at(engine, "Alice", "turn.minion"));
    Object.assign(must(state, "V1"), { locked: false, inTorpor: false });
    must(state, "M").locked = false;
    pick(engine, "hunt:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, combatOver(state));
    expect(taken(state, "M").at(-1)).toEqual([1, false]);
  });

  it("covers a rush's own combat", () => {
    const { state, engine } = alice(PROTEAN, ["Bum's Rush", "Uncontrollable Rage"]);
    act(state, engine, "play:Bum's Rush:basic:V1:M");
    drive(engine, can(engine, RAGE));
    pick(engine, `${RAGE}:superior`);
    drive(engine, () => combat(state) !== undefined);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[3, true]]);
  });

  it("Bundi's strike is a hand strike, and a sword's isn't", () => {
    const strike = (weapon: string): [number, boolean][] => {
      const { state, engine } = raging("basic", (s) => attach(s, "V1", "wpn", weapon));
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, `ability:${weapon}:wpn:strike`);
      drive(engine, combatOver(state));
      return taken(state, "M");
    };
    expect(strike("Bundi")).toEqual([[3, true]]);
    const [sword] = strike("Meat Cleaver");
    expect(sword![1]).toBe(false);
  });

  it("is only for the announcement: not after Conditioning, and not in a block attempt", () => {
    const { state, engine } = alice({ ...PROTEAN, dom: "basic" }, ["Uncontrollable Rage", "Conditioning"]);
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Conditioning"));
    expect(offered(engine, RAGE)).toBe(true);
    pick(engine, "play:Conditioning");
    drive(engine, () => state.frames.at(-1)?.kind === "action" && engine.decision()?.seat === "Alice");
    expect(offered(engine, RAGE)).toBe(false);

    const later = alice(PROTEAN, ["Uncontrollable Rage"]);
    pick(later.engine, "bleed:V1");
    drive(later.engine, attempt(later.state), ["block:M"]);
    drive(later.engine, () => later.engine.decision()?.seat === "Alice");
    expect(attempt(later.state)()).toBe(true);
    expect(offered(later.engine, RAGE)).toBe(false);
  });

  it("costs 2 blood", () => {
    const start = (n: number) => {
      const r = alice({ ...PROTEAN, dom: "basic" }, ["Uncontrollable Rage", "Conditioning"], (s) => void (must(s, "V1").blood = n));
      pick(r.engine, "bleed:V1");
      drive(r.engine, can(r.engine, "play:Conditioning"));
      return offered(r.engine, RAGE);
    };
    expect(start(1)).toBe(false);
    expect(start(2)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("Force of Will (100759)", () => {
  const FORCE = "play:Force of Will";
  /** A locked V1, and Force of Will in hand. */
  function locked(level: "basic" | "superior" = "basic", more: Tweak = () => {}, hand: string[] = []) {
    return alice(level === "basic" ? FOR : FORTITUDE, ["Force of Will", ...hand], (s) => {
      must(s, "V1").locked = true;
      more(s);
    });
  }

  it("a locked vampire is offered it, and an unlocked one or one in torpor isn't", () => {
    expect(offered(locked().engine, FORCE)).toBe(true);
    expect(offered(locked("basic", (s) => void (must(s, "V1").locked = false)).engine, FORCE)).toBe(false);
    expect(offered(locked("basic", (s) => void (must(s, "V1").inTorpor = true)).engine, FORCE)).toBe(false);
  });

  it("one bleed a turn still holds, and so does everything else that bars acting", () => {
    expect(offered(locked("basic", (s) => void (must(s, "V1").bledThisTurn = true)).engine, FORCE)).toBe(false);
    expect(offered(locked("basic", (s) => void (must(s, "V1").cannotActThisTurn = true)).engine, FORCE)).toBe(false);
    expect(offered(locked("basic", (s) => must(s, "V1").playedSinceUnlock.push("Force of Will")).engine, FORCE)).toBe(false);
  });

  it("a locked vampire gets no other action from it", () => {
    const { engine } = locked("superior", () => {}, ["Bum's Rush"]);
    expect(ids(engine).every((o) => o.startsWith(FORCE) || o === "end" || o.startsWith("play:Conditioning"))).toBe(true);
  });

  it.each([["basic", 2, 5], ["superior", 3, 6]] as const)("%s bleeds for %i, and the wound comes after", (level, bleed, left) => {
    const { state, engine } = locked(level);
    act(state, engine, `${FORCE}:${level}`);
    drive(engine, noAction(state));
    expect(seat(state, "Bob").pool).toBe(10 - bleed);
    // 7 blood, less 1 for the card. The first point of aggravated damage is
    // torpor, and the second burns a blood.
    expect(inTorpor(state, "V1")).toBe(true);
    expect(blood(state, "V1")).toBe(left);
    const log = state.eventLog.map((e) => e.type);
    expect(log).toContain("WentToTorpor");
    expect(log).toContain("PoolBurned");
    expect(log.indexOf("PoolBurned")).toBeLessThan(log.indexOf("WentToTorpor"));
  });

  it("doesn't lock a vampire who is locked already", () => {
    const { state, engine } = locked();
    act(state, engine, FORCE);
    drive(engine, noAction(state));
    expect(events(state, "MinionLocked").filter((e) => e.minion === "V1")).toEqual([]);
  });

  it("a block costs no blood, and the wound still comes, after the combat", () => {
    const { state, engine } = locked("superior");
    act(state, engine, `${FORCE}:superior`);
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, combatOver(state));
    drive(engine, noAction(state));
    expect(seat(state, "Bob").pool).toBe(10);
    // 1 from M's hand strike, and none for the card.
    expect(blood(state, "V1")).toBe(6);
    expect(inTorpor(state, "V1")).toBe(true);
  });

  it("the wound still comes after Change of Target: the action reached resolution", () => {
    const { state, engine } = locked("superior", () => {}, ["Change of Target"]);
    act(state, engine, `${FORCE}:superior`);
    drive(engine, attempt(state), ["block:M"]);
    drive(engine, noAction(state), ["play:Change of Target"]);
    expect(heap(state, "Alice")).toContain("Change of Target");
    expect(combat(state)).toBeUndefined();
    expect(inTorpor(state, "V1")).toBe(true);
    expect(blood(state, "V1")).toBe(7);
  });

  it("the wound still comes after The Mole fails the bleed", () => {
    const { state, engine } = locked("superior", (s) => {
      Object.assign(must(s, "M"), { disciplines: { dom: "basic" }, sect: "anarch", clan: "Brujah", capacity: 9 });
      give(s, "Bob", "The Mole");
    });
    act(state, engine, `${FORCE}:superior`);
    drive(engine, noAction(state), ["play:The Mole"]);
    expect(heap(state, "Bob")).toContain("The Mole");
    expect(seat(state, "Bob").pool).toBe(10);
    expect(inTorpor(state, "V1")).toBe(true);
  });

  it("no wound after The Kiss of Ra, and the same vampire can do it again", () => {
    const { state, engine } = locked("superior", () => {}, ["The Kiss of Ra", "Force of Will"]);
    act(state, engine, `${FORCE}:superior`);
    drive(engine, attempt(state), ["block:M"]);
    drive(engine, noAction(state), ["play:The Kiss of Ra"]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    expect(inTorpor(state, "V1")).toBe(false);
    expect(blood(state, "V1")).toBe(4);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(offered(engine, FORCE)).toBe(true);
  });

  it("Freak Drive can come before the damage or after it", () => {
    const run = (skip: number) => {
      const { state, engine } = locked("basic", () => {}, ["Freak Drive"]);
      act(state, engine, `${FORCE}:basic`);
      drive(engine, can(engine, "play:Freak Drive:basic"));
      expect(inTorpor(state, "V1")).toBe(false);
      if (skip > 0) {
        // Everyone passes, the damage lands, and the window opens again.
        drive(engine, () => inTorpor(state, "V1"));
        drive(engine, can(engine, "play:Freak Drive:basic"));
      }
      pick(engine, "play:Freak Drive:basic");
      drive(engine, noAction(state));
      return must(state, "V1");
    };
    for (const v of [run(0), run(1)]) {
      expect(v.locked).toBe(false);
      expect(v.inTorpor).toBe(true);
      // 7, less 1 for each card and 1 for the second point.
      expect(v.blood).toBe(4);
    }
  });

  it("is burned with its vampire when there's no blood for the second point", () => {
    const { state, engine } = locked("basic", (s) => void (must(s, "V1").blood = 1));
    act(state, engine, `${FORCE}:basic`);
    drive(engine, noAction(state));
    expect(seat(state, "Alice").minions.some((m) => m.id === "V1")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("The Kiss of Ra (101062)", () => {
  const KISS = "play:The Kiss of Ra";
  /** V1 bleeds, and `who` attempts to block. */
  function blockedBy(who: string, level: "basic" | "superior" = "basic", more: Tweak = () => {}, hand: string[] = []) {
    const r = alice(level === "basic" ? FOR : FORTITUDE, ["The Kiss of Ra", ...hand], more);
    pick(r.engine, "bleed:V1");
    drive(r.engine, attempt(r.state), [`block:${who}`]);
    drive(r.engine, () => r.engine.decision()?.seat === "Alice");
    expect(attempt(r.state)()).toBe(true);
    return r;
  }

  it("cancels the attempt, burns 2 of the blocker's blood, and ends the action with no combat", () => {
    const { state, engine } = blockedBy("M");
    pick(engine, `${KISS}:basic`);
    drive(engine, noAction(state));
    expect(blood(state, "M")).toBe(5);
    expect(inTorpor(state, "M")).toBe(false);
    expect(must(state, "M").locked).toBe(false);
    expect(blood(state, "V1")).toBe(4);
    expect(must(state, "V1").locked).toBe(true);
    expect(events(state, "CombatBegan")).toEqual([]);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(events(state, "ActionResolved")).toEqual([]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
  });

  it("superior: the blocker goes to torpor, with no blood to burn too", () => {
    for (const n of [7, 0]) {
      const { state, engine } = blockedBy("M", "superior", (s) => void (must(s, "M").blood = n));
      pick(engine, `${KISS}:superior`);
      drive(engine, noAction(state));
      expect(inTorpor(state, "M")).toBe(true);
      expect(blood(state, "M")).toBe(Math.max(0, n - 2));
    }
  });

  it("isn't offered against an ally or a vampire with Fortitude, or with no attempt", () => {
    const { engine } = blockedBy("G", "superior", (s) => seat(s, "Bob").minions.push(makeAlly("G", "Bob", 3)));
    expect(offered(engine, KISS)).toBe(false);
    for (const level of ["basic", "superior"] as const) {
      const r = blockedBy("M", "superior", (s) => void (must(s, "M").disciplines = { for: level }));
      expect(offered(r.engine, KISS)).toBe(false);
    }
    const none = alice(FORTITUDE, ["The Kiss of Ra"]);
    pick(none.engine, "bleed:V1");
    drive(none.engine, noAction(none.state));
    expect(seat(none.state, "Alice").hand.map((c) => c.name)).toContain("The Kiss of Ra");
  });

  it("costs 3 blood", () => {
    expect(offered(blockedBy("M", "basic", (s) => void (must(s, "V1").blood = 2)).engine, KISS)).toBe(false);
    expect(offered(blockedBy("M", "basic", (s) => void (must(s, "V1").blood = 3)).engine, KISS)).toBe(true);
  });

  it("nothing can be played afterward: the action is over at once", () => {
    const { state, engine } = blockedBy("M", "superior", () => {}, ["Freak Drive", "Change of Target"]);
    pick(engine, `${KISS}:basic`);
    const windows: string[] = [];
    drive(engine, () => {
      const dp = engine.decision();
      if (dp && dp.window !== "card.asPlayed" && !noAction(state)()) windows.push(dp.window);
      return noAction(state)();
    });
    expect(windows).toEqual([]);
    expect(seat(state, "Alice").hand.map((c) => c.name).sort()).toEqual(["Change of Target", "Freak Drive"]);
  });

  describe("the action was still taken [ANK 20210124], but never resolved [ANK 20211015]", () => {
    const UNLOCK = "choice:Forward Momentum:fm:pathUnlock:yes";
    const momentum = (counters: number, path = "Cathari"): Tweak => (s) => {
      must(s, "V1").path = path;
      seat(s, "Alice").permanents.push({
        card: { id: "fm", name: "Forward Momentum" },
        locked: false,
        usedThisPhase: false,
        counters,
        statics: {},
        tags: [],
      });
    };
    const left = (state: GameState): number =>
      seat(state, "Alice").permanents.find((p) => p.card.id === "fm")!.counters ?? 0;
    const kissed = (tweak: Tweak, start = "bleed:V1", disc: Record<string, "basic" | "superior"> = FOR) => {
      const r = alice(disc, ["The Kiss of Ra", "Freak Drive"], (s) => {
        attach(s, "M", "bike", "Sport Bike");
        tweak(s);
      });
      pick(r.engine, start);
      drive(r.engine, attempt(r.state), ["block:M"]);
      drive(r.engine, noAction(r.state), [KISS]);
      expect(events(r.state, "ActionCanceled")).toHaveLength(1);
      expect(events(r.state, "ActionResolved")).toEqual([]);
      return r;
    };

    it("Forward Momentum: a canceled bleed burns 1 counter, and 2 more unlock the vampire", () => {
      const { state, engine } = kissed(momentum(3));
      expect(left(state)).toBe(2);
      expect(engine.decision()!.seat).toBe("Alice");
      expect(ids(engine).sort()).toEqual([UNLOCK, "pass"]);
      pick(engine, UNLOCK);
      expect(left(state)).toBe(0);
      expect(must(state, "V1").locked).toBe(false);
    });

    it("declining keeps the counters, and the vampire stays locked", () => {
      const { state, engine } = kissed(momentum(3));
      pick(engine, "pass");
      expect([left(state), must(state, "V1").locked]).toEqual([2, true]);
      expect(engine.decision()!.window).toBe("turn.minion");
    });

    it("a canceled hunt burns no counter, and offers the unlock", () => {
      const { state, engine } = kissed(momentum(2), "hunt:V1");
      expect(left(state)).toBe(2);
      expect(offered(engine, UNLOCK)).toBe(true);
    });

    it("NEGATIVE: no offer with fewer than 2 counters left, or off the Path", () => {
      const short = kissed(momentum(2));
      expect(left(short.state)).toBe(1);
      expect(short.engine.decision()!.window).toBe("turn.minion");
      const off = kissed(momentum(3, "Caine"));
      expect(left(off.state)).toBe(3);
      expect(off.engine.decision()!.window).toBe("turn.minion");
    });

    it("NEGATIVE: Dabbler and Věnceslava wait for the action to resolve", () => {
      // The same three Disciplines, and the same pool burned from the prey:
      // a bleed that resolves pays both cards.
      const busy: Tweak = (s) => {
        attach(s, "V1", "dab", "Dabbler");
        asVampire(s, "V1", "Věnceslava, The Implacable (G6)");
      };
      const during = (r: { state: GameState }): void => {
        const f = r.state.frames.find((x) => x.kind === "action");
        if (f?.kind !== "action") throw new Error("no action");
        for (const card of ["Threats", "Lost in Crowds", "Freak Drive"]) f.played.push({ minion: "V1", card });
      };
      const run = (cancel: boolean) => {
        const r = alice({ ...FOR, dom: "basic", obf: "basic" }, cancel ? ["The Kiss of Ra"] : [], busy);
        const pool = seat(r.state, "Alice").pool;
        pick(r.engine, "bleed:V1");
        drive(r.engine, () => !noAction(r.state)());
        during(r);
        r.state.eventLog.push({ type: "PoolBurned", seat: "Bob", amount: 1 });
        if (cancel) drive(r.engine, attempt(r.state), ["block:M"]);
        let asked = false;
        drive(r.engine, () => {
          asked ||= offered(r.engine, "choice:Dabbler");
          return r.engine.decision()?.window === "turn.minion";
        }, cancel ? [KISS] : []);
        return { asked, gained: seat(r.state, "Alice").pool - pool, canceled: events(r.state, "ActionCanceled").length };
      };
      expect(run(false)).toEqual({ asked: true, gained: 1, canceled: 0 });
      expect(run(true)).toEqual({ asked: false, gained: 0, canceled: 1 });
    });
  });

  it("the same vampire can bleed again once unlocked", () => {
    const { state, engine } = blockedBy("M");
    pick(engine, `${KISS}:basic`);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(offered(engine, "bleed:V1")).toBe(false);
    must(state, "V1").locked = false;
    expect(offered(new VtesEngine(state, testRegistry), "bleed:V1")).toBe(true);
  });

  it("but not if the action was blocked and then continued", () => {
    const { state, engine } = alice({ ...FOR, ...PROTEAN }, ["The Kiss of Ra", "Form of Mist"], (s) => {
      attach(s, "W", "bike", "Sport Bike");
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    drive(engine, () => combat(state) === undefined, ["play:Form of Mist:superior"]);
    expect(action(state).step).toBe("A");
    drive(engine, attempt(state), ["block:W"]);
    drive(engine, noAction(state), [KISS]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    drive(engine, at(engine, "Alice", "turn.minion"));
    must(state, "V1").locked = false;
    const again = new VtesEngine(state, testRegistry);
    expect(offered(again, "hunt:V1")).toBe(true);
    expect(offered(again, "bleed:V1")).toBe(false);
  });

  it("an action card can be played again, and the one that was canceled is burned", () => {
    const { state, engine } = alice(FOR, ["Bum's Rush", "The Kiss of Ra", "Bum's Rush"]);
    act(state, engine, "play:Bum's Rush:basic:V1:M");
    drive(engine, attempt(state), ["block:M"]);
    drive(engine, noAction(state), [KISS]);
    expect(heap(state, "Alice")).toContain("Bum's Rush");
    drive(engine, at(engine, "Alice", "turn.minion"));
    must(state, "V1").locked = false;
    expect(offered(new VtesEngine(state, testRegistry), "play:Bum's Rush:basic:V1:M")).toBe(true);
  });

  it("an action that a card in play grants can be taken again", () => {
    const { state, engine } = alice(FOR, ["The Kiss of Ra"], (s) => {
      must(s, "V1").clan = "Hecata";
      attach(s, "M", "bike", "Sport Bike");
      seat(s, "Alice").permanents.push({
        card: { id: "pit1", name: "Pit of Contemplation" },
        locked: false,
        usedThisPhase: false,
        statics: { ...(testRegistry["Pit of Contemplation"]!.permanentStatics ?? {}) },
        tags: [...(testRegistry["Pit of Contemplation"]!.permanentTags ?? [])],
      });
    });
    const PIT = "act:Pit of Contemplation:pit1:counter:V1";
    pick(engine, PIT);
    drive(engine, attempt(state), ["block:M"]);
    drive(engine, noAction(state), [KISS]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    must(state, "V1").locked = false;
    expect(offered(new VtesEngine(state, testRegistry), PIT)).toBe(true);
  });

  it("the combat that Hedonism queued doesn't happen [LSJ 20090826]", () => {
    const { state, engine } = alice(FOR, ["Hedonism", "The Kiss of Ra"], (s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { pre: "basic" }, blood: 5 }));
    });
    pick(engine, "bleed:V1");
    drive(engine, () => heap(state, "Alice").includes("Hedonism"), ["block:M", "play:Hedonism"]);
    drive(engine, noAction(state), ["block:W", KISS]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(events(state, "CombatBegan")).toEqual([]);
  });

  it("a vampire leaving torpor isn't diablerized", () => {
    const { state, engine } = alice(FORTITUDE, ["The Kiss of Ra"], (s) => {
      must(s, "V1").inTorpor = true;
      attach(s, "M", "bike", "Sport Bike");
    });
    pick(engine, "leave:V1");
    drive(engine, attempt(state), ["block:M"]);
    drive(engine, () => {
      expect(state.frames.some((f) => f.kind === "diablerieOffer")).toBe(false);
      return noAction(state)();
    }, [`${KISS}:basic`]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    expect(inTorpor(state, "V1")).toBe(true);
  });

  it("no penalty that waits for the resolution: Forced Awakening's blood", () => {
    const { state, engine } = alice(FOR, ["The Kiss of Ra"], (s) => {
      must(s, "W").locked = true;
      give(s, "Bob", "Forced Awakening");
    });
    pick(engine, "bleed:V1");
    drive(engine, attempt(state), ["play:Forced Awakening", "block:M"]);
    expect(heap(state, "Bob")).toContain("Forced Awakening");
    const before = blood(state, "W");
    drive(engine, noAction(state), [KISS]);
    expect(events(state, "ActionCanceled")).toHaveLength(1);
    expect(blood(state, "W")).toBe(before);
  });
});

// ---------------------------------------------------------------------------

describe("what the bot makes of them", () => {
  function answer(state: GameState, engine: VtesEngine): string {
    const dp = engine.decision()!;
    return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
  }

  it("Force of Will: for the prey's last pool, or a big bleed it survives, and never a small one", () => {
    const say = (tweak: Tweak): string => {
      const { state, engine } = alice(FORTITUDE, ["Force of Will"], (s) => {
        must(s, "V1").locked = true;
        tweak(s);
      });
      expect(offered(engine, "play:Force of Will")).toBe(true);
      return answer(state, engine);
    };
    expect(say(() => {})).not.toContain("Force of Will");
    expect(say((s) => void (seat(s, "Bob").pool = 3))).toContain("Force of Will:superior");
    expect(say((s) => void (must(s, "V1").bleedAmount = 2))).toContain("Force of Will:superior");
    expect(say((s) => Object.assign(must(s, "V1"), { bleedAmount: 2, blood: 1 }))).not.toContain("Force of Will");
  });

  it("The Kiss of Ra: never when the block would fail anyway", () => {
    const say = (stealth: boolean): string => {
      const { state, engine } = alice(FORTITUDE, ["The Kiss of Ra"]);
      pick(engine, "bleed:V1");
      drive(engine, attempt(state), ["block:M"]);
      drive(engine, () => engine.decision()?.seat === "Alice");
      if (stealth) {
        state.eventLog.push({ type: "StealthModified", actionId: action(state).actionId, delta: 1, source: "test" });
      }
      expect(offered(engine, "play:The Kiss of Ra")).toBe(true);
      return answer(state, engine);
    };
    expect(say(false)).toContain("The Kiss of Ra:superior");
    expect(say(true)).toBe("pass");
  });

  it("Uncontrollable Rage: for a rush, and not for a bleed", () => {
    const bleed = alice(PROTEAN, ["Uncontrollable Rage"]);
    pick(bleed.engine, "bleed:V1");
    drive(bleed.engine, can(bleed.engine, "play:Uncontrollable Rage"));
    expect(answer(bleed.state, bleed.engine)).toBe("pass");

    const rush = alice(PROTEAN, ["Bum's Rush", "Uncontrollable Rage"]);
    act(rush.state, rush.engine, "play:Bum's Rush:basic:V1:M");
    drive(rush.engine, can(rush.engine, "play:Uncontrollable Rage"));
    expect(answer(rush.state, rush.engine)).toContain("Uncontrollable Rage");
  });
});
