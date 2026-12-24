/**
 * Bundle G, wave G3: stealth and failed blocks (docs/lasombra-design.md §1,
 * §8.3).
 *
 * Shroud of Night (101775), Shroud of Absence (101774), Blanket of Night
 * (100177), Tenebrous Form (101957), Stone Travel (101875), and Vaulderie
 * (102094).
 *
 * It's Alice's turn. V1 acts, and Bob's M attempts to block at 0 intercept.
 * V1, W and M have 7 blood of 8.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { blockTollFor, currentStealth } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock, strikeTime,
} from "./block-combat.ts";

const SON = "Shroud of Night";
const SOA = "Shroud of Absence";
const BLANKET = "Blanket of Night";
const TENEBROUS = "Tenebrous Form";
const STONE = "Stone Travel";
const VAULDERIE = "Vaulderie";
type Disc = MinionState["disciplines"];
type Tweak = (s: GameState) => void;

const action = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "combat");
const stealth = (state: GameState): number => currentStealth(state, action(state).actionId);
const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));

/** V1 with `disc`, holding `cards`, has announced `act`. */
function acting(disc: Disc, cards: string[], tweak: Tweak = () => {}, act = "bleed:V1") {
  const r = board((s) => {
    must(s, "V1").disciplines = disc;
    give(s, "Alice", ...cards);
    stock(s, "Alice", 6, "Vessel");
    tweak(s);
  });
  pick(r.engine, act);
  return r;
}
/** …and `blocker` is attempting to block, with Alice to answer. */
function attempted(disc: Disc, cards: string[], tweak: Tweak = () => {}, act = "bleed:V1", blocker = "M") {
  const r = acting(disc, cards, tweak, act);
  toAttempt(r.state, r.engine, blocker);
  return r;
}
function toAttempt(state: GameState, engine: VtesEngine, blocker = "M"): void {
  drive(engine, () => state.frames.at(-1)?.kind === "blockAttempt" && engine.decision()?.seat === "Alice", [
    `block:${blocker}`,
  ]);
}
/** Play `id`, and let it resolve. */
function play(state: GameState, engine: VtesEngine, id: string): void {
  pick(engine, id);
  drive(engine, () => !state.frames.some((f) => f.kind === "cardPlay"));
}
/** Every option Alice is offered from here to the end of the action. */
function seenByAlice(state: GameState, engine: VtesEngine, prefer: string[] = []): string[] {
  const seen = new Set<string>();
  drive(engine, () => {
    if (engine.decision()?.seat === "Alice") for (const i of ids(engine)) seen.add(i);
    return over(state)();
  }, prefer);
  return [...seen];
}

// ---------------------------------------------------------------------------
// Shroud of Night
// ---------------------------------------------------------------------------

