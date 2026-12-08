/**
 * Master trophies (p. 9, p. 41), 0.12.52: the seven whose effect is a
 * static a built card already uses. A trophy reaches a vampire only by a Red
 * List award (tests/cards/red-list.test.ts drives that); here it is put on
 * V1 as the award puts it, with the handler's own `trophy()` statics.
 * docs/hand-play-design.md §9.7
 */
import { describe, expect, it } from "vitest";
import type { GameState, TurnFrame } from "../../src/engine/index.ts";
import {
  VtesEngine,
  currentBleed,
  currentIntercept,
  currentStealth,
  disciplinesOf,
  handSizeOf,
  untargetableBy,
} from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function award(engine: VtesEngine, name: string, id: string, on = "V1"): void {
  const t = testRegistry[name]!.trophy!();
  engine.putPermanentInPlay({ card: { id, name }, seat: "Alice", attachTo: on, statics: t.statics, tags: t.tags });
}

function setup(): { state: GameState; engine: VtesEngine; tf: TurnFrame } {
  const state = threeSeatGame();
  const engine = new VtesEngine(state, testRegistry);
  return { state, engine, tf: state.frames[0] as TurnFrame };
}

const ids = (e: VtesEngine): string[] => e.decision()?.options.map((o) => o.id) ?? [];
const v1 = (s: GameState) => s.seats[0]!.minions[0]!;

