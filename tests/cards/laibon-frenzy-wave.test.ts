/**
 * Bundle K, wave K3: Abombwe and frenzy (docs/laibon-design.md §2, §8):
 * Devil-Channel: Hands (100539), Devil-Channel: Throat (100540), Invoking the
 * Beast (101006), Predator's Mastery (101478), Unseen Hibernation (102081),
 * and Secret Passage (101710).
 *
 * In every fixture it is Alice's turn; her prey is Bob, and her predator is
 * Carol. V1 (Alice) and M (Bob) have capacity 8 and 7 blood.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { GameState } from "../../src/engine/index.ts";
import { currentBleed, frenzyPlayedOn, VtesEngine } from "../../src/engine/index.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { makeAlly } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, ids, intoCombat, must, offered, pending, pick, seat,
  taken,
} from "./block-combat.ts";

const HANDS = "Devil-Channel: Hands";
const THROAT = "Devil-Channel: Throat";
const BEAST = "Invoking the Beast";
const MASTERY = "Predator's Mastery";
const HIBERNATION = "Unseen Hibernation";
const PASSAGE = "Secret Passage";
const REFLEXES = [HANDS, THROAT, BEAST, MASTERY, HIBERNATION];

type Tweak = (s: GameState) => void;

const levels = (id: string, disciplines: Record<string, "basic" | "superior">): Tweak => (s) =>
  void (must(s, id).disciplines = disciplines);
const playing = (who: string, ...cards: string[]): Tweak => (s) => give(s, who, ...cards);
const set = (id: string, over: object): Tweak => (s) => void Object.assign(must(s, id), over);
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
const reflex = (name: string, minion: string): string => `play:${name}:basic:${minion}:reflex`;
const agent = () => new HeuristicAgent({ seed: 3 });
const botPicks = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return agent().decide(dp, dp.options, viewFor(state, dp.seat)) as string;
};
const actionOf = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  return f?.kind === "action" ? f : null;
};
const settled = (state: GameState) => (): boolean => state.frames.every((f) => f.kind === "turn");

/** Everything `who` is offered until `until`, passing all the way. */
const seen = (engine: VtesEngine, who: string, until: () => boolean): string[] => {
  const out: string[] = [];
  drive(engine, () => {
    if (until()) return true;
    if (engine.decision()?.seat === who) out.push(...ids(engine));
    return false;
  });
  return out;
};

// ---------------------------------------------------------------------------
// The reflex
// ---------------------------------------------------------------------------

