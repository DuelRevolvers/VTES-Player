/**
 * Bundle H, wave H8: actions for other Methuselahs' minions
 * (docs/anarchs-design.md §1, §8.8).
 *
 * - Gengis (G3), 200502: "Any Brujah controlled by another Methuselah can
 *   take a Ⓓ action to unlock Gengis and take control of him until the end of
 *   the turn. Gengis cannot block that action."
 * - Lord Ashton (G3), 200853: "Any other Gangrel can search his or her
 *   controller's library for an Animalism, Fortitude or Protean Master:
 *   Discipline card and move it to himself or herself as a +1 stealth
 *   action." What the search shows, and to whom, is also in
 *   `tests/ai/information-boundary.test.ts`.
 *
 * It's Alice's turn: her V1 acts, her prey is Bob, and Bob's M is Gengis. The
 * merge and Jeremy MacNeil are in `tests/engine/merge.test.ts` and
 * `tests/cards/anarchs-merge.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { capacityOf, currentStealth, disciplinesOf } from "../../src/engine/derived.ts";
import type { ActionFrame, GameState, PermanentInPlay } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import { asVampire, at, attach, board, drive, events, ids, must, offered, pick, seat } from "./block-combat.ts";

const GENGIS = "Gengis (G3)";
const ASHTON = "Lord Ashton (G3)";

type Tweak = (s: GameState) => void;

const action = (s: GameState): ActionFrame => {
  const f = s.frames.find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const acting = (s: GameState): boolean => s.frames.some((f) => f.kind === "action");
/** Stealth or intercept from a card in play. */
const lent = (minion: string, statics: PermanentInPlay["statics"]): PermanentInPlay => ({
  card: { id: `lent-${minion}`, name: "Double Deuce" },
  locked: false,
  usedThisPhase: false,
  statics,
  tags: [],
});

// ---------------------------------------------------------------------------

