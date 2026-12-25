/**
 * Bundle C, wave 137 — maneuvers, the round's end and the hunt
 * (docs/brujah-antitribu-design.md §9).
 *
 * Alacrity (100036), Survivalist (101910), Pulled Fangs (101515),
 * Mistaken Identity (101227). Owner answers 2026-12-13 (§9.5): "cannot
 * hunt" bars every hunt; Pulled Fangs' 1 damage has no prevention window;
 * Survivalist's maneuver is for that round; the burn action is undirected.
 */
import { describe, expect, it } from "vitest";
import type { CombatFrame, GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function combat(state: GameState): CombatFrame {
  const f = state.frames.find((x) => x.kind === "combat");
  if (!f || f.kind !== "combat") throw new Error("no combat frame");
  return f;
}
const hasCombat = (state: GameState): boolean => state.frames.some((f) => f.kind === "combat");
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
/** Pass (else the first option) until a decision offers `prefix`. */
function walkTo(engine: VtesEngine, prefix: string, stop: () => boolean = () => false, limit = 80): boolean {
  for (let i = 0; i < limit; i++) {
    const dp = engine.decision();
    if (!dp) return false;
    if (dp.options.some((o) => o.id.startsWith(prefix))) return true;
    if (stop()) return false;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
  return false;
}
/** Take the first option starting with `prefix` for whoever is asked. */
function take(engine: VtesEngine, prefix: string): void {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} for ${dp.seat}: ${dp.options.map((x) => x.id).join(", ")}`);
  runTrace(engine, [[dp.seat, o.id]]);
}
/** Pass everything until Alice's minion phase is back on top. */
function settleBack(engine: VtesEngine, state: GameState, windows: string[] = []): void {
  for (let i = 0; i < 80; i++) {
    const dp = engine.decision();
    if (!dp) return;
    windows.push(dp.window);
    if (dp.window === "turn.minion" && state.frames.length === 1) return;
    const pick = dp.options.find((o) => o.id === "pass") ?? dp.options[0]!;
    runTrace(engine, [[dp.seat, pick.id]]);
  }
}
/** An ally in play the way the engine builds one: its card rides as a
 *  self-attached entry carrying the real handler's statics. */
function ally(state: GameState, seat: number, id: string, name: string, over: Partial<MinionState> = {}): MinionState {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  const self: PermanentInPlay = {
    card: { id, name },
    locked: false,
    usedThisPhase: false,
    statics: h.permanentStatics ?? {},
    tags: h.permanentTags ?? [],
  };
  const m = makeAlly(id, state.seats[seat]!.id, 1, { name, attached: [self], ...over });
  state.seats[seat]!.minions.push(m);
  return m;
}
/** A Pulled Fangs on `m`, as the card leaves it (`entryOf` reads the real one). */
function fangsOn(m: MinionState, id = "pf"): PermanentInPlay {
  const p: PermanentInPlay = {
    card: { id, name: "Pulled Fangs" },
    controller: "Alice",
    owner: "Alice",
    locked: false,
    usedThisPhase: false,
    statics: { cannotHunt: true, torporIfMustHunt: true },
    tags: ["Pulled Fangs"],
  };
  m.attached.push(p);
  return p;
}
const BA = "Brujah antitribu";

/**
 * Alice's V1 bleeds Bob; Bob's M attempts the block. Stops with the
 * attempt open (Alice to answer it), or, with `toCombat`, with the
 * resulting combat's BEFORE RANGE window open.
 */
function bleedBlocked(
  tweak: (state: GameState) => void,
  toCombat: boolean,
): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(find(state, "V1"), { blood: 4, strength: 1, clan: BA, sect: "sabbat" });
  Object.assign(find(state, "M"), { blood: 4, strength: 1 });
  tweak(state);
  const engine = new VtesEngine(state, testRegistry);
  runTrace(engine, [
    ["Alice", "bleed:V1"],
    ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ["Alice", "pass"], ["Bob", "block:M"],
  ]);
  if (toCombat) runTrace(engine, [["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"]]);
  return { state, engine };
}
/** M carries +2 intercept, so +1 stealth is needed and the block still lands. */
function interceptTwo(state: GameState): void {
  find(state, "M").attached.push({
    card: { id: "ix", name: "Fixture Intercept" },
    locked: false,
    usedThisPhase: false,
    statics: { intercept: 2 },
    tags: [],
  });
}

// ---------------------------------------------------------------------------

describe("Alacrity (100036)", () => {
  function play(level: "basic" | "superior"): { state: GameState; engine: VtesEngine } {
    const { state, engine } = bleedBlocked((s) => {
      find(s, "V1").disciplines = { cel: level };
      s.seats[0]!.hand.push({ id: "al", name: "Alacrity" });
      interceptTwo(s);
    }, false);
    expect(walkTo(engine, `play:Alacrity:${level}`)).toBe(true);
    take(engine, `play:Alacrity:${level}`);
    expect(walkTo(engine, "maneuver:", () => hasCombat(engine.state) && combat(engine.state).step !== "beforeRange")).toBe(
      level === "superior",
    );
    return { state, engine };
  }

  it("superior: +1 stealth, and blocked anyway, a maneuver in the first round", () => {
    const { state, engine } = play("superior");
    const cf = combat(state);
    expect(cf.round).toBe(1);
    expect(cf.roundManeuvers?.acting ?? 0).toBe(1);
    // A round credit, not a combat-long one.
    expect(cf.maneuverCredits.acting).toBe(0);
    expect(engine.decision()!.seat).toBe("Alice");
    take(engine, "maneuver:credit");
    expect(cf.range).toBe("long");
    expect(cf.roundManeuvers?.acting ?? 0).toBe(0);
    // Alacrity cost 2 blood.
    expect(find(state, "V1").blood).toBe(2);
  });

  it("NEGATIVE SPACE: basic gives the stealth and no maneuver", () => {
    const { state } = play("basic");
    expect(hasCombat(state)).toBe(true);
    expect(combat(state).roundManeuvers?.acting ?? 0).toBe(0);
    expect(combat(state).maneuverCredits.acting).toBe(0);
  });

  it("NEGATIVE SPACE: an unspent first-round maneuver is gone in round 2", () => {
    const { state, engine } = play("superior");
    const cf = combat(state);
    // Decline it, and give Alice a press so a second round happens.
    cf.pressesCombat.acting = 1;
    expect(walkTo(engine, "press:continue", () => !hasCombat(state))).toBe(true);
    take(engine, "press:continue");
    walkTo(engine, "@never", () => !hasCombat(state) || (cf.round === 2 && cf.step === "range"));
    expect(cf.round).toBe(2);
    expect(cf.roundManeuvers?.acting ?? 0).toBe(0);
    expect(ids(engine)).not.toContain("maneuver:credit");
  });

  it("NEGATIVE SPACE: superior on an action that is not blocked grants nothing", () => {
    const { state, engine } = bleedBlocked((s) => {
      find(s, "V1").disciplines = { cel: "superior" };
      s.seats[0]!.hand.push({ id: "al", name: "Alacrity" });
    }, false);
    // M has no intercept bonus: +1 stealth beats the block.
    take(engine, "play:Alacrity:superior");
    walkTo(engine, "@never", () => hasCombat(state) || state.frames.length === 1);
    expect(hasCombat(state)).toBe(false);
    expect(state.eventLog.some((e) => e.type === "RangeSet")).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Survivalist (101910)", () => {
  it("locks before range to give a Brujah antitribu combatant a maneuver this round", () => {
    const { state, engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist");
    }, true);
    const cf = combat(state);
    expect(cf.step).toBe("beforeRange");
    expect(ids(engine)).toContain("ability:Survivalist:S:maneuver:V1");
    runTrace(engine, [["Alice", "ability:Survivalist:S:maneuver:V1"]]);
    expect(find(state, "S").locked).toBe(true);
    expect(cf.roundManeuvers?.acting ?? 0).toBe(1);
    expect(cf.maneuverCredits.acting).toBe(0);
    expect(walkTo(engine, "maneuver:credit")).toBe(true);
    // Locked now: it is not offered again.
    expect(ids(engine).some((i) => i.startsWith("ability:Survivalist"))).toBe(false);
  });

  it("works the turn he is recruited [ANK 20180517]", () => {
    const { engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist", { cannotActThisTurn: true });
    }, true);
    expect(ids(engine)).toContain("ability:Survivalist:S:maneuver:V1");
  });

  it("NEGATIVE SPACE: not for a combatant of another clan", () => {
    const { engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist");
      find(s, "V1").clan = "Brujah";
    }, true);
    expect(ids(engine).some((i) => i.startsWith("ability:Survivalist"))).toBe(false);
  });

  it("NEGATIVE SPACE: not while he is locked", () => {
    const { engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist", { locked: true });
    }, true);
    expect(ids(engine).some((i) => i.startsWith("ability:Survivalist"))).toBe(false);
  });

  it("NEGATIVE SPACE: not for another Methuselah's Brujah antitribu", () => {
    const { state, engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist");
      find(s, "V1").clan = "Brujah";
      find(s, "M").clan = BA;
    }, true);
    for (let i = 0; i < 4 && combat(state).step === "beforeRange"; i++) {
      const dp = engine.decision()!;
      expect(dp.options.some((o) => o.id.startsWith("ability:Survivalist"))).toBe(false);
      runTrace(engine, [[dp.seat, "pass"]]);
    }
  });

  it("NEGATIVE SPACE: not outside combat (an action window)", () => {
    const { engine } = bleedBlocked((s) => {
      ally(s, 0, "S", "Survivalist");
    }, false);
    expect(ids(engine).some((i) => i.startsWith("ability:Survivalist"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe("Pulled Fangs (101515)", () => {
  /** In combat (V1 vs M) with `mine` damage dealt by V1 and `theirs` by M. */
  function armed(mine: number, theirs: number, tweak: (s: GameState) => void = () => {}) {
    const { state, engine } = bleedBlocked((s) => {
      s.seats[0]!.hand.push({ id: "pf", name: "Pulled Fangs" });
      tweak(s);
    }, true);
    const cf = combat(state);
    cf.range = "close";
    cf.damageTakenThisRound = { acting: theirs, opposing: mine };
    return { state, engine, cf };
  }
  const offered = (engine: VtesEngine, state: GameState): boolean =>
    walkTo(engine, "play:Pulled Fangs", () => !hasCombat(state));

  it("goes on the opposing vampire at the round's end and inflicts 1 damage", () => {
    const { state, engine } = armed(2, 0);
    expect(offered(engine, state)).toBe(true);
    const before = find(state, "M").blood;
    take(engine, "play:Pulled Fangs:basic");
    walkTo(engine, "@never", () => !state.frames.some((f) => f.kind === "cardPlay"));
    const m = find(state, "M");
    const fangs = m.attached.find((p) => p.card.name === "Pulled Fangs");
    expect(fangs?.statics.cannotHunt).toBe(true);
    expect(fangs?.statics.torporIfMustHunt).toBe(true);
    expect(fangs?.controller).toBe("Alice");
    // 1 damage, mended with 1 blood; no prevention window opened for it.
    expect(m.blood).toBe(before - 1);
    expect(m.inTorpor).toBe(false);
    expect(state.eventLog).toContainEqual({
      type: "DamageInflicted", minion: "M", amount: 1, source: "V1", aggravated: false,
    });
  });

  it("the 1 damage sends a vampire with no blood left to torpor, card and all", () => {
    const { state, engine } = armed(2, 0);
    expect(offered(engine, state)).toBe(true);
    find(state, "M").blood = 0;
    take(engine, "play:Pulled Fangs:basic");
    walkTo(engine, "@never", () => !state.frames.some((f) => f.kind === "cardPlay"));
    const m = find(state, "M");
    expect(m.inTorpor).toBe(true);
    expect(m.attached.some((p) => p.card.name === "Pulled Fangs")).toBe(true);
  });

  it("NEGATIVE SPACE: not at long range", () => {
    const { state, engine, cf } = armed(2, 0);
    cf.range = "long";
    expect(offered(engine, state)).toBe(false);
  });

  it("NEGATIVE SPACE: not on equal damage, nor when the opponent dealt more", () => {
    const a = armed(1, 1);
    expect(offered(a.engine, a.state)).toBe(false);
    const b = armed(0, 2);
    expect(offered(b.engine, b.state)).toBe(false);
  });

  it("NEGATIVE SPACE: not by a minion going to torpor", () => {
    const { state, engine } = armed(2, 0);
    find(state, "V1").inTorpor = true;
    expect(offered(engine, state)).toBe(false);
  });

  it("NEGATIVE SPACE: not against an ally — it goes on a VAMPIRE", () => {
    const { state, engine } = armed(2, 0, (s) => { find(s, "M").kind = "ally"; });
    expect(offered(engine, state)).toBe(false);
  });

  it("NEGATIVE SPACE: a vampire can have only one Pulled Fangs", () => {
    const { state, engine } = armed(2, 0, (s) => { fangsOn(find(s, "M"), "old"); });
    expect(offered(engine, state)).toBe(false);
  });
});

describe("Pulled Fangs — the hunt", () => {
  /** Bob's minion phase, M carrying Pulled Fangs, W the twin without. */
  function bobsTurn(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    const tf = state.frames[0]!;
    if (tf.kind === "turn") tf.seat = "Bob";
    fangsOn(find(state, "M"));
    tweak(state);
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("the attached vampire cannot make a basic hunt; the twin can", () => {
    const { engine } = bobsTurn();
    expect(ids(engine)).not.toContain("hunt:M");
    expect(ids(engine)).toContain("bleed:M");
    expect(ids(engine)).toContain("hunt:W");
  });

  it("nor a hunt ACTION CARD (owner, 2026-12-13): Psychophagia is refused", () => {
    const { engine } = bobsTurn((s) => {
      Object.assign(find(s, "M"), { clan: "Hecata", blood: 2, capacity: 8 });
      Object.assign(find(s, "W"), { clan: "Hecata", blood: 2, capacity: 8 });
      s.seats[1]!.hand.push({ id: "ps", name: "Psychophagia" });
      s.seats[0]!.ashHeap = [{ id: "aA", name: "Political Ally" }];
    });
    const o = ids(engine);
    expect(o.some((i) => i.startsWith("play:Psychophagia") && i.includes(":W:"))).toBe(true);
    expect(o.some((i) => i.startsWith("play:Psychophagia") && i.includes(":M:"))).toBe(false);
  });

  it("with no blood, it goes to torpor instead of hunting", () => {
    const { state, engine } = bobsTurn((s) => { find(s, "M").blood = 0; });
    engine.decision();
    expect(find(state, "M").inTorpor).toBe(true);
    // The rest of the phase goes on as normal.
    expect(ids(engine)).toContain("bleed:W");
  });

  it("NEGATIVE SPACE: a LOCKED vampire with no blood owes no action and stays", () => {
    const { state, engine } = bobsTurn((s) => { Object.assign(find(s, "M"), { blood: 0, locked: true }); });
    engine.decision();
    expect(find(state, "M").inTorpor).toBe(false);
  });

  it("NEGATIVE SPACE: not in another Methuselah's minion phase", () => {
    const { state, engine } = bobsTurn((s) => {
      const tf = s.frames[0]!;
      if (tf.kind === "turn") tf.seat = "Alice";
      find(s, "M").blood = 0;
    });
    engine.decision();
    expect(find(state, "M").inTorpor).toBe(false);
  });

  it("NEGATIVE SPACE: a twin with no blood and no Pulled Fangs must hunt", () => {
    const { state, engine } = bobsTurn((s) => { find(s, "W").blood = 0; });
    expect(ids(engine)).toContain("hunt:W");
    expect(find(state, "W").inTorpor).toBe(false);
  });
});

describe("Pulled Fangs — burned by two +1 stealth actions", () => {
  function setUp(): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { blood: 3 }));
    fangsOn(find(state, "M"));
    return { state, engine: new VtesEngine(state, testRegistry) };
  }

  it("one action adds a counter; the second, by another vampire, burns it", () => {
    const { state, engine } = setUp();
    const fangs = (): PermanentInPlay | undefined =>
      find(state, "M").attached.find((p) => p.card.name === "Pulled Fangs");
    expect(ids(engine)).toContain("act:Pulled Fangs:pf:burn:V1");
    take(engine, "act:Pulled Fangs:pf:burn:V1");
    // Directed at Bob, who controls the vampire that has it (p. 25).
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.target).toBe("Bob");
    settleBack(engine, state);
    expect(fangs()?.counters).toBe(1);
    // V1 has used its action on this copy (p. 20).
    expect(ids(engine)).not.toContain("act:Pulled Fangs:pf:burn:V1");
    take(engine, "act:Pulled Fangs:pf:burn:V2");
    settleBack(engine, state);
    expect(fangs()).toBeUndefined();
  });

  it("is offered to any vampire, the bearer's own Methuselah included", () => {
    const { state } = setUp();
    const tf = state.frames[0]!;
    if (tf.kind === "turn") tf.seat = "Bob";
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine)).toContain("act:Pulled Fangs:pf:burn:M");
    expect(ids(engine)).toContain("act:Pulled Fangs:pf:burn:W");
  });

  it("NEGATIVE SPACE: not to an ally", () => {
    const { state } = setUp();
    state.seats[0]!.minions.push(makeAlly("AL", "Alice", 2));
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine)).not.toContain("act:Pulled Fangs:pf:burn:AL");
  });
});

// ---------------------------------------------------------------------------

describe("Mistaken Identity (101227) — fixture Ventrue antitribu", () => {
  function hunt(
    clan: string,
    action = "hunt:V1",
    tweak: (s: GameState) => void = () => {},
  ): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    Object.assign(find(state, "V1"), { clan, blood: 2, capacity: 6 });
    state.seats[1]!.hand.push({ id: "mi", name: "Mistaken Identity" });
    tweak(state);
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", action]]);
    return { state, engine };
  }
  const offered = (engine: VtesEngine, state: GameState): boolean =>
    walkTo(engine, "play:Mistaken Identity", () => state.frames.length === 1);

  it("the hunt fails and the hunter goes to torpor; the after-action window opens", () => {
    // Zephyr ("only usable after resolution of an unsuccessful action") in
    // the hunter's hand is what makes the after-action window open
    // (docs/meialua-ideas-design.md §2.2) — and proves it does [ANK 20221205].
    const { state, engine } = hunt("Ventrue antitribu", "hunt:V1", (s) => {
      find(s, "V1").disciplines = { cel: "basic" };
      s.seats[0]!.hand.push({ id: "ze", name: "Zephyr" });
    });
    expect(offered(engine, state)).toBe(true);
    const w = find(state, "W");
    take(engine, "play:Mistaken Identity:basic:W");
    const af = state.frames.find((f) => f.kind === "action");
    expect(walkTo(engine, "play:Zephyr", () => state.frames.length === 1)).toBe(true);
    expect(engine.decision()!.window).toBe("action.afterResolution");
    const v1 = find(state, "V1");
    expect(v1.inTorpor).toBe(true);
    // Failed: no blood gained, and NOT blocked [LSJ 20070219].
    expect(v1.blood).toBe(2);
    expect(af?.kind === "action" && af.blockedBy).toBe(null);
    expect(state.eventLog).toContainEqual({ type: "ActionResolved", actionId: "action-1", success: false });
    // The reaction cost 1 blood.
    expect(w.blood).toBe(2);
  });

  it("NEGATIVE SPACE: not for another clan's hunt", () => {
    const { state, engine } = hunt("Ventrue");
    expect(offered(engine, state)).toBe(false);
    expect(find(state, "V1").blood).toBe(3);
  });

  it("NEGATIVE SPACE: not for a Ventrue antitribu's bleed", () => {
    const { state, engine } = hunt("Ventrue antitribu", "bleed:V1");
    expect(offered(engine, state)).toBe(false);
  });

  it("NEGATIVE SPACE: not while a block is being attempted [ANK 20260316]", () => {
    const { state, engine } = hunt("Ventrue antitribu");
    // A hunt is undirected: the prey may try to block (p. 25).
    expect(walkTo(engine, "block:M", () => state.frames.length === 1)).toBe(true);
    take(engine, "block:M");
    for (let i = 0; i < 6; i++) {
      const dp = engine.decision();
      if (!dp || !state.frames.some((f) => f.kind === "blockAttempt")) break;
      expect(dp.options.some((o) => o.id.startsWith("play:Mistaken Identity"))).toBe(false);
      runTrace(engine, [[dp.seat, "pass"]]);
    }
  });
});