describe("[REFLEX] cancel a frenzy card played on this vampire", () => {
  /** V1 fights M, and Bob plays Terror Frenzy on V1. */
  const terror = (...tweaks: Tweak[]) => {
    const r = intoCombat(all(levels("V1", { abo: "basic" }), levels("M", { ani: "basic" }), playing("Bob", "Terror Frenzy"), ...tweaks));
    drive(r.engine, can(r.engine, "play:Terror Frenzy:basic:M"));
    pick(r.engine, "play:Terror Frenzy:basic:M");
    return r;
  };

  it.each(REFLEXES)("%s: played by the opposing vampire's victim, whatever the card's type", (name) => {
    const { state, engine } = terror(playing("Alice", name));
    drive(engine, can(engine, reflex(name, "V1")));
    expect(pending(state)?.card.name).toBe("Terror Frenzy");
    const before = blood(state, "V1");
    const cost = [HANDS, THROAT, HIBERNATION].includes(name) ? 1 : 0;
    pick(engine, reflex(name, "V1"));
    drive(engine, () => pending(state) === undefined);
    expect(blood(state, "V1")).toBe(before - cost);
    expect(combat(state)!.restrict.acting.equipment).toBe(false);
    // The canceled card has been played, and paid for [RBK cancel-a-card].
    expect(seat(state, "Bob").ashHeap?.map((c) => c.name)).toContain("Terror Frenzy");
    expect(blood(state, "M")).toBe(6);
  });

  it("CONTROL: with no reflex played, Terror Frenzy bars its victim", () => {
    const { state, engine } = terror();
    drive(engine, () => pending(state) === undefined);
    expect(combat(state)!.restrict.acting.equipment).toBe(true);
  });

  it("NEGATIVE: not without Abombwe, not for the vampire's friend, and not against a card that isn't a frenzy", () => {
    const none = terror(levels("V1", { ani: "basic" }), playing("Alice", BEAST));
    expect(seen(none.engine, "Alice", () => pending(none.state) === undefined).join()).not.toContain(BEAST);
    // V2 has Abombwe, but the card is played on V1.
    const friend = terror(levels("V1", {}), playing("Alice", BEAST), (s) => {
      seat(s, "Alice").minions.push({ ...structuredClone(must(s, "V1")), id: "V2", name: "V2", disciplines: { abo: "basic" } });
    });
    expect(seen(friend.engine, "Alice", () => pending(friend.state) === undefined).join()).not.toContain(BEAST);
    const strength = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { abo: "basic" }), playing("Alice", HANDS), playing("Bob", BEAST),
    ));
    drive(strength.engine, can(strength.engine, `play:${BEAST}:basic:M`));
    pick(strength.engine, `play:${BEAST}:basic:M`);
    expect(seen(strength.engine, "Alice", () => pending(strength.state) === undefined).join()).not.toContain(HANDS);
  });

  it("a frenzy that the opposing vampire plays on itself isn't played on this one", () => {
    const { state, engine } = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { ani: "superior" }), playing("Alice", BEAST),
      playing("Bob", "Rage of Apedemak"),
    ));
    drive(engine, can(engine, "play:Rage of Apedemak"));
    pick(engine, "play:Rage of Apedemak");
    expect(seen(engine, "Alice", () => pending(state) === undefined).join()).not.toContain(BEAST);
  });

  it("a frenzy action that names the vampire counts, outside combat (Deep Song superior)", () => {
    const { state, engine } = board(all(
      levels("V1", { ani: "superior" }), levels("M", { abo: "basic" }), set("M", { locked: true }),
      playing("Alice", "Deep Song"), playing("Bob", BEAST),
    ));
    pick(engine, "play:Deep Song:superior:V1:M");
    // A locked vampire can play it: the reflex rule asks nothing else (p. 13).
    drive(engine, can(engine, reflex(BEAST, "M")));
    pick(engine, reflex(BEAST, "M"));
    drive(engine, settled(state));
    expect(events(state, "CombatBegan")).toHaveLength(0);
  });

  it("\"Frenzy.\" heads one line: Deep Song's fight is a frenzy, and its bleed isn't", () => {
    // The bleed names no minion, so no reflex could answer it either way: the
    // card play itself says what it is.
    const isFrenzy = (option: string): boolean => {
      const { state, engine } = board(all(levels("V1", { ani: "superior" }), playing("Alice", "Deep Song")));
      pick(engine, option);
      expect(pending(state)?.card.name).toBe("Deep Song");
      return pending(state)!.isFrenzy;
    };
    expect(isFrenzy("play:Deep Song:basic:V1")).toBe(false);
    expect(isFrenzy("play:Deep Song:superior:V1:M")).toBe(true);
  });

  it("a frenzy master is played on the vampire it names, whoever plays it (Frenzy)", () => {
    const { state, engine } = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { abo: "basic" }),
      playing("Alice", BEAST), playing("Bob", BEAST), playing("Carol", "Frenzy"),
    ));
    drive(engine, can(engine, "play:Frenzy:-:V1"));
    pick(engine, "play:Frenzy:-:V1");
    const bobs: string[] = [];
    drive(engine, () => {
      if (offered(engine, reflex(BEAST, "V1"))) return true;
      if (engine.decision()?.seat === "Bob") bobs.push(...ids(engine));
      return pending(state) === undefined;
    });
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, reflex(BEAST, "V1"));
    drive(engine, () => {
      if (engine.decision()?.seat === "Bob") bobs.push(...ids(engine));
      return pending(state) === undefined;
    });
    expect(combat(state)!.roundFrenzies ?? []).toEqual([]);
    // M fights too, but the card isn't played on it.
    expect(bobs).not.toEqual([]);
    expect(bobs.join()).not.toContain(BEAST);
  });

  it("any minion that Bloodlust chooses may answer it, and no other", () => {
    const reflexes = (chosen: string): string[] => {
      const { state, engine } = board(all(
        levels("V1", { pre: "basic" }), levels("M", { abo: "basic" }), levels("W", { abo: "basic" }),
        playing("Alice", "Bloodlust"), playing("Bob", BEAST),
      ));
      pick(engine, "play:Bloodlust:basic:V1:1");
      pick(engine, `choice:Bloodlust:Alice-h0:prePlayPick:${chosen}`);
      expect(pending(state)?.card.name).toBe("Bloodlust");
      return seen(engine, "Bob", () => pending(state) === undefined).filter((i) => i.startsWith("play:")).map((i) => i.split(":")[3]!);
    };
    expect(reflexes("M")).toEqual(["M"]);
    expect(reflexes("W")).toEqual(["W"]);
    expect(reflexes("V1")).toEqual([]);
  });

  it("a frenzy that is canceled already is played on nobody", () => {
    const { state } = terror();
    const play = pending(state)!;
    expect(frenzyPlayedOn(state, play).map((m) => m.id)).toEqual(["V1"]);
    expect(frenzyPlayedOn(state, { ...play, canceled: true })).toEqual([]);
  });

  it("only the vampire's own Methuselah is offered the reflex", () => {
    // Carol holds one as well, and the vampire isn't hers.
    const { state, engine } = board(all(
      levels("V1", { ani: "superior" }), levels("M", { abo: "basic" }), levels("N", { abo: "basic" }),
      playing("Alice", "Deep Song"), playing("Bob", BEAST), playing("Carol", BEAST),
    ));
    pick(engine, "play:Deep Song:superior:V1:M");
    const offers: Record<string, string[]> = { Alice: [], Bob: [], Carol: [] };
    drive(engine, () => {
      if (pending(state) === undefined) return true;
      offers[engine.decision()!.seat]!.push(...ids(engine));
      return false;
    });
    expect(offers["Bob"]!.join()).toContain(reflex(BEAST, "M"));
    expect(offers["Carol"]).toContain("pass");
    expect(offers["Carol"]!.join()).not.toContain(BEAST);
  });

  /** M plays Terror Frenzy and then Drawing Out the Beast on V1, whose reflex
   *  `first` answers the first one. What V1 is offered for the second. */
  const second = (first: string, ...hand: string[]): string => {
    const { state, engine } = terror(playing("Alice", first, ...hand), playing("Bob", "Drawing Out the Beast"));
    drive(engine, can(engine, reflex(first, "V1")));
    pick(engine, reflex(first, "V1"));
    drive(engine, can(engine, "play:Drawing Out the Beast:basic:M"));
    pick(engine, "play:Drawing Out the Beast:basic:M");
    return seen(engine, "Alice", () => pending(state) === undefined).join();
  };

  it.each([MASTERY, THROAT, HIBERNATION])("%s: a vampire plays the same modifier or reaction once each action (p. 12)", (name) => {
    const again = second(name, name, HANDS);
    expect(again).toContain(reflex(HANDS, "V1"));
    expect(again).not.toContain(name);
  });

  it("CONTROL: a combat card has no such limit", () => {
    expect(second(HANDS, HANDS)).toContain(reflex(HANDS, "V1"));
  });

  it("costs its blood, so a vampire with none is offered only the free ones", () => {
    // Empty once it has bled: with no blood, it must hunt (p. 21).
    const { state, engine } = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { ani: "basic" }), playing("Alice", ...REFLEXES), playing("Bob", "Terror Frenzy"),
    ));
    must(state, "V1").blood = 0;
    drive(engine, can(engine, "play:Terror Frenzy:basic:M"));
    pick(engine, "play:Terror Frenzy:basic:M");
    const offers = seen(engine, "Alice", () => pending(state) === undefined).join();
    for (const free of [BEAST, MASTERY]) expect(offers).toContain(reflex(free, "V1"));
    for (const paid of [HANDS, THROAT, HIBERNATION]) expect(offers).not.toContain(paid);
  });

  it("a vampire that can't play reaction cards can't play Unseen Hibernation's, and can play a combat card's", () => {
    const offers = (tweak: Tweak): string => {
      const { state, engine } = board(all(
        levels("V1", { ani: "superior" }), levels("M", { abo: "basic" }),
        playing("Alice", "Deep Song"), playing("Bob", HIBERNATION, BEAST), tweak,
      ));
      pick(engine, "play:Deep Song:superior:V1:M");
      return seen(engine, "Bob", () => pending(state) === undefined).join();
    };
    // Blind Spot's pair for the turn, and Expulsion's mark.
    const blind: Tweak = (s) => void Object.assign(s.frames[0]!, { minionBars: [{ acting: "V1", minion: "M", card: "bs" }] });
    for (const bar of [blind, set("M", { expelledThisTurn: true })]) {
      expect(offers(bar)).toContain(reflex(BEAST, "M"));
      expect(offers(bar)).not.toContain(HIBERNATION);
    }
    expect(offers(() => {})).toContain(reflex(HIBERNATION, "M"));
  });

  it("no action modifier's after \"no more action modifiers\", in combat too, and a combat card's still (Approximation of Loyalty)", () => {
    /** W wakes, Alice may cancel that, M blocks, and plays Terror Frenzy. */
    const offers = (closes: boolean): { reflexes: string; range: string } => {
      const { state, engine } = board(all(
        set("V1", { disciplines: { abo: "superior", pre: "superior", obf: "superior" } }), levels("M", { ani: "basic" }),
        set("W", { locked: true, capacity: 5 }),
        playing("Alice", "Approximation of Loyalty", MASTERY, THROAT, BEAST, "Swallowed by the Night"),
        playing("Bob", "Wake with Evening's Freshness", "Terror Frenzy"),
      ));
      pick(engine, "bleed:V1");
      drive(engine, can(engine, "play:Wake with Evening's Freshness"));
      pick(engine, "play:Wake with Evening's Freshness");
      if (closes) {
        drive(engine, can(engine, "play:Approximation of Loyalty:superior"));
        pick(engine, "play:Approximation of Loyalty:superior");
      }
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      drive(engine, can(engine, "play:Terror Frenzy:basic:M"));
      pick(engine, "play:Terror Frenzy:basic:M");
      const reflexes = seen(engine, "Alice", () => pending(state) === undefined).join();
      drive(engine, at(engine, "Alice", "combat.range"));
      return { reflexes, range: ids(engine).join() };
    };
    const open = offers(false);
    for (const name of [MASTERY, THROAT, BEAST]) expect(open.reflexes).toContain(reflex(name, "V1"));
    const closed = offers(true);
    expect(closed.reflexes).toContain(reflex(BEAST, "V1"));
    expect(closed.reflexes).not.toContain(MASTERY);
    expect(closed.reflexes).not.toContain(THROAT);
    // The combat line of an Action Modifier / Combat card isn't a modifier.
    expect(closed.range).toContain("play:Swallowed by the Night:superior:V1");
  });

  it("in torpor a combat card's line works, and a reaction card's doesn't (p. 34)", () => {
    // Enrage goes on a vampire in torpor.
    const torpid = (name: string): boolean => {
      const { state, engine } = board(all(
        levels("V1", { pre: "basic", abo: "basic" }), playing("Alice", "Enrage", name),
        (s) => {
          seat(s, "Alice").minions.push({
            ...structuredClone(must(s, "V1")), id: "V2", name: "V2", disciplines: { abo: "basic" }, inTorpor: true,
          });
        },
      ));
      pick(engine, "play:Enrage:basic:V1:V2");
      return seen(engine, "Alice", () => pending(state) === undefined).some((i) => i.startsWith(reflex(name, "V2")));
    };
    expect(torpid(BEAST)).toBe(true);
    expect(torpid(HIBERNATION)).toBe(false);
  });

  it("the bot cancels a rival's frenzy, and never its own", () => {
    const { state, engine } = terror(playing("Alice", BEAST));
    drive(engine, can(engine, reflex(BEAST, "V1")));
    expect(botPicks(state, engine)).toContain(reflex(BEAST, "V1"));
    const own = intoCombat(all(levels("V1", { abo: "basic" }), playing("Alice", HANDS, BEAST)));
    drive(own.engine, can(own.engine, `play:${HANDS}:basic:V1`));
    pick(own.engine, ids(own.engine).find((i) => i.startsWith(`play:${HANDS}:basic:V1`) && !i.includes("reflex"))!);
    drive(own.engine, can(own.engine, reflex(BEAST, "V1")));
    expect(botPicks(own.state, own.engine)).toBe("pass");
  });
});

