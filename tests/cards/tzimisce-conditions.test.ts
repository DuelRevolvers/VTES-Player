/**
 * Bundle E, wave E2: conditions on the board (docs/tzimisce-design.md §1).
 *
 * Rurik Rakoczy (201519), Stravinsky (201319), Radu Bistri (201150), and
 * Purchase Pact (101520).
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay, VtesEngine } from "../../src/engine/index.ts";
import { capacityOf } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, combat, drive, events, give, ids, intoCombat, must, offered, pick, seat,
} from "./block-combat.ts";

const PACT = "Purchase Pact";

/** Purchase Pact in play, controlled by `who`. */
function pact(s: GameState, who: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  const h = testRegistry[PACT]!;
  const p: PermanentInPlay = {
    card: { id: "pp", name: PACT },
    controller: who,
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
    ...over,
  };
  seat(s, who).permanents.push(p);
  return p;
}

/** What V1, as `cryptName`, takes from Bob with an unblocked bleed. */
function bleedFor(cryptName: string | null, tweak: (s: GameState) => void = () => {}): number {
  const { state, engine } = board((s) => {
    if (cryptName) asVampire(s, "V1", cryptName);
    tweak(s);
  });
  const before = seat(state, "Bob").pool;
  pick(engine, "bleed:V1");
  drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
  return before - seat(state, "Bob").pool;
}

it("sect and title come from the printed line", () => {
  const of = (id: number) => {
    const c = importCryptCard(id);
    return [c.sect, c.title, c.clan];
  };
  expect(of(201519)).toEqual(["sabbat", null, "Tzimisce"]);
  expect(of(201319)).toEqual(["sabbat", "archbishop", "Tzimisce"]);
  expect(of(200671)).toEqual(["sabbat", null, "Tzimisce"]);
  expect(of(200386)).toEqual(["sabbat", null, "Tzimisce"]);
  expect(of(201150)).toEqual(["sabbat", "cardinal", "Tzimisce"]);
});

// ---------------------------------------------------------------------------

describe("Rurik Rakoczy (201519): +1 bleed while Ludmijla Rakoczy is ready", () => {
  const R = "Rurik Rakoczy (G5)";
  const L = "Ludmijla Rakoczy (G5)";
  const ludmijla =
    (who: string, over: Partial<MinionState> = {}) =>
    (s: GameState): void => {
      seat(s, who).minions.push(makeMinion("L", who, { name: L, capacity: 7, blood: 3, ...over }));
    };

  it("under any controller", () => {
    for (const who of ["Alice", "Bob", "Carol"]) expect(bleedFor(R, ludmijla(who)), who).toBe(2);
  });
  it("a locked Ludmijla is still ready", () => {
    expect(bleedFor(R, ludmijla("Alice", { locked: true }))).toBe(2);
  });
  it("NEGATIVE SPACE: not without her, in torpor, uncontrolled, contested, or burned", () => {
    expect(bleedFor(R)).toBe(1);
    expect(bleedFor(R, ludmijla("Alice", { inTorpor: true }))).toBe(1);
    expect(
      bleedFor(R, (s) => {
        seat(s, "Alice").uncontrolled.push({ card: makeMinion("L", "Alice", { name: L, capacity: 7 }), counters: 0 });
      }),
    ).toBe(1);
    expect(
      bleedFor(R, (s) => {
        // Out of play while contested (p. 17): off the seat's minions.
        seat(s, "Alice").contested = [
          { card: { id: "L", name: L }, minion: makeMinion("L", "Alice", { name: L, capacity: 7 }) },
        ];
      }),
    ).toBe(1);
    expect(
      bleedFor(R, (s) => {
        (seat(s, "Alice").ashHeap ??= []).push({ id: "L", name: L });
      }),
    ).toBe(1);
  });
  it("NEGATIVE SPACE: another Rakoczy doesn't count, and she gives a plain vampire nothing", () => {
    expect(bleedFor(R, ludmijla("Alice", { name: "Ludmijla Rakoczyova (G5)" }))).toBe(1);
    expect(bleedFor(null, ludmijla("Alice"))).toBe(1);
  });
  it("stops as soon as she isn't ready, during the action", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", R);
      ludmijla("Bob")(s);
    });
    pick(engine, "bleed:V1");
    must(state, "L").inTorpor = true;
    drive(engine, () => state.eventLog.some((e) => e.type === "ActionResolved"));
    expect(seat(state, "Bob").pool).toBe(9);
  });
  it("has 1 optional press each combat", () => {
    const { state, engine } = intoCombat((s) => asVampire(s, "V1", R));
    drive(engine, at(engine, "Alice", "combat.press"));
    pick(engine, "press:continue");
    drive(engine, () => combat(state)?.round === 2);
    drive(engine, () => {
      expect(offered(engine, "press:continue")).toBe(false);
      return combat(state) === undefined;
    });
  });
});

