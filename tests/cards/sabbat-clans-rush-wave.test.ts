/**
 * Bundle I, wave I3 (docs/sabbat-clans-design.md §8): Beast, The Leatherface
 * of Detroit (200179), Enkidu, The Noah (200424), Cailean (200232), and
 * Michael diCarlo (200981), with the two shared gates they needed: a minion
 * that can't play action cards, and one that can't have equipment.
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, TurnFrame } from "../../src/engine/index.ts";
import { cannotBeEquipped, isRedList, rangeAlreadySet } from "../../src/engine/index.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, combat, combatOver, drive, events, give, ids, must, offered, pick, seat, strikeTime,
} from "./block-combat.ts";

const BEAST = "Beast, The Leatherface of Detroit (G2)";
const ENKIDU = "Enkidu, The Noah (G4)";
const CAILEAN = "Cailean (G2)";
const MICHAEL = "Michael diCarlo (G4)";

const turnOf = (s: GameState): TurnFrame => {
  const tf = s.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  return tf;
};
/** A card on a minion with only these statics: the name just has to be a
 *  built one, for the engine to look up. */
const onMinion = (s: GameState, minion: string, id: string, statics: object, tags: string[] = []): void => {
  must(s, minion).attached.push({ card: { id, name: "Zip Gun" }, locked: false, usedThisPhase: false, statics, tags });
};
/** The cards that `minion` itself may play: `play:<Name>:<mode>:<minion>:…`. */
const plays = (o: string[], minion: string): string[] => o.filter((x) => x.startsWith("play:") && x.split(":")[3] === minion);
const attachedIds = (s: GameState, minion: string): string[] => must(s, minion).attached.map((p) => p.card.id);
/** Every Discipline that a card in these tests asks for. */
const ALL = { ani: "superior", dom: "superior", pot: "superior", pro: "superior", cel: "superior" } as const;

// ---------------------------------------------------------------------------
// Beast
// ---------------------------------------------------------------------------

describe("Beast cannot play action cards (200179)", () => {
  /** Beast is V1; V2 is another of Alice's vampires, with the same cards. */
  const hand = [
    "Bum's Rush", // action
    "Kine Resources Contested", // political action
    "Carlton Van Wyk", // ally
    "Raven Spy", // retainer
    ".44 Magnum", // equipment
    "Palatial Estate", // equipment that is a location in play
    "Monstrous Form", // Action/Combat
  ];
  const setup = (beast = true): ReturnType<typeof board> =>
    board((s) => {
      must(s, "V1").disciplines = { ...ALL };
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { ...ALL }, blood: 5 }));
      if (beast) asVampire(s, "V1", BEAST);
      give(s, "Alice", ...hand);
    });

  it("is offered none of them, of any type, and V2 is offered every one", () => {
    const { engine } = setup();
    expect(plays(ids(engine), "V1")).toEqual([]);
    for (const name of hand) {
      expect(plays(ids(engine), "V2").some((o) => o.startsWith(`play:${name}:`)), name).toBe(true);
    }
  });

  it("CONTROL: a vampire without his text is offered every one", () => {
    const { engine } = setup(false);
    for (const name of hand) {
      expect(plays(ids(engine), "V1").some((o) => o.startsWith(`play:${name}:`)), name).toBe(true);
    }
  });

  it("still bleeds, and uses the actions of cards in play", () => {
    const { engine } = board((s) => {
      asVampire(s, "V1", BEAST);
      seat(s, "Bob").permanents.push(attach(s, "V1", "path", "The Path of the Feral Heart"));
      must(s, "V1").attached.pop();
    });
    expect(ids(engine)).toContain("bleed:V1");
    expect(ids(engine)).toContain("hunt:V1");
    expect(ids(engine).some((o) => o.startsWith("act:The Path of the Feral Heart:path:") && o.endsWith(":V1"))).toBe(true);
  });

  it("plays the combat half of an Action/Combat card, which counts as a combat card [PIB 20150924-2]", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", BEAST);
      must(s, "V1").disciplines = { ...ALL };
      give(s, "Alice", "Monstrous Form");
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined && engine.decision()?.seat === "Alice", ["block:M"]);
    expect(offered(engine, "play:Monstrous Form")).toBe(true);
  });
});

