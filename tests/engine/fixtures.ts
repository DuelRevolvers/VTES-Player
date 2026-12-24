/**
 * Shared fixtures for engine scenario tests. Since phase 3, the handler
 * registry is the REAL card implementation set from src/cards/effects —
 * the engine tests exercise production card code, not stand-ins.
 */

import { buildHandlerRegistry } from "../../src/cards/effects/cards.ts";
import type { DecisionPoint, GameState, HandlerRegistry, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";

export const testRegistry = buildHandlerRegistry();

/** The registry as it was before `name` was built, for a hand-play test
 *  whose subject has since been built: `registryFor` keeps a built handler
 *  over a def of the same name. Throws when `name` isn't built, so a test
 *  can't go on using it for nothing. */
export function registryWithout(name: string): HandlerRegistry {
  const { [name]: built, ...rest } = testRegistry;
  if (!built) throw new Error(`${name} isn't built`);
  return rest;
}

// ---------------------------------------------------------------------------
// Game setup
// ---------------------------------------------------------------------------

export function makeMinion(
  id: string,
  controller: string,
  overrides: Partial<MinionState> = {},
): MinionState {
  return {
    id,
    name: id,
    kind: "vampire",
    controller,
    blood: 2,
    capacity: 5,
    strength: 1,
    bleedAmount: 1,
    locked: false,
    awake: false,
    inTorpor: false,
    disciplines: {},
    bledThisTurn: false,
    calledPoliticalThisTurn: false,
    title: null,
    clan: null,
    sect: null,
    cannotActThisTurn: false,
    playedSinceUnlock: [],
    attached: [],
    ...overrides,
  };
}

/** An ally in play: kind "ally", no disciplines, life stored in `blood`. */
export function makeAlly(
  id: string,
  controller: string,
  life: number,
  overrides: Partial<MinionState> = {},
): MinionState {
  return makeMinion(id, controller, {
    kind: "ally",
    blood: life,
    capacity: life,
    ...overrides,
  });
}

/**
 * Alice → Bob → Carol (clockwise; Alice's prey is Bob, Bob's prey Carol).
 * Alice: V1 (dom basic) with Conditioning in hand.
 * Bob:   W (dom superior) with Deflection in hand, plus M (no disciplines).
 * Carol: N, empty hand.
 */
export function threeSeatGame(): GameState {
  return {
    seats: [
      {
        id: "Alice",
        pool: 10,
        minions: [makeMinion("V1", "Alice", { disciplines: { dom: "basic" } })],
        hand: [{ id: "c1", name: "Conditioning" }],
        library: [],
        uncontrolled: [],
        crypt: [],
        ousted: false,
        victoryPoints: 0,
        delayedDraws: 0,
        outOfTurnMasterUsed: false,
        permanents: [],
      },
      {
        id: "Bob",
        pool: 10,
        minions: [
          makeMinion("W", "Bob", { disciplines: { dom: "superior" }, blood: 3 }),
          makeMinion("M", "Bob"),
        ],
        hand: [{ id: "d1", name: "Deflection" }],
        library: [],
        uncontrolled: [],
        crypt: [],
        ousted: false,
        victoryPoints: 0,
        delayedDraws: 0,
        outOfTurnMasterUsed: false,
        permanents: [],
      },
      {
        id: "Carol",
        pool: 10,
        minions: [makeMinion("N", "Carol")],
        hand: [],
        library: [],
        uncontrolled: [],
        crypt: [],
        ousted: false,
        victoryPoints: 0,
        delayedDraws: 0,
        outOfTurnMasterUsed: false,
        permanents: [],
      },
    ],
    edge: null,
    frames: [
      {
        kind: "turn",
        seat: "Alice",
        phase: "minion",
        turnNumber: 1,
        unlockDone: true,
        edgeDone: true,
        unlockAbilitiesDone: true,
        unlockOthersDone: [],
        transfersLeft: 0,
        masterActionsLeft: 0,
        trifleGained: false,
      },
    ],
    eventLog: [],
    commandLog: [],
    decisionSeq: 0,
    rngState: 42,
    maxTurns: null,
  };
}

// ---------------------------------------------------------------------------
// Trace runner
// ---------------------------------------------------------------------------

export type TraceStep = [seat: string, optionIdOrPrefix: string];

/**
 * The windows that open more often since 0.12.06 (docs/meialua-ideas-design.md
 * §2.2): the two that ALWAYS open now (shape A, before a referendum and
 * after it), and after action resolution, which opens when a DECK could
 * hold a card for it (shape B). Each used to open only when some seat
 * could play in it, so every trace written before 0.12.06 leaves out the
 * openings where nobody can. After strikes are chosen joined shape B with
 * Bundle E's wave E4 (docs/tzimisce-design.md §8.5).
 */
const ALWAYS_OPEN: ReadonlySet<string> = new Set([
  "action.beforeReferendum",
  "referendum.afterResolution",
  "action.afterResolution",
  "combat.beforeResolution",
]);

const onlyPass = (dp: DecisionPoint): boolean =>
  dp.options.length === 1 && dp.options[0]!.kind === "pass";

/**
 * The seats the window now on the table (one of `ALWAYS_OPEN`) will still
 * ask, in order, if EVERY one of them has Pass and nothing else — a window
 * the old gate would have kept shut, because nobody could play in it.
 * Empty when no such window is open, or when any seat left in it has a
 * real option.
 *
 * Asked of a COPY of the game, walked to the end of the window by passing,
 * so the answer covers seats that have not been asked yet. The state is
 * plain data, which is what makes the copy cheap and exact.
 */
export function ceremonySeats(engine: VtesEngine): string[] {
  const first = engine.decision();
  if (!first || !ALWAYS_OPEN.has(first.window)) return [];
  const copy = new VtesEngine(structuredClone(engine.state), engine.registry);
  const seats: string[] = [];
  for (let guard = 0; guard < 64; guard++) {
    const dp = copy.decision();
    if (!dp || dp.window !== first.window) return seats;
    if (!onlyPass(dp)) return [];
    seats.push(dp.seat);
    copy.choose(dp.options[0]!.id);
  }
  return [];
}

/**
 * A damage-resolution decision put to a seat that is NOT the damaged
 * minion's controller and has only Pass. The cycle asks such a seat since
 * 0.12.06 when its DECK holds a prevention card (shape B); before, only
 * when it could play one, so no trace written before then has it.
 */
export function isDamageCeremony(engine: VtesEngine): boolean {
  const dp = engine.decision();
  if (!dp || dp.window !== "combat.damageResolution" || !onlyPass(dp)) return false;
  const cf = [...engine.state.frames].reverse().find((f) => f.kind === "combat");
  if (!cf || cf.kind !== "combat") return false;
  const pd = cf.pendingDamage[0];
  if (!pd) return false;
  const victim = engine.state.seats.find((s) => s.minions.some((m) => m.id === pd.minion));
  return victim !== undefined && victim.id !== dp.seat;
}

/** The window of the decision each tracked engine answered last. */
const answeredIn = new WeakMap<VtesEngine, string>();
const tracked = new WeakSet<VtesEngine>();

/**
 * Remember, from now on, which window each answer on this engine was
 * given in — however it is given, by `runTrace` or by a test's own
 * `engine.choose`. Wraps the instance's `choose`; installed once.
 */
function trackWindows(engine: VtesEngine): void {
  if (tracked.has(engine)) return;
  tracked.add(engine);
  const choose = engine.choose.bind(engine);
  engine.choose = (id: string): void => {
    const dp = engine.decision();
    if (dp) answeredIn.set(engine, dp.window);
    choose(id);
  };
}

/**
 * Pass through what the old gates kept shut: a bystander's empty damage
 * question (`isDamageCeremony`), and a window nobody can play in
 * (`ceremonySeats`) — but only a window that has just OPENED. The run of
 * passes after a card was played INSIDE a window is not one: the cycle
 * restarts after every play and the old gate asked that run too. Two
 * signs say the window is mid-cycle, either enough to leave it alone:
 *
 *  - the last answer on this engine (`trackWindows`) was given in this
 *    window, or in the as-played window of a card played in it;
 *  - the script's next steps pass that very run of seats, one by one.
 *
 * With neither known (no answer tracked yet, no script), it is passed.
 */
export function passCeremony(engine: VtesEngine, upcoming: readonly TraceStep[] = []): void {
  trackWindows(engine);
  for (let guard = 0; guard < 64; guard++) {
    const previous = answeredIn.get(engine) ?? null;
    if (isDamageCeremony(engine)) {
      engine.choose(engine.decision()!.options[0]!.id);
      continue;
    }
    const seats = ceremonySeats(engine);
    if (seats.length === 0) return;
    const window = engine.decision()!.window;
    if (previous === window || previous === "card.asPlayed") return;
    const scripted =
      upcoming.length >= seats.length &&
      seats.every((s, k) => upcoming[k]![0] === s && "pass".startsWith(upcoming[k]![1]));
    if (scripted) return;
    for (let k = 0; k < seats.length; k++) engine.choose(engine.decision()!.options[0]!.id);
  }
}

/**
 * Drives the engine through an explicit decision-by-decision script,
 * asserting at every step that the engine asks the expected seat. This is
 * the executable form of the trace tables in docs/impulse-design.md §8 —
 * with ONE elision, `passCeremony`: the decisions 0.12.06 added where
 * nobody can do anything but pass (docs/meialua-ideas-design.md §2.2) are
 * passed for the trace, before a step and when the script ends, so a trace
 * reads exactly as it did when those windows opened only for a seat that
 * could play in them. A window some seat CAN play in is never elided. A
 * test ABOUT the new openings reads `engine.decision()` itself.
 */
export function runTrace(engine: VtesEngine, steps: TraceStep[]): void {
  steps.forEach(([seat, pick], i) => {
    passCeremony(engine, steps.slice(i));
    const dp = engine.decision();
    if (!dp) {
      throw new Error(`step ${i} (${seat}: ${pick}): no decision pending`);
    }
    if (dp.seat !== seat) {
      throw new Error(
        `step ${i}: expected ${seat} to decide, but engine asks ${dp.seat} ` +
          `in ${dp.window} (options: ${dp.options.map((o) => o.id).join(", ")})`,
      );
    }
    const opt =
      dp.options.find((o) => o.id === pick) ??
      dp.options.find((o) => o.id.startsWith(pick));
    if (!opt) {
      throw new Error(
        `step ${i}: ${seat} has no option "${pick}" in ${dp.window}; ` +
          `legal: ${dp.options.map((o) => o.id).join(", ")}`,
      );
    }
    engine.choose(opt.id);
  });
  passCeremony(engine);
}
