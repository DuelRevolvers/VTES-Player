/**
 * Bundle J, wave J8 (docs/red-list-design.md §1, §8).
 *
 * Mata Hari (200955): "Independent. 2 votes (titled): You and Mata Hari can
 * play cards requiring a sect and/or clan as if she were of that required sect
 * and/or clan. Red List."
 *
 * Three questions, and most of the bugs would be in the gaps between them:
 * what she can play, what a card she plays takes her for, and what she is once
 * it's in play [LSJ 20101013] [RTR 20070707].
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, LegalOption, MinionState } from "../../src/engine/index.ts";
import {
  currentBleed, currentIntercept, effectiveTitle, isBlackHand, meetsClanAsThough, meetsSectAsThough, unlockSuppressed,
  VtesEngine,
} from "../../src/engine/index.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import registry from "../../src/cards/registry.json" with { type: "json" };
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const MATA = "Mata Hari (G4)";
const GEM = "Gem Ghastly (G5)";
const ALL = Object.fromEntries(
  ["ani", "aus", "cel", "chi", "dem", "dom", "for", "nec", "obf", "obt", "obl", "pot", "pre", "pro", "qui", "ser", "tha", "vic", "vis", "val"].map(
    (d) => [d, "superior" as const],
  ),
);
const HERS = { clan: "Ravnos", sect: "independent", title: "votes2", capacity: 7, blood: 6 } as const;

/** V1 is Mata Hari, or with `false` the same vampire with no ability. */
function mata(s: GameState, ability = true, id = "V1", over: Partial<MinionState> = {}): void {
  Object.assign(must(s, id), HERS, over);
  if (ability) asVampire(s, id, MATA);
}

const master = (s: GameState): void => {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = 1;
};

/** Can Alice play `card` with this vampire, and with the same one that lacks
 *  the ability? */
function plays(card: string, setup: (s: GameState) => void = () => {}, over: Partial<MinionState> = {}): [boolean, boolean] {
  return [true, false].map((ability) => {
    const { engine } = board((s) => {
      mata(s, ability, "V1", over);
      give(s, "Alice", card);
      setup(s);
    });
    return offered(engine, `play:${card}:`);
  }) as [boolean, boolean];
}

const terms = (engine: VtesEngine) => (): boolean => offered(engine, "terms:");
const polling = (engine: VtesEngine) => (): boolean => engine.decision()?.window === "referendum.polling";
const over = (state: GameState) => (): boolean => state.frames.every((f) => f.kind === "turn");
const entry = (state: GameState, minion: string, name: string) =>
  must(state, minion).attached.find((p) => p.card.name === name);

describe("Mata Hari herself", () => {
  it("is an Independent Ravnos with 2 votes and the Red List tag", () => {
    const card = (registry as unknown as { entries: Record<string, { card: Record<string, unknown>; supported: boolean }> })
      .entries["200955"]!;
    expect(card.supported).toBe(true);
    expect(card.card).toMatchObject({ clan: "Ravnos", capacity: 7 });
    expect(importCryptCard(200955)).toMatchObject({ sect: "independent", title: "votes2" });
    const { state } = board((s) => mata(s));
    expect(effectiveTitle(must(state, "V1"))).toBe("votes2");
    expect(must(state, "V1").attached[0]!.tags).toContain("redList");
  });

  it("keeps her title and votes when she changes sect [LSJ 20010714]", () => {
    const { state } = board((s) => mata(s, true, "V1", { sect: "anarch" }));
    expect(effectiveTitle(must(state, "V1"))).toBe("votes2");
  });
});