describe("Beast's rush and strength (200179)", () => {
  it("any ready minion that another Methuselah controls, vampire or ally, and none of his own", () => {
    const { engine } = board((s) => {
      asVampire(s, "V1", BEAST);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 1), makeMinion("TORP", "Bob", { inTorpor: true }));
    });
    expect(ids(engine).filter((o) => o.startsWith("act:")).sort()).toEqual(
      ["AL", "M", "N", "W"].map((t) => `act:${BEAST}:V1:${t}`),
    );
  });

  it("strikes for 2", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", BEAST));
    pick(engine, `act:${BEAST}:V1:M`);
    drive(engine, combatOver(state).bind(null) && (() => events(state, "DamageInflicted").some((e) => e.minion === "M")));
    expect(events(state, "DamageInflicted").find((e) => e.minion === "M")?.amount).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// "Cannot have or use equipment (or retainers)"
// ---------------------------------------------------------------------------

describe("cannot have or use equipment", () => {
  it("Beast has neither; Enkidu can have a retainer; a location in play isn't equipment", () => {
    const { state } = board((s) => {
      asVampire(s, "V1", BEAST);
      asVampire(s, "M", ENKIDU);
    });
    const kinds = (id: string): boolean[] => [
      cannotBeEquipped(must(state, id), "equipment"),
      cannotBeEquipped(must(state, id), "retainer"),
      cannotBeEquipped(must(state, id), "equipment", ["location", "notEquipment"]),
    ];
    expect(kinds("V1")).toEqual([true, true, false]);
    expect(kinds("M")).toEqual([true, false, false]);
    expect(kinds("N")).toEqual([false, false, false]);
  });

  it("a merged vampire's base card still says so (p. 37)", () => {
    const { state } = board((s) => {
      const m = must(s, "V1");
      m.merged = { base: { id: "base", name: BEAST }, advanced: { id: "V1", name: "x" } } as never;
      attach(s, "V1", "base", "Zip Gun", { statics: { cannotBeEquipped: {} }, tags: [] });
    });
    expect(cannotBeEquipped(must(state, "V1"), "equipment")).toBe(true);
  });

  it("Enkidu may play an equipment card that is a location in play, and no other [LSJ 20050315]", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", ENKIDU);
      give(s, "Alice", ".44 Magnum", "Palatial Estate");
    });
    const o = plays(ids(engine), "V1");
    expect(o.map((x) => x.split(":")[1])).toEqual(["Palatial Estate"]);
    pick(engine, o[0]!);
    drive(engine, () => must(state, "V1").attached.some((p) => p.card.name === "Palatial Estate"));
  });

  it("neither takes a weapon from another of Alice's minions", () => {
    for (const who of [BEAST, ENKIDU]) {
      const { engine } = board((s) => {
        asVampire(s, "V1", who);
        seat(s, "Alice").minions.push(makeMinion("V2", "Alice"), makeMinion("V3", "Alice"));
        attach(s, "V2", "gun", ".44 Magnum");
      });
      expect(offered(engine, "equip:V1"), who).toBe(false);
      expect(offered(engine, "equip:V3"), who).toBe(true);
    }
  });

  describe("Vast Wealth on Beast: the first equipment in the library [LSJ 20050413-1]", () => {
    const search = (...library: string[]): GameState => {
      const { state, engine } = board((s) => {
        asVampire(s, "V1", BEAST);
        attach(s, "V1", "vw", "Vast Wealth");
        seat(s, "Alice").library = library.map((name, i) => ({ id: `l${i}`, name }));
      });
      pick(engine, "act:Vast Wealth:vw:equip:V1");
      drive(engine, () => events(state, "LibraryShuffled").length > 0);
      return state;
    };

    it("a location goes on him, at its cost", () => {
      const state = search("Conditioning", "Palatial Estate", ".44 Magnum");
      expect(attachedIds(state, "V1")).toContain("l1");
      expect(blood(state, "V1")).toBe(5);
    });

    it("a gun can't be placed on him, so it's burned without cost [TOM 19950407], and nothing else is found", () => {
      const state = search("Conditioning", ".44 Magnum", "Palatial Estate");
      expect(attachedIds(state, "V1")).toEqual(["V1", "vw"]);
      expect(seat(state, "Alice").ashHeap?.map((c) => c.id)).toEqual(["l1"]);
      expect(seat(state, "Alice").library.map((c) => c.id).sort()).toEqual(["l0", "l2"]);
      expect([seat(state, "Alice").pool, blood(state, "V1")]).toEqual([10, 7]);
    });
  });

  describe("in combat", () => {
    /** V1, as `who`, bleeds and M blocks with a gun; Alice's first strike. */
    const armed = (who: string | null): ReturnType<typeof board> => {
      const b = board((s) => {
        must(s, "V1").disciplines = { ...ALL };
        if (who) asVampire(s, "V1", who);
        attach(s, "M", "gun", ".44 Magnum");
        give(s, "Alice", "Fast Hands", "Zip Gun", "Molotov Cocktail");
      });
      pick(b.engine, "bleed:V1");
      drive(b.engine, () => combat(b.state) !== undefined && b.engine.decision()?.seat === "Alice", ["block:M"]);
      return b;
    };

    it.each([BEAST, ENKIDU])("%s can't strike to steal a weapon [LSJ 20010210], or make one of a combat card", (who) => {
      const { engine } = armed(who);
      expect(offered(engine, "play:Zip Gun")).toBe(false);
      drive(engine, strikeTime(engine, "Alice"));
      expect(offered(engine, "strike:hand")).toBe(true);
      expect(offered(engine, "play:Fast Hands")).toBe(false);
      expect(offered(engine, "play:Molotov Cocktail")).toBe(false);
    });

    it("CONTROL: another vampire can do all three, and Fast Hands moves the gun", () => {
      const { state, engine } = armed(null);
      expect(offered(engine, "play:Zip Gun")).toBe(true);
      drive(engine, strikeTime(engine, "Alice"));
      expect(offered(engine, "play:Molotov Cocktail")).toBe(true);
      pick(engine, "play:Fast Hands");
      drive(engine, () => attachedIds(state, "V1").includes("gun"));
    });

    it("a steal already chosen takes nothing for a thief that can't have it as it resolves", () => {
      const { state, engine } = armed(null);
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "play:Fast Hands");
      onMinion(state, "V1", "V1", { cannotBeEquipped: {} });
      drive(engine, combatOver(state));
      expect(attachedIds(state, "M")).toContain("gun");
      expect(events(state, "EquipmentMoved")).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------------------
// Enkidu
// ---------------------------------------------------------------------------

describe("Enkidu, The Noah (200424): his own rush", () => {
  it("any minion: his controller's own too, and that one is undirected (p. 20)", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", ENKIDU);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 1));
    });
    expect(ids(engine).filter((o) => o.startsWith("act:")).sort()).toEqual(
      ["AL", "M", "N", "V2", "W"].map((t) => `act:${ENKIDU}:V1:${t}`),
    );
    pick(engine, `act:${ENKIDU}:V1:V2`);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.directed).toBe(false);
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "V2" });
    // His own rush is not the Red List rule's: no stealth, and no blood.
    expect(events(state, "StealthModified")).toEqual([]);
    expect(blood(state, "V1")).toBe(7);
  });

  it("strikes for 3", () => {
    const { state, engine } = board((s) => asVampire(s, "V1", ENKIDU));
    pick(engine, `act:${ENKIDU}:V1:M`);
    drive(engine, () => events(state, "DamageInflicted").some((e) => e.minion === "M"));
    expect(events(state, "DamageInflicted").find((e) => e.minion === "M")?.amount).toBe(3);
  });
});

