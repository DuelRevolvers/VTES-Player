/**
 * What the AI makes of Bundle E's waves E3 to E6 (docs/tzimisce-design.md
 * §8.4 to §8.7): hand strikes made aggravated, Laika's strike for blood,
 * Inner Essence's discount, and the cards that can help or hurt anybody's
 * minion. Every option comes from the real engine.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { GameState, VtesEngine } from "../../src/engine/index.ts";
import {
  asVampire, at, attach, board, can, combat, drive, give, intoCombat, must, offered, pending, pick, seat, strikeTime,
} from "../cards/block-combat.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";

const VIC = { vic: "superior" } as const;

/** The AI's answer to the decision that's open. */
function answer(state: GameState, engine: VtesEngine): string {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 3 }).decide(dp, dp.options, viewFor(state, dp.seat));
}

describe("aggravated hands", () => {
  const LAMBACH = "ability:Lambach (G2):V1:aggravated";
  const MARAUDER = "play:Chiropteran Marauder:superior";
  const setup = (s: GameState): void => {
    must(s, "V1").disciplines = { ...VIC };
    give(s, "Alice", "Chiropteran Marauder");
  };
  /** Alice before strikes are chosen, with one of the two on offer. */
  function early(way: string, tweak: (s: GameState) => void = () => {}) {
    const r = intoCombat((s) => {
      if (way === LAMBACH) asVampire(s, "V1", "Lambach (G2)");
      else setup(s);
    });
    drive(r.engine, at(r.engine, "Alice", "combat.beforeStrikes"));
    tweak(r.state);
    expect(offered(r.engine, way)).toBe(true);
    return answer(r.state, r.engine);
  }

  it.each([LAMBACH, MARAUDER])("%s is used when a hand strike can land", (way) => {
    expect(early(way)).toContain(way);
  });

  it.each([LAMBACH, MARAUDER])("%s isn't used at long range, with the last blood, or on an ally", (way) => {
    expect(early(way, (s) => void (combat(s)!.range = "long"))).toBe("pass");
    expect(early(way, (s) => void (must(s, "V1").blood = 1))).toBe("pass");
    expect(early(way, (s) => void (must(s, "M").kind = "ally"))).toBe("pass");
  });

  it("isn't used after the other side chooses a dodge, and is after a hand strike", () => {
    const late = (theirs: string): string => {
      const { state, engine } = intoCombat((s) => {
        setup(s);
        must(s, "M").disciplines = { cel: "basic" };
        give(s, "Bob", "Stutter-Step");
      });
      drive(engine, strikeTime(engine, "Alice"));
      pick(engine, "strike:hand");
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, theirs);
      drive(engine, at(engine, "Alice", "combat.beforeResolution"));
      expect(offered(engine, MARAUDER)).toBe(true);
      expect(viewFor(state, "Alice").combat?.myStrikeStopped).toBe(theirs !== "strike:hand");
      expect(viewFor(state, "Bob").combat?.myStrikeStopped).toBe(false);
      return answer(state, engine);
    };
    expect(late("strike:hand")).toContain(MARAUDER);
    expect(late("play:Stutter-Step:basic")).toBe("pass");
  });
});

