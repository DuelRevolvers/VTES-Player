/**
 * Bundle H, wave H2 — becoming Anarch, and the cards that need one
 * (docs/anarchs-design.md §1, §8.2): Go Anarch (100840), Galaric's Legacy
 * (100798), Skullduggery (101796), Border Skirmish (100240), Smash and Grab
 * (101809) and The Mole (101233).
 *
 * The rulebook's own Become Anarch action is in
 * tests/engine/become-anarch.test.ts, and dormant titles in
 * tests/engine/dormant-titles.test.ts.
 *
 * In every fixture it is Alice's turn; her prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { ActionFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, currentBleed, currentIntercept, currentStealth, findMinion } from "../../src/engine/index.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = findMinion(state, id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

/** Alice's V1 is an Anarch with 3 blood, and nobody else holds a card. */
function game(edit: (s: GameState) => void): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  for (const s of state.seats) s.hand = [];
  Object.assign(must(state, "V1"), { sect: "anarch", blood: 3, disciplines: {} });
  Object.assign(must(state, "W"), { disciplines: {} });
  edit(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const offers = (engine: VtesEngine, prefix: string): string[] => ids(engine).filter((id) => id.startsWith(prefix));
const idle = (state: GameState): boolean => state.frames.every((f) => f.kind === "turn");
const action = (state: GameState): ActionFrame | undefined =>
  state.frames.find((f): f is ActionFrame => f.kind === "action");
const discards = (state: GameState, seat: string): number =>
  state.eventLog.filter((e) => e.type === "CardDiscarded" && e.seat === seat).length;

/** Take the first option that starts with `prefix`. */
function take(engine: VtesEngine, prefix: string): void {
  const id = offers(engine, prefix)[0];
  if (!id) throw new Error(`no ${prefix} for ${engine.decision()?.seat}: ${ids(engine).join(", ")}`);
  engine.choose(id);
}

/** Do nothing (a hand strike when a strike is due) until `stop` holds; the
 *  decision that `stop` was asked about is left open. */
function drive(engine: VtesEngine, stop: () => boolean): void {
  for (let i = 0; i < 300; i++) {
    if (stop()) return;
    const dp = engine.decision();
    if (!dp) throw new Error("the game ended first");
    const o = dp.options.map((x) => x.id);
    engine.choose(o.find((x) => x === "pass") ?? o.find((x) => x === "strike:hand") ?? o.find((x) => x === "end") ?? o[0]!);
  }
  throw new Error("that never happened");
}
const finish = (engine: VtesEngine): void => drive(engine, () => idle(engine.state));

/** Was `prefix` offered to anybody before the action ended? */
function offeredDuring(engine: VtesEngine, prefix: string): boolean {
  drive(engine, () => idle(engine.state) || offers(engine, prefix).length > 0);
  return !idle(engine.state);
}

const gear = (id: string, statics: PermanentInPlay["statics"], over: Partial<PermanentInPlay> = {}): PermanentInPlay => ({
  card: { id, name: id },
  locked: false,
  usedThisPhase: false,
  statics,
  tags: [],
  ...over,
});
/** A minion that always blocks at this stealth. */
const eyes = (m: MinionState): void => void m.attached.push(gear(`eyes-${m.id}`, { intercept: 3 }));

// ---------------------------------------------------------------------------

describe("Go Anarch (100840)", () => {
  const go = (edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      must(s, "V1").sect = "camarilla";
      s.seats[0]!.hand = [{ id: "g1", name: "Go Anarch" }, { id: "g2", name: "Go Anarch" }];
      edit(s);
    });
  const PLAY = "play:Go Anarch:";

  it("+1 stealth, undirected and free; the vampire becomes Anarch and unlocks", () => {
    const { state, engine } = go();
    take(engine, PLAY);
    drive(engine, () => action(state) !== undefined);
    const af = action(state)!;
    expect(af).toMatchObject({ directed: false, target: null });
    expect(currentStealth(state, af.actionId)).toBe(1);
    finish(engine);
    const v1 = must(state, "V1");
    expect(v1).toMatchObject({ sect: "anarch", printedSect: "camarilla", locked: false, blood: 3 });
    expect(v1.attached.map((p) => p.card.name)).toEqual(["Go Anarch"]);
    // It can act again, and not with the second copy.
    expect(offers(engine, "bleed:V1")).toHaveLength(1);
    expect(state.seats[0]!.hand.map((c) => c.name)).toContain("Go Anarch");
    expect(offers(engine, PLAY)).toEqual([]);
  });

  it("NEGATIVE: not offered to a titled vampire, an Anarch, an ally, or a vampire in torpor", () => {
    expect(offers(go().engine, PLAY).length).toBeGreaterThan(0);
    expect(offers(go((s) => (must(s, "V1").title = "primogen")).engine, PLAY)).toEqual([]);
    expect(offers(go((s) => (must(s, "V1").sect = "anarch")).engine, PLAY)).toEqual([]);
    expect(offers(go((s) => (must(s, "V1").inTorpor = true)).engine, PLAY)).toEqual([]);
    expect(offers(go((s) => (s.seats[0]!.minions = [makeAlly("A1", "Alice", 3)])).engine, PLAY)).toEqual([]);
  });

  it("blocked: no sect change, and the card is burned", () => {
    const { state, engine } = go((s) => eyes(must(s, "W")));
    take(engine, PLAY);
    drive(engine, () => offers(engine, "block:W").length > 0);
    engine.choose("block:W");
    finish(engine);
    expect(must(state, "V1")).toMatchObject({ sect: "camarilla", locked: true });
    expect(must(state, "V1").attached).toEqual([]);
    expect(state.seats[0]!.ashHeap?.map((c) => c.name)).toEqual(["Go Anarch"]);
  });

  it("a later sect change burns it", () => {
    const { state, engine } = go();
    take(engine, PLAY);
    finish(engine);
    engine.changeSect("V1", "sabbat");
    expect(must(state, "V1").attached).toEqual([]);
    expect(state.seats[0]!.ashHeap?.map((c) => c.name)).toEqual(["Go Anarch"]);
  });
});

