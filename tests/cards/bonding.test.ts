/**
 * Bonding (100236), action modifier: "Only usable during a bleed action.
 * [dom] +1 bleed (limited). [DOM] +1 stealth and +1 bleed (limited)."
 * "[DOM] Cannot be used if you do not need the stealth at the time you play
 * it." [TOM 19951109]; stealth is needed only while a block is attempted by
 * a minion with enough intercept (p. 26); one limited increase per action
 * (p. 10).
 *
 * The owner reported that superior couldn't be played. These drive real
 * commands through every case where it should be offered, up to the screen,
 * and every case where it shouldn't. Alice acts; her prey is Bob.
 */

import { describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DecisionPoint, DisciplineLevel, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, currentIntercept, currentStealth, disciplinesOf } from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import { playsByCard, render } from "../../src/ui/render.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const BASIC = "play:Bonding:basic:V1";
const SUPERIOR = "play:Bonding:superior:V1";

type Discs = Record<string, DisciplineLevel>;

function game(o: {
  v1?: Discs;
  alice?: string[];
  bob?: string[];
  blockers?: Discs;
  master?: boolean;
  change?: (v1: MinionState, state: GameState) => void;
}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const [alice, bob] = [state.seats[0]!, state.seats[1]!];
  const v1 = alice.minions[0]!;
  v1.disciplines = o.v1 ?? { dom: "superior" };
  v1.blood = 5;
  for (const m of bob.minions) m.disciplines = o.blockers ?? {};
  alice.hand = ["Bonding", ...(o.alice ?? [])].map((name, i) => ({ id: `a${i}`, name }));
  bob.hand = (o.bob ?? []).map((name, i) => ({ id: `b${i}`, name }));
  const tf = state.frames[0]!;
  if (o.master && tf.kind === "turn") Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
  o.change?.(v1, state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

const ids = (engine: VtesEngine): string[] => engine.decision()!.options.map((o) => o.id);
const bonding = (engine: VtesEngine): string[] =>
  ids(engine)
    .filter((id) => id.startsWith("play:Bonding:"))
    .map((id) => id.split(":")[2]!);
const top = (engine: VtesEngine): string => engine.state.frames.at(-1)!.kind;

/** Everyone passes until `stop` holds. Throws if it never does. */
function passUntil(engine: VtesEngine, stop: (dp: DecisionPoint) => boolean): void {
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision();
    if (!dp) break;
    if (stop(dp)) return;
    engine.choose("pass");
  }
  throw new Error("never reached");
}

/** Pass until `seat` is offered `prefix`, and take it. */
function take(engine: VtesEngine, seat: string, prefix: string): void {
  const has = (dp: DecisionPoint) => dp.options.find((o) => o.id.startsWith(prefix));
  passUntil(engine, (dp) => dp.seat === seat && has(dp) !== undefined);
  engine.choose(has(engine.decision()!)!.id);
}

/** Pass until `seat` is asked in an open block attempt. */
const inAttempt = (engine: VtesEngine, seat = "Alice"): void =>
  passUntil(engine, (dp) => dp.seat === seat && top(engine) === "blockAttempt");

/** `[stealth, blocker's intercept]` of the attempt now open. */
function numbers(engine: VtesEngine): [number, number] {
  const ba = engine.state.frames.at(-1)!;
  if (ba.kind !== "blockAttempt") throw new Error("no block attempt");
  return [currentStealth(engine.state, ba.actionId), currentIntercept(engine.state, ba.actionId, ba.blocker)];
}

/** Play superior now, finish the action, and check both halves landed. */
function superiorLands(engine: VtesEngine, bleed: number, failures = 1): void {
  const [stealth, intercept] = numbers(engine);
  const before = engine.state.seats[1]!.pool;
  expect(bonding(engine)).toEqual(["basic", "superior"]);
  take(engine, "Alice", SUPERIOR);
  inAttempt(engine);
  expect(numbers(engine)).toEqual([stealth + 1, intercept]);
  passUntil(engine, () => top(engine) === "turn");
  const log = engine.state.eventLog;
  expect(log.filter((e) => e.type === "BlockFailed")).toHaveLength(failures);
  expect(log.some((e) => e.type === "BlockSucceeded")).toBe(false);
  expect(engine.state.seats[1]!.pool).toBe(before - bleed);
}

describe("superior is offered, and gives +1 stealth and +1 bleed", () => {
  it("printed superior Dominate, 0 stealth against 0 intercept", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    // The acting Methuselah is asked first, before the block can succeed.
    expect(engine.decision()!.seat).toBe("Alice");
    expect(numbers(engine)).toEqual([0, 0]);
    superiorLands(engine, 2);
  });

  it("basic Dominate and the Dominate master", () => {
    const { state, engine } = game({ v1: { dom: "basic" }, alice: ["Dominate"], master: true });
    take(engine, "Alice", "play:Dominate:");
    take(engine, "Alice", "bleed:V1");
    expect(disciplinesOf(state.seats[0]!.minions[0]!)["dom"]).toBe("superior");
    take(engine, "Bob", "block:M");
    superiorLands(engine, 2);
  });

  it("Infernal Pact with Dominate chosen, on a vampire with no Dominate", () => {
    const { engine } = game({
      v1: {},
      alice: ["Infernal Pact"],
      master: true,
      change: (v1) => Object.assign(v1, { clan: "Tremere antitribu" }),
    });
    take(engine, "Alice", "play:Infernal Pact:");
    passUntil(engine, (dp) => dp.options.some((o) => o.id.startsWith("choice:Infernal Pact:")));
    engine.choose(ids(engine).find((id) => id.endsWith(":discipline:dom"))!);
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    superiorLands(engine, 2);
  });

  it("1 stealth against 1 intercept, once the blocker answers a first stealth card", () => {
    const { engine } = game({
      v1: { dom: "superior", obf: "basic" },
      alice: ["Lost in Crowds"],
      bob: ["Enhanced Senses"],
      blockers: { aus: "basic" },
    });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Alice", "play:Lost in Crowds:basic");
    inAttempt(engine);
    // 1 stealth beats 0 intercept: superior isn't needed yet.
    expect(numbers(engine)).toEqual([1, 0]);
    expect(bonding(engine)).toEqual(["basic"]);
    take(engine, "Bob", "play:Enhanced Senses:basic:M");
    inAttempt(engine);
    expect(numbers(engine)).toEqual([1, 1]);
    superiorLands(engine, 2);
  });

  it("a second block attempt, after the first one failed", () => {
    const { engine } = game({
      v1: { dom: "superior", obf: "basic" },
      alice: ["Lost in Crowds"],
      bob: ["Enhanced Senses"],
      blockers: { aus: "basic" },
    });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Alice", "play:Lost in Crowds:basic");
    passUntil(engine, () => engine.state.eventLog.some((e) => e.type === "BlockFailed"));
    take(engine, "Bob", "block:W");
    inAttempt(engine);
    expect(bonding(engine)).toEqual(["basic"]);
    take(engine, "Bob", "play:Enhanced Senses:basic:W");
    inAttempt(engine);
    expect(numbers(engine)).toEqual([1, 1]);
    superiorLands(engine, 2, 2);
  });

  it("a Govern the Unaligned bleed: its own +2 isn't a limited increase", () => {
    const { engine } = game({ alice: ["Govern the Unaligned"] });
    take(engine, "Alice", "play:Govern the Unaligned:basic");
    take(engine, "Bob", "block:M");
    superiorLands(engine, 4);
  });

  it("a +1 stealth bleed card (Dominate Kine), once the blocker matches it", () => {
    const { engine } = game({
      alice: ["Dominate Kine"],
      bob: ["Enhanced Senses"],
      blockers: { aus: "basic" },
    });
    take(engine, "Alice", "play:Dominate Kine:basic");
    take(engine, "Bob", "block:M");
    inAttempt(engine);
    expect(numbers(engine)).toEqual([1, 0]);
    expect(bonding(engine)).toEqual(["basic"]);
    take(engine, "Bob", "play:Enhanced Senses:basic:M");
    inAttempt(engine);
    superiorLands(engine, 3);
  });
});

