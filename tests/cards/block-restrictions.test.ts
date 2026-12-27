/**
 * Block restrictions gate (docs/block-restrictions-design.md): action
 * modifiers that remove blockers — "allies cannot block" (Visions of
 * Gehenna) and "the chosen vampire cannot block" (Seduction). We assert
 * the negative space: the restricted minion is NOT offered a block, while
 * an unrestricted one still is.
 */

import { describe, expect, it } from "vitest";
import { VtesEngine } from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/index.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";
import { at, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pending, pick, seat } from "./block-combat.ts";

/** Options offered at the current decision, or throw if none pending. */
function currentOptionIds(engine: VtesEngine): string[] {
  const dp = engine.decision();
  if (!dp) throw new Error("no decision pending");
  return dp.options.map((o) => o.id);
}

describe("Visions of Gehenna (102264) — allies cannot block", () => {
  it("removes the ally's block option but not the vampire's", () => {
    const state = threeSeatGame();
    // Alice's V1 gets Presence to play the card.
    state.seats[0]!.minions[0]!.disciplines = { pre: "basic" };
    state.seats[0]!.minions[0]!.blood = 3;
    // Bob fields a vampire (M) and an ally (A1), both able to block.
    state.seats[1]!.minions.push(makeAlly("A1", "Bob", 3));
    // Give Alice a copy of the card in hand.
    state.seats[0]!.hand.push({ id: "vg1", name: "Visions of Gehenna" });
    state.seats[0]!.minions[0]!.clan = "Ravnos"; // the printed clan icon (p. 10)
    const engine = new VtesEngine(state, testRegistry);

    // Alice's V1 bleeds; in the acting-seat modifier window she plays the
    // card, then we inspect the block-eligibility offered to Bob.
    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // as-played window
      ["Alice", "play:Visions of Gehenna:basic:V1"], // allies cannot block
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"], // its as-played window
      ["Alice", "pass"], // acting seat done playing modifiers
    ]);

    const ids = currentOptionIds(engine);
    expect(ids).toContain("block:M");
    expect(ids).not.toContain("block:A1");
  });
});

