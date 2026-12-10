/**
 * End-of-game stats (docs/meialua-ideas-design.md §9.1).
 *
 * The hand-built logs pin each stat's RULE, including what must NOT count;
 * the simulated games check the stats against the engine's own state and
 * against what a guest's masked log gives.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { statsFrom, type SeatStats } from "../../src/ui/stats.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { buildGame, type DeckDef } from "../../src/ui/decks.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import type { GameEvent, GameState } from "../../src/engine/index.ts";

const SEATS = ["A", "B", "C", "D"];
const log = (...evs: object[]): GameEvent[] => evs as GameEvent[];
const of = (stats: SeatStats[], seat: string): SeatStats => stats.find((s) => s.seat === seat)!;

describe("bleeds", () => {
  it("counts only the burn the engine marks as a bleed (p. 21)", () => {
    const s = statsFrom(
      log(
        { type: "PoolBurned", seat: "B", amount: 2, bleedBy: "A" },
        { type: "PoolBurned", seat: "C", amount: 5, bleedBy: "A" },
        // A cost the target pays during a bleed is not pool bled.
        { type: "PoolBurned", seat: "B", amount: 3 },
      ),
      SEATS,
    );
    expect(of(s, "A")).toMatchObject({ poolBled: 7, biggestBleed: 5 });
    // The seats that BURNED were bled; they did not bleed.
    expect(of(s, "B")).toMatchObject({ poolBled: 0, biggestBleed: 0 });
    expect(of(s, "C").poolBled).toBe(0);
  });

  it("credits the acting seat when someone else pays (Major Boon)", () => {
    const s = statsFrom(log({ type: "PoolBurned", seat: "D", amount: 3, bleedBy: "A" }), SEATS);
    expect(of(s, "A").poolBled).toBe(3);
    expect(of(s, "D").poolBled).toBe(0);
  });
});

describe("prey ousted (p. 37)", () => {
  it("goes to the predator, the nearest seat to the right still in", () => {
    const s = statsFrom(
      log(
        { type: "TurnBegan", seat: "A", turnNumber: 3 },
        { type: "Ousted", seat: "C" },
        { type: "VictoryPointGained", seat: "B" },
        { type: "TurnBegan", seat: "B", turnNumber: 4 },
        // C is gone, so D's predator is now B.
        { type: "Ousted", seat: "D" },
      ),
      SEATS,
    );
    expect(of(s, "B").preyOusted).toBe(2);
    expect(of(s, "A").preyOusted).toBe(0);
    // The seat that did the damage is not named by the rule: no credit.
    expect(of(s, "C")).toMatchObject({ left: "ousted", leftOnTurn: 3, preyOusted: 0 });
    expect(of(s, "D")).toMatchObject({ left: "ousted", leftOnTurn: 4 });
    expect(of(s, "A").left).toBeNull();
  });

  it("reads every predator in a batch before any of them leaves", () => {
    // B and C go out together: C's predator is B, even though B goes too;
    // B's predator is A.
    const s = statsFrom(log({ type: "Ousted", seat: "B" }, { type: "Ousted", seat: "C" }), SEATS);
    expect(of(s, "A").preyOusted).toBe(1);
    expect(of(s, "B").preyOusted).toBe(1);
  });

  it("gives a withdrawn seat's predator nothing, and skips it later (p. 38)", () => {
    const s = statsFrom(
      log(
        { type: "TurnBegan", seat: "C", turnNumber: 9 },
        { type: "Withdrew", seat: "B" },
        { type: "VictoryPointGained", seat: "B" },
        { type: "Ousted", seat: "C" },
      ),
      SEATS,
    );
    expect(of(s, "A").preyOusted).toBe(1); // C's predator, once B left
    expect(of(s, "B")).toMatchObject({ left: "withdrew", leftOnTurn: 9, preyOusted: 0 });
  });
});

describe("blocks, votes, referendums and diablerie", () => {
  it("credits a block to the seat that declared it", () => {
    const s = statsFrom(
      log(
        { type: "BlockDeclared", actionId: "x1", seat: "C", blocker: "m7" },
        { type: "BlockSucceeded", actionId: "x1", blocker: "m7" },
        // A declared block that fails is not a block.
        { type: "BlockDeclared", actionId: "x2", seat: "B", blocker: "m3" },
        { type: "BlockFailed", actionId: "x2", blocker: "m3" },
      ),
      SEATS,
    );
    expect(of(s, "C").blocks).toBe(1);
    expect(of(s, "B").blocks).toBe(0);
  });

  it("sums votes for and against, and matches a passed referendum to its caller", () => {
    const s = statsFrom(
      log(
        { type: "ReferendumCalled", actionId: "r1", seat: "A", cardName: "Kine Resources Contested" },
        { type: "VoteCast", actionId: "r1", seat: "A", source: "m1", count: 3, inFavor: true },
        { type: "VoteCast", actionId: "r1", seat: "B", source: "edge", count: 1, inFavor: false },
        { type: "ReferendumResolved", actionId: "r1", passed: true, votesFor: 3, votesAgainst: 1 },
        { type: "ReferendumCalled", actionId: "r2", seat: "A", cardName: "Conservative Agitation" },
        { type: "ReferendumResolved", actionId: "r2", passed: false, votesFor: 0, votesAgainst: 2 },
      ),
      SEATS,
    );
    expect(of(s, "A")).toMatchObject({ votesCast: 3, referendumsCalled: 2, referendumsPassed: 1 });
    // A vote from the Edge, with no vampire behind it, still counts.
    expect(of(s, "B")).toMatchObject({ votesCast: 1, referendumsCalled: 0, referendumsPassed: 0 });
  });

  it("credits a diablerie to whoever controlled the diablerist at the time", () => {
    const s = statsFrom(
      log(
        { type: "ActionAnnounced", actionId: "a1", actionKind: "bleed", acting: "m1", seat: "A", target: "B", directed: true },
        { type: "ControlChanged", target: "minion", id: "m1", from: "A", to: "D" },
        { type: "DiablerieCommitted", diablerist: "m1", victim: "m9" },
      ),
      SEATS,
    );
    expect(of(s, "D").diableries).toBe(1);
    expect(of(s, "A").diableries).toBe(0);
  });
});

// -- simulated games ---------------------------------------------------------

const registry = buildHandlerRegistry();
const cfg = JSON.parse(
  readFileSync(join(process.cwd(), "config", "playtest-decks.json"), "utf-8"),
) as { decks: DeckDef[]; maxTurns: number | null };

function playOut(seed: number): GameState {
  const state = buildGame({ decks: cfg.decks, seed, maxTurns: cfg.maxTurns ?? 40 });
  const engine = new VtesEngine(state, registryFor(state, registry));
  const agents = Object.fromEntries(
    cfg.decks.map((d, i) => [d.seat, new HeuristicAgent({ seed: seed * 1000 + i })]),
  );
  for (let n = 0; n < 20000; n++) {
    const dp = engine.decision();
    if (!dp) break;
    engine.choose(agents[dp.seat]!.decide(dp, dp.options, viewFor(engine.state, dp.seat)));
  }
  return engine.state;
}

describe("on whole simulated games", () => {
  const games = [1, 2, 3].map(playOut);

  it("ends every game, so the checks below are not empty", () => {
    for (const g of games) expect(g.eventLog.some((e) => e.type === "GameEnded")).toBe(true);
  });

  it("agrees with the engine: one prey ousted per oust, and who left", () => {
    for (const g of games) {
      const s = statsFrom(g.eventLog, g.seats.map((x) => x.id), g);
      const ousts = g.eventLog.filter((e) => e.type === "Ousted").length;
      expect(ousts).toBeGreaterThan(0);
      expect(s.reduce((n, x) => n + x.preyOusted, 0)).toBe(ousts);
      for (const seat of g.seats) {
        expect(of(s, seat.id).left === null).toBe(!seat.ousted);
      }
    }
  });

  it("finds bleeds, and no bleed is bigger than all the pool bled", () => {
    const all = games.flatMap((g) => statsFrom(g.eventLog, g.seats.map((x) => x.id), g));
    expect(all.some((x) => x.poolBled > 0)).toBe(true);
    for (const x of all) expect(x.biggestBleed).toBeLessThanOrEqual(x.poolBled);
  });

  it("gives every guest the host's numbers from its masked log", () => {
    for (const g of games) {
      const ids = g.seats.map((x) => x.id);
      const host = statsFrom(g.eventLog, ids, g);
      for (const id of ids) {
        const masked = redactFor(g, id);
        expect(statsFrom(masked.eventLog, ids, masked)).toEqual(host);
      }
    }
  });

  it("is the same for the same seed", () => {
    const g = playOut(1);
    const ids = g.seats.map((x) => x.id);
    expect(statsFrom(g.eventLog, ids, g)).toEqual(statsFrom(games[0]!.eventLog, ids, games[0]));
  });
});