describe("superior is refused", () => {
  it("with no block attempted: only basic, before blocks and after they're declined", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    let asked = 0;
    passUntil(engine, (dp) => {
      if (dp.seat === "Alice" && dp.window === "action.effects") {
        asked++;
        expect(bonding(engine)).toEqual(["basic"]);
      }
      return top(engine) === "turn";
    });
    expect(asked).toBeGreaterThanOrEqual(2);
  });

  it("after another limited increase: neither mode (p. 10)", () => {
    const { engine } = game({ alice: ["Threats"] });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    expect(bonding(engine)).toEqual(["basic", "superior"]);
    take(engine, "Alice", "play:Threats:basic");
    inAttempt(engine);
    // Stealth is still needed, so the limit is what refuses it.
    expect(numbers(engine)).toEqual([0, 0]);
    expect(bonding(engine)).toEqual([]);
    expect(engine.decision()!.unplayable?.["a0"]?.code).toBe("limit");
  });

  it("when basic Bonding was played before the block", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    take(engine, "Alice", BASIC);
    take(engine, "Bob", "block:M");
    expect(bonding(engine)).toEqual([]);
  });

  it("with only basic Dominate, though the stealth is needed", () => {
    const { engine } = game({ v1: { dom: "basic" } });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    expect(bonding(engine)).toEqual(["basic"]);
  });

  it("during an action that isn't a bleed [LSJ 19980824]", () => {
    const { engine } = game({ bob: ["Enhanced Senses"], blockers: { aus: "basic" } });
    take(engine, "Alice", "hunt:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Bob", "play:Enhanced Senses:basic:M");
    inAttempt(engine);
    expect(numbers(engine)).toEqual([1, 1]);
    expect(bonding(engine)).toEqual([]);
  });
});

