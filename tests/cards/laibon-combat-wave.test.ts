/**
 * Bundle K, wave K5: combat (docs/laibon-design.md §2, §8): Elephant Guardian
 * (100626), Kerrie (101039), Disguised Weapon (100555), Improvised
 * Flamethrower (100964), Riposte (101637), The Death of My Conscience
 * (100507), and Rowan Ring (101655).
 *
 * In every fight, Alice's V1 is the acting minion and Bob's M blocked it. Both
 * have capacity 8, 7 blood, and strength 1. A fight starts at close range.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameState, MinionState, VtesEngine } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, ids, intoCombat, must, offered, pick, seat,
  stock, strikeTime, taken,
} from "./block-combat.ts";

const GUARDIAN = "Elephant Guardian";
const KERRIE = "Kerrie";
const DISGUISED = "Disguised Weapon";
const FLAME = "Improvised Flamethrower";
const RIPOSTE = "Riposte";
const CONSCIENCE = "The Death of My Conscience";
const RING = "Rowan Ring";
const GUN = ".44 Magnum";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const set = (id: string, over: Partial<MinionState>): Tweak => (s) => void Object.assign(must(s, id), over);
const on = (minion: string, id: string, name: string): Tweak => (s) => void attach(s, minion, id, name);
const hand = (who: string, ...names: string[]): Tweak => (s) => give(s, who, ...names);
const starting = (options: string[], prefix: string): string[] => options.filter((x) => x.startsWith(prefix));
const settled = (state: GameState) => (): boolean => state.frames.every((f) => f.kind === "turn");
const has = (state: GameState, minion: string, card: string): boolean =>
  must(state, minion).attached.some((p) => p.card.id === card);
const heap = (state: GameState, who: string): string[] => (seat(state, who).ashHeap ?? []).map((c) => c.name);
const inTorpor = (state: GameState, id: string): boolean => must(state, id).inTorpor;
const botPicks = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat)) as string;
};

/** The fight, at `who`'s choice of a strike, at `range`. */
function facing(range: "close" | "long", who: string, ...tweaks: Tweak[]): { state: GameState; engine: VtesEngine } {
  const { state, engine } = intoCombat(all(...tweaks));
  drive(engine, strikeTime(engine, "Alice"));
  combat(state)!.range = range;
  if (who === "Bob") drive(engine, strikeTime(engine, "Bob"));
  return { state, engine };
}

// ---------------------------------------------------------------------------

