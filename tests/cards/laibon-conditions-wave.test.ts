/**
 * Bundle K, wave K2: what an action requires, and how a vampire came in
 * (docs/laibon-design.md §2, §8): Shasa Abu Badr (201277), Marijava Ghoul
 * (101164), Jibade el-Bahrawi (200703), Ganhuru (200493), The Guruhi Are the
 * Land (100873), Psychic Projection (101509), New in Town (101278), and
 * Legendary Vampire (101091).
 *
 * In every fixture it is Alice's turn; her prey is Bob, and her predator is
 * Carol.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { cardSpecs } from "../../src/cards/effects/cards.ts";
import type { GameEvent, GameState, LegalOption } from "../../src/engine/index.ts";
import {
  currentBleed, currentIntercept, currentStealth, enteredInInfluencePhase, VtesEngine,
} from "../../src/engine/index.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, drive, events, give, hurt, ids, intoCombat, must, offered, pick, seat,
  stock,
} from "./block-combat.ts";

const SHASA = "Shasa Abu Badr (G4)";
const JIBADE = "Jibade el-Bahrawi (G4)";
const GANHURU = "Ganhuru (G4)";
const LAND = "The Guruhi Are the Land";
const PROJECTION = "Psychic Projection";
const NEW = "New in Town";
const LEGEND = "Legendary Vampire";

type Tweak = (s: GameState) => void;

const turnOf = (state: GameState) => {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};
const actionOf = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const announced = (state: GameState) => (): boolean => state.frames.some((f) => f.kind === "action");
const settled = (state: GameState) => (): boolean => state.frames.every((f) => f.kind === "turn");
const with_ = (levels: Record<string, "basic" | "superior">): Tweak => (s) =>
  void (must(s, "V1").disciplines = levels);

/** V1 starts the action whose option has this prefix; the board as it's
 *  announced. */
const act = (prefix: string, ...tweaks: Tweak[]) => {
  const r = board((s) => {
    for (const t of tweaks) t(s);
  });
  const option = r.engine.decision()!.options.find((o) => o.id.startsWith(prefix));
  pick(r.engine, prefix);
  drive(r.engine, announced(r.state));
  return {
    ...r,
    option: option as Extract<LegalOption, { kind: "playCard" }>,
    bleed: () => currentBleed(r.state, actionOf(r.state)),
    stealth: () => currentStealth(r.state, actionOf(r.state).actionId),
  };
};
const playing = (...cards: string[]): Tweak => (s) => give(s, "Alice", ...cards);
const agent = () => new HeuristicAgent({ seed: 3 });

// ---------------------------------------------------------------------------
// What the action requires
// ---------------------------------------------------------------------------

describe("the Disciplines that an action card is played with", () => {
  it("every built action card that prints Presence can announce it", () => {
    const { cards } = catalogFile as unknown as CatalogFile;
    const MINION = ["Action", "Political Action", "Ally", "Retainer", "Equipment"];
    const all = cards.filter(
      (c) =>
        c.status === "playable" &&
        c.types.some((t) => MINION.includes(t)) &&
        !c.types.includes("Vampire") &&
        // A line of its own, not a mention ("a vampire with [pre]").
        /(^|\n)(\[[a-zA-Z]{3}\]( or )?)*\[(pre|PRE)\]/.test(c.text),
    );
    expect(all.length).toBeGreaterThan(10);
    const V = makeMinion("V", "Alice", { disciplines: { pre: "superior" } });
    for (const c of all) {
      const h = testRegistry[c.name]!;
      // A card with a line for each Discipline names its lines (Line Brawl).
      const variants = [undefined, ...(cardSpecs.find((s) => s.name === c.name)?.modes ?? []).map((m) => m.variant)];
      const levels = ["basic", "superior"] as const;
      const said = levels.flatMap((l) => variants.flatMap((v) => h.disciplinesUsed?.(V, l, v) ?? h.requiresDisciplines?.(l, v) ?? []));
      expect(said, c.name).toContain("pre");
    }
  });

  it("the announcement says which ones, and says nothing for a card that requires none", () => {
    const said = (prefix: string, ...t: Tweak[]) => events(act(prefix, ...t).state, "ActionAnnounced")[0]!.cardDisciplines;
    expect(said("play:Social Charm", with_({ pre: "basic" }), playing("Social Charm"))).toEqual(["pre"]);
    expect(said("play:Enthrall", with_({ obf: "basic" }), playing("Enthrall"))).toEqual(["obf"]);
    expect(said("play:Enthrall", with_({ obf: "basic", pre: "basic" }), playing("Enthrall"))).toEqual(["obf", "pre"]);
    expect(said("play:The Embrace", playing("The Embrace"))).toBeUndefined();
    expect(said("bleed:V1")).toBeUndefined();
  });
});

