/**
 * Bundle E, wave E2: what a card costs (docs/tzimisce-design.md §1).
 *
 * A card with two printed types is priced as the one it's played as, never
 * both [PIB 20150924-2]. Then Jane Sims (200671), whose non-combat cards cost
 * 1 more blood, and Dragos (200386), who doesn't burn blood to pay for combat
 * cards.
 *
 * Alice's V1 acts and Bob's M blocks.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, attach, blood, board, can, combat, combatOver, drive, events, give, hurt, ids, intoCombat, must, offered,
  pending, pick, seat, strikeTime,
} from "./block-combat.ts";

const ADANA = "Adana de Sforza (G4)"; // combat cards cost her 1 less blood
const JANE = "Jane Sims (G4)";
const DRAGOS = "Dragos (G2)";

type Play = Extract<LegalOption, { kind: "playCard" }>;

/** The offered play whose id starts with `prefix`. */
function play(engine: VtesEngine, prefix: string): Play {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (o?.kind !== "playCard") throw new Error(`${prefix} isn't offered: ${ids(engine).join(", ")}`);
  return o;
}

/** V1 as `who`, with these cards and Disciplines. */
const dressed =
  (who: string | null, disciplines: Record<string, "basic" | "superior">, ...cards: string[]) =>
  (s: GameState): void => {
    must(s, "V1").disciplines = disciplines;
    if (who) asVampire(s, "V1", who);
    give(s, "Alice", ...cards);
  };

/** V1 bleeds, up to where Alice can answer M's attempt to block. */
function atBlock(tweak: (s: GameState) => void): { state: GameState; engine: VtesEngine } {
  const { state, engine } = board(tweak);
  pick(engine, "bleed:V1");
  drive(
    engine,
    () => engine.decision()?.seat === "Alice" && state.frames.some((f) => f.kind === "blockAttempt"),
    ["block:M"],
  );
  return { state, engine };
}

/** V1's combat with M, at V1's strike, with this much blood left. */
function atStrike(bloodLeft: number, tweak: (s: GameState) => void): { state: GameState; engine: VtesEngine } {
  const r = intoCombat(tweak);
  must(r.state, "V1").blood = bloodLeft;
  drive(r.engine, strikeTime(r.engine, "Alice"));
  return r;
}

// ---------------------------------------------------------------------------

