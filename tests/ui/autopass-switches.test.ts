/**
 * STANDING AUTO-PASS SWITCHES (docs/meialua-ideas-design.md §4.4).
 *
 * Three switches for a player's own seat, off by default: don't ask me to
 * block undirected actions; only these minions block; don't wait on these
 * cards. What these pin, worst first:
 *
 *  1. **Nobody is skipped past a real choice.** A decision is passed only
 *     when EVERY non-`pass` option is one a switch that is on declines; any
 *     other option (an unmarked card, an allowed blocker, an ability) and
 *     the seat is asked. A directed action — a bleed at you, a rush at your
 *     minion — still asks with the undirected switch on.
 *  2. **The answer is the engine's own `pass`**, and with no `pass` offered
 *     nothing is answered.
 *  3. **It looks like any auto-pass:** the same random 1–3 s wait, and the
 *     same masked view while it runs (§2.2).
 *  4. **Off changes nothing, and bots are untouched.**
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type {
  Agent,
  DecisionPoint,
  GameState,
  LegalOption,
} from "../../src/engine/index.ts";
import { actionDirectedAt, isFaceDown, turnSeatOf } from "../../src/engine/index.ts";
import type { DeckDef, GameSetup } from "../../src/ui/decks.ts";
import type { PassSwitches } from "../../src/ui/passswitches.ts";
import {
  NO_PASS_SWITCHES,
  cleanPassSwitches,
  switchedPass,
} from "../../src/ui/passswitches.ts";
import { LocalTransport } from "../../src/ui/transport.ts";

const config = playtestDecks as unknown as { seed: number; decks: DeckDef[] };
const setup: GameSetup = { decks: config.decks, seed: config.seed, maxTurns: 40 };

const sw = (p: Partial<PassSwitches>): PassSwitches => ({ ...NO_PASS_SWITCHES, ...p });

// --- the rule itself, on decisions built to order --------------------------

const PASS: LegalOption = { id: "pass", kind: "pass", label: "Pass" };
const block = (minion: string): LegalOption =>
  ({ id: `block:${minion}`, kind: "declareBlock", label: "block", minion }) as unknown as LegalOption;
const play = (card: string, idCard = card): LegalOption =>
  ({
    id: `play:Deflection:-:m1::${idCard}`,
    kind: "playCard",
    label: "play",
    card,
    name: "Deflection",
    minion: "m1",
    mode: null,
    params: {},
  }) as unknown as LegalOption;
const dpOf = (options: LegalOption[], seat = "Bob"): DecisionPoint => ({
  seq: 7,
  seat,
  window: "action.effects",
  options,
});
/** A state whose top frame is an action: only the fields the rule reads. */
const actionState = (directed: boolean, target: string | null, targetMinion: string | null = null): GameState =>
  ({
    frames: [{ kind: "action", step: "A", directed, target, targetMinion, actingSeat: "Alice" }],
    seats: [],
  }) as unknown as GameState;
const HUNT = actionState(false, null);
const BLEED_BOB = actionState(true, "Bob");
const RUSH_BOBS_MINION = actionState(true, "Bob", "m1");
const BLEED_CAROL = actionState(true, "Carol");