/** Why the versions of Bonding (or another card) that aren't offered aren't. */
const missing = (engine: VtesEngine, id = "a0") => engine.decision()!.modeRefusals?.[id];

/** Pass until Alice is offered the card named `name`. The first window after
 *  an action is announced is for "as announced" cards only. */
const offeredToAlice = (engine: VtesEngine, name = "Bonding"): void =>
  passUntil(engine, (dp) => dp.seat === "Alice" && dp.options.some((o) => o.id.startsWith(`play:${name}:`)));

describe("the decision says why superior isn't offered beside basic (meialua-ideas §4.6.2)", () => {
  it("no block attempt, and then an attempt that makes both playable", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    offeredToAlice(engine);
    expect(bonding(engine)).toEqual(["basic"]);
    expect(missing(engine)).toEqual({
      superior: { code: "window", detail: "stealth not needed: no block attempt" },
    });
    // Beside, not instead of: the card itself is playable.
    expect(engine.decision()!.unplayable?.["a0"]).toBeUndefined();
    take(engine, "Bob", "block:M");
    expect(bonding(engine)).toEqual(["basic", "superior"]);
    expect(missing(engine)).toBeUndefined();
  });

  it("stealth already ahead of the blocker", () => {
    const { engine } = game({ v1: { dom: "superior", obf: "basic" }, alice: ["Lost in Crowds"] });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    take(engine, "Alice", "play:Lost in Crowds:basic");
    inAttempt(engine);
    expect(bonding(engine)).toEqual(["basic"]);
    expect(missing(engine)).toEqual({ superior: { code: "window", detail: "stealth not needed" } });
  });

  it("only basic Dominate", () => {
    const { engine } = game({ v1: { dom: "basic" } });
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    expect(bonding(engine)).toEqual(["basic"]);
    expect(missing(engine)).toEqual({ superior: { code: "discipline", detail: "superior dom" } });
  });

  it("limited increase used: Bonding has no version left, so the card has the one reason", () => {
    const { engine } = game({
      v1: { dom: "superior", pre: "superior" },
      alice: ["Threats", "Visions of Gehenna"],
      change: (v1) => Object.assign(v1, { clan: "Ravnos" }),
    });
    take(engine, "Alice", "bleed:V1");
    offeredToAlice(engine, "Visions of Gehenna");
    expect(missing(engine, "a2")).toBeUndefined();
    take(engine, "Alice", "play:Threats:basic");
    offeredToAlice(engine, "Visions of Gehenna");
    expect(bonding(engine)).toEqual([]);
    expect(missing(engine)).toBeUndefined();
    expect(engine.decision()!.unplayable?.["a0"]?.code).toBe("limit");
    // Only the superior of Visions of Gehenna is a limited increase.
    expect(ids(engine).some((id) => id.startsWith("play:Visions of Gehenna:basic"))).toBe(true);
    expect(missing(engine, "a2")).toEqual({
      superior: { code: "limit", detail: "one limited bleed increase per action" },
    });
  });

  it("changes no option and no state", () => {
    const { engine, state } = game({});
    take(engine, "Alice", "bleed:V1");
    offeredToAlice(engine);
    const before = JSON.stringify(state);
    expect(missing(engine)).toBeDefined();
    expect(JSON.stringify(state)).toBe(before);
    expect(before).not.toContain("stealth not needed");
  });
});