describe("Gengis (200502): another Methuselah's Brujah unlocks and borrows him", () => {
  const BORROW = `act:${GENGIS}:M:borrow:`;
  /** Bob's M is a locked Gengis; Alice's V1 is a Brujah. */
  const gang = (tweak: Tweak = () => {}) =>
    board((s) => {
      asVampire(s, "M", GENGIS);
      Object.assign(must(s, "M"), { name: GENGIS, clan: "Brujah", capacity: 3, blood: 3, locked: true });
      Object.assign(must(s, "V1"), { clan: "Brujah" });
      Object.assign(must(s, "W"), { clan: "Brujah" });
      tweak(s);
    });
  /** V1 takes the action, and nobody blocks. */
  const borrowed = (tweak: Tweak = () => {}) => {
    const g = gang(tweak);
    pick(g.engine, `${BORROW}V1`);
    drive(g.engine, () => !acting(g.state));
    return g;
  };

  it("is offered once, to the Brujah, and not to a vampire of another clan or an ally", () => {
    const { engine } = gang((s) => {
      seat(s, "Alice").minions.push(
        makeMinion("BA", "Alice", { clan: "Brujah antitribu" }),
        makeMinion("TO", "Alice", { clan: "Toreador" }),
        makeAlly("AL", "Alice", 2, { clan: "Brujah" }),
      );
    });
    expect(ids(engine).filter((o) => o.startsWith(BORROW))).toEqual([`${BORROW}V1`]);
  });

  it("isn't offered to a locked Brujah, or one in torpor", () => {
    expect(offered(gang((s) => { must(s, "V1").locked = true; }).engine, BORROW)).toBe(false);
    expect(offered(gang((s) => { must(s, "V1").inTorpor = true; }).engine, BORROW)).toBe(false);
  });

  it("isn't offered to his own controller's Brujah", () => {
    const { engine } = gang();
    let bobsTurn = 0;
    drive(engine, () => {
      if (at(engine, "Bob", "turn.minion")()) {
        bobsTurn += 1;
        expect(ids(engine)).toContain("bleed:W");
        expect(offered(engine, BORROW)).toBe(false);
      }
      return bobsTurn > 0;
    }, ["end"]);
  });

  it("isn't offered while other Methuselahs' actions can't target him (Secure Haven)", () => {
    const { engine } = gang((s) => { attach(s, "M", "haven", "Secure Haven"); });
    expect(offered(engine, BORROW)).toBe(false);
  });

  it("is directed at his controller, requires a Brujah, and is one use each turn", () => {
    const { state, engine } = gang((s) => { must(s, "M").locked = false; });
    pick(engine, `${BORROW}V1`);
    const af = action(state);
    expect([af.directed, af.target, af.targetMinion]).toEqual([true, "Bob", "M"]);
    expect(af.grantRequires).toEqual({ clans: ["Brujah"] });
    // Blocked by W: the action fails, and V1 can't try again.
    drive(engine, () => !acting(state), ["block:W", "endcombat"]);
    expect(must(state, "M").controller).toBe("Bob");
    must(state, "V1").locked = false;
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(ids(engine)).toContain("hunt:V1");
    expect(offered(engine, BORROW)).toBe(false);
  });

  it("can be blocked by his controller's other minions, but not by him", () => {
    const { state, engine } = gang((s) => { must(s, "M").locked = false; });
    pick(engine, `${BORROW}V1`);
    const blocks: string[] = [];
    drive(engine, () => {
      blocks.push(...ids(engine).filter((o) => o.startsWith("block:")));
      return !acting(state);
    });
    expect(blocks).toContain("block:W");
    expect(blocks).not.toContain("block:M");
  });

  it("leaves him free to block her next action, if this one fails", () => {
    const { state, engine } = gang((s) => {
      must(s, "M").locked = false;
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 5 }));
    });
    pick(engine, `${BORROW}V1`);
    drive(engine, () => !acting(state), ["block:W", "endcombat"]);
    pick(engine, "bleed:V2");
    drive(engine, () => offered(engine, "block:M"));
    expect(offered(engine, "block:M")).toBe(true);
  });

  it("unlocks him and moves him, and he can act for her this turn", () => {
    const { state, engine } = borrowed();
    expect([must(state, "M").controller, must(state, "M").locked]).toEqual(["Alice", false]);
    expect(events(state, "MinionUnlocked").map((e) => e.minion)).toContain("M");
    expect(ids(engine)).toContain("bleed:M");
    // He's hers now, so no other Brujah of hers is offered the action.
    must(state, "V1").locked = false;
    expect(offered(engine, BORROW)).toBe(false);
  });

  it("goes back at the end of the turn, as locked as she left him", () => {
    const { state, engine } = borrowed();
    pick(engine, "bleed:M");
    drive(engine, at(engine, "Bob", "turn.unlock"), ["end"]);
    expect(must(state, "M").controller).toBe("Bob");
    expect(must(state, "M").controlRevertsTo).toBeUndefined();
  });

  it("leaves the game at the end of the turn when his Methuselah has been ousted, as any loan does [ANK 20181110]", () => {
    const { state, engine } = borrowed((s) => { seat(s, "Bob").pool = 1; });
    pick(engine, "bleed:M");
    drive(engine, () => seat(state, "Bob").ousted);
    expect(must(state, "M").controller).toBe("Alice");
    drive(engine, at(engine, "Carol", "turn.minion"), ["end"]);
    expect(state.seats.flatMap((s) => s.minions).some((m) => m.id === "M")).toBe(false);
  });

  it("works on him in torpor, and leaves him there [LSJ 20011022]", () => {
    const { state } = borrowed((s) => { must(s, "M").inTorpor = true; });
    expect([must(state, "M").controller, must(state, "M").inTorpor, must(state, "M").locked]).toEqual([
      "Alice", true, false,
    ]);
  });

  it("a bot takes an unlocked Gengis from its prey before it bleeds, and never one in torpor", () => {
    /** How much better the action is than `than`. */
    const better = (than: string, tweak: Tweak): number => {
      const { state, engine } = gang(tweak);
      const dp = engine.decision()!;
      const [o, other] = [`${BORROW}V1`, than].map((id) => dp.options.find((x) => x.id === id)!);
      const agent = new HeuristicAgent();
      const view = viewFor(state, dp.seat);
      return agent.score(o!, dp, view) - agent.score(other!, dp, view);
    };
    const unlocked: Tweak = (s) => { must(s, "M").locked = false; };
    expect(better("bleed:V1", unlocked)).toBeGreaterThan(0);
    // Locked, he blocks nothing: a bleed first.
    expect(better("bleed:V1", () => {})).toBeLessThan(0);
    expect(better("end", () => {})).toBeGreaterThan(0);
    // V1 bleeds for more than he would.
    expect(better("bleed:V1", (s) => { unlocked(s); must(s, "V1").bleedAmount = 3; })).toBeLessThan(0);
    expect(better("end", (s) => { must(s, "M").inTorpor = true; })).toBeLessThan(0);
  });
});

