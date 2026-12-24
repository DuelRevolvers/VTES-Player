/**
 * Bundle H, wave H8: Jeremy MacNeil (G3 ADV), 200694
 * (docs/anarchs-design.md §1, §8.8).
 *
 * "Advanced, Independent: Jeremy can enter combat with a younger vampire
 * controlled by your predator or prey as a Ⓓ action. [MERGED] Anarch Baron of
 * Los Angeles."
 *
 * The rule itself, for any pair, is in `tests/engine/merge.test.ts`. Here are
 * his own abilities, what his [MERGED] line turns on, and what bots do.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { currentStealth, effectiveTitle, viewFor, VtesEngine } from "../../src/engine/index.ts";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion, runTrace, testRegistry } from "../engine/fixtures.ts";
import { asVampire, board, combat, drive, events, ids, must, pick, seat } from "./block-combat.ts";

const BASE = "Jeremy MacNeil (G3)";
const ADV = "Jeremy MacNeil (G3 ADV)";
const RUSH = `act:${ADV}:V1:`;

/** Alice's V1 is Jeremy (ADV). Her prey is Bob, her predator is Dan, and
 *  Carol sits across the table. */
const street = (tweak: (s: GameState) => void = () => {}) =>
  board((s) => {
    s.seats.push({ ...structuredClone(seat(s, "Carol")), id: "Dan", minions: [makeMinion("D", "Dan")] });
    asVampire(s, "V1", ADV);
    Object.assign(must(s, "V1"), { name: ADV, clan: "Brujah", sect: "independent", capacity: 8, blood: 8 });
    for (const id of ["W", "M", "N", "D"]) must(s, id).capacity = 5;
    tweak(s);
  });
const targets = (engine: VtesEngine): string[] =>
  ids(engine).filter((i) => i.startsWith(RUSH)).map((i) => i.slice(RUSH.length)).sort();

describe("Jeremy MacNeil (G3 ADV): the rush", () => {
  it("is offered against a younger vampire of the prey and of the predator, and not across the table", () => {
    expect(targets(street().engine)).toEqual(["D", "M", "W"]);
  });

  it("not against an equal or a bigger capacity, an ally, a vampire in torpor, or his own side", () => {
    const { engine } = street((s) => {
      must(s, "W").capacity = 8;
      must(s, "M").capacity = 9;
      must(s, "D").inTorpor = true;
      seat(s, "Bob").minions.push(makeAlly("a", "Bob", 2));
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 3 }));
    });
    expect(targets(engine)).toEqual([]);
  });

  it("is a directed action with no stealth of its own, and starts the combat", () => {
    const { engine, state } = street();
    pick(engine, `${RUSH}W`);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("no action");
    expect(af.directed).toBe(true);
    expect(currentStealth(state, af.actionId)).toBe(0);
    drive(engine, () => combat(state) !== undefined);
    expect([combat(state)!.acting, combat(state)!.opposing]).toEqual(["V1", "W"]);
  });

  it("unmerged, he's Independent with no title: the [MERGED] line does nothing", () => {
    expect(importCryptCard(200694)).toMatchObject({ capacity: 8, sect: "independent", title: null });
    expect(importCryptCard(200693)).toMatchObject({ capacity: 7, sect: "camarilla", title: null });
    const { state } = street();
    expect(must(state, "V1").title).toBeNull();
    expect(testRegistry[ADV]!.merged).toEqual({ sect: "anarch", title: "baron", city: "Los Angeles" });
  });
});

/** Alice's influence phase, with Jeremy (ADV) uncontrolled and his base card
 *  in play as V1. */
function influence(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  return board((s) => {
    const tf = s.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { phase: "influence", transfersLeft: 4, turnNumber: 5 });
    seat(s, "Alice").pool = 20;
    Object.assign(must(s, "V1"), { name: BASE, clan: "Brujah", sect: "camarilla", capacity: 7, blood: 7 });
    const holder = makeMinion("adv", "Alice", { name: ADV, clan: "Brujah", sect: "independent", capacity: 8, blood: 0 });
    seat(s, "Alice").minions.push(holder);
    asVampire(s, "adv", ADV);
    seat(s, "Alice").minions.pop();
    seat(s, "Alice").uncontrolled.push({ card: holder, counters: 0 });
    tweak(s);
  });
}