describe("Laika's strike", () => {
  const STRIKE = "ability:Laika (G4):V1:strike";
  const strike = (tweak: (s: GameState) => void): string => {
    const { state, engine } = intoCombat((s) => asVampire(s, "V1", "Laika (G4)"));
    drive(engine, strikeTime(engine, "Alice"));
    tweak(state);
    expect(offered(engine, "strike:hand")).toBe(true);
    expect(offered(engine, STRIKE)).toBe(true);
    return answer(state, engine);
  };

  it("is worth its blood when it does more than her hands", () => {
    expect(strike(() => {})).toBe(STRIKE);
    expect(strike((s) => void (combat(s)!.range = "long"))).toBe(STRIKE);
    // 2 damage ends it, and 1 doesn't.
    expect(strike((s) => void (must(s, "M").blood = 2))).toBe(STRIKE);
  });

  it("isn't when her hands do as much, or it takes her last blood", () => {
    expect(strike((s) => void (must(s, "V1").strength = 2))).toBe("strike:hand");
    expect(strike((s) => void (must(s, "V1").blood = 1))).toBe("strike:hand");
  });

  it("says that she reaches at long range, while she has the blood", () => {
    const maneuver = (blood: number): boolean | undefined => {
      const { state, engine } = intoCombat((s) => {
        asVampire(s, "V1", "Laika (G4)");
        must(s, "V1").attached[0]!.statics = { maneuverPerCombat: 1 };
      });
      must(state, "V1").blood = blood;
      drive(engine, can(engine, "maneuver:"));
      const o = engine.decision()!.options.find((x) => x.kind === "useManeuver");
      return o?.kind === "useManeuver" ? o.rangedStrikeAvailable : undefined;
    };
    expect(maneuver(3)).toBe(true);
    expect(maneuver(0)).not.toBe(true);
  });
});

describe("Inner Essence", () => {
  it("is played, and its discount is taken", () => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { ...VIC };
      give(s, "Alice", "Inner Essence", "Horrid Form");
    });
    drive(engine, can(engine, "play:Inner Essence:superior"));
    pick(engine, "play:Inner Essence:superior");
    drive(engine, () => pending(state) === undefined && offered(engine, "play:Horrid Form:superior"));
    const chosen = answer(state, engine);
    expect(chosen).toContain("play:Horrid Form");
    expect(chosen.endsWith(":credit")).toBe(true);
  });
});

/** The AI's answer when these options are the only ones besides stopping.
 *  Every prefix has to be on offer. */
function among(state: GameState, engine: VtesEngine, ...prefixes: string[]): string {
  const dp = engine.decision()!;
  for (const p of prefixes) expect(offered(engine, p), p).toBe(true);
  const options = dp.options.filter(
    (o) => o.id === "pass" || o.id === "end" || prefixes.some((p) => o.id.startsWith(p)),
  );
  return new HeuristicAgent({ seed: 3 }).decide(dp, options, viewFor(state, dp.seat));
}
const STOP = /^(pass|end)$/;

describe("waves E5 and E6: cards that can name anybody's minion", () => {
  it("Local 1111 feeds its own vampire, never a rival's", () => {
    const LOCAL = "act:Local 1111:loc:granted:V1:blood";
    const r = board((s) => {
      must(s, "V1").sect = "sabbat";
      attach(s, "V1", "loc", "Local 1111");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { sect: "sabbat", blood: 1 }));
      must(s, "M").sect = "sabbat";
    });
    expect(among(r.state, r.engine, `${LOCAL}:M`, `${LOCAL}:V2`)).toBe(`${LOCAL}:V2`);
    expect(among(r.state, r.engine, `${LOCAL}:M`)).toMatch(STOP);
  });

  it("Dr. Morrow marks a rival's ally, once, and never his own", () => {
    const GRAFT = "act:Dr. Morrow, The Skindoctor (G5):V1:granted:V1:counter";
    const r = board((s) => {
      asVampire(s, "V1", "Dr. Morrow, The Skindoctor (G5)");
      seat(s, "Alice").minions.push(makeAlly("A1", "Alice", 2));
      seat(s, "Bob").minions.push(makeAlly("B1", "Bob", 2));
    });
    expect(among(r.state, r.engine, `${GRAFT}:A1`, `${GRAFT}:B1`)).toBe(`${GRAFT}:B1`);
    expect(among(r.state, r.engine, `${GRAFT}:A1`)).toMatch(STOP);
    must(r.state, "B1").counters = { graft: 1 };
    expect(among(r.state, r.engine, `${GRAFT}:B1`)).toMatch(STOP);
  });

  it("Root of Vitality helps its own vampire and ally, never a rival's", () => {
    const ROOT = "play:Root of Vitality";
    const r = board((s) => {
      must(s, "V1").disciplines = { ...VIC };
      give(s, "Alice", "Root of Vitality");
      seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice", { inTorpor: true }),
        makeAlly("A1", "Alice", 1, { capacity: 3 }),
      );
      seat(s, "Bob").minions.push(makeAlly("B1", "Bob", 1, { capacity: 3 }));
      must(s, "M").inTorpor = true;
    });
    const rescues = [`${ROOT}:basic:V1:M`, `${ROOT}:basic:V1:V2`];
    const heals = [`${ROOT}:superior:V1:B1`, `${ROOT}:superior:V1:A1`];
    expect(among(r.state, r.engine, ...rescues)).toContain(rescues[1]);
    expect(among(r.state, r.engine, ...heals)).toContain(heals[1]);
    expect(among(r.state, r.engine, rescues[0]!, heals[0]!)).toMatch(STOP);
  });

  it("Bonecraft is burned with blood to spare, never with the last 2; Fleshcraft costs nothing", () => {
    const r = board((s) => {
      attach(s, "V1", "bc", "Bonecraft");
      attach(s, "V1", "fc", "Fleshcraft");
    });
    expect(among(r.state, r.engine, "act:Bonecraft")).toBe("act:Bonecraft:bc:burn:V1");
    must(r.state, "V1").blood = 2;
    expect(among(r.state, r.engine, "act:Bonecraft")).toMatch(STOP);
    expect(among(r.state, r.engine, "act:Fleshcraft")).toBe("act:Fleshcraft:fc:burn:V1");
  });
});