describe("Shasa Abu Badr (201277): +1 bleed with an action card that requires Presence", () => {
  const shasa: Tweak = (s) => asVampire(s, "V1", SHASA);

  it("bleeds for 1 more with Social Charm, and the option says so", () => {
    const his = act("play:Social Charm", shasa, with_({ pre: "basic" }), playing("Social Charm"));
    const plain = act("play:Social Charm", with_({ pre: "basic" }), playing("Social Charm"));
    expect([his.bleed(), plain.bleed()]).toEqual([3, 2]);
    expect([his.option.bleed, plain.option.bleed]).toEqual([3, 2]);
  });

  it("the Discipline that he plays the card with decides [LSJ 20011204-3]", () => {
    const enthrall = (levels: Record<string, "basic">) =>
      act("play:Enthrall", shasa, with_(levels), playing("Enthrall")).bleed();
    expect(enthrall({ pre: "basic" })).toBe(3);
    expect(enthrall({ obf: "basic" })).toBe(2);
  });

  it("works for the cards that take more than one Discipline", () => {
    const anarch: Tweak = (s) => {
      must(s, "V1").sect = "anarch";
      // Break the Bonds' [pre] line needs somebody to give the blood to.
      seat(s, "Alice").uncontrolled.push({ card: makeMinion("U", "Alice"), counters: 0 });
    };
    /** What he adds to the bleed that any other vampire would make. */
    const adds = (card: string, levels: Record<string, "basic">) => {
      const bleed = (...who: Tweak[]) => act(`play:${card}`, ...who, anarch, with_(levels), playing(card)).bleed();
      return bleed(shasa) - bleed();
    };
    expect(adds("The Platinum Protocol", { pre: "basic" })).toBe(1);
    expect(adds("The Platinum Protocol", { pre: "basic", pro: "basic" })).toBe(1);
    expect(adds("The Platinum Protocol", { pro: "basic" })).toBe(0);
    expect(adds("Break the Bonds", { ani: "basic", pre: "basic" })).toBe(1);
    expect(adds("Break the Bonds", { ani: "basic" })).toBe(0);
  });

  it("NEGATIVE: not on the plain bleed, or with a card for another Discipline", () => {
    expect(act("bleed:V1", shasa, with_({ pre: "superior" })).bleed()).toBe(1);
    const govern = act("play:Govern the Unaligned:basic", shasa, with_({ pre: "superior", dom: "basic" }), playing("Govern the Unaligned"));
    expect([govern.bleed(), govern.option.bleed]).toEqual([3, 3]);
  });

  it("NEGATIVE: not on a bleed that a card in play grants [LSJ 20080604]", () => {
    const { bleed } = act("act:Codex of the Edenic Groundskeepers:codex:bleed", shasa, with_({ pre: "superior" }), (s) => {
      attach(s, "V1", "codex", "Codex of the Edenic Groundskeepers");
    });
    expect(bleed()).toBe(1);
  });

  it("a game saved without the Disciplines loads, and reads the action as requiring none", () => {
    const { state } = act("play:Social Charm", shasa, with_({ pre: "basic" }), playing("Social Charm"));
    const old = JSON.parse(JSON.stringify(state)) as GameState;
    for (const e of old.eventLog) if (e.type === "ActionAnnounced") delete e.cardDisciplines;
    expect(currentBleed(old, actionOf(old))).toBe(2);
    expect(new VtesEngine(old, testRegistry).decision()).not.toBeNull();
  });
});

