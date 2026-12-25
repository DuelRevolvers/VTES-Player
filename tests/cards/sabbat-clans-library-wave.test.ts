/**
 * Bundle I, wave I2: five library cards that are data on built mechanics
 * (docs/sabbat-clans-design.md §1): Shakar (101748), Nosferatu Kingdom
 * (101300), Shadow of the Beast (101740), Quicken Sight (101531), and The
 * Path of the Feral Heart (101370).
 *
 * In every fixture it is Alice's turn; her prey is Bob. The hand card Shakar
 * has its own suite, hand-play-shakar.test.ts.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace } from "../engine/fixtures.ts";
import {
  asVampire, attach, board, combat, drive, events, give, ids, must, offered, pick, seat,
} from "./block-combat.ts";

const FRIZER = "Ingram Frizer (G3)";

const phase = (s: GameState, to: "master" | "influence"): void => {
  const tf = s.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  tf.phase = to;
  tf.masterActionsLeft = to === "master" ? 1 : 0;
};
const inPlay = (s: GameState, who: string, name: string): void => {
  // As its own handler declares it, on the seat rather than on a minion.
  const p = attach(s, "V1", "loc", name);
  must(s, "V1").attached.pop();
  seat(s, who).permanents.push(p);
};
const younger = (id: string, who: string, over: Partial<MinionState> = {}): MinionState =>
  makeMinion(id, who, { capacity: 3, ...over });

// ---------------------------------------------------------------------------

describe("Shakar (101748)", () => {
  it("goes on any Methuselah's Black Hand vampire, once, for 1 pool", () => {
    const { state, engine } = board((s) => {
      phase(s, "master");
      asVampire(s, "V1", FRIZER);
      asVampire(s, "W", FRIZER);
      asVampire(s, "M", FRIZER);
      attach(s, "M", "sk0", "Shakar");
      give(s, "Alice", "Shakar");
    });
    drive(engine, () => offered(engine, "play:Shakar"));
    const at = (id: string): boolean => ids(engine).some((o) => o.startsWith("play:Shakar") && o.includes(`:${id}:`));
    expect([at("V1"), at("W")]).toEqual([true, true]);
    // M has a Shakar; N isn't Black Hand.
    expect([at("M"), at("N")]).toEqual([false, false]);
    pick(engine, ids(engine).find((o) => o.startsWith("play:Shakar") && o.includes(":W:"))!);
    drive(engine, () => must(state, "W").attached.some((p) => p.card.name === "Shakar"));
    expect(seat(state, "Alice").pool).toBe(9);
  });

  it("rushes a younger vampire that isn't Black Hand, and nobody else", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "V1", FRIZER);
      attach(s, "V1", "sk", "Shakar");
      must(s, "M").capacity = 8; // V1's own capacity
      must(s, "N").capacity = 9;
      seat(s, "Bob").minions.push(younger("BH", "Bob"), makeAlly("AL", "Bob", 1));
      asVampire(s, "BH", FRIZER);
      seat(s, "Alice").minions.push(younger("MINE", "Alice"));
    });
    // W is 5 to V1's 8, and "any" vampire includes Alice's own.
    expect(ids(engine).filter((o) => o.startsWith("act:Shakar")).sort()).toEqual([
      "act:Shakar:sk:rush:V1:MINE",
      "act:Shakar:sk:rush:V1:W",
    ]);
    pick(engine, "act:Shakar:sk:rush:V1:W");
    drive(engine, () => combat(state) !== undefined);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "W" });
  });

  it("isn't offered to a bearer that is no longer Black Hand [LSJ 20080604]", () => {
    const { engine } = board((s) => attach(s, "V1", "sk", "Shakar"));
    expect(offered(engine, "bleed:V1")).toBe(true);
    expect(offered(engine, "act:Shakar")).toBe(false);
  });
});

describe("Nosferatu Kingdom (101300)", () => {
  it("locks to move 1 blood to your uncontrolled Nosferatu antitribu, and to no other clan", () => {
    const { state, engine } = board((s) => {
      phase(s, "influence");
      inPlay(s, "Alice", "Nosferatu Kingdom");
      const un = (id: string, clan: string) => ({ card: makeMinion(id, "Alice", { clan, blood: 0 }), counters: 0 });
      seat(s, "Alice").uncontrolled.push(un("NA", "Nosferatu antitribu"), un("NO", "Nosferatu"));
      seat(s, "Bob").uncontrolled.push(un("BNA", "Nosferatu antitribu"));
    });
    expect(ids(engine).filter((o) => o.startsWith("ability:"))).toEqual(["ability:Nosferatu Kingdom:loc:NA"]);
    pick(engine, "ability:Nosferatu Kingdom:loc:NA");
    expect(seat(state, "Alice").uncontrolled[0]!.counters).toBe(1);
    expect(seat(state, "Alice").permanents[0]!.locked).toBe(true);
    expect(offered(engine, "ability:Nosferatu Kingdom")).toBe(false);
  });
});

describe("Shadow of the Beast (101740)", () => {
  /** V1 plays it, and then blocks Bob's M's bleed on his turn. */
  const played = (level: "basic" | "superior"): ReturnType<typeof board> => {
    const b = board((s) => {
      must(s, "V1").disciplines = { pro: level };
      give(s, "Alice", "Shadow of the Beast");
    });
    pick(b.engine, `play:Shadow of the Beast:${level}:V1`);
    drive(b.engine, () => must(b.state, "V1").attached.length > 0);
    expect(must(b.state, "V1").blood).toBe(6);
    return b;
  };

  it("[pro] gives a maneuver each combat and no press; [PRO] gives both", () => {
    for (const [level, press] of [["basic", undefined], ["superior", 1]] as const) {
      const { state } = played(level);
      expect(must(state, "V1").attached[0]!.statics).toEqual({
        maneuverPerCombat: 1,
        ...(press ? { pressPerCombat: press } : {}),
      });
    }
  });

  it.each([["basic", false], ["superior", true]] as const)("in combat at %s, the press is offered: %s", (level, press) => {
    const made = played(level);
    const entry = must(made.state, "V1").attached[0]!;
    const { state, engine } = board((s) => {
      must(s, "V1").attached.push(entry);
    });
    pick(engine, "bleed:V1");
    drive(engine, () => engine.decision()?.window === "combat.range" && engine.decision()?.seat === "Alice", ["block:M"]);
    expect(ids(engine)).toContain("maneuver:credit");
    drive(engine, () => combat(state)?.step === "press");
    drive(engine, () => engine.decision()?.seat === "Alice" || combat(state)?.step !== "press");
    expect(offered(engine, "press:")).toBe(press);
  });

  it("only one on a vampire, and none without Protean", () => {
    const { engine } = board((s) => {
      const v = must(s, "V1");
      v.disciplines = { pro: "superior" };
      attach(s, "V1", "s0", "Shadow of the Beast", { tags: ["Shadow of the Beast"] });
      seat(s, "Alice").minions.push(
        makeMinion("V2", "Alice", { disciplines: { pro: "basic" } }),
        makeMinion("V3", "Alice", { disciplines: { cel: "superior" } }),
      );
      give(s, "Alice", "Shadow of the Beast");
    });
    const plays = ids(engine).filter((o) => o.startsWith("play:Shadow of the Beast"));
    expect(plays).toHaveLength(1);
    expect(plays[0]).toContain(":V2");
  });
});

