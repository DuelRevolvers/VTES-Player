/**
 * Which actions are equip actions (docs/lasombra-design.md §7, defect 5).
 *
 * Vast Wealth (102092) prints "as a +1 stealth equip action"
 * [RTR 19960124], and Magic of the Smith (101143) is "an action of the
 * appropriate type for the chosen card" [TOM 19960130]. Both were announced
 * with no sort, so nothing that asks for an equip action saw them.
 *
 * Measured with the two built readers: Roderick Phillips March's +1 stealth
 * (the announcement) and Herbert Westin's draw (the action's frame).
 */

import { describe, expect, it } from "vitest";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import { currentStealth } from "../../src/engine/index.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, attach, board, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const RODERICK = "Roderick Phillips March (G4)";
const HERBERT = "Herbert Westin (G4)";
const VAST = "act:Vast Wealth:vw:equip:V1";
const SMITH = "play:Magic of the Smith:basic:V1";
const TRUCK = "Delivery Truck";

/** V1 has Vast Wealth, Alice holds Magic of the Smith, and her library has
 *  one equipment card. RP is a plain vampire unless `roderick` says whose
 *  minion has Roderick's ability. */
function table(roderick: "RP" | "M" | null, tweak: (s: GameState) => void = () => {}) {
  return board((s) => {
    must(s, "V1").disciplines = { tha: "basic" };
    attach(s, "V1", "vw", "Vast Wealth");
    give(s, "Alice", "Magic of the Smith");
    seat(s, "Alice").minions.push(makeMinion("RP", "Alice", { capacity: 7, blood: 5 }));
    seat(s, "Alice").library = [
      { id: "l0", name: "Conditioning" },
      { id: "l1", name: ".44 Magnum" },
      { id: "l2", name: "Conditioning" },
      { id: "l3", name: "Conditioning" },
    ];
    if (roderick) {
      const entry = testRegistry[RODERICK]!.cryptEntry!();
      attach(s, roderick, "rod", RODERICK, {
        statics: entry.statics, tags: entry.tags, ...(entry.aura ? { aura: entry.aura } : {}),
      });
    }
    tweak(s);
  });
}

/** V1's stealth once `option` has announced its action. */
function stealthOf(r: { state: GameState; engine: VtesEngine }, option: string): number {
  const id = ids(r.engine).find((x) => x.startsWith(option));
  if (!id) throw new Error(`no ${option}: ${ids(r.engine).join(", ")}`);
  r.engine.choose(id);
  for (let i = 0; i < 9 && !r.state.frames.some((f) => f.kind === "action"); i++) r.engine.choose("pass");
  const af = r.state.frames.find((f) => f.kind === "action");
  if (af?.kind !== "action") throw new Error("no action underway");
  return currentStealth(r.state, af.actionId);
}

describe("Vast Wealth's action is an equip action", () => {
  it("gets Roderick's +1 stealth, and has its own +1 without him", () => {
    expect(stealthOf(table(null), VAST)).toBe(1);
    expect(stealthOf(table("RP"), VAST)).toBe(2);
  });

  it("says so on the announcement and nothing else about it changes", () => {
    const r = table(null);
    stealthOf(r, VAST);
    expect(events(r.state, "ActionAnnounced").at(-1)).toMatchObject({
      actionKind: "cardEffect", cardName: "Vast Wealth", directed: false, target: null, cardTypes: ["equipment"],
    });
  });

  it("NEGATIVE: not from another Methuselah's Roderick, or from one in torpor", () => {
    expect(stealthOf(table("M"), VAST)).toBe(1);
    expect(stealthOf(table("RP", (s) => void (must(s, "RP").inTorpor = true)), VAST)).toBe(1);
  });

  it("NEGATIVE: a bleed by the same minion gets nothing", () => {
    expect(stealthOf(table("RP"), "bleed:V1")).toBe(0);
  });
});

describe("Magic of the Smith's action is an equip action", () => {
  it("gets Roderick's +1 stealth, and has its own +1 without him", () => {
    expect(stealthOf(table(null), SMITH)).toBe(1);
    expect(stealthOf(table("RP"), SMITH)).toBe(2);
  });

  it("NEGATIVE: not from another Methuselah's Roderick", () => {
    expect(stealthOf(table("M"), SMITH)).toBe(1);
  });
});

describe("Delivery Truck's action was an equip action already", () => {
  it("is the stored card's own, so Roderick reaches it", () => {
    const truck = (roderick: "RP" | null) =>
      table(roderick, (s) => {
        attach(s, "V1", "dt", TRUCK, { stored: [{ id: "st", name: "Leather Jacket" }] });
      });
    expect(stealthOf(truck(null), "play:Leather Jacket:basic:V1")).toBe(1);
    expect(stealthOf(truck("RP"), "play:Leather Jacket:basic:V1")).toBe(2);
  });
});

describe("Herbert Westin draws after either", () => {
  /** Is Herbert's draw offered after V1's `option` resolves? */
  function draws(option: string, herbert: "V1" | "RP"): boolean {
    const { state, engine } = table(null, (s) => asVampire(s, herbert, HERBERT));
    pick(engine, option);
    let seen = false;
    drive(engine, () => {
      seen ||= offered(engine, `choice:${HERBERT}`);
      return events(state, "ActionResolved").length > 0 && !state.frames.some((f) => f.kind !== "turn");
    }, ["choice:Magic of the Smith:Alice-h0:searchEquip:l1"]);
    expect(events(state, "ActionResolved").at(-1)).toMatchObject({ success: true });
    expect(must(state, "V1").attached.some((p) => p.card.name === ".44 Magnum")).toBe(true);
    return seen;
  }

  it.each([VAST, SMITH])("%s", (option) => {
    expect(draws(option, "V1")).toBe(true);
    // NEGATIVE: it's his own action that he draws for.
    expect(draws(option, "RP")).toBe(false);
  });
});