describe("what she can play", () => {
  /** Every built card that requires a sect or a clan and is played by a
   *  minion. Its other requirements are a different question. */
  const requiring = cardSpecs.filter((s) => (s.requiresSect || s.requiresClan) && s.cardType !== "master");
  const her = (ability: boolean): MinionState => {
    const { state } = board((s) => mata(s, ability, "V1", { disciplines: ALL, capacity: 11 }));
    return must(state, "V1");
  };

  it("meets the sect or clan of every built card that requires one", () => {
    expect(requiring.length).toBeGreaterThan(150);
    const [mine, plain] = [her(true), her(false)];
    let foreign = 0;
    for (const s of requiring) {
      const other =
        s.requiresTitle ?? s.requiresAttachedTag ?? s.requiresNotSect ?? s.requiresRedList;
      if (other !== undefined) continue;
      const modes = (m: MinionState): number => testRegistry[s.name]!.modesPlayableBy!(m, false, true).length;
      const own =
        (!s.requiresSect || s.requiresSect.includes("independent")) && (!s.requiresClan || s.requiresClan.includes("Ravnos"));
      expect(modes(mine), s.name).toBeGreaterThan(0);
      expect(modes(plain) > 0, `${s.name}, without the ability`).toBe(own);
      if (!own) foreign++;
    }
    expect(foreign).toBeGreaterThan(100);
  });

  it("is offered an action card of each sect and of another clan, and nobody else is", () => {
    expect(plays("Abbot")).toEqual([true, false]); // Sabbat
    expect(plays("Firebrand")).toEqual([true, false]); // Anarch
    expect(plays("Camarilla Exemplary")).toEqual([true, false]); // Camarilla
    expect(plays("Khabar: Glory")).toEqual([true, false]); // Banu Haqim
    expect(plays("Childling Muse")).toEqual([true, false]); // Malkavian
  });

  it("is a titled vampire of the required sect [LSJ 20050526], but not a prince or an archbishop", () => {
    expect(plays("Hand Intervention")).toEqual([true, false]);
    expect(plays("Under Siege")).toEqual([true, false]);
    // "Requires a ready archbishop, priscus, cardinal or regent."
    expect(plays("Blood Feast")).toEqual([false, false]);
    expect(plays("Investiture")).toEqual([false, false]);
  });

  it("can't meet a Discipline or a capacity that she lacks", () => {
    // The Platinum Protocol: "Requires an Anarch", and any of three Disciplines.
    expect(plays("The Platinum Protocol", undefined, { disciplines: {} })).toEqual([false, false]);
    expect(plays("The Platinum Protocol", undefined, { disciplines: { obf: "superior" } })).toEqual([true, false]);
    expect(plays("Fee Stake: Perth", undefined, { capacity: 4, blood: 4 })).toEqual([false, false]);
    expect(plays("Fee Stake: Perth")).toEqual([true, false]);
  });

  it("answers for nobody else: another vampire of hers still can't", () => {
    const { engine } = board((s) => {
      mata(s);
      seat(s, "Alice").minions.push(makeMinion("X", "Alice", { ...HERS }));
      give(s, "Alice", "Abbot");
    });
    expect(ids(engine).filter((o) => o.startsWith("play:Abbot"))).toEqual([expect.stringContaining(":V1:")]);
  });
});