describe("which questions the switches pass", () => {
  it("off: passes nothing at all", () => {
    expect(switchedPass(dpOf([PASS, block("m1")]), HUNT, NO_PASS_SWITCHES)).toBeNull();
    expect(switchedPass(dpOf([PASS, play("c1")]), HUNT, NO_PASS_SWITCHES)).toBeNull();
  });

  it("undirected: passes a block question about an undirected action, and returns the PASS option", () => {
    expect(switchedPass(dpOf([block("m1"), PASS, block("m2")]), HUNT, sw({ undirected: true }))).toBe(PASS);
  });

  it("undirected: a directed action still asks — a bleed at you, and a rush at your minion", () => {
    const on = sw({ undirected: true });
    expect(switchedPass(dpOf([PASS, block("m1")]), BLEED_BOB, on)).toBeNull();
    expect(switchedPass(dpOf([PASS, block("m1")]), RUSH_BOBS_MINION, on)).toBeNull();
    // The rule's own reading, p. 25 and the glossary (p. 42): directed AT
    // the seat, which a rush at its minion is.
    expect(actionDirectedAt(RUSH_BOBS_MINION.frames[0] as never, "Bob")).toBe(true);
    // Directed at somebody else is not directed at you (a block there is
    // a card's doing, and the switch reads "not directed at you").
    expect(switchedPass(dpOf([PASS, block("m1")]), BLEED_CAROL, on)).toBe(PASS);
  });

  it("undirected: any other option on the question and it asks", () => {
    const on = sw({ undirected: true });
    expect(switchedPass(dpOf([PASS, block("m1"), play("c1")]), HUNT, on)).toBeNull();
    const ability = { id: "ability:X:c9:", kind: "useAbility", label: "x" } as unknown as LegalOption;
    expect(switchedPass(dpOf([PASS, block("m1"), ability]), HUNT, on)).toBeNull();
  });

  it("only these minions block: passes when only the others are offered, asks when an allowed one is", () => {
    const on = sw({ onlyBlockers: ["m1"] });
    expect(switchedPass(dpOf([PASS, block("m2"), block("m3")]), BLEED_BOB, on)).toBe(PASS);
    expect(switchedPass(dpOf([PASS, block("m1"), block("m2")]), BLEED_BOB, on)).toBeNull();
    // On, with nobody ticked: none of them blocks.
    expect(switchedPass(dpOf([PASS, block("m1")]), BLEED_BOB, sw({ onlyBlockers: [] }))).toBe(PASS);
    // Off (null) is not the same as an empty list.
    expect(switchedPass(dpOf([PASS, block("m1")]), BLEED_BOB, sw({ onlyBlockers: null }))).toBeNull();
  });

  it("don't wait on these cards: passes when every play is a marked card, by the option's CARD field", () => {
    const on = sw({ skipCards: ["c1", "c2"] });
    expect(switchedPass(dpOf([PASS, play("c1"), play("c2")]), BLEED_BOB, on)).toBe(PASS);
    expect(switchedPass(dpOf([PASS, play("c1"), play("c3")]), BLEED_BOB, on)).toBeNull();
    // The id string naming a marked card means nothing: the card is `card`.
    expect(switchedPass(dpOf([PASS, play("c3", "c1")]), BLEED_BOB, on)).toBeNull();
    // A marked card does not decline a block.
    expect(switchedPass(dpOf([PASS, play("c1"), block("m1")]), BLEED_BOB, on)).toBeNull();
  });

  it("switches combine: each option declined by SOME switch that is on", () => {
    const on = sw({ undirected: true, skipCards: ["c1"] });
    expect(switchedPass(dpOf([PASS, block("m1"), play("c1")]), HUNT, on)).toBe(PASS);
    expect(switchedPass(dpOf([PASS, block("m1"), play("c1")]), BLEED_BOB, on)).toBeNull();
  });

  it("no pass offered: answers nothing, whatever is declined", () => {
    const all = sw({ undirected: true, onlyBlockers: [], skipCards: ["c1"] });
    expect(switchedPass(dpOf([block("m1"), play("c1")]), HUNT, all)).toBeNull();
  });

  it("a lone pass is the lone-pass toggle's, not a switch's", () => {
    const all = sw({ undirected: true, onlyBlockers: [], skipCards: ["c1"] });
    expect(switchedPass(dpOf([PASS]), HUNT, all)).toBeNull();
  });

  it("a block question it cannot read (no action frame on top) is asked", () => {
    const empty = { frames: [], seats: [] } as unknown as GameState;
    expect(switchedPass(dpOf([PASS, block("m1")]), empty, sw({ undirected: true }))).toBeNull();
  });
});

describe("checking switches as they arrive", () => {
  const state = {
    frames: [],
    seats: [
      {
        id: "Bob",
        minions: [{ id: "bm1", controller: "Bob" }, { id: "bm2", controller: "Bob" }],
        hand: [{ id: "bc1", name: "Deflection" }],
      },
      { id: "Carol", minions: [{ id: "cm1", controller: "Carol" }], hand: [{ id: "cc1", name: "X" }] },
    ],
  } as unknown as GameState;

  it("keeps only minions the seat controls and cards in its hand", () => {
    expect(
      cleanPassSwitches(
        { undirected: true, onlyBlockers: ["bm1", "cm1", 7, "nope", "bm1"], skipCards: ["bc1", "cc1", null] },
        state,
        "Bob",
      ),
    ).toEqual({ undirected: true, onlyBlockers: ["bm1"], skipCards: ["bc1"], endPhase: false });
  });

  it("maps ids through `real`, and drops one that maps to nothing", () => {
    const real = (id: string): string | undefined => ({ A1: "bm2", A2: "bc1", A3: "cm1" })[id];
    expect(
      cleanPassSwitches({ undirected: false, onlyBlockers: ["A1", "A3", "bm1"], skipCards: ["A2"] }, state, "Bob", real),
    ).toEqual({ undirected: false, onlyBlockers: ["bm2"], skipCards: ["bc1"], endPhase: false });
  });

  it("refuses a malformed shape whole", () => {
    for (const bad of [
      null,
      "on",
      { undirected: "yes", onlyBlockers: null, skipCards: [] },
      { undirected: true, onlyBlockers: "bm1", skipCards: [] },
      { undirected: true, onlyBlockers: null, skipCards: "bc1" },
      { undirected: true, onlyBlockers: null },
    ]) {
      expect(cleanPassSwitches(bad, state, "Bob")).toBeNull();
    }
    expect(cleanPassSwitches({ undirected: true, onlyBlockers: null, skipCards: [] }, state, "Nobody")).toBeNull();
  });
});

