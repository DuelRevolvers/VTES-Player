/**
 * AI v2 — a SEARCH agent (docs/ai-v2-design.md).
 *
 * Where `HeuristicAgent` prices each option from a table, this one plays
 * the move and looks at what happens: clone, apply, evaluate the position,
 * keep the best. That is the one thing a per-option score structurally
 * cannot do (docs/richer-options-design.md §8) — a plan is about the
 * position a move leads to, not about the move's own label.
 *
 * THE HIDDEN-INFORMATION BOUNDARY IS THE WHOLE DESIGN, and it is the
 * owner's ruling of 2026-09-06: "The AI should work like a player and only
 * work off of the information a normal player would possibly know or can
 * see/read from the table."
 *
 * So this searches on `redactFor(state, seat)` — a real `GameState` with
 * every card this seat may not see already blanked. Three things make that
 * legitimate rather than a loophole:
 *
 *  1. it is **exactly the object multiplayer sends to a remote player**
 *     (`LocalTransport.stateFor`), so everything in it is readable by a
 *     person playing that seat from another machine;
 *  2. it is produced by `redactFor`, which is THE masking rule — there is
 *     no second set of rules here to get wrong;
 *  3. `tests/ai/information-boundary.test.ts` checks it, per card
 *     instance, over whole games.
 *
 * What it therefore CANNOT do, and does not pretend to: it cannot know
 * what an opponent holds, so it cannot search their replies. It looks one
 * ply — its own move — and evaluates. Deeper search needs determinization
 * (guessing the hidden cards), which is a separate piece of work and needs
 * deck knowledge this projection deliberately does not carry (§6).
 */

import type { Agent, PlayerView } from "../engine/agent.ts";
import { redactFor, viewFor } from "../engine/agent.ts";
import { botOptions, registryFor } from "../cards/effects/handplay.ts";
import { handCards, handCount, titleContestKey } from "../engine/derived.ts";
import { VtesEngine } from "../engine/engine.ts";
import type { HandlerRegistry } from "../engine/handlers.ts";
import type { DecisionPoint, LegalOption } from "../engine/options.ts";
import type { GameState, SeatId, SeatState } from "../engine/state.ts";
import { CALLS, CALLS_ASIDE, HIDDEN_PICK } from "../engine/state.ts";
import fit from "../../config/search-weights.json" with { type: "json" };
import { features, type FeatureName } from "./features.ts";
import { HeuristicAgent, type Weights } from "./heuristic.ts";
import { guardedOptions } from "./guard.ts";
import { guardReasonFor, lookaheadReasonFor, reasonFor, type Scorer, type ValueTerm } from "./reasons.ts";
import { predatorOf, preyOf } from "./seats.ts";

/** How a position is judged. Every term is something a player can see. */
export interface SearchWeights {
  /** Victory points, which are what the game is scored in (p. 43). */
  victoryPoints: number;
  /** Your own pool: it is your life, and the game is won by removing
   *  other people's (p. 4). */
  pool: number;
  /** Your PREY's pool, negatively — the pool you are trying to remove. */
  preyPool: number;
  /** Your predator's pool, negatively and much more weakly: they are a
   *  threat, but not yours to oust. */
  predatorPool: number;
  /** Capacity of your ready minions — the board you act with. */
  board: number;
  /**
   * A counter already moved onto an uncontrolled vampire.
   *
   * WITHOUT THIS THE SEARCH CANNOT INFLUENCE. A transfer moves 1 pool
   * (worth `pool`) onto a card that will not reach play for several more
   * turns, so a one-ply lookahead sees a pure loss and never does it — and
   * influence is 39.6% of every real choice. Pricing a committed counter
   * near `pool` makes a transfer roughly value-neutral in the moment,
   * which is what it actually is: the pool is not gone, it is spent
   * (p. 35–36, and it becomes the vampire's blood on taking control).
   */
  uncontrolled: number;
  /** Each card I hold in a contest. At 0 a contested card counts for
   *  nothing, so paying to keep it looks like a pure loss. */
  contested: number;
  /** Each title that a minion of mine contests with another player, with
   *  blood left and out of torpor. A title is contested with the vampire's blood, not with pool.
   *  A vampire that pays its last blood has to hunt, and has to yield at
   *  the next unlock if the hunt fails, so a title held with no blood is
   *  priced at nothing. Not one of the fitted facts. */
  contestedTitle: number;
  /** Each of my permanents, and each card on my minions out of torpor. At
   *  0 a card that costs pool looks like a pure loss. */
  inPlay: number;
  /** Blood on your minions: fuel, worth much less than pool. */
  blood: number;
  /** Cards in hand. */
  hand: number;
  /** Being ousted. Dominates everything. */
  ousted: number;
  /**
   * How much of the final score is the LOOKAHEAD, against the tuned
   * policy's own opinion of the option.
   *
   * A blend rather than a replacement, and deliberately: the policy is
   * four rounds of measurement deep (docs/richer-options-design.md §5–§8),
   * and a one-ply search with a crude value function is not automatically
   * better than that. 1 is pure search, 0 is pure policy.
   */
  lookahead: number;
  /**
   * Whether the search looks at the influence phase at all: 1 searches
   * it, 0 leaves it to the policy and simulates nothing there. A number,
   * not a boolean, so the bench can set it like any other weight.
   * docs/ai-value-function-design.md §4.1
   */
  searchInfluence: number;
  /**
   * 1 plays a simulated action out: my own policy answers my decisions,
   * and a rival makes the strikes and answers the questions it can't pass
   * on. 0 passes where it can and stops where it can't.
   * docs/ai-value-function-design.md §5.6
   */
  finishActions: number;
  /** 1 lets a rival block inside a simulation when its own formula says
   *  so, from the face-up board alone; 0 has nobody block. Meant to run
   *  with `finishActions`, or I forget the stealth in my own hand.
   *  docs/ai-value-function-design.md §6.3 */
  modelBlocks: number;
  /** 1 prices a position with the weights fitted from bot games
   *  (config/search-weights.json) in place of every weight above except
   *  `victoryPoints` and `ousted`: the fit prices an oust too low.
   *  0 goes back to the weights above. docs/ai-value-function-design.md §9.4 */
  fitted: number;
}

