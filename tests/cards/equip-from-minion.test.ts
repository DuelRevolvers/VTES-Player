/**
 * Moving equipment between your own minions
 * (docs/brujah-camarilla-design.md §12): the basic equip action from
 * another minion you control (p. 20), and Communal Haven: Cathedral, which
 * asks the same question through `mayTakeEquipment`.
 *
 * In every fixture it is Alice's turn; her prey is Bob, Bob's is Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}
function seat(state: GameState, id: string) {
  return state.seats.find((s) => s.id === id)!;
}
function ids(engine: VtesEngine): string[] {
  return engine.decision()?.options.map((o) => o.id) ?? [];
}
function equips(engine: VtesEngine): string[] {
  return ids(engine).filter((o) => o.startsWith("equip:")).sort();
}
function holds(state: GameState, minion: string, card: string): boolean {
  return must(state, minion).attached.some((p) => p.card.id === card);
}

/** A card in play on `minion`, with the statics and tags its handler declares. */
function attach(state: GameState, minion: string, id: string, name: string): PermanentInPlay {
  const h = testRegistry[name];
  if (!h) throw new Error(`no handler for ${name}`);
  const p: PermanentInPlay = {
    card: { id, name },
    controller: must(state, minion).controller,
    locked: false,
    usedThisPhase: false,
    statics: { ...(h.permanentStatics ?? {}) },
    tags: [...(h.permanentTags ?? [])],
  };
  must(state, minion).attached.push(p);
  return p;
}

/** Take `first`, then pass every window until the action it began is over. */
function runAction(engine: VtesEngine, state: GameState, first: string): void {
  runTrace(engine, [["Alice", first]]);
  let announced = false;
  for (let i = 0; i < 60; i++) {
    const inAction = state.frames.some((f) => f.kind === "action");
    announced ||= inAction;
    if (announced && !inAction) return;
    const dp = engine.decision();
    if (!dp) return;
    const o = dp.options.map((x) => x.id);
    runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o[0]!]]);
  }
  throw new Error("the action never ended");
}

/** Alice: V1 (ready), V2 (ready) and T3 (in torpor). */
function game(): GameState {
  const state = threeSeatGame();
  seat(state, "Alice").minions.push(
    makeMinion("V2", "Alice"),
    makeMinion("T3", "Alice", { inTorpor: true }),
  );
  return state;
}