// --- on the table ------------------------------------------------------------

/** Walk the playtest table with a walker that takes the first option id
 *  starting with one of `prefer` (in that order), passes otherwise, to the
 *  first decision satisfying `stop`. A fixture the test needs, the test
 *  BUILDS: it fails if it is never reached. */
async function walkTo(
  t: LocalTransport,
  prefer: string | string[],
  stop: (dp: DecisionPoint) => boolean,
): Promise<DecisionPoint> {
  const prefs = Array.isArray(prefer) ? prefer : [prefer];
  for (let i = 0; i < 4000; i++) {
    const dp = t.decision();
    if (!dp) break;
    if (stop(dp)) return dp;
    const preferred = prefs
      .map((p) => dp.options.find((o) => o.id.startsWith(p)))
      .find((o) => o !== undefined);
    const pick =
      preferred ??
      dp.options.find((o) => o.kind === "pass") ??
      dp.options.find((o) => o.kind === "endMinionPhase") ??
      dp.options[0]!;
    await t.choose(pick.id);
  }
  throw new Error("fixture never reached");
}

const top = (t: LocalTransport) => t.view().frames.at(-1) as unknown as {
  kind: string;
  directed: boolean;
  target: string | null;
};
const hasBlock = (dp: DecisionPoint): boolean => dp.options.some((o) => o.kind === "declareBlock");
const cardsOf = (dp: DecisionPoint): string[] =>
  dp.options.flatMap((o) => (o.kind === "playCard" ? [o.card] : []));
const blockersOf = (dp: DecisionPoint): string[] =>
  dp.options.flatMap((o) => (o.kind === "declareBlock" ? [o.minion] : []));

/** A block question on a HUNT (undirected) for a seat other than the actor. */
const toHuntBlock = (t: LocalTransport) =>
  walkTo(t, "hunt:", (dp) => hasBlock(dp) && top(t).kind === "action" && !top(t).directed);

/** A block question on a BLEED at the deciding seat, with a card in it. */
const toBleedBlockWithCard = (t: LocalTransport) =>
  walkTo(
    t,
    ["block:", "bleed:"],
    (dp) => hasBlock(dp) && top(t).directed && top(t).target === dp.seat && cardsOf(dp).length > 0,
  );

const lastCommand = (t: LocalTransport) => t.view().commandLog.at(-1)!;