describe("what her Methuselah can play", () => {
  it("a master that requires a ready Anarch, only while she's ready and theirs", () => {
    const on = (tweak: (s: GameState) => void) => {
      const { engine } = board((s) => {
        master(s);
        give(s, "Alice", "Libertas");
        tweak(s);
      });
      return ids(engine).filter((o) => o.startsWith("play:Libertas")).length;
    };
    expect(on((s) => mata(s))).toBe(1);
    expect(on((s) => mata(s, false))).toBe(0);
    expect(on((s) => mata(s, true, "V1", { inTorpor: true }))).toBe(0);
    // Bob's Mata Hari does nothing for Alice.
    expect(on((s) => mata(s, true, "M"))).toBe(0);
  });

  it("the burn option stays: in play she doesn't meet the requirement [LSJ 20050225]", () => {
    const { state } = board((s) => mata(s));
    expect(testRegistry["Sight Beyond Sight"]!.burnOptionDiscardable!(state, "Alice")).toBe(true);
    must(state, "V1").clan = "Salubri";
    expect(testRegistry["Sight Beyond Sight"]!.burnOptionDiscardable!(state, "Alice")).toBe(false);
  });

  it("a master whose clan symbol names whom it chooses [LSJ 20070708]", () => {
    const targets = (card: string, ability: boolean, id = "V1"): number => {
      const { engine } = board((s) => {
        master(s);
        mata(s, ability, id);
        give(s, "Alice", card);
      });
      return ids(engine).filter((o) => o.startsWith(`play:${card}`) && o.includes(id)).length;
    };
    for (const card of [
      "Infernal Pact", "Talons of the Dead", "Sight Beyond Sight", "Saulot's Avenging Fist", "Saulot's Guiding Wisdom",
      "Saulot's Healing Touch", "Aching Beauty", "Artistically Inept",
    ]) {
      expect(targets(card, true), card).toBe(1);
      expect(targets(card, false), card).toBe(0);
    }
    // "You and Mata Hari": Bob's isn't Alice's Toreador.
    expect(targets("Aching Beauty", true, "M")).toBe(0);
  });

  it("counts her for Ventrue Investment and Bay and Howl", () => {
    const counters = (ability: boolean): number | undefined => {
      const { state, engine } = board((s) => {
        master(s);
        mata(s, ability);
        seat(s, "Alice").minions.push(makeMinion("X", "Alice", { clan: "Ventrue antitribu" }));
        give(s, "Alice", "Ventrue Investment");
      });
      pick(engine, "play:Ventrue Investment");
      drive(engine, () => seat(state, "Alice").permanents.length > 0);
      return seat(state, "Alice").permanents[0]!.counters;
    };
    expect(counters(true)).toBe(2);
    expect(counters(false)).toBe(1);

    const howl = (ability: boolean): number => {
      const { state, engine } = board((s) => {
        master(s);
        mata(s, ability);
        seat(s, "Alice").uncontrolled.push({
          card: makeMinion("U", "Alice", { clan: "Gangrel antitribu", capacity: 6 }), counters: 0,
        });
        give(s, "Alice", "Bay and Howl");
      });
      if (!offered(engine, "play:Bay and Howl")) return 0;
      pick(engine, "play:Bay and Howl");
      drive(engine, () => seat(state, "Alice").uncontrolled[0]!.counters > 0);
      expect(blood(state, "V1")).toBe(5);
      return seat(state, "Alice").uncontrolled[0]!.counters;
    };
    expect(howl(true)).toBe(1);
    expect(howl(false)).toBe(0);
  });

  it("Priority Contract: she's the chosen Assamite, but the rush in play requires one", () => {
    const run = (clan: string): boolean => {
      const { state, engine } = board((s) => {
        master(s);
        mata(s, true, "V1", { clan });
        give(s, "Alice", "Priority Contract");
      });
      pick(engine, "play:Priority Contract:-:-:V1:M");
      drive(engine, () => entry(state, "M", "Priority Contract") !== undefined);
      expect(entry(state, "M", "Priority Contract")!.chosen).toBe("V1");
      drive(engine, () => engine.decision()?.window === "turn.minion");
      return offered(engine, "act:Priority Contract");
    };
    expect(run("Ravnos")).toBe(false);
    expect(run("Banu Haqim")).toBe(true);
  });

  it("Toreador Grand Ball: she's one of the two and is locked, and gets nothing after that", () => {
    const ball = (locked: string): GameState => {
      const { state, engine } = board((s) => {
        master(s);
        mata(s);
        seat(s, "Alice").minions.push(makeMinion("T", "Alice", { clan: "Toreador" }));
        give(s, "Alice", "Toreador Grand Ball");
      });
      pick(engine, `play:Toreador Grand Ball:-:${locked}`);
      drive(engine, () => seat(state, "Alice").permanents.length > 0);
      return state;
    };
    const she = ball("V1");
    expect(must(she, "V1").locked).toBe(true);
    expect(seat(she, "Alice").permanents[0]).not.toHaveProperty("preventsUnlock");
    expect(seat(she, "Alice").permanents[0]!.unblockable).toEqual({ minion: "T", exceptBleed: true });
    expect(unlockSuppressed(she, "V1")).toBe(false);
    const other = ball("T");
    expect(seat(other, "Alice").permanents[0]!.preventsUnlock).toBe("T");
    expect(seat(other, "Alice").permanents[0]).not.toHaveProperty("unblockable");
  });
});