export const DEFAULT_SEARCH_WEIGHTS: SearchWeights = {
  victoryPoints: 100,
  pool: 3,
  preyPool: -2,
  predatorPool: -0.3,
  board: 1,
  // Below `pool`, or a finished vampire is worth more left uncontrolled.
  // 1.3 was the best stage 1 setup over 3,200 games.
  uncontrolled: 1.3,
  // One more than the pool it costs, so a contest is paid for.
  contested: 4,
  // Just above the dearest one, 2 blood (Vasily).
  contestedTitle: 0.7,
  inPlay: 0,
  blood: 0.3,
  hand: 0.5,
  ousted: -500,
  lookahead: 1,
  searchInfluence: 1,
  finishActions: 1,
  modelBlocks: 0,
  // THE OFF SWITCH for the fitted weights: set it to 0, and the Hard bot
  // plays on the hand-set weights above, with its reasons for them.
  fitted: 1,
};

/** The titles `seat` can go on contesting: see `contestedTitle`. Two of its
 *  own vampires may claim one title. That is one title, and with no other
 *  player's vampire claiming it, yielding gives it to the other of the two. */
function contestedTitles(state: GameState, seat: SeatState): number {
  const mine = new Set<string | null>();
  for (const m of seat.minions) {
    if (m.titleContest && !m.inTorpor && m.blood > 0) mine.add(titleContestKey(m));
  }
  if (mine.size === 0) return 0;
  const rivals = state.seats.filter((s) => s.id !== seat.id && !s.ousted).flatMap((s) => s.minions);
  return [...mine].filter((key) => rivals.some((m) => titleContestKey(m) === key)).length;
}

/** The parts `evaluate` adds up, by the name of their weight. The one it
 *  leaves out, `contestedTitle`, is no feature. */
const VALUE_TERMS = {
  victoryPoints: ["victoryPoints"],
  pool: ["poolLow", "poolHigh"],
  preyPool: ["preyPoolLow", "preyPoolHigh"],
  predatorPool: ["predatorPool"],
  board: ["capacity"],
  uncontrolled: ["uncontrolled"],
  contested: ["contested"],
  inPlay: ["cardsInPlay"],
  blood: ["blood"],
  hand: ["hand"],
  ousted: ["ousted"],
} satisfies Record<Exclude<ValueTerm, "contestedTitle">, FeatureName[]>;

/**
 * A private copy of a game, for a simulation to play on.
 *
 * Copying was 60% of the time a decision took. A state is plain data (a
 * save is its JSON), so a plain walk will do, and it takes about a sixth of
 * the time of `structuredClone`. By late game the two logs are most of the
 * state, and the engine only ever adds to them, so the copy gets its own
 * lists of the SAME entries.
 *
 * `handPlay` is shared too. It is printed card data, set at the deal and
 * never written again, and `registryFor` keeps a game's compiled hand cards
 * by that very object: a copy of it would compile them all over again.
 */
function copyGame(state: GameState): GameState {
  const { handPlay, ...rest } = state;
  const out: GameState = copyPlain({ ...rest, eventLog: [], commandLog: [] });
  out.eventLog = state.eventLog.slice();
  out.commandLog = state.commandLog.slice();
  if (handPlay) out.handPlay = handPlay;
  return out;
}

