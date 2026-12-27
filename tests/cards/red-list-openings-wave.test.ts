/**
 * Bundle J, wave J1 (docs/red-list-design.md §0.1, §1): the four clan
 * openings, and the data cards Madame Guil (200896), Alexis Sorokin
 * (200050), and Forced March (100761).
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import type { CardRegistry } from "../../src/cards/types.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, TurnFrame, VtesEngine } from "../../src/engine/index.ts";
import { CLANS, currentBleed, currentStealth, isRedList } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, drive, events, give, ids, intoCombat, must, offered, pick, seat, strikeTime,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";

const reg = registry as unknown as CardRegistry;
const GUIL = "Madame Guil (G3)";
const ALEXIS = "Alexis Sorokin (G4)";

const turnOf = (s: GameState): TurnFrame => {
  const tf = s.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  return tf;
};
/** The action underway, or undefined when none is. */
const action = (s: GameState) => {
  const f = s.frames.find((x) => x.kind === "action");
  return f?.kind === "action" ? f : undefined;
};
const over = (s: GameState) => (): boolean => events(s, "ActionResolved").length > 0 && action(s) === undefined;

// ---------------------------------------------------------------------------
// The openings
// ---------------------------------------------------------------------------

describe("the openings (§0.1)", () => {
  const open = (cryptGroups as { open: Array<{ clan: string; groups: number[] }> }).open;
  const OPENED: Record<string, number> = { Giovanni: 4, Ravnos: 4, Lasombra: 3, "Nosferatu antitribu": 4 };
  const FREE: Record<number, string> = {
    200059: "Almodo Giovanni (G4)",
    200300: "Cristobal Ghiberti (G4)",
    201068: "Nunzio Giovanni (G4)",
    201134: "Primo Giovanni (G4)",
    201165: "Raphaela Giovanni (G4)",
    200218: "Brian Thompson (G4)",
    200340: "Devyn (G4)",
    200933: "Marion French (G4)",
    201041: "Neel Ramanathan (G4)",
    200595: "Hester Reed (G3)",
    200002: "Aaron Bathurst (G4)",
    200207: "Blister (G4)",
    200480: "Frank Litzpar (G4)",
    200880: "Lukas (G4)",
    201074: "Old Neddacka (G4)",
    201318: "Stick (G4)",
  };
  /** Vampires of these groups that a J wave built; each wave adds its own. */
  const BUILT: number[] = [
    200050, // Alexis Sorokin, J1
    200916, // Marcus Vitel (ADV), J3
    201295, // Skidmark, J4
    200189, // Benedict Giovanni, Agent, J6
    200955, // Mata Hari, J8
  ];
  /** "Laibon magaji." and nothing more: free since Bundle K let the Laibon in
   *  (docs/laibon-design.md §0.1). */
  const TSUNDA = 201392;

  const crypt = Object.values(reg.entries)
    .map((e) => e.card)
    .filter((c) => c.kind === "crypt");

  it("opens Giovanni 4 and Ravnos 4, and adds Lasombra 3 and Nosferatu antitribu 4", () => {
    expect(open).toContainEqual({ clan: "Giovanni", groups: [4] });
    expect(open).toContainEqual({ clan: "Ravnos", groups: [4] });
    expect(open).toContainEqual({ clan: "Lasombra", groups: [2, 3, 4, 5] });
    expect(open).toContainEqual({ clan: "Nosferatu antitribu", groups: [2, 3, 4] });
  });

  it("admits the 16 vampires that print no ability", () => {
    expect(Object.keys(FREE)).toHaveLength(16);
    for (const [id, name] of Object.entries(FREE)) {
      const c = reg.entries[Number(id)]?.card;
      expect(c?.name, id).toBe(name);
      expect(/^[^.:]*\.\s*$/.test(c && "cardText" in c ? String(c.cardText) : ""), name).toBe(true);
    }
  });

  it("admits nobody else from those groups but the vampires that are built", () => {
    const now = crypt
      .filter((c) => c.kind === "crypt" && OPENED[c.clan] === Number(c.group))
      .map((c) => c.id)
      .sort();
    expect(now).toEqual([...Object.keys(FREE).map(Number), ...BUILT, TSUNDA].sort());
    for (const id of BUILT) expect(reg.entries[id]?.supported, String(id)).toBe(true);
  });

  it("keeps out Montano, whose ability isn't built, and admits Tsunda, a Laibon magaji with none", () => {
    expect(crypt.map((c) => c.name).filter((n) => /^Montano\b/.test(n))).toEqual([]);
    const tsunda = importCryptCard(TSUNDA);
    expect([tsunda.sect, tsunda.title]).toEqual(["laibon", "magaji"]);
  });

  it("makes Giovanni a clan that a card can name, apart from Hecata", () => {
    expect(CLANS).toContain("Giovanni");
    expect(CLANS).toContain("Hecata");
  });

  it("Lukas's printed title contests Crusade: Toronto's archbishop, the same city", () => {
    const lukas = importCryptCard(200880);
    expect([lukas.sect, lukas.title, lukas.titleCity]).toEqual(["sabbat", "archbishop", "Toronto"]);
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { sect: "sabbat", title: null });
      Object.assign(must(s, "W"), { sect: lukas.sect, title: lukas.title, titleCity: lukas.titleCity });
      give(s, "Alice", "Crusade: Toronto");
    });
    pick(engine, "play:Crusade: Toronto");
    drive(engine, () => events(state, "ReferendumResolved").length > 0, ["vote:caller:for"]);
    expect(events(state, "TitleContested").map((e) => [e.minion, e.title, e.city]).sort()).toEqual([
      ["V1", "archbishop", "Toronto"],
      ["W", "archbishop", "Toronto"],
    ]);
    // "Treated as if they have no title" while it lasts (p. 18).
    expect([must(state, "V1").title, must(state, "W").title]).toEqual([null, null]);
  });
});

