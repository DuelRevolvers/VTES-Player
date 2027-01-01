/**
 * BOTS EXPLAIN THEIR MOVES (docs/meialua-ideas-design.md §7.1).
 *
 * What these pin, in order of how badly it would hurt:
 *
 *  1. **Neither a reason nor its absence says anything hidden.** A reason
 *     is read by the whole table. So the strong test changes every hidden
 *     card in the game, asks again about the same public choice, and wants
 *     the same answer, null included.
 *  2. **The choices don't change.** `explain` records; a game is the same
 *     command for command whether anybody asks.
 *  3. **A reason is true**: each template fires on a position built for it,
 *     its facts match the state, and a choice that was close, forced, or
 *     decided by something else gets no line.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { PLAYSTYLES, PLAYSTYLES_LIST } from "../../src/ai/playstyles.ts";
import {
  decidingFactor,
  isClear,
  publicOf,
  publicOptions,
  reasonFor,
  type Factor,
} from "../../src/ai/reasons.ts";
import { predatorOf, preyOf } from "../../src/ai/seats.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import type { Agent, PlayerView } from "../../src/engine/agent.ts";
import { PassAgent, redactFor, viewFor } from "../../src/engine/agent.ts";
import { predatorBleedsAt } from "../../src/engine/derived.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import { newCycle, resolvePerSeat } from "../../src/engine/state.ts";
import type { ActionFrame, GameState, ReferendumFrame, SeatId } from "../../src/engine/state.ts";
import { preconDeck, supportedPrecons } from "../../src/ui/deckimport.ts";
import { buildGame, type DeckDef } from "../../src/ui/decks.ts";
import { makeMinion, threeSeatGame } from "../engine/fixtures.ts";

const registry = buildHandlerRegistry();

/** Seating in `threeSeatGame`: Alice's prey is Bob, her predator Carol. */
function ask(
  state: GameState,
  options: LegalOption[],
  over: { seat?: SeatId; window?: DecisionPoint["window"] } = {},
): { chosen: string; reason: string | null } {
  const seat = over.seat ?? "Alice";
  const dp: DecisionPoint = { seq: 1, seat, window: over.window ?? "turn.minion", options };
  const agent = new HeuristicAgent({ seed: 5 });
  const chosen = agent.decide(dp, options, viewFor(state, seat));
  return { chosen, reason: agent.explain() };
}

const PASS: LegalOption = { id: "pass", kind: "pass", label: "Pass" };
const END: LegalOption = { id: "end", kind: "endMinionPhase", label: "End" };
const bleed = (amount: number, minion = "V1"): LegalOption => ({
  id: `bleed:${minion}`,
  kind: "takeAction",
  label: "bleed",
  minion,
  action: "bleed",
  bleed: amount,
});
const BLOCK: Extract<LegalOption, { kind: "declareBlock" }> = {
  id: "block:V1",
  kind: "declareBlock",
  label: "block",
  minion: "V1",
  intercept: 1,
  stealth: 0,
  wouldSucceed: true,
  toll: 0,
};

/** Carol's N acts; Alice may block with V1. */
function acting(extra: Partial<ActionFrame>): GameState {
  const state = threeSeatGame();
  state.frames.push({
    kind: "action",
    actionId: "a1",
    actionKind: "cardEffect",
    card: null,
    acting: "N",
    actingSeat: "Carol",
    target: null,
    directed: false,
    targetMinion: null,
    blockedBy: null,
    ...extra,
  } as unknown as ActionFrame);
  return state;
}
const card = (name: string): Partial<ActionFrame> =>
  ({ card: { instance: { id: "k1", name }, mode: null, params: {} } }) as unknown as Partial<ActionFrame>;

function referendum(extra: Partial<ReferendumFrame>): GameState {
  const state = threeSeatGame();
  state.frames.push({
    kind: "referendum",
    actionId: "a1",
    caller: "Carol",
    cardName: "Kine Resources Contested",
    variant: "political",
    bloodHuntTarget: null,
    callingMinion: "N",
    voteGrants: {},
    effectKind: "burn",
    seatMap: { losers: { key: "alloc" } },
    step: "polling",
    terms: {},
    votes: [],
    usedSources: [],
    cycle: newCycle(["Carol", "Alice", "Bob"]),
    ...extra,
  } as ReferendumFrame);
  return state;
}
const vote = (source: string, inFavor: boolean, extra: object = {}): LegalOption => ({
  id: `vote:${source}:${inFavor ? "for" : "against"}`,
  kind: "castVote",
  label: "vote",
  source,
  count: 1,
  inFavor,
  ...extra,
});
const FORK = [PASS, vote("V1", true), vote("V1", false)];
const askVote = (state: GameState, options = FORK, seat: SeatId = "Alice") =>
  ask(state, options, { window: "referendum.polling", seat });