function copyPlain<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(copyPlain) as T;
  const out: Record<string, unknown> = {};
  for (const key in value) out[key] = copyPlain(value[key]);
  return out as T;
}

/**
 * The game as a SPECTATOR sees it, made from what one seat was handed, for
 * `explain` to simulate on: that seat's hand, uncontrolled region, deck, and
 * notes on what it was shown are gone. The dice come from the decision's
 * number, so they are neither the real ones nor this agent's.
 */
function spectatorCopy(masked: GameState, seq: number): GameState {
  const { knowledge: _seen, ...seen } = redactFor(masked, "");
  return {
    ...seen,
    rngState: Math.imul(seq + 1, 0x9e3779b1) >>> 0 || 1,
    seats: seen.seats.map(({ ownPiles: _private, ...s }) => s),
  };
}

/**
 * How one simulation ended, or how `counters` says it did.
 *
 * `resolved` is the good one: nothing was left in flight. The three
 * `stopped` ones had a decision nobody would answer, so what was evaluated
 * is a half-finished action. `cutShort` ran into the work limit, and its
 * half-finished action is not evaluated at all.
 */
type Ending =
  | "resolved"
  | "stoppedAtStrike"
  | "stoppedAtMyChoice"
  | "stoppedAtRivalChoice"
  | "settleLimit"
  | "cutShort";

/** Is a rival's action waiting to call the referendum of a card that this
 *  seat can't see? `redactFor` leaves the same mark whatever the card is. */
function hasUnseenCall(masked: GameState): boolean {
  return masked.frames.some((f) => {
    const params = f.kind === "action" ? f.card?.params : f.kind === "cardPlay" ? f.params : undefined;
    return params?.[CALLS] === CALLS_ASIDE + HIDDEN_PICK;
  });
}

/** The default for `SearchOptions.maxSteps`. */
export const DEFAULT_MAX_STEPS = 300;

/** The work limit for one `explain`, in the same steps. */
const EXPLAIN_STEPS = 100;

export interface SearchOptions {
  registry: HandlerRegistry;
  seed?: number;
  weights?: Partial<SearchWeights>;
  /** Weights for the fallback policy, which also supplies the blended
   *  per-option opinion. */
  policyWeights?: Partial<Weights>;
  /** Options to look at, most promising first. A cap, because the cost is
   *  linear in it and one decision in this game can offer hundreds. */
  maxOptions?: number;
  /**
   * Simulated work allowed in one decision, in engine steps: a step is one
   * choice applied to a copy of the game, the option's own included. A bot
   * thinks on the page's main thread, so one long decision freezes it.
   *
   * Steps and never a clock, or a faster computer would play another game.
   * The policy's own choice is exempt, so every decision can cost at most
   * this many or that one simulation, whichever is more.
   */
  maxSteps?: number;
}

export class SearchAgent implements Agent {
  private readonly policy: HeuristicAgent;
  private readonly w: SearchWeights;
  private readonly registry: HandlerRegistry;
  private readonly maxOptions: number;
  private readonly maxSteps: number;
  /** Counted, not logged: a simulation that throws is a fact about the
   *  engine worth reporting, and silently falling back would hide it. */
  public simulationFailures = 0;
  public simulationsRun = 0;
  /**
   * How the simulations ended. Every one ends in exactly one of the first
   * eight, so those add up to `simulationsRun`. They start at 0 rather than
   * absent, so a model that never ran says so.
   */
  public readonly counters: Record<string, number> = {
    resolved: 0,
    stoppedAtStrike: 0,
    stoppedAtMyChoice: 0,
    stoppedAtRivalChoice: 0,
    settleLimit: 0,
    cutShort: 0,
    /** The copy wasn't offering the option, so nothing was simulated. */
    notOffered: 0,
    failed: 0,
    modelledVotes: 0,
    modelledBlocks: 0,
    /** DECISIONS in which `maxSteps` left an option unsearched. */
    workLimit: 0,
  };
  /** Steps taken in the current decision, the most it may take, and whether
   *  it wanted more. */
  private steps = 0;
  private stepCap = Infinity;
  private outOfSteps = false;
  /** Set while `explain` simulates, which is not part of any decision. */
  private explaining = false;
  /** What the last `decide` was given and chose, for `explain`. */
  private last: {
    chosen: LegalOption;
    dp: DecisionPoint;
    options: LegalOption[];
    view: PlayerView;
    masked: GameState | undefined;
  } | null = null;
  /** What each searched copy offers, worked out once for all its options. */
  private readonly offers = new WeakMap<GameState, { seq: number; ids: Set<string> }>();
  /** Decisions actually searched, keyed by the kind of the POLICY's own
   *  choice, and how many of those the search answered differently. */
  public readonly tally: Record<string, { decisions: number; overruled: number }> = {};
  /** What it chose instead, keyed `"<policy kind>-><chosen kind>"`. The
   *  two kinds can match: another target is still another choice. */
  public readonly overrules: Record<string, number> = {};
  private rng: number;

