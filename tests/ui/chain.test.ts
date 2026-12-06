/**
 * The card chain (docs/meialua-ideas-design.md §3.3): the cards played into
 * the current action, derived from the log.
 */
import { describe, expect, it } from "vitest";
import type { ActionFrame, GameEvent, GameState } from "../../src/engine/index.ts";
import { chainFor, SEAT_COLORS, seatColorFor } from "../../src/ui/chain.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

const announced = (actionId: string): GameEvent =>
  ({
    type: "ActionAnnounced",
    actionId,
    actionKind: "bleed",
    acting: "m1",
    seat: "Alice",
    target: "Bob",
    directed: true,
  }) as GameEvent;
const played = (cardId: string, name: string, seat: string, mode: string | null = null): GameEvent =>
  ({ type: "CardPlayed", cardId, name, seat, minion: null, mode }) as GameEvent;

/** A table with `actionId` open, and `log` as its event log. The frame
 *  carries only what `chainFor` reads. */
function withAction(actionId: string | null, log: GameEvent[]): GameState {
  const state = threeSeatGame();
  if (actionId) {
    state.frames.push({ kind: "action", actionId } as unknown as ActionFrame);
  }
  state.eventLog = log;
  return state;
}

describe("chainFor (3.3)", () => {
  it("gives two modifiers and a reaction as three links, in order", () => {
    const chain = chainFor(
      withAction("a2", [
        announced("a1"),
        played("c0", "Earlier Card", "Alice"), // a previous action's play
        announced("a2"),
        played("c1", "Aire of Elation", "Alice", "pre"),
        played("c2", "Freak Drive", "Alice"),
        played("c3", "Deflection", "Bob", "DOM"),
      ]),
    );
    expect(chain).toEqual([
      { card: "Aire of Elation", seat: "Alice", mode: "pre", inCombat: false },
      { card: "Freak Drive", seat: "Alice", mode: null, inCombat: false },
      { card: "Deflection", seat: "Bob", mode: "DOM", inCombat: false },
    ]);
  });

  it("starts empty at a new action, and is empty with no action open", () => {
    expect(
      chainFor(withAction("a2", [announced("a1"), played("c1", "Freak Drive", "Alice"), announced("a2")])),
    ).toEqual([]);
    expect(chainFor(withAction(null, [announced("a1"), played("c1", "Freak Drive", "Alice")]))).toEqual(
      [],
    );
  });

  it("marks a card played in the action's combat, and not one played after it", () => {
    const chain = chainFor(
      withAction("a1", [
        announced("a1"),
        played("c1", "Eyes of Chaos", "Bob"),
        { type: "CombatBegan", acting: "m1", opposing: "m2" } as GameEvent,
        played("c2", "Torn Signpost", "Alice"),
        played("c3", "Hidden Strength", "Bob", "pot"),
        { type: "CombatEnded", rounds: 1 } as GameEvent,
        played("c4", "Freak Drive", "Alice"),
      ]),
    );
    expect(chain.map((l) => [l.card, l.inCombat])).toEqual([
      ["Eyes of Chaos", false],
      ["Torn Signpost", true],
      ["Hidden Strength", true],
      ["Freak Drive", false],
    ]);
  });

  it("keeps a cancelled card in the chain, marked", () => {
    const chain = chainFor(
      withAction("a1", [
        announced("a1"),
        played("c1", "Aire of Elation", "Alice"),
        { type: "CardCanceled", cardId: "c1", name: "Aire of Elation" } as GameEvent,
      ]),
    );
    expect(chain).toEqual([
      { card: "Aire of Elation", seat: "Alice", mode: null, inCombat: false, canceled: true },
    ]);
  });

  it("gives each seat its own fixed colour", () => {
    const state = threeSeatGame();
    const colors = state.seats.map((s) => seatColorFor(state, s.id));
    expect(new Set(colors).size).toBe(state.seats.length);
    expect(colors[0]).toBe(SEAT_COLORS[0]);
  });
});