// ---------------------------------------------------------------------------
// The combat cards
// ---------------------------------------------------------------------------

describe("Devil-Channel: Hands (100539)", () => {
  const fight = (level: "basic" | "superior", ...tweaks: Tweak[]) => {
    const r = intoCombat(all(levels("V1", { abo: level }), playing("Alice", HANDS), ...tweaks));
    drive(r.engine, at(r.engine, "Alice", "combat.beforeRange"));
    return r;
  };

  it("before range: aggravated hand damage for every round of the combat", () => {
    // Aggravated damage only burns an ally's life, so the ally is still there
    // for a second round.
    const { state, engine } = fight("superior", set("M", { kind: "ally" }));
    pick(engine, `play:${HANDS}:superior:V1`);
    // The press of the superior carries the combat into a second round.
    drive(engine, () => taken(state, "M").length === 2, ["press:continue"]);
    expect(taken(state, "M")).toEqual([[1, true], [1, true]]);
    expect(taken(state, "V1")[0]).toEqual([1, false]);
  });

  it("[abo] gives no press, and NEGATIVE: isn't offered once range is set", () => {
    const { state, engine } = fight("basic");
    expect(offered(engine, `play:${HANDS}:superior`)).toBe(false);
    pick(engine, `play:${HANDS}:basic:V1:`);
    expect(seen(engine, "Alice", () => combat(state) === undefined).join()).not.toContain("press:");
    const late = fight("superior");
    pick(late.engine, "pass");
    expect(seen(late.engine, "Alice", () => combat(late.state) === undefined).join()).not.toContain(HANDS);
  });

  it("the press is for its round: neither it nor the count that the Shield takes back is left in the next one", () => {
    const { state, engine } = fight("superior", set("M", { kind: "ally" }));
    pick(engine, `play:${HANDS}:superior:V1`);
    drive(engine, () => pending(state) === undefined);
    expect(combat(state)!.presses.acting).toBe(1);
    expect(combat(state)!.frenzyPresses).toEqual({ acting: 1, opposing: 0 });
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(combat(state)!.presses.acting).toBe(0);
    expect(combat(state)!.frenzyPresses).toBeUndefined();
  });

  it("Tranquility Shield takes back the damage and the press, and frenzies can't be used on him again", () => {
    const { state, engine } = fight(
      "superior", set("V1", { clan: "Salubri", disciplines: { abo: "superior", for: "basic" } }),
      playing("Alice", "Tranquility Shield", HANDS),
    );
    pick(engine, `play:${HANDS}:superior:V1`);
    drive(engine, can(engine, "play:Tranquility Shield"));
    expect(combat(state)!.presses.acting).toBe(1);
    pick(engine, "play:Tranquility Shield");
    drive(engine, () => pending(state) === undefined);
    expect(combat(state)!.presses.acting).toBe(0);
    expect(offered(engine, `play:${HANDS}`)).toBe(false);
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[1, false]]);
  });

  it("the Shield leaves what isn't a frenzy: Bone Spur's hands and Invoking the Beast's press", () => {
    const { state, engine } = fight(
      "superior", set("V1", { clan: "Salubri", disciplines: { abo: "superior", for: "basic", pro: "superior" } }),
      playing("Alice", "Tranquility Shield", BEAST, "Bone Spur"),
    );
    pick(engine, `play:${BEAST}:superior:V1`);
    drive(engine, can(engine, "play:Tranquility Shield"));
    pick(engine, "play:Tranquility Shield");
    drive(engine, can(engine, "play:Bone Spur:superior"));
    expect(combat(state)!.presses.acting).toBe(1);
    pick(engine, "play:Bone Spur:superior");
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[2, true]]);
  });

  it("Meditative Grove answers a line that is a frenzy on its own", () => {
    const { state, engine } = fight("basic", (s) => {
      set("V1", { clan: "Salubri" })(s);
      attachSeat(s, "Alice", "Meditative Grove");
    });
    pick(engine, `play:${HANDS}:basic:V1:`);
    expect(seen(engine, "Alice", () => pending(state) === undefined).join()).toContain("ability:Meditative Grove");
  });
});