  constructor(opts: SearchOptions) {
    this.registry = opts.registry;
    this.w = { ...DEFAULT_SEARCH_WEIGHTS, ...opts.weights };
    this.maxOptions = opts.maxOptions ?? 24;
    this.maxSteps = opts.maxSteps ?? DEFAULT_MAX_STEPS;
    this.rng = (opts.seed ?? 1) >>> 0;
    this.policy = new HeuristicAgent({
      seed: opts.seed ?? 1,
      ...(opts.policyWeights ? { weights: opts.policyWeights } : {}),
    });
  }

  /**
   * Votes the OPPONENT MODEL cast inside a simulation.
   *
   * Public because a model that never ran would look exactly like one that
   * ran and changed nothing, and the difference is the whole feature. A test
   * that asserts the agent's final CHOICE cannot tell them apart — the
   * policy votes correctly on its own since item 3, so the argmax agrees
   * either way.
   */
  get modelledVotes(): number {
    return this.counters["modelledVotes"]!;
  }
  /** Blocks it declared for a rival inside a simulation, public for the
   *  same reason. */
  get modelledBlocks(): number {
    return this.counters["modelledBlocks"]!;
  }

  decide(
    dp: DecisionPoint,
    options: LegalOption[],
    view: PlayerView,
    masked?: GameState,
  ): string {
    const id = this.search(dp, options, view, masked);
    this.last = { chosen: options.find((o) => o.id === id)!, dp, options, view, masked };
    return id;
  }

  /**
   * Why the last `decide` chose what it did, in public words, or null
   * (docs/meialua-ideas-design.md §7.1, src/ai/reasons.ts). Ask right after
   * `decide`, before the choice is applied.
   *
   * Always about the move that was MADE, so the policy's own `explain` is
   * never asked: after an overrule it describes the other move. The policy's
   * reason for this move comes first, and what looking ahead gained second.
   *
   * WHETHER THE SEARCH OVERRULED IS NOT LOOKED AT, because it can turn on a
   * card in hand, and then a line or its absence would tell the table so.
   * For the same reason the gain is worked out again, on a copy that shows
   * only what a spectator sees.
   *
   * RECORDS, NEVER DECIDES: it draws nothing from this agent's random stream
   * and counts nothing.
   */
  explain(): string | null {
    const l = this.last;
    if (!l) return null;
    const score: Scorer = (o, dp, view, trace) => this.policy.score(o, dp, view, trace);
    const own = reasonFor(l.chosen, l.dp, l.options, l.view, score);
    if (own !== null || !l.masked) return own;
    const masked = l.masked;
    let world: GameState | null = null;
    /** The table after one option, on a copy that shows only public facts. */
    const after = (o: LegalOption): GameState | null => {
      if (!this.step()) return null;
      world ??= spectatorCopy(masked, l.dp.seq);
      const end = this.play(world, l.dp, o);
      return typeof end === "string" ? null : end.state;
    };
    this.explaining = true;
    this.steps = 0;
    this.stepCap = EXPLAIN_STEPS;
    try {
      const held = guardReasonFor(
        l.chosen,
        l.dp,
        l.options,
        l.view,
        (o, dp, view) => this.policy.ordinaryScore(o, dp, view),
        (o) => {
          const state = after(o);
          return state && this.w.lookahead * this.evaluate(state, l.dp.seat);
        },
      );
      // Fitted weights price facts that have no words here.
      if (held !== null || this.w.fitted !== 0) return held;
      return lookaheadReasonFor(l.chosen, l.dp, l.options, l.view, score, (o) => {
        const state = after(o);
        return state && this.valueParts(state, l.dp.seat);
      });
    } catch {
      return null;
    } finally {
      this.explaining = false;
    }
  }