describe("Galaric's Legacy (100798)", () => {
  const PLAY = "play:Galaric's Legacy:";
  const master = (edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      must(s, "V1").sect = "camarilla";
      Object.assign(must(s, "W"), { sect: "camarilla" });
      s.seats[0]!.hand = [{ id: "gl", name: "Galaric's Legacy" }, { id: "gl2", name: "Galaric's Legacy" }];
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("fixture");
      tf.phase = "master";
      tf.masterActionsLeft = 1;
      edit(s);
    });

  it("makes your vampire Anarch, and being a trifle gives another master phase action", () => {
    const { state, engine } = master((s) => s.seats[0]!.minions.push(makeMinion("V2", "Alice", { sect: "sabbat" })));
    engine.choose(offers(engine, PLAY).find((id) => id.includes(":V1"))!);
    drive(engine, () => engine.decision()!.window === "turn.master");
    expect(must(state, "V1")).toMatchObject({ sect: "anarch", printedSect: "camarilla" });
    expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual(["Galaric's Legacy"]);
    expect(state.eventLog.filter((e) => e.type === "MinionSectChanged")).toHaveLength(1);
    // The second copy: on V2, and no longer on V1.
    expect(offers(engine, PLAY).length).toBeGreaterThan(0);
    expect(offers(engine, PLAY).every((id) => id.includes(":V2"))).toBe(true);
    engine.changeSect("V1", "camarilla");
    expect(must(state, "V1").attached).toEqual([]);
  });

  it("a locked vampire is a legal target, and stays locked", () => {
    const { state, engine } = master((s) => (must(s, "V1").locked = true));
    take(engine, PLAY);
    drive(engine, () => must(state, "V1").attached.length > 0);
    expect(must(state, "V1")).toMatchObject({ sect: "anarch", locked: true });
  });

  it("NEGATIVE: not on a titled vampire, an Anarch, an ally, one in torpor, or another Methuselah's vampire", () => {
    const base = offers(master().engine, PLAY);
    expect(base.length).toBeGreaterThan(0);
    expect(base.every((id) => id.includes(":V1"))).toBe(true);
    expect(offers(master((s) => (must(s, "V1").title = "prince")).engine, PLAY)).toEqual([]);
    expect(offers(master((s) => (must(s, "V1").sect = "anarch")).engine, PLAY)).toEqual([]);
    expect(offers(master((s) => (must(s, "V1").inTorpor = true)).engine, PLAY)).toEqual([]);
    expect(offers(master((s) => (s.seats[0]!.minions = [makeAlly("A1", "Alice", 3)])).engine, PLAY)).toEqual([]);
  });
});