describe("Marijava Ghoul (101164): +1 stealth on an action that requires Presence", () => {
  const ghoul: Tweak = (s) => void attach(s, "V1", "gh", "Marijava Ghoul", { life: 2 });

  it("is employed for 2 blood, with 2 life, and is a ghoul and no mortal", () => {
    const { state, engine } = board(playing("Marijava Ghoul"));
    pick(engine, "play:Marijava Ghoul");
    drive(engine, settled(state));
    const p = must(state, "V1").attached.find((x) => x.card.name === "Marijava Ghoul")!;
    expect(p.life).toBe(2);
    expect(p.tags).toContain("ghoul");
    expect(p.tags).not.toContain("mortal");
    expect(blood(state, "V1")).toBe(5);
  });

  it("adds 1 to a bleed with Presence, and to an action that isn't a bleed", () => {
    expect(act("play:Social Charm", ghoul, with_({ pre: "basic" }), playing("Social Charm")).stealth()).toBe(1);
    const kindred: Tweak[] = [with_({ pre: "superior" }), playing("Enchant Kindred"), (s) =>
      void seat(s, "Alice").uncontrolled.push({ card: makeMinion("U", "Alice", { capacity: 3 }), counters: 0 })];
    expect(act("play:Enchant Kindred:superior", ...kindred).stealth()).toBe(1);
    expect(act("play:Enchant Kindred:superior", ghoul, ...kindred).stealth()).toBe(2);
  });

  it("NEGATIVE: nothing on a plain bleed, a hunt, or a card for another Discipline", () => {
    const pre = with_({ pre: "superior", dom: "basic", obf: "basic" });
    expect(act("bleed:V1", ghoul, pre).stealth()).toBe(0);
    expect(act("hunt:V1", ghoul, pre).stealth()).toBe(1);
    expect(act("play:Govern the Unaligned:basic", ghoul, pre, playing("Govern the Unaligned")).stealth()).toBe(0);
    expect(act("play:Enthrall", ghoul, with_({ obf: "basic" }), playing("Enthrall")).stealth()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Jibade el-Bahrawi
// ---------------------------------------------------------------------------

describe("Jibade el-Bahrawi (200703): stealth and a lower cost for what he brings in", () => {
  const his: Tweak = (s) => asVampire(s, "V1", JIBADE);
  /** The stealth of the action, and the pool and blood that it cost. */
  const bring = (card: string, ...tweaks: Tweak[]): [number, number, number] => {
    const r = act(`play:${card}`, playing(card), (s) => void Object.assign(must(s, "V1"), { clan: "Ishtarri", sect: "laibon" }), ...tweaks);
    const s = r.stealth();
    drive(r.engine, () => settled(r.state)() || r.engine.decision()?.window === "choice");
    return [s, 10 - seat(r.state, "Alice").pool, 7 - blood(r.state, "V1")];
  };

  it("an ally: +1 stealth, and 1 less pool", () => {
    expect(bring("Carlton Van Wyk")).toEqual([1, 2, 0]);
    expect(bring("Carlton Van Wyk", his)).toEqual([2, 1, 0]);
  });

  it("a retainer: +1 stealth, and 1 less blood", () => {
    expect(bring("Marijava Ghoul")).toEqual([1, 0, 2]);
    expect(bring("Marijava Ghoul", his)).toEqual([2, 0, 1]);
  });

  it("can employ with the 1 blood that it costs him", () => {
    const poor: Tweak = (s) => void (must(s, "V1").blood = 1);
    const offers = (...t: Tweak[]) =>
      offered(board((s) => [playing("Marijava Ghoul"), poor, ...t].forEach((f) => f(s))).engine, "play:Marijava Ghoul");
    expect([offers(), offers(his)]).toEqual([false, true]);
  });

  it("putting a vampire in play: +1 stealth, at the full cost", () => {
    const [stealth, pool, paid] = bring("The Embrace");
    expect(bring("The Embrace", his)).toEqual([stealth + 1, pool, paid]);
  });

  it("NEGATIVE: nothing on equipment, a hunt, or a bleed, or for another vampire", () => {
    expect(bring("Flamethrower", his)).toEqual(bring("Flamethrower"));
    expect(act("hunt:V1", his).stealth()).toBe(1);
    expect(act("bleed:V1", his).stealth()).toBe(0);
    const other: Tweak = (s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      asVampire(s, "V2", JIBADE);
    };
    expect(bring("Carlton Van Wyk", other)).toEqual([1, 2, 0]);
  });
});

// ---------------------------------------------------------------------------
// Ganhuru
// ---------------------------------------------------------------------------

describe("Ganhuru (200493)", () => {
  const PREVENT = `ability:${GANHURU}:V1:preventcombat`;
  const his: Tweak = (s) => asVampire(s, "V1", GANHURU);

  describe("prevents 1 non-aggravated damage each combat", () => {
    /** M strikes him for `strength`; the damage that he takes when he
     *  prevents whenever he can, and how often he was asked. */
    const struck = (strength: number, ...tweaks: Tweak[]): { lost: number; asked: number } => {
      const { state, engine } = intoCombat((s) => {
        his(s);
        must(s, "M").strength = strength;
        for (const t of tweaks) t(s);
      });
      let asked = 0;
      drive(
        engine,
        () => {
          if (offered(engine, PREVENT)) asked++;
          return settled(state)();
        },
        [PREVENT],
      );
      return { lost: 7 - blood(state, "V1"), asked };
    };

    it("once: 3 damage becomes 2, and he isn't asked again", () => {
      expect(struck(3)).toEqual({ lost: 2, asked: 1 });
      expect(struck(1)).toEqual({ lost: 0, asked: 1 });
    });

    it("NEGATIVE: not aggravated damage, even while he treats it as normal [LSJ 20040812-2]", () => {
      const claws: Tweak = (s) => void attach(s, "M", "ft", "Flamethrower");
      const run = (...t: Tweak[]) => {
        const { state, engine } = intoCombat((s) => [his, claws, ...t].forEach((f) => f(s)));
        drive(engine, hurt(state, "V1"), ["ability:Flamethrower:ft:strike"]);
        const f = state.frames.find((x) => x.kind === "combat");
        expect(f?.kind === "combat" && f.pendingDamage[0]?.aggravated).toBe(true);
        return offered(engine, PREVENT);
      };
      expect(run()).toBe(false);
      const calm: Tweak = (s) =>
        void must(s, "V1").attached.push({
          card: { id: "calm", name: "calm" }, locked: false, usedThisPhase: false, tags: [],
          statics: { aggravatedAsNormalInCombat: true },
        });
      expect(run(calm)).toBe(false);
    });
  });

  describe("gains a pool on a bleed of your prey while Ubende is ready", () => {
    const ubende = (who: string, over = {}): Tweak => (s) =>
      void seat(s, who).minions.push(makeMinion("UB", who, { name: "Ubende (G4)", ...over }));
    /** Alice's pool after V1's bleed. */
    const pool = (prefer: string[], ...tweaks: Tweak[]): number => {
      const { state, engine } = board((s) => [his, ...tweaks].forEach((f) => f(s)));
      pick(engine, "bleed:V1");
      drive(engine, settled(state), prefer);
      return seat(state, "Alice").pool;
    };

    it("under any controller", () => {
      expect(pool([], ubende("Alice"))).toBe(11);
      expect(pool([], ubende("Carol"))).toBe(11);
    });

    it("NEGATIVE: with no Ubende, or one in torpor", () => {
      expect(pool([])).toBe(10);
      expect(pool([], ubende("Alice", { inTorpor: true }))).toBe(10);
    });

    it("NEGATIVE: when the bleed is blocked, or falls on somebody who isn't your prey", () => {
      expect(pool(["block:M"], ubende("Alice"))).toBe(10);
      // Bob deflects it to Carol.
      const { state, engine } = board((s) => [his, ubende("Alice"), (x: GameState) => give(x, "Bob", "Deflection")].forEach((f) => f(s)));
      pick(engine, "bleed:V1");
      drive(engine, settled(state), ["play:Deflection"]);
      expect([seat(state, "Alice").pool, seat(state, "Bob").pool, seat(state, "Carol").pool]).toEqual([10, 10, 9]);
    });

    it("NEGATIVE: when another vampire of yours bleeds", () => {
      const { state, engine } = board((s) => {
        his(s);
        ubende("Alice")(s);
      });
      pick(engine, "bleed:UB");
      drive(engine, settled(state));
      expect(seat(state, "Alice").pool).toBe(10);
    });
  });
});

// ---------------------------------------------------------------------------
// The Guruhi Are the Land
// ---------------------------------------------------------------------------

describe("The Guruhi Are the Land (100873): a line for each kind of action", () => {
  const guruhi: Tweak = (s) => void (must(s, "V1").clan = "Guruhi");
  /** V1 takes the action, and every line of the card that she's offered. */
  const lines = (prefix: string, ...tweaks: Tweak[]): string[] => {
    const { state, engine } = board((s) => {
      give(s, "Alice", LAND);
      for (const t of tweaks) t(s);
    });
    pick(engine, prefix);
    const seen = new Set<string>();
    drive(engine, () => {
      if (state.frames.length > 1) for (const i of ids(engine)) if (i.startsWith(`play:${LAND}`)) seen.add(i);
      return settled(state)();
    });
    return [...seen];
  };
  /** V1 takes the action and plays the card on it; the board afterward. */
  const after = (prefix: string, prefer: string[], ...tweaks: Tweak[]) => {
    const { state, engine } = board((s) => {
      guruhi(s);
      give(s, "Alice", LAND);
      for (const t of tweaks) t(s);
    });
    pick(engine, prefix);
    drive(engine, () => events(state, "CardPlayed").some((e) => e.name === LAND), [`play:${LAND}`, ...prefer]);
    drive(engine, settled(state), prefer);
    return state;
  };
  const gun: Tweak = (s) => give(s, "Alice", "Flamethrower");
  const spare: Tweak = (s) => {
    seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
    attach(s, "V2", "gun", ".44 Magnum");
  };
  const hungry: Tweak = (s) => void (must(s, "V1").blood = 3);

  it("offers one line on each, and it's that action's", () => {
    const variant = (l: string[]) => l.map((i) => /bleed|hunt|equip/.exec(i.slice(LAND.length))?.[0]);
    expect(variant(lines("bleed:V1", guruhi))).toEqual(["bleed"]);
    expect(variant(lines("hunt:V1", guruhi))).toEqual(["hunt"]);
    expect(variant(lines("play:Flamethrower", guruhi, gun))).toEqual(["equip"]);
    // Taking equipment from another minion is an equip action too (p. 20).
    expect(variant(lines("equip:V1:V2", guruhi, spare))).toEqual(["equip"]);
  });

  it("a bleed gets +1, and it's limited", () => {
    const state = after("bleed:V1", []);
    expect(seat(state, "Bob").pool).toBe(8);
    expect(events(state, "BleedAmountModified").map((e) => [e.delta, e.limited])).toEqual([[1, true]]);
    // Conditioning's bonus is limited as well (p. 10).
    const second = after("bleed:V1", ["play:Conditioning"], (s) => {
      must(s, "V1").disciplines = { dom: "basic" };
      give(s, "Alice", "Conditioning");
    });
    expect(events(second, "CardPlayed").map((e) => e.name)).toEqual([LAND]);
  });

  it("a hunt gains 1 more, and only if it succeeds", () => {
    expect(blood(after("hunt:V1", [], hungry), "V1")).toBe(5);
    const blocked = after("hunt:V1", ["block:M"], hungry, (s) => void attach(s, "M", "w", "Marijava Ghoul", { statics: { intercept: 1 } }));
    expect(blood(blocked, "V1")).toBeLessThanOrEqual(3);
  });

  it("on a hunt that steals, the blood comes from the target [RTR 20030519]", () => {
    const state = after("act:Legacy of Caine:lc:stealhunt:V1:M", [], hungry, (s) =>
      void attach(s, "V1", "lc", "Legacy of Caine", { controller: "Bob", owner: "Bob" }));
    expect([blood(state, "V1"), blood(state, "M")]).toEqual([5, 5]);
  });

  it("an equip action unlocks her, free, and only if it succeeds", () => {
    expect(must(after("play:Flamethrower", [], gun), "V1")).toMatchObject({ locked: false, blood: 7 });
    expect(must(after("equip:V1:V2", [], spare), "V1").locked).toBe(false);
    const blocked = after("play:Flamethrower", ["block:M"], gun, (s) => void attach(s, "M", "w", "Marijava Ghoul", { statics: { intercept: 1 } }));
    expect(must(blocked, "V1").locked).toBe(true);
  });

  it("NEGATIVE: not for another clan, or on any other action", () => {
    expect(lines("bleed:V1")).toEqual([]);
    expect(lines("play:Marijava Ghoul", guruhi, playing("Marijava Ghoul"))).toEqual([]);
    expect(lines("play:The Embrace", guruhi, playing("The Embrace"))).toEqual([]);
  });

  it("the bot plays the hunt line only for blood that she has room for", () => {
    const answer = (v1: number): string => {
      const { state, engine } = board((s) => {
        guruhi(s);
        Object.assign(must(s, "V1"), { blood: v1, capacity: 8 });
        give(s, "Alice", LAND);
      });
      pick(engine, "hunt:V1");
      drive(engine, can(engine, `play:${LAND}`));
      const dp = engine.decision()!;
      return agent().decide(dp, dp.options, viewFor(state, dp.seat));
    };
    expect(answer(2)).toMatch(new RegExp(`^play:${LAND}`));
    expect(answer(7)).toBe("pass");
  });
});

// ---------------------------------------------------------------------------
// Psychic Projection
// ---------------------------------------------------------------------------

describe("Psychic Projection (101509): intercept until your unlock phase", () => {
  const PLAY = `play:${PROJECTION}`;
  const crew: Tweak = (s) => {
    seat(s, "Alice").minions.push(
      makeMinion("V2", "Alice", { inTorpor: true }),
      makeAlly("AL", "Alice", 2),
    );
    give(s, "Alice", PROJECTION);
    // Everybody has a library, so nothing else happens on the way round.
    for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 20);
  };
  const projected = (level: "basic" | "superior", prefix: string) => {
    const r = board((s) => {
      with_({ aus: level })(s);
      crew(s);
    });
    pick(r.engine, prefix);
    drive(r.engine, announced(r.state));
    expect(currentStealth(r.state, actionOf(r.state).actionId)).toBe(1);
    drive(r.engine, settled(r.state));
    return r;
  };
  /** A bleed of Alice by Carol's N, and each minion's intercept against it. */
  const intercepts = (state: GameState, ...minions: string[]): number[] => {
    const s = structuredClone(state);
    Object.assign(turnOf(s), { seat: "Carol", phase: "minion", turnNumber: turnOf(s).turnNumber + 2 });
    must(s, "N").locked = false;
    for (const m of ["V1", "V2", "AL"]) must(s, m).locked = false;
    const engine = new VtesEngine(s, testRegistry);
    pick(engine, "bleed:N");
    return minions.map((m) => currentIntercept(s, actionOf(s).actionId, m));
  };

  it("basic: goes on any minion you control, in torpor or an ally, for +2", () => {
    const start = board((s) => {
      with_({ aus: "basic" })(s);
      crew(s);
    });
    const targets = ids(start.engine).filter((i) => i.startsWith(PLAY)).map((i) => i.split(":").find((x) => ["V2", "AL"].includes(x)) ?? "V1");
    expect(targets.sort()).toEqual(["AL", "V1", "V2"]);
    const { state } = projected("basic", ids(start.engine).find((i) => i.startsWith(PLAY) && i.includes("AL"))!);
    expect(must(state, "AL").attached.map((p) => p.card.name)).toEqual([PROJECTION]);
    expect(intercepts(state, "AL", "V1")).toEqual([2, 0]);
  });

  it("superior: in play, +1 for each of your minions and nobody else's", () => {
    const { state } = projected("superior", `${PLAY}:superior`);
    expect(seat(state, "Alice").permanents.map((p) => p.card.name)).toEqual([PROJECTION]);
    expect(intercepts(state, "V1", "AL", "M")).toEqual([1, 1, 0]);
  });

  it("both burn in your next unlock phase, and not in anybody else's", () => {
    for (const level of ["basic", "superior"] as const) {
      const { state, engine } = projected(level, `${PLAY}:${level}`);
      const inPlay = () =>
        seat(state, "Alice").permanents.length + seat(state, "Alice").minions.flatMap((m) => m.attached).length;
      expect(inPlay(), level).toBe(1);
      const walk = (who: string) =>
        drive(engine, () => turnOf(state).seat === who && turnOf(state).phase === "minion", ["pass", "end"]);
      walk("Bob");
      expect(inPlay(), level).toBe(1);
      walk("Carol");
      expect(inPlay(), level).toBe(1);
      walk("Alice");
      expect(inPlay(), level).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// How a vampire came in
// ---------------------------------------------------------------------------

describe("the record of the influence phase that a vampire came in", () => {
  const waiting = (who: string, id: string, capacity = 7): Tweak => (s) =>
    void seat(s, who).uncontrolled.push({ card: makeMinion(id, who, { capacity, blood: 0 }), counters: capacity });
  const influence: Tweak = (s) => void Object.assign(turnOf(s), { phase: "influence", influenceStarted: true });
  const walk = (state: GameState, engine: VtesEngine, who: string, phase: string, prefer: string[] = []) =>
    drive(engine, () => turnOf(state).seat === who && turnOf(state).phase === phase, [...prefer, "pass", "end"]);
  /** Alice moves UA out in her influence phase, and Bob moves UB in his. Then
   *  round to Alice's master phase. */
  const round = (...tweaks: Tweak[]) => {
    const r = board((s) => {
      waiting("Alice", "UA")(s);
      waiting("Bob", "UB")(s);
      for (const who of ["Alice", "Bob", "Carol"]) stock(s, who, 20);
      for (const t of tweaks) t(s);
    });
    const go = ["inf:out:UA", "inf:out:UB"];
    walk(r.state, r.engine, "Bob", "master", go);
    const first = turnOf(r.state).turnNumber - 1;
    walk(r.state, r.engine, "Alice", "master", go);
    return { ...r, first };
  };
  const targets = (engine: VtesEngine, card: string) =>
    [...new Set(ids(engine).filter((i) => i.startsWith(`play:${card}`)).map((i) => i.split(":")[3]))].sort();

  it("says the turn, whose phase it was, and whose region", () => {
    const { state, first } = round();
    expect(must(state, "UA").enteredInInfluence).toEqual({ turn: first, phaseOf: "Alice", region: "Alice" });
    expect(must(state, "UB").enteredInInfluence).toEqual({ turn: first + 1, phaseOf: "Bob", region: "Bob" });
  });

  it("NEGATIVE: isn't written in another phase, and an older one is cleared", () => {
    const { state, engine } = board((s) => {
      waiting("Alice", "UA")(s);
      seat(s, "Alice").uncontrolled[0]!.card.enteredInInfluence = { turn: 1, phaseOf: "Alice", region: "Alice" };
    });
    (engine as unknown as { emit(e: GameEvent): void }).emit({ type: "VampireEnteredPlay", seat: "Alice", minion: "UA", blood: 3 });
    expect(must(state, "UA").enteredPlayTurn).toBeDefined();
    expect(must(state, "UA").enteredInInfluence).toBeUndefined();
  });

  it("New in Town goes on Bob's vampire and Legendary Vampire on Alice's, after one round", () => {
    const { engine } = round((s) => give(s, "Alice", NEW, LEGEND));
    expect(targets(engine, NEW)).toEqual(["UB"]);
    expect(targets(engine, LEGEND)).toEqual(["UA"]);
  });

  it("a second round later, neither can be played", () => {
    const { state, engine } = round((s) => give(s, "Alice", NEW, LEGEND));
    walk(state, engine, "Bob", "master");
    walk(state, engine, "Alice", "master");
    expect([targets(engine, NEW), targets(engine, LEGEND)]).toEqual([[], []]);
  });

  /** Alice's master phase in turn 9, after her turn 6. */
  const master = (card: string, ...tweaks: Tweak[]) =>
    board((s) => {
      Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1, turnNumber: 9 });
      seat(s, "Alice").lastTurnEnded = 6;
      give(s, "Alice", card);
      for (const t of tweaks) t(s);
    });
  const came = (minion: string, turn: number, phaseOf: string, over = {}): Tweak => (s) => {
    const m = must(s, minion);
    Object.assign(m, { capacity: 7, enteredPlayTurn: turn, enteredInInfluence: { turn, phaseOf, region: m.controller }, ...over });
  };

  describe("New in Town (101278)", () => {
    const on = (...t: Tweak[]) => targets(master(NEW, ...t).engine, NEW);

    it("any Methuselah's phase since your last turn, on anyone's vampire, in torpor too", () => {
      expect(on(came("M", 7, "Bob"), came("N", 8, "Carol", { inTorpor: true }), came("V1", 8, "Carol"))).toEqual(["M", "N", "V1"]);
    });

    it("NEGATIVE: capacity 8, your own last turn, or a vampire that came in any other way", () => {
      expect(on(came("M", 7, "Bob", { capacity: 8 }))).toEqual([]);
      expect(on(came("V1", 6, "Alice"))).toEqual([]);
      // The Embrace, or an action: in play since the last turn, but no record.
      expect(on((s) => void Object.assign(must(s, "M"), { capacity: 1, enteredPlayTurn: 7 }))).toEqual([]);
    });

    const bearer = () => {
      const r = master(NEW, came("M", 7, "Bob"));
      pick(r.engine, `play:${NEW}`);
      drive(r.engine, settled(r.state));
      return r;
    };

    it("takes 1 stealth from its vampire", () => {
      const { state } = bearer();
      expect(must(state, "M").attached.map((p) => [p.card.name, p.controller])).toEqual([[NEW, "Alice"]]);
      const s = structuredClone(state);
      Object.assign(turnOf(s), { seat: "Bob", phase: "minion" });
      const engine = new VtesEngine(s, testRegistry);
      pick(engine, "hunt:M");
      expect(currentStealth(s, actionOf(s).actionId)).toBe(0);
    });

    it("that vampire alone can burn it, as a directed action", () => {
      const { state } = bearer();
      Object.assign(turnOf(state), { seat: "Bob", phase: "minion" });
      const engine = new VtesEngine(state, testRegistry);
      const burns = ids(engine).filter((i) => i.startsWith(`act:${NEW}`));
      expect(burns.map((i) => i.split(":").at(-1))).toEqual(["M"]);
      pick(engine, burns[0]!);
      expect(actionOf(state)).toMatchObject({ directed: true, target: "Alice" });
      drive(engine, settled(state));
      expect(must(state, "M").attached).toEqual([]);
    });

    it("the bot puts it on its predator's vampire, and never on its own", () => {
      const answer = (...t: Tweak[]) => {
        const { state, engine } = master(NEW, ...t);
        const dp = engine.decision()!;
        expect(targets(engine, NEW).length).toBeGreaterThan(0);
        return agent().decide(dp, dp.options, viewFor(state, dp.seat));
      };
      expect(answer(came("V1", 8, "Alice"), came("M", 7, "Bob"), came("N", 8, "Carol")).split(":")[3]).toBe("N");
      expect(answer(came("V1", 8, "Alice"))).not.toContain(NEW);
    });
  });

  describe("Legendary Vampire (101091)", () => {
    const mine = came("V1", 6, "Alice");
    const on = (...t: Tweak[]) => targets(master(LEGEND, ...t).engine, LEGEND);

    it("a vampire of capacity 7 or more from your last influence phase, whoever controls it now", () => {
      expect(on(mine)).toEqual(["V1"]);
      expect(on(came("M", 6, "Alice", { enteredInInfluence: { turn: 6, phaseOf: "Alice", region: "Alice" } }))).toEqual(["M"]);
    });

    it("NEGATIVE: capacity 6, another phase, another region, or any other way in", () => {
      expect(on(came("V1", 6, "Alice", { capacity: 6 }))).toEqual([]);
      expect(on(came("V1", 3, "Alice"))).toEqual([]);
      expect(on(came("M", 7, "Bob"))).toEqual([]);
      expect(on(came("M", 6, "Alice"))).toEqual([]);
      expect(on((s) => void Object.assign(must(s, "V1"), { capacity: 7, enteredPlayTurn: 6 }))).toEqual([]);
    });

    it("NEGATIVE: a vampire who merged in that phase [LSJ 20030519-2]", () => {
      const { state, engine } = board((s) => {
        influence(s);
        Object.assign(must(s, "V1"), { name: JIBADE, capacity: 9 });
        seat(s, "Alice").uncontrolled.push({
          card: makeMinion("ADV", "Alice", { name: "Jibade el-Bahrawi (G4 ADV)", capacity: 9, blood: 0 }), counters: 0,
        });
      });
      (engine as unknown as { emit(e: GameEvent): void }).emit({
        type: "VampireMerged", seat: "Alice", cardId: "ADV", minion: "V1",
        base: JIBADE, advanced: "Jibade el-Bahrawi (G4 ADV)", capacity: 9,
      });
      expect(must(state, "V1").merged).toBeDefined();
      seat(state, "Alice").lastTurnEnded = turnOf(state).turnNumber;
      expect(enteredInInfluencePhase(state, must(state, "V1"), "Alice", "yourLast")).toBe(false);
    });

    const legend = () => {
      const r = master(LEGEND, mine);
      pick(r.engine, `play:${LEGEND}`);
      drive(r.engine, settled(r.state));
      return r;
    };

    it("costs 2 pool, and gives +2 bleed", () => {
      const { state, engine } = legend();
      expect(seat(state, "Alice").pool).toBe(8);
      drive(engine, at(engine, "Alice", "turn.minion"));
      pick(engine, "bleed:V1");
      expect(currentBleed(state, actionOf(state))).toBe(3);
    });

    it("gives +2 votes, and any vampire can call a referendum to burn it, at +1 stealth", () => {
      const { state } = legend();
      Object.assign(turnOf(state), { seat: "Bob", phase: "minion" });
      seat(state, "Bob").minions.push(makeAlly("AL", "Bob", 2));
      const engine = new VtesEngine(state, testRegistry);
      const calls = ids(engine).filter((i) => i.startsWith(`act:${LEGEND}`));
      expect(calls.map((i) => i.split(":").at(-1)).sort()).toEqual(["M", "W"]);
      pick(engine, calls[0]!);
      const af = actionOf(state);
      expect([af.political, currentStealth(state, af.actionId)]).toEqual([true, 1]);
      drive(engine, can(engine, "vote:V1:against"));
      pick(engine, "vote:V1:against");
      const f = state.frames.find((x) => x.kind === "referendum");
      expect(f?.kind === "referendum" && f.votes.map((v) => [v.count, v.inFavor])).toEqual([[2, false]]);
      drive(engine, settled(state));
      expect(must(state, "V1").attached.map((p) => p.card.name)).toEqual([LEGEND]);
    });

    it("the referendum burns it when it passes", () => {
      const { state } = legend();
      Object.assign(turnOf(state), { seat: "Bob", phase: "minion" });
      must(state, "W").title = "prince";
      must(state, "W").sect = "camarilla";
      const engine = new VtesEngine(state, testRegistry);
      pick(engine, `act:${LEGEND}`);
      drive(engine, settled(state), ["vote:W:for", "vote:M:for"]);
      expect(must(state, "V1").attached).toEqual([]);
    });

    it("the bot puts it on its own vampire", () => {
      const { state, engine } = master(LEGEND, mine, (s) => void (seat(s, "Alice").pool = 20));
      const dp = engine.decision()!;
      expect(agent().decide(dp, dp.options, viewFor(state, dp.seat))).toMatch(new RegExp(`^play:${LEGEND}:[^:]*:V1`));
    });
  });

  it("a game saved without the record loads, and offers neither card", () => {
    const { state } = round((s) => give(s, "Alice", NEW, LEGEND));
    const old = JSON.parse(JSON.stringify(state)) as GameState;
    for (const m of old.seats.flatMap((s) => s.minions)) delete m.enteredInInfluence;
    const engine = new VtesEngine(old, testRegistry);
    expect(engine.decision()?.seat).toBe("Alice");
    expect([targets(engine, NEW), targets(engine, LEGEND)]).toEqual([[], []]);
  });
});