describe("each template, on a position built for it", () => {
  it("a bleed names the prey and the amount", () => {
    expect(ask(threeSeatGame(), [bleed(1), END])).toEqual({
      chosen: "bleed:V1",
      reason: "Bleeds Bob, its prey, for 1.",
    });
    // The seat follows the ring, not the fixture's order.
    const state = threeSeatGame();
    expect(ask(state, [bleed(2, "W"), END], { seat: "Bob" }).reason).toBe(
      "Bleeds Carol, its prey, for 2.",
    );
  });

  it("a bleed that takes the prey's last pool says so, and one short of it doesn't", () => {
    const state = threeSeatGame();
    state.seats[1]!.pool = 2;
    expect(ask(state, [bleed(2), END]).reason).toBe(
      "Bleeds Bob, its prey, for 2: enough to take their last pool.",
    );
    expect(ask(state, [bleed(3), END]).reason).toBe(
      "Bleeds Bob, its prey, for 3: enough to take their last pool.",
    );
    expect(ask(state, [bleed(1), END]).reason).toBe("Bleeds Bob, its prey, for 1.");
  });

  it("a block of a bleed at this seat gives what it would cost", () => {
    const state = acting({ actionKind: "bleed", target: "Alice", directed: true, bleedAmount: 1 } as Partial<ActionFrame>);
    const amount = viewFor(state, "Alice").action!.bleed!;
    expect(amount).toBeGreaterThan(0);
    expect(ask(state, [PASS, BLOCK]).reason).toBe(
      `Tries to block: the bleed would take ${amount} pool from Alice.`,
    );
    state.seats[0]!.pool = amount;
    expect(ask(state, [PASS, BLOCK]).reason).toBe(
      `Tries to block: the bleed for ${amount} would take Alice's last pool.`,
    );
  });

  it("a block of a political action names the card", () => {
    const state = acting({ political: true, ...card("Parity Shift") } as Partial<ActionFrame>);
    expect(ask(state, [PASS, BLOCK]).reason).toBe(
      "Tries to block: Parity Shift would call a referendum.",
    );
  });

  it("a block of a diablerie says what it is", () => {
    expect(ask(acting({ actionKind: "diablerize" }), [PASS, BLOCK]).reason).toBe(
      "Tries to block: the action is a diablerie.",
    );
  });

  it("a vote names the seat whose pool it is about, both ways round", () => {
    expect(askVote(referendum({ terms: { alloc: "Bob=4" } }))).toEqual({
      chosen: "vote:V1:for",
      reason: "Votes for Kine Resources Contested: it would take pool from Bob, its prey.",
    });
    expect(askVote(referendum({ terms: { alloc: "Alice=4" } }))).toEqual({
      chosen: "vote:V1:against",
      reason: "Votes against Kine Resources Contested: it would take pool from Alice itself.",
    });
    const gift = (to: string) =>
      referendum({
        cardName: "Parity Shift",
        seatMap: { gainers: { key: "alloc" } } as never,
        terms: { alloc: `${to}=3` },
      });
    expect(askVote(gift("Alice")).reason).toBe(
      "Votes for Parity Shift: it would give pool to Alice itself.",
    );
    expect(askVote(gift("Carol")).reason).toBe(
      "Votes against Parity Shift: it would give pool to Carol, its predator.",
    );
  });

  it("a vote on taking a seat's last pool says that instead", () => {
    const state = referendum({ terms: { alloc: "Bob=4" } });
    state.seats[1]!.pool = 4;
    expect(askVote(state).reason).toBe(
      "Votes for Kine Resources Contested: it would take the last pool from Bob, its prey.",
    );
  });

  it("a referendum with nothing to price is judged by whose it is", () => {
    const plain = { terms: {}, cardName: "Honor the Elders", seatMap: undefined } as never;
    expect(askVote(referendum(plain)).reason).toBe(
      "Votes against Honor the Elders, which Carol called.",
    );
    expect(askVote(referendum({ ...(plain as object), caller: "Alice" })).reason).toBe(
      "Votes for Honor the Elders, its own referendum.",
    );
  });

  it("a blood hunt names its target and whose vampire it is", () => {
    const hunt = (id: string) =>
      referendum({ variant: "bloodHunt", cardName: "", bloodHuntTarget: id, seatMap: undefined } as never);
    expect(askVote(hunt("N")).reason).toBe("Votes for the blood hunt on N, another player's vampire.");
    expect(askVote(hunt("V1")).reason).toBe("Votes against the blood hunt on V1, its own vampire.");
  });

  it("terms name the seat they are aimed at", () => {
    const state = referendum({ caller: "Alice", step: "terms", callingMinion: "V1" });
    const terms = (alloc: string): LegalOption => ({
      id: `terms:${alloc}`,
      kind: "chooseTerms",
      label: alloc,
      params: { alloc },
      perSeat: resolvePerSeat({ alloc }, { losers: { key: "alloc" } }),
    });
    expect(ask(state, [terms("Alice=4"), terms("Bob=4"), terms("Carol=4")], { window: "referendum.terms" })).toEqual({
      chosen: "terms:Bob=4",
      reason: "Sets the terms of Kine Resources Contested to take pool from Bob, its prey.",
    });
  });

  it("trading places for a prey with less pool, as terms and as a vote", () => {
    // Four seats: Alice's prey is Bob. Swapping places with Carol makes it
    // Dave, who has less; swapping with Bob makes it Carol, who doesn't.
    // (Swapping with Dave would tie with Carol, and a tie is never clear.)
    const four = (step: "terms" | "polling", terms: Record<string, string>): GameState => {
      const state = referendum({
        caller: "Alice",
        step,
        terms,
        cardName: "Dramatic Upheaval",
        seatMap: undefined,
      } as never);
      state.seats.push({ ...structuredClone(state.seats[2]!), id: "Dave", pool: 2, minions: [makeMinion("D", "Dave")] });
      return state;
    };
    const swap = (seat: string): LegalOption => ({
      id: `terms:${seat}`,
      kind: "chooseTerms",
      label: seat,
      params: { swap: "1", seat },
    });
    const t = ask(four("terms", {}), [swap("Bob"), swap("Carol")], { window: "referendum.terms" });
    expect(t).toEqual({
      chosen: "terms:Carol",
      reason: "Sets the terms of Dramatic Upheaval to get a prey with less pool.",
    });
    expect(askVote(four("polling", { swap: "1", seat: "Carol" })).reason).toBe(
      "Votes for Dramatic Upheaval: it would give Alice a prey with less pool.",
    );
    // AGAINST has no fact of its own to give: it is the default.
    expect(askVote(four("polling", { swap: "1", seat: "Bob" }))).toEqual({
      chosen: "vote:V1:against",
      reason: null,
    });
  });
});