describe("Skullduggery (101796)", () => {
  const bleed = (discipline: string, edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      must(s, "V1").disciplines = { [discipline]: "basic" };
      s.seats[0]!.hand = [{ id: "sk", name: "Skullduggery" }];
      edit(s);
    });

  it.each([
    ["obf", 1, 1],
    ["pre", 0, 2],
    ["pro", 1, 1],
  ])("[%s] bleeds at stealth %i for %i", (discipline, stealth, amount) => {
    const { state, engine } = bleed(discipline);
    take(engine, `play:Skullduggery:basic:V1:${discipline}`);
    drive(engine, () => action(state) !== undefined);
    const af = action(state)!;
    expect(currentStealth(state, af.actionId)).toBe(stealth);
    expect(currentBleed(state, af)).toBe(amount);
    expect(af).toMatchObject({ directed: true, target: "Bob" });
    finish(engine);
    expect(state.seats[1]!.pool).toBe(10 - amount);
  });

  it("NEGATIVE: a vampire that isn't Anarch can't play it", () => {
    expect(offers(bleed("obf").engine, "play:Skullduggery").length).toBeGreaterThan(0);
    expect(offers(bleed("obf", (s) => (must(s, "V1").sect = "camarilla")).engine, "play:Skullduggery")).toEqual([]);
  });

  /** V1 is blocked by W. Was the card's maneuver offered in that combat? */
  function blocked(discipline: string): { state: GameState; engine: VtesEngine; maneuver: boolean } {
    const { state, engine } = bleed(discipline, (s) => {
      eyes(must(s, "W"));
      Object.assign(must(s, "V1"), { blood: 5 });
    });
    take(engine, `play:Skullduggery:basic:V1:${discipline}`);
    drive(engine, () => offers(engine, "block:W").length > 0);
    engine.choose("block:W");
    drive(engine, () => idle(state) || offers(engine, "maneuver:credit").length > 0);
    return { state, engine, maneuver: !idle(state) };
  }

  it("[obf]: an optional maneuver in the combat with the blocker", () => {
    const { state, engine, maneuver } = blocked("obf");
    expect(maneuver).toBe(true);
    expect(engine.decision()!.seat).toBe("Alice");
    // Optional.
    expect(ids(engine)).toContain("pass");
    finish(engine);
    expect(state.seats[1]!.pool).toBe(10);
  });

  it("NEGATIVE: [pro] has no maneuver, and [obf]'s isn't there in a later combat this turn", () => {
    expect(blocked("pro").maneuver).toBe(false);
    const { state, engine } = blocked("obf");
    finish(engine);
    must(state, "V1").locked = false;
    must(state, "W").locked = false;
    state.seats[0]!.hand = [];
    must(state, "V1").bledThisTurn = false;
    take(engine, "bleed:V1");
    drive(engine, () => offers(engine, "block:W").length > 0);
    engine.choose("block:W");
    const combats = state.eventLog.filter((e) => e.type === "CombatBegan").length;
    drive(engine, () => idle(state) || offers(engine, "maneuver:credit").length > 0);
    expect(state.eventLog.filter((e) => e.type === "CombatBegan").length).toBe(combats + 1);
    expect(idle(state)).toBe(true);
  });
});