describe("Seduction (101712) — chosen vampire cannot block", () => {
  it("basic: only a younger vampire can be chosen, and it cannot block", () => {
    const state = threeSeatGame();
    // V1 has dom (from the fixture); make Bob's M younger than V1 (cap 5).
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    m.capacity = 3;
    state.seats[0]!.minions[0]!.blood = 3;
    state.seats[0]!.hand.push({ id: "sd1", name: "Seduction" });
    const engine = new VtesEngine(state, testRegistry);

    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "play:Seduction:basic:V1:M"], // choose M (younger)
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"],
    ]);

    const ids = currentOptionIds(engine);
    expect(ids).toContain("block:W"); // W (cap 5) unaffected
    expect(ids).not.toContain("block:M"); // M chosen → cannot block
  });

  it("basic offers only younger vampires as targets", () => {
    const state = threeSeatGame();
    const m = state.seats[1]!.minions.find((x) => x.id === "M")!;
    m.capacity = 3; // younger than V1 (5)
    state.seats[0]!.minions[0]!.blood = 3;
    state.seats[0]!.hand.push({ id: "sd1", name: "Seduction" });
    const engine = new VtesEngine(state, testRegistry);

    runTrace(engine, [
      ["Alice", "bleed:V1"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);
    const ids = currentOptionIds(engine).filter((i) => i.startsWith("play:Seduction:basic"));
    // Only M (cap 3) qualifies; W and N (cap 5) do not.
    expect(ids.some((i) => i.includes(":M:") || i.endsWith(":M:sd1"))).toBe(true);
    expect(ids.some((i) => i.includes(":W:"))).toBe(false);
    expect(ids.some((i) => i.includes(":N:"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// A bar that arrives while a minion is attempting to block
// ---------------------------------------------------------------------------

describe("the block attempt under way fails once its minion can't block [LSJ 20080326]", () => {
  /** V1 bleeds, `blocker` attempts to block, and Alice may play modifiers. */
  const attempt = (blocker: string, card: string, tweak: (s: GameState) => void = () => {}) => {
    const r = board((s) => {
      Object.assign(must(s, "V1"), { disciplines: { for: "superior", pre: "superior", dom: "superior" } });
      seat(s, "Bob").minions.push(makeAlly("Al", "Bob", 3));
      give(s, "Alice", card);
      tweak(s);
    });
    pick(r.engine, "bleed:V1");
    drive(r.engine, () => r.state.frames.some((f) => f.kind === "blockAttempt"), [`block:${blocker}`]);
    drive(r.engine, at(r.engine, "Alice", "action.effects"));
    return r;
  };
  const attempting = (s: GameState): boolean => s.frames.some((f) => f.kind === "blockAttempt");
  const settled = (s: GameState) => (): boolean => s.frames.every((f) => f.kind === "turn");
  /** Play it, and see it resolve. */
  const play = (r: ReturnType<typeof attempt>, prefix: string): void => {
    pick(r.engine, prefix);
    drive(r.engine, () => pending(r.state) === undefined);
  };
  /** The minions that Bob is offered to block with, to the end of the action. */
  const blocksLeft = (r: ReturnType<typeof attempt>): string[] => {
    const out = new Set<string>();
    drive(r.engine, () => {
      if (settled(r.state)()) return true;
      if (r.engine.decision()?.seat === "Bob") ids(r.engine).filter((i) => i.startsWith("block:")).forEach((i) => out.add(i));
      return false;
    });
    return [...out].sort();
  };

  it("Daring the Dawn stops a vampire at once: not locked, no combat, and an ally may still try", () => {
    const r = attempt("M", "Daring the Dawn");
    play(r, "play:Daring the Dawn:superior");
    expect(events(r.state, "BlockFailed").map((e) => e.blocker)).toEqual(["M"]);
    expect(attempting(r.state)).toBe(false);
    expect(must(r.state, "M").locked).toBe(false);
    expect(blocksLeft(r)).toEqual(["block:Al"]);
    expect(events(r.state, "CombatBegan")).toEqual([]);
    expect(seat(r.state, "Bob").pool).toBe(9);
  });

  it("…and an ally's attempt goes on, and succeeds", () => {
    const r = attempt("Al", "Daring the Dawn");
    play(r, "play:Daring the Dawn:superior");
    expect(attempting(r.state)).toBe(true);
    drive(r.engine, () => combat(r.state) !== undefined);
    expect(combat(r.state)!.opposing).toBe("Al");
    expect(must(r.state, "Al").locked).toBe(true);
  });

  it("Visions of Gehenna stops an ally, and a vampire's attempt goes on", () => {
    const ravnos = (s: GameState): void => void (must(s, "V1").clan = "Ravnos");
    const ally = attempt("Al", "Visions of Gehenna", ravnos);
    play(ally, "play:Visions of Gehenna:basic");
    expect(events(ally.state, "BlockFailed").map((e) => e.blocker)).toEqual(["Al"]);
    expect(blocksLeft(ally)).toEqual(["block:M", "block:W"]);
    const vampire = attempt("M", "Visions of Gehenna", ravnos);
    play(vampire, "play:Visions of Gehenna:basic");
    drive(vampire.engine, () => combat(vampire.state) !== undefined);
    expect(combat(vampire.state)!.opposing).toBe("M");
  });

  it("Invigorate [dom] stops an ally", () => {
    const r = attempt("Al", "Invigorate", (s) => void (must(s, "V1").sect = "anarch"));
    play(r, "play:Invigorate:basic:V1:noallies");
    expect(events(r.state, "BlockFailed").map((e) => e.blocker)).toEqual(["Al"]);
    expect(events(r.state, "CombatBegan")).toEqual([]);
  });

  it("Walk through Arcadia stops anyone on heads, and nobody on tails", () => {
    const flips = [1, 2, 3, 4, 5, 6, 7, 8].map((rngState) => {
      const r = attempt("M", "Walk through Arcadia", (s) => {
        must(s, "V1").clan = "Malkavian antitribu";
        s.rngState = rngState;
      });
      play(r, "play:Walk through Arcadia");
      const heads = blood(r.state, "V1") === 6; // tails is 1 damage as well
      expect(events(r.state, "BlockFailed")).toHaveLength(heads ? 1 : 0);
      expect(attempting(r.state)).toBe(!heads);
      return heads;
    });
    expect(new Set(flips).size).toBe(2);
  });

  it("Faceless Night's lock is due to a minion whose attempt fails this way, as to any other", () => {
    // "Minions who attempt to block this action and fail become locked": the
    // attempt can't be backed out of [LSJ 20081202].
    const r = attempt("M", "Faceless Night", (s) => {
      must(s, "V1").disciplines = { obf: "superior", for: "superior" };
      attach(s, "M", "ey", "Double Deuce", { statics: { intercept: 1 } });
      give(s, "Alice", "Daring the Dawn");
    });
    play(r, "play:Faceless Night:superior");
    expect(attempting(r.state)).toBe(true); // 1 intercept against 1 stealth
    play(r, "play:Daring the Dawn:superior");
    expect(events(r.state, "BlockFailed").map((e) => e.blocker)).toEqual(["M"]);
    drive(r.engine, settled(r.state));
    expect(must(r.state, "M").locked).toBe(true);
  });

  it("NEGATIVE: a toll that was paid isn't asked again, whatever the blocker has left", () => {
    // Kamiri's toll takes M's last blood, so M couldn't begin the attempt now.
    const r = attempt("M", "Conditioning", (s) => {
      attach(s, "V1", "ka", "Double Deuce", { statics: { blockToll: { amount: 1, payWith: "blood", kinds: ["vampire"] } } });
      must(s, "M").blood = 1;
    });
    expect(blood(r.state, "M")).toBe(0);
    play(r, "play:Conditioning:basic");
    drive(r.engine, () => combat(r.state) !== undefined);
    expect(combat(r.state)!.opposing).toBe("M");
  });

  it("CONTROL: played before any attempt, it leaves only the ally to block", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { for: "superior" };
      seat(s, "Bob").minions.push(makeAlly("Al", "Bob", 3));
      give(s, "Alice", "Daring the Dawn");
    });
    pick(engine, "bleed:V1");
    drive(engine, can(engine, "play:Daring the Dawn"));
    pick(engine, "play:Daring the Dawn:superior");
    drive(engine, can(engine, "block:"));
    expect(offered(engine, "block:M")).toBe(false);
    expect(offered(engine, "block:Al")).toBe(true);
    expect(events(state, "BlockFailed")).toEqual([]);
  });
});