describe("the basic equip action from another minion you control (p. 20)", () => {
  it("offers each ready minion the equipment of your other minions, a torpid one included", () => {
    const state = game();
    attach(state, "V2", "lap", "Laptop Computer");
    attach(state, "T3", "gun", ".44 Magnum");
    attach(state, "W", "bobs", "Leather Jacket"); // Bob's minion
    const engine = new VtesEngine(state, testRegistry);
    expect(equips(engine)).toEqual([
      "equip:V1:T3:gun",
      "equip:V1:V2:lap",
      "equip:V2:T3:gun",
    ]);
    // NEGATIVE SPACE: never from Bob's minion, never from itself, and the
    // vampire in torpor can't act.
    expect(equips(engine).some((o) => o.includes("bobs"))).toBe(false);
    expect(equips(engine).some((o) => o.startsWith("equip:T3:"))).toBe(false);
  });

  it("offers every set of cards, but never two with one 'only one' key", () => {
    const state = game();
    attach(state, "V2", "heli", "Helicopter");
    attach(state, "V2", "truck", "Delivery Truck");
    attach(state, "V2", "lap", "Laptop Computer");
    const engine = new VtesEngine(state, testRegistry);
    expect(equips(engine).filter((o) => o.startsWith("equip:V1:"))).toEqual([
      "equip:V1:V2:heli",
      "equip:V1:V2:heli,lap",
      "equip:V1:V2:lap",
      "equip:V1:V2:truck",
      "equip:V1:V2:truck,lap",
    ]);
  });

  it("counts what the actor already has toward 'only one'", () => {
    const state = game();
    attach(state, "V1", "lap1", "Laptop Computer");
    attach(state, "V2", "lap2", "Laptop Computer");
    attach(state, "V2", "gun", ".44 Magnum");
    const engine = new VtesEngine(state, testRegistry);
    const v1 = equips(engine).filter((o) => o.startsWith("equip:V1:"));
    expect(v1).toEqual(["equip:V1:V2:gun"]);
  });

  it("requires the receiver to meet the card's requirement (owner, §12.5)", () => {
    const state = game();
    must(state, "V2").clan = "Ravnos";
    attach(state, "V2", "tarot", "Shilmulo Tarot");
    // NEGATIVE SPACE: V1 isn't Ravnos.
    expect(equips(new VtesEngine(state, testRegistry))).toEqual([]);
    // POSITIVE CONTROL: a Ravnos V1 may take it.
    must(state, "V1").clan = "Ravnos";
    expect(equips(new VtesEngine(state, testRegistry))).toEqual(["equip:V1:V2:tarot"]);
  });

  it("never offers Living Manse, which does not count as equipment", () => {
    const state = game();
    must(state, "V1").clan = "Tzimisce";
    must(state, "V2").clan = "Tzimisce";
    attach(state, "V2", "manse", "Living Manse");
    expect(equips(new VtesEngine(state, testRegistry))).toEqual([]);
  });

  it("is an undirected +1 stealth action that moves the cards on success, at no cost", () => {
    const state = game();
    attach(state, "V2", "lap", "Laptop Computer");
    attach(state, "V2", "gun", ".44 Magnum");
    const blood = must(state, "V1").blood;
    const engine = new VtesEngine(state, testRegistry);
    runAction(engine, state, "equip:V1:V2:lap,gun");
    const a = [...state.eventLog].reverse().find((e) => e.type === "ActionAnnounced");
    expect(a?.type === "ActionAnnounced" && a.actionKind).toBe("equip");
    expect(a?.type === "ActionAnnounced" && a.directed).toBe(false);
    expect(
      state.eventLog.some(
        (e) => e.type === "StealthModified" && e.source === "equip" && e.delta === 1,
      ),
    ).toBe(true);
    expect(holds(state, "V1", "lap") && holds(state, "V1", "gun")).toBe(true);
    expect(holds(state, "V2", "lap") || holds(state, "V2", "gun")).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
    expect(must(state, "V1").blood).toBe(blood);
    expect(seat(state, "Alice").pool).toBe(10);
  });

  it("leaves a card where it is if it left the other minion before resolution", () => {
    const state = game();
    attach(state, "V2", "lap", "Laptop Computer");
    attach(state, "V2", "gun", ".44 Magnum");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "equip:V1:V2:lap,gun"]]);
    // The gun moves to T3 while the action is open.
    const v2 = must(state, "V2");
    const gun = v2.attached.find((p) => p.card.id === "gun")!;
    v2.attached = v2.attached.filter((p) => p !== gun);
    must(state, "T3").attached.push(gun);
    runAction(engine, state, "pass");
    expect(holds(state, "V1", "lap")).toBe(true);
    expect(holds(state, "V1", "gun")).toBe(false);
    expect(holds(state, "T3", "gun")).toBe(true);
  });

  it("is an equip action, so Herbert Westin's draw follows it", () => {
    const state = game();
    const entry = testRegistry["Herbert Westin (G4)"]?.cryptEntry?.();
    if (!entry) throw new Error("no crypt entry for Herbert Westin (G4)");
    must(state, "V1").attached.push({
      card: { id: "V1", name: "Herbert Westin (G4)" },
      controller: "Alice",
      owner: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: entry.statics,
      tags: entry.tags,
    });
    seat(state, "Alice").library.push({ id: "lib0", name: "Conditioning" });
    attach(state, "V2", "lap", "Laptop Computer");
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "equip:V1:V2:lap"]]);
    const DRAW = "choice:Herbert Westin (G4):V1:drawAfterAction:yes";
    let offered = false;
    for (let i = 0; i < 60 && !offered; i++) {
      offered = ids(engine).includes(DRAW);
      if (offered || !state.frames.some((f) => f.kind === "action")) break;
      const dp = engine.decision();
      if (!dp) break;
      const o = dp.options.map((x) => x.id);
      runTrace(engine, [[dp.seat, o.find((x) => x === "pass") ?? o[0]!]]);
    }
    expect(offered).toBe(true);
  });
});

describe("Communal Haven: Cathedral — the same checks (§12.3)", () => {
  /** Two ready Sabbat vampires of Alice's, in her master phase. */
  function cathedral(): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "sabbat", blood: 3, capacity: 5 });
    seat(state, "Alice").minions.push(
      makeMinion("S2", "Alice", { sect: "sabbat", blood: 1, capacity: 5 }),
    );
    const h = testRegistry["Communal Haven: Cathedral"]!;
    seat(state, "Alice").permanents.push({
      card: { id: "ch", name: "Communal Haven: Cathedral" },
      controller: "Alice",
      locked: false,
      usedThisPhase: false,
      statics: { ...(h.permanentStatics ?? {}) },
      tags: [...(h.permanentTags ?? [])],
    });
    const tf = state.frames.find((f) => f.kind === "turn");
    if (tf?.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
    return state;
  }
  const gear = (engine: VtesEngine) => ids(engine).filter((o) => o.includes("carrygear"));

  it("never moves Living Manse", () => {
    const state = cathedral();
    must(state, "V1").clan = "Tzimisce";
    must(state, "S2").clan = "Tzimisce";
    attach(state, "V1", "manse", "Living Manse");
    expect(gear(new VtesEngine(state, testRegistry))).toEqual([]);
  });

  it("never gives a vampire a second 'only one'", () => {
    const state = cathedral();
    attach(state, "V1", "lap1", "Laptop Computer");
    attach(state, "S2", "lap2", "Laptop Computer");
    expect(gear(new VtesEngine(state, testRegistry))).toEqual([]);
  });

  it("requires the receiver to meet the card's requirement", () => {
    const state = cathedral();
    must(state, "V1").clan = "Ravnos";
    attach(state, "V1", "tarot", "Shilmulo Tarot");
    expect(gear(new VtesEngine(state, testRegistry))).toEqual([]);
    must(state, "S2").clan = "Ravnos";
    expect(gear(new VtesEngine(state, testRegistry))).toEqual([
      "ability:Communal Haven: Cathedral:ch:carrygear:tarot:S2",
    ]);
  });
});