describe("Enkidu, The Noah (200424): Red List (p. 41)", () => {
  // The rulebook's action, not one of his card's (bundle J, wave J2).
  const RED = "redlist:rush:V1:W";
  /** Bob's W is Enkidu, and Alice has V1 and V2. */
  const hunted = (tweak: (s: GameState) => void = () => {}): ReturnType<typeof board> =>
    board((s) => {
      asVampire(s, "W", ENKIDU);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"), makeAlly("AL", "Alice", 2));
      tweak(s);
    });

  it("another Methuselah marks him with a master phase action; nobody else can be marked", () => {
    const { state, engine } = hunted((s) => {
      turnOf(s).phase = "master";
      turnOf(s).masterActionsLeft = 1;
    });
    expect(isRedList(must(state, "W"))).toBe(true);
    drive(engine, () => offered(engine, "redlist:mark:"));
    expect(ids(engine).filter((o) => o.startsWith("redlist:mark:"))).toEqual(["redlist:mark:W"]);
    pick(engine, "redlist:mark:W");
    expect(turnOf(state)).toMatchObject({ redListMarked: ["W"], masterActionsLeft: 0 });
  });

  it("his own controller isn't offered the mark", () => {
    const { engine } = board((s) => {
      asVampire(s, "V1", ENKIDU);
      turnOf(s).phase = "master";
      turnOf(s).masterActionsLeft = 1;
    });
    expect(offered(engine, "redlist:mark:")).toBe(false);
  });

  it("unmarked, no vampire can enter combat with him by the rule", () => {
    expect(offered(hunted().engine, `act:${ENKIDU}`)).toBe(false);
    expect(offered(hunted().engine, "redlist:rush:")).toBe(false);
  });

  it("marked: each of Alice's vampires, not her ally, at +1 stealth and 1 blood, once each turn", () => {
    const { state, engine } = hunted((s) => (turnOf(s).redListMarked = ["W"]));
    expect(ids(engine).filter((o) => o.startsWith("redlist:rush:"))).toEqual([RED, "redlist:rush:V2:W"]);
    expect(offered(engine, "act:")).toBe(false);
    pick(engine, RED);
    expect(events(state, "StealthModified").map((e) => e.delta)).toEqual([1]);
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "W", rushBy: "V1" });
    expect(blood(state, "V1")).toBe(6);
    expect(turnOf(state).redListActed).toEqual(["V1"]);
  });

  it("his own rush and the rule's are two actions: one doesn't use up the other", () => {
    // Alice's Enkidu V1 against Bob's, who is marked.
    const { state, engine } = hunted((s) => {
      asVampire(s, "V1", ENKIDU);
      turnOf(s).redListMarked = ["W"];
      must(s, "V1").blood = 8;
      must(s, "W").blood = 5;
    });
    const own = `act:${ENKIDU}:V1:W`;
    expect(ids(engine)).toEqual(expect.arrayContaining([own, RED]));
    pick(engine, own);
    drive(engine, () => state.frames.length === 1);
    must(state, "V1").locked = false;
    must(state, "V1").inTorpor = false;
    must(state, "W").inTorpor = false;
    expect(ids(engine)).not.toContain(own);
    expect(ids(engine)).toContain(RED);
    pick(engine, RED);
    drive(engine, () => state.frames.length === 1);
    must(state, "V1").locked = false;
    must(state, "W").inTorpor = false;
    expect(ids(engine)).not.toContain(RED);
  });

  it("a vampire that burns him in combat receives a trophy", () => {
    const { state, engine } = hunted((s) => {
      turnOf(s).redListMarked = ["W"];
      give(s, "Alice", "Trophy: Retainers");
    });
    pick(engine, RED);
    drive(engine, () => combat(state) !== undefined);
    engine.burnMinion("W");
    expect(engine.decision()?.seat).toBe("Alice");
    expect(ids(engine)).toEqual(["choice:Red List:V1:trophyAward:Alice-h0", "choice:Red List:V1:trophyAward:none"]);
    pick(engine, "choice:Red List:V1:trophyAward:Alice-h0");
    expect(must(state, "V1").attached.find((p) => p.card.id === "Alice-h0")?.tags).toContain("trophyAwarded");
  });

  it("diablerie of him: the trophy first, then the blood hunt", () => {
    const { state, engine } = hunted((s) => {
      must(s, "W").inTorpor = true;
      give(s, "Alice", "Trophy: Retainers");
    });
    engine.commitDiablerie("V1", "W");
    expect(state.frames.at(-1)?.kind).toBe("choice");
    pick(engine, "choice:Red List:V1:trophyAward:Alice-h0");
    expect(state.frames.some((f) => f.kind === "referendum" && f.variant === "bloodHunt")).toBe(true);
  });
});