describe("cards that aren't played normally [LSJ 20050119]", () => {
  const vampire = (name: string, clan: string): MinionState => {
    const { state } = board((s) => {
      Object.assign(must(s, "V1"), HERS, { clan, disciplines: ALL });
      asVampire(s, "V1", name);
    });
    return must(state, "V1");
  };
  const modes = (m: MinionState, card: string, normally: boolean): number =>
    testRegistry[card]!.modesPlayableBy!(m, false, normally).length;

  it("neither she nor Gem Ghastly meets a requirement for another card's effect", () => {
    const [her, gem] = [vampire(MATA, "Ravnos"), vampire(GEM, "Malkavian")];
    expect(modes(her, "Loyal Street Gang", true)).toBe(1); // Brujah
    expect(modes(her, "Loyal Street Gang", false)).toBe(0);
    expect(modes(her, "Crypt's Sons", true)).toBe(1); // Anarch
    expect(modes(her, "Crypt's Sons", false)).toBe(0);
    const ventrue = cardSpecs.filter(
      (s) => s.requiresClan?.includes("Ventrue") && s.cardType !== "master" && !s.requiresTitle && !s.requiresSect,
    );
    expect(ventrue.length).toBeGreaterThan(1);
    for (const s of ventrue) {
      expect(modes(gem, s.name, true), s.name).toBeGreaterThan(0);
      expect(modes(gem, s.name, false), s.name).toBe(0);
    }
  });

  it("Gem Ghastly still plays them from hand, and only a Ventrue's", () => {
    const { engine } = board((s) => {
      Object.assign(must(s, "V1"), { clan: "Malkavian", sect: "camarilla", blood: 5 });
      asVampire(s, "V1", GEM);
      give(s, "Alice", "Political Ally", "Abbot", "Khabar: Glory");
    });
    expect(offered(engine, "play:Political Ally:basic:V1") || offered(engine, "play:Political Ally:-:V1")).toBe(true);
    expect(offered(engine, "play:Abbot")).toBe(false);
    expect(offered(engine, "play:Khabar: Glory")).toBe(false);
  });

  it("Piper locks her as the Anarch, and she recruits what she could have without her ability", () => {
    const { engine } = board((s) => {
      master(s);
      mata(s, true, "V1", { disciplines: {} });
      give(s, "Alice", "Piper", "Loyal Street Gang", "J. S. Simmons, Esq.");
    });
    const opts = ids(engine).filter((o) => o.startsWith("play:Piper"));
    expect(opts.length).toBe(1);
    expect(opts[0]).toContain("V1");
    const dp = engine.decision()!.options.find((o) => o.id === opts[0]) as Extract<LegalOption, { kind: "playCard" }>;
    expect(dp.label).toContain("Simmons");
    const { engine: plain } = board((s) => {
      master(s);
      mata(s, false);
      give(s, "Alice", "Piper", "J. S. Simmons, Esq.");
    });
    expect(offered(plain, "play:Piper")).toBe(false);
  });
});

