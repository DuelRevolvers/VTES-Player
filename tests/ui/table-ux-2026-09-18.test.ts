/**
 * The table's 2026-09-18 pass (docs/table-ux-2026-09-18.md).
 *
 * The ones of that pass that live at the TABLE, rather than in the
 * lobby: a stage band that never changes size, the running vote tally in
 * it, and turn 1 being announced in the log like every other turn. (§§1–2,
 * the deck picker's folds and the bot's die, are markup inside `Shell` and
 * are covered by the build. §3's allocation dialog is now the selection
 * panel: `selection-panel.test.ts`.)
 *
 * `render()` is a pure function of (state, decision), so all of it is
 * asserted on the markup without a DOM.
 */

import { describe, expect, it } from "vitest";
import registry from "../../src/cards/registry.json";
import type { CardRegistry } from "../../src/cards/types.ts";
import type { DecisionPoint } from "../../src/engine/index.ts";
import type { DeckList } from "../../src/ui/decks.ts";
import { buildGame, MIN_CRYPT, MIN_LIBRARY } from "../../src/ui/decks.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { stageWindowKey } from "../../src/ui/stagewindow.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

function screen(state: unknown, over: Partial<RenderInput> = {}): string {
  return render({
    state: state as RenderInput["state"],
    dp: null as DecisionPoint | null,
    eventFilter: "",
    canUndo: false,
    canRewind: true,
    omniscient: true,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
    helpOpen: false,
    helpOpenSections: [],
    helpQuery: "",
    autoPass: {},
    aiSeats: {},
    thinking: false,
    waitingFor: null,
    notices: [],
    finished: null,
    aiDelayMs: 0,
    cardTextPx: 15,
    seatFaces: {},
    localSeat: "Alice",
    ashOpen: null,
    canLeave: false,
    canChat: false,
    canModerate: false,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
    ...over,
  });
}

/** The top bar's visible facts. */
const facts = (html: string): string => /<span class="facts">([^<]*)<\/span>/.exec(html)?.[1] ?? "";

describe("the top bar: one height in every state", () => {
  it("is drawn with nothing on the stack at all", () => {
    // THE POINT OF THE WHOLE CHANGE. The strips used to be absent when
    // there was nothing to say, so the table jumped a hundred pixels
    // every time a card was played and back when it resolved.
    const state = threeSeatGame();
    state.frames = state.frames.filter((f) => f.kind === "turn");
    const html = screen(state);
    expect(html).toContain(`class="nowbar"`);
    expect(html).toContain("No cards played yet");
    // …and nothing pretending to be a card or a combat inside it.
    expect(html).not.toContain(`class="pcard`);
    expect(html).not.toContain("Combat:");
  });

  it("puts the card being played inside the same bar, not above it", () => {
    const state = threeSeatGame();
    state.frames.push({
      kind: "cardPlay",
      seat: "Alice",
      minion: null,
      card: { id: "c1", name: "Govern the Unaligned" },
      mode: null,
      params: {},
    } as never);
    const html = screen(state);
    const barAt = html.indexOf(`class="nowbar"`);
    const playAt = html.indexOf(`class="pcard`);
    expect(barAt).toBeGreaterThanOrEqual(0);
    expect(playAt).toBeGreaterThan(barAt);
    expect(playAt).toBeLessThan(html.indexOf(`id="playback"`));
    // The idle filler is gone the moment there is something to show.
    expect(html).not.toContain("No cards played yet");
  });
});