describe(GUARDIAN, () => {
  it("the acting minion takes 2 damage at close range, on top of the strike", () => {
    const { state, engine } = facing("close", "Alice", on("M", "G", GUARDIAN));
    drive(engine, combatOver(state));
    expect(taken(state, "V1").sort()).toEqual([[1, false], [2, false]]);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("nothing at long range", () => {
    const { state, engine } = facing("long", "Alice", on("M", "G", GUARDIAN));
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([]);
  });

  it("nothing for the acting minion's own Guardian: the opposing minion isn't acting", () => {
    const { state, engine } = facing("close", "Alice", on("V1", "G", GUARDIAN));
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("each round, and a dodge doesn't stop it", () => {
    const { state, engine } = facing("close", "Alice", on("M", "G", GUARDIAN), hand("Alice", "Dodge"));
    combat(state)!.presses.acting = 1;
    pick(engine, "play:Dodge");
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(taken(state, "V1")).toEqual([[2, false]]);
    drive(engine, combatOver(state));
    expect(taken(state, "V1").filter(([n]) => n === 2)).toHaveLength(2);
  });

  it("combat ends stops it", () => {
    const { state, engine } = facing(
      "close", "Alice", on("M", "G", GUARDIAN), set("V1", { disciplines: { pre: "basic" } }), hand("Alice", "Majesty"),
    );
    pick(engine, "play:Majesty");
    drive(engine, combatOver(state));
    expect(taken(state, "V1")).toEqual([]);
  });

  const employing = (...tweaks: Tweak[]) => board(all(set("V1", { sect: "laibon" }), hand("Alice", GUARDIAN), ...tweaks));

  it("a ready Laibon employs it for 1 blood, with 3 life", () => {
    const { state, engine } = employing();
    pick(engine, `play:${GUARDIAN}:basic:V1`);
    drive(engine, settled(state));
    const g = must(state, "V1").attached.find((p) => p.card.name === GUARDIAN)!;
    expect(g.life).toBe(3);
    expect(blood(state, "V1")).toBe(6);
    expect(g.tags).toContain("animal");
    expect(g.tags).not.toContain("ghoul");
    expect(g.tags).not.toContain("mortal");
    // What says that this minion has one.
    expect(g.tags).toContain(GUARDIAN);
  });

  it("isn't for a minion who has one, or for another sect", () => {
    expect(offered(employing().engine, `play:${GUARDIAN}`)).toBe(true);
    const second = employing((s) => void attach(s, "V1", "G", GUARDIAN, { tags: ["retainer", "animal", GUARDIAN], life: 3 }));
    expect(offered(second.engine, `play:${GUARDIAN}`)).toBe(false);
    expect(offered(employing(set("V1", { sect: "camarilla" })).engine, `play:${GUARDIAN}`)).toBe(false);
  });

  it("a minion who has one can't steal another", () => {
    const steal = (...tweaks: Tweak[]): boolean =>
      offered(
        board(all(
          set("V1", { disciplines: { dom: "superior" } }), hand("Alice", "Far Mastery"), on("M", "G2", GUARDIAN), ...tweaks,
        )).engine,
        "play:Far Mastery:basic:V1:G2",
      );
    expect(steal()).toBe(true);
    expect(steal(on("V1", "G", GUARDIAN))).toBe(false);
    // The same by a vampire's own action (Virgil).
    const virgil = (...tweaks: Tweak[]): boolean =>
      ids(board(all((s) => asVampire(s, "V1", "Virgil (G2)"), on("M", "G2", GUARDIAN), ...tweaks)).engine).some((x) =>
        x.endsWith(":retainer:G2"),
      );
    expect(virgil()).toBe(true);
    expect(virgil(on("V1", "G", GUARDIAN))).toBe(false);
  });

  it("another can't be moved to a minion who has one", () => {
    const moves = (...tweaks: Tweak[]): string[] => {
      const { engine } = board(all(
        (s) => {
          seat(s, "Alice").minions.push(makeMinion("V8", "Alice"), makeMinion("V9", "Alice"));
          asVampire(s, "V1", "Luciano Carvalho (G7)");
        },
        on("V1", "G", GUARDIAN), ...tweaks,
      ));
      drive(engine, () => ids(engine).some((x) => x.includes(":discardPhaseChoice:")), ["end"]);
      return ids(engine).filter((x) => x.includes(":discardPhaseChoice:G:")).map((x) => x.slice(x.lastIndexOf(":") + 1));
    };
    expect(moves()).toEqual(["V8", "V9"]);
    expect(moves(on("V9", "G2", GUARDIAN))).toEqual(["V8"]);
  });

  it("another can't be put into play from the hand by a card, on a minion who has one", () => {
    const packed = (...tweaks: Tweak[]): boolean => {
      const { engine } = intoCombat(all(
        set("V1", { sect: "laibon", disciplines: { ani: "basic" } }), hand("Alice", "Pack Alpha", GUARDIAN), ...tweaks,
      ));
      drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.beforeRange");
      return offered(engine, "play:Pack Alpha:basic");
    };
    expect(packed()).toBe(true);
    expect(packed(on("V1", "G", GUARDIAN))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe(KERRIE, () => {
  const STRIKE = `ability:${KERRIE}:K:strike`;
  const THROW = `${STRIKE}:alternate`;
  const armed = on("V1", "K", KERRIE);
  const down = (state: GameState): string[] => (must(state, "V1").turnedDown ?? []).map((p) => p.card.id);

  it("strikes for strength+1, and stays", () => {
    const { state, engine } = facing("close", "Alice", armed);
    expect(starting(ids(engine), STRIKE)).toEqual([STRIKE, THROW]);
    pick(engine, STRIKE);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(events(state, "CardTurnedDown")).toEqual([]);
  });

  it("the ranged strike is strength damage at long range, and the other doesn't reach", () => {
    const thrown = facing("long", "Alice", armed);
    pick(thrown.engine, THROW);
    drive(thrown.engine, combatOver(thrown.state));
    expect(taken(thrown.state, "M")).toEqual([[1, false]]);
    const swung = facing("long", "Alice", armed);
    runStrike(swung.engine, STRIKE);
    drive(swung.engine, combatOver(swung.state));
    expect(taken(swung.state, "M")).toEqual([]);
  });

  /** The option with exactly this id: `STRIKE` is a prefix of `THROW`. */
  const runStrike = (engine: VtesEngine, id: string): void => {
    expect(ids(engine)).toContain(id);
    pick(engine, id);
  };

  it("turns face down after the strike resolves, and comes back at the end of the action", () => {
    const { state, engine } = facing("close", "Alice", armed);
    combat(state)!.presses.acting = 1;
    pick(engine, THROW);
    // Chosen, not resolved.
    expect(has(state, "V1", "K")).toBe(true);
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(has(state, "V1", "K")).toBe(false);
    expect(down(state)).toEqual(["K"]);
    const log = state.eventLog.map((e) => e.type);
    expect(log.indexOf("CardTurnedDown")).toBeGreaterThan(log.lastIndexOf("DamageInflicted"));
    drive(engine, strikeTime(engine, "Alice"));
    expect(offered(engine, `ability:${KERRIE}`)).toBe(false);
    drive(engine, combatOver(state));
    drive(engine, settled(state));
    expect(has(state, "V1", "K")).toBe(true);
    expect(must(state, "V1").turnedDown).toBeUndefined();
  });

  it("turns face down when the strike is dodged, but not when combat ends first", () => {
    const dodged = facing("close", "Alice", armed, hand("Bob", "Dodge"));
    pick(dodged.engine, THROW);
    drive(dodged.engine, combatOver(dodged.state), ["play:Dodge"]);
    expect(taken(dodged.state, "M")).toEqual([]);
    expect(events(dodged.state, "CardTurnedDown")).toHaveLength(1);
    const ended = facing("close", "Alice", armed, set("M", { disciplines: { pre: "basic" } }), hand("Bob", "Majesty"));
    pick(ended.engine, THROW);
    drive(ended.engine, combatOver(ended.state), ["play:Majesty"]);
    expect(events(ended.state, "CardTurnedDown")).toEqual([]);
    expect(has(ended.state, "V1", "K")).toBe(true);
  });

  it("comes back to a bearer in torpor", () => {
    const { state, engine } = facing("close", "Alice", armed, set("V1", { blood: 1 }), set("M", { strength: 2 }));
    pick(engine, THROW);
    drive(engine, combatOver(state));
    expect(events(state, "CardTurnedDown")).toHaveLength(1);
    drive(engine, settled(state));
    expect(inTorpor(state, "V1")).toBe(true);
    expect(has(state, "V1", "K")).toBe(true);
  });

  it("burns with a bearer who is burned while it's face down", () => {
    const { state, engine } = facing("close", "Alice", armed);
    combat(state)!.presses.acting = 1;
    pick(engine, THROW);
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(down(state)).toEqual(["K"]);
    engine.burnMinion("V1");
    drive(engine, settled(state));
    expect(heap(state, "Alice")).toContain(KERRIE);
  });

  it("stays in play until the strike's damage is handled", () => {
    const { state, engine } = facing(
      "close", "Alice", armed, set("M", { disciplines: { for: "superior" } }), hand("Bob", "Soak"),
    );
    pick(engine, THROW);
    drive(engine, can(engine, "play:Soak"));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(has(state, "V1", "K")).toBe(true);
    drive(engine, combatOver(state));
    expect(events(state, "CardTurnedDown")).toHaveLength(1);
  });

  it("comes back with the end of a combat that has no action (Hedonism's)", () => {
    const { state, engine } = board(all(
      (s) => void seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { for: "basic" }, capacity: 8, blood: 7 })),
      on("V2", "K", KERRIE), hand("Alice", "Hedonism"),
    ));
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["play:Hedonism", "block:M"]);
    expect(state.frames.some((f) => f.kind === "action")).toBe(false);
    expect(combat(state)!.acting).toBe("V2");
    drive(engine, strikeTime(engine, "Alice"));
    combat(state)!.presses.acting = 1;
    pick(engine, THROW);
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(has(state, "V2", "K")).toBe(false);
    drive(engine, combatOver(state));
    expect(has(state, "V2", "K")).toBe(true);
  });

  /** The second round, with Kerrie out of play. */
  const thrown = (...tweaks: Tweak[]) => {
    const fight = facing("close", "Alice", armed, ...tweaks);
    combat(fight.state)!.presses.acting = 1;
    pick(fight.engine, THROW);
    drive(fight.engine, () => combat(fight.state)?.round === 2, ["press:continue"]);
    expect(down(fight.state)).toEqual(["K"]);
    return fight;
  };

  it("burns when its bearer is removed from the game", () => {
    const { state, engine } = thrown();
    engine.removeMinionFromGame("V1");
    expect(heap(state, "Alice")).toContain(KERRIE);
  });

  it("comes back to a bearer that has become contested, or gone to the uncontrolled region", () => {
    const contested = thrown();
    contested.engine.emit({ type: "ContestBegan", seat: "Alice", cardId: "V1", name: "V1", minion: "V1" });
    const held = seat(contested.state, "Alice").contested!.find((c) => c.minion?.id === "V1")!.minion!;
    drive(contested.engine, settled(contested.state));
    const banished = thrown();
    banished.engine.emit({ type: "MovedToUncontrolled", seat: "Alice", minion: "V1" });
    const away = seat(banished.state, "Alice").uncontrolled.find((u) => u.card.id === "V1")!.card;
    drive(banished.engine, settled(banished.state));
    for (const [state, m] of [[contested.state, held], [banished.state, away]] as const) {
      expect(m.attached.map((p) => p.card.id)).toEqual(["K"]);
      expect(m.turnedDown).toBeUndefined();
      // A minion that isn't in play is face down, so the log doesn't name it.
      expect(events(state, "CardTurnedUp")).toEqual([{ type: "CardTurnedUp", cardId: "K", name: KERRIE, minion: null }]);
    }
  });

  it("comes back under whoever controls its bearer by then", () => {
    const { state, engine } = thrown((s) => void (must(s, "V1").attached.find((p) => p.card.id === "K")!.controller = "Alice"));
    engine.changeMinionControl("V1", "Carol");
    drive(engine, settled(state));
    expect(must(state, "V1").controller).toBe("Carol");
    expect(must(state, "V1").attached.find((p) => p.card.id === "K")!.controller).toBe("Carol");
  });

  it("a maneuver says that its bearer can strike at long range, unless they can't use it", () => {
    const reach = (...tweaks: Tweak[]) => {
      const { state, engine } = intoCombat(all(...tweaks));
      combat(state)!.maneuverCredits.acting = 1;
      drive(engine, () => offered(engine, "maneuver:credit"));
      const read = () => {
        const o = engine.decision()!.options.find((x) => x.kind === "useManeuver");
        return o?.kind === "useManeuver" ? [o.rangedStrikeAvailable, o.opposingRangedStrikeAvailable] : undefined;
      };
      const free = read();
      combat(state)!.restrict.acting.equipment = true;
      combat(state)!.restrict.opposing.equipment = true;
      return [free, read()];
    };
    expect(reach()).toEqual([[false, false], [false, false]]);
    expect(reach(armed)).toEqual([[true, false], [false, false]]);
    expect(reach(on("M", "K", KERRIE))).toEqual([[false, true], [false, false]]);
  });

  it("either strike is a melee weapon strike for a card that improves one", () => {
    const { state, engine } = facing("close", "Alice", armed, hand("Alice", "Lucky Blow"));
    const plays = starting(ids(engine), "play:Lucky Blow");
    expect(plays).toHaveLength(3);
    pick(engine, plays.find((x) => x.includes(":alternate:"))!);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
    expect(events(state, "CardTurnedDown")).toHaveLength(1);
  });

  it("only its ranged strike is a ranged weapon strike", () => {
    const { engine } = facing("close", "Alice", armed, set("V1", { disciplines: { cel: "superior" } }), hand("Alice", "Projectile"));
    const plays = starting(ids(engine), "play:Projectile").filter((x) => x.includes(":K:"));
    expect(plays.length).toBeGreaterThan(0);
    expect(plays.every((x) => x.includes(":alternate:"))).toBe(true);
  });

  it("requires a Laibon, and costs 1 pool", () => {
    const equip = (sect: "laibon" | "camarilla") => board(all(set("V1", { sect }), hand("Alice", KERRIE)));
    expect(offered(equip("camarilla").engine, `play:${KERRIE}`)).toBe(false);
    const { state, engine } = equip("laibon");
    pick(engine, `play:${KERRIE}:basic:V1`);
    drive(engine, settled(state));
    expect(seat(state, "Alice").pool).toBe(9);
    expect(must(state, "V1").attached.some((p) => p.card.name === KERRIE)).toBe(true);
  });

  it("a bot throws it only where it has to", () => {
    const close = facing("close", "Alice", armed, set("M", { blood: 6 }));
    expect(botPicks(close.state, close.engine)).not.toBe(THROW);
    const long = facing("long", "Alice", armed);
    expect(botPicks(long.state, long.engine)).toBe(THROW);
  });
});

// ---------------------------------------------------------------------------

describe(DISGUISED, () => {
  const PLAY = `play:${DISGUISED}`;
  const obf = (level: "basic" | "superior"): Tweak => set("V1", { disciplines: { obf: level } });

  it("[obf] equips a weapon from the hand before range, for its cost, and only then", () => {
    const { state, engine } = intoCombat(all(obf("basic"), hand("Alice", DISGUISED, GUN)));
    drive(engine, can(engine, PLAY));
    expect(engine.decision()!.window).toBe("combat.beforeRange");
    pick(engine, PLAY);
    drive(engine, strikeTime(engine, "Alice"));
    expect(seat(state, "Alice").pool).toBe(8);
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([GUN]);
    expect(offered(engine, `ability:${GUN}`)).toBe(true);
    const late = facing("close", "Alice", obf("basic"), hand("Alice", DISGUISED, GUN));
    expect(offered(late.engine, PLAY)).toBe(false);
  });

  it("[OBF] also when choosing a strike: the vampire still chooses, and can use the weapon", () => {
    const early = intoCombat(all(obf("superior"), hand("Alice", DISGUISED, GUN)));
    drive(early.engine, can(early.engine, `${PLAY}:superior`));
    expect(early.engine.decision()!.window).toBe("combat.beforeRange");
    const { state, engine } = facing("close", "Alice", obf("superior"), hand("Alice", DISGUISED, GUN));
    pick(engine, `${PLAY}:superior`);
    drive(engine, strikeTime(engine, "Alice"));
    expect(combat(state)!.strikes.acting).toBeNull();
    expect(ids(engine)).toContain("strike:hand");
    pick(engine, `ability:${GUN}`);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("[OBF] isn't a strike, so \"only hand strikes\" doesn't stop it", () => {
    const { state, engine } = facing("close", "Alice", obf("superior"), hand("Alice", DISGUISED, GUN));
    combat(state)!.handStrikesOnly = true;
    expect(offered(engine, PLAY)).toBe(true);
  });

  it("needs a weapon in hand that this vampire can equip and pay for", () => {
    const with_ = (...tweaks: Tweak[]): boolean =>
      offered(facing("close", "Alice", obf("superior"), ...tweaks).engine, PLAY);
    expect(with_(hand("Alice", DISGUISED, GUN))).toBe(true);
    expect(with_(hand("Alice", DISGUISED))).toBe(false);
    expect(with_(hand("Alice", DISGUISED, "Leather Jacket"))).toBe(false);
    expect(with_(hand("Alice", DISGUISED, KERRIE))).toBe(false);
    expect(with_(hand("Alice", DISGUISED, KERRIE), set("V1", { sect: "laibon" }))).toBe(true);
    expect(with_(hand("Alice", DISGUISED, GUN), (s) => void (seat(s, "Alice").pool = 1))).toBe(false);
  });

  it("[OBF] contesting the weapon that the other minion has chosen stops their strike, and neither is usable", () => {
    const { state, engine } = facing(
      "close", "Alice", on("V1", "R", RING), set("M", { disciplines: { obf: "superior" } }), hand("Bob", DISGUISED, RING),
    );
    pick(engine, `ability:${RING}:R:strike`);
    drive(engine, can(engine, `${PLAY}:superior`));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, `${PLAY}:superior`);
    drive(engine, strikeTime(engine, "Bob"));
    expect(offered(engine, `ability:${RING}`)).toBe(false);
    expect(must(state, "V1").attached.some((p) => p.card.name === RING)).toBe(false);
    drive(engine, combatOver(state));
    expect(inTorpor(state, "M")).toBe(false);
    expect(taken(state, "M")).toEqual([]);
  });

  it("nobody else learns of the weapon before the card is played", () => {
    const { state, engine } = facing("close", "Alice", obf("superior"), hand("Alice", DISGUISED, GUN));
    const sent = (v: string): string => JSON.stringify(new AliasBook().state(redactFor(state, v), v)) + JSON.stringify(viewFor(state, v));
    expect(offered(engine, PLAY)).toBe(true);
    for (const v of ["Bob", "Carol"]) expect(sent(v)).not.toContain(GUN);
    pick(engine, PLAY);
    drive(engine, strikeTime(engine, "Alice"));
    for (const v of ["Bob", "Carol"]) expect(sent(v)).toContain(GUN);
  });

  it("[obf] takes only a weapon, and requires Obfuscate", () => {
    const early = (...tweaks: Tweak[]): boolean => {
      const { engine } = intoCombat(all(...tweaks));
      drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.beforeRange");
      return offered(engine, PLAY);
    };
    expect(early(obf("basic"), hand("Alice", DISGUISED, GUN))).toBe(true);
    expect(early(obf("basic"), hand("Alice", DISGUISED, "Leather Jacket"))).toBe(false);
    expect(early(hand("Alice", DISGUISED, GUN))).toBe(false);
  });

  it("names its weapon to everybody as it's played, and nothing else in the hand; so does Concealed Weapon", () => {
    for (const card of [DISGUISED, "Concealed Weapon"]) {
      const { state, engine } = intoCombat(all(obf("basic"), hand("Alice", card, GUN, "Leather Jacket")));
      drive(engine, can(engine, `play:${card}`));
      const seen = (v: string) => {
        const wire = new AliasBook().state(redactFor(state, v), v);
        return { all: JSON.stringify([wire, viewFor(state, v)]), hand: JSON.stringify(wire.seats.find((s) => s.id === "Alice")!.hand) };
      };
      for (const v of ["Bob", "Carol"]) expect(seen(v).all, card).not.toContain(GUN);
      pick(engine, `play:${card}`);
      // Still as played: the weapon is in the hand.
      expect(state.frames.at(-1)?.kind).toBe("cardPlay");
      expect(seat(state, "Alice").hand.map((c) => c.name)).toContain(GUN);
      expect(events(state, "CardPlayed").at(-1)).toMatchObject({ name: card, playsCard: GUN });
      for (const v of ["Bob", "Carol"]) {
        expect(seen(v).all, card).toContain(GUN);
        expect(seen(v).all, card).not.toContain("Leather Jacket");
        // Named, not shown.
        expect(seen(v).hand, card).not.toContain(GUN);
      }
    }
  });

  it("a bot arms itself at long range, where its hands don't reach", () => {
    const { state, engine } = facing("long", "Alice", obf("superior"), hand("Alice", DISGUISED, GUN));
    stock(state, "Alice", 5);
    expect(botPicks(state, engine)).toMatch(new RegExp(`^${PLAY}`));
  });
});

// ---------------------------------------------------------------------------

describe(FLAME, () => {
  const STRIKE = `ability:${FLAME}:F:strike`;
  const SHOOT = `ability:${GUN}:GUN:strike`;
  const held = on("M", "F", FLAME);
  const shooter = on("V1", "GUN", GUN);
  const shot = (range: "close" | "long", ...tweaks: Tweak[]) => {
    const fight = facing(range, "Alice", held, shooter, ...tweaks);
    pick(fight.engine, SHOOT);
    return fight;
  };

  it("strikes for 2R aggravated, once each combat for each copy", () => {
    const { state, engine } = facing("long", "Alice", on("V1", "F", FLAME), on("V1", "F2", FLAME));
    combat(state)!.presses.acting = 1;
    pick(engine, STRIKE);
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[2, true]]);
    const cf = combat(state)!;
    expect(cf.usedThisCombat).toContain("F");
    expect(cf.usedThisCombat).not.toContain("F2");
  });

  it("isn't offered again in the same combat", () => {
    const { state, engine } = facing("close", "Alice", on("V1", "F", FLAME), on("V1", "F2", FLAME));
    combat(state)!.usedThisCombat.push("F");
    expect(starting(ids(engine), `ability:${FLAME}`)).toEqual([`ability:${FLAME}:F2:strike`]);
  });

  it("goes off when the opposing minion damages the bearer at long range", () => {
    const { state, engine } = shot("long");
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, true]]);
    expect(has(state, "M", "F")).toBe(false);
    expect(heap(state, "Bob")).toContain(FLAME);
  });

  it("burns before the damage can be prevented, and goes off all the same", () => {
    const { state, engine } = shot("long", set("M", { disciplines: { for: "superior" } }), hand("Bob", "Soak"));
    drive(engine, can(engine, "play:Soak"));
    expect(has(state, "M", "F")).toBe(false);
    expect(combat(state)!.pendingDamage.map((d) => [d.amount, d.aggravated === true, d.source])).toEqual([
      [2, false, "V1"],
      [2, true, null],
    ]);
  });

  it("goes off when the damage is ignored", () => {
    const { state, engine } = shot("long");
    must(state, "M").attached.push({
      card: { id: "I", name: "Leather Jacket" }, locked: false, usedThisPhase: false,
      statics: { immuneToDamageFrom: ["weapon"] }, tags: [],
    });
    drive(engine, combatOver(state));
    expect(events(state, "DamageImmune")).toHaveLength(1);
    expect(taken(state, "M")).toEqual([[2, true]]);
    expect(has(state, "M", "F")).toBe(false);
  });

  it("each copy goes off once", () => {
    const { state, engine } = shot("long", on("M", "F2", FLAME));
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, true], [2, true]]);
  });

  it("not at close range, and not when the shot is dodged", () => {
    const close = shot("close");
    drive(close.engine, combatOver(close.state));
    expect(taken(close.state, "M")).toEqual([[2, false]]);
    expect(has(close.state, "M", "F")).toBe(true);
    const dodged = shot("long", hand("Bob", "Dodge"));
    drive(dodged.engine, combatOver(dodged.state), ["play:Dodge"]);
    expect(taken(dodged.state, "M")).toEqual([]);
    expect(has(dodged.state, "M", "F")).toBe(true);
  });

  it("not for a retainer's damage", () => {
    const { state, engine } = facing("long", "Alice", held, (s) => {
      attach(s, "V1", "R", "Raven Spy", { life: 1, statics: { combatRoundDamage: { amount: 1, ranged: true } }, tags: ["retainer"] });
    });
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
    expect(has(state, "M", "F")).toBe(true);
  });

  it("goes off when an effect prevents all the damage", () => {
    const { state, engine } = facing("long", "Alice", held, shooter);
    combat(state)!.preventAllFrom.acting = true;
    pick(engine, SHOOT);
    drive(engine, combatOver(state));
    expect(events(state, "DamagePrevented").map((e) => e.amount)).toEqual([2]);
    expect(has(state, "M", "F")).toBe(false);
    // Only the 2 aggravated: torpor, and 1 blood to escape burning.
    expect(taken(state, "M")).toEqual([[2, true]]);
    expect(blood(state, "M")).toBe(6);
    expect(inTorpor(state, "M")).toBe(true);
  });

  it("goes off when its bearer can't use equipment: it's a drawback", () => {
    const { state, engine } = facing("long", "Alice", held, shooter);
    combat(state)!.restrict.opposing.equipment = true;
    pick(engine, SHOOT);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[2, false], [2, true]]);
    expect(has(state, "M", "F")).toBe(false);
  });

  it("not for environmental damage, or for another minion's", () => {
    const crows = intoCombat(all(held, set("V1", { disciplines: { ani: "basic" } }), hand("Alice", "Carrion Crows")));
    drive(crows.engine, can(crows.engine, "play:Carrion Crows"));
    pick(crows.engine, "play:Carrion Crows");
    drive(crows.engine, strikeTime(crows.engine, "Alice"));
    combat(crows.state)!.range = "long";
    drive(crows.engine, combatOver(crows.state));
    expect(taken(crows.state, "M")).toEqual([[1, false]]);
    expect(has(crows.state, "M", "F")).toBe(true);
    const ALEJANDRO = "Alejandro Aguirre (G3)";
    const aside = intoCombat(all(held, (s) => asVampire(s, "N", ALEJANDRO)));
    combat(aside.state)!.range = "long";
    drive(aside.engine, can(aside.engine, `ability:${ALEJANDRO}`));
    pick(aside.engine, `ability:${ALEJANDRO}`);
    drive(aside.engine, () => taken(aside.state, "M").length > 0);
    expect(taken(aside.state, "M")).toEqual([[1, false]]);
    expect(has(aside.state, "M", "F")).toBe(true);
  });

  it("costs 2 pool", () => {
    const equipping = (pool: number) => board(all(hand("Alice", FLAME), (s) => void (seat(s, "Alice").pool = pool)));
    const { state, engine } = equipping(10);
    pick(engine, `play:${FLAME}`);
    drive(engine, settled(state));
    expect(seat(state, "Alice").pool).toBe(8);
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([FLAME]);
    expect(offered(equipping(1).engine, `play:${FLAME}`)).toBe(false);
  });

  it("is a weapon for a card that asks for one, but not a gun", () => {
    const { engine } = facing("close", "Alice", set("V1", { disciplines: { obf: "superior" } }), hand("Alice", DISGUISED, FLAME));
    expect(offered(engine, `play:${DISGUISED}`)).toBe(true);
    const loads = (weapon: string): boolean => {
      const { state, engine: e } = intoCombat(all(on("V1", "W1", weapon), hand("Alice", "Manstopper Rounds")));
      let ever = false;
      drive(e, () => {
        ever ||= offered(e, "play:Manstopper Rounds");
        return combat(state) === undefined;
      }, [`ability:${weapon}`]);
      expect(taken(state, "M")[0]).toEqual([2, weapon === FLAME]);
      return ever;
    };
    expect(loads(GUN)).toBe(true);
    expect(loads(FLAME)).toBe(false);
  });

  it("a bot keeps out of long range against Kerrie or another Flamethrower, by a maneuver or by setting the range", () => {
    const at = (...tweaks: Tweak[]): string => {
      const { state, engine } = intoCombat(all(on("V1", "F", FLAME), ...tweaks));
      combat(state)!.maneuverCredits.acting = 1;
      drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.range");
      return botPicks(state, engine);
    };
    expect(at(on("M", "K", KERRIE))).toBe("pass");
    expect(at(on("M", "F2", FLAME))).toBe("pass");
    const sets = (...tweaks: Tweak[]): string => {
      const { state, engine } = intoCombat(all(on("V1", "F", FLAME), (s) => asVampire(s, "V1", "Cailean (G2)"), ...tweaks));
      drive(engine, can(engine, "ability:Cailean (G2)"));
      return botPicks(state, engine);
    };
    expect(sets()).toContain("long");
    expect(sets(on("M", "K", KERRIE))).not.toContain("long");
  });

  it("a bot keeps out of long range against a gun, and goes there without one", () => {
    const at = (...tweaks: Tweak[]): string => {
      const { state, engine } = intoCombat(all(on("V1", "F", FLAME), ...tweaks));
      combat(state)!.maneuverCredits.acting = 1;
      drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.range");
      return botPicks(state, engine);
    };
    expect(at()).toMatch(/^maneuver/);
    expect(at(on("M", "GUN", GUN))).toBe("pass");
  });
});