/** A location in play at a seat, as its handler declares it. */
const attachSeat = (s: GameState, who: string, name: string): void => {
  const p = attach(s, seat(s, who).minions[0]!.id, `${name}-c`, name);
  const m = seat(s, who).minions[0]!;
  m.attached = m.attached.filter((x) => x !== p);
  seat(s, who).permanents.push(p);
};

describe("Invoking the Beast (101006)", () => {
  it("+1 strength for the combat, a press at superior, and one each combat", () => {
    const { state, engine } = intoCombat(all(levels("V1", { abo: "superior" }), playing("Alice", BEAST, BEAST)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${BEAST}:superior:V1`);
    const after = seen(engine, "Alice", () => taken(state, "M").length > 0);
    expect(after.join()).not.toContain(BEAST);
    drive(engine, () => taken(state, "M").length === 2, ["press:continue"]);
    expect(taken(state, "M")).toEqual([[2, false], [2, false]]);
  });

  it("NEGATIVE: [abo] gives no press", () => {
    const { state, engine } = intoCombat(all(levels("V1", { abo: "basic" }), playing("Alice", BEAST)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${BEAST}:basic:V1`);
    expect(seen(engine, "Alice", () => combat(state) === undefined).join()).not.toContain("press:");
  });

  it("[abo] gives +1 strength", () => {
    const { state, engine } = intoCombat(all(levels("V1", { abo: "basic" }), playing("Alice", BEAST)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${BEAST}:basic:V1:`);
    drive(engine, () => taken(state, "M").length > 0);
    expect(taken(state, "M")).toEqual([[2, false]]);
  });

  it("the limit is for the combat, not for the round", () => {
    const { state, engine } = intoCombat(all(levels("V1", { abo: "superior" }), playing("Alice", BEAST, BEAST, HANDS)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${BEAST}:superior:V1`);
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    expect(offered(engine, `play:${HANDS}`)).toBe(true);
    expect(offered(engine, `play:${BEAST}`)).toBe(false);
  });

  it("the main line uses up the reflex too", () => {
    const { state, engine } = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { ani: "basic" }), playing("Alice", BEAST, BEAST, HANDS),
      playing("Bob", "Terror Frenzy"),
    ));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    pick(engine, `play:${BEAST}:basic:V1:`);
    drive(engine, can(engine, "play:Terror Frenzy:basic:M"));
    pick(engine, "play:Terror Frenzy:basic:M");
    const offers = seen(engine, "Alice", () => pending(state) === undefined).join();
    expect(offers).toContain(reflex(HANDS, "V1"));
    expect(offers).not.toContain(BEAST);
  });

  it("the reflex line uses up the one play each combat", () => {
    const { state, engine } = intoCombat(all(
      levels("V1", { abo: "basic" }), levels("M", { ani: "basic" }), playing("Alice", BEAST, BEAST),
      playing("Bob", "Terror Frenzy"),
    ));
    drive(engine, can(engine, "play:Terror Frenzy:basic:M"));
    pick(engine, "play:Terror Frenzy:basic:M");
    drive(engine, can(engine, reflex(BEAST, "V1")));
    pick(engine, reflex(BEAST, "V1"));
    drive(engine, () => pending(state) === undefined);
    expect(seen(engine, "Alice", () => combat(state) === undefined).join()).not.toContain(BEAST);
  });

  it("the bot plays it", () => {
    const { state, engine } = intoCombat(all(levels("V1", { abo: "superior" }), playing("Alice", BEAST)));
    drive(engine, at(engine, "Alice", "combat.beforeRange"));
    expect(botPicks(state, engine)).toContain(`play:${BEAST}`);
  });
});