describe("Enkidu, The Noah (200424): employs a retainer and unlocks as the turn ends", () => {
  /** V1 takes the action, and Alice's turn ends. Is V1 locked: once the
   *  action is over, and once Bob's turn has begun? */
  const employ = (who: string | null, card: string, block = false): [boolean, boolean] => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { ...ALL };
      if (who) asVampire(s, "V1", who);
      if (block) onMinion(s, "M", "eyes", { intercept: 2 });
      give(s, "Alice", card);
    });
    pick(engine, `play:${card}`);
    drive(engine, () => state.frames.length === 1, block ? ["block:M"] : []);
    const after = must(state, "V1").locked;
    drive(engine, () => turnOf(state).seat === "Bob", ["end"]);
    return [after, must(state, "V1").locked];
  };

  it("after a successful employ: still locked as the action ends, unlocked as the turn does", () => {
    expect(employ(ENKIDU, "Raven Spy")).toEqual([true, false]);
  });

  it("not if the action was blocked, not for recruiting an ally, and not for another vampire", () => {
    expect(employ(ENKIDU, "Raven Spy", true)).toEqual([true, true]);
    expect(employ(ENKIDU, "Carlton Van Wyk")).toEqual([true, true]);
    expect(employ(null, "Raven Spy")).toEqual([true, true]);
  });
});