// ---------------------------------------------------------------------------
// Madame Guil
// ---------------------------------------------------------------------------

describe("Madame Guil (200896)", () => {
  it("is a Camarilla Toreador justicar", () => {
    const c = importCryptCard(200896);
    expect([c.sect, c.clan, c.title, c.capacity]).toEqual(["camarilla", "Toreador", "justicar", 10]);
  });

  it("bleeds for 2", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", GUIL));
    pick(engine, "bleed:V1");
    drive(engine, over(state));
    expect(seat(state, "Bob").pool).toBe(8);
  });
});

// ---------------------------------------------------------------------------
// Alexis Sorokin
// ---------------------------------------------------------------------------

describe("Alexis Sorokin (200050)", () => {
  /** What Alexis bleeds Bob for, with W as described. */
  const bleedFor = (w: Partial<ReturnType<typeof must>>, whose: "W" | "N" = "W"): number => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", ALEXIS);
      Object.assign(must(s, whose), w);
    });
    pick(engine, "bleed:V1");
    return currentBleed(state, action(state)!);
  };

  it("+1 bleed against a Methuselah with a ready Toreador only", () => {
    expect(bleedFor({ clan: "Toreador" })).toBe(2);
    expect(bleedFor({ clan: "Toreador", inTorpor: true })).toBe(1);
    expect(bleedFor({ clan: "Toreador antitribu" })).toBe(1);
    expect(bleedFor({ clan: "Toreador" }, "N")).toBe(1);
  });

  it("steals an equipment as a directed action at no cost and no stealth", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", ALEXIS);
      attach(s, "W", "gun", ".44 Magnum");
    });
    const steal = ids(engine).find((o) => o.startsWith(`act:${ALEXIS}`) && o.includes("equip:gun"));
    expect(steal).toBeDefined();
    pick(engine, steal!);
    expect(action(state)).toMatchObject({ directed: true });
    expect(currentStealth(state, action(state)!.actionId)).toBe(0);
    drive(engine, over(state));
    expect(must(state, "V1").attached.map((p) => p.card.id)).toContain("gun");
    expect(must(state, "W").attached).toEqual([]);
    expect(blood(state, "V1")).toBe(7);
  });

  it("isn't offered her own equipment, or one that she can't have [LSJ 19980206]", () => {
    const steals = (tweak: (s: GameState) => void): string[] => {
      const { engine } = board((s) => {
        asVampire(s, "V1", ALEXIS);
        tweak(s);
      });
      return ids(engine).filter((o) => o.startsWith(`act:${ALEXIS}`));
    };
    expect(steals(() => {})).toEqual([]);
    expect(steals((s) => attach(s, "V1", "gun", ".44 Magnum"))).toEqual([]);
    // "A minion can have only one Leather Jacket."
    expect(steals((s) => attach(s, "W", "lj", "Leather Jacket"))).toHaveLength(1);
    expect(
      steals((s) => {
        attach(s, "W", "lj", "Leather Jacket");
        attach(s, "V1", "mine", "Leather Jacket");
      }),
    ).toEqual([]);
  });

  it("a bot steals from a rival, and never from its own minion", () => {
    const choice = (bearer: string): string => {
      const { state, engine } = board((s) => {
        asVampire(s, "V1", ALEXIS);
        must(s, "V1").bledThisTurn = true;
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { locked: true }));
        attach(s, bearer, "gun", ".44 Magnum");
      });
      const dp = engine.decision()!;
      expect(dp.options.some((o) => o.id.includes("equip:gun"))).toBe(true);
      return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, dp.seat));
    };
    expect(choice("W")).toContain("equip:gun");
    expect(choice("V2")).not.toContain("equip:gun");
  });

  const DODGE = `ability:${ALEXIS}:V1:grantstrike`;
  it("strikes to dodge once each combat, not once each round", () => {
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", ALEXIS);
      must(s, "V1").attached.push({
        card: { id: "pr", name: "Zip Gun" }, locked: false, usedThisPhase: false, statics: { pressPerCombat: 1 }, tags: [],
      });
    });
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toContain(DODGE);
    pick(engine, DODGE);
    pick(engine, "strike:dodge");
    drive(engine, () => combat(state)!.round > 1, ["press:continue"]);
    // Bob's hand strike missed her.
    expect(blood(state, "V1")).toBe(7);
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine)).toContain("strike:hand");
    expect(ids(engine).filter((o) => o === DODGE || o === "strike:dodge")).toEqual([]);
  });

  it("has no dodge without her card", () => {
    const { engine } = intoCombat();
    drive(engine, strikeTime(engine, "Alice"));
    expect(ids(engine).some((o) => o.includes("grantstrike"))).toBe(false);
  });

  describe("Red List", () => {
    const hunted = (tweak: (s: GameState) => void = () => {}): ReturnType<typeof board> =>
      board((s) => {
        asVampire(s, "W", ALEXIS);
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
        tweak(s);
      });

    it("another Methuselah can mark her", () => {
      const { state, engine } = hunted((s) => Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 }));
      expect(isRedList(must(state, "W"))).toBe(true);
      drive(engine, () => offered(engine, "redlist:mark:"));
      expect(ids(engine).filter((o) => o.startsWith("redlist:mark:"))).toEqual(["redlist:mark:W"]);
    });

    it("marked, each vampire has the rush at her once; unmarked, nobody has it", () => {
      const rush = (engine: VtesEngine): string[] => ids(engine).filter((o) => o.startsWith("redlist:rush:"));
      expect(rush(hunted().engine)).toEqual([]);
      const { engine } = hunted((s) => (turnOf(s).redListMarked = ["W"]));
      expect(rush(engine)).toHaveLength(2);
      expect(rush(engine).filter((o) => o.includes("V1"))).toHaveLength(1);
      expect(rush(engine).filter((o) => o.includes("V2"))).toHaveLength(1);
    });
  });
});