describe("a dual-typed card is priced as the type it's played as [PIB 20150924-2]", () => {
  const PRO = { pro: "superior" } as const;

  it("Rapid Change costs Adana 1 as an action modifier", () => {
    const { state, engine } = atBlock(dressed(ADANA, PRO, "Rapid Change"));
    expect(play(engine, "play:Rapid Change:basic:V1").cost).toEqual({ blood: 1, pool: 0 });
    pick(engine, "play:Rapid Change:basic:V1");
    expect(blood(state, "V1")).toBe(6);
  });

  it("…and 0 as a combat card, so she's offered it at 0 blood", () => {
    const { state, engine } = atStrike(0, dressed(ADANA, PRO, "Rapid Change"));
    expect(play(engine, "play:Rapid Change:superior:V1").cost).toEqual({ blood: 0, pool: 0 });
    pick(engine, "play:Rapid Change:superior:V1");
    expect(blood(state, "V1")).toBe(0);
  });

  it("NEGATIVE SPACE: at 0 blood she isn't offered the action modifier", () => {
    const { state, engine } = board(dressed(ADANA, PRO, "Rapid Change"));
    pick(engine, "bleed:V1");
    must(state, "V1").blood = 0;
    drive(
      engine,
      () => {
        expect(offered(engine, "play:Rapid Change")).toBe(false);
        return combat(state) !== undefined;
      },
      ["block:M"],
    );
  });

  it("a vampire with no ability pays 1 for either half: the control", () => {
    expect(play(atBlock(dressed(null, PRO, "Rapid Change")).engine, "play:Rapid Change:basic").cost!.blood).toBe(1);
    expect(play(atStrike(3, dressed(null, PRO, "Rapid Change")).engine, "play:Rapid Change:superior").cost!.blood).toBe(1);
  });

  it("Resist Earth's Grasp costs Adana 1 as an action modifier and 0 in combat", () => {
    const CEL = { cel: "superior" } as const;
    expect(
      play(atBlock(dressed(ADANA, CEL, "Resist Earth's Grasp")).engine, "play:Resist Earth's Grasp:superior").cost!.blood,
    ).toBe(1);
    const { state, engine } = intoCombat(dressed(ADANA, CEL, "Resist Earth's Grasp"));
    must(state, "V1").blood = 0;
    drive(engine, can(engine, "play:Resist Earth's Grasp:basic"));
    expect(play(engine, "play:Resist Earth's Grasp:basic").cost!.blood).toBe(0);
  });

  it("each built dual card answers one type per mode, and both when no mode is named", () => {
    const types = (name: string, mode: "basic" | "superior" | null, variant?: string) =>
      testRegistry[name]!.costTypes!(mode, variant);
    expect(types("Rapid Change", null)).toEqual(["actionModifier", "combat"]);
    expect(types("Rapid Change", "basic")).toEqual(["actionModifier"]);
    expect(types("Rapid Change", "superior")).toEqual(["combat", "strike"]);
    expect(types("Monstrous Form", "basic")).toEqual(["combat"]);
    expect(types("Monstrous Form", "superior")).toEqual(["action"]);
    expect(types("Murmur of the False Will", "basic")).toEqual(["actionModifier"]);
    expect(types("Murmur of the False Will", "superior")).toEqual(["reaction"]);
    expect(types("Hide the Mind", "basic")).toEqual(["combat"]);
    expect(types("Hide the Mind", "superior")).toEqual(["actionModifier"]);
    expect(types("Hide the Mind", null)).toEqual(["actionModifier", "combat"]);
  });

  it("the card's frame says which it was played as", () => {
    const mod = atBlock(dressed(null, PRO, "Rapid Change"));
    pick(mod.engine, "play:Rapid Change:basic");
    expect(pending(mod.state)).toMatchObject({ isCombat: false, isReaction: false });
    const cbt = atStrike(3, dressed(null, PRO, "Rapid Change"));
    pick(cbt.engine, "play:Rapid Change:superior");
    expect(pending(cbt.state)).toMatchObject({ isCombat: true, isReaction: false });
  });
});

describe("a Modifier/Reaction card with no marked half is what its player makes it (p. 12)", () => {
  /** Absolute Tyranny (1 blood, [pot][pre]) in the polling step, held by the
   *  caller V1 and by Bob's M, while each reaction card costs 1 more. */
  function polling(): { state: GameState; engine: VtesEngine } {
    const { state, engine } = board((s) => {
      for (const id of ["V1", "M"]) must(s, id).disciplines = { pot: "superior", pre: "superior" };
      seat(s, "Carol").permanents.push({
        card: { id: "tax", name: "Tax" },
        locked: false,
        usedThisPhase: false,
        statics: { playCostMod: { amount: 1, pays: "blood", cardTypes: ["reaction"] } },
        tags: [],
      });
      give(s, "Alice", "Anarchist Uprising", "Absolute Tyranny");
      give(s, "Bob", "Absolute Tyranny");
    });
    pick(engine, "play:Anarchist Uprising");
    return { state, engine };
  }

  it("the caller plays a modifier, and pays no reaction surcharge", () => {
    const { engine } = polling();
    drive(engine, can(engine, "play:Absolute Tyranny:basic:V1"));
    expect(play(engine, "play:Absolute Tyranny:basic:V1").cost!.blood).toBe(1);
  });
  it("another Methuselah plays a reaction, and pays it", () => {
    const { state, engine } = polling();
    drive(engine, can(engine, "play:Absolute Tyranny:basic:M"));
    expect(play(engine, "play:Absolute Tyranny:basic:M").cost!.blood).toBe(2);
    pick(engine, "play:Absolute Tyranny:basic:M");
    expect(blood(state, "M")).toBe(5);
    expect(pending(state)).toMatchObject({ isReaction: true, isCombat: false });
  });
});