// ---------------------------------------------------------------------------
// The action modifiers
// ---------------------------------------------------------------------------

describe("Devil-Channel: Throat (100540)", () => {
  /** V1 bleeds, and Bob's `blocker` attempts to block. */
  const attempt = (level: "basic" | "superior", blocker: string, ...tweaks: Tweak[]) => {
    const r = board(all(levels("V1", { abo: level }), playing("Alice", THROAT), ...tweaks));
    pick(r.engine, "bleed:V1");
    drive(r.engine, () => r.state.frames.some((f) => f.kind === "blockAttempt"), [`block:${blocker}`]);
    drive(r.engine, at(r.engine, "Alice", "action.effects"));
    return r;
  };
  const younger = set("M", { capacity: 7 });

  it("[abo] a younger vampire's attempt fails: not locked, and no second try", () => {
    const { state, engine } = attempt("basic", "M", younger);
    expect(offered(engine, `play:${THROAT}:superior`)).toBe(false);
    pick(engine, `play:${THROAT}:basic:V1`);
    drive(engine, () => events(state, "BlockFailed").length > 0);
    expect(must(state, "M").locked).toBe(false);
    expect(seen(engine, "Bob", settled(state))).not.toContain("block:M");
    expect(events(state, "CombatBegan")).toHaveLength(0);
    expect(blood(state, "V1")).toBe(6);
  });

  it("[ABO] the blocker is locked as well", () => {
    const { state, engine } = attempt("superior", "M", younger);
    pick(engine, `play:${THROAT}:superior:V1`);
    drive(engine, () => events(state, "BlockFailed").length > 0);
    expect(must(state, "M").locked).toBe(true);
    expect(events(state, "CombatBegan")).toHaveLength(0);
  });

  /** The minion's own card, which prints this. */
  const own = (id: string, tag: string) => ({
    card: { id, name: id }, locked: false, usedThisPhase: false, statics: {}, tags: [tag],
  });

  it.each(["basic", "superior"] as const)(
    "%s: an ally that isn't a werewolf, and NEGATIVE: a werewolf, or a vampire that isn't younger",
    (level) => {
      const ally = (tag: string): Tweak => (s) => {
        const a = makeAlly("X", "Bob", 3);
        a.attached.push(own("X", tag));
        seat(s, "Bob").minions.push(a);
      };
      const offers = (blocker: string, tweak: Tweak): boolean =>
        offered(attempt(level, blocker, tweak).engine, `play:${THROAT}:${level}`);
      expect(offers("X", ally("mortal"))).toBe(true);
      expect(offers("X", ally("werewolf"))).toBe(false);
      expect(offers("M", younger)).toBe(true);
      expect(offers("M", set("M", { capacity: 8 }))).toBe(false);
      // "Non-werewolf" is said of the ally alone.
      expect(offers("M", all(younger, (s) => void must(s, "M").attached.push(own("M", "werewolf"))))).toBe(true);
    },
  );

  it.each(["basic", "superior"] as const)(
    "%s is a frenzy: NEGATIVE: not by a vampire that they can't be played on (Aleister Crowley)",
    (level) => {
      const { engine } = attempt(level, "M", younger, (s) => asVampire(s, "V1", "Aleister Crowley (G5)"));
      expect(offered(engine, `play:${THROAT}`)).toBe(false);
      const plain = attempt(level, "M", younger);
      pick(plain.engine, `play:${THROAT}:${level}:V1`);
      expect(pending(plain.state)!.isFrenzy).toBe(true);
    },
  );

  it("[ABO] a blocker that is locked already stays locked, and isn't locked again", () => {
    const { state, engine } = attempt("superior", "M", younger, set("M", { locked: true, awake: true }));
    pick(engine, `play:${THROAT}:superior:V1`);
    drive(engine, () => events(state, "BlockFailed").length > 0);
    expect(must(state, "M").locked).toBe(true);
    expect(events(state, "MinionLocked").filter((e) => e.minion === "M")).toEqual([]);
  });

  it("NEGATIVE: not with no block attempt", () => {
    const { state, engine } = board(all(levels("V1", { abo: "superior" }), playing("Alice", THROAT)));
    pick(engine, "bleed:V1");
    expect(seen(engine, "Alice", settled(state)).join()).not.toContain(THROAT);
  });

  it("the bot plays it to break the block", () => {
    const { state, engine } = attempt("superior", "M", younger);
    expect(botPicks(state, engine)).toContain(`play:${THROAT}`);
  });
});