describe("Quicken Sight (101531)", () => {
  /** V1 hunts at +1 stealth, so Bob's intercept is needed. */
  const hunted = (levels: MinionState["disciplines"]): ReturnType<typeof board> => {
    const b = board((s) => {
      must(s, "V1").blood = 3;
      must(s, "M").disciplines = levels;
      give(s, "Bob", "Quicken Sight");
    });
    pick(b.engine, "hunt:V1");
    drive(b.engine, () => b.state.frames.some((f) => f.kind === "blockAttempt"), ["block:M"]);
    drive(b.engine, () => b.engine.decision()?.seat === "Bob");
    return b;
  };

  it.each([["basic", 1], ["superior", 2]] as const)("%s gives +%i intercept, and a maneuver if this vampire blocks", (level, amount) => {
    const { state, engine } = hunted({ aus: level, cel: level });
    pick(engine, `play:Quicken Sight:${level}:M`);
    drive(engine, () => combat(state) !== undefined);
    expect(events(state, "InterceptModified").filter((e) => e.minion === "M").map((e) => e.delta)).toEqual([amount]);
    drive(engine, () => engine.decision()?.window === "combat.range" && engine.decision()?.seat === "Bob");
    expect(ids(engine)).toContain("maneuver:credit");
  });

  it("needs both Disciplines, and both at superior for the superior version", () => {
    expect(offered(hunted({ aus: "superior" }).engine, "play:Quicken Sight")).toBe(false);
    expect(offered(hunted({ cel: "superior" }).engine, "play:Quicken Sight")).toBe(false);
    const mixed = hunted({ aus: "superior", cel: "basic" }).engine;
    expect(offered(mixed, "play:Quicken Sight:basic")).toBe(true);
    expect(offered(mixed, "play:Quicken Sight:superior")).toBe(false);
  });

  it("gives no maneuver when another vampire makes the block", () => {
    const { state, engine } = hunted({ aus: "basic", cel: "basic" });
    // M's attempt fails for want of the card; W then blocks with intercept
    // of its own, and M's card was never played.
    pick(engine, "pass");
    must(state, "W").attached.push({
      card: { id: "x", name: "x" }, locked: false, usedThisPhase: false, statics: { intercept: 1 }, tags: [],
    });
    drive(engine, () => combat(state) !== undefined, ["block:W"]);
    expect(combat(state)!.opposing).toBe("W");
    drive(engine, () => engine.decision()?.window === "combat.range" && engine.decision()?.seat === "Bob");
    expect(ids(engine)).not.toContain("maneuver:credit");
  });
});