// ---------------------------------------------------------------------------

describe(RIPOSTE, () => {
  const PLAY = `play:${RIPOSTE}`;
  const cel = (level: "basic" | "superior"): Tweak => all(set("V1", { disciplines: { cel: level } }), hand("Alice", RIPOSTE));
  /** The second round, at Alice's strike. */
  const second = (range: "close" | "long", ...tweaks: Tweak[]) => {
    const fight = facing("close", "Alice", ...tweaks);
    combat(fight.state)!.presses.acting = 1;
    drive(fight.engine, () => combat(fight.state)?.round === 2, ["press:continue"]);
    drive(fight.engine, strikeTime(fight.engine, "Alice"));
    combat(fight.state)!.range = range;
    return fight;
  };

  it("isn't usable on the first round", () => {
    expect(offered(facing("close", "Alice", cel("superior")).engine, PLAY)).toBe(false);
  });

  for (const [level, damage] of [["basic", 1], ["superior", 2]] as const) {
    it(`[${level}] ends combat, then ${damage} damage that can't be prevented`, () => {
      const { state, engine } = second("close", cel(level), set("M", { disciplines: { for: "superior" } }), hand("Bob", "Soak"));
      const before = blood(state, "M");
      const own = blood(state, "V1");
      pick(engine, `${PLAY}:${level}`);
      drive(engine, combatOver(state));
      drive(engine, settled(state));
      expect(blood(state, "M")).toBe(before - damage);
      // 1 blood for the card, and nothing from Bob's strike.
      expect(blood(state, "V1")).toBe(own - 1);
    });
  }

  it("does no damage at long range, or when it's dodged", () => {
    const long = second("long", cel("superior"));
    const before = blood(long.state, "M");
    pick(long.engine, `${PLAY}:superior`);
    drive(long.engine, settled(long.state));
    expect(blood(long.state, "M")).toBe(before);
    const dodged = second("close", cel("superior"), set("M", { disciplines: {} }));
    give(dodged.state, "Bob", "Dodge");
    const had = blood(dodged.state, "M");
    pick(dodged.engine, `${PLAY}:superior`);
    drive(dodged.engine, settled(dodged.state), ["play:Dodge"]);
    expect(heap(dodged.state, "Bob")).toContain("Dodge");
    expect(blood(dodged.state, "M")).toBe(had);
  });

  it("[cel] close range only, and it requires Celerity", () => {
    const { state, engine } = second("long", cel("basic"));
    const before = blood(state, "M");
    pick(engine, `${PLAY}:basic`);
    drive(engine, settled(state));
    expect(blood(state, "M")).toBe(before);
    expect(offered(second("close", hand("Alice", RIPOSTE)).engine, PLAY)).toBe(false);
  });

  /** M's blood lost to a strike card played with an aim in round 2, and what
   *  was asked after it. */
  const aimed = (range: "close" | "long", card: string, aim: string, reply: string | null, ...tweaks: Tweak[]) => {
    const fight = second(range, hand("Alice", card, aim), ...tweaks);
    const { state, engine } = fight;
    if (reply) give(state, "Bob", reply);
    const before = blood(state, "M");
    pick(engine, `play:${aim}`);
    drive(engine, strikeTime(engine, "Alice"));
    // The superior version, for a vampire who has it.
    const plays = starting(ids(engine), `play:${card}`);
    pick(engine, plays.find((x) => x.includes(":superior:")) ?? plays[0]!);
    const asked: string[] = [];
    drive(engine, () => {
      asked.push(...starting(ids(engine), `choice:${aim}`));
      return settled(state)();
    }, [...(reply ? [`play:${reply}`] : []), `choice:${aim}`]);
    if (reply) expect(heap(state, "Bob")).toContain(reply);
    return { state, lost: before - blood(state, "M"), asked: [...new Set(asked)] };
  };
  const swift = set("V1", { disciplines: { cel: "superior" } });

  it("an aim adds its damage, though it's done after combat [ANK 20170111]", () => {
    expect(aimed("close", RIPOSTE, "Target Vitals", null, swift).lost).toBe(4);
    expect(aimed("close", RIPOSTE, "Target Vitals", null, set("V1", { disciplines: { cel: "basic" } })).lost).toBe(3);
    // "The strike does +2 damage", in so many words.
    expect(aimed("close", RIPOSTE, "Target Head", null, swift).lost).toBe(4);
  });

  it("an aim adds nothing at long range or to a dodged Riposte", () => {
    for (const aim of ["Target Vitals", "Target Head"]) {
      expect(aimed("long", RIPOSTE, aim, null, swift).lost, aim).toBe(0);
      expect(aimed("close", RIPOSTE, aim, "Dodge", swift).lost, aim).toBe(0);
    }
  });

  it("Target Hand destroys a weapon once the damage is done, and not without damage", () => {
    const armed = on("M", "GUN", GUN);
    const hit = aimed("close", RIPOSTE, "Target Hand", null, swift, armed);
    expect(hit.asked).toHaveLength(1);
    expect(hit.lost).toBe(2);
    expect(has(hit.state, "M", "GUN")).toBe(false);
    for (const missed of [
      aimed("long", RIPOSTE, "Target Hand", null, swift, armed),
      aimed("close", RIPOSTE, "Target Hand", "Dodge", swift, armed),
    ]) {
      expect(missed.asked).toEqual([]);
      expect(has(missed.state, "M", "GUN")).toBe(true);
    }
  });

  it("other bonuses to a damage-dealing strike add to it too (Harry Reese)", () => {
    const harry: Tweak = (s) => asVampire(s, "V1", "Harry Reese (G3)");
    const lost = (...tweaks: Tweak[]): number => {
      const { state, engine } = second("close", cel("superior"), ...tweaks);
      const before = blood(state, "M");
      pick(engine, `${PLAY}:superior`);
      drive(engine, settled(state));
      return before - blood(state, "M");
    };
    expect(lost(set("M", { kind: "ally" }), harry)).toBe(3);
    expect(lost(set("M", { kind: "ally" }))).toBe(2);
    expect(lost(harry)).toBe(2);
  });

  it("Catatonic Fear's damage is an effect and not a strike's, so an aim adds nothing", () => {
    const scary = set("V1", { disciplines: { pre: "superior" } });
    expect(aimed("close", "Catatonic Fear", "Target Vitals", null, scary).lost).toBe(1);
    expect(aimed("close", "Catatonic Fear", "Target Head", null, scary).lost).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe(CONSCIENCE, () => {
  const PLAY = `play:${CONSCIENCE}`;
  const ASK = `choice:${CONSCIENCE}:`;
  const FUEL = ["Blur", "Deflection", "Majesty", "Conditioning", "Immortal Grapple"];
  const pot = (level: "basic" | "superior", ...cards: string[]): Tweak =>
    all(set("V1", { disciplines: { pot: level } }), hand("Alice", CONSCIENCE, ...cards), (s) => stock(s, "Alice", 12, "Zoning Board"));
  const burnOne = (engine: VtesEngine): void => {
    drive(engine, can(engine, ASK));
    pick(engine, ids(engine).find((x) => x.startsWith(ASK) && !x.endsWith(":done"))!);
  };
  /** Played, at the first question. */
  const asked = (level: "basic" | "superior", ...cards: string[]) => {
    const fight = intoCombat(pot(level, ...cards));
    drive(fight.engine, can(fight.engine, PLAY));
    expect(fight.engine.decision()!.window).toBe("combat.beforeStrikes");
    pick(fight.engine, `${PLAY}:${level}`);
    drive(fight.engine, can(fight.engine, ASK));
    return fight;
  };

  it("[pot] burns up to four cards for +1 strength each, and costs 3 blood", () => {
    const { state, engine } = asked("basic", ...FUEL);
    expect(blood(state, "V1")).toBe(4);
    for (let i = 0; i < 4; i++) burnOne(engine);
    expect(offered(engine, ASK)).toBe(false);
    expect(heap(state, "Alice")).toEqual(expect.arrayContaining(FUEL.slice(0, 4)));
    // Neither those cards nor this one is replaced yet.
    expect(seat(state, "Alice").hand.map((c) => c.name)).toEqual([FUEL[4]]);
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[5, false]]);
    expect(seat(state, "Alice").hand).toHaveLength(1);
    drive(engine, settled(state));
    expect(seat(state, "Alice").hand).toHaveLength(6);
  });

  it("[POT] +2 strength each, for the rest of the combat", () => {
    const { state, engine } = asked("superior", ...FUEL);
    combat(state)!.presses.acting = 1;
    burnOne(engine);
    pick(engine, ids(engine).find((x) => x.endsWith(":done"))!);
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[3, false], [3, false]]);
  });

  it("burns no cards, if its player wants none burned", () => {
    const { state, engine } = asked("basic", ...FUEL);
    pick(engine, ids(engine).find((x) => x.endsWith(":done"))!);
    expect(seat(state, "Alice").hand).toHaveLength(5);
    drive(engine, combatOver(state));
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("requires a vampire with capacity above 5 and 3 blood, before strikes are chosen", () => {
    const ever = (...tweaks: Tweak[]): string[] => {
      const { state, engine } = intoCombat(all(pot("superior", ...FUEL), ...tweaks));
      const windows: string[] = [];
      drive(engine, () => {
        const dp = engine.decision();
        if (dp && offered(engine, PLAY)) windows.push(dp.window);
        return combat(state) === undefined;
      });
      return [...new Set(windows)];
    };
    expect(ever()).toEqual(["combat.beforeStrikes"]);
    expect(ever(set("V1", { capacity: 6, blood: 6 }))).toEqual(["combat.beforeStrikes"]);
    expect(ever(set("V1", { capacity: 5, blood: 5 }))).toEqual([]);
    expect(ever(set("V1", { blood: 2 }))).toEqual([]);
  });

  it("[POT] four cards at most", () => {
    const { state, engine } = asked("superior", ...FUEL);
    for (let i = 0; i < 4; i++) burnOne(engine);
    expect(offered(engine, ASK)).toBe(false);
    expect(seat(state, "Alice").hand.map((c) => c.name)).toEqual([FUEL[4]]);
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[9, false]]);
  });

  it("isn't for an ally with Potence", () => {
    const ever = (...tweaks: Tweak[]): boolean => {
      const { state, engine } = intoCombat(all(pot("superior", ...FUEL), ...tweaks));
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, PLAY);
        return combat(state) === undefined;
      });
      return seen;
    };
    expect(ever()).toBe(true);
    expect(ever(set("V1", { kind: "ally" }))).toBe(false);
  });

  it("burns the cards rather than discarding them, so nothing that waits for a discard hears it", () => {
    // Powerbase: Los Angeles, used, asks when its controller discards a card
    // that requires an Anarch, and a ready Anarch is locked.
    const { state, engine } = intoCombat(all(pot("basic", "Diversion"), (s) => {
      const alice = seat(s, "Alice");
      alice.minions.push(makeMinion("V9", "Alice", { sect: "anarch", locked: true }));
      alice.permanents.push({
        card: { id: "LA", name: "Powerbase: Los Angeles" }, controller: "Alice", locked: true, usedThisPhase: false,
        statics: {}, tags: ["location"],
      });
    }));
    drive(engine, can(engine, PLAY));
    pick(engine, `${PLAY}:basic`);
    burnOne(engine);
    expect(offered(engine, "choice:Powerbase: Los Angeles")).toBe(false);
    expect(events(state, "CardDiscarded").map((e) => e.burned)).toEqual([true]);
    expect(heap(state, "Alice")).toContain("Diversion");
  });

  it("shows the burned cards to everybody, and the rest of the hand to nobody", () => {
    const { state, engine } = asked("basic", ...FUEL);
    burnOne(engine);
    const book = new AliasBook();
    for (const v of ["Bob", "Carol"]) {
      const sent = JSON.stringify([book.state(redactFor(state, v), v), viewFor(state, v)]);
      expect(sent).toContain(FUEL[0]);
      for (const kept of FUEL.slice(1)) expect(sent, kept).not.toContain(kept);
    }
  });

  it("a bot plays it to finish the opposing minion, and burns no more than that takes", () => {
    const fight = (target: number) => {
      const f = intoCombat(all(pot("superior", ...FUEL), set("M", { blood: target, capacity: 11 })));
      drive(f.engine, can(f.engine, PLAY));
      return f;
    };
    const { state, engine } = fight(4);
    expect(botPicks(state, engine)).toMatch(new RegExp(`^${PLAY}:superior`));
    pick(engine, `${PLAY}:superior`);
    let burned = 0;
    for (drive(engine, can(engine, ASK)); offered(engine, ASK); burned++) {
      const id = botPicks(state, engine);
      pick(engine, id);
      if (id.endsWith(":done")) break;
    }
    // Strength 1, and 5 needed against 4 blood.
    expect(burned).toBe(2);
    // Already enough with bare hands, and out of reach of 9 strength.
    for (const target of [0, 9]) {
      const f = fight(target);
      expect(botPicks(f.state, f.engine), String(target)).not.toMatch(new RegExp(`^${PLAY}`));
    }
  });
});