// ---------------------------------------------------------------------------

describe("Lord Ashton (200853): any other Gangrel searches for a Discipline master", () => {
  const SEARCH = `act:${ASHTON}:M:master:`;
  const ASK = `choice:${ASHTON}:M:findMaster:`;
  const FULL = ["Majesty", "Protean", "Dodge", "Protean", "Fortitude", "Celerity", "Animalism"];
  const stacked = (s: GameState, who: string, names: string[]): void => {
    seat(s, who).library = names.map((name, i) => ({ id: `${who}-lib${i}`, name }));
  };
  /** Bob's M is Lord Ashton; Alice's V1 and Bob's W are Gangrel. */
  const wild = (tweak: Tweak = () => {}, library: string[] = FULL) =>
    board((s) => {
      asVampire(s, "M", ASHTON);
      Object.assign(must(s, "M"), { name: ASHTON, clan: "Gangrel", capacity: 5, blood: 5 });
      for (const id of ["V1", "W"]) Object.assign(must(s, id), { clan: "Gangrel", capacity: 6, blood: 4 });
      stacked(s, "Alice", library);
      tweak(s);
    });
  /** V1 takes the action, and nobody blocks: the search is asked about. */
  const asked = (tweak: Tweak = () => {}, library: string[] = FULL) => {
    const g = wild(tweak, library);
    pick(g.engine, `${SEARCH}V1`);
    drive(g.engine, () => offered(g.engine, ASK));
    return g;
  };

  it("is offered to each ready Gangrel but him, on its controller's turn", () => {
    const { engine } = wild((s) => {
      seat(s, "Alice").minions.push(
        makeMinion("GA", "Alice", { clan: "Gangrel antitribu" }),
        makeMinion("TO", "Alice", { clan: "Toreador" }),
        makeMinion("TP", "Alice", { clan: "Gangrel", inTorpor: true }),
        makeMinion("LO", "Alice", { clan: "Gangrel", locked: true }),
        makeMinion("G2", "Alice", { clan: "Gangrel" }),
      );
    });
    const mine = (): string[] => ids(engine).filter((o) => o.startsWith(SEARCH));
    expect(mine()).toEqual([`${SEARCH}V1`, `${SEARCH}G2`]);
    // Bob's own Gangrel can too, but not Lord Ashton.
    drive(engine, at(engine, "Bob", "turn.minion"), ["end"]);
    expect(ids(engine)).toContain("bleed:M");
    expect(mine()).toEqual([`${SEARCH}W`]);
  });

  it("works while he is in torpor [LSJ 20011022]", () => {
    expect(offered(wild((s) => { must(s, "M").inTorpor = true; }).engine, SEARCH)).toBe(true);
  });

  it("is an undirected +1 stealth action that requires Gangrel, once each turn", () => {
    const { state, engine } = wild();
    pick(engine, `${SEARCH}V1`);
    const af = action(state);
    expect([af.directed, af.target, currentStealth(state, af.actionId), af.grantRequires]).toEqual([
      false, null, 1, { clans: ["Gangrel"] },
    ]);
    drive(engine, () => !acting(state));
    must(state, "V1").locked = false;
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(ids(engine)).toContain("bleed:V1");
    expect(offered(engine, SEARCH)).toBe(false);
  });

  it("asks which of the three masters, one option each, and never another card", () => {
    const { engine } = asked();
    expect(engine.decision()!.seat).toBe("Alice");
    expect(engine.decision()!.options.map((o) => o.label)).toEqual([
      "Put Animalism on V1", "Put Fortitude on V1", "Put Protean on V1", "Find nothing",
    ]);
  });

  it("moves the card onto the actor for nothing: a level, +1 capacity, and no master phase action", () => {
    const { state, engine } = asked();
    const { pool } = seat(state, "Alice");
    pick(engine, `${ASK}Alice-lib1`);
    const v = must(state, "V1");
    expect([disciplinesOf(v)["pro"], capacityOf(v), v.blood, seat(state, "Alice").pool]).toEqual(["basic", 7, 4, pool]);
    expect(v.attached.map((p) => [p.card.id, p.controller ?? "Alice"])).toEqual([["Alice-lib1", "Alice"]]);
    expect(seat(state, "Alice").library).toHaveLength(FULL.length - 1);
    expect(events(state, "LibraryShuffled").map((e) => e.seat)).toEqual(["Alice"]);
    expect(events(state, "CardPlayed")).toEqual([]);
  });

  it("can't give a master whose Discipline the actor has at superior", () => {
    const { engine } = asked((s) => { must(s, "V1").disciplines = { ani: "superior", pro: "basic" }; });
    expect(ids(engine)).toEqual([`${ASK}Alice-lib4`, `${ASK}Alice-lib1`, `${ASK}none`]);
  });

  it("does nothing when it's blocked: no search, and no shuffle", () => {
    const { state, engine } = wild((s) => { must(s, "W").attached.push(lent("W", { intercept: 1 })); });
    pick(engine, `${SEARCH}V1`);
    let searched = false;
    drive(engine, () => {
      searched ||= offered(engine, ASK);
      return !acting(state);
    }, ["block:W", "endcombat"]);
    expect([searched, events(state, "LibraryShuffled")]).toEqual([false, []]);
  });

  it("offers the same options, in the same words, whatever the library holds", () => {
    const seen = (library: string[]) => {
      const { engine } = wild(() => {}, library);
      return engine.decision()!.options;
    };
    const none = FULL.map(() => "Dodge");
    expect(seen(none)).toEqual(seen(FULL));
    expect(JSON.stringify(seen(FULL))).not.toMatch(/-lib\d/);
    expect(seen([]).map((o) => o.id)).toEqual(seen(FULL).map((o) => o.id));
  });

  it("tells nobody at a miss, or a refusal, which it was", () => {
    const VIEWERS = ["Bob", "Carol", ""];
    /** Everything another viewer has by now: the state it's sent, its log,
     *  and what the host puts on the wire. */
    const told = (s: GameState) =>
      VIEWERS.map((v) => {
        let n = 0;
        const book = new AliasBook(() => `k:${n++}`);
        return JSON.stringify([redactFor(s, v), viewFor(s, v), book.state(redactFor(s, v), v === "" ? null : v)]);
      });
    const none = FULL.map(() => "Dodge");
    const miss = asked(() => {}, none);
    const hit = asked(() => {}, FULL);
    expect(ids(miss.engine)).toEqual([`${ASK}none`]);
    expect(told(miss.state)).toEqual(told(hit.state));
    for (const g of [miss, hit]) {
      pick(g.engine, `${ASK}none`);
      expect(events(g.state, "LibraryShuffled").map((e) => e.seat)).toEqual(["Alice"]);
    }
    expect(told(miss.state)).toEqual(told(hit.state));
    expect(miss.state.eventLog).toEqual(hit.state.eventLog);
    expect(miss.state.commandLog).toEqual(hit.state.commandLog);
  });

  it("a bot searches while its own deck list has a master left, takes it, and bleeds first", () => {
    const deck = (library: string[], hand: string[] = []) => (s: GameState): void => {
      Object.assign(seat(s, "Alice"), {
        deckList: { crypt: [], library },
        hand: hand.map((name, i) => ({ id: `h${i}`, name })),
      });
    };
    const rank = (tweak: Tweak): string[] => {
      const { state, engine } = wild(tweak);
      const dp = engine.decision()!;
      const agent = new HeuristicAgent();
      const view = viewFor(state, dp.seat);
      return dp.options
        .filter((o) => [`${SEARCH}V1`, "bleed:V1", "end"].includes(o.id))
        .map((o) => [agent.score(o, dp, view), o.id] as const)
        .sort((a, b) => b[0] - a[0])
        .map(([, id]) => id);
    };
    expect(rank(deck(["Protean"]))).toEqual(["bleed:V1", `${SEARCH}V1`, "end"]);
    // The one copy is in hand; and a deck with none, whatever the library
    // really holds.
    expect(rank(deck(["Protean"], ["Protean"]))).toEqual(["bleed:V1", "end", `${SEARCH}V1`]);
    expect(rank(deck(["Dodge"]))).toEqual(["bleed:V1", "end", `${SEARCH}V1`]);
    // At superior in the only one it runs.
    expect(rank((s) => {
      deck(["Protean"])(s);
      must(s, "V1").disciplines = { pro: "superior" };
    })).toEqual(["bleed:V1", "end", `${SEARCH}V1`]);
    const { state, engine } = asked(deck(FULL));
    const dp = engine.decision()!;
    expect(new HeuristicAgent().decide(dp, dp.options, viewFor(state, dp.seat))).not.toBe(`${ASK}none`);
  });
});