describe("Predator's Mastery (101478)", () => {
  const bleeding = (level: "basic" | "superior", ...tweaks: Tweak[]) => {
    const r = board(all(levels("V1", { abo: level }), playing("Alice", MASTERY, "Conditioning"), ...tweaks));
    pick(r.engine, "bleed:V1");
    drive(r.engine, can(r.engine, `play:${MASTERY}`));
    return r;
  };
  const bob = (id: string, over: object): Tweak => (s) =>
    void seat(s, "Bob").minions.push({ ...structuredClone(must(s, "M")), id, name: id, ...over });
  const ally = (id: string, tag: string): Tweak => (s) => {
    const a = makeAlly(id, "Bob", 3);
    a.attached.push({ card: { id, name: id }, locked: false, usedThisPhase: false, statics: {}, tags: [tag] });
    seat(s, "Bob").minions.push(a);
  };

  it.each(["basic", "superior"] as const)("%s: +1 bleed, limited", (level) => {
    const { state, engine } = bleeding(level, levels("V1", { abo: level, dom: "basic" }));
    expect(offered(engine, "play:Conditioning")).toBe(true);
    pick(engine, `play:${MASTERY}:${level}:V1:`);
    drive(engine, () => pending(state) === undefined);
    expect(currentBleed(state, actionOf(state)!)).toBe(2);
    expect(seen(engine, "Alice", settled(state)).join()).not.toContain("play:Conditioning");
  });

  it("[ABO] keeps back non-mortal allies and vampires with capacity 4 or less", () => {
    const { state, engine } = bleeding(
      "superior", bob("P4", { capacity: 4, blood: 4 }), bob("P5", { capacity: 5, blood: 4 }),
      ally("mortal", "mortal"), ally("wraith", "wraith"),
    );
    pick(engine, `play:${MASTERY}:superior:V1`);
    const blocks = [...new Set(seen(engine, "Bob", settled(state)).filter((i) => i.startsWith("block:")))].sort();
    expect(blocks).toEqual(["block:M", "block:P5", "block:W", "block:mortal"]);
  });

  it("[ABO] played during a block attempt, it stops the ones it bars and no other [LSJ 20080326]", () => {
    /** `blocker` attempts to block, and V1 plays it. */
    const during = (level: "basic" | "superior", blocker: string, tweak: Tweak): { failed: string[]; fights: string | undefined } => {
      const r = board(all(levels("V1", { abo: level }), playing("Alice", MASTERY), tweak));
      pick(r.engine, "bleed:V1");
      drive(r.engine, () => r.state.frames.some((f) => f.kind === "blockAttempt"), [`block:${blocker}`]);
      drive(r.engine, at(r.engine, "Alice", "action.effects"));
      pick(r.engine, `play:${MASTERY}:${level}:V1:`);
      drive(r.engine, () => events(r.state, "BlockFailed").length > 0 || combat(r.state) !== undefined);
      return { failed: events(r.state, "BlockFailed").map((e) => e.blocker), fights: combat(r.state)?.opposing };
    };
    expect(during("superior", "P4", bob("P4", { capacity: 4, blood: 4 }))).toEqual({ failed: ["P4"], fights: undefined });
    expect(during("superior", "wraith", ally("wraith", "wraith"))).toEqual({ failed: ["wraith"], fights: undefined });
    expect(during("superior", "P5", bob("P5", { capacity: 5, blood: 4 }))).toEqual({ failed: [], fights: "P5" });
    expect(during("superior", "mortal", ally("mortal", "mortal"))).toEqual({ failed: [], fights: "mortal" });
    expect(during("basic", "P4", bob("P4", { capacity: 4, blood: 4 }))).toEqual({ failed: [], fights: "P4" });
  });

  it("CONTROL: [abo] keeps nobody back", () => {
    const { state, engine } = bleeding("basic", bob("P4", { capacity: 4, blood: 4 }), ally("wraith", "wraith"));
    pick(engine, `play:${MASTERY}:basic:V1:`);
    const blocks = seen(engine, "Bob", settled(state));
    expect(blocks).toContain("block:P4");
    expect(blocks).toContain("block:wraith");
  });

  it("NEGATIVE: not on a hunt", () => {
    const { state, engine } = board(all(levels("V1", { abo: "superior" }), playing("Alice", MASTERY)));
    pick(engine, "hunt:V1");
    expect(seen(engine, "Alice", settled(state)).join()).not.toContain(MASTERY);
  });

  it("the bot plays it on a bleed", () => {
    const { state, engine } = bleeding("superior");
    expect(botPicks(state, engine)).toContain(`play:${MASTERY}`);
  });
});

