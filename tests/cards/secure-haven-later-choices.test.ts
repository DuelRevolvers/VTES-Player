/**
 * "This minion cannot be the target of other Methuselahs' actions" (Secure
 * Haven) against a minion chosen AS THE ACTION RESOLVES
 * (docs/secure-haven-design.md): Break the Bonds (102247), Propaganda
 * (101495), The Platinum Protocol (102232). Choosing is targeting, and the
 * card's ruling names Propaganda [LSJ 20031010] [LSJ 20090319]
 * [ANK 20180907].
 *
 * The board: Alice's V1 bleeds Bob, who has W and M. Carol has N and N2.
 */
import { describe, expect, it } from "vitest";
import type { GameState, PermanentStatics } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { attach, drive, ids, must, offered, pick, seat } from "./block-combat.ts";

interface Case {
  card: string;
  disciplines: Record<string, "basic" | "superior">;
  play: string;
  /** Who is asked, and the prefix of each answer. */
  asked: string;
  answer: string;
  /** Pool the bleed takes from Bob. */
  bleed: number;
  /** Did the card's effect reach this minion? */
  hit(state: GameState, id: string): boolean;
}

const locked = (state: GameState, id: string): boolean => must(state, id).locked;
const corrupted = (state: GameState, id: string): boolean => must(state, id).corruption?.["Alice"] === 1;

const BONDS: Case = {
  card: "Break the Bonds",
  disciplines: { obf: "basic" },
  play: "play:Break the Bonds:basic:V1:c",
  asked: "Alice",
  answer: "choice:Break the Bonds:c:lockTarget:",
  bleed: 1,
  hit: locked,
};
const PROPAGANDA: Case = {
  card: "Propaganda",
  disciplines: { pre: "superior" },
  play: "play:Propaganda:superior:V1:c",
  asked: "Bob",
  answer: "choice:Propaganda:c:lockOwnMinion:",
  bleed: 2,
  hit: locked,
};
const PROTOCOL: Case = {
  card: "The Platinum Protocol",
  disciplines: { pro: "basic" },
  play: "play:The Platinum Protocol:basic:V1:c",
  asked: "Alice",
  answer: "choice:The Platinum Protocol:c:corrupt:",
  bleed: 1,
  hit: corrupted,
};
const CASES = [BONDS, PROPAGANDA, PROTOCOL];