// ---------------------------------------------------------------------------

describe("Stravinsky (201319): +1 bleed, and another against a younger ready Tzimisce", () => {
  const S = "Stravinsky (G2)";
  /** Stravinsky is V1 with his printed capacity of 9. */
  const versus =
    (who: string, over: Partial<MinionState> = {}) =>
    (s: GameState): void => {
      must(s, "V1").capacity = 9;
      seat(s, who).minions.push(makeMinion("T", who, { clan: "Tzimisce", capacity: 8, blood: 3, ...over }));
    };

  it("bleeds for 2 against most Methuselahs", () => {
    expect(bleedFor(S, (s) => { must(s, "V1").capacity = 9; })).toBe(2);
  });
  it("bleeds for 3 against a Methuselah who controls a younger ready Tzimisce", () => {
    expect(bleedFor(S, versus("Bob"))).toBe(3);
    expect(bleedFor(S, versus("Bob", { locked: true, capacity: 3 }))).toBe(3);
  });
  it("NEGATIVE SPACE: not one as old or older, in torpor, or of another clan", () => {
    expect(bleedFor(S, versus("Bob", { capacity: 9 }))).toBe(2);
    expect(bleedFor(S, versus("Bob", { capacity: 10 }))).toBe(2);
    expect(bleedFor(S, versus("Bob", { inTorpor: true }))).toBe(2);
    expect(bleedFor(S, versus("Bob", { clan: "Lasombra" }))).toBe(2);
  });
  it("NEGATIVE SPACE: not one that someone other than the target controls", () => {
    expect(bleedFor(S, versus("Carol"))).toBe(2);
    expect(bleedFor(S, versus("Alice"))).toBe(2);
  });
  it("a Discipline master that makes the other vampire as old turns it off", () => {
    let was = 0;
    expect(
      bleedFor(S, (s) => {
        versus("Bob")(s);
        attach(s, "T", "dm", "Animalism");
        was = capacityOf(must(s, "T"));
      }),
    ).toBe(2);
    expect(was).toBe(9);
  });
});

// ---------------------------------------------------------------------------