describe("Jeremy MacNeil (G3 ADV): merged", () => {
  it("is an Anarch, Baron of Los Angeles, with 2 votes and capacity 8", () => {
    const { state, engine } = influence();
    runTrace(engine, [["Alice", "inf:merge:adv"]]);
    const m = must(state, "V1");
    expect(m).toMatchObject({ name: ADV, sect: "anarch", capacity: 8, titleCity: "Los Angeles" });
    expect(effectiveTitle(m)).toBe("baron");
    expect(events(state, "MinionSectChanged").map((e) => e.sect)).toEqual(["anarch"]);
    expect(events(state, "TitleGranted")).toMatchObject([{ title: "baron", city: "Los Angeles" }]);
  });

  it("rushes with his own ability after the merge, under the ID of the card that joined", () => {
    const { state, engine } = influence((s) => {
      for (const id of ["W", "M"]) must(s, id).capacity = 7;
    });
    runTrace(engine, [["Alice", "inf:merge:adv"]]);
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    tf.phase = "minion";
    const now = new VtesEngine(state, testRegistry);
    // Capacity 7 was too big for the base card's 7, and is younger than 8.
    expect(ids(now)).toContain(`act:${ADV}:adv:W`);
    pick(now, `act:${ADV}:adv:W`);
    drive(now, () => combat(state) !== undefined);
    expect(combat(state)!.acting).toBe("V1");
  });
});

describe("bots and the merge", () => {
  const choose = (tweak: (s: GameState) => void = () => {}): string => {
    const { state, engine } = influence(tweak);
    const dp = engine.decision()!;
    expect(dp.options.map((o) => o.id)).toContain("inf:merge:adv");
    return new HeuristicAgent({ seed: 1 }).decide(dp, dp.options, viewFor(state, dp.seat));
  };
  const second = (s: GameState): void => {
    seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { capacity: 4 }));
  };
  const waiting = (capacity: number, counters: number) => (s: GameState): void => {
    seat(s, "Alice").uncontrolled.push({ card: makeMinion("u", "Alice", { capacity, blood: 0 }) as MinionState, counters });
  };

  it("merge when nothing else needs the transfers", () => {
    expect(choose()).toBe("inf:merge:adv");
    expect(choose((s) => (second(s), waiting(8, 1)(s)))).toBe("inf:merge:adv");
  });

  it("bring another vampire out first, when these transfers do it", () => {
    expect(choose((s) => (second(s), waiting(6, 3)(s)))).toBe("inf:add:u");
  });

  it("build a second vampire before they merge the only one", () => {
    expect(choose(waiting(8, 0))).toBe("inf:add:u");
  });

  it("don't merge down to the pool they keep", () => {
    expect(choose((s) => void (seat(s, "Alice").pool = 3))).toBe("pass");
  });

  it("don't merge for nothing: the same size, and the title they have", () => {
    expect(
      choose((s) => {
        second(s);
        Object.assign(must(s, "V1"), { capacity: 8, sect: "anarch", title: "baron", titleCity: "Los Angeles" });
      }),
    ).toBe("pass");
  });

  it("rush with him", () => {
    const { state, engine } = street((s) => {
      seat(s, "Bob").minions = seat(s, "Bob").minions.filter((m) => m.id === "W");
      Object.assign(must(s, "W"), { blood: 1, capacity: 3, locked: true });
      Object.assign(must(s, "V1"), { strength: 3 });
    });
    const dp = engine.decision()!;
    const agent = new HeuristicAgent({ seed: 1 });
    const of = (id: string): number =>
      agent.score(dp.options.find((o) => o.id === id)!, dp, viewFor(state, "Alice"));
    expect(of(`${RUSH}W`)).toBeGreaterThan(of("end"));
  });
});