// ---------------------------------------------------------------------------
// The action fails
// ---------------------------------------------------------------------------

describe("cards that make a directed action fail", () => {
  /** V1 attacks `target` with Bum's Rush. */
  const rush = (target: string, ...tweaks: Tweak[]) => {
    const r = board(all(playing("Alice", "Bum's Rush"), ...tweaks));
    pick(r.engine, `play:Bum's Rush:basic:V1:${target}`);
    return r;
  };
  const during = (r: ReturnType<typeof rush>): string[] => seen(r.engine, "Bob", settled(r.state));

  describe("Unseen Hibernation (102081)", () => {
    const hidden = (level: "basic" | "superior", ...tweaks: Tweak[]): Tweak =>
      all(levels("M", { abo: level }), playing("Bob", HIBERNATION), ...tweaks);

    it("the action fails: no combat, not blocked, and it can't be repeated", () => {
      const { state, engine } = rush("M", hidden("basic"));
      drive(engine, can(engine, `play:${HIBERNATION}:basic:M`));
      pick(engine, `play:${HIBERNATION}:basic:M`);
      drive(engine, settled(state));
      expect(events(state, "CombatBegan")).toHaveLength(0);
      expect(events(state, "BlockSucceeded")).toHaveLength(0);
      expect(blood(state, "M")).toBe(6);
      expect(must(state, "V1").locked).toBe(true);
      // It reached resolution, so it counts as performed [RTR 20180719].
      expect(must(state, "V1").playedSinceUnlock).toContain("Bum's Rush");
    });

    it("a locked vampire only at superior", () => {
      const locked = set("M", { locked: true });
      expect(during(rush("M", hidden("basic", locked))).join()).not.toContain(HIBERNATION);
      expect(during(rush("M", hidden("superior", locked))).join()).toContain(`play:${HIBERNATION}:superior:M`);
      expect(during(rush("M", hidden("superior", locked))).join()).not.toContain(`play:${HIBERNATION}:basic:M`);
    });

    it("[ABO] by an unlocked vampire too, and the action fails", () => {
      const { state, engine } = rush("M", hidden("superior"));
      drive(engine, can(engine, `play:${HIBERNATION}:superior:M`));
      expect(must(state, "M").locked).toBe(false);
      pick(engine, `play:${HIBERNATION}:superior:M`);
      drive(engine, settled(state));
      expect(events(state, "CombatBegan")).toHaveLength(0);
    });

    it.each(["basic", "superior"] as const)("%s: an ally has no age, so its action isn't an older vampire's", (level) => {
      const { state, engine } = board(all(hidden(level), (s) => {
        // More life than M has capacity, and life isn't age.
        seat(s, "Alice").minions.push(makeAlly("Al", "Alice", 9));
        attach(s, "M", "hu", "Haven Uncovered", { controller: "Alice", owner: "Alice" });
      }));
      pick(engine, "act:Haven Uncovered:hu:rush:Al:M");
      drive(engine, can(engine, `play:${HIBERNATION}:${level}:M`));
      pick(engine, `play:${HIBERNATION}:${level}:M`);
      drive(engine, settled(state));
      expect(events(state, "CombatBegan")).toHaveLength(0);
    });

    it("NEGATIVE: an older actor, a bleed, or an action directed at another vampire", () => {
      expect(during(rush("M", hidden("superior", set("V1", { capacity: 9 })))).join()).not.toContain(HIBERNATION);
      expect(during(rush("W", hidden("superior"))).join()).not.toContain(HIBERNATION);
      const { state, engine } = board(hidden("superior"));
      pick(engine, "bleed:V1");
      expect(seen(engine, "Bob", settled(state)).join()).not.toContain(HIBERNATION);
    });

    it("NEGATIVE: not during a block attempt, or once a block has succeeded [ANK 20260316]", () => {
      const { state, engine } = rush("M", hidden("superior"));
      drive(engine, () => state.frames.some((f) => f.kind === "blockAttempt"), ["block:W"]);
      expect(seen(engine, "Bob", settled(state)).join()).not.toContain(HIBERNATION);
    });

    it("the bot plays it on a rush that it can't block", () => {
      const { state, engine } = rush("M", hidden("superior", set("M", { locked: true }), set("W", { locked: true })));
      drive(engine, can(engine, `play:${HIBERNATION}:superior:M`));
      expect(botPicks(state, engine)).toContain(`play:${HIBERNATION}`);
    });
  });

  describe("Secret Passage (101710)", () => {
    const BURN = `ability:${PASSAGE}:sp:failaction`;
    const hidden = (...tweaks: Tweak[]): Tweak =>
      all((s) => void attach(s, "M", "sp", PASSAGE, { controller: "Bob", owner: "Bob" }), ...tweaks);

    it("its controller burns it, and the action fails", () => {
      const { state, engine } = rush("M", hidden(set("M", { locked: true }), set("W", { locked: true })));
      drive(engine, can(engine, BURN));
      expect(engine.decision()!.seat).toBe("Bob");
      expect(botPicks(state, engine)).toBe(BURN);
      pick(engine, BURN);
      drive(engine, settled(state));
      expect(events(state, "CombatBegan")).toHaveLength(0);
      expect(events(state, "BlockSucceeded")).toHaveLength(0);
      expect(must(state, "M").attached).toHaveLength(0);
      expect(seat(state, "Bob").ashHeap?.map((c) => c.name)).toContain(PASSAGE);
    });

    it("\"you\" is the card's controller, not the minion's (p. 16)", () => {
      // Carol put it on a minion that Bob has taken control of since.
      const { state, engine } = rush("M", (s) => void attach(s, "M", "sp", PASSAGE, { controller: "Carol", owner: "Carol" }));
      const bobs: string[] = [];
      drive(engine, () => {
        if (engine.decision()?.seat === "Bob") bobs.push(...ids(engine));
        return offered(engine, BURN) && engine.decision()?.seat !== "Bob";
      });
      expect(engine.decision()!.seat).toBe("Carol");
      expect(bobs).toContain("pass");
      expect(bobs).not.toContain(BURN);
      pick(engine, BURN);
      drive(engine, settled(state));
      expect(events(state, "CombatBegan")).toHaveLength(0);
      expect(seat(state, "Carol").ashHeap?.map((c) => c.name)).toContain(PASSAGE);
    });

    it("a locked bearer counts, and NEGATIVE: another target, a bleed, or a bearer in torpor doesn't", () => {
      expect(during(rush("M", hidden(set("M", { locked: true }))))).toContain(BURN);
      expect(during(rush("W", hidden()))).not.toContain(BURN);
      const bleed = board(hidden());
      pick(bleed.engine, "bleed:V1");
      expect(seen(bleed.engine, "Bob", settled(bleed.state))).not.toContain(BURN);
      const torpid = board(hidden(set("M", { inTorpor: true })));
      pick(torpid.engine, "diablerize:V1:M");
      expect(seen(torpid.engine, "Bob", settled(torpid.state))).not.toContain(BURN);
    });

    it("NEGATIVE: not during a block attempt, or once a block has succeeded [ANK 20260316]", () => {
      const { state, engine } = rush("M", hidden());
      drive(engine, () => state.frames.some((f) => f.kind === "blockAttempt"), ["block:W"]);
      expect(seen(engine, "Bob", settled(state))).not.toContain(BURN);
    });

    it("goes on a ready minion you control that has none", () => {
      const { engine } = board(all(playing("Alice", PASSAGE), (s) => {
        const tf = s.frames[0]!;
        if (tf.kind !== "turn") throw new Error("no turn");
        tf.phase = "master";
        tf.masterActionsLeft = 1;
        const v = must(s, "V1");
        for (const [id, over] of [["V2", {}], ["V3", { inTorpor: true }]] as const) {
          seat(s, "Alice").minions.push({ ...structuredClone(v), id, name: id, ...over });
        }
        seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 2));
        attach(s, "V2", "old", PASSAGE, { controller: "Alice", owner: "Alice" });
      }));
      const on = ids(engine).filter((i) => i.startsWith(`play:${PASSAGE}`)).map((i) => i.split(":")[3]);
      expect(on.sort()).toEqual(["AL", "V1"]);
    });
  });
});
