/**
 * Bots' reasons in the game log (docs/meialua-ideas-design.md §7.1): the
 * transport posts them, the setting governs them, and the game doesn't
 * know they exist. What a reason may SAY is tests/ai/bot-reasons.test.ts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { Agent, GameEvent } from "../../src/engine/index.ts";
import { PassAgent } from "../../src/engine/index.ts";
import { botAgentFor } from "../../src/ui/botagent.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { GameLog, MemorySink } from "../../src/ui/gamelog.ts";
import { loadSettings, DEFAULT_SETTINGS } from "../../src/ui/settings.ts";
import { explainBotsSwitch } from "../../src/ui/menuview.ts";
import { RULE_SECTIONS } from "../../src/ui/rules.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };
const SEATS = config.decks.map((d) => d.seat);
const HUMAN = SEATS[0]!;

/** The bots a player meets, in every seat but `people`. */
const bots = (people: string[] = []): Record<string, Agent> =>
  Object.fromEntries(SEATS.filter((s) => !people.includes(s)).map((s) => [s, botAgentFor(s)]));

type Opts = Partial<ConstructorParameters<typeof LocalTransport>[0]>;
const allBots = (opts: Opts = {}): LocalTransport =>
  new LocalTransport({ setup, agents: bots(), explainBots: true, ...opts });

/** One person among bots, who only ever passes. */
async function playAlong(t: LocalTransport, stop: () => boolean = () => false): Promise<void> {
  for (let i = 0; i < 3000 && !stop(); i++) {
    const dp = t.decision();
    if (!dp) return;
    const pick = dp.options.find((o) => o.kind === "pass" || o.kind === "endMinionPhase") ?? dp.options[0]!;
    await t.choose(pick.id);
  }
}

const REASON = /^(.+?): (Bleeds|Tries to block|Votes|Sets the terms)\b/;

describe("posting", () => {
  it("each line is the seat's own, right after the public event it explains", () => {
    const t = allBots();
    const events = t.view().eventLog;
    const lines = t.notices();
    expect(lines.length).toBeGreaterThan(3);
    const made: Record<string, GameEvent["type"]> = {
      Bleeds: "ActionAnnounced",
      "Tries to block": "BlockDeclared",
      Votes: "VoteCast",
      "Sets the terms": "TermsChosen",
    };
    for (const n of lines) {
      const m = REASON.exec(n.text)!;
      expect(m, n.text).not.toBeNull();
      const ev = events[n.afterEvent - 1]!;
      expect(ev.type, n.text).toBe(made[m[2]!]);
      if ("seat" in ev) expect(ev.seat).toBe(m[1]);
    }
  });

  it("reads at under a line a turn, and says each line once", () => {
    const t = allBots();
    const lines = t.notices().map((n) => n.text);
    const turns = t.view().eventLog.filter((e) => e.type === "TurnBegan").length;
    expect(turns).toBeGreaterThan(5);
    expect(lines.length).toBeLessThanOrEqual(turns);
    expect(new Set(lines).size).toBe(lines.length);
  });

  it("writes the log file in order: the move, then the reason for it", () => {
    const sink = new MemorySink("t.log");
    const t = new LocalTransport({ setup, agents: bots(), explainBots: true, log: new GameLog(sink, setup) });
    const first = t.notices().find((n) => REASON.exec(n.text)![2] === "Bleeds")!;
    expect(first, "a bleed with a reason").toBeDefined();
    const rows = sink.text.split("\n");
    const at = rows.findIndex((r) => r.includes(first.text));
    expect(at, "in the file").toBeGreaterThan(0);
    expect(rows.slice(0, at).filter((r) => r.trim()).at(-1)).toMatch(/bleed/i);
  });

  it("nothing for an agent that doesn't explain, and nothing for a person", async () => {
    const quiet = new LocalTransport({
      setup,
      agents: Object.fromEntries(SEATS.map((s) => [s, new PassAgent()])),
      explainBots: true,
    });
    expect(quiet.view().eventLog.length).toBeGreaterThan(20);
    expect(quiet.notices()).toEqual([]);

    const t = allBots({ agents: bots([HUMAN]) });
    await playAlong(t);
    expect(t.notices().length).toBeGreaterThan(0);
    for (const n of t.notices()) expect(n.text.startsWith(`${HUMAN}:`)).toBe(false);
  });

  it("holds the line back when the choice made no public event", () => {
    // A bot that claims a reason for everything it does, passes and card
    // plays included. Only choices the table can see are answered.
    const chatty = Object.fromEntries(
      Object.entries(bots()).map(([seat, a]) => {
        let n = 0;
        const agent: Agent = { decide: (...x) => a.decide(...x), explain: () => `Bleeds ${n++}` };
        return [seat, agent];
      }),
    );
    const t = allBots({ agents: chatty });
    const events = t.view().eventLog;
    const { commands } = t.history!.snapshot();
    expect(t.notices().length).toBeGreaterThan(0);
    expect(t.notices().length).toBeLessThan(commands.length);
    for (const n of t.notices()) {
      expect(["ActionAnnounced", "BlockDeclared", "VoteCast", "TermsChosen"]).toContain(
        events[n.afterEvent - 1]!.type,
      );
    }
  });
});

