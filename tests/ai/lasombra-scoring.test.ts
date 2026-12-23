/**
 * What the AI makes of Bundle G's waves G2 and G3 (docs/lasombra-design.md
 * §8.2, §8.3): blood for bleed, pool for an unlock, a vampire's turn for
 * another master, a set of master cards for intercept, a combat canceled, and
 * a card burned to break a block. Every option comes from the real engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, attach, board, can, combat, drive, give, must, offered, pick, seat, stock,
} from "../cards/block-combat.ts";

type Tweak = (s: GameState) => void;

/** The AI's answer to the decision that's open. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
}

describe("1 blood for +1 bleed (Virginie)", () => {
  const USE = "ability:Virginie, Prodigy (G4):V1:bleedForBlood";
  const at = (blood: number): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Virginie, Prodigy (G4)");
      must(s, "V1").blood = blood;
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, USE));
    return answer(state, engine);
  };
  it("is bought while blood is spare, and never with the last blood", () => {
    expect(at(4)).toBe(USE);
    expect(at(1)).not.toBe(USE);
  });
});

describe("1 pool to unlock (Pherydima)", () => {
  const USE = "ability:Pherydima (G4):V1:poolUnlock";
  const at = (pool: number): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Pherydima (G4)");
      must(s, "V1").locked = true;
      seat(s, "Alice").pool = pool;
    });
    drive(engine, can(engine, USE), ["end"]);
    return answer(state, engine);
  };
  it("is paid with pool to spare, and not when pool is short", () => {
    expect(at(15)).toBe(USE);
    expect(at(1)).not.toBe(USE);
  });
});

describe("a lock for +1 master phase action (Isanwayen)", () => {
  const USE = "ability:Isanwayen (G4):V1:lockForMasterAction";
  const holding = (...cards: string[]): string => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", "Isanwayen (G4)");
      const tf = s.frames[0]!;
      if (tf.kind !== "turn") throw new Error("no turn");
      Object.assign(tf, { phase: "master", masterActionsLeft: 0 });
      give(s, "Alice", ...cards);
    });
    drive(engine, can(engine, USE));
    return answer(state, engine);
  };
  it("is used for a master card that has no action left, and not without one", () => {
    expect(holding("Blood Doll")).toBe(USE);
    expect(holding("Conditioning")).not.toBe(USE);
    expect(holding()).not.toBe(USE);
  });
});

describe("X master cards for +X intercept (Angelica)", () => {
  const NAME = "Angelica, The Canonicus (G2)";
  const USE = `ability:${NAME}:M:discardForIntercept`;
  /** She blocks a hunt at 2 stealth, and holds `n` master cards. */
  const blocking = (n: number) => {
    const r = board((s) => {
      asVampire(s, "M", NAME);
      attach(s, "V1", "cab", "Unlicensed Taxicab");
      give(s, "Bob", ...Array.from({ length: n }, () => "Blood Doll"));
      stock(s, "Bob", 5, "Vessel");
    });
    pick(r.engine, "hunt:V1");
    drive(r.engine, can(r.engine, USE), ["block:M"]);
    return r;
  };
  it("isn't started with too few to reach the action", () => {
    const { state, engine } = blocking(1);
    expect(answer(state, engine)).not.toBe(USE);
  });
  it("discards what the block needs, and stops", () => {
    const { state, engine } = blocking(4);
    expect(answer(state, engine)).toBe(USE);
    pick(engine, USE);
    const picks: string[] = [];
    while (offered(engine, `choice:${NAME}`)) {
      const a = answer(state, engine);
      picks.push(a.split(":").at(-1)!);
      engine.choose(a);
    }
    expect(picks).toHaveLength(3);
    expect(picks[2]).toBe("done");
    expect(seat(state, "Bob").ashHeap).toHaveLength(2);
  });
});

describe("canceling the block's combat (Stone Travel)", () => {
  const CANCEL = "cancelcombat:Stone Travel:V1";
  const blocked = (tweak: Tweak): string => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { myt: "superior" };
      give(s, "Alice", "Stone Travel");
      stock(s, "Alice", 3, "Vessel");
      attach(s, "M", "sb", "Sport Bike");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Stone Travel:superior"), ["block:M"]);
    pick(engine, "play:Stone Travel:superior");
    drive(engine, () => combat(state) !== undefined && offered(engine, CANCEL));
    tweak(state);
    return answer(state, engine);
  };
  it("is taken by a vampire who'd lose, and not by one who'd win", () => {
    expect(blocked((s) => void Object.assign(must(s, "V1"), { blood: 1 }))).toBe(CANCEL);
    expect(blocked((s) => void Object.assign(must(s, "M"), { blood: 1 }))).not.toBe(CANCEL);
  });
});

describe("a card burned to break a block (Vaulderie)", () => {
  const BURN = "ability:Vaulderie:vd:failblock";
  const attempted = (act: string): string => {
    const { state, engine } = board((s) => {
      attach(s, "V1", "vd", "Vaulderie", { controller: "Alice" });
      must(s, "M").sect = "sabbat";
    });
    pick(engine, act);
    drive(engine, can(engine, BURN), ["block:M"]);
    return answer(state, engine);
  };
  it("is burned once the block would succeed, and not before", () => {
    expect(attempted("bleed:V1")).toBe(BURN);
    // A hunt's 1 stealth beats M's 0 intercept as things stand.
    expect(attempted("hunt:V1")).not.toBe(BURN);
  });
});