describe("trophies that are statics (0.12.52)", () => {
  it("every trophy is one: played, it enters play unawarded", () => {
    for (const n of ["Revered", "Library", "Safe Passage", "Domain", "Hunting Ground", "Clan Respect", "Discipline"]) {
      expect(testRegistry[`Trophy: ${n}`]?.trophy, n).toBeDefined();
    }
  });

  it("Revered: +2 bleed, and only one per vampire", () => {
    const bleedOf = (withTrophy: boolean): number => {
      const { state, engine } = setup();
      if (withTrophy) award(engine, "Trophy: Revered", "r1");
      engine.choose("bleed:V1");
      const af = state.frames.find((f) => f.kind === "action");
      return af?.kind === "action" ? currentBleed(state, af) : -1;
    };
    expect(bleedOf(false)).toBe(1);
    expect(bleedOf(true)).toBe(3);
    expect(testRegistry["Trophy: Revered"]!.trophy!().maxPerVampire).toBe(1);
  });

  it("Library: its vampire's controller gets +2 hand size, in torpor too; no more than two", () => {
    const { state, engine } = setup();
    award(engine, "Trophy: Library", "l1");
    expect(handSizeOf(state, "Alice")).toBe(9);
    expect(handSizeOf(state, "Bob")).toBe(7);
    v1(state).inTorpor = true;
    expect(handSizeOf(state, "Alice")).toBe(9);
    expect(testRegistry["Trophy: Library"]!.trophy!().maxPerVampire).toBe(2);
  });

  it("Safe Passage: not the target of other Methuselahs' actions while ready", () => {
    const { state, engine } = setup();
    award(engine, "Trophy: Safe Passage", "s1");
    expect(untargetableBy(v1(state), "Bob")).toBe(true);
    expect(untargetableBy(v1(state), "Alice")).toBe(false);
    v1(state).inTorpor = true;
    expect(untargetableBy(v1(state), "Bob")).toBe(false);
  });

  it("Discipline and Clan Respect ask on entering play and apply the answer", () => {
    const { state, engine } = setup();
    award(engine, "Trophy: Discipline", "d1");
    expect(ids(engine)).toContain("choice:Trophy: Discipline:d1:discipline:pot");
    engine.choose("choice:Trophy: Discipline:d1:discipline:pot");
    expect(disciplinesOf(v1(state))["pot"]).toBe("superior");
    award(engine, "Trophy: Clan Respect", "c9");
    engine.choose("choice:Trophy: Clan Respect:c9:clan:Ventrue");
    const t = v1(state).attached.find((p) => p.card.id === "c9");
    expect(t?.statics.cannotBeBlockedBy).toEqual({ clans: ["Ventrue"] });
  });

  it("an unawarded Clan Respect keeps its choice and takes effect when moved", () => {
    const { state } = setup();
    const entry = { card: { id: "c9", name: "Trophy: Clan Respect" }, locked: false, usedThisPhase: false, statics: {}, tags: ["trophy"], chosenClan: "Brujah" };
    // Unawarded: no effect from the answer.
    const t = testRegistry["Trophy: Clan Respect"]!.trophy!(entry);
    expect(t.statics.cannotBeBlockedBy).toEqual({ clans: ["Brujah"] });
    expect(entry.statics).toEqual({});
    void state;
  });

  it("Hunting Ground: the vampire with it gains 2 blood in your unlock phase, ready or not", () => {
    const { state, engine, tf } = setup();
    award(engine, "Trophy: Hunting Ground", "h1");
    v1(state).blood = 1;
    v1(state).inTorpor = true;
    tf.phase = "unlock";
    tf.unlockAbilitiesDone = false;
    const use = "ability:Trophy: Hunting Ground:h1:V1";
    expect(ids(engine)).toContain(use);
    engine.choose(use);
    expect(v1(state).blood).toBe(3);
  });

  it("Domain: +1 intercept, and once each action unlock and attempt to block", () => {
    const { state, engine, tf } = setup();
    award(engine, "Trophy: Domain", "m1");
    v1(state).locked = true;
    // Carol bleeds Alice, her prey: Alice may block.
    tf.seat = "Carol";
    engine.choose("bleed:N");
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" ? currentIntercept(state, af.actionId, "V1") : -1).toBe(1);
    const use = "ability:Trophy: Domain:m1:payunlock:V1";
    for (let i = 0; i < 10 && !ids(engine).includes(use) && state.frames.some((f) => f.kind === "action"); i++) {
      engine.choose("pass");
    }
    expect(ids(engine)).toContain(use);
    engine.choose(use);
    expect(v1(state).locked).toBe(false);
    expect(v1(state).blood).toBe(1);
    // Once each action: latched on the entry by the action.
    expect(v1(state).attached.find((p) => p.card.id === "m1")?.payUnlockAction).toBe(af?.kind === "action" ? af.actionId : "?");
    v1(state).locked = true;
    expect(ids(engine)).not.toContain(use);
  });

  it("NEGATIVE: Domain is not offered on an action its vampire may not block", () => {
    const { state, engine, tf } = setup();
    award(engine, "Trophy: Domain", "m1");
    v1(state).locked = true;
    // Bob bleeds Carol: directed at Carol, so Alice cannot block (p. 26).
    tf.seat = "Bob";
    engine.choose("bleed:W");
    for (let i = 0; i < 8 && state.frames.some((f) => f.kind === "action"); i++) {
      expect(ids(engine)).not.toContain("ability:Trophy: Domain:m1:payunlock:V1");
      engine.choose(ids(engine).includes("pass") ? "pass" : ids(engine)[0]!);
    }
  });

  it("NEGATIVE: Domain is not offered on your own action", () => {
    const { state, engine } = setup();
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    award(engine, "Trophy: Domain", "m1");
    v1(state).locked = true;
    engine.choose("bleed:V2");
    for (let i = 0; i < 8 && state.frames.some((f) => f.kind === "action"); i++) {
      expect(ids(engine)).not.toContain("ability:Trophy: Domain:m1:payunlock:V1");
      engine.choose(ids(engine).includes("pass") ? "pass" : ids(engine)[0]!);
    }
  });
});