describe("Radu Bistri (201150): 1 blood in his unlock phase if Purchase Pact is in play", () => {
  const GAIN = "ability:Radu Bistri (G4)";

  /** Walk from Alice's turn to Bob's minion phase, where M is Radu, noting
   *  who is offered the gain and when. Takes it once if `take`. */
  function round(tweak: (s: GameState) => void, take = false) {
    const { state, engine } = board((s) => {
      asVampire(s, "M", "Radu Bistri (G4)");
      must(s, "M").blood = 4;
      tweak(s);
    });
    const seen: Array<[string, string]> = [];
    drive(
      engine,
      () => {
        const dp = engine.decision()!;
        if (offered(engine, GAIN)) seen.push([dp.seat, dp.window]);
        return dp.seat === "Bob" && dp.window === "turn.minion";
      },
      [...(take ? [GAIN] : []), "end"],
    );
    return { state, seen };
  }

  it("is offered once, in his controller's unlock phase, under any controller's Pact", () => {
    for (const who of ["Alice", "Bob", "Carol"]) {
      const { state, seen } = round((s) => pact(s, who), true);
      expect(seen, who).toEqual([["Bob", "turn.unlock"]]);
      expect(blood(state, "M"), who).toBe(5);
    }
  });
  it("may be declined", () => {
    const { state, seen } = round((s) => pact(s, "Carol"));
    expect(seen.length).toBeGreaterThan(0);
    expect(blood(state, "M")).toBe(4);
  });
  it("works in torpor, because he doesn't say 'ready' [LSJ 20011022]", () => {
    const { state } = round((s) => { pact(s, "Bob"); must(s, "M").inTorpor = true; }, true);
    expect(blood(state, "M")).toBe(5);
  });
  it("NEGATIVE SPACE: not without the Pact, and not at full capacity", () => {
    expect(round(() => {}).seen).toEqual([]);
    expect(round((s) => { pact(s, "Bob"); must(s, "M").blood = 8; }).seen).toEqual([]);
  });
  it("NEGATIVE SPACE: a Pact in an ash heap or a hand isn't in play", () => {
    expect(
      round((s) => {
        (seat(s, "Bob").ashHeap ??= []).push({ id: "x", name: PACT });
        give(s, "Bob", PACT);
      }).seen,
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("Purchase Pact (101520)", () => {
  const END = `ability:${PACT}:pp:endcombat`;
  const CALL = `act:${PACT}:pp`;
  const sabbat = (s: GameState, ...who: string[]): void => {
    for (const id of who) must(s, id).sect = "sabbat";
  };

  describe("played from hand", () => {
    /** Is the Pact offered in Alice's master phase, with V1 like this? */
    function playable(over: Partial<MinionState>, tweak: (s: GameState) => void = () => {}): boolean {
      const { engine } = board((s) => {
        Object.assign(must(s, "V1"), over);
        give(s, "Alice", PACT);
        const f = s.frames[0]!;
        if (f.kind !== "turn") throw new Error("no turn frame");
        f.phase = "master";
        f.masterActionsLeft = 1;
        tweak(s);
      });
      expect(engine.decision()!.window).toBe("turn.master");
      return offered(engine, `play:${PACT}`);
    }
    it("needs a ready archbishop, priscus, cardinal, or regent you control", () => {
      for (const title of ["archbishop", "priscus", "cardinal", "regent"] as const) {
        expect(playable({ title, sect: "sabbat" }), title).toBe(true);
      }
    });
    it("NEGATIVE SPACE: not a bishop, a prince, or no title, nor one in torpor or someone else's", () => {
      expect(playable({ title: "bishop", sect: "sabbat" })).toBe(false);
      expect(playable({ title: "prince", sect: "camarilla" })).toBe(false);
      expect(playable({})).toBe(false);
      expect(playable({ title: "cardinal", sect: "sabbat", inTorpor: true })).toBe(false);
      expect(playable({}, (s) => { must(s, "M").title = "cardinal"; })).toBe(false);
    });
    it("goes into play, unique, and not as a location", () => {
      expect(testRegistry[PACT]!.isUnique).toBe(true);
      expect(testRegistry[PACT]!.permanentTags).not.toContain("location");
    });
  });

  describe("lock it before range to end combat", () => {
    /** Every [seat, window, round] that offers the lock, up to the end of
     *  V1's combat with M. Alice presses for a second round if she can. */
    function offers(tweak: (s: GameState) => void, take = false) {
      const { state, engine } = intoCombat((s) => {
        sabbat(s, "V1", "M");
        tweak(s);
      });
      const seen: Array<[string, string, number]> = [];
      drive(
        engine,
        () => {
          const cf = combat(state);
          if (!cf) return true;
          if (offered(engine, END)) seen.push([engine.decision()!.seat, engine.decision()!.window, cf.round]);
          return false;
        },
        [...(take ? [END] : []), "press:continue"],
      );
      return { state, seen };
    }

    it("offers either combatant's controller the lock, which ends the combat", () => {
      for (const who of ["Alice", "Bob"]) {
        const { state, seen } = offers((s) => pact(s, who), true);
        expect(seen, who).toEqual([[who, "combat.beforeRange", 1]]);
        expect(seat(state, who).permanents[0]!.locked).toBe(true);
        expect(events(state, "DamageInflicted")).toEqual([]);
      }
    });
    it("offers it again in a later round, only before range", () => {
      const { seen } = offers((s) => { pact(s, "Bob"); must(s, "V1").attached.push(presser()); });
      expect(new Set(seen.map(([, , r]) => r))).toEqual(new Set([1, 2]));
      expect(new Set(seen.map(([, w]) => w))).toEqual(new Set(["combat.beforeRange"]));
    });
    it("NEGATIVE SPACE: not while it's locked", () => {
      expect(offers((s) => pact(s, "Bob", { locked: true })).seen).toEqual([]);
    });
    it("NEGATIVE SPACE: not between two vampires of other Methuselahs", () => {
      expect(offers((s) => pact(s, "Carol")).seen).toEqual([]);
    });
    it("NEGATIVE SPACE: not when either combatant isn't Sabbat", () => {
      expect(offers((s) => { pact(s, "Bob"); must(s, "V1").sect = "camarilla"; }).seen).toEqual([]);
      expect(offers((s) => { pact(s, "Bob"); must(s, "M").sect = null; }).seen).toEqual([]);
    });
    it("NEGATIVE SPACE: not against an ally", () => {
      const { state, engine } = board((s) => {
        sabbat(s, "V1");
        pact(s, "Alice");
        seat(s, "Bob").minions = [makeAlly("A", "Bob", 3)];
      });
      pick(engine, "bleed:V1");
      drive(engine, () => combat(state) !== undefined, ["block:A"]);
      drive(engine, () => {
        expect(offered(engine, END)).toBe(false);
        return combat(state) === undefined;
      });
    });
  });

  describe("the referendum to burn it", () => {
    /** The vampires that may call it, at Alice's minion phase. */
    const callers = (engine: VtesEngine): string[] =>
      ids(engine).filter((x) => x.startsWith(CALL)).map((x) => x.split(":").at(-1)!).sort();

    function table(): { state: GameState; engine: VtesEngine } {
      return board((s) => {
        pact(s, "Bob");
        Object.assign(must(s, "V1"), { sect: "sabbat", title: "bishop" });
        seat(s, "Alice").minions.push(
          makeMinion("PR", "Alice", { sect: "sabbat", title: "priscus" }),
          makeMinion("NT", "Alice", { sect: "sabbat" }),
          makeMinion("CA", "Alice", { sect: "camarilla", title: "prince" }),
          makeMinion("LK", "Alice", { sect: "sabbat", title: "bishop", locked: true }),
        );
      });
    }

    it("any titled Sabbat vampire may call it, and no one else", () => {
      expect(callers(table().engine)).toEqual(["PR", "V1"]);
    });
    it("its own controller's vampires may too", () => {
      const { engine } = board((s) => {
        pact(s, "Alice");
        Object.assign(must(s, "V1"), { sect: "sabbat", title: "bishop" });
      });
      expect(callers(engine)).toEqual(["V1"]);
    });
    it("is a +1 stealth political action that burns the card if it passes", () => {
      const { state, engine } = table();
      runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith(CALL) && x.endsWith(":V1"))!]]);
      const af = state.frames.find((f) => f.kind === "action");
      expect(af).toMatchObject({ political: true });
      expect(events(state, "StealthModified")).toMatchObject([{ delta: 1 }]);
      expect(must(state, "V1").locked).toBe(true);
      drive(engine, () => events(state, "ReferendumResolved").length > 0, ["vote:V1:for"]);
      expect(events(state, "ReferendumResolved")[0]).toMatchObject({ passed: true });
      drive(engine, () => seat(state, "Bob").permanents.length === 0);
      expect(seat(state, "Bob").ashHeap?.map((c) => c.name)).toEqual([PACT]);
    });
    it("stays in play if the referendum fails", () => {
      const { state, engine } = table();
      runTrace(engine, [["Alice", ids(engine).find((x) => x.startsWith(CALL) && x.endsWith(":V1"))!]]);
      drive(engine, () => events(state, "ReferendumResolved").length > 0, ["vote:V1:against"]);
      expect(events(state, "ReferendumResolved")[0]).toMatchObject({ passed: false });
      drive(engine, at(engine, "Alice", "turn.minion"));
      expect(seat(state, "Bob").permanents.map((p) => p.card.name)).toEqual([PACT]);
    });
  });
});

/** A card that gives its bearer one press each combat. */
function presser(): PermanentInPlay {
  return {
    card: { id: "press", name: "Presser" },
    locked: false,
    usedThisPhase: false,
    statics: { pressPerCombat: 1 },
    tags: [],
  };
}