// ---------------------------------------------------------------------------

describe(RING, () => {
  const STRIKE = `ability:${RING}:R:strike`;
  const worn = on("V1", "R", RING);

  it("sends the opposing vampire to torpor and goes with them, with no damage", () => {
    const { state, engine } = facing("close", "Alice", worn);
    pick(engine, STRIKE);
    drive(engine, settled(state));
    expect(inTorpor(state, "M")).toBe(true);
    expect(taken(state, "M")).toEqual([]);
    expect(blood(state, "M")).toBe(7);
    expect(has(state, "M", "R")).toBe(true);
    expect(has(state, "V1", "R")).toBe(false);
    // The strikes resolve together.
    expect(taken(state, "V1")).toEqual([[1, false]]);
  });

  it("they don't unlock while they're in torpor, with or without the Ring", () => {
    for (const burned of [false, true]) {
      const { state, engine } = facing("close", "Alice", worn);
      for (const s of state.seats) stock(state, s.id, 10);
      pick(engine, STRIKE);
      drive(engine, settled(state));
      if (burned) engine.burnPermanent("R");
      must(state, "M").locked = true;
      drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "turn.minion", ["end"]);
      expect(must(state, "M").locked, String(burned)).toBe(true);
      engine.emit({ type: "LeftTorpor", minion: "M" });
      expect(must(state, "M").noUnlockWhileInTorpor).toBeUndefined();
    }
  });

  it("isn't usable at long range or against an ally", () => {
    expect(offered(facing("close", "Alice", worn).engine, STRIKE)).toBe(true);
    expect(offered(facing("long", "Alice", worn).engine, STRIKE)).toBe(false);
    expect(offered(facing("close", "Alice", worn, set("M", { kind: "ally" })).engine, STRIKE)).toBe(false);
  });

  it("a dodge or combat ends avoids it, and the Ring stays", () => {
    for (const [card, disciplines] of [["Dodge", {}], ["Majesty", { pre: "basic" }]] as const) {
      const { state, engine } = facing("close", "Alice", worn, set("M", { disciplines }), hand("Bob", card));
      pick(engine, STRIKE);
      drive(engine, settled(state), [`play:${card}`]);
      expect(heap(state, "Bob"), card).toContain(card);
      expect(inTorpor(state, "M"), card).toBe(false);
      expect(has(state, "V1", "R"), card).toBe(true);
    }
  });

  it("a card that adds damage to a melee weapon strike adds none", () => {
    const { state, engine } = facing("close", "Alice", worn, hand("Alice", "Lucky Blow"));
    const play = starting(ids(engine), "play:Lucky Blow").find((x) => x.includes(":R:"))!;
    pick(engine, play);
    drive(engine, settled(state));
    expect(taken(state, "M")).toEqual([]);
    expect(inTorpor(state, "M")).toBe(true);
    expect(has(state, "M", "R")).toBe(true);
    const long = facing("long", "Alice", worn, hand("Alice", "Lucky Blow"));
    expect(starting(ids(long.engine), "play:Lucky Blow").filter((x) => x.includes(":R:"))).toEqual([]);
  });

  it("burns when the vampire can't have equipment, and they still don't unlock", () => {
    const { state, engine } = facing("close", "Alice", worn, (s) => {
      const m = must(s, "M");
      m.attached.push({
        card: { id: "M", name: "M" }, locked: false, usedThisPhase: false, statics: { cannotBeEquipped: {} }, tags: [],
      });
    });
    pick(engine, STRIKE);
    drive(engine, settled(state));
    expect(heap(state, "Alice")).toContain(RING);
    expect(has(state, "M", "R")).toBe(false);
    expect(must(state, "M").noUnlockWhileInTorpor).toBe(true);
  });

  it("costs 1 pool", () => {
    const { state, engine } = board(all(hand("Alice", RING), (s) => void (seat(s, "Alice").pool = 10)));
    pick(engine, `play:${RING}`);
    drive(engine, settled(state));
    expect(seat(state, "Alice").pool).toBe(9);
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([RING]);
  });

  it("is unique, and a bot strikes with it", () => {
    expect(testRegistry[RING]?.isUnique).toBe(true);
    const { state, engine } = facing("close", "Alice", worn);
    expect(botPicks(state, engine)).toBe(STRIKE);
  });
});
