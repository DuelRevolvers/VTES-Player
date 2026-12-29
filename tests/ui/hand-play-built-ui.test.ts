/**
 * What a player sees of "Play cards by hand" for built cards
 * (docs/hand-play-built-cards-design.md §8 and §9, steps 7 and 8). The
 * switch itself is in `hand-play-switch.test.ts`.
 */
import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { playedByHand } from "../../src/engine/index.ts";
import { waitFor, askFor } from "../../src/ui/bars.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { dropChoice } from "../../src/ui/dropchoice.ts";
import { handPlaysIn } from "../../src/ui/handcounts.ts";
import { handMenu, handMenuMarkup } from "../../src/ui/handmenu.ts";
import { hintsFor } from "../../src/ui/hint.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { switchedPass } from "../../src/ui/passswitches.ts";
import { playRowFor } from "../../src/ui/playrow.ts";
import { judgeHandNotes, playsByCard, render, type RenderInput } from "../../src/ui/render.ts";
import { RULE_SECTIONS } from "../../src/ui/rules.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { byHandOf, engineOf, tableFor } from "../cards/by-hand-fixture.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

function screen(state: GameState, dp: DecisionPoint | null, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp,
    eventFilter: "",
    canUndo: false,
    canRewind: false,
    omniscient: false,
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

const NAME = "Govern the Unaligned";
const built = (level: "basic" | "superior", card = "X"): LegalOption => ({
  id: `play:${NAME}:${level}:A1:${card}`,
  kind: "playCard",
  label: `${NAME} (${level}) — A1`,
  card,
  name: NAME,
  minion: "A1",
  mode: level,
  params: {},
});
const hand = (level: "basic" | "superior", target?: string, card = "X"): LegalOption => ({
  id: `play:${NAME}:${level}:A1:${target ?? "-"}:${card}:hand`,
  kind: "playCard",
  label: `${NAME} (${level} hand) — A1`,
  card,
  name: NAME,
  minion: "A1",
  mode: level,
  params: { ...(target ? { target } : {}), variant: "hand", byHand: "1" },
});
const pass = { id: "pass", kind: "pass", label: "pass" } as LegalOption;

function table(on = true): GameState {
  const state = threeSeatGame();
  state.seats[0]!.hand = [{ id: "X", name: NAME }];
  if (on) state.handPlayBuilt = { on };
  return state;
}
const decision = (options: LegalOption[], more: Partial<DecisionPoint> = {}): DecisionPoint => ({
  seq: 1,
  seat: "Alice",
  window: "turn.master",
  options,
  ...more,
});
const nameOf = (): string => NAME;
const slot = (html: string): string => html.slice(html.indexOf(`class="handslot`), html.indexOf(`data-hand-index="0"`));
const barIds = (html: string): string[] => [...html.matchAll(/data-opt="([^"]*)"/g)].map((m) => m[1]!);

const BUILT = [built("basic"), built("superior"), pass];
const BOTH = [...BUILT, hand("basic"), hand("superior")];
const ONLY = [pass, hand("basic"), hand("superior")];

describe("the card menu", () => {
  const open = (options: LegalOption[], narrow: Record<string, string> = {}): string =>
    screen(table(), decision(options), { selectedCard: "X", playNarrow: narrow });

  it("lists the built plays as before, and one Play by hand button last", () => {
    const html = open(BOTH);
    expect(barIds(html).filter((id) => id !== "pass")).toEqual([built("basic").id, built("superior").id]);
    expect(html.match(/data-byhand/g)).toHaveLength(1);
    expect(html.indexOf("data-byhand")).toBeGreaterThan(html.lastIndexOf(`data-opt="${built("superior").id}"`));
    // Apart from that button, the menu is the one without by-hand options.
    expect(html.replace(/<button class="opt byhandopen"[^]*?<\/button>/, "")).toBe(open(BUILT));
  });

  it("shows one extra button however many by-hand targets there are", () => {
    const many = [...BUILT, ...Array.from({ length: 10 }, (_, i) => hand("superior", `t${i}`))];
    expect(open(many).match(/data-byhand/g)).toHaveLength(1);
    expect(open(many)).not.toContain(":hand");
  });

  it("opens the group with level, minion, and target, and a way back", () => {
    const html = open([...BOTH, hand("basic", "B1")], { byHand: "1" });
    expect(barIds(html).filter((id) => id !== "pass")).toEqual([hand("basic").id, hand("superior").id, hand("basic", "B1").id]);
    expect(html).toContain("Play by hand</span>");
    expect(html).toContain("← Back");
    expect(html).toContain("data-narrow-reset");
    const menu = html.slice(html.indexOf(`class="playmenu`), html.indexOf("data-hand-index") + 4000);
    expect(menu).toContain("Superior");
    expect(menu).not.toContain("byHand 1");
    expect(menu).not.toContain("— hand");
  });

  it("steps through a long by-hand group inside the group", () => {
    const many = [...BUILT, ...Array.from({ length: 10 }, (_, i) => hand("superior", `t${i}`))];
    const html = open(many, { byHand: "1" });
    expect(html).toContain('data-narrow="target=t9"');
    expect(html).not.toContain(built("basic").id);
  });

  it("from a real table: both versions, by the engine's own options", () => {
    const engine = engineOf(tableFor(NAME, "Alice"));
    const dp = engine.decision()!;
    expect(byHandOf(dp).length).toBeGreaterThan(0);
    const html = screen(engine.state, dp, { selectedCard: "X" });
    for (const o of byHandOf(dp)) expect(html).not.toContain(`data-opt="${o.id}"`);
    expect(html).toContain("data-byhand");
    const group = screen(engine.state, dp, { selectedCard: "X", playNarrow: { byHand: "1" } });
    expect(group).not.toContain("byHand 1");
  });
});

describe("a card with only by-hand options", () => {
  const why = { X: { code: "cost" as const } };

  it("doesn't glow, has a hand mark, and isn't counted", () => {
    const html = screen(table(), decision(ONLY, { unplayable: why }));
    expect(slot(html)).toContain('class="handslot unplayable');
    expect(slot(html)).not.toContain("selected");
    expect(html).toContain('class="handmark"');
    expect(html).not.toContain('class="playdot"');
    expect(html).not.toContain("lit card");
    expect(html).not.toContain("Play from your hand");
  });

  it("says why the built card can't be played, and offers the group", () => {
    const html = screen(table(), decision(ONLY, { unplayable: why }), { selectedCard: "X" });
    expect(html).toContain('<div class="pcant" role="status">');
    expect(html).toContain("data-byhand");
    expect(html).not.toContain('class="refusalnote"');
    expect(barIds(html)).toEqual(["pass"]);
  });

  it("isn't in the row of playable cards, and a lit card's row count is unchanged", () => {
    const combat = (options: LegalOption[]) => decision(options, { window: "combat.range" });
    expect(playRowFor(combat(ONLY), playsByCard(combat(ONLY)), nameOf)).toEqual([]);
    expect(playRowFor(combat(BOTH), playsByCard(combat(BOTH)), nameOf)).toEqual(
      playRowFor(combat(BUILT), playsByCard(combat(BUILT)), nameOf),
    );
  });

  it("is told to the Judge as a card you can't play now", () => {
    const notes = judgeHandNotes({
      state: table(),
      dp: decision(ONLY, { unplayable: why }),
      localSeat: "Alice",
      thinking: false,
      waitingFor: null,
    });
    expect(notes.get(NAME)).toMatch(/you can't play it now/);
  });
});

describe("a card with built plays looks the same", () => {
  it("in the glow, the count, the bar, and the keys, switch off and on", () => {
    const off = screen(table(false), decision(BUILT));
    const on = screen(table(), decision(BOTH));
    expect(slot(on)).toBe(slot(off));
    expect(barIds(on)).toEqual(barIds(off));
    expect(on).toContain('title="2 legal play(s)">2</span>');
    expect(on).not.toContain('class="handmark"');
    // Only the header's sign differs.
    expect(on.replace(/<span class="tablekind handon"[^]*?<\/span>/, "").replace(/\s+/g, " ")).toBe(off.replace(/\s+/g, " "));
  });

  it("in the bar's question", () => {
    const state = table();
    expect(askFor(state, decision([pass, hand("basic")]))).toEqual(
      askFor(state, decision([pass, { id: "x", kind: "gainEdgePool", label: "x" } as unknown as LegalOption])),
    );
    expect(waitFor(state, "Bob", "Alice")).toBeDefined();
  });
});

describe("drag and drop", () => {
  const bled = hand("superior", "Bob");

  it("plays a lone built play directly, whatever by-hand options there are", () => {
    const one = built("superior");
    for (const target of ["A1", "Bob", "nowhere"]) {
      expect(dropChoice([one, hand("basic"), bled], target, true)).toEqual(dropChoice([one], target, true));
    }
    expect(dropChoice([one, bled], "Bob", false)).toEqual({ submit: one.id });
  });

  it("gives several built plays the same answer with by-hand options beside them", () => {
    const two = [built("basic"), built("superior")];
    expect(dropChoice([...two, bled], "A1", true)).toEqual(dropChoice(two, "A1", true));
  });

  it("opens the menu when the only options are by hand, and never submits", () => {
    expect(dropChoice([hand("basic")], "A1", true)).toEqual({ menu: {} });
    expect(dropChoice([hand("basic"), bled], "Bob", false)).toEqual({ menu: {} });
    expect(dropChoice([hand("basic"), hand("superior")], "zz", false)).toBeNull();
  });
});

describe("hints and auto-pass", () => {
  it("never suggests or counts a by-hand play", () => {
    const state = table();
    const off = hintsFor(state, decision(BUILT), "balanced");
    expect(hintsFor(state, decision(BOTH), "balanced")).toEqual(off);
    expect(hintsFor(state, decision([hand("basic")]), "balanced")).toEqual([]);
  });

  it("stops auto-pass for a by-hand option, unless the card is ticked", () => {
    const t = new LocalTransport({ setup, autoPass: {} });
    const state = table();
    const dp = decision([pass, hand("basic")], { window: "action.effects" });
    const ask = (d: DecisionPoint): LegalOption | null =>
      (t as unknown as { autoPassOption(d: DecisionPoint, s: GameState): LegalOption | null }).autoPassOption(d, state);
    t.setAutoPass(dp.seat, true);
    expect(ask(decision([pass], { window: "action.effects" }))).toEqual(pass);
    expect(ask(dp)).toBeNull();
    const sw = { undirected: true, onlyBlockers: null, skipCards: [] as string[], endPhase: false };
    expect(switchedPass(dp, state, sw)).toBeNull();
    expect(switchedPass(dp, state, { ...sw, skipCards: ["X"] })).toEqual(pass);
    t.close();
  });
});

describe("Settings and the header", () => {
  const box = (html: string): string => /<input type="checkbox" id="handplay-built"[^>]*>/.exec(html)![0];
  const settings = (state: GameState, over: Partial<RenderInput> = {}): string =>
    screen(state, decision([pass]), { settingsOpen: true, handPlaySwitch: true, ...over });

  it("lets the host use the switch, with the approved words", () => {
    const html = settings(table(false));
    expect(box(html)).not.toMatch(/checked|disabled/);
    expect(html.replace(/\s+/g, " ")).toContain(
      "Adds Play by hand to each card you can play. You apply the effect yourself. The whole table sees each use.",
    );
    expect(box(settings(table()))).toContain("checked");
  });

  it("shows a guest the state, disabled, with the reason", () => {
    const html = settings(table(), { handPlaySwitch: false });
    expect(box(html)).toMatch(/checked[^]*disabled/);
    expect(html).toContain("The host controls this.");
  });

  it("is off limits once no game is in play", () => {
    const html = screen(table(false), null, { settingsOpen: true, handPlaySwitch: true });
    expect(box(html)).toContain("disabled");
    expect(html).toContain("The game is over.");
  });

  it("follows the game, off in every new one", async () => {
    const t = new LocalTransport({ setup, omniscient: true });
    expect(box(settings(t.view()))).not.toContain("checked");
    t.setHandPlay(true);
    expect(box(settings(t.view()))).toContain("checked");
    await t.history.restart();
    expect(box(settings(t.view()))).not.toContain("checked");
    t.close();
  });

  it("puts a sign in the header for every seat while it's on", () => {
    for (const localSeat of ["Alice", "Bob", null]) {
      expect(screen(table(), decision([pass]), { localSeat })).toContain("handon");
    }
    expect(screen(table(false), decision([pass]))).not.toContain("handon");
    const after = table();
    after.handPlayBuilt = { on: false };
    expect(screen(after, decision([pass]))).not.toContain("handon");
  });
});

describe("the hand window", () => {
  const done = { id: "choice:Coma:X:hand:done", kind: "answerChoice", label: "Coma by hand: done", params: { tool: "done" } };
  const markup = (cantDo: string | undefined): string => {
    const state = table();
    state.frames.push({ kind: "choice", params: cantDo === undefined ? {} : { cantDo } } as never);
    const menu = handMenu({ seat: "Alice", options: [done as unknown as LegalOption] }, state)!;
    const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return handMenuMarkup(menu, null, state, { esc, cardImage: () => "" });
  };

  it("names what the tools can't do, escaped, with line breaks kept", () => {
    const html = markup("First <b> line.\nSecond line.");
    expect(html).toContain("First &lt;b> line.\nSecond line.");
    expect(html.indexOf("hmcant")).toBeGreaterThan(html.indexOf("hmtitle"));
  });

  it("shows nothing without it", () => {
    expect(markup(undefined)).not.toContain("hmcant");
    expect(markup("")).not.toContain("hmcant");
  });
});

describe("the log and the counts", () => {
  it("says a card was played by hand", () => {
    const engine = engineOf(tableFor(NAME, "Alice"));
    engine.decision();
    engine.choose(byHandOf(engine.decision())[0]!.id);
    const ev = engine.state.eventLog.find((e) => e.type === "CardPlayed")!;
    expect(narrate(ev, engine.state)!.text).toMatch(/plays Govern the Unaligned( \(superior\))? by hand\./);
    expect(playedByHand({ byHand: "1" })).toBe(true);
  });

  it("leaves built cards out of the unbuilt play counts", () => {
    const state = table();
    state.handPlay = { cards: { u: { name: "Unbuilt" } } } as never;
    state.eventLog.push({ type: "CardPlayed", cardId: "X", name: NAME, seat: "Alice", minion: null, mode: null, byHand: true });
    expect(handPlaysIn(state, "Alice")).toEqual({});
  });
});

describe("How to Play", () => {
  it("has a short section on the switch, in plain words", () => {
    const s = RULE_SECTIONS.find((r) => r.id === "byhand")!;
    expect(s.body).toMatch(/Play by hand/);
    expect(s.body).not.toMatch(/please|simply|!/i);
  });
});