describe("the running vote tally", () => {
  const withReferendum = (
    votes: Array<{ seat: string; source: string; count: number; inFavor: boolean }>,
  ): ReturnType<typeof threeSeatGame> => {
    const state = threeSeatGame();
    state.frames.push({
      kind: "referendum",
      actionId: "a1",
      caller: "Alice",
      cardName: "Kine Resources Contested",
      variant: "political",
      bloodHuntTarget: null,
      callingMinion: null,
      voteGrants: {},
      step: "polling",
      terms: {},
      votes,
      usedSources: [],
      cycle: { seats: [], index: 0, passes: 0 } as never,
    } as never);
    return state;
  };
  /** The top bar says the totals only while the vote window is minimized. */
  const minimized = (state: ReturnType<typeof threeSeatGame>): string =>
    screen(state, { stageWindowMin: stageWindowKey(state) });

  it("shows both totals and which way the referendum is going", () => {
    const html = minimized(
      withReferendum([
        { seat: "Alice", source: "m1", count: 3, inFavor: true },
        { seat: "Bob", source: "m2", count: 1, inFavor: false },
      ]),
    );
    expect(html).toContain("referendum: Kine Resources Contested");
    // "More for than against passes; ties fail" (p. 28) — the same test
    // the engine's tally makes.
    expect(facts(html)).toContain("3 for, 1 against · Would pass");
  });

  it("calls a TIE a failure, which is the rule and not a rounding", () => {
    const html = minimized(
      withReferendum([
        { seat: "Alice", source: "m1", count: 2, inFavor: true },
        { seat: "Bob", source: "m2", count: 2, inFavor: false },
      ]),
    );
    expect(facts(html)).toContain("2 for, 2 against · Would fail");
  });

  it("lists every seat's votes in the tooltip, those with none included", () => {
    const html = screen(
      withReferendum([{ seat: "Bob", source: "m2", count: 2, inFavor: false }]),
    );
    // Every standing seat has a line — a seat with nothing cast is a fact
    // about the vote, not an omission. Alice is this client's own seat.
    expect(html).toContain("You: 0 for, 0 against");
    expect(html).toContain("Bob: 0 for, 2 against");
  });

  it("is absent when no referendum is on the stack", () => {
    // The negative space: a bar that drew itself out of an empty tally
    // would read as "0 for, 0 against" through every turn of the game.
    const state = threeSeatGame();
    state.frames = state.frames.filter((f) => f.kind === "turn");
    expect(screen(state)).not.toContain(" against");
  });
});

describe("turn 1 in the game log", () => {
  const reg = registry as unknown as CardRegistry;
  const cryptIds = Object.values(reg.entries)
    .filter((e) => e.card.kind === "crypt" && e.supported)
    .map((e) => e.card.id)
    .sort((a, b) => a - b);
  const libraryNames = Object.values(reg.entries)
    .filter((e) => e.card.kind === "library" && e.supported)
    .map((e) => e.card.name)
    .sort();
  const deckFor = (seat: string, offset: number): DeckList => ({
    kind: "deck",
    seat,
    crypt: Array.from({ length: MIN_CRYPT }, (_, i) => ({
      id: cryptIds[(offset * 13 + i) % cryptIds.length]!,
    })),
    library: Array.from(
      { length: MIN_LIBRARY },
      (_, i) => libraryNames[(offset * 71 + i) % libraryNames.length]!,
    ),
  });

  it("is in the log of a freshly dealt game, before anything has happened", () => {
    // The first turn frame is BUILT by `initialState` rather than rotated
    // into, so nothing ever emitted its TurnBegan and the log opened
    // mid-turn without saying whose.
    const state = buildGame({
      decks: ["Alice", "Bob", "Carol"].map((s, i) => deckFor(s, i)),
      seed: 12345,
      maxTurns: 60,
    });
    const first = state.eventLog[0];
    expect(first?.type).toBe("TurnBegan");
    // …and it names the seat that actually has the turn, which after
    // `randomSeating` and the first-Methuselah roll is not seat 0 of the
    // deck list.
    const tf = state.frames.find((f) => f.kind === "turn");
    expect(first).toEqual({
      type: "TurnBegan",
      seat: tf && tf.kind === "turn" ? tf.seat : "",
      turnNumber: 1,
    });
  });

  it("is narrated the way every other turn is", () => {
    const line = narrate(
      { type: "TurnBegan", seat: "Alice", turnNumber: 1 },
      threeSeatGame(),
    );
    expect(line?.text).toBe("— Alice's turn 1 —");
    expect(line?.weight).toBe("major");
  });
});