describe("Jack of Both Sides", () => {
  const JACK = "play:Jack of Both Sides";
  it("counts the price of the card it equips", () => {
    // With 3 pool, the bot keeps the 1 that a Sniper Rifle still costs. A
    // Kevlar Vest costs nothing now.
    const at = (card: string): string => {
      const r = board((s) => {
        give(s, "Alice", "Jack of Both Sides", card);
        seat(s, "Alice").pool = 3;
      });
      const jack = r.engine.decision()!.options.find((o) => o.id.startsWith(JACK));
      expect(jack).toMatchObject({ cost: { blood: 1, pool: 0 } });
      expect((jack as { more?: unknown }).more).toEqual(
        card === "Sniper Rifle" ? { blood: 0, pool: 1 } : undefined,
      );
      return among(r.state, r.engine, JACK);
    };
    expect(at("Kevlar Vest")).toContain(JACK);
    expect(at("Sniper Rifle")).toMatch(STOP);
  });

  it("takes the cheaper of two cards that do the same for it", () => {
    const r = board((s) => give(s, "Alice", "Jack of Both Sides", "Sniper Rifle", "Kevlar Vest"));
    expect(among(r.state, r.engine, `${JACK}:basic:V1:Alice-h1`, `${JACK}:basic:V1:Alice-h2`)).toContain("Alice-h2");
  });
});