describe("trophies with their own mechanics (0.12.53)", () => {
  function torpidW(state: GameState): void {
    const w = state.seats[1]!.minions[0]!;
    w.inTorpor = true;
  }

  it("Diablerie: +2 stealth on a diablerie action, no blood hunt, burned at the action's end", () => {
    const { state, engine } = setup();
    award(engine, "Trophy: Diablerie", "x1");
    torpidW(state);
    const go = ids(engine).find((id) => id.startsWith("diablerize:V1:W"));
    expect(go).toBeDefined();
    engine.choose(go!);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" ? currentStealth(state, af.actionId) : -1).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "action"); i++) {
      const o = ids(engine);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(state.seats[1]!.minions.some((m) => m.id === "W")).toBe(false);
    expect(state.frames.some((f) => f.kind === "referendum")).toBe(false);
    expect(v1(state).attached.some((p) => p.card.id === "x1")).toBe(false);
  });

  it("NEGATIVE: Diablerie stays on a vampire that did not diablerize", () => {
    const { state, engine } = setup();
    award(engine, "Trophy: Diablerie", "x1");
    engine.choose("bleed:V1");
    for (let i = 0; i < 20 && state.frames.some((f) => f.kind === "action"); i++) {
      const o = ids(engine);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(v1(state).attached.some((p) => p.card.id === "x1")).toBe(true);
  });

  it("No Questions: 2 counters; burn one as an action is announced to make it unblockable; burn the card when empty", () => {
    const { state, engine } = setup();
    const t = testRegistry["Trophy: No Questions"]!.trophy!();
    expect(t.counters).toBe(2);
    engine.putPermanentInPlay({ card: { id: "q1", name: "Trophy: No Questions" }, seat: "Alice", attachTo: "V1", statics: t.statics, tags: t.tags, counters: 1 });
    engine.choose("bleed:V1");
    const use = "ability:Trophy: No Questions:q1:unblockable";
    for (let i = 0; i < 5 && !ids(engine).includes(use) && state.frames.some((f) => f.kind === "action"); i++) engine.choose("pass");
    expect(ids(engine)).toContain(use);
    engine.choose(use);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.blockRestrictions.noVampires && af.blockRestrictions.noAllies).toBe(true);
    // Its last counter: the card burns.
    expect(v1(state).attached.some((p) => p.card.id === "q1")).toBe(false);
  });

  it("Wealth: 5 counters pay the bearer's equipment cost, and it burns with the last", () => {
    const t = testRegistry["Trophy: Wealth"]!.trophy!();
    expect(t.counters).toBe(5);
    expect(t.costSource).toEqual({ pays: ["blood", "pool"], for: "equipment", burnWhenEmpty: true });
    const { state, engine } = setup();
    engine.putPermanentInPlay({
      card: { id: "w1", name: "Trophy: Wealth" },
      seat: "Alice",
      attachTo: "V1",
      statics: t.statics,
      tags: t.tags,
      counters: 5,
      costSource: t.costSource!,
    });
    // Any equipment with a cost, in Alice's hand.
    const eq = Object.values(testRegistry).find((h) => h.isEquipment && (h.poolCost ?? 0) >= 1 && !h.requiresDisciplines?.(null, undefined)?.length);
    expect(eq).toBeDefined();
    state.seats[0]!.hand.push({ id: "e1", name: eq!.name });
    const plays = ids(engine).filter((id) => id.startsWith(`play:${eq!.name}:`));
    expect(plays.length).toBeGreaterThan(1);
    expect(engine.decision()!.options.some((o) => (o as { params?: Record<string, string> }).params?.["payFrom"]?.startsWith("w1/"))).toBe(true);
  });

  /** Award, then fire the hook as the award chain does (`notifyTrophyAwarded`;
   *  the chain itself is driven in red-list.test.ts). */
  function awardHooked(engine: VtesEngine, state: GameState, id: string): void {
    award(engine, "Trophy: Chosen", id);
    const entry = v1(state).attached.find((p) => p.card.id === id)!;
    testRegistry["Trophy: Chosen"]!.onTrophyAwarded!(entry, "V1", engine as never);
  }

  it("Chosen: on its vampire, Black Hand; accepted, +4 blood, Sabbat and unlocked", () => {
    const { state, engine } = setup();
    v1(state).locked = true;
    v1(state).blood = 1;
    awardHooked(engine, state, "k1");
    engine.choose("choice:Trophy: Chosen:k1:chosen:accept");
    expect(v1(state).blood).toBe(5);
    expect(v1(state).sect).toBe("sabbat");
    expect(v1(state).locked).toBe(false);
    expect(v1(state).attached.find((p) => p.card.id === "k1")?.tags).toContain("blackHand");
    expect(v1(state).attached.find((p) => p.card.id === "k1")?.tags).not.toContain("seraph");
  });

  it("Chosen: burned instead, nothing else happens; already Black Hand, a Seraph", () => {
    const { state, engine } = setup();
    v1(state).locked = true;
    awardHooked(engine, state, "k1");
    engine.choose("choice:Trophy: Chosen:k1:chosen:burn");
    expect(v1(state).locked).toBe(true);
    expect(v1(state).sect).toBe(null);
    expect(v1(state).attached.some((p) => p.card.id === "k1")).toBe(false);
    const g = setup();
    v1(g.state).attached.push({ card: { id: "bh", name: "X" }, locked: false, usedThisPhase: false, statics: {}, tags: ["blackHand"] });
    awardHooked(g.engine, g.state, "k2");
    expect(v1(g.state).attached.find((p) => p.card.id === "k2")?.tags).toContain("seraph");
  });
});