// ---------------------------------------------------------------------------
// Cailean and Michael diCarlo: the range
// ---------------------------------------------------------------------------

const range = (name: string, id: string, to: string): string => `ability:${name}:${id}:range:${to}`;
/** The windows seen from here until the strikes are chosen. */
const toStrikes = (engine: ReturnType<typeof board>["engine"]): string[] => {
  const seen: string[] = [];
  drive(engine, () => {
    const w = engine.decision()?.window ?? "";
    seen.push(w);
    return w === "combat.chooseStrike";
  });
  return seen;
};

describe("Cailean (200232) sets the range each round", () => {
  /** Cailean is V1 and M blocks; M could maneuver each combat. */
  const fight = (tweak: (s: GameState) => void = () => {}): ReturnType<typeof board> => {
    const b = board((s) => {
      asVampire(s, "V1", CAILEAN);
      onMinion(s, "M", "bike", { maneuverPerCombat: 1 });
      tweak(s);
    });
    pick(b.engine, "bleed:V1");
    drive(b.engine, () => combat(b.state) !== undefined, ["block:M"]);
    return b;
  };

  it.each(["close", "long"] as const)("to %s, and Determine Range is skipped [RTR 19970630]", (to) => {
    const { state, engine } = fight();
    expect(ids(engine).filter((o) => o.startsWith("ability:"))).toEqual([
      range(CAILEAN, "V1", "close"),
      range(CAILEAN, "V1", "long"),
    ]);
    pick(engine, range(CAILEAN, "V1", to));
    expect(toStrikes(engine)).not.toContain("combat.range");
    expect(combat(state)!.range).toBe(to);
  });

  it("CONTROL: not used, the step runs and M may maneuver", () => {
    const { engine } = fight();
    drive(engine, () => offered(engine, "maneuver:credit"));
    expect(engine.decision()?.window).toBe("combat.range");
  });

  it("once set, neither he nor another Cailean resets it; other pre-range cards are still played [ANK 20180720]", () => {
    const { state, engine } = fight((s) => {
      asVampire(s, "M", CAILEAN);
      must(s, "M").disciplines = { ...ALL };
      give(s, "Bob", "Monstrous Form");
    });
    pick(engine, range(CAILEAN, "V1", "long"));
    expect(offered(engine, "ability:")).toBe(false);
    drive(engine, () => engine.decision()?.seat === "Bob");
    expect(engine.decision()?.window).toBe("combat.beforeRange");
    expect(offered(engine, "ability:")).toBe(false);
    expect(offered(engine, "play:Monstrous Form")).toBe(true);
    expect(combat(state)!.range).toBe("long");
  });

  it("chooses again in the next round", () => {
    const { state, engine } = fight((s) => onMinion(s, "V1", "grit", { continuePressPerCombat: 1 }));
    pick(engine, range(CAILEAN, "V1", "long"));
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    expect(rangeAlreadySet(combat(state)!)).toBe(false);
    drive(engine, () => engine.decision()?.seat === "Alice");
    pick(engine, range(CAILEAN, "V1", "close"));
    expect(toStrikes(engine)).not.toContain("combat.range");
    expect(combat(state)!.range).toBe("close");
  });

  it("as a blocker too; and only in his own combat", () => {
    const b = board((s) => {
      asVampire(s, "M", CAILEAN);
      asVampire(s, "W", CAILEAN);
    });
    pick(b.engine, "bleed:V1");
    drive(b.engine, () => combat(b.state) !== undefined && b.engine.decision()?.seat === "Bob", ["block:M"]);
    expect(ids(b.engine).filter((o) => o.startsWith("ability:"))).toEqual([
      range(CAILEAN, "M", "close"),
      range(CAILEAN, "M", "long"),
    ]);
  });

  it("Omael Kuman's employer must be in the combat as well", () => {
    const at = (employer: string): string[] => {
      const { state, engine } = board((s) => attach(s, employer, "ok", "Omael Kuman", { life: 1 }));
      pick(engine, "bleed:V1");
      drive(engine, () => combat(state) !== undefined && engine.decision()?.seat === "Bob", ["block:M"]);
      return ids(engine).filter((o) => o.startsWith("ability:Omael Kuman"));
    };
    expect(at("M")).toHaveLength(2);
    expect(at("W")).toEqual([]);
  });
});