describe("what a card she plays takes her for", () => {
  /** Alice's V1 calls `card`, up to the terms or the votes. */
  function call(card: string, tweak: (s: GameState) => void = () => {}, more: string[] = []) {
    const b = board((s) => {
      mata(s);
      give(s, "Alice", card, ...more);
      tweak(s);
    });
    pick(b.engine, `play:${card}`);
    return b;
  }
  const passes = (b: { state: GameState; engine: VtesEngine }, prefer: string[] = []): void =>
    drive(b.engine, over(b.state), [...prefer, "vote:V1:for"]);

  it("Camarilla Exemplary, Sabbat Priest, and Templar can choose her", () => {
    for (const card of ["Camarilla Exemplary", "Sabbat Priest", "Templar"]) {
      const sect = card === "Camarilla Exemplary" ? "camarilla" : "sabbat";
      const b = call(card, (s) => {
        Object.assign(must(s, "W"), { sect });
        // Bob's Mata Hari isn't playing the card.
        mata(s, true, "M");
        Object.assign(must(s, "N"), { sect: "anarch" });
      });
      drive(b.engine, terms(b.engine));
      expect(ids(b.engine).filter((o) => o.startsWith("terms:")).sort(), card).toEqual(["terms:V1", "terms:W"]);
      pick(b.engine, "terms:V1");
      passes(b);
      expect(entry(b.state, "V1", card), card).toBeDefined();
    }
  });

  it("Anarch Salon counts her as an Anarch: her blood and her Methuselah's pool", () => {
    const b = call("Anarch Salon", (s) => mata(s, true, "M"));
    const [mine, theirs] = [blood(b.state, "V1"), blood(b.state, "M")];
    const pools = [seat(b.state, "Alice").pool, seat(b.state, "Bob").pool];
    passes(b);
    expect(events(b.state, "ReferendumResolved")[0]).toMatchObject({ passed: true });
    expect(blood(b.state, "V1")).toBe(mine + 1);
    expect(blood(b.state, "M")).toBe(theirs);
    expect([seat(b.state, "Alice").pool, seat(b.state, "Bob").pool]).toEqual([pools[0]! + 1, pools[1]!]);
  });

  it("Cardinal Benediction: she votes, she can be chosen, and the title is dormant", () => {
    const b = call("Cardinal Benediction", (s) => mata(s, true, "M"));
    drive(b.engine, terms(b.engine));
    expect(ids(b.engine).filter((o) => o.startsWith("terms:"))).toEqual(["terms:V1"]);
    const idle = b.engine.decision()!.options.find((o) => o.id === "terms:V1");
    expect(idle).toMatchObject({ idle: true });
    pick(b.engine, "terms:V1");
    drive(b.engine, () => polling(b.engine)() && b.engine.decision()!.seat === "Alice");
    expect(offered(b.engine, "vote:V1:")).toBe(true);
    pick(b.engine, "vote:V1:for");
    drive(b.engine, () => !polling(b.engine)() || b.engine.decision()!.seat === "Bob");
    expect(polling(b.engine)()).toBe(true);
    expect(offered(b.engine, "vote:M:")).toBe(false); // Bob's is no Sabbat vampire here.
    passes(b);
    expect(must(b.state, "V1").title).toBe("cardinal");
    expect(effectiveTitle(must(b.state, "V1"))).toBeNull();
  });

  it("Praxis Seizure: the title replaces her 2 votes, and works once she's Camarilla", () => {
    const b = call("Praxis Seizure: Atlanta");
    passes(b);
    expect(must(b.state, "V1").title).toBe("prince");
    expect(effectiveTitle(must(b.state, "V1"))).toBeNull();
    b.engine.emit({ type: "MinionSectChanged", minion: "V1", sect: "camarilla" });
    expect(effectiveTitle(must(b.state, "V1"))).toBe("prince");
  });

  it("Rant!: she can burn blood for a vote; Bob's can't", () => {
    const b = call(
      "Kine Resources Contested",
      (s) => {
        mata(s, true, "M");
        Object.assign(must(s, "N"), { sect: "anarch" });
      },
      ["Rant!"],
    );
    drive(b.engine, () => b.state.frames.some((f) => f.kind === "referendum" && f.bloodVoteOffers !== undefined), [
      "terms:", "play:Rant!",
    ]);
    const buys: string[] = [];
    drive(b.engine, () => {
      buys.push(...ids(b.engine).filter((o) => o.startsWith("vote:blood:")));
      return over(b.state)();
    });
    expect(new Set(buys.map((o) => o.split(":")[2]))).toEqual(new Set(["V1", "N"]));
  });

  it("Stealing Years: the hunt for her takes her for an Anarch", () => {
    const { state, engine } = board((s) => {
      mata(s, true, "V1", { title: null });
      Object.assign(must(s, "W"), { inTorpor: true, blood: 1, capacity: 9 });
      mata(s, true, "M", { title: null });
      give(s, "Alice", "Stealing Years");
    });
    pick(engine, "play:Stealing Years");
    const votes: string[] = [];
    drive(engine, () => {
      votes.push(...ids(engine).filter((o) => /^vote:(V1|M):/.test(o)));
      return over(state)();
    });
    expect(new Set(votes.map((o) => o.split(":")[1]))).toEqual(new Set(["V1"]));
  });

  it("Amici Noctis: she's one of the ready Lasombra", () => {
    /** The vampires that `caller`'s Amici Noctis can give blood to. */
    const fed = (caller: "V1" | "L"): string[] => {
      const { state, engine } = board((s) => {
        mata(s);
        seat(s, "Alice").minions.push(makeMinion("L", "Alice", { clan: "Lasombra", title: "prince", blood: 1 }));
        give(s, "Alice", "Kine Resources Contested", "Amici Noctis");
      });
      pick(engine, ids(engine).find((o) => o.startsWith("play:Kine Resources Contested") && o.includes(`:${caller}:`))!);
      drive(engine, () => offered(engine, "play:Amici Noctis") || over(state)(), ["terms:", "vote:V1:for", "vote:L:for"]);
      expect(offered(engine, "play:Amici Noctis"), caller).toBe(true);
      const to = engine
        .decision()!
        .options.flatMap((o) => (o.kind === "playCard" && o.name === "Amici Noctis" ? (o.params["to"] ?? "-").split(",") : []));
      return [...new Set(to)].filter((t) => t !== "-").sort();
    };
    expect(fed("V1")).toEqual(["L", "V1"]);
    // The real Lasombra plays it, and she's only a Ravnos.
    expect(fed("L")).toEqual(["L"]);
  });

  it("Lay Low and Tainted Vitae, whose handlers ask for themselves", () => {
    const low = (ability: boolean): boolean => {
      const { state, engine } = board((s) => {
        mata(s, ability, "V1", { title: null });
        Object.assign(must(s, "W"), { inTorpor: true, blood: 1 });
        Object.assign(must(s, "N"), { title: "prince", sect: "camarilla" });
        give(s, "Alice", "Lay Low");
      });
      pick(engine, "diablerize:V1:W");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "play:Lay Low");
        return over(state)();
      }, ["vote:N:for"]);
      expect(events(state, "BloodHuntCalled").length).toBe(1);
      return seen;
    };
    expect([low(true), low(false)]).toEqual([true, false]);

    const vitae = (ability: boolean): boolean => {
      const { state, engine } = board((s) => {
        // Alice's predator hunts, so the turn is Carol's.
        const tf = s.frames[0]!;
        if (tf.kind === "turn") tf.seat = "Carol";
        mata(s, ability);
        Object.assign(must(s, "N"), { blood: 1 });
        give(s, "Alice", "Tainted Vitae");
      });
      pick(engine, "hunt:N");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "play:Tainted Vitae");
        return over(state)();
      });
      return seen;
    };
    expect([vitae(true), vitae(false)]).toEqual([true, false]);
  });
});

