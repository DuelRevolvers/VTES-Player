/**
 * Wave 122 — Keepers of Tradition titles and protection
 * (docs/keepers-of-tradition-design.md §3).
 *
 * Rafael de Corazon (201151), Hardestadt (200568), Approximation of
 * Loyalty (100078), Martinelli's Ring (101174). Every clause is tested in
 * both directions; each crypt ability is the REAL compiled entry.
 */
import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { buildHandlerRegistry, cardSpecs } from "../../src/cards/effects/cards.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import registry from "../../src/cards/registry.json";

const handlers = buildHandlerRegistry();

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function asVampire(m: MinionState, cryptName: string): MinionState {
  const entry = handlers[cryptName]?.cryptEntry?.();
  if (!entry) throw new Error(`no crypt entry for ${cryptName}`);
  m.attached.push({
    card: { id: m.id, name: cryptName },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: entry.statics,
    tags: entry.tags,
  });
  return m;
}
/** A card on a minion, its statics read off the compiled spec. */
function onMinion(m: MinionState, id: string, name: string): PermanentInPlay {
  const spec = cardSpecs.find((s) => s.name === name);
  if (!spec?.permanent) throw new Error(`no permanent spec for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    controller: m.controller,
    owner: m.controller,
    locked: false,
    usedThisPhase: false,
    statics: spec.permanent.statics ?? {},
    tags: spec.permanent.tags ?? [],
  };
  m.attached.push(p);
  return p;
}
function unlockPhase(state: GameState, seat: string): GameState {
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  tf.seat = seat;
  tf.phase = "unlock";
  tf.unlockDone = false;
  tf.edgeDone = false;
  tf.unlockAbilitiesDone = false;
  tf.unlockOthersDone = [];
  delete tf.contestsDone;
  delete tf.contestsHandled;
  return state;
}
const yielded = (state: GameState, id: string) =>
  state.eventLog.some((e) => e.type === "TitleYielded" && e.minion === id);

// ---------------------------------------------------------------------------
// Rafael de Corazon and Hardestadt — the forced yield
// ---------------------------------------------------------------------------

describe("Rafael de Corazon and Hardestadt — a rival must yield", () => {
  /** Alice's `R` holds the Inner Circle title of `clan`; Bob's `X` claims
   *  the same one. Bob's unlock phase is next. */
  function contest(clan: string, cryptName: string | null, over: Partial<MinionState> = {}): GameState {
    const state = threeSeatGame();
    const r = makeMinion("R", "Alice", { clan, title: "innerCircle", capacity: 11, blood: 5, ...over });
    if (cryptName) asVampire(r, cryptName);
    state.seats[0]!.minions.push(r);
    state.seats[1]!.minions.push(
      makeMinion("X", "Bob", { clan, title: "innerCircle", capacity: 9, blood: 4 }),
    );
    unlockPhase(state, "Bob");
    return state;
  }

  it("Rafael: the rival yields in their unlock phase, with no question", () => {
    const state = contest("Toreador", "Rafael de Corazon (G4)");
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(yielded(state, "X")).toBe(true);
    expect(must(state, "X").titleContest).toBeUndefined();
    expect(ids(engine).some((i) => i.includes(":yield"))).toBe(false);
  });

  it("…and a plain Inner Circle rival in Rafael's place leaves the choice — the control", () => {
    const state = contest("Toreador", null);
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((i) => i.includes(":yield"))).toBe(true);
    expect(yielded(state, "X")).toBe(false);
  });

  it("…and a TORPID Rafael still forces it: a passive ability works in torpor [LSJ 20011022]", () => {
    const state = contest("Toreador", "Rafael de Corazon (G4)", { inTorpor: true });
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(yielded(state, "X")).toBe(true);
    expect(ids(engine).some((i) => i.includes(":yield"))).toBe(false);
  });

  it("…and Rafael himself is still asked in HIS unlock phase", () => {
    // "Any vampire contesting Rafael's title" — Rafael is not one.
    const state = contest("Toreador", "Rafael de Corazon (G4)");
    unlockPhase(state, "Alice");
    const engine = new VtesEngine(state, testRegistry);
    expect(ids(engine).some((i) => i.includes(":yield"))).toBe(true);
    expect(yielded(state, "R")).toBe(false);
  });

  it("Hardestadt: the same clause for the Ventrue Inner Circle", () => {
    const state = contest("Ventrue", "Hardestadt (G4)");
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(yielded(state, "X")).toBe(true);
  });

  it("…and the clause is keyed on the TITLE: a Toreador Inner Circle rival is untouched", () => {
    const state = contest("Ventrue", "Hardestadt (G4)");
    must(state, "X").clan = "Toreador"; // a different title (p. 41)
    must(state, "X").titleContest = { title: "innerCircle", city: null } as never;
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(yielded(state, "X")).toBe(false);
  });

  it("their printed bleed and strength", () => {
    const rafael = handlers["Rafael de Corazon (G4)"]!.cryptEntry!().statics;
    const hardestadt = handlers["Hardestadt (G4)"]!.cryptEntry!().statics;
    expect(rafael).toMatchObject({ bleed: 2, rivalsMustYieldTitle: true });
    expect(rafael.strength).toBeUndefined();
    expect(hardestadt).toMatchObject({ bleed: 1, strength: 2, rivalsMustYieldTitle: true });
  });
});

// ---------------------------------------------------------------------------
// Approximation of Loyalty
// ---------------------------------------------------------------------------

describe("Approximation of Loyalty", () => {
  /** Alice's V1 (capacity 8, superior Presence) bleeds Bob. Bob's W is
   *  capacity 5, his M capacity 7, and A1 is his ally. */
  function table(over: Partial<MinionState> = {}): GameState {
    const state = threeSeatGame();
    Object.assign(state.seats[0]!.minions[0]!, {
      capacity: 8,
      blood: 5,
      disciplines: { pre: "superior", dom: "basic" },
      ...over,
    });
    must(state, "M").capacity = 7;
    state.seats[1]!.minions.push(makeAlly("A1", "Bob", 3));
    state.seats[0]!.hand.push({ id: "ax1", name: "Approximation of Loyalty" });
    return state;
  }
  const basicTargets = (engine: VtesEngine) =>
    ids(engine)
      .filter((i) => i.startsWith("play:Approximation of Loyalty:basic:V1:"))
      .map((i) => i.split(":")[4]);

  it("basic: offers a capacity-6-or-less vampire or an ally, never an older vampire", () => {
    const engine = new VtesEngine(table(), testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    const t = basicTargets(engine);
    expect(t).toContain("W"); // capacity 5
    expect(t).toContain("A1"); // an ally
    expect(t).toContain("N"); // Carol's capacity 5
    expect(t).not.toContain("M"); // capacity 7
    expect(t).not.toContain("V1"); // the actor
  });

  it("NEGATIVE SPACE: it costs 1 blood, so an actor with none is offered neither mode (0.12.26)", () => {
    const state = table();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(basicTargets(engine).length).toBeGreaterThan(0); // the positive control
    // Until 0.12.26 the handler never read its cost.
    state.seats[0]!.minions[0]!.blood = 0;
    expect(ids(engine).some((i) => i.startsWith("play:Approximation of Loyalty"))).toBe(false);
  });

  it("basic: the chosen minion cannot block, and another can", () => {
    const engine = new VtesEngine(table(), testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "play:Approximation of Loyalty:basic:V1:W"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
    ]);
    const o = ids(engine);
    expect(o).toContain("block:M");
    expect(o).not.toContain("block:W");
  });

  it("requires capacity 7 or more: a capacity-6 actor is offered neither mode", () => {
    const engine = new VtesEngine(table({ capacity: 6 }), testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(ids(engine).some((i) => i.startsWith("play:Approximation"))).toBe(false);
    // The control: the window is open — Conditioning (Dominate) is offered.
    expect(ids(engine).some((i) => i.startsWith("play:Conditioning"))).toBe(true);
  });

  it("basic goes once a regular action modifier is played [ANK 20190425]", () => {
    const state = table();
    state.seats[0]!.hand.push({ id: "cd1", name: "Conditioning" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(basicTargets(engine).length).toBeGreaterThan(0); // the control
    runTrace(engine, [
      ["Alice", "play:Conditioning:basic:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(basicTargets(engine)).toEqual([]);
  });

  it("basic survives another as-announced card (Seduction) [ANK 20190425]", () => {
    const state = table();
    state.seats[0]!.hand.push({ id: "sd1", name: "Seduction" });
    must(state, "W").capacity = 3; // younger than V1, a Seduction target
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "play:Seduction:basic:V1:W"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    expect(engine.decision()!.seat).toBe("Alice");
    expect(basicTargets(engine).length).toBeGreaterThan(0);
  });

  /** Bleed Bob, nobody blocks, and Bob's W plays Deflection. Returns every
   *  option Alice is offered before and after her answer to it. */
  function deflected(state: GameState, cancel: boolean) {
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const before: string[] = [];
    const after: string[] = [];
    let deflection = false;
    let answered = false;
    for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "action"); i++) {
      const dp = engine.decision()!;
      const o = dp.options.map((x) => x.id);
      if (dp.seat === "Alice") (answered ? after : before).push(...o);
      let pick = o.includes("pass") ? "pass" : o[0]!;
      if (!deflection && dp.seat === "Bob") {
        const d = o.find((x) => x.startsWith("play:Deflection:basic:W"));
        if (d) [pick, deflection] = [d, true];
      } else if (deflection && !answered && dp.seat === "Alice") {
        answered = true;
        const sup = o.find((x) => x.startsWith("play:Approximation of Loyalty:superior:V1"));
        if (cancel && sup) pick = sup;
        after.push(...o); // the answer itself is asked "after" Deflection
      }
      runTrace(engine, [[dp.seat, pick]]);
    }
    expect(deflection).toBe(true);
    return { before, after, engine };
  }

  it("superior: cancels a reaction played by a capacity-6-or-less vampire", () => {
    const state = table();
    const { before, after } = deflected(state, true);
    expect(after).toContain("play:Approximation of Loyalty:superior:V1:ax1");
    expect(state.eventLog.some((e) => e.type === "CardCanceled" && e.cardId === "d1")).toBe(true);
    // Deflection never redirected the bleed: it lands on Bob, not Carol.
    expect(state.seats[1]!.pool).toBeLessThan(10);
    expect(state.seats[2]!.pool).toBe(10);
    // "No more action modifiers can be played on this action": Conditioning
    // was offered before the cancel and never after it.
    expect(before.some((i) => i.startsWith("play:Conditioning"))).toBe(true);
    const afterCancel = after.slice(after.indexOf("play:Approximation of Loyalty:superior:V1:ax1") + 1);
    expect(afterCancel.some((i) => i.startsWith("play:Conditioning"))).toBe(false);
  });

  it("…and declining the cancel lets Deflection redirect the bleed — the control", () => {
    const state = table();
    deflected(state, false);
    expect(state.eventLog.some((e) => e.type === "CardCanceled" && e.cardId === "d1")).toBe(false);
    expect(state.seats[1]!.pool).toBe(10);
    expect(state.seats[2]!.pool).toBeLessThan(10);
  });

  it("superior: not offered against a capacity-7 vampire's reaction", () => {
    const state = table();
    must(state, "W").capacity = 7;
    const { after } = deflected(state, true);
    expect(after.some((i) => i.startsWith("play:Approximation of Loyalty:superior"))).toBe(false);
  });

  it("superior: not offered with basic Presence only", () => {
    const state = table({ disciplines: { pre: "basic", dom: "basic" } });
    const { after } = deflected(state, true);
    expect(after.some((i) => i.startsWith("play:Approximation of Loyalty:superior"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Found by the fuzz in this wave: a forced block on a minion that left play
// ---------------------------------------------------------------------------

describe("REGRESSION (fuzz seed 9, 0.11.73): an unlock-and-block whose minion is gone", () => {
  it("simply does not happen, rather than throwing", () => {
    // Procurer paid its last life for Eluding the Arms of Morpheus and
    // burned before the queued block began; `startAutoBlock` used the
    // non-total `getMinion`. Queued by hand: the block is owed to a minion
    // that is no longer in play.
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const af = state.frames.find((f) => f.kind === "action");
    if (af?.kind !== "action") throw new Error("fixture: no action");
    for (let i = 0; i < 6 && af.step !== "A"; i++) runTrace(engine, [[engine.decision()!.seat, "pass"]]);
    expect(af.step).toBe("A");
    af.pendingAutoBlock = { minion: "GONE", interceptBonus: 0 };
    expect(() => engine.decision()).not.toThrow();
    expect(af.pendingAutoBlock).toBeUndefined();
    expect(state.frames.some((f) => f.kind === "action")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Martinelli's Ring
// ---------------------------------------------------------------------------

describe("Martinelli's Ring", () => {
  it("a Malkavian bearer cannot employ Childling Muse; one without the Ring can", () => {
    const state = threeSeatGame();
    const v1 = state.seats[0]!.minions[0]!;
    v1.clan = "Malkavian";
    state.seats[0]!.hand.push({ id: "cm1", name: "Childling Muse" });
    const before = new VtesEngine(state, testRegistry);
    expect(ids(before).some((o) => o.startsWith("play:Childling Muse"))).toBe(true);
    onMinion(v1, "ring1", "Martinelli's Ring");
    const after = new VtesEngine(state, testRegistry);
    expect(ids(after).some((o) => o.startsWith("play:Childling Muse"))).toBe(false);
  });

  it("burns a barred card already on the bearer when the Ring arrives, and keeps the rest", () => {
    const state = threeSeatGame();
    const v1 = state.seats[0]!.minions[0]!;
    v1.clan = "Malkavian";
    v1.blood = 4;
    onMinion(v1, "cm1", "Childling Muse");
    onMinion(v1, "ga1", "Tasha Morgan"); // requires nothing: stays
    state.seats[0]!.hand.push({ id: "ring1", name: "Martinelli's Ring" });
    const engine = new VtesEngine(state, testRegistry);
    const play = ids(engine).find((i) => i.startsWith("play:Martinelli's Ring"));
    expect(play).toBeDefined();
    runTrace(engine, [["Alice", play!]]);
    for (let i = 0; i < 40 && !v1.attached.some((p) => p.card.id === "ring1"); i++) {
      const o = ids(engine);
      runTrace(engine, [[engine.decision()!.seat, o.find((x) => x === "pass") ?? o[0]!]]);
    }
    const on = v1.attached.map((p) => p.card.id);
    expect(on).toContain("ring1");
    expect(on).not.toContain("cm1");
    expect(on).toContain("ga1");
    expect(state.eventLog.some((e) => e.type === "PermanentBurned" && e.cardId === "cm1")).toBe(true);
  });

  it("a rush from Muddled Vampire Hunter cannot target the bearer; it can target another", () => {
    const state = threeSeatGame();
    const alice = state.seats[0]!;
    const hunter = makeAlly("mvh1", "Alice", 1, { name: "Muddled Vampire Hunter" });
    onMinion(hunter, "mvh1", "Muddled Vampire Hunter");
    alice.minions.push(hunter);
    const rush = (engine: VtesEngine) =>
      ids(engine).filter((i) => i.startsWith("act:Muddled Vampire Hunter:mvh1:"));
    expect(rush(new VtesEngine(state, testRegistry))).toContain("act:Muddled Vampire Hunter:mvh1:W");
    onMinion(must(state, "W"), "ring1", "Martinelli's Ring");
    const after = rush(new VtesEngine(state, testRegistry));
    expect(after).not.toContain("act:Muddled Vampire Hunter:mvh1:W");
    expect(after).toContain("act:Muddled Vampire Hunter:mvh1:M");
  });

  it("wave F9: no Escaped Mental Patient rush at the bearer, and no Mind Tricks or Blessing of Chaos by the bearer", () => {
    // The rush: Muddled Vampire Hunter's gate, an ally requiring
    // Malkavian antitribu.
    const state = threeSeatGame();
    const emp = makeAlly("emp1", "Alice", 1, { name: "Escaped Mental Patient" });
    onMinion(emp, "emp1", "Escaped Mental Patient");
    state.seats[0]!.minions.push(emp);
    const rush = (engine: VtesEngine) =>
      ids(engine).filter((i) => i.startsWith("act:Escaped Mental Patient:emp1:"));
    expect(rush(new VtesEngine(state, testRegistry))).toContain("act:Escaped Mental Patient:emp1:W");
    onMinion(must(state, "W"), "ring1", "Martinelli's Ring");
    const after = rush(new VtesEngine(state, testRegistry));
    expect(after).not.toContain("act:Escaped Mental Patient:emp1:W");
    expect(after).toContain("act:Escaped Mental Patient:emp1:M");

    // The bearer's own [dem] cards [LSJ 20080212]: Blessing of Chaos as
    // an action, Mind Tricks once a block is attempted (stealth is only
    // offered when it is needed, p. 26).
    const own = (ring: boolean) => {
      const s = threeSeatGame();
      const v1 = s.seats[0]!.minions[0]!;
      Object.assign(v1, { blood: 4, disciplines: { dem: "superior" } });
      s.seats[0]!.hand.push({ id: "bc1", name: "Blessing of Chaos" }, { id: "mt1", name: "Mind Tricks" });
      if (ring) onMinion(v1, "ring1", "Martinelli's Ring");
      const engine = new VtesEngine(s, testRegistry);
      const blessing = ids(engine).some((i) => i.startsWith("play:Blessing of Chaos:"));
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
        ["Alice", "pass"], ["Bob", "block:M"],
      ]);
      const tricks = ids(engine).some((i) => i.startsWith("play:Mind Tricks:"));
      return { blessing, tricks };
    };
    expect(own(false)).toEqual({ blessing: true, tricks: true });
    expect(own(true)).toEqual({ blessing: false, tricks: false });
  });

  it("the bearer's own Dementation and Serpentis action modifiers are not offered; without the Ring they are (wave D2)", () => {
    // "Cannot use [ser] or [dem] cards on themselves" [LSJ 20080212]: an
    // action modifier lands on the acting minion's own action.
    const table = (ring: boolean) => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      Object.assign(v1, { blood: 4, disciplines: { dem: "superior", ser: "superior" } });
      for (const [id, name] of [["ec1", "Eyes of Chaos"], ["cf1", "Confusion"], ["tl1", "Truth of a Thousand Lies"]]) {
        state.seats[0]!.hand.push({ id: id!, name: name! });
      }
      if (ring) onMinion(v1, "ring1", "Martinelli's Ring");
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // announce
      ]);
      return engine;
    };
    const named = (engine: VtesEngine) =>
      ["Eyes of Chaos", "Confusion", "Truth of a Thousand Lies"].filter((n) =>
        ids(engine).some((i) => i.startsWith(`play:${n}:basic:V1`)),
      );
    expect(named(table(false))).toEqual(["Eyes of Chaos", "Confusion", "Truth of a Thousand Lies"]);
    expect(named(table(true))).toEqual([]);
  });

  it("…nor Truth of a Thousand Lies' unlock after a successful action (wave D2)", () => {
    const reaches = (ring: boolean) => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      Object.assign(v1, { blood: 4, disciplines: { ser: "superior" } });
      state.seats[0]!.hand.push({ id: "tl1", name: "Truth of a Thousand Lies" });
      if (ring) onMinion(v1, "ring1", "Martinelli's Ring");
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [["Alice", "bleed:V1"]]);
      for (let i = 0; i < 40 && state.frames.some((f) => f.kind === "action"); i++) {
        const o = ids(engine);
        if (o.some((x) => x.startsWith("play:Truth of a Thousand Lies:superior"))) return true;
        runTrace(engine, [[engine.decision()!.seat, o.find((x) => x === "pass") ?? o[0]!]]);
      }
      return false;
    };
    expect(reaches(false)).toBe(true);
    expect(reaches(true)).toBe(false);
  });

  it("wave F2a: Deny's press isn't offered to the bearer in combat; without the Ring it is", () => {
    const pressOffered = (ring: boolean) => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      Object.assign(v1, { blood: 4, disciplines: { dem: "basic" } });
      state.seats[1]!.minions.find((m) => m.id === "M")!.blood = 3;
      state.seats[0]!.hand.push({ id: "dn1", name: "Deny" });
      if (ring) onMinion(v1, "ring1", "Martinelli's Ring");
      const engine = new VtesEngine(state, testRegistry);
      runTrace(engine, [
        ["Alice", "bleed:V1"],
        ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
        ["Alice", "pass"],
        ["Bob", "block:M"],
      ]);
      for (let i = 0; i < 60 && state.frames.some((f) => f.kind === "action"); i++) {
        const o = ids(engine);
        if (o.some((x) => x.startsWith("play:Deny:basic"))) return true;
        runTrace(engine, [
          [engine.decision()!.seat, o.find((x) => x === "pass") ?? o.find((x) => x === "strike:hand") ?? o[0]!],
        ]);
      }
      return false;
    };
    expect(pressOffered(false)).toBe(true);
    expect(pressOffered(true)).toBe(false);
  });

  it("wave F2a: the bearer may still play Kindred Spirits, aimed at another Methuselah", () => {
    const state = threeSeatGame();
    const v1 = state.seats[0]!.minions[0]!;
    Object.assign(v1, { disciplines: { dem: "basic" } });
    state.seats[0]!.hand.push({ id: "ks1", name: "Kindred Spirits" });
    onMinion(v1, "ring1", "Martinelli's Ring");
    const plays = ids(new VtesEngine(state, testRegistry)).filter((i) => i.startsWith("play:Kindred Spirits"));
    expect(plays.length).toBe(2);
  });

  it("wave F2a: a Malkavian antitribu bearer can't take Enchanted Marionette", () => {
    const offered = (ring: boolean) => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      v1.clan = "Malkavian antitribu";
      state.seats[0]!.hand.push({ id: "em1", name: "Enchanted Marionette" });
      if (ring) onMinion(v1, "ring1", "Martinelli's Ring");
      return ids(new VtesEngine(state, testRegistry)).some((i) => i.startsWith("play:Enchanted Marionette"));
    };
    expect(offered(false)).toBe(true);
    expect(offered(true)).toBe(false);
  });

  it("wave F7a: The Haunting can't be put on the bearer; without the Ring it can", () => {
    // "…cannot … be the target of cards requiring … Dementation".
    const targets = (ring: boolean) => {
      const state = threeSeatGame();
      Object.assign(state.seats[0]!.minions[0]!, { blood: 4, disciplines: { dem: "basic" } });
      state.seats[0]!.hand.push({ id: "th1", name: "The Haunting" });
      if (ring) onMinion(must(state, "W"), "ring1", "Martinelli's Ring");
      return ids(new VtesEngine(state, testRegistry)).filter((i) => i.startsWith("play:The Haunting"));
    };
    const on = (list: string[], t: string) => list.some((i) => i.split(":").includes(t));
    expect(on(targets(false), "W")).toBe(true);
    const barred = targets(true);
    expect(on(barred, "W")).toBe(false);
    expect(on(barred, "M")).toBe(true);
  });

  it("Bundle H, wave H2: Smash and Grab counts as the Discipline that it's played with", () => {
    // "When played, a multi-Disciplines card counts as requiring the
    // Discipline(s) being used" [LSJ 20011204-3]. [dem] is a bleed, aimed at
    // another Methuselah, and [ani] doesn't require Dementation.
    const plays = (discipline: string): string[] => {
      const state = threeSeatGame();
      const v1 = state.seats[0]!.minions[0]!;
      Object.assign(v1, { sect: "anarch", disciplines: { [discipline]: "basic" } });
      onMinion(v1, "ring1", "Martinelli's Ring");
      const ally = makeAlly("A1", "Bob", 2);
      onMinion(ally, "ring2", "Martinelli's Ring");
      state.seats[1]!.minions.push(ally);
      state.seats[0]!.hand.push({ id: "sg1", name: "Smash and Grab" });
      return ids(new VtesEngine(state, testRegistry)).filter((i) => i.startsWith("play:Smash and Grab"));
    };
    expect(plays("dem")).toHaveLength(1);
    expect(plays("ani")).toHaveLength(1);
    expect(plays("ani")[0]).toContain("A1");
  });

  it("every pool card the Ring can bar is one this file has checked", () => {
    // Pinned on purpose: a new card requiring Malkavian, Malkavian
    // antitribu, Dementation or Serpentis must be read against the Ring
    // before it joins the pool. Masters are not here: a clan icon on a
    // master is not a requirement (p. 10). Read off the REGISTRY, the
    // printed icon, not the spec: a spec can forget its icon.
    const barred = new Set(["Malkavian", "Malkavian antitribu"]);
    const found = Object.values(registry.entries)
      .map((e) => e.card as { kind: string; name: string; types: string[]; clans?: string[]; disciplines?: string[] })
      .filter((c) => c.kind === "library" && !c.types.includes("Master"))
      .filter(
        (c) =>
          (c.clans ?? []).some((k) => barred.has(k)) ||
          (c.disciplines ?? []).some((d) => /^(dem|ser)$/i.test(d)),
      )
      .map((c) => c.name)
      .sort();
    expect(found).toEqual([
      "Babble", // self, target and blocker sides, malkavian-intercept-wave.test.ts (wave F4)
      "Blessing of Chaos", // the bearer's own action, tested above (wave F9)
      "Childling Muse", // employ gate and arrival burn, tested above
      "Coma", // a bearer may strike with it; never struck at a bearer, malkavian-torpor-wave.test.ts (wave F5)
      "Confusion", // the bearer's own action modifier, tested above (wave D2)
      "Deny", // both halves the bearer's own, tested above (wave F2a)
      "Enchanted Marionette", // equipment: the retainer/equipment gate (wave F2a)
      "Escaped Mental Patient", // rush gate, tested above (wave F9)
      "Eyes of Chaos", // the bearer's own action modifier, tested above (wave D2)
      "Kindred Spirits", // aimed at another Methuselah: allowed, tested above (wave F2a)
      "Malkavian Rider Clause", // a reaction on a referendum: no minion target
      "Mind Tricks", // the bearer's own action modifier, tested above (wave F9)
      "Muddled Vampire Hunter", // rush gate, tested above
      "Random Patterns", // both halves, both sides, malkavian-intercept-wave.test.ts (wave F4)
      "Shattered Mirror", // blocker and actor sides, malkavian-block-wave.test.ts (wave F3)
      "Sleep of Reason", // a bearer is never its target, malkavian-torpor-wave.test.ts (wave F5)
      "Smash and Grab", // [dem] is a bleed, aimed at another Methuselah, tested above (Bundle H, wave H2)
      "The Call", // its target is in an uncontrolled region, where no Ring can be (wave F6)
      "The Haunting", // put on a minion: the bearer is never a target, tested above (wave F7a)
      "Truth of a Thousand Lies", // both levels, tested above (wave D2)
      "Voice of Madness", // blocker and actor sides, malkavian-block-wave.test.ts (wave F3)
      "Walk through Arcadia", // Malkavian antitribu: no such vampire in the pool
    ]);
  });
});
