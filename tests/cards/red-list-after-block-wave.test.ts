/**
 * Bundle J, wave J4 (docs/red-list-design.md §1, §8): after the block, and
 * cards held back. Hidden Lurker (100916), Sleep Unseen (101804), Skidmark
 * (201295), and Lucas Halton (200868).
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey. V1 and M have capacity 8, and W and N have 5.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { heldReplacements, untargetableBy, VtesEngine as Engine } from "../../src/engine/index.ts";
import type { ActionFrame, GameState, VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";

type Tweak = (s: GameState) => void;
const all =
  (...tweaks: Tweak[]): Tweak =>
  (s) => tweaks.forEach((t) => t(s));
const idle = (s: GameState) => (): boolean => s.frames.length === 1;
const action = (s: GameState): ActionFrame | undefined => s.frames.find((f): f is ActionFrame => f.kind === "action");
const score = (state: GameState, engine: VtesEngine, id: string): number => {
  const dp = engine.decision()!;
  const o = dp.options.find((x) => x.id.startsWith(id));
  if (!o) throw new Error(`no ${id} in ${ids(engine).join(", ")}`);
  return new HeuristicAgent({ seed: 4 }).score(o, dp, viewFor(state, dp.seat));
};

// ---------------------------------------------------------------------------

describe("Hidden Lurker (100916)", () => {
  const LURK = "play:Hidden Lurker:";
  /** Alice's V2 has Obfuscate, and she holds the card. */
  const lurker = (level: "basic" | "superior" = "basic"): Tweak => (s) => {
    seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 5, disciplines: { obf: level } }));
    give(s, "Alice", "Hidden Lurker");
  };
  /** V1 bleeds, M blocks, and the game runs until Alice is offered the card,
   *  or until the action is over. Every `seat|option` seen is returned. */
  const afterBlock = (tweak: Tweak, block = true) => {
    const { state, engine } = board(tweak);
    pick(engine, "bleed:V1");
    const seen = new Set<string>();
    drive(engine, () => {
      const dp = engine.decision()!;
      for (const o of ids(engine)) seen.add(`${dp.seat}|${dp.window}|${o}`);
      return state.frames.length === 1 || offered(engine, LURK);
    }, block ? ["block:M"] : []);
    return { state, engine, offered: offered(engine, LURK), seen: [...seen] };
  };

  it("the other vampire locks and fights the blocker, which can't strike in round 1 only", () => {
    const { state, engine } = afterBlock(all(lurker(), (s) => give(s, "Alice", "Trap")));
    expect(ids(engine).filter((o) => o !== "pass")).toEqual([`${LURK}basic:V2:Alice-h0`]);
    pick(engine, LURK);
    drive(engine, () => combat(state) !== undefined);
    expect(must(state, "V2").locked).toBe(true);
    expect(combat(state)).toMatchObject({ acting: "V2", opposing: "M" });
    // Trap keeps the combat going, for round 2.
    pick(engine, "play:Trap");
    const struck: string[] = [];
    drive(engine, () => {
      const cf = combat(state);
      const dp = engine.decision()!;
      if (cf && offered(engine, "strike:hand")) struck.push(`${dp.seat}${cf.round}`);
      return cf === undefined || cf.round > 2;
    });
    expect(struck).toEqual(["Alice1", "Alice2", "Bob2"]);
  });

  it("the blocked action still fails, and nobody is asked a second time", () => {
    const { state, engine } = afterBlock(all(lurker(), (s) => give(s, "Alice", "Hidden Lurker"), (s) => {
      seat(s, "Alice").minions.push(makeMinion("V3", "Alice", { blood: 5, disciplines: { obf: "basic" } }));
    }));
    pick(engine, `${LURK}basic:V2`);
    drive(engine, () => {
      expect(offered(engine, LURK)).toBe(false);
      return idle(state)();
    });
    expect(events(state, "CombatBegan")).toHaveLength(2);
    expect(seat(state, "Bob").pool).toBe(10);
  });

  it("[OBF] adds an optional press, and [obf] doesn't", () => {
    for (const level of ["basic", "superior"] as const) {
      const { state, engine } = afterBlock(lurker("superior"));
      pick(engine, `${LURK}${level}:V2`);
      drive(engine, () => combat(state)?.step === "press" && engine.decision()?.seat === "Alice");
      expect(offered(engine, "press:continue")).toBe(level === "superior");
    }
  });

  it.each<[string, Tweak]>([
    ["the vampire is locked", (s) => (must(s, "V2").locked = true)],
    ["the vampire is in torpor", (s) => (must(s, "V2").inTorpor = true)],
    ["it's an ally", (s) => (must(s, "V2").kind = "ally")],
    ["only the acting minion has Obfuscate", (s) => {
      must(s, "V2").disciplines = {};
      must(s, "V1").disciplines = { obf: "superior" };
    }],
    ["the blocker went to torpor", (s) => (must(s, "M").blood = 0)],
    ["the blocker was burned", (s) => {
      Object.assign(must(s, "M"), { kind: "ally", blood: 1 });
    }],
  ])("NEGATIVE: not when %s", (_, tweak) => {
    expect(afterBlock(lurker()).offered).toBe(true);
    const got = afterBlock(all(lurker(), tweak));
    expect(got.offered).toBe(false);
    expect(events(got.state, "CombatBegan")).toHaveLength(1);
  });

  it("NEGATIVE: not after an action that nobody blocked, or in another Methuselah's hand", () => {
    expect(afterBlock(lurker(), false).offered).toBe(false);
    const theirs = afterBlock((s) => {
      for (const id of ["W", "N"]) must(s, id).disciplines = { obf: "superior" };
      give(s, "Bob", "Hidden Lurker");
      give(s, "Carol", "Hidden Lurker");
    });
    expect(theirs.offered).toBe(false);
  });

  it("NEGATIVE: not while another combat is queued [RTR 20020501]", () => {
    const { state, engine, offered: before } = afterBlock(lurker());
    expect(before).toBe(true);
    action(state)!.queuedCombats.push({ a: "V1", b: "N" });
    expect(offered(new Engine(state, testRegistry), LURK)).toBe(false);
    void engine;
  });

  it("can be played after the acting minion burned or went to torpor (§5, question 6)", () => {
    const torpor = afterBlock(all(lurker(), (s) => {
      must(s, "V1").blood = 1;
      must(s, "M").strength = 2;
    }));
    expect(must(torpor.state, "V1").inTorpor).toBe(true);
    expect(torpor.offered).toBe(true);

    const burned = afterBlock(all(lurker(), (s) => Object.assign(must(s, "V1"), { kind: "ally", blood: 1 })));
    expect(seat(burned.state, "Alice").minions.map((m) => m.id)).toEqual(["V2"]);
    expect(burned.offered).toBe(true);
    pick(burned.engine, LURK);
    drive(burned.engine, () => combat(burned.state) !== undefined);
    expect(combat(burned.state)).toMatchObject({ acting: "V2", opposing: "M" });
    drive(burned.engine, idle(burned.state));
    expect(seat(burned.state, "Bob").pool).toBe(10);
  });

  it("loses the first combat's \"after combat\" effect (Form of Mist) [LSJ 19980109]", () => {
    const continued = (lurk: boolean): boolean => {
      const { state, engine } = board(all(lurker(), (s) => {
        must(s, "V1").disciplines = { pro: "superior" };
        give(s, "Alice", "Form of Mist");
      }));
      pick(engine, "bleed:V1");
      drive(engine, idle(state), ["block:M", "play:Form of Mist:superior", ...(lurk ? [LURK] : [])]);
      return events(state, "StealthModified").some((e) => e.source === "Form of Mist");
    };
    expect(continued(false)).toBe(true);
    expect(continued(true)).toBe(false);
  });

  describe("the window it shares with Fast Reaction and Cardinal Sin: Insubordination", () => {
    const FAST = "play:Fast Reaction:";
    const SIN = "play:Cardinal Sin: Insubordination:";
    /** Bob can play both: W has Auspex, and M is an archbishop. */
    const rivals: Tweak = (s) => {
      Object.assign(must(s, "V1"), { sect: "sabbat" });
      Object.assign(must(s, "M"), { sect: "sabbat", title: "archbishop" });
      must(s, "W").disciplines = { aus: "superior" };
      give(s, "Bob", "Fast Reaction", "Cardinal Sin: Insubordination");
    };
    /** What Bob is offered in the window when Alice passes there, and in
     *  every other window, but for its card ids. */
    const bobs = (tweak: Tweak): string[] => {
      const { state, engine } = board(tweak);
      pick(engine, "bleed:V1");
      const seen = new Set<string>();
      drive(engine, () => {
        const dp = engine.decision()!;
        if (dp.seat !== "Alice") {
          for (const o of ids(engine)) if (o.startsWith("play:")) seen.add(`${dp.seat}|${dp.window}|${o}`);
        }
        return idle(state)();
      }, ["block:M"]);
      return [...seen].sort();
    };

    it("offers them exactly as before, whether or not Alice could play hers", () => {
      const expected = [
        `Bob|action.afterBlockCombat|${SIN}basic:M:Bob-h1`,
        `Bob|action.afterBlockCombat|${FAST}basic:W:Bob-h0`,
        `Bob|action.afterBlockCombat|${FAST}superior:W:Bob-h0`,
      ];
      expect(bobs(rivals)).toEqual(expected);
      expect(bobs(all(rivals, lurker("superior")))).toEqual(expected);
    });

    it("nothing else of either side is offered there", () => {
      const { state, engine } = board(all(rivals, lurker(), (s) => {
        must(s, "V1").disciplines = { obf: "superior", dom: "superior" };
        give(s, "Alice", "Cloak the Gathering", "Conditioning", "Freak Drive");
      }));
      pick(engine, "bleed:V1");
      drive(engine, () => engine.decision()?.window === "action.afterBlockCombat", ["block:M"]);
      expect(engine.decision()!.seat).toBe("Alice");
      expect(ids(engine)).toEqual(["pass", `${LURK}basic:V2:Alice-h0`]);
      void state;
    });

    it("Alice's combat takes Bob's away, and Bob's takes Alice's", () => {
      const first = afterBlock(all(rivals, lurker()));
      pick(first.engine, LURK);
      drive(first.engine, () => {
        expect(offered(first.engine, FAST) || offered(first.engine, SIN)).toBe(false);
        return idle(first.state)();
      });
      expect(events(first.state, "CombatBegan")).toHaveLength(2);

      const second = afterBlock(all(rivals, lurker()));
      pick(second.engine, "pass");
      drive(second.engine, can(second.engine, FAST));
      pick(second.engine, FAST);
      drive(second.engine, () => {
        expect(offered(second.engine, LURK)).toBe(false);
        return idle(second.state)();
      });
      expect(events(second.state, "CombatBegan")).toHaveLength(2);
    });

    it("Fast Reaction still bars the acting minion's strike, and not the reactor's", () => {
      const { state, engine } = board(rivals);
      pick(engine, "bleed:V1");
      drive(engine, can(engine, FAST), ["block:M"]);
      pick(engine, FAST);
      drive(engine, () => combat(state) !== undefined);
      expect(combat(state)!.strikeBarred).toEqual({ minion: "V1", round: 1 });
    });
  });

  it("a bot plays it when its vampire beats the blocker, and not for a brawl it can't finish", () => {
    const against = (bloodLeft: number): { play: number; pass: number } => {
      // The blocker loses 1 to V1's hand strike in the first combat.
      const { state, engine } = afterBlock(all(lurker(), (s) => (must(s, "M").blood = bloodLeft + 1)));
      return { play: score(state, engine, LURK), pass: score(state, engine, "pass") };
    };
    const kill = against(0);
    expect(kill.play).toBeGreaterThan(kill.pass);
    const brawl = against(6);
    expect(brawl.play).toBeLessThan(brawl.pass);
  });
});