describe("what she is once the card is in play [LSJ 20101013] [RTR 20070707]", () => {
  /** Alice plays `card` with, or on, V1, and it lands. */
  function inPlay(card: string, tweak: (s: GameState) => void = () => {}, asMaster = false) {
    const b = board((s) => {
      if (asMaster) master(s);
      mata(s);
      give(s, "Alice", card);
      tweak(s);
    });
    const opts = ids(b.engine).filter((o) => o.startsWith(`play:${card}`) && o.includes("V1"));
    expect(opts.length, card).toBeGreaterThan(0);
    pick(b.engine, opts[0]!);
    drive(b.engine, () => entry(b.state, "V1", card) !== undefined, ["vote:V1:for"]);
    return b;
  }
  const become = (b: { engine: VtesEngine }, sect: "sabbat" | "anarch" | "camarilla" | "independent"): void =>
    b.engine.emit({ type: "MinionSectChanged", minion: "V1", sect });

  it("a card that works only for its sect is silent, and speaks once she's of it", () => {
    for (const [card, sect, asMaster] of [
      ["Abbot", "sabbat", false], ["Blooding", "sabbat", false], ["Firebrand", "anarch", false], ["Libertas", "anarch", true],
    ] as const) {
      const b = inPlay(card, undefined, asMaster);
      expect(entry(b.state, "V1", card)!.silenced, card).toBeDefined();
      expect(entry(b.state, "V1", card)!.statics, card).toEqual({});
      become(b, sect);
      expect(entry(b.state, "V1", card)!.silenced, card).toBeUndefined();
      expect(entry(b.state, "V1", card)!.statics.onlyForBearer, card).toEqual({ sect });
      become(b, "independent");
      expect(entry(b.state, "V1", card)!.silenced, card).toBeDefined();
    }
  });

  it("a card that works only for its clan is silent on her, and works on one of the clan", () => {
    for (const [card, clan] of [
      ["Sight Beyond Sight", "Salubri"], ["Saulot's Avenging Fist", "Salubri"], ["Saulot's Guiding Wisdom", "Salubri"],
      ["Saulot's Healing Touch", "Salubri"], ["Aching Beauty", "Toreador"],
    ] as const) {
      const b = inPlay(card, undefined, true);
      expect(entry(b.state, "V1", card)!.silenced, card).toBeDefined();
      const real = inPlay(card, (s) => Object.assign(must(s, "V1"), { clan }), true);
      expect(entry(real.state, "V1", card)!.silenced, card).toBeUndefined();
    }
    // These two say "the vampire with this card" and "that vampire".
    for (const card of ["Infernal Pact", "Talons of the Dead", "Artistically Inept"]) {
      expect(entry(inPlay(card, undefined, true).state, "V1", card)!.silenced, card).toBeUndefined();
    }
  });

  it("Blooding gives her the blood as she plays it, but she isn't Black Hand", () => {
    const b = inPlay("Blooding");
    drive(b.engine, over(b.state));
    expect(blood(b.state, "V1")).toBe(7);
    expect(isBlackHand(must(b.state, "V1"))).toBe(false);
    become(b, "sabbat");
    expect(isBlackHand(must(b.state, "V1"))).toBe(true);
  });

  it("Childling Muse and Khabar: Glory give her no bleed; Khabar: Glory still unlocks her and burns", () => {
    const bleed = (b: { state: GameState; engine: VtesEngine }): number => {
      drive(b.engine, over(b.state));
      must(b.state, "V1").locked = false;
      pick(b.engine, "bleed:V1");
      const af = b.state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no bleed");
      return currentBleed(b.state, af);
    };
    expect(bleed(inPlay("Childling Muse"))).toBe(1);
    expect(bleed(inPlay("Childling Muse", (s) => Object.assign(must(s, "V1"), { clan: "Malkavian" })))).toBe(2);
    const khabar = inPlay("Khabar: Glory");
    expect(must(khabar.state, "V1").locked).toBe(false);
    expect(bleed(khabar)).toBe(1);
    expect(bleed(inPlay("Khabar: Glory", (s) => Object.assign(must(s, "V1"), { clan: "Banu Haqim" })))).toBe(2);
    drive(khabar.engine, () => events(khabar.state, "PermanentBurned").some((e) => e.name === "Khabar: Glory"));
  });

  it("Crypt's Sons can't break a block for her, but still shoot", () => {
    const breaks = (sect: "independent" | "anarch"): boolean => {
      const { state, engine } = board((s) => {
        mata(s, true, "V1", { sect });
        attach(s, "V1", "cs", "Crypt's Sons", { life: 3 });
      });
      pick(engine, "bleed:V1");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "ability:Crypt's Sons");
        return over(state)();
      }, ["block:M"]);
      expect(events(state, "DamageInflicted").filter((e) => e.minion === "M").length).toBeGreaterThan(1);
      return seen;
    };
    expect(breaks("independent")).toBe(false);
    expect(breaks("anarch")).toBe(true);
  });

  it("Stolen Police Cruiser gives her neither bonus, and burning it doesn't lock her", () => {
    const run = (sect: "independent" | "anarch") => {
      const b = board((s) => {
        mata(s, true, "V1", { sect });
        attach(s, "V1", "spc", "Stolen Police Cruiser");
      });
      pick(b.engine, "bleed:V1");
      const af = b.state.frames.find((f) => f.kind === "action");
      if (af?.kind !== "action") throw new Error("no bleed");
      return [currentBleed(b.state, af), currentIntercept(b.state, af.actionId, "W")];
    };
    expect(run("independent")).toEqual([1, 0]);
    expect(run("anarch")).toEqual([2, -1]);
    for (const [sect, locked] of [["independent", false], ["anarch", true]] as const) {
      const b = board((s) => {
        const tf = s.frames[0]!;
        if (tf.kind === "turn") tf.seat = "Bob";
        mata(s, true, "V1", { sect });
        attach(s, "V1", "spc", "Stolen Police Cruiser");
      });
      pick(b.engine, "act:Stolen Police Cruiser:spc:burn:M");
      drive(b.engine, over(b.state));
      expect(entry(b.state, "V1", "Stolen Police Cruiser")).toBeUndefined();
      expect(must(b.state, "V1").locked, sect).toBe(locked);
    }
  });

  it("Gift of Proteus: she stores the cards, and then can't play them", () => {
    const run = (clan: string): boolean => {
      const b = board((s) => {
        mata(s, true, "V1", { clan, disciplines: { pro: "superior" } });
        give(s, "Alice", "Gift of Proteus", "Earth Meld", "Claws of the Dead");
      });
      pick(b.engine, "play:Gift of Proteus");
      drive(b.engine, () => over(b.state)() && entry(b.state, "V1", "Gift of Proteus") !== undefined, [
        "choice:Gift of Proteus",
      ]);
      expect((entry(b.state, "V1", "Gift of Proteus")!.stored ?? []).length, clan).toBeGreaterThan(0);
      must(b.state, "V1").locked = false;
      pick(b.engine, "bleed:V1");
      let seen = false;
      drive(b.engine, () => {
        seen ||= ids(b.engine).some((o) => /^play:(Earth Meld|Claws of the Dead)/.test(o));
        return over(b.state)();
      }, ["block:M"]);
      return seen;
    };
    expect(run("Ravnos")).toBe(false);
    expect(run("Gangrel")).toBe(true);
  });

  it("Under Siege: she plays it, and only a real Sabbat vampire uses it", () => {
    const { state, engine } = board((s) => {
      mata(s);
      seat(s, "Alice").minions.push(makeMinion("S", "Alice", { sect: "sabbat" }));
      seat(s, "Alice").permanents.push({
        card: { id: "us", name: "Under Siege" }, controller: "Alice", locked: false, usedThisPhase: false, statics: {}, tags: [],
        counters: 3,
      });
      const tf = s.frames[0]!;
      if (tf.kind === "turn") tf.seat = "Carol";
    });
    pick(engine, "bleed:N");
    drive(engine, () => offered(engine, "ability:Under Siege"));
    expect(ids(engine).filter((o) => o.startsWith("ability:Under Siege"))).toEqual(["ability:Under Siege:us:S"]);
  });

  it("between plays she's an Independent Ravnos to every other card", () => {
    const { state } = board((s) => mata(s));
    const m = must(state, "V1");
    expect([m.clan, m.sect]).toEqual(["Ravnos", "independent"]);
    // Only the two questions that a play asks say otherwise, and only for
    // the play: the readers of a bonus, an aura, or a rush read these fields.
    expect(meetsClanAsThough(m, ["Brujah"])).toBe(true);
    expect(meetsSectAsThough(m, ["laibon"])).toBe(true);
    const debate = board((s) => {
      mata(s);
      seat(s, "Alice").permanents.push({
        card: { id: "bd", name: "Brujah Debate" }, controller: "Alice", locked: false, usedThisPhase: false, statics: {},
        tags: [], aura: cardSpecs.find((c) => c.name === "Brujah Debate")!.permanent!.aura!,
      });
    });
    expect(debate.state.seats[0]!.permanents[0]!.aura).toMatchObject({ clan: "Brujah" });
    pick(debate.engine, "bleed:V1");
    drive(debate.engine, () => debate.state.frames.some((f) => f.kind === "combat"), ["block:M"]);
    drive(debate.engine, over(debate.state));
    expect(events(debate.state, "DamageInflicted").find((e) => e.minion === "M")!.amount).toBe(1);
  });
});