describe("a lock whose chosen vampire may burn blood", () => {
  const place = (s: GameState, who: string, name: string): void => {
    seat(s, who).permanents.push({
      card: { id: "loc", name }, controller: who, locked: false, usedThisPhase: false, statics: {}, tags: ["location"],
    });
  };
  const PENTEX = "ability:Pentex™ Loves You!:loc:bleed";
  const bleeding = (who: string, blood = 7) => {
    const r = board((s) => {
      must(s, "V1").sect = "sabbat";
      place(s, who, "Pentex™ Loves You!");
    });
    pick(r.engine, "bleed:V1");
    must(r.state, "V1").blood = blood;
    drive(r.engine, can(r.engine, PENTEX));
    return r;
  };

  it("Pentex™ Loves You!: for its own bleed, with blood to spare, and then the burn", () => {
    const { state, engine } = bleeding("Alice");
    expect(among(state, engine, PENTEX)).toBe(PENTEX);
    pick(engine, PENTEX);
    drive(engine, can(engine, "burn:bleed:V1"));
    expect(among(state, engine, "burn:bleed:V1")).toBe("burn:bleed:V1");
    must(state, "V1").blood = 1;
    expect(among(state, engine, "burn:bleed:V1")).toBe("pass");
  });

  it("Pentex™ Loves You!: not for a rival's bleed, or a vampire on its last blood", () => {
    const rival = bleeding("Bob");
    expect(rival.engine.decision()!.seat).toBe("Bob");
    expect(among(rival.state, rival.engine, PENTEX)).toBe("pass");
    const last = bleeding("Alice", 1);
    expect(among(last.state, last.engine, PENTEX)).toBe("pass");
  });

  it("The Rumor Mill: its own free vampire that can't reach the action, and nobody else", () => {
    const mill = (m: string) => `ability:The Rumor Mill, Tabloid Newspaper:loc:intercept:${m}`;
    const r = board((s) => place(s, "Bob", "The Rumor Mill, Tabloid Newspaper"));
    pick(r.engine, "hunt:V1");
    drive(r.engine, can(r.engine, mill("M")));
    expect(among(r.state, r.engine, mill("V1"), mill("M"), mill("N"))).toBe(mill("M"));
    expect(among(r.state, r.engine, mill("V1"), mill("N"))).toBe("pass");
    must(r.state, "M").locked = true;
    expect(among(r.state, r.engine, mill("M"))).toBe("pass");
    // A plain bleed has no stealth to reach.
    const bleed = board((s) => place(s, "Bob", "The Rumor Mill, Tabloid Newspaper"));
    pick(bleed.engine, "bleed:V1");
    drive(bleed.engine, can(bleed.engine, mill("M")));
    expect(among(bleed.state, bleed.engine, mill("M"))).toBe("pass");
  });
});

describe("waves E7 and E8", () => {
  it("Neighborhood Watch Commander damages a rival's vampire, and never its own", () => {
    const NWC = "Neighborhood Watch Commander";
    const HIT = `ability:${NWC}:wc-card:damage`;
    for (const [who, want] of [["Carol", HIT], ["Alice", "pass"]] as const) {
      const { state, engine } = board((s) => {
        seat(s, who).minions.push(makeAlly("wc", who, 1, { name: NWC, bleedAmount: 0 }));
        attach(s, "wc", "wc-card", NWC, { controller: who, owner: who });
      });
      pick(engine, "bleed:V1");
      drive(engine, can(engine, HIT), ["block:M"]);
      expect(engine.decision()!.seat).toBe(who);
      expect(among(state, engine, HIT)).toBe(want);
    }
  });

  it("Count Vladimir Rustovitch's extra card is taken, and the spare copy goes", () => {
    const VLAD = "Count Vladimir Rustovitch (G4)";
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", VLAD);
      must(s, "V1").disciplines = { pro: "superior" };
      give(s, "Alice", "Rapid Change", ...Array<string>(6).fill("Conditioning"));
      seat(s, "Alice").library = [{ id: "l0", name: "Blur" }, { id: "l1", name: "Majesty" }];
    });
    drive(engine, strikeTime(engine, "Alice"));
    pick(engine, "play:Rapid Change:superior");
    // The question comes when the as-played window has closed.
    drive(engine, () => state.frames.at(-1)?.kind === "choice");
    const yes = answer(state, engine);
    expect(yes).toBe(`choice:${VLAD}:V1:replaceBonus:draw`);
    engine.choose(yes);
    const shed = answer(state, engine);
    expect(shed).toContain(":replaceBonusDiscard:Alice-h");
  });

  it("Pulse of the Canaille goes on the vampire when it can", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { aus: "superior" };
      give(s, "Alice", "Pulse of the Canaille");
    });
    const PULSE = "play:Pulse of the Canaille";
    expect(among(state, engine, `${PULSE}:basic`, `${PULSE}:superior`)).toContain(`${PULSE}:superior`);
  });
});

describe("Sascha Vykos", () => {
  it("takes the hand size when it's offered", () => {
    const YES = "choice:Sascha Vykos, The Angel of Caine (G2)";
    const { state, engine } = intoCombat((s) => {
      asVampire(s, "V1", "Sascha Vykos, The Angel of Caine (G2)");
      must(s, "V1").strength = 9;
    });
    drive(engine, can(engine, YES));
    expect(engine.decision()!.seat).toBe("Alice");
    expect(answer(state, engine)).toContain(YES);
  });
});