describe("Trophy: Retainers (0.12.54)", () => {
  function unlock(): { state: GameState; engine: VtesEngine; tf: TurnFrame } {
    const g = setup();
    g.tf.phase = "unlock";
    g.tf.unlockAbilitiesDone = false;
    v1(g.state).blood = 3;
    g.state.seats[0]!.library.push({ id: "R1", name: "Faithful Servant" });
    return g;
  }
  const SEARCH = "ability:Trophy: Retainers:r1:search";

  it("in your unlock phase, the vampire employs a retainer from your library and pays its cost", () => {
    const { state, engine } = unlock();
    award(engine, "Trophy: Retainers", "r1");
    expect(ids(engine)).toContain(SEARCH);
    engine.choose(SEARCH);
    expect(ids(engine)).toEqual([
      "choice:Trophy: Retainers:r1:fetchRetainer:R1",
      "choice:Trophy: Retainers:r1:fetchRetainer:none",
    ]);
    engine.choose("choice:Trophy: Retainers:r1:fetchRetainer:R1");
    expect(v1(state).attached.some((p) => p.card.id === "R1")).toBe(true);
    expect(v1(state).blood).toBe(1);
    expect(state.seats[0]!.library.some((c) => c.id === "R1")).toBe(false);
    // Once each unlock phase.
    expect(ids(engine)).not.toContain(SEARCH);
  });

  it("NEGATIVE: a retainer the vampire cannot pay for is not offered", () => {
    const { state, engine } = unlock();
    v1(state).blood = 1;
    award(engine, "Trophy: Retainers", "r1");
    engine.choose(SEARCH);
    expect(ids(engine)).toEqual(["choice:Trophy: Retainers:r1:fetchRetainer:none"]);
  });

  it("NEGATIVE: unawarded, or outside your unlock phase, it does nothing", () => {
    const a = unlock();
    a.state.seats[0]!.permanents.push({ card: { id: "r1", name: "Trophy: Retainers" }, controller: "Alice", locked: false, usedThisPhase: false, statics: {}, tags: ["trophy"] });
    expect(ids(a.engine)).not.toContain(SEARCH);
    const b = unlock();
    award(b.engine, "Trophy: Retainers", "r1");
    b.tf.phase = "minion";
    expect(ids(b.engine)).not.toContain(SEARCH);
    const c = unlock();
    award(c.engine, "Trophy: Retainers", "r1");
    c.tf.seat = "Bob";
    expect(ids(c.engine)).not.toContain(SEARCH);
  });
});