describe("a bot with Mata Hari", () => {
  const decide = (b: { state: GameState; engine: VtesEngine }): string => {
    const dp = b.engine.decision()!;
    return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(b.state, dp.seat));
  };

  it("marks a card that would do nothing on her, and doesn't play it", () => {
    for (const card of ["Abbot", "Firebrand", "Praxis Seizure: Atlanta", "Childling Muse", "Fee Stake: Perth"]) {
      const b = board((s) => {
        mata(s);
        give(s, "Alice", card);
      });
      const o = b.engine.decision()!.options.filter((x) => x.kind === "playCard");
      expect(o.length, card).toBeGreaterThan(0);
      for (const x of o) expect(x, card).toMatchObject({ idle: true });
      expect(decide(b), card).not.toContain(card);
    }
  });

  it("isn't put off by a real Sabbat vampire's Abbot, or by a card that works on her", () => {
    const idle = (card: string, over: Partial<MinionState>): unknown[] => {
      const b = board((s) => {
        mata(s, true, "V1", over);
        give(s, "Alice", card);
      });
      return b.engine.decision()!.options.flatMap((x) => (x.kind === "playCard" ? [x.idle] : []));
    };
    expect(idle("Abbot", { sect: "sabbat" })).toEqual([undefined]);
    expect(idle("Praxis Seizure: Atlanta", { sect: "camarilla" })).toEqual([undefined]);
    expect(idle("Camarilla Exemplary", {})).toEqual([undefined]);
    expect(idle("Khabar: Glory", {})).toEqual([undefined]);
  });

  it("doesn't turn Anarch for cards that she can play already", () => {
    const gain = (ability: boolean): number | undefined => {
      const { engine } = board((s) => {
        // Untitled, because a titled vampire can't become Anarch at all (p. 24).
        mata(s, ability, "V1", { title: null });
        give(s, "Alice", "Camarilla Exemplary", "Rant!", "Stealing Years", "Anarch Salon");
      });
      const o = engine.decision()!.options.find((x) => x.id === "anarch:V1");
      if (o?.kind !== "takeAction") throw new Error("no Become Anarch");
      return o.sectGain;
    };
    expect(gain(false)).toBeGreaterThan(0);
    expect(gain(true)).toBe(0);
  });
});