  private search(
    dp: DecisionPoint,
    offered: LegalOption[],
    view: PlayerView,
    masked?: GameState,
  ): string {
    // An option that breaks the guard is out before the policy or the search
    // sees it. The lookahead stops when the action resolves, so it can't see
    // the predator's turn. docs/ai-keep-blocker-design.md §6
    const options = guardedOptions(offered, dp, view);
    const fallback = this.policy.decide(dp, options, view);
    // No state to search, or nothing to choose between.
    if (!masked || options.length < 2) return fallback;
    // A card that the policy discards from a hand that hasn't changed: the
    // lookahead can't see why, because its worth is in later turns.
    // docs/ai-keep-blocker-design.md §4
    if (dp.window === "turn.discard" && options.some((o) => o.id === fallback && o.kind === "discard")) return fallback;
    // A SECRET pick is answered by policy, never by search: the masked
    // world holds another seat's pick only as "?", so a lookahead would be
    // simulating against an answer it cannot see. docs/malkavian-design.md §15.2
    if (options.some((o) => o.kind === "answerChoice" && o.params["secret"] === "1")) return fallback;
    // The window, not the option kinds: every transfer, crypt draw, and
    // influence-out is offered in this one window and nowhere else, and
    // their rivals in the same list (passing, a card, an ability) have to
    // be judged by the same judge.
    if (this.w.searchInfluence === 0 && dp.window === "turn.influence") return fallback;

    // The policy's opinion does two jobs: it is half the score, and it
    // ORDERS the candidates so a cap keeps the ones worth looking at.
    const scored = options
      .map((o) => ({ o, policy: this.policy.score(o, dp, view) }))
      .sort((a, b) => b.policy - a.policy);
    // The cap never drops the policy's own choice: it takes the last
    // place, or `lookahead: 0` would not be the policy.
    const cut = scored.splice(this.maxOptions);
    const dropped = cut.find((x) => x.o.id === fallback);
    if (dropped) scored.splice(-1, 1, dropped);

    // ONCE per decision, not once per option: every candidate must be
    // judged against the same deck, or the comparison measures the
    // shuffle instead of the move.
    const world = this.determinize(masked, dp.seat);
    const before = this.evaluate(world, dp.seat);
    /** Policy opinion plus the lookahead, or null for an option that was
     *  not simulated. */
    const total = (o: LegalOption, policy: number): number | null => {
      const after = this.simulate(world, dp, o);
      return after === null ? null : policy + this.w.lookahead * (after - before);
    };

    // SEEDED WITH THE POLICY'S OWN CHOICE, so the search must strictly
    // BEAT it to override it. Without this the two agents disagree on
    // every tie — the policy breaks ties on its seeded stream, this one
    // would break them by candidate order — and then `lookahead: 0` is
    // not the policy, which is the control every measurement here rests
    // on. Its own test caught exactly that.
    //
    // Simulated FIRST, and outside the work limit: everything else is
    // compared with it. It keeps its policy score if it can't be simulated.
    let bestId = fallback;
    this.steps = 0;
    this.stepCap = Infinity;
    this.outOfSteps = false;
    const seed = scored.find((x) => x.o.id === fallback);
    let best = seed ? (total(seed.o, seed.policy) ?? seed.policy) : -Infinity;
    // The rest in the policy's order, until the steps run out. ONLY A
    // SIMULATED OPTION CAN OVERRULE. On its policy score alone, an unsearched
    // one would win just when the policy's choice turned out to lose
    // something, with its own loss never looked at.
    this.stepCap = this.maxSteps;
    for (const { o, policy } of scored) {
      if (o.id === fallback) continue;
      const t = total(o, policy);
      if (t !== null && t > best) {
        best = t;
        bestId = o.id;
      }
    }
    if (this.outOfSteps) this.count("workLimit");
    this.record(options, fallback, bestId);
    return bestId;
  }

  /** Take one step of simulated work, or say that there are none left. */
  private step(): boolean {
    if (this.steps >= this.stepCap) {
      this.outOfSteps = true;
      return false;
    }
    this.steps++;
    return true;
  }

  /** Count one searched decision in `tally` and `overrules`. */
  private record(options: LegalOption[], policyId: string, chosenId: string): void {
    const kindOf = (id: string): string => options.find((o) => o.id === id)?.kind ?? "unknown";
    const from = kindOf(policyId);
    const row = (this.tally[from] ??= { decisions: 0, overruled: 0 });
    row.decisions++;
    if (chosenId === policyId) return;
    row.overruled++;
    const key = `${from}->${kindOf(chosenId)}`;
    this.overrules[key] = (this.overrules[key] ?? 0) + 1;
  }

