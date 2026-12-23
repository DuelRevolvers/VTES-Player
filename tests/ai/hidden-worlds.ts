/**
 * A second table that one seat can't tell from the first, for the tests that
 * ask whether an agent's answer depends on something hidden from it
 * (docs/ai-value-function-design.md §6.2). Not a test file itself.
 */

import { SearchAgent, type SearchOptions } from "../../src/ai/search.ts";
import type { PlayerView } from "../../src/engine/agent.ts";
import { openHandsFor } from "../../src/engine/derived.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { GameEvent, GameState, SeatId } from "../../src/engine/state.ts";
import { sightOf } from "../../src/engine/wire.ts";

/** A small seeded generator for the tests' own shuffles. */
export function dice(seed: number): (n: number) => number {
  let x = seed >>> 0;
  return (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 0x100000000) * n);
  };
}

export function shuffled<T>(cards: T[], roll: (n: number) => number): T[] {
  const out = [...cards];
  for (let i = out.length - 1; i > 0; i--) {
    const j = roll(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface OtherWorld {
  state: GameState;
  /** Text from that world, with its card ids turned back into this one's. */
  inOurIds: (text: string) => string;
}

export interface OtherWorldOptions {
  /**
   * Go past what a reshuffle can change: deal the rivals' hidden cards among
   * ALL the rivals, since what a deck holds is private too; give every card
   * in the game a new id, a public one included, because its number is a
   * place in a deck list; and rewrite what this seat never saw of the two
   * logs, by the rule the wire masks a remote player's log with.
   */
  thorough?: boolean;
}

/**
 * The same table as `seat` sees it, with every fact it can't see redealt.
 *
 * The cards in hidden places are dealt out again among those places: a
 * rival's hand with its library, its uncontrolled region with its crypt,
 * and this seat's own library and crypt. Then every hidden card gets a new
 * id, everywhere the id appears, because a real one such as `A-lib-12` is
 * a position in the deck list (§6.2). A card this seat was legally shown
 * keeps its place and its id, and so does an open hand: those it knows.
 */
export function otherWorld(
  state: GameState,
  seat: SeatId,
  seed: number,
  { thorough = false }: OtherWorldOptions = {},
): OtherWorld {
  const roll = dice(seed);
  const out = structuredClone(state);
  const known = new Set(state.knowledge?.[seat] ?? []);
  const open = openHandsFor(state, seat);
  const hidden: string[] = [];
  type Place<T> = { card: T; put: (c: T) => void };
  /** Deal the cards in these places out again. The id stays with the
   *  PLACE, so the logs still name the right one; it is renamed below. */
  const redeal = <T extends { id: string }>(places: Place<T>[]): void => {
    const free = places.filter((p) => !known.has(p.card.id));
    const cards = shuffled(free.map((p) => p.card), roll);
    free.forEach((p, i) => {
      hidden.push(p.card.id);
      // Whose it is goes with the place as well.
      const { id, owner, controller } = p.card as T & { owner?: SeatId; controller?: SeatId };
      p.put({
        ...cards[i]!,
        id,
        ...(owner !== undefined ? { owner } : {}),
        ...(controller !== undefined ? { controller } : {}),
      });
    });
  };
  const pile = <T extends { id: string }>(cards: T[]): Place<T>[] =>
    cards.map((card, i) => ({ card, put: (c: T): void => void (cards[i] = c) }));
  const region = (s: GameState["seats"][number]) =>
    s.uncontrolled.map((u) => ({
      card: u.card,
      put: (c: typeof u.card): void => void (u.card = c),
    }));
  const faceDownStores = (s: GameState["seats"][number]) =>
    [...s.permanents, ...s.minions.flatMap((m) => m.attached)].flatMap((p) =>
      p.stored && !p.storedFaceUp ? pile(p.stored) : [],
    );
  const libraryPlaces = (s: GameState["seats"][number]) => [
    ...(s.id !== seat && !open.includes(s.id) ? pile(s.hand) : []),
    ...pile(s.library),
    ...(thorough && s.id !== seat ? faceDownStores(s) : []),
  ];
  const cryptPlaces = (s: GameState["seats"][number]) => [
    ...(s.id !== seat ? region(s) : []),
    ...pile(s.crypt),
  ];
  const tables = thorough
    ? [out.seats.filter((s) => s.id === seat), out.seats.filter((s) => s.id !== seat)]
    : out.seats.map((s) => [s]);
  for (const seats of tables) {
    redeal(seats.flatMap(libraryPlaces));
    redeal(seats.flatMap(cryptPlaces));
  }
  out.rngState = roll(0x100000000);
  if (thorough) rewriteLogs(out, seat, roll);

  const CARD = /\b[A-D]-(?:lib-|c)\d+\b/g;
  if (thorough) {
    for (const id of JSON.stringify(out).match(CARD) ?? []) hidden.push(id);
  }
  const renamed = [...new Set(hidden)];
  // The new numbers are shuffled, so they say nothing, not even by order.
  const numbers = shuffled(renamed.map((_, i) => 1000 + i), roll);
  const ours = new Map<string, string>();
  const theirs = new Map<string, string>();
  renamed.forEach((id, i) => {
    const alias = id.replace(/\d+$/, String(numbers[i]!));
    theirs.set(id, alias);
    ours.set(alias, id);
  });
  const rename = (text: string, names: Map<string, string>): string =>
    text.replace(CARD, (id) => names.get(id) ?? id);
  return {
    state: JSON.parse(rename(JSON.stringify(out), theirs)) as GameState,
    inOurIds: (text) => rename(text, ours),
  };
}

/** Everything in the logs that `seat` never saw says something else here. */
function rewriteLogs(out: GameState, seat: SeatId, roll: (n: number) => number): void {
  const other = (): string => `Hidden card ${roll(1000)}`;
  out.eventLog = out.eventLog.map((e): GameEvent => {
    const sight = sightOf(e);
    if (sight === "public" || sight.saw(e, seat)) return e;
    const rec: Record<string, unknown> = { ...e };
    for (const f of sight.ids) {
      const v = rec[f];
      // Too high for a real deck, so it names no card in the game.
      const fake = (): string => `${seat}-lib-${500 + roll(400)}`;
      rec[f] = Array.isArray(v) ? v.map(fake) : fake();
    }
    if (!sight.nameHidden || sight.nameHidden(e)) for (const f of sight.names) rec[f] = other();
    return rec as unknown as GameEvent;
  });
  out.commandLog = out.commandLog.map((c) =>
    c.seat === seat ? c : { ...c, option: `hidden:${roll(1000)}` },
  );
}

/** What a search agent made of one option: the policy's score, the value of
 *  the position before, and the value after (null: not simulated). */
export type OptionScore = [policy: number, before: number, after: number | null];

/** The private parts of `SearchAgent` that hold its arithmetic. */
interface Insides {
  policy: { score: (o: LegalOption, dp: DecisionPoint, view: PlayerView) => number };
  simulate: (world: GameState, dp: DecisionPoint, o: LegalOption) => number | null;
  evaluate: (state: GameState, me: SeatId) => number;
}

/**
 * A search agent that writes down every option's score, not only its choice.
 *
 * It wraps the agent's own methods, so there is no second copy of the
 * arithmetic here to drift from the first.
 */
export class ScoredAgent extends SearchAgent {
  scores = new Map<string, OptionScore>();
  private asked: DecisionPoint | null = null;
  private before: number | null = null;

  constructor(opts: SearchOptions) {
    super(opts);
    const inner = this as unknown as Insides;
    const { simulate, evaluate } = inner;
    const score = inner.policy.score.bind(inner.policy);
    inner.policy.score = (o, dp, view) => {
      const s = score(o, dp, view);
      if (dp === this.asked) this.scores.set(o.id, [s, NaN, null]);
      return s;
    };
    inner.evaluate = (state, me) => {
      const v = evaluate.call(this, state, me);
      this.before ??= v;
      return v;
    };
    inner.simulate = (world, dp, o) => {
      const after = simulate.call(this, world, dp, o);
      this.scores.set(o.id, [this.scores.get(o.id)![0], this.before!, after]);
      return after;
    };
  }

  override decide(
    dp: DecisionPoint,
    options: LegalOption[],
    view: PlayerView,
    masked?: GameState,
  ): string {
    this.scores = new Map();
    this.asked = dp;
    this.before = null;
    return super.decide(dp, options, view, masked);
  }

  /** Every option's score as text, one per line, in the order asked. */
  sheet(options: LegalOption[]): string {
    return options.map((o) => `${o.id} = ${JSON.stringify(this.scores.get(o.id) ?? null)}`).join("\n");
  }
}
