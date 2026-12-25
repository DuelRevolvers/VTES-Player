/**
 * Bundle H, wave H4: looks, draws, and the unlock phase
 * (docs/anarchs-design.md §1, §8.4).
 *
 * - Ramona (G2), 201158: "During your unlock phase, you may move 1 blood from
 *   any ready Gangrel you control to Ramona."
 * - Beckett (G3), 200183: "Beckett can allow you to draw 3 cards from your
 *   library as a +1 stealth action. Discard down to your hand size
 *   afterward."
 * - Gerard Rafin (G3), 200510: "During your unlock phase, if Gerard is ready,
 *   you may look at 1 card at random from your prey's hand."
 * - Kurt Densch (G3), 200795: "During your unlock phase, you may look at the
 *   top card of your library, and Kurt may burn 1 blood to move that card to
 *   the bottom of your library. +1 intercept."
 * - Ira Rivers (G3), 200639: "Ira gets +1 intercept when attempting to block
 *   political actions. When Ira plays a card that requires Auspex [aus], you
 *   may draw an additional card from your library (discard down to your hand
 *   size afterward)."
 *
 * The unlock-phase tests start on Alice's turn and walk to Bob's: his M is
 * the named vampire, and Carol is his prey. What the bots may see is in
 * `tests/ai/information-boundary.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { ActionFrame, GameState, LegalOption, PermanentInPlay } from "../../src/engine/index.ts";
import type { VtesEngine } from "../../src/engine/index.ts";
import { currentIntercept } from "../../src/engine/derived.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { makeMinion, testRegistry } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, combatOver, drive, events, give, ids, must, offered, pick, seat,
  stock, strikeTime,
} from "./block-combat.ts";

const RAMONA = "Ramona (G2)";
const BECKETT = "Beckett (G3)";
const GERARD = "Gerard Rafin (G3)";
const KURT = "Kurt Densch (G3)";
const IRA = "Ira Rivers (G3)";

type Tweak = (s: GameState) => void;

/** Bob's M is `name`, and it is Bob's unlock phase if `ability` is offered
 *  there; otherwise the game is in Bob's minion phase. `seen` is everywhere
 *  the ability was offered on the way. */
function unlock(name: string, tweak: Tweak = () => {}) {
  const ability = `ability:${name}:M:`;
  const { state, engine } = board((s) => {
    asVampire(s, "M", name);
    tweak(s);
  });
  const seen: Array<[string, string]> = [];
  drive(
    engine,
    () => {
      const dp = engine.decision()!;
      if (offered(engine, ability)) {
        seen.push([dp.seat, dp.window]);
        return true;
      }
      return dp.seat === "Bob" && dp.window === "turn.minion";
    },
    ["end"],
  );
  return { state, engine, seen, ability };
}
/** Stealth or intercept from a card in play on `minion`. */
const lend = (s: GameState, minion: string, statics: PermanentInPlay["statics"]): void => {
  attach(s, minion, `lent-${minion}`, "Double Deuce", { statics });
};
const minionPhase = (engine: VtesEngine) => at(engine, "Bob", "turn.minion");
/** From an ability offered to the rest of that unlock phase: is it offered
 *  again before the minion phase? */
function again(engine: VtesEngine, ability: string): boolean {
  let found = false;
  drive(engine, () => {
    found ||= offered(engine, ability);
    return minionPhase(engine)();
  });
  return found;
}
const score = (engine: VtesEngine, option: LegalOption): number => {
  const dp = engine.decision()!;
  return new HeuristicAgent().score(option, dp, viewFor(engine.state, dp.seat));
};
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};

// ---------------------------------------------------------------------------