describe("the game doesn't know", () => {
  it("plays the same commands with the lines on and off", () => {
    const on = allBots();
    const off = allBots({ explainBots: false });
    expect(on.notices().length).toBeGreaterThan(0);
    expect(off.notices()).toEqual([]);
    expect(on.view().commandLog.length).toBeGreaterThan(100);
    expect(on.view().commandLog).toEqual(off.view().commandLog);
    expect(on.view()).toEqual(off.view());
  });

  it("a save holds no reasons, and replays to the same game", async () => {
    const t = allBots({ agents: bots([HUMAN]) });
    await playAlong(t, () => t.notices().length >= 2 && t.decision() !== null);
    expect(t.notices().length).toBeGreaterThanOrEqual(2);
    const save = t.history!.snapshot();
    for (const n of t.notices()) expect(JSON.stringify(save)).not.toContain(JSON.stringify(n.text).slice(1, -1));
    const before = structuredClone(t.view());

    const back = new LocalTransport({ setup, agents: bots([HUMAN]), explainBots: true });
    await back.history!.load(save);
    expect(back.view()).toEqual(before);
    // The lines about the game it was showing before are gone too.
    expect(back.notices()).toEqual([]);
  });

  it("undo takes back the reasons for moves that no longer happened", async () => {
    const t = allBots({ agents: bots([HUMAN]) });
    await playAlong(t, () => t.notices().length >= 3);
    const had = t.notices().length;
    expect(had).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < 400 && t.notices().length >= had && t.history!.canUndo(); i++) {
      await t.history!.undo();
    }
    expect(t.notices().length).toBeLessThan(had);
    const events = t.view().eventLog;
    for (const n of t.notices()) {
      expect(n.afterEvent).toBeLessThanOrEqual(events.length);
      expect(["ActionAnnounced", "BlockDeclared", "VoteCast", "TermsChosen"]).toContain(
        events[n.afterEvent - 1]!.type,
      );
    }
  });
});

describe("the switch", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is on by default, and in a settings blob from before it existed", () => {
    expect(DEFAULT_SETTINGS.explainBots).toBe(true);
    expect(loadSettings().explainBots).toBe(true);
    store.set("vtes-ui-settings", JSON.stringify({ aiDelayMs: 300, botNames: ["Bea"] }));
    expect(loadSettings().botNames).toEqual(["Bea"]);
    expect(loadSettings().explainBots).toBe(true);
  });

  it("stays off once stored off, and only a stored `false` is off", () => {
    store.set("vtes-ui-settings", JSON.stringify({ explainBots: false }));
    expect(loadSettings().explainBots).toBe(false);
    store.set("vtes-ui-settings", JSON.stringify({ explainBots: "nonsense" }));
    expect(loadSettings().explainBots).toBe(true);
  });

  it("draws as a labelled box that says what it does", () => {
    expect(explainBotsSwitch(true)).toMatch(/id="explain-bots" checked/);
    expect(explainBotsSwitch(false)).not.toContain("checked");
    expect(explainBotsSwitch(true)).toContain("Bots explain some moves");
    // Every new switch is in How to play too (§0 of the design doc).
    expect(RULE_SECTIONS.map((s) => s.body).join("")).toMatch(/Bots\s+explain some moves/);
  });

  it("turned off mid-game, it stops new lines and keeps the old", async () => {
    const t = allBots({ agents: bots([HUMAN]) });
    await playAlong(t, () => t.notices().length >= 1);
    const had = t.notices();
    expect(had.length).toBeGreaterThan(0);
    t.setExplainBots(false);
    await playAlong(t);
    expect(t.decision()).toBeNull();
    expect(t.notices()).toEqual(had);
  });
});