describe("Lay Low (101075)", () => {
  /** V1, an anarch as `who`, diablerizes and the blood hunt passes: by an
   *  action, or by Amaranth in combat. Stops where Lay Low is offered. */
  function hunted(who: string | null, inCombat: boolean, bloodThen?: number) {
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { sect: "anarch", strength: 9 });
      Object.assign(must(s, "N"), { title: "prince", blood: 3 });
      if (who) asVampire(s, "V1", who);
      if (inCombat) must(s, "M").blood = 1;
      else Object.assign(must(s, "W"), { inTorpor: true, blood: 1 });
      give(s, "Alice", "Lay Low", ...(inCombat ? ["Amaranth"] : []));
    });
    pick(engine, inCombat ? "bleed:V1" : "diablerize:V1:W");
    let seen = false;
    drive(
      engine,
      () => {
        const f = state.frames.at(-1);
        if (f?.kind === "referendum" && f.variant === "bloodHunt" && bloodThen !== undefined) {
          must(state, "V1").blood = bloodThen;
        }
        seen = offered(engine, "play:Lay Low");
        return seen || state.eventLog.some((e) => e.type === "MinionBurned" && e.minion === "V1");
      },
      [...(inCombat ? ["block:M"] : []), "play:Amaranth", "strike:hand", "vote:N:for", "choice:"],
    );
    return { state, engine, seen };
  }

  it("after a diablerie action it's an action modifier, and costs Adana 1", () => {
    const { state, engine, seen } = hunted(ADANA, false);
    expect(seen).toBe(true);
    expect(combat(state)).toBeUndefined();
    expect(play(engine, "play:Lay Low")).toMatchObject({ cost: { blood: 1 }, params: { variant: "actionModifier" } });
    const before = blood(state, "V1");
    pick(engine, "play:Lay Low");
    expect(blood(state, "V1")).toBe(before - 1);
    expect(pending(state)).toMatchObject({ isCombat: false });
  });

  it("during combat (Amaranth) it's a combat card (p. 28), and costs Adana 0", () => {
    const { state, engine, seen } = hunted(ADANA, true);
    expect(seen).toBe(true);
    expect(combat(state)).toBeDefined();
    expect(play(engine, "play:Lay Low")).toMatchObject({ cost: { blood: 0 }, params: { variant: "combat" } });
    const before = blood(state, "V1");
    pick(engine, "play:Lay Low");
    expect(blood(state, "V1")).toBe(before);
    expect(pending(state)).toMatchObject({ isCombat: true });
  });

  it("a plain anarch pays 1 either way, and Jane pays 2 outside combat", () => {
    expect(play(hunted(null, false).engine, "play:Lay Low").cost!.blood).toBe(1);
    expect(play(hunted(null, true).engine, "play:Lay Low").cost!.blood).toBe(1);
    expect(play(hunted(JANE, false).engine, "play:Lay Low").cost!.blood).toBe(2);
    expect(play(hunted(JANE, true).engine, "play:Lay Low").cost!.blood).toBe(1);
  });

  it("NEGATIVE SPACE: not offered when the live price is out of reach", () => {
    expect(hunted(null, false, 0).seen).toBe(false);
    expect(hunted(JANE, false, 1).seen).toBe(false);
    expect(hunted(null, false, 1).seen).toBe(true); // the control
  });
});

// ---------------------------------------------------------------------------