// ---------------------------------------------------------------------------
// Forced March
// ---------------------------------------------------------------------------

describe("Forced March (100761)", () => {
  const BASIC = "play:Forced March:basic:V1";
  const SUPERIOR = "play:Forced March:superior:V1";
  const YES = "choice:Forced March:Alice-h0:unlockAfterResolution:yes";
  const march = (level: "basic" | "superior", copies = 1, tweak: (s: GameState) => void = () => {}) =>
    board((s) => {
      must(s, "V1").disciplines = { cel: level, for: level };
      give(s, "Alice", ...Array<string>(copies).fill("Forced March"));
      tweak(s);
    });
  /** Everything Alice is offered until the action is over, taking `prefer`. */
  const seen = (state: GameState, engine: VtesEngine, prefer: string[] = []): string[] => {
    const all: string[] = [];
    drive(engine, () => {
      if (engine.decision()?.seat === "Alice") all.push(...ids(engine));
      return over(state)();
    }, prefer);
    return all;
  };

  it("[cel][for] unlocks after a successful action, in the after-resolution window only", () => {
    const { state, engine } = march("basic");
    pick(engine, "bleed:V1");
    drive(engine, () => offered(engine, BASIC));
    expect(engine.decision()!.window).toBe("action.afterResolution");
    expect(seat(state, "Bob").pool).toBe(9);
    pick(engine, BASIC);
    drive(engine, over(state));
    expect(must(state, "V1").locked).toBe(false);
    expect(blood(state, "V1")).toBe(7);
  });

  it("[cel][for] needs both Disciplines", () => {
    const { state, engine } = march("basic", 1, (s) => (must(s, "V1").disciplines = { cel: "superior" }));
    pick(engine, "bleed:V1");
    expect(seen(state, engine).filter((o) => o.startsWith("play:Forced March"))).toEqual([]);
  });

  it("[cel][for] isn't offered after a blocked action", () => {
    const { state, engine } = march("basic");
    pick(engine, "bleed:V1");
    expect(seen(state, engine, ["block:M"]).filter((o) => o.startsWith("play:Forced March"))).toEqual([]);
    expect(events(state, "ActionResolved")).toMatchObject([{ success: false }]);
  });

  /** The superior needs an attempt to block, to be offered its stealth. */
  const sneak = (state: GameState, engine: VtesEngine): void => {
    pick(engine, "bleed:V1");
    drive(engine, () => offered(engine, SUPERIOR), ["block:M"]);
    pick(engine, SUPERIOR);
    drive(engine, () => currentStealth(state, action(state)!.actionId) === 1);
  };

  it("[CEL][FOR] +1 stealth, then 1 blood to unlock once the action is over", () => {
    const { state, engine } = march("superior");
    sneak(state, engine);
    drive(engine, () => offered(engine, "choice:Forced March"));
    expect(action(state)).toBeUndefined();
    expect(ids(engine)).toEqual(expect.arrayContaining([YES, "pass"]));
    pick(engine, YES);
    expect(must(state, "V1").locked).toBe(false);
    expect(blood(state, "V1")).toBe(6);
  });

  it("[CEL][FOR] asks nothing when the action is blocked anyway", () => {
    const { state, engine } = march("superior", 1, (s) => {
      must(s, "M").attached.push({
        card: { id: "eyes", name: "Zip Gun" }, locked: false, usedThisPhase: false, statics: { intercept: 1 }, tags: [],
      });
    });
    sneak(state, engine);
    expect(seen(state, engine).filter((o) => o.startsWith("choice:Forced March"))).toEqual([]);
    expect(events(state, "ActionResolved")).toMatchObject([{ success: false }]);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("[CEL][FOR] asks nothing of a vampire with no blood", () => {
    const { state, engine } = march("superior");
    sneak(state, engine);
    must(state, "V1").blood = 0;
    drive(engine, over(state));
    expect(offered(engine, "choice:Forced March")).toBe(false);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("only one each turn for a vampire, in either mode; another vampire can play the second", () => {
    const { state, engine } = march("superior", 2, (s) =>
      void seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice", { disciplines: { cel: "superior", for: "superior" }, blood: 5 }),
      ),
    );
    sneak(state, engine);
    // Neither the basic after resolution nor another superior.
    const rest: string[] = [];
    drive(engine, () => {
      rest.push(...ids(engine));
      return over(state)();
    });
    expect(rest.filter((o) => o.startsWith("play:Forced March"))).toEqual([]);
    drive(engine, () => offered(engine, "bleed:V2") || offered(engine, "hunt:V2"), ["choice:Forced March"]);
    pick(engine, "bleed:V2");
    drive(engine, () => offered(engine, "play:Forced March:superior:V2"), ["block:M"]);
    expect(ids(engine).filter((o) => o.startsWith("play:Forced March:superior:V1"))).toEqual([]);
  });
});