  /**
   * Fill in this seat's OWN library with the cards it knows are in there.
   *
   * Owner ruling, 2026-09-06: "The AI should know what cards they have in
   * their deck." A player built their deck, so a simulated draw should
   * produce a card they might actually draw — not the blank the masking
   * leaves behind, which makes every simulated replacement draw worthless.
   *
   * It is a DETERMINIZATION, not knowledge: the library's ORDER is still
   * hidden (p. 14), so this assigns the remaining cards in a seeded
   * arbitrary order and any one simulation sees one plausible deck rather
   * than the real one. The remainder is the deck minus everything the
   * owner can see has left it — hand, ash heap, and cards in play.
   *
   * Nobody else's library is touched. Deck lists are private in VTES, so
   * an opponent's deck is exactly the thing this agent may not guess from
   * (docs/ai-v2-design.md §6).
   *
   * THE DICE ARE HIDDEN TOO. `redactFor` leaves the real `rngState` on the
   * copy, so a simulated coin flip would land the way the real one is
   * about to. The copy gets a position from this agent's own stream
   * instead, and every option in the decision shares it.
   * docs/ai-value-function-design.md §4.7
   */
  /** PUBLIC so its effect can be asserted directly: a determinization
   *  that silently did nothing would look exactly like one that did
   *  nothing useful. */
  determinize(masked: GameState, seat: SeatId): GameState {
    // Always a copy: `masked` belongs to the caller.
    const out = copyGame(masked);
    out.rngState = Math.floor(this.random() * 0x100000000);
    const s = masked.seats.find((x) => x.id === seat);
    if (!s?.deckList) return out;
    const left = new Map<string, number>();
    for (const name of s.deckList.library) left.set(name, (left.get(name) ?? 0) + 1);
    const spend = (name: string): void => {
      const n = left.get(name);
      if (n === undefined) return;
      if (n <= 1) left.delete(name);
      else left.set(name, n - 1);
    };
    for (const c of handCards(s)) spend(c.name);
    for (const c of s.ashHeap ?? []) spend(c.name);
    for (const p of s.permanents) spend(p.card.name);
    for (const m of s.minions) for (const p of m.attached) spend(p.card.name);

    const pool: string[] = [];
    for (const [name, n] of left) for (let i = 0; i < n; i++) pool.push(name);
    // Seeded, so a decision is reproducible: architecture principle 2
    // applies to the agent's own dice as much as to the engine's.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const mine = out.seats.find((x) => x.id === seat);
    if (!mine) return out;
    mine.library = mine.library.map((c, i) => ({ ...c, name: pool[i] ?? c.name }));
    return out;
  }

  /** The agent's own seeded stream — never `Math.random`, which would
   *  make a replay a lie (principle 2). */
  private random(): number {
    this.rng = (this.rng * 1664525 + 1013904223) >>> 0;
    return this.rng / 0x100000000;
  }

  /** Apply one option to a private copy and value the result. `null` if the
   *  simulation could not be run, or not to its end. */
  private simulate(masked: GameState, dp: DecisionPoint, o: LegalOption): number | null {
    if (!this.step()) return null;
    this.simulationsRun++;
    try {
      const end = this.play(masked, dp, o);
      if (typeof end === "string") {
        this.count(end);
        return null;
      }
      const value = this.evaluate(end.state, dp.seat) - this.unseenCallCost(masked, end.state);
      this.count(end.ending);
      return value;
    } catch {
      this.simulationFailures++;
      this.count("failed");
      return null;
    }
  }

  /**
   * What the simulation leaves out when a rival's action succeeds and would
   * call the referendum of a card that this seat can't see. The copy has no
   * card to call, so it calls nothing, and letting the action through would
   * look free. It costs what the policy makes of any rival's referendum that
   * it can't price: a guess from who called it, never from the card.
   * docs/laibon-design.md §8, wave K8
   */
  private unseenCallCost(masked: GameState, end: GameState): number {
    if (!hasUnseenCall(masked)) return 0;
    // Not one that Yawp Court's combat stopped: the real game calls none either.
    const uncalled = end.eventLog
      .slice(masked.eventLog.length)
      .some((e) => e.type === "ReferendumNotCalled" && e.notReady === undefined);
    return uncalled ? this.policy.unpricedRivalReferendum : 0;
  }

  /** Where one option leads on a private copy, or why nobody knows. */
  private play(
    masked: GameState,
    dp: DecisionPoint,
    o: LegalOption,
  ): { state: GameState; ending: Ending } | "notOffered" | "cutShort" {
    // The game's own registry, with its hand cards. Every copy shares the
    // game's `handPlay`, so this is a lookup (docs/hand-play-design.md §9.2).
    const registry = registryFor(masked, this.registry);
    let offer = this.offers.get(masked);
    if (!offer) {
      const seen = new VtesEngine(copyGame(masked), registry).decision();
      offer = { seq: seen?.seq ?? -1, ids: new Set(seen?.options.map((x) => x.id)) };
      this.offers.set(masked, offer);
    }
    // The masked state must be offering the same decision, or we would
    // be searching a different game than the one being played.
    if (offer.seq !== dp.seq || !offer.ids.has(o.id)) return "notOffered";
    const sim = new VtesEngine(copyGame(masked), registry);
    sim.choose(o.id);
    const ending = this.settle(sim, dp.seat);
    return ending === "cutShort" ? ending : { state: sim.state, ending };
  }

  private count(key: string): void {
    if (!this.explaining) this.counters[key] = (this.counters[key] ?? 0) + 1;
  }