describe("Border Skirmish (100240)", () => {
  const PLAY = "play:Border Skirmish:";
  const skirmish = (edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      s.seats[0]!.hand = [{ id: "bs", name: "Border Skirmish" }, { id: "x0", name: "Conditioning" }];
      s.seats[1]!.hand = [{ id: "b1", name: "Conditioning" }, { id: "b2", name: "Deflection" }];
      s.seats[1]!.library = [{ id: "b3", name: "Freak Drive" }];
      s.seats[2]!.hand = [{ id: "n1", name: "Conditioning" }];
      edit(s);
    });

  it("each other Methuselah discards 1 card at random and draws; not the acting one", () => {
    const { state, engine } = skirmish();
    take(engine, PLAY);
    drive(engine, () => action(state) !== undefined);
    const af = action(state)!;
    expect(currentStealth(state, af.actionId)).toBe(1);
    expect(af).toMatchObject({ directed: true, target: null, targetSeats: ["Bob", "Carol"] });
    finish(engine);
    expect(["Alice", "Bob", "Carol"].map((s) => discards(state, s))).toEqual([0, 1, 1]);
    // Replaced from the library at once (p. 7), if it has a card.
    expect(state.seats[1]!.hand).toHaveLength(2);
    expect(state.seats[1]!.library).toHaveLength(0);
    expect(state.seats[2]!.hand).toHaveLength(0);
  });

  it("is directed at every other Methuselah, so each may block (p. 25)", () => {
    const asked: string[] = [];
    const { state, engine } = skirmish((s) => {
      eyes(must(s, "W"));
      eyes(must(s, "N"));
    });
    take(engine, PLAY);
    drive(engine, () => {
      const seat = engine.decision()!.seat;
      if (offers(engine, "block:").length > 0 && !asked.includes(seat)) asked.push(seat);
      return idle(state);
    });
    expect(asked).toEqual(["Bob", "Carol"]);
    // The log names them all.
    const line = state.eventLog.map((e) => narrate(e, state)?.text ?? "").find((t) => t.includes("Bob and Carol"));
    expect(line).toBeDefined();
  });

  it("the actor unlocks at the end of the turn, not before", () => {
    const { state, engine } = skirmish();
    take(engine, PLAY);
    finish(engine);
    expect(must(state, "V1").locked).toBe(true);
    drive(engine, () => {
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.seat === "Bob";
    });
    expect(must(state, "V1").locked).toBe(false);
  });

  it("NEGATIVE: blocked, nobody discards and the actor stays locked", () => {
    const { state, engine } = skirmish((s) => eyes(must(s, "N")));
    take(engine, PLAY);
    drive(engine, () => offers(engine, "block:N").length > 0);
    engine.choose("block:N");
    drive(engine, () => {
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.seat === "Bob";
    });
    expect(["Bob", "Carol"].map((s) => discards(state, s))).toEqual([0, 0]);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("NEGATIVE: an empty hand and an ousted Methuselah are skipped", () => {
    const empty = skirmish((s) => (s.seats[1]!.hand = []));
    take(empty.engine, PLAY);
    finish(empty.engine);
    expect(["Bob", "Carol"].map((s) => discards(empty.state, s))).toEqual([0, 1]);

    const ousted = skirmish((s) => {
      s.seats[1]!.ousted = true;
      s.seats[1]!.minions = [];
    });
    take(ousted.engine, PLAY);
    drive(ousted.engine, () => action(ousted.state) !== undefined);
    expect(action(ousted.state)!.targetSeats).toEqual(["Carol"]);
    finish(ousted.engine);
    expect(["Bob", "Carol"].map((s) => discards(ousted.state, s))).toEqual([0, 1]);
  });

  it("NEGATIVE: only an Anarch can play it", () => {
    expect(offers(skirmish((s) => (must(s, "V1").sect = "sabbat")).engine, PLAY)).toEqual([]);
  });
});

describe("Smash and Grab (101809)", () => {
  const PLAY = "play:Smash and Grab:";
  const retainer = (id: string, life: number): PermanentInPlay => gear(id, {}, { tags: ["retainer"], life });
  const location = (id: string): PermanentInPlay => gear(id, {}, { tags: ["location"] });
  const smash = (discipline: string, edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      must(s, "V1").disciplines = { [discipline]: "basic" };
      s.seats[0]!.hand = [{ id: "sg", name: "Smash and Grab" }];
      edit(s);
    });

  it("[ani] burns a 2-life ally, at +1 stealth, directed at its controller", () => {
    const { state, engine } = smash("ani", (s) => s.seats[2]!.minions.push(makeAlly("A2", "Carol", 2)));
    expect(offers(engine, PLAY)).toHaveLength(1);
    take(engine, PLAY);
    drive(engine, () => action(state) !== undefined);
    expect(action(state)!).toMatchObject({ directed: true, target: "Carol" });
    expect(currentStealth(state, action(state)!.actionId)).toBe(1);
    finish(engine);
    expect(findMinion(state, "A2")).toBeFalsy();
  });

  it("[ani] takes 2 life from a 3-life ally, and burns a 1-life retainer", () => {
    const ally = smash("ani", (s) => s.seats[1]!.minions.push(makeAlly("A3", "Bob", 3)));
    take(ally.engine, PLAY);
    finish(ally.engine);
    expect(must(ally.state, "A3").blood).toBe(1);

    const held = smash("ani", (s) => must(s, "W").attached.push(retainer("r1", 1)));
    expect(offers(held.engine, PLAY)).toHaveLength(1);
    take(held.engine, PLAY);
    finish(held.engine);
    expect(must(held.state, "W").attached).toEqual([]);
    expect(held.state.seats[1]!.ashHeap?.map((c) => c.id)).toEqual(["r1"]);
  });

  it("NEGATIVE: [ani] isn't offered against your own ally or retainer, or a vampire", () => {
    const { engine } = smash("ani", (s) => {
      s.seats[0]!.minions.push(makeAlly("A0", "Alice", 2));
      must(s, "V1").attached.push(retainer("r0", 1));
    });
    expect(offers(engine, PLAY)).toEqual([]);
  });

  it("[dem] bleeds for 2 with no stealth", () => {
    const { state, engine } = smash("dem");
    take(engine, PLAY);
    drive(engine, () => action(state) !== undefined);
    expect(currentStealth(state, action(state)!.actionId)).toBe(0);
    finish(engine);
    expect(state.seats[1]!.pool).toBe(8);
  });

  it("[pot] burns a location of your prey or predator", () => {
    const { state, engine } = smash("pot", (s) => {
      s.seats[1]!.permanents.push(location("lb"));
      s.seats[2]!.permanents.push(location("lc"));
    });
    expect(offers(engine, PLAY)).toHaveLength(2);
    engine.choose(offers(engine, PLAY).find((id) => id.includes("lc"))!);
    drive(engine, () => action(state) !== undefined);
    expect(action(state)!).toMatchObject({ directed: true, target: "Carol" });
    finish(engine);
    expect(state.seats[2]!.permanents).toEqual([]);
    expect(state.seats[1]!.permanents).toHaveLength(1);
  });

  it("NEGATIVE: [pot] isn't offered against your own location, or one across the table", () => {
    const { engine } = smash("pot", (s) => {
      // Alice → Bob → Dave → Carol: Dave is neither her prey nor her predator.
      s.seats.splice(2, 0, { ...structuredClone(s.seats[2]!), id: "Dave", minions: [], permanents: [location("ld")] });
      s.seats[0]!.permanents.push(location("la"));
    });
    expect(offers(engine, "bleed:V1")).toHaveLength(1);
    expect(offers(engine, PLAY)).toEqual([]);
  });
});