describe("Shroud of Night (101775)", () => {
  it("basic: +1 stealth on a hunt, and not during a bleed", () => {
    // A hunt has 1 stealth, so M needs help to make more of it needed.
    const hunt = attempted({ obt: "basic" }, [SON], (s) => attach(s, "M", "sb", "Sport Bike"), "hunt:V1");
    expect(having(hunt.engine, SON)).toEqual([`play:${SON}:basic:V1:Alice-h0`]);
    play(hunt.state, hunt.engine, `play:${SON}:basic`);
    expect(stealth(hunt.state)).toBe(2);
    expect(having(attempted({ obt: "basic" }, [SON]).engine, SON)).toEqual([]);
  });

  it("superior: during a bleed too", () => {
    const { state, engine } = attempted({ obt: "superior" }, [SON]);
    // The basic line isn't offered beside it: it's still a bleed.
    expect(having(engine, SON)).toEqual([`play:${SON}:superior:V1:Alice-h0`]);
    play(state, engine, `play:${SON}:superior`);
    expect(stealth(state)).toBe(1);
    drive(engine, over(state));
    expect(events(state, "BlockSucceeded")).toEqual([]);
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("NEGATIVE: not without a need for stealth, and not without Obtenebration", () => {
    // Nobody attempts to block.
    const open = acting({ obt: "superior" }, [SON]);
    expect(seenByAlice(open.state, open.engine).filter((i) => i.includes(SON))).toEqual([]);
    // M attempts a hunt at 0 intercept against 1 stealth.
    const beaten = acting({ obt: "superior" }, [SON], () => {}, "hunt:V1");
    expect(seenByAlice(beaten.state, beaten.engine, ["block:M"]).filter((i) => i.includes(SON))).toEqual([]);
    expect(events(beaten.state, "BlockFailed")).toHaveLength(1);
    expect(having(attempted({ dom: "superior" }, [SON]).engine, SON)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Shroud of Absence
// ---------------------------------------------------------------------------

describe("Shroud of Absence (101774)", () => {
  const SUP: Disc = { dom: "superior", obt: "superior" };
  /** Played at `level`; a Sport Bike then lets M block anyway, at `strikes`. */
  const blockedAfter = (level: "basic" | "superior", tweak: Tweak = () => {}) => {
    const r = attempted(SUP, [SOA], (s) => {
      attach(s, "M", "sb", "Sport Bike");
      tweak(s);
    });
    play(r.state, r.engine, `play:${SOA}:${level}`);
    expect(stealth(r.state)).toBe(1);
    drive(r.engine, () => combat(r.state) !== undefined);
    return r;
  };

  it("needs both Disciplines, each at the line's level", () => {
    const lines = (disc: Disc): string[] => having(attempted(disc, [SOA]).engine, SOA);
    expect(lines({ dom: "superior" })).toEqual([]);
    expect(lines({ obt: "superior" })).toEqual([]);
    expect(lines({ dom: "basic", obt: "basic" })).toEqual([`play:${SOA}:basic:V1:Alice-h0`]);
    expect(lines({ dom: "superior", obt: "basic" })).toEqual([`play:${SOA}:basic:V1:Alice-h0`]);
    expect(lines(SUP)).toEqual([`play:${SOA}:basic:V1:Alice-h0`, `play:${SOA}:superior:V1:Alice-h0`]);
  });

  it("superior: if blocked, V1 can strike combat ends in round 1", () => {
    const { state, engine } = blockedAfter("superior");
    drive(engine, strikeTime(engine, "Alice"));
    expect(engine.decision()!.seat).toBe("Alice");
    expect(offered(engine, "strike:combatEnds")).toBe(true);
    pick(engine, "strike:combatEnds");
    const forBob: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob") forBob.push(...ids(engine));
      return combat(state) === undefined;
    });
    // The blocker has no such strike, and nobody was hurt.
    expect(forBob).toContain("strike:hand");
    expect(forBob).not.toContain("strike:combatEnds");
    expect([blood(state, "V1"), blood(state, "M")]).toEqual([7, 7]);
  });

  it("NEGATIVE: not in round 2, and not from the basic line", () => {
    const second = blockedAfter("superior");
    combat(second.state)!.pressesCombat.acting = 1;
    drive(second.engine, () => combat(second.state)?.round === 2, ["press:continue"]);
    drive(second.engine, strikeTime(second.engine, "Alice"));
    expect(offered(second.engine, "strike:hand")).toBe(true);
    expect(offered(second.engine, "strike:combatEnds")).toBe(false);

    const basic = blockedAfter("basic");
    drive(basic.engine, strikeTime(basic.engine, "Alice"));
    expect(offered(basic.engine, "strike:hand")).toBe(true);
    expect(offered(basic.engine, "strike:combatEnds")).toBe(false);
  });

  it("NEGATIVE: nothing if the action isn't blocked", () => {
    const { state, engine } = attempted(SUP, [SOA]);
    play(state, engine, `play:${SOA}:superior`);
    const seen = seenByAlice(state, engine);
    expect(seen.filter((i) => i.startsWith("strike:"))).toEqual([]);
    expect(events(state, "BlockSucceeded")).toEqual([]);
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("NEGATIVE: Immortal Grapple's \"only hand strikes\" and Dog Pack's bar take it away", () => {
    const grappled = blockedAfter("superior");
    combat(grappled.state)!.handStrikesOnly = true;
    drive(grappled.engine, strikeTime(grappled.engine, "Alice"));
    expect(offered(grappled.engine, "strike:hand")).toBe(true);
    expect(offered(grappled.engine, "strike:combatEnds")).toBe(false);

    const dogs = blockedAfter("superior", (s) => attach(s, "M", "dp", "Dog Pack"));
    expect(must(dogs.state, "M").attached.some((p) => p.statics.opposingCannotCombatEnds)).toBe(true);
    drive(dogs.engine, strikeTime(dogs.engine, "Alice"));
    expect(offered(dogs.engine, "strike:hand")).toBe(true);
    expect(offered(dogs.engine, "strike:combatEnds")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Blanket of Night
// ---------------------------------------------------------------------------

describe("Blanket of Night (100177)", () => {
  /** Alice also has V2, with superior Obtenebration. */
  const helper = (over: Partial<MinionState> = {}): Tweak => (s) =>
    void seat(s, "Alice").minions.push(
      makeMinion("V2", "Alice", { disciplines: { obt: "superior" }, blood: 5, capacity: 6, ...over }),
    );

  it("basic: the acting minion's +1 stealth", () => {
    const { state, engine } = attempted({ obt: "basic" }, [BLANKET]);
    expect(having(engine, BLANKET)).toEqual([`play:${BLANKET}:basic:V1:Alice-h0`]);
    play(state, engine, `play:${BLANKET}:basic`);
    expect([stealth(state), blood(state, "V1")]).toEqual([1, 6]);
  });

  it("superior: another vampire locks, and the attempt fails for good; a second minion can still try", () => {
    const { state, engine } = attempted({ obt: "superior" }, [BLANKET], helper());
    // V1 has the Discipline and gets only the basic line; V2 only the other.
    expect(having(engine, BLANKET)).toEqual([
      `play:${BLANKET}:basic:V1:Alice-h0`,
      `play:${BLANKET}:superior:V2:Alice-h0`,
    ]);
    play(state, engine, `play:${BLANKET}:superior:V2`);
    expect([must(state, "V2").locked, blood(state, "V2")]).toEqual([true, 4]);
    drive(engine, () => events(state, "BlockFailed").length > 0);
    expect(must(state, "M").locked).toBe(false); // it didn't block
    drive(engine, () => engine.decision()?.seat === "Bob" && offered(engine, "block:"));
    expect(having(engine, "block:")).toEqual(["block:W"]);
  });

  it("different vampires can each play one in an action [ANK 20200515]", () => {
    const { state, engine } = attempted({}, [BLANKET, BLANKET], (s) => {
      helper()(s);
      helper({ id: "V3", name: "V3" })(s);
    });
    play(state, engine, `play:${BLANKET}:superior:V2`);
    drive(engine, () => events(state, "BlockFailed").length === 1);
    toAttempt(state, engine, "W");
    // Not V2 again: it's locked, and it has played one (p. 10).
    expect(having(engine, BLANKET)).toEqual([`play:${BLANKET}:superior:V3:Alice-h1`]);
    play(state, engine, `play:${BLANKET}:superior:V3`);
    drive(engine, over(state));
    expect(events(state, "BlockFailed").map((e) => e.blocker)).toEqual(["M", "W"]);
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it.each<[string, Partial<MinionState>]>([
    ["locked", { locked: true }],
    ["in torpor", { inTorpor: true }],
    ["at basic Obtenebration", { disciplines: { obt: "basic" } }],
  ])("NEGATIVE: superior not by a vampire who's %s", (_what, over) => {
    expect(having(attempted({}, [BLANKET], helper(over)).engine, BLANKET)).toEqual([]);
  });

  it("NEGATIVE: superior not by a vampire who can't pay its 1 blood", () => {
    // Emptied after the announcement: a vampire at 0 must hunt first (p. 21).
    const r = acting({}, [BLANKET], helper());
    must(r.state, "V2").blood = 0;
    toAttempt(r.state, r.engine);
    expect(having(r.engine, BLANKET)).toEqual([]);
  });

  it("NEGATIVE: not without a block attempt, and not by another Methuselah [LSJ 19990425]", () => {
    const open = acting({}, [BLANKET], helper());
    expect(seenByAlice(open.state, open.engine).filter((i) => i.includes(BLANKET))).toEqual([]);

    const { state, engine } = acting({}, [], (s) => {
      must(s, "N").disciplines = { obt: "superior" };
      give(s, "Carol", BLANKET);
    });
    const carols: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Carol") carols.push(...ids(engine));
      return over(state)();
    }, ["block:M"]);
    expect(carols).toContain("pass");
    expect(carols.filter((i) => i.includes(BLANKET))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Tenebrous Form
// ---------------------------------------------------------------------------

describe("Tenebrous Form (101957)", () => {
  const tollOf = (engine: VtesEngine, id: string): number | null => {
    const o = engine.decision()?.options.find((x) => x.id === id);
    return o?.kind === "declareBlock" ? o.toll : null;
  };
  const taxed = (tweak: Tweak = () => {}) => {
    const r = acting({ obt: "superior" }, [TENEBROUS], (s) => {
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2));
      tweak(s);
    });
    drive(r.engine, can(r.engine, `play:${TENEBROUS}:superior`));
    play(r.state, r.engine, `play:${TENEBROUS}:superior`);
    drive(r.engine, () => r.engine.decision()?.seat === "Bob" && offered(r.engine, "block:"));
    return r;
  };

  it("superior: 1 blood to attempt to block; none with Obtenebration; an ally can't try", () => {
    const { state, engine } = taxed((s) => void (must(s, "W").disciplines = { obt: "basic" }));
    expect([blood(state, "V1"), stealth(state)]).toEqual([6, 1]);
    expect(having(engine, "block:")).toEqual(["block:W", "block:M"]);
    expect([tollOf(engine, "block:W"), tollOf(engine, "block:M")]).toEqual([0, 1]);
    pick(engine, "block:M");
    expect(blood(state, "M")).toBe(6);
  });

  it("NEGATIVE: a vampire with no blood can't try", () => {
    const { state, engine } = taxed((s) => void (must(s, "M").blood = 0));
    expect(having(engine, "block:")).toEqual(["block:W"]);
    expect(blockTollFor(action(state), must(state, "M"))).toBeNull();
  });

  it("basic: +1 stealth when it's needed, and no toll", () => {
    const open = acting({ obt: "basic" }, [TENEBROUS]);
    expect(seenByAlice(open.state, open.engine).filter((i) => i.includes(TENEBROUS))).toEqual([]);
    const { state, engine } = attempted({ obt: "basic" }, [TENEBROUS]);
    expect(having(engine, TENEBROUS)).toEqual([`play:${TENEBROUS}:basic:V1:Alice-h0`]);
    play(state, engine, `play:${TENEBROUS}:basic`);
    expect(blockTollFor(action(state), must(state, "W"))).toBe(0);
    expect(state.frames.at(-1)?.kind).toBe("blockAttempt");
    expect(blood(state, "M")).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// A toll that arrives while a minion is attempting [LSJ 20031121-2]
// (docs/block-tax-design.md §3)
// ---------------------------------------------------------------------------

describe("a minion already attempting pays to carry on, or resigns and pays nothing [LSJ 20031121-2]", () => {
  const PAY = `choice:${TENEBROUS}:M:blockCost:pay`;
  const RESIGN = `choice:${TENEBROUS}:M:blockCost:resign`;
  const bike: Tweak = (s) => void attach(s, "M", "sb", "Sport Bike");
  /** Tenebrous Form's toll lands on `blocker`'s attempt. */
  const taxed = (tweak: Tweak = () => {}, blocker = "M", cards = [TENEBROUS]) => {
    const r = attempted({ obt: "superior" }, cards, tweak, "bleed:V1", blocker);
    play(r.state, r.engine, `play:${TENEBROUS}:superior`);
    return r;
  };

  it("asks its controller at once, with those two answers and no others", () => {
    const { engine } = taxed();
    expect(engine.decision()!.seat).toBe("Bob");
    expect(ids(engine)).toEqual([PAY, RESIGN]);
  });

  it("paying burns 1 blood, once, and the attempt goes on and can succeed", () => {
    const { state, engine } = taxed(bike);
    pick(engine, PAY);
    expect(blood(state, "M")).toBe(6);
    expect(state.frames.at(-1)?.kind).toBe("blockAttempt");
    drive(engine, () => events(state, "BlockSucceeded").length > 0);
    expect(blood(state, "M")).toBe(6);
    expect(events(state, "BlockAttemptCancelled")).toEqual([]);
  });

  it("resigning ends the attempt at once: nothing paid, no lock, and a new attempt costs 1", () => {
    const { state, engine } = taxed(bike);
    pick(engine, RESIGN);
    expect(events(state, "BlockAttemptCancelled")).toHaveLength(1);
    expect(events(state, "BlockFailed")).toEqual([]);
    expect([blood(state, "M"), must(state, "M").locked]).toEqual([7, false]);
    expect(state.frames.at(-1)?.kind).toBe("action");
    drive(engine, can(engine, "block:M"));
    pick(engine, "block:M");
    expect(blood(state, "M")).toBe(6);
  });

  it.each([
    ["a vampire with no blood", "M", (s: GameState) => void (must(s, "M").blood = 0)],
    ["an ally, which has no blood to burn", "AL", (s: GameState) => void seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2))],
  ])("%s can't carry on: no question, and the attempt ends", (_what, who, tweak) => {
    const { state, engine } = taxed(tweak, who);
    expect(ids(engine).filter((i) => i.includes("blockCost"))).toEqual([]);
    expect(events(state, "BlockAttemptCancelled").map((e) => e.blocker)).toEqual([who]);
    expect(state.frames.at(-1)?.kind).toBe("action");
    expect(must(state, who).locked).toBe(false);
  });

  it("NEGATIVE: a blocker with Obtenebration is asked nothing, and its attempt goes on", () => {
    const { state, engine } = taxed((s) => void (must(s, "M").disciplines = { obt: "basic" }));
    expect(state.frames.at(-1)?.kind).toBe("blockAttempt");
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...ids(engine));
      return state.frames.at(-1)?.kind !== "blockAttempt";
    });
    expect(seen.filter((i) => i.includes("blockCost") || i.startsWith("cancelblock:"))).toEqual([]);
    expect(events(state, "BlockFailed")).toHaveLength(1);
    expect(blood(state, "M")).toBe(7);
  });

  it("two such cards each charge, and what the attempt already paid isn't charged again", () => {
    // Unthinkable Humiliation comes first, before any attempt: M pays 1 to
    // begin. Tenebrous Form then asks 1 more, not 2.
    const { state, engine } = acting({ obt: "superior", pot: "basic" }, ["Unthinkable Humiliation", TENEBROUS], bike);
    drive(engine, can(engine, "play:Unthinkable Humiliation:basic"));
    play(state, engine, "play:Unthinkable Humiliation:basic");
    toAttempt(state, engine);
    expect(blood(state, "M")).toBe(6);
    play(state, engine, `play:${TENEBROUS}:superior`);
    pick(engine, PAY);
    expect(blood(state, "M")).toBe(5);
    expect(state.frames.at(-1)?.kind).toBe("blockAttempt");
  });

  it("two of them during one attempt ask twice", () => {
    const { state, engine } = taxed(bike, "M", [TENEBROUS, "Unthinkable Humiliation"]);
    pick(engine, PAY);
    must(state, "V1").disciplines = { pot: "basic" };
    drive(engine, can(engine, "play:Unthinkable Humiliation:basic"));
    play(state, engine, "play:Unthinkable Humiliation:basic");
    pick(engine, "choice:Unthinkable Humiliation:M:blockCost:pay");
    expect(blood(state, "M")).toBe(5);
  });

  it("Unthinkable Humiliation: an ally pays with its life, down to the last of it", () => {
    const life = (n: number) => {
      const { state, engine } = attempted({ pot: "basic" }, ["Unthinkable Humiliation"], (s) => {
        seat(s, "Bob").minions.push(makeAlly("AL", "Bob", n));
      }, "bleed:V1", "AL");
      play(state, engine, "play:Unthinkable Humiliation:basic");
      expect(ids(engine)).toEqual(["pay", "resign"].map((a) => `choice:Unthinkable Humiliation:AL:blockCost:${a}`));
      pick(engine, "choice:Unthinkable Humiliation:AL:blockCost:pay");
      drive(engine, over(state));
      return state;
    };
    const two = life(2);
    expect(events(two, "BlockSucceeded").map((e) => e.blocker)).toEqual(["AL"]);
    const one = life(1);
    expect(seat(one, "Bob").minions.some((m) => m.id === "AL")).toBe(false);
    expect(events(one, "BlockSucceeded")).toEqual([]);
  });

  it("Where the Veil Thins asks the same, of a minion without Oblivion only", () => {
    const veil = (disc: Disc) => {
      const { state, engine } = attempted({ obl: "superior" }, ["Where the Veil Thins"], (s) => {
        must(s, "M").disciplines = disc;
      });
      play(state, engine, "play:Where the Veil Thins:superior");
      return ids(engine).filter((i) => i.includes("blockCost"));
    };
    expect(veil({})).toEqual(["pay", "resign"].map((a) => `choice:Where the Veil Thins:M:blockCost:${a}`));
    expect(veil({ obl: "basic" })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Stone Travel
// ---------------------------------------------------------------------------

describe("Stone Travel (101875)", () => {
  const CANCEL = `cancelcombat:${STONE}:V1`;

  it("offers each line the vampire can play, and no other", () => {
    const lines = (disc: Disc): string[] => having(attempted(disc, [STONE]).engine, STONE);
    expect(lines({ obt: "superior" })).toEqual([`play:${STONE}:basic:V1:obt:Alice-h0`]);
    expect(lines({ myt: "basic" })).toEqual([`play:${STONE}:basic:V1:myt:Alice-h0`]);
    expect(lines({ myt: "superior" })).toEqual([
      `play:${STONE}:basic:V1:myt:Alice-h0`,
      `play:${STONE}:superior:V1:Alice-h0`,
    ]);
    expect(lines({ dom: "superior" })).toEqual([]);
  });

  it("[obt]: burns 1 blood for +1 stealth, and can't be played at 0 [ANK 20210226]", () => {
    const { state, engine } = attempted({ obt: "basic" }, [STONE]);
    play(state, engine, `play:${STONE}:basic:V1:obt`);
    expect([stealth(state), blood(state, "V1")]).toEqual([1, 6]);
    // Emptied after the announcement: a vampire at 0 must hunt first (p. 21).
    const empty = acting({ obt: "basic", myt: "basic" }, [STONE]);
    must(empty.state, "V1").blood = 0;
    toAttempt(empty.state, empty.engine);
    // [myt] costs nothing, so it stays.
    expect(having(empty.engine, STONE)).toEqual([`play:${STONE}:basic:V1:myt:Alice-h0`]);
  });

  it("[myt]: +1 stealth for nothing", () => {
    const { state, engine } = attempted({ myt: "basic" }, [STONE]);
    play(state, engine, `play:${STONE}:basic:V1:myt`);
    expect([stealth(state), blood(state, "V1")]).toEqual([1, 7]);
  });

  it("Omme's discount on Mytherceria cards doesn't touch the [obt] blood (§8)", () => {
    const omme = (s: GameState): void => {
      asVampire(s, "V1", "Omme Enberbenight (G4)");
      must(s, "V1").blood = 1;
    };
    // His discount is in play: 1 blood off a Mytherceria card's cost.
    const { state, engine } = attempted({}, [STONE], omme);
    expect(must(state, "V1").attached.some((p) => p.statics.playCostMod !== undefined)).toBe(true);
    must(state, "V1").disciplines = { obt: "basic", myt: "superior" };
    play(state, engine, `play:${STONE}:basic:V1:obt`);
    expect([stealth(state), blood(state, "V1")]).toEqual([1, 0]);
    // …and with no blood, no discount makes that line playable.
    const none = acting({}, [STONE], omme);
    Object.assign(must(none.state, "V1"), { blood: 0, disciplines: { obt: "basic", myt: "superior" } });
    toAttempt(none.state, none.engine);
    expect(having(none.engine, STONE)).toEqual([
      `play:${STONE}:basic:V1:myt:Alice-h0`,
      `play:${STONE}:superior:V1:Alice-h0`,
    ]);
  });

  /** Played with `line`, then M blocks anyway with a Sport Bike. */
  const blockedAfter = (line: string, disc: Disc = { myt: "superior", obt: "superior" }) => {
    const r = attempted(disc, [STONE], (s) => attach(s, "M", "sb", "Sport Bike"));
    play(r.state, r.engine, `play:${STONE}:${line}`);
    drive(r.engine, () => combat(r.state) !== undefined);
    return r;
  };

  it("[MYT], blocked: canceling leaves no combat, a failed action, and a locked blocker", () => {
    const { state, engine } = blockedAfter("superior");
    drive(engine, can(engine, CANCEL));
    expect([engine.decision()!.seat, engine.decision()!.window]).toEqual(["Alice", "combat.beforeRange"]);
    expect(having(engine, "cancelcombat:")).toEqual([CANCEL]);
    pick(engine, CANCEL);
    expect(combat(state)).toBeUndefined();
    expect(events(state, "CombatCancelled")).toHaveLength(1);
    drive(engine, over(state));
    expect([must(state, "M").locked, must(state, "V1").locked]).toEqual([true, true]);
    expect([blood(state, "V1"), blood(state, "M"), seat(state, "Bob").pool]).toEqual([7, 7, 10]);
  });

  it("[MYT], blocked: declining goes on to the combat, and it isn't asked again", () => {
    const { state, engine } = blockedAfter("superior");
    drive(engine, can(engine, CANCEL));
    pick(engine, "pass");
    const later: string[] = [];
    drive(engine, () => {
      if (combat(state)?.step !== "beforeRange") later.push(...ids(engine));
      return over(state)();
    });
    expect(later).toContain("strike:hand");
    expect(later.filter((i) => i.startsWith("cancelcombat:"))).toEqual([]);
    expect(blood(state, "M")).toBeLessThan(7);
  });

  it("NEGATIVE: Bob is never asked", () => {
    const { state, engine } = blockedAfter("superior");
    const bobs: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob") bobs.push(...ids(engine));
      return over(state)();
    });
    expect(bobs).toContain("strike:hand");
    expect(bobs.filter((i) => i.startsWith("cancelcombat:"))).toEqual([]);
  });

  it.each(["basic:V1:myt", "basic:V1:obt"])("NEGATIVE: no promise after %s", (line) => {
    const { state, engine } = blockedAfter(line);
    expect(seenByAlice(state, engine).filter((i) => i.startsWith("cancelcombat:"))).toEqual([]);
  });

  it("NEGATIVE: the promise is this action's: the next blocked action has none", () => {
    const { state, engine } = blockedAfter("superior");
    drive(engine, over(state));
    Object.assign(must(state, "V1"), { locked: false, bledThisTurn: false });
    must(state, "W").locked = false;
    pick(engine, "bleed:V1");
    expect(seenByAlice(state, engine, ["block:W"]).filter((i) => i.startsWith("cancelcombat:"))).toEqual([]);
    expect(events(state, "BlockSucceeded")).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Vaulderie
// ---------------------------------------------------------------------------

describe("Vaulderie (102094)", () => {
  const PLAY = `play:${VAULDERIE}:basic:V1`;
  const BURN = `ability:${VAULDERIE}:vd:failblock`;
  const titled = (title: MinionState["title"]): Tweak => (s) => {
    Object.assign(must(s, "V1"), { title, sect: "sabbat" });
    give(s, "Alice", VAULDERIE);
  };
  /** V1 has Vaulderie, and M is a Sabbat vampire. */
  const inPlay = (tweak: Tweak = () => {}): Tweak => (s) => {
    attach(s, "V1", "vd", VAULDERIE, { controller: "Alice" });
    must(s, "M").sect = "sabbat";
    tweak(s);
  };

  it("is a +1 stealth action that goes on the acting vampire", () => {
    const { state, engine } = board(titled("archbishop"));
    pick(engine, PLAY);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    expect([stealth(state), action(state).directed]).toEqual([1, false]);
    drive(engine, over(state));
    const on = must(state, "V1").attached.filter((p) => p.card.name === VAULDERIE);
    expect(on.map((p) => p.controller)).toEqual(["Alice"]);
  });

  it.each(["archbishop", "priscus", "cardinal", "regent"] as const)("a ready %s can play it", (title) => {
    expect(offered(board(titled(title)).engine, PLAY)).toBe(true);
  });

  it.each(["bishop", "prince", null] as const)("NEGATIVE: %s can't", (title) => {
    expect(offered(board(titled(title)).engine, "play:")).toBe(false);
  });

  it("NEGATIVE: not in torpor", () => {
    const r = board((s) => {
      titled("archbishop")(s);
      must(s, "V1").inTorpor = true;
    });
    expect(offered(r.engine, "play:")).toBe(false);
  });

  it("a second copy can go on the same vampire: it prints no limit", () => {
    const { state, engine } = board((s) => {
      titled("cardinal")(s);
      attach(s, "V1", "vd", VAULDERIE, { controller: "Alice" });
      must(s, "V1").attached.at(-1)!.tags.push(VAULDERIE);
    });
    pick(engine, PLAY);
    drive(engine, over(state));
    expect(must(state, "V1").attached.filter((p) => p.card.name === VAULDERIE)).toHaveLength(2);
  });

  it("burning it breaks a Sabbat vampire's attempt for good, and the action goes on", () => {
    const { state, engine } = attempted({}, [], inPlay());
    expect(having(engine, VAULDERIE)).toEqual([BURN]);
    pick(engine, BURN);
    drive(engine, () => events(state, "BlockFailed").length > 0);
    expect(must(state, "V1").attached.some((p) => p.card.name === VAULDERIE)).toBe(false);
    expect((seat(state, "Alice").ashHeap ?? []).map((c) => c.name)).toContain(VAULDERIE);
    drive(engine, () => engine.decision()?.seat === "Bob" && offered(engine, "block:"));
    expect(having(engine, "block:")).toEqual(["block:W"]);
    drive(engine, over(state));
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("NEGATIVE: not against an ally, or a vampire of another sect", () => {
    const ally = attempted({}, [], inPlay((s) => void seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2))), "bleed:V1", "AL");
    expect(having(ally.engine, VAULDERIE)).toEqual([]);
    const camarilla = attempted({}, [], inPlay((s) => void (must(s, "M").sect = "camarilla")));
    expect(having(camarilla.engine, VAULDERIE)).toEqual([]);
  });

  it("NEGATIVE: not on another minion's action, without an attempt, or by the blocker", () => {
    const v2 = attempted({}, [], inPlay((s) => void seat(s, "Alice").minions.push(makeMinion("V2", "Alice"))), "bleed:V2");
    expect(having(v2.engine, VAULDERIE)).toEqual([]);
    const open = acting({}, [], inPlay());
    expect(seenByAlice(open.state, open.engine).filter((i) => i.includes(VAULDERIE))).toEqual([]);
    const { state, engine } = attempted({}, [], inPlay());
    const bobs: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob") bobs.push(...ids(engine));
      return over(state)();
    });
    expect(bobs.length).toBeGreaterThan(0);
    expect(bobs.filter((i) => i.includes(VAULDERIE))).toEqual([]);
  });

  it("the card's controller burns it, even on a vampire that another Methuselah controls (p. 16)", () => {
    const { state, engine } = acting({}, [], (s) => {
      attach(s, "V1", "vd", VAULDERIE, { controller: "Carol" });
      must(s, "M").sect = "sabbat";
    });
    const asked = new Set<string>();
    drive(engine, () => {
      if (offered(engine, BURN)) asked.add(engine.decision()!.seat);
      return over(state)();
    }, ["block:M"]);
    expect([...asked]).toEqual(["Carol"]);
  });
});