  /**
   * Run the simulated game on until the action in flight has RESOLVED,
   * with every seat passing.
   *
   * WITHOUT THIS THE SEARCH SEES COSTS AND NOT BENEFITS, which is not a
   * tuning problem but the shape of the game: almost nothing in VTES pays
   * off at the moment it is chosen. Announcing a bleed transfers no pool
   * and locks the actor; playing a master spends the pool immediately and
   * returns its value over the next several turns. Evaluated one step
   * after the choice, every constructive move looks like a loss and
   * passing looks free.
   *
   * "Everyone passes" is a stated approximation, not a model of the
   * opponents: it is the branch where nobody reacts. It is also the only
   * branch this agent may legitimately explore, since it cannot see their
   * hands and so cannot know what they would answer with (§6).
   *
   * **WITH ONE EXCEPTION, and it is the one place in VTES where it is
   * legitimate: POLLING** (owner ruling, 2026-09-19;
   * docs/ai-vote-search-horizon-design.md §4). `finishActions` and
   * `modelBlocks` widen it on the same terms. See `settleChoice`.
   *
   * The limit is what ends a policy that keeps finding something to do.
   */
  private settle(sim: VtesEngine, me: SeatId, limit = 150): Ending {
    for (let i = 0; i < limit; i++) {
      const dp = sim.decision();
      if (!dp) return "resolved";
      // Stop as soon as nothing is in flight: the action has resolved and
      // anything further is the next decision, not this one's consequence.
      //
      // A REFERENDUM COUNTS AS IN FLIGHT, and it did not before — which
      // is why a cast vote used to be evaluated at the cast rather than
      // at the tally, leaving both directions identical and the whole
      // lookahead contributing nothing to a vote (§1). It is the same
      // argument as the rest of this comment: almost nothing in VTES pays
      // off at the moment it is chosen.
      const busy = sim.state.frames.some(
        (f) =>
          f.kind === "action" ||
          f.kind === "combat" ||
          f.kind === "cardPlay" ||
          f.kind === "referendum",
      );
      if (!busy) return "resolved";
      const choice = this.settleChoice(sim, dp, me);
      if (choice === null) {
        if (dp.window === "combat.chooseStrike") return "stoppedAtStrike";
        return dp.seat === me ? "stoppedAtMyChoice" : "stoppedAtRivalChoice";
      }
      if (!this.step()) return "cutShort";
      sim.choose(choice);
    }
    return "settleLimit";
  }

  /**
   * What the simulated table does at one decision: pass, except at
   * another seat's POLLING decision, where it votes, and where a switch
   * below says otherwise.
   *
   * THIS IS THE PROJECT'S FIRST OPPONENT MODEL, and it is narrow on
   * purpose. `ai-v2-design.md` §6 called modelling a reply unsolved
   * because a reply normally depends on a hidden hand. **Polling is the
   * exception**: a vote is decided from the referendum's declared terms,
   * the seating, and pool totals — all of it face up — so computing what
   * another seat would do is a model of a rational player rather than a
   * peek at their cards.
   *
   * Three properties keep it honest:
   *
   *  - it runs the SAME policy formula the seat itself would use, from
   *    `viewFor(sim.state, thatSeat)` — one formula, one place;
   *  - the state it reads is **already redacted for the SEARCHER**, so a
   *    modelled opponent is given no more than the searcher can see and
   *    usually less (their own hand is blanked to them). The model can
   *    only ever be more ignorant than the real player, never better
   *    informed, which is the safe direction;
   *  - it models what the FACE-UP BOARD decides: votes, and with the
   *    switches on, blocks, strikes, and questions that must be answered.
   *    The modelled seat never plays a card, so nothing here can invent a
   *    reaction out of a hand nobody can see. A card it was shown to hold
   *    is no exception.
   *
   * MY OWN decisions are different: I know my hand, so with `finishActions`
   * my policy plays it. Always by `score`, never `decide`: `decide` draws
   * on the tie-breaking stream, and `lookahead: 0` would stop being the
   * policy.
   *
   * Known false-positive mode, stated rather than hidden: a vote-granting
   * card played later from a hand nobody can see can change an outcome
   * this model called. That is the same limit `castVote.decided` carries
   * (docs/ai-vote-economy-design.md §4), and the same reason this drives
   * an evaluation rather than a rule.
   */
  private settleChoice(sim: VtesEngine, dp: DecisionPoint, me: SeatId): string | null {
    const pass = dp.options.find((o) => o.kind === "pass");
    if (dp.seat !== me && dp.window === "referendum.polling") {
      const votes = dp.options.filter((o) => o.kind === "castVote");
      if (votes.length > 0) {
        const bestId = this.prefer(sim, dp, votes);
        if (bestId !== null) {
          if (bestId !== pass?.id) this.count("modelledVotes");
          return bestId;
        }
      }
    }
    if (dp.seat !== me && this.w.modelBlocks !== 0) {
      const blocks = dp.options.filter((o) => o.kind === "declareBlock");
      const bestId = blocks.length > 0 ? this.prefer(sim, dp, blocks) : null;
      if (bestId !== null && bestId !== pass?.id) {
        this.count("modelledBlocks");
        return bestId;
      }
    }
    if (this.w.finishActions === 0) return pass?.id ?? null;
    // A secret pick is as unsearchable here as it is in `decide`.
    if (dp.options.some((o) => o.kind === "answerChoice" && o.params["secret"] === "1")) {
      return pass?.id ?? null;
    }
    // What a bot may answer with at all, as the transport asks it.
    const open = botOptions(sim.state, sim.registry, dp.options);
    if (dp.seat === me) return this.prefer(sim, dp, open);
    if (pass) return pass.id;
    // A rival that must answer: strike, or settle a question. A strike is
    // its hands or an ability of a card in play, so leaving out the hand
    // leaves exactly what the table can see.
    return this.prefer(sim, dp, open.filter((o) => o.kind !== "playCard"));
  }