describe("Jane Sims (200671): non-combat cards cost her 1 more blood", () => {
  /** What `name` costs V1 as Jane at the minion phase, and whether it's
   *  offered with this much blood. */
  function atMinionPhase(name: string, disciplines: Record<string, "superior">, bloodLeft: number, who: string | null = JANE) {
    const { engine } = board((s) => {
      dressed(who, disciplines, name)(s);
      must(s, "V1").blood = bloodLeft;
      seat(s, "Alice").pool = 20;
    });
    const o = engine.decision()!.options.find((x) => x.kind === "playCard" && x.name === name);
    return o?.kind === "playCard" ? o.cost : null;
  }

  it.each([
    ["an action (Govern the Unaligned)", "Govern the Unaligned", { dom: "superior" as const }],
    ["a retainer (Raven Spy)", "Raven Spy", { ani: "superior" as const }],
  ])("%s costs 1 more, and isn't offered without the blood", (_what, name, disc) => {
    const plain = atMinionPhase(name, disc, 7, null)!;
    expect(atMinionPhase(name, disc, 7)).toEqual({ blood: plain.blood + 1, pool: plain.pool });
    if (plain.blood > 0) {
      expect(atMinionPhase(name, disc, plain.blood)).toBeNull();
      expect(atMinionPhase(name, disc, plain.blood, null)).toEqual(plain);
    }
  });

  it("equipment with a pool cost costs her that pool and 1 blood", () => {
    const { state, engine } = board((s) => {
      dressed(JANE, {}, "Kevlar Vest")(s);
      seat(s, "Alice").pool = 10;
    });
    expect(play(engine, "play:Kevlar Vest").cost).toEqual({ blood: 1, pool: 1 });
    pick(engine, "play:Kevlar Vest");
    drive(engine, () => must(state, "V1").attached.some((p) => p.card.name === "Kevlar Vest"));
    expect([blood(state, "V1"), seat(state, "Alice").pool]).toEqual([6, 9]);
  });

  it("a free political action costs her 1", () => {
    const { state, engine } = board(dressed(JANE, {}, "Anarchist Uprising"));
    expect(play(engine, "play:Anarchist Uprising").cost).toEqual({ blood: 1, pool: 0 });
    pick(engine, "play:Anarchist Uprising");
    drive(engine, () => state.frames.some((f) => f.kind === "referendum"));
    expect(blood(state, "V1")).toBe(6);
  });

  it("a reaction costs her 1 more, and isn't offered without the blood", () => {
    /** Bob's M, as `who`, may wake with Forced Awakening (free). */
    const wake = (who: string | null, bloodLeft: number) => {
      const { state, engine } = board((s) => {
        Object.assign(must(s, "M"), { locked: true, blood: bloodLeft });
        if (who) asVampire(s, "M", who);
        give(s, "Bob", "Forced Awakening");
      });
      pick(engine, "bleed:V1");
      let cost: number | null = null;
      drive(engine, () => {
        const o = engine.decision()!.options.find((x) => x.id.startsWith("play:Forced Awakening"));
        if (o?.kind === "playCard") cost = o.cost!.blood;
        return cost !== null || state.eventLog.some((e) => e.type === "ActionResolved");
      });
      return cost;
    };
    expect(wake(null, 0)).toBe(0);
    expect(wake(JANE, 1)).toBe(1);
    expect(wake(JANE, 0)).toBeNull();
  });

  it("NEGATIVE SPACE: a combat card costs her its printed price", () => {
    const { state, engine } = atStrike(1, dressed(JANE, { ani: "superior" }, "Flesh Bond"));
    expect(play(engine, "play:Flesh Bond").cost!.blood).toBe(1);
    pick(engine, "play:Flesh Bond");
    expect(blood(state, "V1")).toBe(0);
  });

  // Plasmic Form (E3) has Rapid Change's shape: a 1-blood dual card.
  it("a 1-blood dual card costs her 2 as an action modifier and 1 as a combat card", () => {
    const PRO = { pro: "superior" } as const;
    const { state, engine } = atBlock(dressed(JANE, PRO, "Rapid Change"));
    expect(play(engine, "play:Rapid Change:basic").cost!.blood).toBe(2);
    pick(engine, "play:Rapid Change:basic");
    expect(blood(state, "V1")).toBe(5);
    expect(play(atStrike(1, dressed(JANE, PRO, "Rapid Change")).engine, "play:Rapid Change:superior").cost!.blood).toBe(1);
  });

  it("NEGATIVE SPACE: another vampire's cards, and her controller's masters, cost no more", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", JANE);
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 4 }));
      give(s, "Alice", "Anarchist Uprising");
    });
    expect(play(engine, "play:Anarchist Uprising:basic:V2").cost).toEqual({ blood: 0, pool: 0 });
    expect(must(state, "V2").blood).toBe(4);
  });
});

// ---------------------------------------------------------------------------