describe("The Mole (101233)", () => {
  const PLAY = "play:The Mole:";
  /** Alice's V1 isn't an Anarch; Bob's W is, with one of the Disciplines. */
  const mole = (discipline: string, edit: (s: GameState) => void = () => {}) =>
    game((s) => {
      Object.assign(must(s, "V1"), { sect: "camarilla", capacity: 4 });
      Object.assign(must(s, "W"), { sect: "anarch", capacity: 7, disciplines: { [discipline]: "basic" } });
      s.seats[1]!.hand = [{ id: "tm", name: "The Mole" }];
      edit(s);
    });
  const during = (option: string, discipline: string, edit: (s: GameState) => void = () => {}): boolean => {
    const { engine } = mole(discipline, edit);
    take(engine, option);
    return offeredDuring(engine, PLAY);
  };
  const locked = (s: GameState): void => void (must(s, "W").locked = true);

  it("[ani] a locked vampire unlocks and attempts to block", () => {
    const { state, engine } = mole("ani", locked);
    take(engine, "bleed:V1");
    expect(offeredDuring(engine, PLAY)).toBe(true);
    take(engine, `${PLAY}basic:W:ani`);
    drive(engine, () => state.eventLog.some((e) => e.type === "BlockSucceeded"));
    expect(state.eventLog).toContainEqual(expect.objectContaining({ type: "BlockSucceeded", blocker: "W" }));
    finish(engine);
    expect(state.seats[1]!.pool).toBe(10);
  });

  it("[ani] unlocks a locked vampire that's already attempting to block [ANK 20181122-2]", () => {
    const { state, engine } = mole("ani", (s) => {
      locked(s);
      must(s, "W").awake = true;
    });
    take(engine, "bleed:V1");
    drive(engine, () => offers(engine, "block:W").length > 0);
    engine.choose("block:W");
    expect(offeredDuring(engine, PLAY)).toBe(true);
    take(engine, `${PLAY}basic:W:ani`);
    drive(engine, () => !must(state, "W").locked);
    drive(engine, () => state.eventLog.some((e) => e.type === "BlockSucceeded"));
  });

  it("[ani] is offered when an ally acts", () => {
    const ally = (s: GameState): void => {
      s.seats[0]!.minions = [makeAlly("A1", "Alice", 3)];
      locked(s);
    };
    expect(during("bleed:A1", "ani", ally)).toBe(true);
  });

  it("NEGATIVE: not when an anarch acts, not for a reactor that isn't one, and [ani] not when unlocked", () => {
    expect(during("bleed:V1", "ani", locked)).toBe(true);
    expect(during("bleed:V1", "ani", (s) => (locked(s), (must(s, "V1").sect = "anarch")))).toBe(false);
    expect(during("bleed:V1", "ani", (s) => (locked(s), (must(s, "W").sect = "sabbat")))).toBe(false);
    expect(during("bleed:V1", "ani")).toBe(false);
  });

  it("[cel] +1 intercept, not against a minion with Celerity", () => {
    // A hunt's +1 stealth is what makes the intercept needed (p. 26).
    const { state, engine } = mole("cel");
    take(engine, "hunt:V1");
    drive(engine, () => offers(engine, "block:W").length > 0);
    engine.choose("block:W");
    expect(offeredDuring(engine, PLAY)).toBe(true);
    const id = action(state)!.actionId;
    expect(currentIntercept(state, id, "W")).toBe(0);
    take(engine, `${PLAY}basic:W:cel`);
    drive(engine, () => currentIntercept(state, id, "W") === 1);

    const tries = (celerity: boolean): boolean => {
      const g = mole("cel", (s) => (must(s, "V1").disciplines = celerity ? { cel: "basic" } : {}));
      take(g.engine, "hunt:V1");
      drive(g.engine, () => offers(g.engine, "block:W").length > 0);
      g.engine.choose("block:W");
      return offeredDuring(g.engine, PLAY);
    };
    expect(tries(false)).toBe(true);
    expect(tries(true)).toBe(false);
  });

  it("[dom] locks this vampire, and the younger vampire's bleed fails, unblocked", () => {
    const { state, engine } = mole("dom");
    take(engine, "bleed:V1");
    expect(offeredDuring(engine, PLAY)).toBe(true);
    take(engine, `${PLAY}basic:W:dom`);
    finish(engine);
    expect(must(state, "W").locked).toBe(true);
    expect(state.seats[1]!.pool).toBe(10);
    expect(state.eventLog).toContainEqual(expect.objectContaining({ type: "ActionResolved", success: false }));
    // Not blocked [LSJ 20070219].
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded" || e.type === "CombatBegan")).toBe(false);
    // It reached resolution, so V1 can't bleed again [ANK 20211015].
    must(state, "V1").locked = false;
    expect(offers(engine, "hunt:V1")).toHaveLength(1);
    expect(offers(engine, "bleed:V1")).toEqual([]);
  });

  it("[dom] isn't a block, so Freak Drive's superior isn't offered after it", () => {
    const withDrive = (s: GameState): void => {
      must(s, "V1").disciplines = { for: "superior" };
      s.seats[0]!.hand = [{ id: "fd", name: "Freak Drive" }];
    };
    const { engine } = mole("dom", withDrive);
    take(engine, "bleed:V1");
    drive(engine, () => offers(engine, PLAY).length > 0);
    take(engine, `${PLAY}basic:W:dom`);
    expect(offeredDuring(engine, "play:Freak Drive:superior")).toBe(false);

    // Control: blocked by the same vampire, it is.
    const control = mole("dom", withDrive);
    take(control.engine, "bleed:V1");
    drive(control.engine, () => offers(control.engine, "block:W").length > 0);
    control.engine.choose("block:W");
    expect(offeredDuring(control.engine, "play:Freak Drive:superior")).toBe(true);
  });

  it("NEGATIVE: [dom] not for an equal capacity, an ally, a bleed of someone else, or a locked vampire", () => {
    expect(during("bleed:V1", "dom")).toBe(true);
    expect(during("bleed:V1", "dom", (s) => (must(s, "V1").capacity = 7))).toBe(false);
    expect(during("bleed:A1", "dom", (s) => (s.seats[0]!.minions = [makeAlly("A1", "Alice", 3)]))).toBe(false);
    expect(during("bleed:V1", "dom", locked)).toBe(false);
    expect(during("hunt:V1", "dom")).toBe(false);
    // Bob's hand moves to Carol's N: Alice still bleeds Bob.
    const other = (s: GameState): void => {
      Object.assign(must(s, "N"), { sect: "anarch", capacity: 7, disciplines: { dom: "basic" } });
      s.seats[2]!.hand = s.seats[1]!.hand;
      s.seats[1]!.hand = [];
    };
    expect(during("bleed:V1", "dom", other)).toBe(false);
  });

  it("NEGATIVE: [dom] not while a block is attempted, or after one succeeds [ANK 20260316] [LSJ 20041022]", () => {
    const { state, engine } = mole("dom");
    take(engine, "bleed:V1");
    drive(engine, () => offers(engine, "block:M").length > 0);
    expect(offers(engine, PLAY).length).toBeGreaterThan(0);
    engine.choose("block:M");
    expect(offeredDuring(engine, PLAY)).toBe(false);
    expect(state.eventLog.some((e) => e.type === "BlockSucceeded")).toBe(true);
  });
});