describe("the player is asked, and the screen shows both modes", () => {
  const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
  const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

  /** The real transport, playing the scenario's engine. */
  function table(engine: VtesEngine): LocalTransport {
    const t = new LocalTransport({ setup });
    (t as unknown as { engine: VtesEngine }).engine = engine;
    t.setLocalSeat("Alice");
    return t;
  }

  it("no auto-pass setting or pass clock skips the window", () => {
    vi.useFakeTimers();
    try {
      const { engine } = game({});
      take(engine, "Alice", "bleed:V1");
      take(engine, "Bob", "block:M");
      const t = table(engine);
      const seq = engine.decision()!.seq;
      t.setAutoPass("Alice", true);
      // Every switch on, Bonding itself marked "don't wait on this card".
      expect(
        t.setPassSwitches("Alice", { undirected: true, onlyBlockers: [], skipCards: ["a0"], endPhase: true }),
      ).toBe(true);
      expect(t.passSwitchesFor("Alice").skipCards).toEqual(["a0"]);
      t.setPassTimeout(1000);
      vi.advanceTimersByTime(60_000);
      expect(engine.decision()!.seq).toBe(seq);
      expect(bonding(engine)).toEqual(["basic", "superior"]);
      t.close();
    } finally {
      vi.useRealTimers();
    }
  });

  /** The screen from Bonding's slot on, with its menu open. */
  function menuOf(t: LocalTransport): string {
    const html = render({
      state: t.view(),
      dp: t.decision(),
      eventFilter: "",
      canUndo: false,
      canRewind: true,
      omniscient: false,
      selectedCard: "a0",
      playNarrow: {},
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
      canModerate: true,
      chatColor: "#c9a227",
      chatSettingsOpen: false,
      emojiOpen: false,
      emojiCategory: "vtes",
      moderation: null,
    });
    return html.slice(html.indexOf('data-card="a0"'));
  }

  it("draws a Basic and a Superior button on the card", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    take(engine, "Bob", "block:M");
    const t = table(engine);
    const plays = playsByCard(t.decision()!).get("a0")!;
    expect(plays.map((o) => o.id)).toEqual([expect.stringMatching(BASIC), expect.stringMatching(SUPERIOR)]);
    const menu = menuOf(t);
    for (const [o, word] of [[plays[0]!, "Basic"], [plays[1]!, "Superior"]] as const) {
      const at = menu.indexOf(`data-opt="${o.id}"`);
      expect(at).toBeGreaterThan(-1);
      expect(menu.slice(at, menu.indexOf("</button>", at))).toContain(word);
    }
    expect(menu).not.toContain("pcant");
  });

  it("draws the missing Superior as a line of text after the Basic button, not a button", () => {
    const { engine } = game({});
    take(engine, "Alice", "bleed:V1");
    offeredToAlice(engine);
    const menu = menuOf(table(engine));
    const line = /<(\w+) class="pcant">(.*?)<\/\1>/.exec(menu);
    expect(line?.[1]).toBe("div");
    expect(line![2]).toBe("<b>Superior</b> Needs stealth to matter: nobody is trying to block.");
    expect(menu.indexOf(`data-opt="${BASIC}`)).toBeGreaterThan(-1);
    expect(line!.index).toBeGreaterThan(menu.indexOf(`data-opt="${BASIC}`));
    // The clicks and the number keys both read `data-opt`.
    expect(menu).not.toContain(`data-opt="${SUPERIOR}`);
    expect(line![0]).not.toMatch(/button|data-|class="[^"]*\bopt\b/);
  });
});