describe("the switches at the table", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0); // every wait exactly 1 s
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("all off by default: a block question waits for the person, however long", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    expect(t.passSwitchesFor(dp.seat)).toEqual(NO_PASS_SWITCHES);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("undirected on: an undirected block question is passed after the wait, with the engine's pass", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    const commands = t.view().commandLog.length;
    expect(t.setPassSwitches(dp.seat, sw({ undirected: true }))).toBe(true);
    // Not at once: an instant pass would tell the table something.
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(999);
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(1);
    expect(t.view().commandLog.length).toBe(commands + 1);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("the wait is at most 3 s", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9999);
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    t.setPassSwitches(dp.seat, sw({ undirected: true }));
    vi.advanceTimersByTime(2998);
    expect(t.decision()!.seq).toBe(dp.seq);
    vi.advanceTimersByTime(2);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("masks the view during the wait exactly as a lone pass does: the seat's hand is not shown", async () => {
    const control = new LocalTransport({ setup });
    const dp = await toHuntBlock(control);
    const handShown = (x: LocalTransport): boolean =>
      x.view().seats.find((s) => s.id === dp.seat)!.hand.some((c) => !isFaceDown(c));
    // Asked: the shared screen turns to the seat being asked.
    expect(handShown(control)).toBe(true);
    // The same game with the switch on from the start, as a player would
    // have it: the question arrives and goes onto the wait.
    const t = new LocalTransport({ setup });
    t.setPassSwitches(dp.seat, sw({ undirected: true }));
    const same = await walkTo(t, "hunt:", (d) => d.seq === dp.seq);
    expect(same.seat).toBe(dp.seat);
    // Waiting: drawn as an AI's pause, through the last person's eyes —
    // the screen never turns to the seat being passed for.
    expect(handShown(t)).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(t.decision()?.seq).not.toBe(dp.seq);
  });

  it("undirected on: a bleed AT the seat is still asked", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toBleedBlockWithCard(t);
    t.setPassSwitches(dp.seat, sw({ undirected: true, skipCards: cardsOf(dp) }));
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("only these minions block + marked cards: passes when nothing allowed is left, asks otherwise", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toBleedBlockWithCard(t);
    const cards = cardsOf(dp);
    const blockers = blockersOf(dp);
    // An allowed blocker is on the question: asked.
    t.setPassSwitches(dp.seat, sw({ onlyBlockers: [blockers[0]!], skipCards: cards }));
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    // An unmarked card is on the question: asked. (One card can be offered
    // as several plays, one per mode, so "unmarked" is none of them.)
    t.setPassSwitches(dp.seat, sw({ onlyBlockers: [], skipCards: [] }));
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(dp.seq);
    // Every option declined by some switch: passed.
    t.setPassSwitches(dp.seat, sw({ onlyBlockers: [], skipCards: cards }));
    vi.advanceTimersByTime(1000);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("drops ids that are not the seat's: another seat's minion does not count as allowed", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    const other = t.view().seats.find((s) => s.id !== dp.seat && s.minions.length > 0)!;
    t.setPassSwitches(dp.seat, sw({ onlyBlockers: [other.minions[0]!.id, ...blockersOf(dp)] }));
    expect(t.passSwitchesFor(dp.seat).onlyBlockers).toEqual(blockersOf(dp));
    expect(t.setPassSwitches(dp.seat, { undirected: "yes" })).toBe(false);
    expect(t.passSwitchesFor(dp.seat).onlyBlockers).toEqual(blockersOf(dp));
  });

  /** Every real option on the question is a hand card. */
  const onlyCards = (dp: DecisionPoint): boolean => {
    const real = dp.options.filter((o) => o.kind !== "pass");
    return real.length > 0 && real.every((o) => o.kind === "playCard") && dp.options.some((o) => o.kind === "pass");
  };

  it("never acts on the seat's own turn: a master phase with every master marked is still asked", async () => {
    const t = new LocalTransport({ setup });
    const dp = await walkTo(
      t,
      ["block:", "bleed:"],
      (d) => d.window === "turn.master" && d.seat === turnSeatOf(t.view()) && onlyCards(d),
    );
    // The switches WOULD decline every option: the rule alone says pass…
    const marked = sw({ skipCards: cardsOf(dp) });
    expect(switchedPass(dp, t.view(), marked)).not.toBeNull();
    // …and the table does not take it, because it is the seat's own turn.
    t.setPassSwitches(dp.seat, marked);
    vi.advanceTimersByTime(60_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("off-turn, the same marked-card case is passed (positive control)", async () => {
    const t = new LocalTransport({ setup });
    const dp = await walkTo(
      t,
      ["block:", "bleed:"],
      (d) => d.seat !== turnSeatOf(t.view()) && onlyCards(d),
    );
    t.setPassSwitches(dp.seat, sw({ skipCards: cardsOf(dp) }));
    vi.advanceTimersByTime(1000);
    expect(t.decision()?.seq).not.toBe(dp.seq);
    expect(lastCommand(t)).toMatchObject({ seat: dp.seat, option: "pass" });
  });

  it("switched off during the wait, it does not answer", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    t.setPassSwitches(dp.seat, sw({ undirected: true }));
    vi.advanceTimersByTime(500);
    t.setPassSwitches(dp.seat, NO_PASS_SWITCHES);
    vi.advanceTimersByTime(10_000);
    expect(t.decision()!.seq).toBe(dp.seq);
  });

  it("bots are untouched: a bot's seat with the switches on is still asked by its agent", async () => {
    const t = new LocalTransport({ setup });
    const dp = await toHuntBlock(t);
    const seat = dp.seat;
    // The same game again, with that seat a bot whose switches would pass
    // the very question it reaches.
    const fresh = new LocalTransport({ setup });
    fresh.setPassSwitches(seat, sw({ undirected: true, onlyBlockers: [], skipCards: [] }));
    const asked: DecisionPoint[] = [];
    const agent: Agent = {
      decide(d) {
        asked.push(d);
        return d.options.find((o) => o.kind === "pass")?.id ?? d.options[0]!.id;
      },
    } as Agent;
    fresh.setAgent(seat, agent);
    await walkTo(fresh, "hunt:", () => asked.some(hasBlock));
    const question = asked.find(hasBlock)!;
    // The agent was asked the block question, at once and with no wait,
    // which means the switches did not take it.
    expect(question.seat).toBe(seat);
    expect(question.options.filter((o) => o.kind !== "pass").every((o) => o.kind === "declareBlock")).toBe(
      true,
    );
  });
});