describe("Dragos (200386): he doesn't burn blood to pay for combat cards", () => {
  const ANI = { ani: "superior" } as const;

  it("at 0 blood he's offered a combat card that costs 2, and burns nothing", () => {
    const { state, engine } = atStrike(0, dressed(DRAGOS, ANI, "Song in the Dark"));
    expect(play(engine, "play:Song in the Dark").cost).toEqual({ blood: 0, pool: 0 });
    pick(engine, "play:Song in the Dark");
    drive(engine, combatOver(state));
    expect(events(state, "BloodBurned").filter((e) => e.minion === "V1")).toEqual([]);
  });

  it("NEGATIVE SPACE: a plain vampire at 0 blood isn't offered it", () => {
    expect(offered(atStrike(0, dressed(null, ANI, "Song in the Dark")).engine, "play:")).toBe(false);
  });

  it("a surcharge is waived too (Terror Frenzy)", () => {
    const { state, engine } = intoCombat((s) => {
      dressed(DRAGOS, ANI, "Song in the Dark")(s);
      must(s, "M").disciplines = { ani: "superior" };
      give(s, "Bob", "Terror Frenzy");
    });
    must(state, "V1").blood = 0;
    let frenzied = false;
    drive(
      engine,
      () => {
        frenzied ||= events(state, "CardPlayed").some((e) => e.name === "Terror Frenzy");
        return strikeTime(engine, "Alice")();
      },
      ["play:Terror Frenzy:superior"],
    );
    expect(frenzied).toBe(true);
    expect(combat(state)!.playCostMods).toHaveLength(1);
    expect(play(engine, "play:Song in the Dark").cost!.blood).toBe(0);
  });

  it("a dual card is free only as a combat card", () => {
    const PRO = { pro: "superior" } as const;
    expect(play(atStrike(0, dressed(DRAGOS, PRO, "Rapid Change")).engine, "play:Rapid Change:superior").cost!.blood).toBe(0);
    const { state, engine } = atBlock(dressed(DRAGOS, PRO, "Rapid Change"));
    pick(engine, "play:Rapid Change:basic");
    expect(blood(state, "V1")).toBe(6);
  });

  it("NEGATIVE SPACE: a non-combat card he can't pay for isn't offered", () => {
    const { engine } = board((s) => {
      dressed(DRAGOS, ANI, "Raven Spy", "Raptor")(s);
      must(s, "V1").blood = 1;
    });
    expect(offered(engine, "play:Raven Spy")).toBe(true); // 1 blood
    expect(offered(engine, "play:Raptor")).toBe(false); // 2 blood
  });

  // Superior Chiropteran Marauder (E4) has this shape: a "burn blood" effect
  // on a combat card, which he still pays [LSJ 20090107] [LSJ 20070829-3].
  it("he still burns the blood of a combat card's effect (Lightning Reflexes)", () => {
    const CEL = { cel: "superior" } as const;
    const { state, engine } = atStrike(3, dressed(DRAGOS, CEL, "Lightning Reflexes"));
    const xs = ids(engine)
      .filter((x) => x.startsWith("play:Lightning Reflexes:superior"))
      .map((x) => Number(x.split(":")[4]));
    expect(xs).toEqual([1, 2, 3]); // the card's own 1 blood is waived
    pick(engine, "play:Lightning Reflexes:superior:V1:1:");
    drive(engine, () => events(state, "BloodBurned").some((e) => e.minion === "V1"));
    expect(events(state, "BloodBurned").filter((e) => e.minion === "V1").map((e) => e.amount)).toEqual([1]);
  });

  describe("Hidden Strength's X is its cost [LSJ 19970224]", () => {
    /** V1 takes 4 from M's hand strike, with Hidden Strength in hand. */
    function hit(who: string | null, bloodLeft: number) {
      const r = intoCombat((s) => {
        dressed(who, { for: "superior" }, "Hidden Strength")(s);
        must(s, "M").strength = 4;
      });
      must(r.state, "V1").blood = bloodLeft;
      drive(r.engine, () => hurt(r.state, "V1")() && offered(r.engine, "play:Hidden Strength"));
      const xs = ids(r.engine)
        .filter((x) => x.startsWith("play:Hidden Strength:basic"))
        .map((x) => Number(x.split(":")[4]));
      return { ...r, xs };
    }
    const burned = (state: GameState) =>
      events(state, "BloodBurned").filter((e) => e.minion === "V1").reduce((n, e) => n + e.amount, 0);

    it("a plain vampire can choose the X he can pay, and pays it", () => {
      const { state, engine, xs } = hit(null, 2);
      expect(xs).toEqual([0, 1, 2]);
      pick(engine, "play:Hidden Strength:basic:V1:2:");
      expect(burned(state)).toBe(2);
    });
    it("Dragos chooses any useful X and pays none", () => {
      const { state, engine, xs } = hit(DRAGOS, 0);
      expect(xs).toEqual([0, 1, 2, 3]); // 4 damage, X+1 prevented
      pick(engine, "play:Hidden Strength:basic:V1:3:");
      drive(engine, () => !pending(state));
      expect(burned(state)).toBe(0);
      expect(combat(state)!.pendingDamage.filter((d) => d.minion === "V1" && d.amount > 0)).toEqual([]);
    });
    it("Adana pays X − 1, and never less than 0", () => {
      const { state, engine, xs } = hit(ADANA, 1);
      expect(xs).toEqual([0, 1, 2]);
      pick(engine, "play:Hidden Strength:basic:V1:2:");
      expect(burned(state)).toBe(1);
    });
  });
});