describe("no line", () => {
  const conditioning: LegalOption = {
    id: "play:Conditioning:basic:V1:c1",
    kind: "playCard",
    label: "Conditioning",
    card: "c1",
    name: "Conditioning",
    minion: "V1",
    mode: "basic",
    params: {},
    effects: [{ tag: "bleed", amount: 9 }],
  };

  it("for a pass or for ending the phase, whatever it was weighed against", () => {
    // A hunt it lets through, a block that would fail, a card it won't play.
    expect(ask(acting({ actionKind: "hunt" }), [PASS, BLOCK])).toEqual({ chosen: "pass", reason: null });
    const bleeding = acting({ actionKind: "bleed", target: "Alice", directed: true });
    const hopeless = { ...BLOCK, wouldSucceed: false, intercept: 0, stealth: 2 };
    expect(ask(bleeding, [PASS, hopeless])).toEqual({ chosen: "pass", reason: null });
    const dear = { ...conditioning, cost: { blood: 0, pool: 9 } };
    expect(ask(threeSeatGame(), [END, dear])).toEqual({ chosen: "end", reason: null });
  });

  it("for a choice decided by a card in hand", () => {
    expect(ask(threeSeatGame(), [bleed(1), conditioning, END])).toEqual({
      chosen: conditioning.id,
      reason: null,
    });
  });

  it("for a vote bought with a card from hand", () => {
    const state = referendum({ terms: { alloc: "Bob=4" } });
    const options = [PASS, vote("card:c1", true), vote("card:c1", false)];
    expect(askVote(state, options)).toEqual({ chosen: "vote:card:c1:for", reason: null });
  });

  it("for a close choice", () => {
    // Diablerie is worth 9 and a bleed for 1 is worth 12: 25% clear. The
    // Politician's bleed is worth 14, and a Bruiser's 19. Price the prey
    // lower and the same bleed is close.
    const eat: LegalOption = {
      id: "diablerize:V1:N",
      kind: "takeAction",
      label: "diablerise",
      minion: "V1",
      action: "diablerize",
      targetMinion: "N",
    };
    const options = [bleed(1), eat, END];
    const dp: DecisionPoint = { seq: 1, seat: "Alice", window: "turn.minion", options };
    const view = viewFor(threeSeatGame(), "Alice");
    const clear = new HeuristicAgent({ seed: 5 });
    expect(clear.decide(dp, options, view)).toBe("bleed:V1");
    expect(clear.explain()).toBe("Bleeds Bob, its prey, for 1.");
    const close = new HeuristicAgent({ seed: 5, weights: { bleedPrey: 7 } });
    expect(close.decide(dp, options, view)).toBe("bleed:V1");
    expect(close.explain()).toBeNull();
  });

  it("for a choice with no public alternative: a mandatory hunt or bleed", () => {
    const hunt: LegalOption = { id: "hunt:V1", kind: "takeAction", label: "hunt", minion: "V1", action: "hunt", gain: 1 };
    expect(ask(threeSeatGame(), [hunt]).reason).toBeNull();
    expect(ask(threeSeatGame(), [bleed(1)]).reason).toBeNull();
    // …and a hand card beside it doesn't turn it into one, or the line
    // would say the card is there.
    expect(ask(threeSeatGame(), [bleed(1), { ...conditioning, effects: [] }])).toEqual({
      chosen: "bleed:V1",
      reason: null,
    });
  });

  it("for a choice worth nothing in words: a hunt, a rescue, a plain action card's block", () => {
    const rescue: LegalOption = { id: "leave:V1", kind: "takeAction", label: "leave", minion: "V1", action: "leaveTorpor" };
    expect(ask(threeSeatGame(), [rescue, END])).toEqual({ chosen: "leave:V1", reason: null });
    expect(ask(acting(card("Govern the Unaligned")), [PASS, BLOCK])).toEqual({
      chosen: "block:V1",
      reason: null,
    });
  });

  it("when no one factor outweighs the rest", () => {
    // Bob loses 2 and Carol loses 2: 2 from the prey against 1.2, clear…
    expect(askVote(referendum({ terms: { alloc: "Bob=2,Carol=2" } })).reason).toContain("Bob, its prey");
    // …but 2 against 1.8, or 2.4, is a decision about both, and naming one
    // would be half the reason.
    for (const alloc of ["Bob=2,Carol=3", "Bob=2,Carol=4"]) {
      expect(askVote(referendum({ terms: { alloc } }))).toEqual({
        chosen: "vote:V1:for",
        reason: null,
      });
    }
  });

  it("before any decision", () => {
    expect(new HeuristicAgent({ seed: 1 }).explain()).toBeNull();
  });

  it("from agents that have nothing to say: the interface is optional", () => {
    // `SearchAgent` has its own tests, in search-explain.test.ts.
    const quiet: Agent = new PassAgent();
    expect(quiet.explain).toBeUndefined();
  });
});