  /**
   * The best of `options` by the deciding seat's own formula and view.
   *
   * Seeded with PASSING, so an option has to beat declining to be taken,
   * the same shape as the search's own fallback seeding. With no pass, the
   * first option stands until something beats it. Null for no options.
   */
  private prefer(sim: VtesEngine, dp: DecisionPoint, options: LegalOption[]): string | null {
    const view = viewFor(sim.state, dp.seat);
    const first = dp.options.find((o) => o.kind === "pass") ?? options[0];
    if (!first) return null;
    let bestId = first.id;
    let best = this.policy.score(first, dp, view);
    for (const o of options) {
      const s = this.policy.score(o, dp, view);
      if (s > best) {
        best = s;
        bestId = o.id;
      }
    }
    return bestId;
  }

  private fittedValue(state: GameState, me: SeatId): number {
    const f = features(state, me);
    const scored = f.victoryPoints * this.w.victoryPoints;
    if (f.ousted) return scored + this.w.ousted;
    let more = fit.intercept;
    for (const [name, weight] of Object.entries(fit.weights)) {
      if (name !== "victoryPoints") more += weight * f[name as FeatureName];
    }
    return scored + this.w.fitted * fit.policyUnitsPerVictoryPoint * more;
  }

  /** `evaluate` taken apart, in units of the final score: how much of it is
   *  pool, how much the prey's pool, and so on. */
  private valueParts(state: GameState, me: SeatId): Record<ValueTerm, number> {
    const f = features(state, me);
    const parts = {} as Record<ValueTerm, number>;
    for (const [term, names] of Object.entries(VALUE_TERMS) as Array<[ValueTerm, FeatureName[]]>) {
      parts[term] = this.w.lookahead * this.w[term] * names.reduce((n, name) => n + f[name], 0);
    }
    const mine = state.seats.find((s) => s.id === me);
    parts.contestedTitle =
      this.w.lookahead * this.w.contestedTitle * (mine ? contestedTitles(state, mine) : 0);
    return parts;
  }

  /** What this position is worth to `me`. */
  private evaluate(state: GameState, me: SeatId): number {
    const w = this.w;
    const mine = state.seats.find((s) => s.id === me);
    if (!mine) return w.ousted;
    if (w.fitted !== 0) return this.fittedValue(state, me);
    let v = mine.victoryPoints * w.victoryPoints + mine.pool * w.pool + handCount(state, me) * w.hand;
    if (mine.ousted) v += w.ousted;
    for (const m of mine.minions) {
      if (m.inTorpor) continue;
      v += m.capacity * w.board + m.blood * w.blood + m.attached.length * w.inPlay;
    }
    const titles = contestedTitles(state, mine);
    if (titles > 0) v += titles * w.contestedTitle;
    v += mine.permanents.length * w.inPlay + (mine.contested?.length ?? 0) * w.contested;
    for (const u of mine.uncontrolled) v += u.counters * w.uncontrolled;
    // The SAME ring walk the policy uses (src/ai/seats.ts). These were
    // two implementations of one question until 2026-09-18.
    const prey = preyOf(state, me);
    const predator = predatorOf(state, me);
    if (prey && prey !== me) {
      v += (state.seats.find((s) => s.id === prey)?.pool ?? 0) * w.preyPool;
    }
    if (predator && predator !== me && predator !== prey) {
      v += (state.seats.find((s) => s.id === predator)?.pool ?? 0) * w.predatorPool;
    }
    return v;
  }
}