describe("Ramona (201158): 1 blood from a ready Gangrel in your unlock phase", () => {
  const FROM = `ability:${RAMONA}:M:bloodfrom:`;
  /** Ramona at 1 of 4 blood, with Bob's Gangrel G at `gBlood`. */
  const pack =
    (gBlood = 3, tweak: Tweak = () => {}): Tweak =>
    (s) => {
      Object.assign(must(s, "M"), { clan: "Gangrel", capacity: 4, blood: 1 });
      seat(s, "Bob").minions.push(makeMinion("G", "Bob", { clan: "Gangrel", capacity: 6, blood: gBlood }));
      tweak(s);
    };

  it("moves 1 blood, once, in her controller's unlock phase", () => {
    const { state, engine, seen, ability } = unlock(RAMONA, pack());
    expect(seen).toEqual([["Bob", "turn.unlock"]]);
    expect(ids(engine).filter((o) => o.startsWith(ability))).toEqual([`${FROM}G`]);
    pick(engine, `${FROM}G`);
    expect([blood(state, "M"), blood(state, "G")]).toEqual([2, 2]);
    expect(again(engine, ability)).toBe(false);
  });

  it("may be declined", () => {
    const { state, engine } = unlock(RAMONA, pack());
    pick(engine, "pass");
    drive(engine, minionPhase(engine));
    expect([blood(state, "M"), blood(state, "G")]).toEqual([1, 3]);
  });

  it("works while she is in torpor, because she doesn't say 'ready' [LSJ 20011022]", () => {
    const { state, engine } = unlock(RAMONA, pack(3, (s) => { must(s, "M").inTorpor = true; }));
    pick(engine, `${FROM}G`);
    expect(blood(state, "M")).toBe(2);
  });

  it("asks which Gangrel, one option each", () => {
    const { engine } = unlock(RAMONA, pack(3, (s) => {
      seat(s, "Bob").minions.push(makeMinion("G2", "Bob", { clan: "Gangrel", capacity: 6, blood: 1 }));
    }));
    expect(ids(engine).filter((o) => o.startsWith(FROM))).toEqual([`${FROM}G`, `${FROM}G2`]);
  });

  it.each<[string, Tweak]>([
    ["from herself", (s) => { seat(s, "Bob").minions = seat(s, "Bob").minions.filter((m) => m.id !== "G"); }],
    ["from a Gangrel with no blood", (s) => { must(s, "G").blood = 0; }],
    ["from a Gangrel in torpor", (s) => { must(s, "G").inTorpor = true; }],
    ["from another clan", (s) => { must(s, "G").clan = "Nosferatu"; }],
    ["when she is full", (s) => { must(s, "M").blood = 4; }],
  ])("NEGATIVE SPACE: not %s", (_what, tweak) => {
    expect(unlock(RAMONA, pack(3, tweak)).seen).toEqual([]);
  });

  it("NEGATIVE SPACE: not from another Methuselah's Gangrel", () => {
    const { seen } = unlock(RAMONA, (s) => {
      Object.assign(must(s, "M"), { clan: "Gangrel", capacity: 4, blood: 1 });
      must(s, "V1").clan = "Gangrel";
    });
    expect(seen).toEqual([]);
  });

  it("a bot takes it from a vampire with blood to spare, and not back and forth", () => {
    const rich = unlock(RAMONA, pack(5));
    expect(score(rich.engine, option(rich.engine, FROM))).toBeGreaterThan(score(rich.engine, option(rich.engine, "pass")));
    const poor = unlock(RAMONA, pack(2));
    expect(score(poor.engine, option(poor.engine, FROM))).toBeLessThan(score(poor.engine, option(poor.engine, "pass")));
  });
});

// ---------------------------------------------------------------------------

