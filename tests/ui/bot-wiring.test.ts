/**
 * Where the bot settings reach a table: the Save button, a new game, a
 * loaded save, a reload, the "AI" box, and the reason line for a contest.
 */

import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import { SearchAgent } from "../../src/ai/search.ts";
import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import { VtesEngine } from "../../src/engine/engine.ts";
import {
  attachNewBots,
  attachSavedBots,
  botAgentFor,
  difficultyOf,
  handSeat,
  playstyleOf,
  seatsToHandOver,
  type RememberedBots,
} from "../../src/ui/botagent.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { toSave } from "../../src/ui/history.ts";
import type { DeckSource, TableConfig } from "../../src/ui/newgame.ts";
import { botRowChoices, DEFAULT_SETTINGS } from "../../src/ui/settings.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const SEATS = config.decks.map((d) => d.seat);
const [HUMAN, ONE, TWO] = SEATS as [string, string, string];
const TOREADOR: DeckSource = { kind: "precon", set: "Fifth Edition", name: "Toreador" };

/** What a seat's agent is, or null for a person. */
const kind = (t: LocalTransport, seat: string): [string | null, string | null] | null => {
  const agent = t.agentAt(seat);
  return agent ? [playstyleOf(agent), difficultyOf(agent)] : null;
};

describe("Save names", () => {
  it("stores both dropdowns of the rows", () => {
    const rows: Record<string, string[]> = {
      ".botstyle": ["turtle", "default"],
      ".botdifficulty": ["hard", "normal"],
    };
    expect(botRowChoices((selector) => rows[selector] ?? [])).toEqual({
      botPlaystyles: ["turtle", "default"],
      botDifficulties: ["hard", "normal"],
    });
  });
});

describe("a new table", () => {
  it("builds each bot from its row, in order", () => {
    const table = {
      seats: [
        { name: HUMAN, kind: "you", deck: null },
        { name: ONE, kind: "ai", deck: TOREADOR },
        { name: TWO, kind: "ai", deck: TOREADOR },
      ],
    } as unknown as TableConfig;
    const t = new LocalTransport({ setup });
    attachNewBots(t, table, {
      ...DEFAULT_SETTINGS,
      botPlaystyles: ["default", "turtle"],
      botDifficulties: ["normal", "hard"],
    });
    expect(kind(t, HUMAN)).toBeNull();
    expect(kind(t, ONE)).toEqual(["politician", "normal"]);
    expect(kind(t, TWO)).toEqual(["turtle", "hard"]);
    expect(t.agentAt(TWO)).toBeInstanceOf(SearchAgent);
  });
});

describe("a loaded save", () => {
  it("seats the save's bots and nobody else", () => {
    const save = toSave(setup, [], [ONE], { [ONE]: "bruiser" }, { [ONE]: "hard" });
    const t = new LocalTransport({ setup });
    // Left over from the game before the load.
    t.setAgent(TWO, botAgentFor(TWO));
    attachSavedBots(t, save, save.botSeats!);
    expect(kind(t, ONE)).toEqual(["bruiser", "hard"]);
    expect(kind(t, TWO)).toBeNull();
    expect(kind(t, HUMAN)).toBeNull();
  });
});

describe("a reload", () => {
  it("hands over only the ticked seats that have no bot", () => {
    expect(seatsToHandOver({ Ann: true, Bea: true, Cato: false }, { Ann: true })).toEqual(["Bea"]);
  });
});

describe("the AI box", () => {
  it("gives a seat back the bot it had", () => {
    const t = new LocalTransport({ setup });
    const remembered: RememberedBots = new Map();
    t.setAgent(ONE, botAgentFor(ONE, { playstyle: "turtle", difficulty: "hard" }));
    handSeat(t, remembered, ONE, false, TOREADOR);
    expect(t.agentAt(ONE)).toBeNull();
    // Unticking an empty seat must not forget it.
    handSeat(t, remembered, ONE, false, TOREADOR);
    handSeat(t, remembered, ONE, true, TOREADOR);
    expect(kind(t, ONE)).toEqual(["turtle", "hard"]);
  });

  it("makes a seat that was never a bot Normal, with its deck's style", () => {
    const t = new LocalTransport({ setup });
    handSeat(t, new Map(), ONE, true, TOREADOR);
    expect(kind(t, ONE)).toEqual(["politician", "normal"]);
  });
});

// The call sites need a DOM, so these read the source.
describe("the screens use those functions", () => {
  it("in the shell and at the table", async () => {
    const shell = await readFile("src/ui/shell.ts", "utf-8");
    const loop = await readFile("src/ui/loop.ts", "utf-8");
    expect(shell).toMatch(/botRowChoices\(\(selector\) =>/);
    const menu = await readFile("src/ui/menuview.ts", "utf-8");
    expect(menu).toContain('<select class="botstyle"');
    expect(menu).toContain('<select class="botdifficulty"');
    expect(shell).toContain("attachNewBots(transport, this.table, loadSettings());");
    expect(shell).toContain("attachSavedBots(transport, game, bots.seats);");
    expect(loop).toContain("attachSavedBots(this.transport, save, save.botSeats);");
    expect(loop).toContain("seatsToHandOver(this.settings.aiSeats, this.transport.agentSeats)");
    expect(loop).toContain("handSeat(t, this.handedBack, seat, on, this.table.deckOf?.(seat) ?? null);");
  });
});

/** Alice and Bob contest a card, and Alice's search bot settles hers. It
 *  plays on the hand-set weights, which have a reason for a contest. */
function contest(pool: number): LocalTransport {
  const state = threeSeatGame();
  const library = (id: string) => ({
    card: { id, name: "Elder Library" },
    locked: false,
    usedThisPhase: false,
    statics: {},
    tags: [],
  });
  state.seats[0]!.permanents.push(library("a1"));
  state.seats[1]!.permanents.push(library("b1"));
  state.seats[0]!.pool = pool;
  Object.assign(state.frames[0]!, {
    phase: "unlock",
    unlockDone: false,
    edgeDone: false,
    unlockAbilitiesDone: false,
  });
  const t = new LocalTransport({ setup, explainBots: true });
  const registry = buildHandlerRegistry();
  (t as unknown as { engine: VtesEngine }).engine = new VtesEngine(state, registry);
  t.setAgent("Alice", new SearchAgent({ registry, seed: 3, weights: { fitted: 0 } }));
  return t;
}

describe("the reason for a contest", () => {
  it.each([
    [10, "ContestPaid", /^Alice: Pays to keep/],
    [1, "ContestYielded", /^Alice: Yields the contested card/],
  ] as const)("is posted right after its own event (pool %i)", (pool, type, text) => {
    const t = contest(pool);
    const notice = t.notices().find((n) => text.test(n.text));
    expect(notice, JSON.stringify(t.notices())).toBeDefined();
    const event = t.view().eventLog[notice!.afterEvent - 1]!;
    expect(event.type).toBe(type);
    expect(event).toMatchObject({ seat: "Alice" });
  });

  it.each(["ContestPaid", "ContestYielded"])("skips another seat's %s", (type) => {
    const t = new LocalTransport({ setup, explainBots: true });
    const inner = t as unknown as {
      engine: VtesEngine;
      postReason(seat: string, why: string, from: number): void;
    };
    const log = inner.engine.state.eventLog;
    const from = log.length;
    log.push({ type, seat: ONE } as never, { type, seat: HUMAN } as never);
    inner.postReason(HUMAN, "Because.", from);
    expect(t.notices().map((n) => n.afterEvent)).toEqual([from + 2]);
  });
});