describe("the margin and the deciding factor", () => {
  it("is 25% of the larger size, for any signs", () => {
    expect(isClear(12, 9)).toBe(true);
    expect(isClear(12, 9.1)).toBe(false);
    expect(isClear(1, 1)).toBe(false);
    expect(isClear(1, 0)).toBe(true);
    expect(isClear(0, 0)).toBe(false);
    expect(isClear(0, -1)).toBe(true);
    expect(isClear(-3, -4)).toBe(true);
    expect(isClear(-3.5, -4)).toBe(false);
    expect(isClear(1, 2)).toBe(false);
    expect(isClear(1, -Infinity)).toBe(true);
    expect(isClear(-Infinity, -Infinity)).toBe(false);
  });

  it("must outweigh everything else put together, for or against", () => {
    const a: Factor = { kind: "stopReferendum" };
    const b: Factor = { kind: "other" };
    expect(decidingFactor([{ factor: a, worth: 8 }, { factor: b, worth: -6 }])).toBe(a);
    expect(decidingFactor([{ factor: a, worth: 7 }, { factor: b, worth: -6 }])).toBeNull();
    expect(decidingFactor([{ factor: a, worth: 7 }, { factor: b, worth: -7 }])).toBeNull();
    expect(decidingFactor([{ factor: a, worth: 3 }, { factor: b, worth: 2 }, { factor: b, worth: 2 }])).toBeNull();
    expect(decidingFactor([{ factor: a, worth: -3 }])).toBeNull();
    expect(decidingFactor([])).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Whole games
// ---------------------------------------------------------------------------

const config = (file: string): DeckDef[] =>
  (JSON.parse(readFileSync(join(process.cwd(), "config", file), "utf-8")) as { decks: DeckDef[] }).decks;
const PRECONS = supportedPrecons().filter((p) => p.playable);
const TABLES: Array<{ name: string; decks: DeckDef[] }> = [
  { name: "playtest", decks: config("playtest-decks.json") },
  { name: "politics", decks: config("playtest-decks-politics.json") },
  {
    name: "five precons",
    decks: ["Ann", "Bea", "Cato", "Dan", "Eve"].map((seat, i) => {
      const p = PRECONS[(i * 11) % PRECONS.length]!;
      return preconDeck(p.set, p.name, seat)!;
    }),
  },
];

/** Play a game with a bot of each style in turn; `at` sees each decision
 *  before the choice is applied. */
function play(
  decks: DeckDef[],
  seed: number,
  at: (x: {
    state: GameState;
    dp: DecisionPoint;
    view: PlayerView;
    chosen: LegalOption;
    agent: HeuristicAgent;
  }) => void = () => {},
): GameState {
  const engine = new VtesEngine(buildGame({ decks, seed, maxTurns: 40 }), registry);
  const agents: Record<SeatId, HeuristicAgent> = {};
  decks.forEach((d, i) => {
    const style = PLAYSTYLES_LIST[(i + seed) % PLAYSTYLES_LIST.length]!;
    agents[d.seat] = new HeuristicAgent({ seed: seed * 100 + i, weights: PLAYSTYLES[style] });
  });
  for (;;) {
    const dp = engine.decision();
    if (!dp) return engine.state;
    const view = viewFor(engine.state, dp.seat);
    const agent = agents[dp.seat]!;
    const id = agent.decide(dp, dp.options, view);
    at({ state: engine.state, dp, view, chosen: dp.options.find((o) => o.id === id)!, agent });
    engine.choose(id);
  }
}

/** What anybody at the table, or watching it, can see. */
const spectator = (state: GameState): PlayerView => viewFor(state, "\u0000nobody");

describe("over whole games", () => {
  it("asking for reasons changes no choice", () => {
    for (const t of TABLES) {
      const quiet = play(t.decks, 3);
      let asked = 0;
      const loud = play(t.decks, 3, ({ agent }) => {
        // Twice: asking is free however often it happens.
        if (agent.explain() !== null) asked += 1;
        agent.explain();
      });
      expect(asked, t.name).toBeGreaterThan(5);
      expect(loud.commandLog).toEqual(quiet.commandLog);
      expect(loud.rngState).toBe(quiet.rngState);
    }
  });

  it("`publicOf` is exactly the spectator's view", () => {
    let compared = 0;
    let listed = 0;
    for (const t of TABLES) {
      let n = 0;
      play(t.decks, 4, ({ state, dp, view }) => {
        if (n++ % 25 !== 0) return;
        // The bleeds this seat's predator could make are listed for this seat
        // alone, and anybody could work them out.
        if (view.predatorBleeds) {
          const seen = redactFor(state, "\u0000nobody");
          expect(view.predatorBleeds).toEqual(predatorBleedsAt(seen, dp.seat));
          listed += 1;
        }
        const mine = structuredClone(publicOf(view)) as unknown as Record<string, unknown>;
        const theirs = structuredClone(spectator(state)) as unknown as Record<string, unknown>;
        // Which seat is looking, and what follows from only that: whose
        // minions the intercepts are listed for, and which side of the
        // combat is "yours". All three are face-up facts.
        for (const v of [mine, theirs]) {
          delete v["you"];
          delete v["predatorBleeds"];
          delete (v["action"] as Record<string, unknown> | undefined)?.["intercept"];
          delete (v["combat"] as Record<string, unknown> | undefined)?.["side"];
          delete (v["combat"] as Record<string, unknown> | undefined)?.["opponent"];
        }
        expect(mine).toEqual(theirs);
        compared += 1;
      });
    }
    expect(compared).toBeGreaterThan(50);
    expect(listed).toBeGreaterThan(10);
  });

  it("every reason is true, and names only what every seat can see", () => {
    const seen = new Set<string>();
    for (const t of TABLES) {
      for (const seed of [1, 2, 3, 4]) {
        play(t.decks, seed, ({ state, dp, chosen, agent }) => {
          const reason = agent.explain();
          if (reason === null) return;
          // Never for these, whatever the scores.
          expect(["takeAction", "declareBlock", "castVote", "chooseTerms", "endMinionPhase"]).toContain(chosen.kind);
          // FACTS READ OFF THE SPECTATOR'S VIEW, never the bot's.
          const table = spectator(state);
          const pool = (seat: string): number => table.seats.find((s) => s.id === seat)!.pool;
          if (chosen.kind === "endMinionPhase") {
            const m = /^Keeps a blocker back: (.+), its predator, could take (.+)'s last pool\.$/.exec(reason)!;
            expect(m, reason).not.toBeNull();
            expect(m[1]).toBe(predatorOf(table, dp.seat));
            expect(m[2]).toBe(dp.seat);
            const bleeds = predatorBleedsAt(redactFor(state, "\u0000nobody"), dp.seat);
            expect(bleeds.reduce((n, b) => n + b.amount, 0)).toBeGreaterThanOrEqual(pool(dp.seat));
          } else if (chosen.kind === "takeAction") {
            const m = /^Bleeds (.+), its prey, for (\d+)(: enough to take their last pool)?\.$/.exec(reason)!;
            expect(m, reason).not.toBeNull();
            expect(m[1]).toBe(preyOf(table, dp.seat));
            expect(Number(m[2])).toBe(chosen.bleed);
            expect(m[3] !== undefined).toBe(chosen.bleed! >= pool(m[1]!));
          } else if (chosen.kind === "declareBlock") {
            const m = /the bleed (?:would take (\d+) pool from|for (\d+) would take) (.+?)(?:'s last pool)?\.$/.exec(reason);
            if (m) {
              expect(Number(m[1] ?? m[2])).toBe(table.action!.bleed);
              expect(m[3]).toBe(dp.seat);
              expect(table.action!.target).toBe(dp.seat);
              expect(m[2] !== undefined).toBe(table.action!.bleed! >= pool(dp.seat));
            } else if (reason.includes("referendum")) {
              expect(reason).toContain(table.action!.cardName);
              expect(table.action!.political).toBe(true);
            } else {
              expect(table.action!.kind).toBe("diablerize");
            }
          } else {
            const ref = table.referendum!;
            if (ref.variant === "political") expect(reason).toContain(ref.cardName);
            const moved = /(take|give) (?:the last )?pool (?:from|to) (.+?)(?:, its (prey|predator)| itself)?\.$/.exec(reason);
            if (moved) {
              const delta = (chosen.kind === "chooseTerms" ? chosen.perSeat : ref.perSeat)![moved[2]!]!;
              expect(Math.sign(delta), reason).toBe(moved[1] === "give" ? 1 : -1);
            }
          }
          // No card in a hidden zone is named, unless the table can see
          // another copy of it.
          const open = JSON.stringify(table);
          for (const s of state.seats) {
            const hidden = [...s.hand, ...s.library, ...s.crypt, ...s.uncontrolled.map((u) => u.card)];
            for (const c of hidden) {
              if (reason.includes(c.name)) expect(open, `${reason} / ${c.name}`).toContain(c.name);
            }
          }
          seen.add(reason.replace(/ .*/, ""));
        });
      }
    }
    // Not vacuous: each kind of choice was explained by some game.
    expect([...seen].sort()).toEqual(["Bleeds", "Keeps", "Sets", "Tries", "Votes"]);
  });

  /** The same table with every hidden card changed: hands and libraries
   *  trade cards, and so do crypts and uncontrolled regions. Counts,
   *  counters and everything face up stay as they are. */
  function otherHiddenCards(state: GameState): GameState {
    const s = structuredClone(state);
    for (const seat of s.seats) {
      const names = [...seat.hand, ...seat.library].map((c) => c.name);
      const by = Math.max(1, Math.floor(names.length / 2));
      [...seat.hand, ...seat.library].forEach((c, i) => (c.name = names[(i + by) % names.length]!));
      const held = seat.uncontrolled.map((u) => u.card);
      const crypt = [...held, ...seat.crypt];
      const faces = crypt.map((m) => ({ name: m.name, capacity: m.capacity, disciplines: m.disciplines, clan: m.clan }));
      const far = held.length || 1;
      crypt.forEach((m, i) => Object.assign(m, faces[(i + far) % faces.length]!));
      delete seat.deckList;
    }
    return s;
  }

  it("changing every hidden card changes no reason, and no silence", () => {
    const score = (agent: HeuristicAgent) =>
      ((o, dp, view, trace) => agent.score(o, dp, view, trace)) as Parameters<typeof reasonFor>[4];
    let same = 0;
    let given = 0;
    let handsChanged = 0;
    let optionsChanged = 0;
    for (const t of TABLES) {
      play(t.decks, 6, ({ state, dp, view, agent }) => {
        // EVERY PUBLIC CHOICE the seat could have made here, not only the
        // one it did: each is a line, or a silence, the table might read.
        const choices = publicOptions(dp.options).filter((o) => o.kind !== "pass" && o.kind !== "endMinionPhase");
        if (choices.length === 0) return;
        const other = otherHiddenCards(state);
        const dp2 = new VtesEngine(other, registry).decision()!;
        expect(dp2.seat).toBe(dp.seat);
        const view2 = viewFor(other, dp.seat);
        const me = (v: PlayerView) => JSON.stringify(v.seats.find((s) => s.id === dp.seat)!.hand);
        if (me(view) !== me(view2)) handsChanged += 1;
        if (dp.options.length !== dp2.options.length) optionsChanged += 1;
        for (const o of choices) {
          const o2 = dp2.options.find((x) => x.id === o.id)!;
          expect(o2, `${o.id} is a public choice, so it is still there`).toBeDefined();
          const a = reasonFor(o, dp, dp.options, view, score(agent));
          const b = reasonFor(o2, dp2, dp2.options, view2, score(agent));
          expect(b, o.id).toBe(a);
          same += 1;
          if (a !== null) given += 1;
        }
      });
    }
    expect(same).toBeGreaterThan(300);
    expect(given).toBeGreaterThan(50);
    // The swap really bit: the bot held other cards, and was offered other
    // plays for them.
    expect(handsChanged).toBeGreaterThan(100);
    expect(optionsChanged).toBeGreaterThan(50);
  }, 60_000);

  it("a runner-up in hand changes nothing: the margin is against public choices", () => {
    // The tell this avoids: a line that goes missing when the bot holds
    // something nearly as good. The hand play here scores 11 to 12.
    const play: LegalOption = {
      id: "play:Conditioning:basic:V1:c1",
      kind: "playCard",
      label: "Conditioning",
      card: "c1",
      name: "Conditioning",
      minion: "V1",
      mode: "basic",
      params: {},
      effects: [{ tag: "bleed", amount: 3 }],
    };
    const without = ask(threeSeatGame(), [bleed(1), END]);
    const withIt = ask(threeSeatGame(), [bleed(1), play, END]);
    const agent = new HeuristicAgent({ seed: 5 });
    const dp: DecisionPoint = { seq: 1, seat: "Alice", window: "turn.minion", options: [bleed(1), play, END] };
    const view = viewFor(threeSeatGame(), "Alice");
    expect(isClear(agent.score(bleed(1), dp, view), agent.score(play, dp, view))).toBe(false);
    expect(withIt).toEqual(without);
    expect(withIt.reason).not.toBeNull();
  });
});