function game(c: Case, tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  Object.assign(must(state, "V1"), { disciplines: c.disciplines, sect: "anarch", blood: 4 });
  seat(state, "Alice").hand = [{ id: "c", name: c.card }];
  seat(state, "Carol").minions.push(makeMinion("N2", "Carol"));
  tweak(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

/** Is a question open, or is Alice back in her minion phase? */
const settled = (engine: VtesEngine) => (): boolean => {
  const w = engine.decision()?.window;
  return w === "choice" || w === "turn.minion";
};

/** Play the card and pass until it asks something or is over. */
function resolve(c: Case, tweak?: (s: GameState) => void): { state: GameState; engine: VtesEngine } {
  const g = game(c, tweak);
  pick(g.engine, c.play);
  drive(g.engine, settled(g.engine));
  return g;
}

/** The minions that the open question offers; fails if none is open. */
function choices(c: Case, engine: VtesEngine): string[] {
  const dp = engine.decision()!;
  expect(dp.window).toBe("choice");
  expect(dp.seat).toBe(c.asked);
  return ids(engine)
    .filter((id) => id !== "pass")
    .map((id) => {
      expect(id.startsWith(c.answer), id).toBe(true);
      return id.slice(c.answer.length);
    });
}

function haven(state: GameState, minion: string): void {
  const p = attach(state, minion, `sh-${minion}`, "Secure Haven");
  expect(p.statics.untargetableByOthers).toBe(true);
}
function safePassage(state: GameState, minion: string): void {
  const p = attach(state, minion, `sp-${minion}`, "Trophy: Safe Passage");
  expect(p.statics.untargetableByOthersWhileReady).toBe(true);
}
const guard = (state: GameState, minion: string, name: string, statics: PermanentStatics): void => {
  attach(state, minion, `g-${minion}`, name, { statics });
};

describe.each(CASES)("$card and a minion that can't be the target", (c) => {
  it("CONTROL: with no such card, both of Bob's minions are offered", () => {
    const { state, engine } = resolve(c);
    expect(choices(c, engine)).toEqual(["W", "M"]);
    pick(engine, `${c.answer}M`);
    expect(c.hit(state, "M")).toBe(true);
    expect(c.hit(state, "W")).toBe(false);
    expect(seat(state, "Bob").pool).toBe(10 - c.bleed);
  });

  it("leaves out the one with Secure Haven, and offers the others", () => {
    const { state, engine } = resolve(c, (s) => {
      seat(s, "Bob").minions.push(makeMinion("X", "Bob"));
      haven(s, "W");
    });
    expect(choices(c, engine)).toEqual(["M", "X"]);
    pick(engine, `${c.answer}X`);
    expect(c.hit(state, "X")).toBe(true);
    expect(c.hit(state, "W")).toBe(false);
  });

  it("asks nothing and does nothing when every minion is protected, and the bleed still lands", () => {
    const { state, engine } = resolve(c, (s) => {
      haven(s, "W");
      haven(s, "M");
    });
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(c.hit(state, "W")).toBe(false);
    expect(c.hit(state, "M")).toBe(false);
    expect(seat(state, "Bob").pool).toBe(10 - c.bleed);
    expect(state.edge).toBe("Alice");
  });

  it("asks nothing when the Methuselah bled has no minions", () => {
    const { state, engine } = resolve(c, (s) => {
      seat(s, "Bob").minions = [];
    });
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(seat(state, "Bob").pool).toBe(10 - c.bleed);
  });

  it("Trophy: Safe Passage protects a ready vampire", () => {
    const { engine } = resolve(c, (s) => {
      seat(s, "Bob").minions.push(makeMinion("X", "Bob"));
      safePassage(s, "W");
    });
    expect(choices(c, engine)).toEqual(["M", "X"]);
  });

  it("asks before a Methuselah out of pool is ousted, and the game goes on", () => {
    const { state, engine } = resolve(c, (s) => {
      seat(s, "Bob").pool = 1;
    });
    expect(choices(c, engine)).toEqual(["W", "M"]);
    pick(engine, `${c.answer}W`);
    expect(seat(state, "Bob").ousted).toBe(true);
    expect(engine.decision()!.window).toBe("turn.minion");
  });
});

describe("Break the Bonds asks, because it says \"you can\"", () => {
  const one = (s: GameState): void => haven(s, "W");

  it("asks about a single minion, and locks it on a yes", () => {
    const { state, engine } = resolve(BONDS, one);
    expect(ids(engine)).toEqual([`${BONDS.answer}M`, "pass"]);
    expect(locked(state, "M")).toBe(false);
    pick(engine, `${BONDS.answer}M`);
    expect(locked(state, "M")).toBe(true);
  });

  it("locks nothing when it's declined", () => {
    const { state, engine } = resolve(BONDS, one);
    pick(engine, "pass");
    expect(locked(state, "M")).toBe(false);
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("offers an unlocked minion in torpor, where Safe Passage stops protecting, and never a locked one", () => {
    const { engine } = resolve(BONDS, (s) => {
      safePassage(s, "W");
      must(s, "W").inTorpor = true;
      must(s, "M").locked = true;
    });
    expect(choices(BONDS, engine)).toEqual(["W"]);
  });

  it("Shadow Cloak asks the ACTING minion for Auspex", () => {
    const cloak = (s: GameState): void =>
      guard(s, "W", "Shadow Cloak", { untargetableExceptDiscipline: { discipline: "aus", level: "basic" } });
    expect(choices(BONDS, resolve(BONDS, cloak).engine)).toEqual(["M"]);
    const withAuspex = { ...BONDS, disciplines: { obf: "basic", aus: "basic" } as const };
    expect(choices(BONDS, resolve(withAuspex, cloak).engine)).toEqual(["W", "M"]);
  });

  it("counts as requiring only the Disciplines it was played with", () => {
    const corpse = (s: GameState): void =>
      guard(s, "W", "Aggressive Corpse", { untargetableByDisciplines: ["dom", "pre"] });
    expect(choices(BONDS, resolve(BONDS, corpse).engine)).toEqual(["W", "M"]);
    // [pre] adds blood to an uncontrolled vampire, so there has to be one.
    const withPresence: Case = {
      ...BONDS,
      disciplines: { obf: "basic", pre: "basic" },
      play: "play:Break the Bonds:basic:V1:u1:c",
    };
    const { engine } = resolve(withPresence, (s) => {
      corpse(s);
      seat(s, "Alice").uncontrolled.push({ card: makeMinion("u1", "Alice", { capacity: 3 }), counters: 0 });
    });
    expect(choices(BONDS, engine)).toEqual(["M"]);
  });
});

describe("Propaganda: the target chooses, and the bar is the actor's", () => {
  it("locks a single choosable minion without asking", () => {
    const { state, engine } = resolve(PROPAGANDA, (s) => haven(s, "W"));
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(locked(state, "M")).toBe(true);
    expect(locked(state, "W")).toBe(false);
  });

  it("takes only a READY unlocked minion", () => {
    const { state, engine } = resolve(PROPAGANDA, (s) => {
      must(s, "W").inTorpor = true;
    });
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(locked(state, "M")).toBe(true);
    expect(locked(state, "W")).toBe(false);
  });

  it("requires Presence, so Aggressive Corpse can't be picked", () => {
    const { state } = resolve(PROPAGANDA, (s) =>
      guard(s, "W", "Aggressive Corpse", { untargetableByDisciplines: ["dom", "pre"] }),
    );
    expect(locked(state, "M")).toBe(true);
    expect(locked(state, "W")).toBe(false);
  });
});

describe("The Platinum Protocol chooses at resolution [ANK 20240706] [LSJ 20080608]", () => {
  it("offers one play per vampire, which names no minion", () => {
    const { engine } = game(PROTOCOL);
    const plays = engine.decision()!.options.filter((o) => o.id.startsWith("play:The Platinum Protocol"));
    expect(plays.map((o) => o.id)).toEqual(["play:The Platinum Protocol:basic:V1:c"]);
    expect(plays[0]).toMatchObject({ params: {} });
  });

  it("is mandatory: no decline among several, and no question about one", () => {
    expect(ids(resolve(PROTOCOL).engine)).not.toContain("pass");
    const { state, engine } = resolve(PROTOCOL, (s) => haven(s, "W"));
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(corrupted(state, "M")).toBe(true);
    expect(must(state, "W").corruption).toBeUndefined();
  });

  it("puts the acting Methuselah's counter, and only theirs", () => {
    const { state, engine } = resolve(PROTOCOL);
    pick(engine, `${PROTOCOL.answer}W`);
    expect(must(state, "W").corruption).toEqual({ Alice: 1 });
    expect(must(state, "M").corruption).toBeUndefined();
  });

  it("does nothing for a vampire without Protean", () => {
    const { state, engine } = resolve({ ...PROTOCOL, disciplines: { pre: "basic" } });
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(must(state, "W").corruption).toBeUndefined();
    expect(must(state, "M").corruption).toBeUndefined();
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("offers the minions of whoever was bled after a redirect, never the prey's", () => {
    const { state, engine } = game(PROTOCOL);
    pick(engine, PROTOCOL.play);
    drive(engine, () => offered(engine, "play:Deflection:superior:W:Carol"));
    pick(engine, "play:Deflection:superior:W:Carol");
    drive(engine, settled(engine));
    expect(choices(PROTOCOL, engine)).toEqual(["N", "N2"]);
    pick(engine, `${PROTOCOL.answer}N2`);
    expect(corrupted(state, "N2")).toBe(true);
    expect(seat(state, "Carol").pool).toBe(9);
    expect(seat(state, "Bob").pool).toBe(10);
  });

  it("puts no counter for a bleed reduced to 0", () => {
    const { state, engine } = game(PROTOCOL, (s) => {
      seat(s, "Bob").permanents.push({
        card: { id: "dc", name: "Dummy Corporation" },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["location"],
      });
    });
    pick(engine, PROTOCOL.play);
    drive(engine, () => offered(engine, "ability:Dummy Corporation:dc:reduce"));
    pick(engine, "ability:Dummy Corporation:dc:reduce");
    drive(engine, settled(engine));
    expect(engine.decision()!.window).toBe("turn.minion");
    expect(seat(state, "Bob").pool).toBe(10);
    expect(must(state, "W").corruption).toBeUndefined();
    expect(must(state, "M").corruption).toBeUndefined();
  });

  it("counts as requiring only the Disciplines it was played with", () => {
    const corpse = (s: GameState): void =>
      guard(s, "W", "Aggressive Corpse", { untargetableByDisciplines: ["dom", "pre"] });
    expect(choices(PROTOCOL, resolve(PROTOCOL, corpse).engine)).toEqual(["W", "M"]);
    // Played with Presence too, only M is left, so nobody is asked.
    const { state } = resolve({ ...PROTOCOL, disciplines: { pro: "basic", pre: "basic" } }, corpse);
    expect(must(state, "W").corruption).toBeUndefined();
    expect(corrupted(state, "M")).toBe(true);
  });
});

describe("a referendum's terms aren't a target [ANK 20221019-3]", () => {
  it("Banishment can choose a vampire with Secure Haven, and moves it", () => {
    const state = threeSeatGame();
    must(state, "M").capacity = 3; // younger than V1 (5)
    haven(state, "M");
    seat(state, "Alice").hand = [{ id: "ban", name: "Banishment" }];
    const engine = new VtesEngine(state, testRegistry);
    pick(engine, "play:Banishment");
    drive(engine, () => offered(engine, "terms:M"));
    pick(engine, "terms:M");
    pick(engine, "vote:caller:for");
    drive(engine, () => engine.decision()?.window === "turn.minion");
    expect(seat(state, "Bob").minions.map((m) => m.id)).toEqual(["W"]);
    expect(seat(state, "Bob").uncontrolled.map((u) => u.card.id)).toEqual(["M"]);
  });
});