describe("Beckett (200183): draw 3 as a +1 stealth action, then discard down", () => {
  const DRAW = `act:${BECKETT}:V1:granted:V1:draw`;
  function beckett(library: number, tweak: Tweak = () => {}) {
    return board((s) => {
      asVampire(s, "V1", BECKETT);
      stock(s, "Alice", library);
      tweak(s);
    });
  }

  it("is a +1 stealth action that draws 3", () => {
    const { state, engine } = beckett(5);
    pick(engine, DRAW);
    drive(engine, () => viewFor(state, "Alice").action !== undefined);
    expect(viewFor(state, "Alice").action!.stealth).toBe(1);
    expect(seat(state, "Alice").hand).toEqual([]);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(seat(state, "Alice").hand.map((c) => c.id)).toEqual(["Alice-l0", "Alice-l1", "Alice-l2"]);
    expect(seat(state, "Alice").library).toHaveLength(2);
    expect(must(state, "V1").locked).toBe(true);
  });

  it("draws what is left when the library is short", () => {
    const { state, engine } = beckett(2);
    pick(engine, DRAW);
    drive(engine, at(engine, "Alice", "turn.minion"));
    expect(seat(state, "Alice").hand).toHaveLength(2);
    expect(seat(state, "Alice").library).toEqual([]);
  });

  it("discards down to the hand size, any cards, with no way out", () => {
    const { state, engine } = beckett(5, (s) => give(s, "Alice", ...Array<string>(6).fill("Conditioning")));
    pick(engine, DRAW);
    drive(engine, () => seat(state, "Alice").hand.length === 9);
    expect(ids(engine)).toHaveLength(9);
    expect(ids(engine)).not.toContain("pass");
    pick(engine, ids(engine).find((o) => o.endsWith("Alice-l2"))!);
    pick(engine, ids(engine)[0]!);
    expect(seat(state, "Alice").hand).toHaveLength(7);
    // A discard down is not replaced.
    expect(seat(state, "Alice").library).toHaveLength(2);
    expect(at(engine, "Alice", "turn.minion")()).toBe(true);
  });

  it("draws nothing if the action is blocked", () => {
    const { state, engine } = beckett(5, (s) => lend(s, "M", { intercept: 1 }));
    pick(engine, DRAW);
    drive(engine, at(engine, "Alice", "turn.minion"), ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(seat(state, "Alice").hand).toEqual([]);
  });

  it("NEGATIVE SPACE: only once each turn, even if he unlocks", () => {
    const { state, engine } = beckett(9);
    pick(engine, DRAW);
    drive(engine, at(engine, "Alice", "turn.minion"));
    engine.emit({ type: "MinionUnlocked", minion: "V1" });
    expect(must(state, "V1").locked).toBe(false);
    expect(offered(engine, "bleed:V1")).toBe(true);
    expect(offered(engine, DRAW)).toBe(false);
  });

  it("NEGATIVE SPACE: not with an empty library", () => {
    expect(offered(beckett(0).engine, DRAW)).toBe(false);
  });

  it("NEGATIVE SPACE: not for another vampire", () => {
    const { engine } = beckett(5, (s) => seat(s, "Alice").minions.push(makeMinion("V2", "Alice")));
    expect(ids(engine).filter((o) => o.startsWith(`act:${BECKETT}`))).toEqual([DRAW]);
  });

  it("a bot leaves it alone when the library is nearly empty", () => {
    const full = beckett(30).engine;
    expect(score(full, option(full, DRAW))).toBeGreaterThan(0);
    const low = beckett(4).engine;
    expect(score(low, option(low, DRAW))).toBeLessThan(score(low, option(low, "end")));
  });
});

// ---------------------------------------------------------------------------

describe("Gerard Rafin (200510): a random card in your prey's hand", () => {
  const PEEK = `ability:${GERARD}:M:peekhand`;
  const HAND = ["Majesty", "Blur", "Deflection"];
  const withHand: Tweak = (s) => give(s, "Carol", ...HAND);
  const carols = (state: GameState, viewer: string): string[] =>
    redactFor(state, viewer).seats.find((s) => s.id === "Carol")!.hand.map((c) => c.name);

  it("shows one card to his controller, once, in the unlock phase", () => {
    const { state, engine, seen } = unlock(GERARD, withHand);
    expect(seen).toEqual([["Bob", "turn.unlock"]]);
    pick(engine, PEEK);
    const [look, ...more] = events(state, "CardsRevealed");
    expect(more).toEqual([]);
    expect(look).toMatchObject({ to: "Bob" });
    expect(look!.cards).toHaveLength(1);
    const card = seat(state, "Carol").hand.find((c) => c.id === look!.cards[0])!;
    expect(carols(state, "Bob").filter((n) => n !== "")).toEqual([card.name]);
    expect(again(engine, PEEK)).toBe(false);
  });

  it("shows nobody else anything", () => {
    const { state, engine } = unlock(GERARD, withHand);
    const before = ["Alice", ""].map((v) => JSON.stringify(redactFor(state, v).seats.map((s) => s.hand)));
    pick(engine, PEEK);
    expect(["Alice", ""].map((v) => JSON.stringify(redactFor(state, v).seats.map((s) => s.hand)))).toEqual(before);
    // Carol sees her own hand, as always, and isn't told which card it was.
    expect(carols(state, "Carol")).toEqual(HAND);
    const book = new AliasBook();
    for (const v of ["Alice", "Carol", ""]) {
      const sent = book.state(redactFor(state, v), v === "" ? null : v);
      const look = sent.eventLog.filter((e) => e.type === "CardsRevealed");
      expect(JSON.stringify(look), v).not.toMatch(/Majesty|Blur|Deflection|Carol-h/);
    }
  });

  it("chooses at random, and a replay sees the same card", () => {
    const looked = (seed: number): string => {
      const { state, engine } = unlock(GERARD, (s) => { withHand(s); s.rngState = seed; });
      pick(engine, PEEK);
      return events(state, "CardsRevealed")[0]!.cards[0]!;
    };
    const cards = [1, 7, 99, 1234, 55555, 987654].map(looked);
    expect(new Set(cards).size).toBeGreaterThan(1);
    expect([1, 7, 99, 1234, 55555, 987654].map(looked)).toEqual(cards);
  });

  it.each<[string, Tweak]>([
    ["when he is in torpor", (s) => { withHand(s); must(s, "M").inTorpor = true; }],
    ["against an empty hand", () => {}],
    ["at another seat's hand", (s) => give(s, "Alice", ...HAND)],
  ])("NEGATIVE SPACE: not %s", (_what, tweak) => {
    expect(unlock(GERARD, tweak).seen).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("Kurt Densch (200795): the top card of your library", () => {
  const LOOK = `ability:${KURT}:M:looktop`;
  const ASK = `choice:${KURT}:M:topCard:`;
  const library: Tweak = (s) => {
    seat(s, "Bob").library = ["Majesty", "Blur", "Deflection"].map((name, i) => ({ id: `lib${i}`, name }));
  };
  const order = (state: GameState): string[] => seat(state, "Bob").library.map((c) => c.id);

  it("looks, then burns 1 blood to move the card to the bottom", () => {
    const { state, engine, seen } = unlock(KURT, library);
    expect(seen).toEqual([["Bob", "turn.unlock"]]);
    pick(engine, LOOK);
    expect(engine.decision()!.seat).toBe("Bob");
    expect(engine.decision()!.options.map((o) => o.id)).toEqual([`${ASK}bury`, `${ASK}keep`]);
    expect(blood(state, "M")).toBe(7);
    pick(engine, `${ASK}bury`);
    expect(order(state)).toEqual(["lib1", "lib2", "lib0"]);
    expect(blood(state, "M")).toBe(6);
    expect(again(engine, LOOK)).toBe(false);
  });

  it("leaves the card on top, for no blood, when he declines", () => {
    const { state, engine } = unlock(KURT, library);
    pick(engine, LOOK);
    pick(engine, `${ASK}keep`);
    expect(order(state)).toEqual(["lib0", "lib1", "lib2"]);
    expect(blood(state, "M")).toBe(7);
    expect(again(engine, LOOK)).toBe(false);
  });

  it("names the card to the seat that looked, and nowhere that is kept or sent", () => {
    const { state, engine } = unlock(KURT, library);
    pick(engine, LOOK);
    const { options } = engine.decision()!;
    expect(options.map((o) => (o.kind === "answerChoice" ? o.card : null))).toEqual(["Majesty", "Majesty"]);
    for (const o of options) {
      expect(`${o.id} ${o.label} ${JSON.stringify(o.kind === "answerChoice" && o.params)}`).not.toMatch(/Majesty|lib0/);
    }
    const book = new AliasBook();
    const clean = (): void => {
      expect(JSON.stringify(state.frames)).not.toContain("Majesty");
      expect(JSON.stringify(state.eventLog)).not.toContain("Majesty");
      expect(JSON.stringify(state.commandLog)).not.toMatch(/Majesty|lib0/);
      for (const v of ["Alice", "Carol", ""]) {
        expect(JSON.stringify(redactFor(state, v)), v).not.toContain("Majesty");
        expect(JSON.stringify(viewFor(state, v)), v).not.toContain("Majesty");
        const sent = JSON.stringify(book.state(redactFor(state, v), v === "" ? null : v));
        expect(sent, v).not.toMatch(/Majesty|lib0/);
      }
    };
    clean();
    pick(engine, `${ASK}bury`);
    clean();
  });

  it("looks in torpor and with no blood, but can't pay for the move with none", () => {
    const { engine } = unlock(KURT, (s) => {
      library(s);
      Object.assign(must(s, "M"), { inTorpor: true, blood: 0 });
    });
    pick(engine, LOOK);
    expect(ids(engine)).toEqual([`${ASK}keep`]);
  });

  it("isn't offered a move that goes nowhere, with one card left", () => {
    const { engine } = unlock(KURT, (s) => {
      library(s);
      seat(s, "Bob").library.length = 1;
    });
    pick(engine, LOOK);
    expect(ids(engine)).toEqual([`${ASK}keep`]);
  });

  it("NEGATIVE SPACE: no look at an empty library", () => {
    expect(unlock(KURT, (s) => { seat(s, "Bob").library = []; }).seen).toEqual([]);
  });

  it("has +1 intercept", () => {
    expect(testRegistry[KURT]!.cryptEntry!().statics.intercept).toBe(1);
  });

  describe("the bot", () => {
    /** Bury's score less keep's, with `top` on top. */
    const lean = (top: string, bloodLeft = 7): number => {
      const { engine } = unlock(KURT, (s) => {
        library(s);
        seat(s, "Bob").library[0]!.name = top;
        Object.assign(must(s, "M"), { blood: bloodLeft, disciplines: { pot: "superior", obf: "superior" } });
      });
      pick(engine, LOOK);
      return score(engine, option(engine, `${ASK}bury`)) - score(engine, option(engine, `${ASK}keep`));
    };
    it("buries a card that none of its minions could play", () => {
      expect(lean("Enhanced Senses")).toBeGreaterThan(0);
    });
    it("keeps a card that he can play, a master, and his last blood", () => {
      expect(lean("Immortal Grapple")).toBeLessThan(0);
      expect(lean("Blood Doll")).toBeLessThan(0);
      expect(lean("Enhanced Senses", 2)).toBeLessThan(0);
    });
  });
});

// ---------------------------------------------------------------------------

/** Pass until the as-played window is closed, or a question is asked. */
function closeWindow(engine: VtesEngine, state: GameState): void {
  drive(
    engine,
    () => state.frames.at(-1)?.kind === "choice" || !state.frames.some((f) => f.kind === "cardPlay"),
  );
}

describe("Ira Rivers (200639)", () => {
  const DRAW = (m: string): string => `choice:${IRA}:${m}:replaceBonus:draw`;
  const isBonus = (o: string): boolean => o.includes(`choice:${IRA}`);

  /** Bob's M is Ira, holding `cards`, and Alice's V1 bleeds. */
  function bled(cards: string[], tweak: Tweak = () => {}) {
    const { state, engine } = board((s) => {
      asVampire(s, "M", IRA);
      must(s, "M").disciplines = { aus: "superior", cel: "superior", ani: "basic", pre: "basic" };
      give(s, "Bob", ...cards);
      stock(s, "Bob", 5);
      tweak(s);
    });
    pick(engine, "bleed:V1");
    return { state, engine };
  }
  const hand = (state: GameState): string[] => seat(state, "Bob").hand.map((c) => c.id);
  /** Everything offered until `until`. */
  function watch(engine: VtesEngine, until: () => boolean, prefer: string[] = []): string[] {
    const seen: string[] = [];
    drive(engine, () => {
      seen.push(...ids(engine));
      return until();
    }, prefer);
    return seen;
  }

  describe("the additional card", () => {
    it("is asked after an Auspex reaction, once the replacement is drawn", () => {
      const { state, engine } = bled(["Enhanced Senses"], (s) => lend(s, "V1", { stealth: 1 }));
      drive(engine, can(engine, "play:Enhanced Senses:basic"), ["block:M"]);
      pick(engine, "play:Enhanced Senses:basic");
      closeWindow(engine, state);
      expect(hand(state)).toEqual(["Bob-l0"]);
      expect(ids(engine).sort()).toEqual([DRAW("M"), "pass"].sort());
      pick(engine, DRAW("M"));
      expect(hand(state)).toEqual(["Bob-l0", "Bob-l1"]);
      expect(watch(engine, at(engine, "Alice", "turn.minion")).some(isBonus)).toBe(false);
    });

    it("is asked after an Auspex combat card", () => {
      const { state, engine } = bled(["Read Intentions"]);
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Read Intentions:superior");
      closeWindow(engine, state);
      expect(offered(engine, DRAW("M"))).toBe(true);
    });

    it("may be declined", () => {
      const { state, engine } = bled(["Read Intentions"]);
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Read Intentions:superior");
      closeWindow(engine, state);
      pick(engine, "pass");
      expect(hand(state)).toEqual(["Bob-l0"]);
    });

    it("discards down when the card takes the hand over its size", () => {
      const { state, engine } = bled(["Read Intentions", ...Array<string>(6).fill("Conditioning")]);
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Read Intentions:superior");
      closeWindow(engine, state);
      pick(engine, DRAW("M"));
      expect(ids(engine)).toHaveLength(8);
      expect(ids(engine).every((o) => o.startsWith(`choice:${IRA}:M:replaceBonusDiscard:`))).toBe(true);
      pick(engine, `choice:${IRA}:M:replaceBonusDiscard:`);
      expect(seat(state, "Bob").hand).toHaveLength(7);
    });

    it("is asked for Read the Winds after its window, though that isn't replaced until after the action", () => {
      const { state, engine } = bled(["Read the Winds"], (s) => lend(s, "V1", { stealth: 1 }));
      drive(engine, can(engine, "play:Read the Winds:basic"), ["block:M"]);
      pick(engine, "play:Read the Winds:basic");
      expect(hand(state)).toEqual([]);
      closeWindow(engine, state);
      expect(hand(state)).toEqual([]);
      pick(engine, DRAW("M"));
      expect(hand(state)).toEqual(["Bob-l0"]);
      // The late replacement comes, and doesn't ask again.
      expect(watch(engine, at(engine, "Alice", "turn.minion")).some(isBonus)).toBe(false);
      expect(hand(state)).toEqual(["Bob-l0", "Bob-l1"]);
    });

    it("NEGATIVE SPACE: not for a Celerity card", () => {
      const { state, engine } = bled(["Blur"]);
      const seen = watch(engine, combatOver(state), []);
      expect(seen.some(isBonus)).toBe(false);
      const { state: s2, engine: e2 } = bled(["Blur"]);
      drive(e2, () => combat(s2) !== undefined, ["block:M"]);
      const fought = watch(e2, combatOver(s2), ["play:Blur:"]);
      expect(events(s2, "CardPlayed").map((e) => e.name)).toEqual(["Blur"]);
      expect(fought.some(isBonus)).toBe(false);
    });

    it("NEGATIVE SPACE: not for another vampire's Auspex card", () => {
      const { state, engine } = bled(["Enhanced Senses"], (s) => {
        lend(s, "V1", { stealth: 1 });
        must(s, "M").disciplines = {};
        seat(s, "Bob").minions.push(makeMinion("Seer", "Bob", { disciplines: { aus: "basic" } }));
      });
      drive(engine, can(engine, "play:Enhanced Senses:basic"), ["block:Seer"]);
      const seen = watch(engine, at(engine, "Alice", "turn.minion"), ["play:Enhanced Senses:basic:Seer"]);
      expect(events(state, "CardPlayed")).toHaveLength(1);
      expect(seen.some(isBonus)).toBe(false);
    });

    it("counts only a mode that requires Auspex", () => {
      const played = (disciplines: Record<string, "basic" | "superior">): boolean => {
        const { state, engine } = bled(["Aura Absorption"], (s) => {
          lend(s, "V1", { stealth: 1 });
          must(s, "M").disciplines = disciplines;
        });
        drive(engine, can(engine, "play:Aura Absorption:"), ["block:M"]);
        const seen = watch(engine, at(engine, "Alice", "turn.minion"), ["play:Aura Absorption:"]);
        expect(events(state, "CardPlayed")).toHaveLength(1);
        return seen.some(isBonus);
      };
      expect(played({ aus: "basic" })).toBe(true);
      expect(played({ myt: "basic" })).toBe(false);
    });

    it("NEGATIVE SPACE: not with an empty library", () => {
      const { state, engine } = bled(["Read Intentions"], (s) => { seat(s, "Bob").library.length = 1; });
      drive(engine, () => combat(state) !== undefined, ["block:M"]);
      drive(engine, strikeTime(engine, "Bob"));
      pick(engine, "play:Read Intentions:superior");
      closeWindow(engine, state);
      expect(hand(state)).toEqual(["Bob-l0"]); // replaced, and nothing is left
      expect(offered(engine, DRAW("M"))).toBe(false);
    });
  });

  describe("+1 intercept", () => {
    const actionOf = (state: GameState): ActionFrame => {
      const f = state.frames.find((x): x is ActionFrame => x.kind === "action");
      if (!f) throw new Error("no action");
      return f;
    };
    it("counts against a political action", () => {
      const { state, engine } = board((s) => {
        asVampire(s, "M", IRA);
        give(s, "Alice", "Kine Resources Contested");
      });
      pick(engine, "play:Kine Resources Contested:");
      drive(engine, () => state.frames.some((f) => f.kind === "action"));
      expect(currentIntercept(state, actionOf(state).actionId, "M")).toBe(1);
    });
    it("doesn't count against a bleed", () => {
      const { state, engine } = bled([]);
      drive(engine, () => state.frames.some((f) => f.kind === "action"));
      expect(currentIntercept(state, actionOf(state).actionId, "M")).toBe(0);
    });
  });
});
