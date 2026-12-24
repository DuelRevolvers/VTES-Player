/**
 * Any card tables, §12.10.4 (question 14): Blind Spot by hand.
 *
 * "Choose a vampire you control and an ally or younger vampire controlled
 * by your prey. While the first chosen vampire is acting this turn, the
 * other chosen minion cannot block or play reaction cards."
 *
 * Its window offers the `spotBar` tool once: the pair goes on the turn
 * frame through `MinionBarredThisTurn`, beside Clan Loyalty's
 * `clanBlockBars`, and is read by `mayAttemptBlock` and `reactionsBarred`,
 * which build every seat's options, a bot's included.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandCardDef, TurnFrame } from "../../src/engine/index.ts";
import { VtesEngine, turnBarred } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, registryWithout, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const blindSpot = (): HandCardDef => {
  const v = handCardDef(catalog.cards.find((x) => x.name === "Blind Spot")!);
  if (!("def" in v)) throw new Error(`Blind Spot refused: ${v.refused}`);
  return v.def;
};

const turnOf = (state: GameState): TurnFrame => {
  const tf = state.frames.find((f) => f.kind === "turn");
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};

/** Alice in her master phase with Blind Spot in hand; V1 and V2 are hers
 *  (capacity 5). Bob, her prey: W (capacity 5), M (capacity 3) and the ally
 *  A1, both vampires with Dominate and Deflection in his hand. */
function game(): { engine: VtesEngine; state: GameState } {
  const state = threeSeatGame();
  state.handPlay = { cards: { "Blind Spot": blindSpot() } };
  Object.assign(turnOf(state), { phase: "master", masterActionsLeft: 1 });
  state.seats[0]!.hand = [{ id: "bs", name: "Blind Spot" }];
  state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
  state.seats[1]!.minions = [
    makeMinion("W", "Bob", { disciplines: { dom: "basic" } }),
    makeMinion("M", "Bob", { capacity: 3, disciplines: { dom: "basic" } }),
    makeAlly("A1", "Bob", 2),
  ];
  state.seats[1]!.hand = [{ id: "d1", name: "Deflection" }];
  // The card has been built since (tests/cards/lasombra-naming.test.ts), and a
  // built handler wins over a def.
  const engine = new VtesEngine(state, registryFor(state, registryWithout("Blind Spot")));
  return { engine, state };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];

/** Play Blind Spot; the spotBar ids its window offers. */
function openWindow(engine: VtesEngine): string[] {
  engine.choose("play:Blind Spot:-:bs");
  for (let i = 0; i < 10; i++) {
    const o = ids(engine);
    if (o.some((x) => x.startsWith("choice:Blind Spot:bs:hand:"))) {
      return o.filter((x) => x.includes(":hand:spotbar:")).map((x) => x.split(":hand:spotbar:")[1]!).sort();
    }
    engine.choose("pass");
  }
  throw new Error("Blind Spot's window never opened");
}

/** Blind Spot played, V1 and M chosen, Done; then into the minion phase. */
function barred(): { engine: VtesEngine; state: GameState } {
  const { engine, state } = game();
  openWindow(engine);
  engine.choose("choice:Blind Spot:bs:hand:spotbar:V1:M");
  engine.choose("choice:Blind Spot:bs:hand:done");
  while (turnOf(state).phase === "master") engine.choose("pass");
  return { engine, state };
}

/** `actor` bleeds Bob; every option id Bob is offered until the action is
 *  over (he passes each time, declining any block). */
function bobsOptions(engine: VtesEngine, state: GameState, actor: string, action = "bleed"): string[] {
  engine.choose(`${action}:${actor}`);
  const seen: string[] = [];
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision()!;
    if (dp.window.startsWith("turn.")) return seen;
    const o = dp.options.map((x) => x.id);
    if (dp.seat === "Bob") seen.push(...o);
    engine.choose(o.includes("pass") ? "pass" : o.find((x) => x.endsWith(":hand:done")) ?? o[0]!);
  }
  throw new Error(`${actor}'s bleed never ended: ${state.frames.map((f) => f.kind).join(",")}`);
}

const deflectionBy = (options: string[], minion: string): boolean =>
  options.some((o) => o.startsWith("play:Deflection:") && o.split(":")[3] === minion);

describe("Blind Spot: the reader", () => {
  it("reads the pair into spotBar, and the rest as a plain one-shot master", () => {
    const d = blindSpot();
    expect(d.spotBar).toBe(true);
    expect(d.staysInPlay).toBeUndefined();
    expect(d.types).toEqual(["Master"]);
  });
});

describe("Blind Spot: the tool", () => {
  it("offers each vampire Alice controls with each ally or younger vampire Bob controls", () => {
    const { engine } = game();
    expect(openWindow(engine)).toEqual(["V1:A1", "V1:M", "V2:A1", "V2:M"]);
  });

  it("NEGATIVE SPACE: W, as old as V1 and V2, is never offered; nor is Carol's minion", () => {
    const { engine } = game();
    const offered = openWindow(engine);
    expect(offered.some((p) => p.endsWith(":W"))).toBe(false);
    expect(offered.some((p) => p.endsWith(":N"))).toBe(false);
  });

  it("sets one pair through MinionBarredThisTurn, and isn't offered again", () => {
    const { engine, state } = game();
    openWindow(engine);
    engine.choose("choice:Blind Spot:bs:hand:spotbar:V1:M");
    expect(turnOf(state).minionBars).toEqual([{ acting: "V1", minion: "M", card: "bs" }]);
    expect(ids(engine).some((x) => x.includes(":hand:spotbar:"))).toBe(false);
    expect(ids(engine)).toContain("choice:Blind Spot:bs:hand:done");
  });
});

describe("Blind Spot: the bar", () => {
  it("M can't block V1's bleed, nor play a reaction during it; W can do both", () => {
    const { engine, state } = barred();
    const o = bobsOptions(engine, state, "V1");
    expect(o).not.toContain("block:M");
    expect(deflectionBy(o, "M")).toBe(false);
    // POSITIVE CONTROLS: W is free, so the window was really open.
    expect(o).toContain("block:W");
    expect(deflectionBy(o, "W")).toBe(true);
  });

  it("the bar holds for a second action V1 takes this turn (a hunt, which Bob as prey may block)", () => {
    const { engine, state } = barred();
    bobsOptions(engine, state, "V1");
    state.seats[0]!.minions.find((m) => m.id === "V1")!.locked = false;
    const o = bobsOptions(engine, state, "V1", "hunt");
    expect(o).not.toContain("block:M");
    expect(o).toContain("block:W");
  });

  it("NEGATIVE SPACE: M blocks, and reacts to, V2's bleed", () => {
    const { engine, state } = barred();
    const o = bobsOptions(engine, state, "V2");
    expect(o).toContain("block:M");
    expect(deflectionBy(o, "M")).toBe(true);
  });

  it("the bar ends with the turn", () => {
    const { engine, state } = barred();
    expect(turnBarred(state, "V1", "M")).toBe(true);
    for (let i = 0; i < 30 && turnOf(state).seat === "Alice"; i++) {
      const o = ids(engine);
      engine.choose(o.includes("end") ? "end" : o.includes("pass") ? "pass" : o[0]!);
    }
    expect(turnOf(state).seat).toBe("Bob");
    expect(turnOf(state).minionBars).toBeUndefined();
    expect(turnBarred(state, "V1", "M")).toBe(false);
  });
});