// ---------------------------------------------------------------------------

describe("Sleep Unseen (101804)", () => {
  const SLEEP = "play:Sleep Unseen:";
  const holds = (level: "basic" | "superior"): Tweak => (s) => {
    must(s, "V1").disciplines = { obf: level };
    give(s, "Alice", "Sleep Unseen");
  };
  /** V1 has bled, and the card is on it. */
  const asleep = (mode: "basic" | "superior", tweak: Tweak = () => {}) => {
    const { state, engine } = board(all(holds("superior"), tweak));
    pick(engine, "bleed:V1");
    drive(engine, can(engine, SLEEP));
    pick(engine, `${SLEEP}${mode}:V1`);
    drive(engine, idle(state));
    return { state, engine };
  };

  it("goes on the acting vampire after a successful action, for 1 blood, and in no other window", () => {
    const { state, engine } = board(holds("superior"));
    pick(engine, "bleed:V1");
    const windows = new Set<string>();
    drive(engine, () => {
      if (offered(engine, SLEEP)) windows.add(engine.decision()!.window);
      return idle(state)();
    });
    expect([...windows]).toEqual(["action.afterResolution"]);
    const played = asleep("basic");
    expect(blood(played.state, "V1")).toBe(6);
    expect(must(played.state, "V1").attached.map((p) => p.card.name)).toEqual(["Sleep Unseen"]);
  });

  it("NEGATIVE: not after a blocked action, not at 0 blood, and not by another vampire", () => {
    const ever = (tweak: Tweak, prefer: string[] = [], during: Tweak = () => {}): boolean => {
      const { state, engine } = board(all(holds("basic"), tweak));
      pick(engine, "bleed:V1");
      during(state);
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, SLEEP);
        return idle(state)();
      }, prefer);
      return seen;
    };
    expect(ever(() => {})).toBe(true);
    expect(ever(() => {}, ["block:M"])).toBe(false);
    // A vampire with no blood must hunt, so his goes during the bleed.
    expect(ever(() => {}, [], (s) => (must(s, "V1").blood = 0))).toBe(false);
    expect(ever((s) => {
      must(s, "V1").disciplines = {};
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { obf: "superior" } }));
    })).toBe(false);
  });

  it.each([
    ["basic", undefined, true],
    ["basic", "basic", false],
    ["basic", "superior", false],
    ["superior", undefined, true],
    ["superior", "basic", true],
    ["superior", "superior", false],
  ] as const)("at %s, a rival with %s Auspex is barred: %s", (mode, aus, barred) => {
    const { state } = asleep(mode, (s) => (must(s, "M").disciplines = aus ? { aus } : {}));
    expect(untargetableBy(must(state, "V1"), "Bob", must(state, "M"))).toBe(barred);
    // Never your own minions' actions.
    expect(untargetableBy(must(state, "V1"), "Alice", must(state, "V1"))).toBe(false);
  });

  /** Bob's minion phase, with V1 a Toreador and M Count Germaine. */
  const bobsTurn = (mode: "basic" | "superior", aus: "basic" | "superior") => {
    const { state } = asleep(mode, (s) => {
      must(s, "V1").clan = "Toreador";
      asVampire(s, "M", "Count Germaine (G4)");
      must(s, "M").disciplines = { aus };
    });
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    tf.seat = "Bob";
    return new Engine(state, testRegistry);
  };

  it("bars a rush from a vampire with too little Auspex, and never a bleed at its controller", () => {
    const RUSH = "act:Count Germaine (G4):M:V1";
    expect(offered(bobsTurn("basic", "basic"), RUSH)).toBe(true);
    expect(offered(bobsTurn("superior", "basic"), RUSH)).toBe(false);
    expect(offered(bobsTurn("superior", "superior"), RUSH)).toBe(true);
    expect(offered(bobsTurn("superior", "basic"), "bleed:M")).toBe(true);
  });

  it("burns in its controller's next unlock phase", () => {
    const { state } = asleep("superior");
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    Object.assign(tf, { seat: "Bob", phase: "unlock", unlockDone: false });
    new Engine(state, testRegistry).decision();
    expect(must(state, "V1").attached).toHaveLength(1);
    Object.assign(state.frames[0]!, { seat: "Alice", phase: "unlock", unlockDone: false });
    new Engine(state, testRegistry).decision();
    expect(must(state, "V1").attached).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------

describe("Skidmark (201295)", () => {
  /** V1 is Skidmark (or isn't), with V2 beside it and 10 cards to draw. */
  const his = (tweak: Tweak, him = true) =>
    board((s) => {
      if (him) asVampire(s, "V1", "Skidmark (G4)");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { disciplines: { obf: "superior" } }));
      for (const id of ["Alice", "Bob"]) stock(s, id, 10);
      tweak(s);
    });
  const drawn = (s: GameState, who = "Alice"): number => 10 - seat(s, who).library.length;
  const played = (s: GameState) => (): boolean => s.frames.every((f) => f.kind !== "cardPlay");

  it("a modifier that he plays waits until the end of the action, and lowers the hand size", () => {
    for (const him of [true, false]) {
      const { state, engine } = his((s) => {
        must(s, "V1").disciplines = { dom: "basic" };
        give(s, "Alice", "Conditioning");
      }, him);
      pick(engine, "bleed:V1");
      drive(engine, can(engine, "play:Conditioning"));
      pick(engine, "play:Conditioning");
      drive(engine, played(state));
      expect(drawn(state)).toBe(him ? 0 : 1);
      expect(heldReplacements(state, "Alice")).toBe(him ? 1 : 0);
      drive(engine, idle(state));
      expect(drawn(state)).toBe(1);
    }
  });

  it("so does a card from another of your minions", () => {
    for (const him of [true, false]) {
      const { state, engine } = his((s) => {
        give(s, "Alice", "Cloak the Gathering");
        must(s, "V2").disciplines = { obf: "superior" };
      }, him);
      pick(engine, "bleed:V1");
      drive(engine, can(engine, "play:Cloak the Gathering:superior:V2"), ["block:M"]);
      pick(engine, "play:Cloak the Gathering:superior:V2");
      drive(engine, played(state));
      expect(drawn(state)).toBe(him ? 0 : 1);
      drive(engine, idle(state));
      expect(drawn(state)).toBe(1);
    }
  });

  it("so does a combat card, past the end of combat when the card itself waits only that long", () => {
    for (const [card, him, after] of [
      ["Trap", true, 0],
      ["Trap", false, 1],
      ["Dodge", true, 0],
      ["Dodge", false, 1],
    ] as const) {
      // Hidden Lurker holds a window open after the combat.
      const { state, engine } = his((s) => give(s, "Alice", card, "Hidden Lurker"), him);
      pick(engine, "bleed:V1");
      drive(engine, can(engine, "play:Hidden Lurker"), ["block:M", `play:${card}`]);
      expect([card, him, drawn(state)]).toEqual([card, him, after]);
      drive(engine, idle(state));
      expect(drawn(state)).toBe(1);
    }
  });

  it("so does the action card that he plays (§5, question 7), through its resolution", () => {
    for (const him of [true, false]) {
      const { state, engine } = his((s) => {
        must(s, "V1").disciplines = { dom: "basic" };
        give(s, "Alice", "Govern the Unaligned");
      }, him);
      pick(engine, "play:Govern the Unaligned");
      drive(engine, () => action(state) !== undefined);
      expect(drawn(state)).toBe(him ? 0 : 1);
      drive(engine, idle(state));
      expect(drawn(state)).toBe(1);
    }
  });

  it("a card whose own wait is longer keeps it", () => {
    const { state, engine } = his((s) => {
      must(s, "V1").disciplines = { obf: "basic" };
      give(s, "Alice", "Old Friends");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Old Friends"));
    pick(engine, "play:Old Friends");
    drive(engine, idle(state));
    expect(drawn(state)).toBe(0);
    expect(seat(state, "Alice").delayedDraws).toBe(1);
  });

  it("a card played in his referendum waits too: it's part of the action (p. 43)", () => {
    for (const him of [true, false]) {
      const { state, engine } = his((s) => {
        must(s, "V1").clan = "Lasombra";
        give(s, "Alice", "Kine Resources Contested", "Ominous Chorus");
      }, him);
      pick(engine, "play:Kine Resources Contested:basic:V1");
      drive(engine, can(engine, "play:Ominous Chorus"));
      const before = drawn(state);
      pick(engine, "play:Ominous Chorus");
      drive(engine, played(state));
      expect(state.frames.some((f) => f.kind === "referendum")).toBe(true);
      expect([before, drawn(state)]).toEqual(him ? [0, 0] : [1, 2]);
      drive(engine, idle(state));
      expect(drawn(state)).toBe(2);
    }
  });

  it("a canceled card was still played, so it waits; a canceled action card has no action to wait for", () => {
    const { state, engine } = his((s) => {
      must(s, "V1").disciplines = { dom: "basic" };
      give(s, "Alice", "Conditioning");
      give(s, "Carol", "Direct Intervention");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Conditioning"));
    pick(engine, "play:Conditioning");
    drive(engine, can(engine, "play:Direct Intervention"));
    pick(engine, "play:Direct Intervention");
    drive(engine, played(state));
    expect(events(state, "CardCanceled")).toHaveLength(1);
    expect(drawn(state)).toBe(0);
    drive(engine, idle(state));
    expect(drawn(state)).toBe(1);

    const act = his((s) => {
      must(s, "V1").disciplines = { dom: "basic" };
      give(s, "Alice", "Govern the Unaligned");
      give(s, "Carol", "Direct Intervention");
    });
    pick(act.engine, "play:Govern the Unaligned");
    drive(act.engine, can(act.engine, "play:Direct Intervention"));
    pick(act.engine, "play:Direct Intervention");
    drive(act.engine, idle(act.state));
    expect(events(act.state, "ActionAnnounced")).toEqual([]);
    expect(drawn(act.state)).toBe(1);
  });

  it("NEGATIVE: a rival's cards don't wait, and nothing waits when another of your minions acts", () => {
    const rival = his((s) => {
      must(s, "W").disciplines = { dom: "superior" };
      give(s, "Bob", "Deflection");
    });
    pick(rival.engine, "bleed:V1");
    drive(rival.engine, can(rival.engine, "play:Deflection"));
    pick(rival.engine, "play:Deflection");
    drive(rival.engine, played(rival.state));
    expect(action(rival.state)).toBeDefined();
    expect(drawn(rival.state, "Bob")).toBe(1);

    const other = his((s) => {
      must(s, "V2").disciplines = { dom: "basic" };
      give(s, "Alice", "Conditioning");
    });
    pick(other.engine, "bleed:V2");
    drive(other.engine, can(other.engine, "play:Conditioning"));
    pick(other.engine, "play:Conditioning");
    drive(other.engine, played(other.state));
    expect(action(other.state)).toBeDefined();
    expect(drawn(other.state)).toBe(1);
  });

  it("NEGATIVE: when he blocks, nothing waits", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", "Skidmark (G4)");
      give(s, "Bob", "Trap");
      stock(s, "Bob", 10);
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Trap"), ["block:M"]);
    pick(engine, "play:Trap");
    drive(engine, played(state));
    expect(combat(state)).toBeDefined();
    expect(drawn(state, "Bob")).toBe(1);
  });
});

// ---------------------------------------------------------------------------

describe("Lucas Halton (200868)", () => {
  const ASK = "choice:Lucas Halton (G3):M:blockLockDiscard:";
  const his = (tweak: Tweak = () => {}) =>
    board((s) => {
      asVampire(s, "M", "Lucas Halton (G3)");
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", { blood: 4 }));
      tweak(s);
    });
  /** The minion's bleed is blocked by M, up to the question or the combat's
   *  first decision. */
  const blocked = (engine: VtesEngine, state: GameState, by: string): void => {
    pick(engine, `bleed:${by}`);
    drive(engine, () => offered(engine, ASK) || combat(state) !== undefined, ["block:M"]);
  };

  it("asks before the combat, and 1 blood keeps him unlocked", () => {
    const { state, engine } = his();
    blocked(engine, state, "V1");
    expect(engine.decision()!.seat).toBe("Bob");
    expect(ids(engine)).toEqual([`${ASK}blood`, `${ASK}lock`]);
    // Above the combat frame, whose first step hasn't begun.
    expect(state.frames.slice(-2).map((f) => f.kind)).toEqual(["combat", "choice"]);
    pick(engine, `${ASK}blood`);
    expect(must(state, "M").locked).toBe(false);
    expect(blood(state, "M")).toBe(6);
    drive(engine, idle(state));
    expect(events(state, "CombatBegan")).toHaveLength(1);
    expect(must(state, "M").locked).toBe(false);
  });

  it("declining locks him and burns nothing", () => {
    const { state, engine } = his();
    blocked(engine, state, "V1");
    pick(engine, `${ASK}lock`);
    expect(must(state, "M").locked).toBe(true);
    expect(blood(state, "M")).toBe(7);
  });

  it("NEGATIVE: isn't asked at 0 blood, and locks", () => {
    const { state, engine } = his((s) => (must(s, "M").blood = 0));
    blocked(engine, state, "V1");
    expect(offered(engine, ASK)).toBe(false);
    expect(must(state, "M").locked).toBe(true);
  });

  it("once in each player's turn [ANK 20180719-4]", () => {
    const { state, engine } = his();
    blocked(engine, state, "V1");
    pick(engine, `${ASK}blood`);
    drive(engine, idle(state));
    blocked(engine, state, "V2");
    expect(offered(engine, ASK)).toBe(false);
    expect(must(state, "M").locked).toBe(true);
    drive(engine, idle(state));
    // Carol's turn is another one.
    drive(engine, () => {
      const tf = state.frames[0]!;
      return tf.kind === "turn" && tf.seat === "Carol" && tf.phase === "minion" && idle(state)();
    }, ["pass", "end"]);
    expect(must(state, "M").attached[0]!.usedThisTurn ?? false).toBe(false);
  });

  it("a bot pays with blood to spare, and locks without it", () => {
    const pays = (n: number): boolean => {
      const { state, engine } = his((s) => (must(s, "M").blood = n));
      blocked(engine, state, "V1");
      return score(state, engine, `${ASK}blood`) > score(state, engine, `${ASK}lock`);
    };
    expect([pays(7), pays(2)]).toEqual([true, false]);
  });
});