describe("Michael diCarlo (200981) sets the range of his own rush", () => {
  /** Michael is V1 with Bum's Rush, against M. */
  const rush = (prefer: string[] = [], tweak: (s: GameState) => void = () => {}): ReturnType<typeof board> => {
    const b = board((s) => {
      asVampire(s, "V1", MICHAEL);
      give(s, "Alice", "Bum's Rush");
      tweak(s);
    });
    const o = ids(b.engine).find((x) => x.startsWith("play:Bum's Rush") && x.includes(":M"));
    pick(b.engine, o!);
    drive(b.engine, () => combat(b.state) !== undefined, prefer);
    return b;
  };
  const LONG = range(MICHAEL, "V1", "long");

  it("to long and only long, in the first round only", () => {
    const { state, engine } = rush([], (s) => onMinion(s, "V1", "grit", { continuePressPerCombat: 1 }));
    expect(ids(engine).filter((o) => o.startsWith("ability:"))).toEqual([LONG]);
    pick(engine, LONG);
    expect(toStrikes(engine)).not.toContain("combat.range");
    expect(combat(state)!.range).toBe("long");
    drive(engine, () => combat(state)?.round === 2, ["press:continue"]);
    drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "combat.beforeRange");
    expect(offered(engine, "ability:")).toBe(false);
  });

  it("not when his action was blocked, and not when he blocks", () => {
    const blocked = rush(["block:W"]);
    expect(combat(blocked.state)!.opposing).toBe("W");
    drive(blocked.engine, () => blocked.engine.decision()?.seat === "Alice");
    expect(offered(blocked.engine, "ability:")).toBe(false);

    const blocks = board((s) => asVampire(s, "M", MICHAEL));
    pick(blocks.engine, "bleed:V1");
    drive(blocks.engine, () => combat(blocks.state) !== undefined && blocks.engine.decision()?.seat === "Bob", ["block:M"]);
    expect(blocks.engine.decision()?.window).toBe("combat.beforeRange");
    expect(offered(blocks.engine, "ability:")).toBe(false);
  });

  it("not when another minion's rush is at him", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", BEAST);
      asVampire(s, "M", MICHAEL);
    });
    pick(engine, `act:${BEAST}:V1:M`);
    drive(engine, () => combat(state) !== undefined && engine.decision()?.seat === "Bob");
    expect(engine.decision()?.window).toBe("combat.beforeRange");
    expect(offered(engine, "ability:")).toBe(false);
  });
});

describe("the engine tells a bot whether the minion has a strike that reaches", () => {
  it.each([[true, "gun"], [false, "none"]] as const)("%s with %s", (reaches, what) => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", CAILEAN);
      if (what === "gun") attach(s, "V1", "gun", ".44 Magnum");
    });
    pick(engine, "bleed:V1");
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    const sets = engine.decision()!.options.flatMap((o: LegalOption) => (o.kind === "useAbility" && o.setsRange ? [o.setsRange] : []));
    expect(sets).toEqual([
      { to: "close", blood: 0, rangedStrikeAvailable: reaches, opposingRangedStrikeAvailable: false },
      { to: "long", blood: 0, rangedStrikeAvailable: reaches, opposingRangedStrikeAvailable: false },
    ]);
  });
});