describe("The Path of the Feral Heart (101370)", () => {
  const PATH = "The Path of the Feral Heart";
  /** What V1, of this clan, burns for Shadow of the Beast [pro], cost 1. */
  const paid = (clan: string, owner: string | null): number => {
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { clan, disciplines: { pro: "basic" } });
      if (owner) inPlay(s, owner, PATH);
      give(s, "Alice", "Shadow of the Beast");
    });
    pick(engine, "play:Shadow of the Beast:basic:V1");
    drive(engine, () => must(state, "V1").attached.length > 0);
    return 7 - must(state, "V1").blood;
  };

  it("cuts a Protean card by 1 blood for Gangrel antitribu, whoever controls the Path", () => {
    expect(paid("Gangrel antitribu", null)).toBe(1);
    expect(paid("Gangrel antitribu", "Alice")).toBe(0);
    expect(paid("Gangrel antitribu", "Bob")).toBe(0);
  });

  it("cuts nothing for a plain Gangrel", () => {
    expect(paid("Gangrel", "Alice")).toBe(1);
  });

  it("cuts only cards that require Protean", () => {
    const { state, engine } = board((s) => {
      Object.assign(must(s, "V1"), { clan: "Gangrel antitribu", sect: "sabbat", disciplines: { dom: "basic" } });
      inPlay(s, "Alice", PATH);
      give(s, "Alice", "Govern the Unaligned");
    });
    pick(engine, "play:Govern the Unaligned:basic:V1");
    drive(engine, () => events(state, "ActionResolved").length > 0);
    expect(must(state, "V1").blood).toBe(6);
  });

  it("is burned by any minion's action: 1 damage to a vampire, none to an ally", () => {
    for (const [who, hurt] of [["V1", 1], ["AL", 0]] as const) {
      const { state, engine } = board((s) => {
        inPlay(s, "Bob", PATH);
        seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 2));
      });
      const option = ids(engine).find((o) => o.includes(PATH) && o.includes(who));
      expect(option, who).toBeDefined();
      runTrace(engine, [["Alice", option!]]);
      drive(engine, () => events(state, "ActionResolved").length > 0);
      expect(seat(state, "Bob").permanents).toEqual([]);
      drive(engine, () => !state.frames.some((f) => f.kind === "action"));
      expect(events(state, "DamageInflicted").filter((e) => e.minion === who).reduce((n, e) => n + e.amount, 0)).toBe(hurt);
    }
  });
});