// ---------------------------------------------------------------------------

describe("a one-use discount is spent by the play it priced", () => {
  it("the opponent's combat card doesn't use up Focus the Blood's discount", () => {
    const { state, engine } = intoCombat((s) => {
      Object.assign(must(s, "V1"), { clan: "Banu Haqim", disciplines: { ani: "superior" } });
      must(s, "M").disciplines = { ani: "superior" };
      attach(s, "V1", "fb", "Focus the Blood", { counters: 1, statics: { burnToDiscountCombatCard: 1 } });
      give(s, "Alice", "Song in the Dark");
      give(s, "Bob", "Terror Frenzy");
    });
    drive(engine, can(engine, "ability:Focus the Blood"));
    pick(engine, "ability:Focus the Blood");
    const discount = () => combat(state)!.playCostMods.filter((mod) => mod.once);
    expect(discount()).toMatchObject([{ minionId: "V1" }]);
    drive(engine, () => events(state, "CardPlayed").some((e) => e.name === "Terror Frenzy"), ["play:Terror Frenzy:basic"]);
    expect(discount()).toHaveLength(1);
    drive(engine, strikeTime(engine, "Alice"));
    expect(play(engine, "play:Song in the Dark").cost!.blood).toBe(1);
    pick(engine, "play:Song in the Dark");
    expect(discount()).toHaveLength(0);
  });

  it("another Methuselah's War Ghoul doesn't use up Szlachta Assistant's", () => {
    const GHOUL = "play:War Ghoul";
    const { state, engine } = board((s) => {
      must(s, "V1").clan = "Tzimisce";
      must(s, "M").clan = "Tzimisce";
      attach(s, "V1", "sa", "Szlachta Assistant");
      give(s, "Alice", "War Ghoul");
      give(s, "Bob", "War Ghoul");
    });
    const mods = (who: string): number => (seat(state, who).playCostMods ?? []).length;
    expect(play(engine, GHOUL).cost!.pool).toBe(3);
    pick(engine, "ability:Szlachta Assistant:sa:discount");
    expect(play(engine, GHOUL).cost!.pool).toBe(1);
    expect([mods("Alice"), mods("Bob")]).toEqual([1, 0]);

    // Bob recruits his at the full price, and Alice keeps her discount.
    drive(engine, () => engine.decision()?.seat === "Bob" && engine.decision()?.window === "turn.minion");
    expect(play(engine, GHOUL).cost!.pool).toBe(3);
    const pool = (who: string): number => seat(state, who).pool;
    /** Take the action, which is paid for as it succeeds (p. 27). */
    const recruit = (who: string): number => {
      const before = pool(who);
      pick(engine, GHOUL);
      drive(engine, () => pool(who) < before);
      return before - pool(who);
    };
    expect(recruit("Bob")).toBe(3);
    expect([mods("Alice"), mods("Bob")]).toEqual([1, 0]);

    // Hers prices her own War Ghoul, once.
    drive(engine, () => engine.decision()?.seat === "Alice" && engine.decision()?.window === "turn.minion");
    expect(play(engine, GHOUL).cost!.pool).toBe(1);
    expect(recruit("Alice")).toBe(1);
    expect(mods("Alice")).toBe(0);
  });
});
