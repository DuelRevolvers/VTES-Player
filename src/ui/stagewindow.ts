/**
 * THE COMBAT AND REFERENDUM WINDOWS (docs/meialua-ideas-design.md §3.10,
 * §3.11): what the window over the table shows, decided here and drawn by
 * `render.ts`.
 *
 * DERIVED ON EVERY PAINT, NEVER STORED. A window is scoped to a live frame,
 * and it closes the moment that frame leaves the stack (owner, December 4,
 * 2026, §12 question 15): `stageWindowFor` returns null, so nothing has to
 * remember to close it.
 *
 * IT NEVER HIDES A LEGAL MOVE. The window covers the table area, so every
 * option the decision draws on a table card (`actionsByTableCard`) is
 * listed on its combatant or in `covered`, and the window's footer draws
 * both as buttons. The same option ids, from the one `DecisionPoint`: nothing here asks a rules question.
 *
 * IT SHOWS NOTHING NEW. The combatants, the cards on them and the cards
 * played are face up; a guest's state is already masked by `wire.ts`.
 */

import type {
  BlockSide,
  CombatFrame,
  DecisionPoint,
  GameState,
  LegalOption,
  MinionId,
  MinionState,
  PermanentInPlay,
  ReferendumFrame,
  SeatId,
  Strike,
} from "../engine/index.ts";
import {
  PRISCI_BLOCK_VOTES,
  capacityOf,
  damageToCome,
  findMinion,
  isOwnCard,
  prisciBlock,
  referendumPasses,
  referendumTally,
  unownedVotesIn,
  votesNotCast,
} from "../engine/index.ts";
import { chainFor, type ChainLink } from "./chain.ts";
import { trackerFor, type Tracker } from "./steps.ts";

/** One combatant, as the combat window draws it. */
export interface CombatSide {
  role: "acting" | "opposing";
  id: MinionId;
  seat: SeatId;
  /** Null when the minion left the table mid-combat ("left combat"). A
   *  derived read must be total, so this is `findMinion`, never
   *  `getMinion`. */
  minion: MinionState | null;
  name: string;
  /** A vampire's capacity, for its blood pips; null for an ally, whose
   *  life is its blood. */
  capacity: number | null;
  /** The cards on it the table draws as its own: equipment, retainers and
   *  attached masters. Not its own crypt ability, whose card id is the
   *  minion's id (`isSelfEntry` in `render.ts`). */
  attached: PermanentInPlay[];
  /** Its strike this round, by name; null before it chooses one. */
  strike: string | null;
  /** Damage waiting to land on it. */
  damage: { amount: number; aggravated: boolean }[];
  /** The options the decision draws on this minion or a card on it. */
  options: LegalOption[];
}

export type StageWindow =
  | {
      kind: "combat";
      /** Which window this is, for the Minimize state (`render.ts` keeps
       *  none; the loop keeps the key it minimized). */
      key: string;
      frame: CombatFrame;
      /** "Combat · Round 2 · Close range". */
      header: string;
      tracker: Tracker | null;
      sides: [CombatSide, CombatSide];
      /** The cards played in this combat: 3.3's `inCombat` links. */
      chain: ChainLink[];
      /** Every other option on a table card, which the window covers. */
      covered: LegalOption[];
    }
  | {
      kind: "referendum";
      key: string;
      frame: ReferendumFrame;
      /** "Kine Resources Contested · called by Alice". */
      header: string;
      tracker: Tracker | null;
      tally: VoteTally;
      /** A row for each seat still in the game. */
      seats: SeatVotes[];
      covered: LegalOption[];
    };

/** Votes from one source, as a row reads them: "Bob's Prince 2". */
export interface VoteSourceCount {
  label: string;
  count: number;
}

/** One seat's votes, each direction split by source. */
export interface SeatVotes {
  seat: SeatId;
  for: VoteSourceCount[];
  against: VoteSourceCount[];
  /** Votes the whole table can see this seat could still cast. */
  notCast: VoteSourceCount[];
  totals: { for: number; against: number; notCast: number };
}

/**
 * The referendum's running tally (§3.11).
 *
 * `for` and `against` are THE tally (`referendumTally` in `derived.ts`),
 * the one `resolveReferendum` makes, so they include the votes no
 * Methuselah casts (Urban Jungle, National Guard Support's counters), and
 * `wouldPass` is its pass test (`referendumPasses`: ties fail, p. 28). The
 * window and the result can't disagree.
 *
 * `notCast` counts only votes the whole table can see: each vampire that
 * could still vote and hasn't, the Edge, a Methuselah's card-granted
 * votes, and the calling card's vote (`votesNotCast`, the count
 * `referendumDecided` makes), and the prisci block's 3 while the block
 * abstains and a ballot could still move it. Cards in hand and votes bought
 * with blood can add more, so the window never says a referendum is settled.
 */
export interface VoteTally {
  for: number;
  against: number;
  notCast: number;
  /** The votes no Methuselah casts, already inside `for` and `against`. */
  unowned: { for: number; against: number };
  /** The prisci block (p. 40), its votes already inside `for` and `against`.
   *  Null when no ballot is cast or could be. */
  block: BlockVotes | null;
  wouldPass: boolean;
}

/** The prisci sub-referendum, as the window's own row draws it: the ballots
 *  each way by vampire, which way they send the block, and its votes.
 *  docs/ballots-design.md §2 */
export interface BlockVotes {
  side: BlockSide;
  votes: { for: number; against: number };
  /** BALLOTS, not votes, labeled "Bob: Bronwen". */
  ballots: { for: VoteSourceCount[]; against: VoteSourceCount[]; notCast: VoteSourceCount[] };
}

/**
 * The innermost combat or referendum frame, and its place on the stack.
 * The stack's inner end is `frames.at(-1)` (`top()` in the engine), so a
 * walk from the end finds it. The strips read the OUTERMOST frame of each
 * kind (`state.frames.find`), which is why this one is deliberate.
 */
export function innerStageFrame(
  state: GameState,
): { frame: CombatFrame | ReferendumFrame; index: number } | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "combat" || f.kind === "referendum") return { frame: f, index: i };
  }
  return null;
}

/** Which window the stack would open, as the loop remembers a Minimize:
 *  the frame's kind and its place on the stack. Null when neither a combat
 *  nor a referendum is open, which is when a Minimize is forgotten. */
export function stageWindowKey(state: GameState): string | null {
  const inner = innerStageFrame(state);
  return inner ? `${inner.frame.kind}:${inner.index}` : null;
}

/** Each option once, in the order first met. One option can be indexed
 *  under two cards (`useEntryAction`: its source and its minion). */
function uniqueOptions(lists: Iterable<LegalOption[]>): LegalOption[] {
  const seen = new Set<string>();
  const out: LegalOption[] = [];
  for (const list of lists) {
    for (const o of list) {
      if (seen.has(o.id)) continue;
      seen.add(o.id);
      out.push(o);
    }
  }
  return out;
}

/** A minion that left play is in its owner's ash heap under its own card
 *  id; that is where its name still is. */
function nameOfGone(state: GameState, id: MinionId): string {
  for (const s of state.seats) {
    const card = (s.ashHeap ?? []).find((c) => c.id === id);
    if (card) return card.name;
  }
  return id;
}

const RANGE_LABEL: Record<CombatFrame["range"], string> = {
  close: "Close range",
  long: "Long range",
};

/** The strike this side has chosen, a strike card played for its maneuver
 *  included: the card is face up, and it's the strike they'll make (p. 29). */
export function strikeShown(cf: CombatFrame, side: "acting" | "opposing"): Strike | null {
  return cf.strikes[side] ?? cf.heldStrike?.[side] ?? null;
}

function combatSide(
  state: GameState,
  cf: CombatFrame,
  role: "acting" | "opposing",
  table: ReadonlyMap<string, LegalOption[]>,
): CombatSide {
  const id = role === "acting" ? cf.acting : cf.opposing;
  const seat = role === "acting" ? cf.actingSeat : cf.opposingSeat;
  const m = findMinion(state, id);
  const attached = m ? m.attached.filter((p) => !isOwnCard(m, p.card.id)) : [];
  const keys = [id, ...attached.map((p) => p.card.id)];
  const strike = strikeShown(cf, role);
  return {
    role,
    id,
    seat,
    minion: m,
    name: m ? m.name : nameOfGone(state, id),
    capacity: m && m.kind === "vampire" ? capacityOf(m) : null,
    attached,
    strike: strike ? (strike.name ?? strike.source) : null,
    damage: damageToCome(cf)
      .filter((d) => d.minion === id)
      .map((d) => ({ amount: d.amount, aggravated: d.aggravated })),
    options: uniqueOptions(keys.map((k) => table.get(k) ?? [])),
  };
}

/**
 * The window for the innermost combat or referendum on the stack, or null
 * when neither is open.
 *
 * `table` is the decision's options indexed by the table card they are
 * about (`actionsByTableCard` in `render.ts`, empty when this client isn't
 * the one deciding). Whatever the window doesn't draw on a combatant goes
 * to `covered`, so no option on a covered card is lost.
 */
export function stageWindowFor(
  state: GameState,
  dp: DecisionPoint | null,
  you: SeatId | null,
  table: ReadonlyMap<string, LegalOption[]>,
): StageWindow | null {
  const inner = innerStageFrame(state);
  if (!inner) return null;
  const key = stageWindowKey(state)!;
  const all = uniqueOptions(table.values());
  if (inner.frame.kind === "combat") {
    const cf = inner.frame;
    const sides: [CombatSide, CombatSide] = [
      combatSide(state, cf, "acting", table),
      combatSide(state, cf, "opposing", table),
    ];
    const drawn = new Set(sides.flatMap((s) => s.options.map((o) => o.id)));
    return {
      kind: "combat",
      key,
      frame: cf,
      header: `Combat · Round ${cf.round} · ${RANGE_LABEL[cf.range]}`,
      tracker: trackerFor(cf, dp, you),
      sides,
      chain: chainFor(state).filter((l) => l.inCombat),
      covered: all.filter((o) => !drawn.has(o.id)),
    };
  }
  const rf = inner.frame;
  const what = rf.variant === "bloodHunt" ? "Blood hunt" : (rf.cardName ?? "Referendum");
  const { tally, seats } = votesFor(state, rf);
  return {
    kind: "referendum",
    key,
    frame: rf,
    header: `${what} · called by ${rf.caller}`,
    tracker: trackerFor(rf, dp, you),
    tally,
    seats,
    // A vote on a vampire, or a cancel, is drawn on the table card the
    // window covers, so all of them are listed for its footer.
    covered: all,
  };
}

/**
 * WHERE A VOTE TOTAL COMES FROM (§3.9): the votes cast each way, by group
 * (a vampire, a card, the Edge), across every seat. The same rows the
 * referendum window draws, merged, so the minimized strip's hover and the
 * window can never count differently.
 */
export function voteBreakdown(
  state: GameState,
  rf: ReferendumFrame,
): { for: VoteSourceCount[]; against: VoteSourceCount[] } {
  const out = { for: [] as VoteSourceCount[], against: [] as VoteSourceCount[] };
  for (const row of votesFor(state, rf).seats) {
    for (const e of row.for) addTo(out.for, `${row.seat}: ${e.label}`, e.count);
    for (const e of row.against) addTo(out.against, `${row.seat}: ${e.label}`, e.count);
  }
  // The prisci block's votes are nobody's, so they are in no seat's row.
  const block = prisciBlock(rf).votes;
  if (block.for > 0) addTo(out.for, "the prisci block", block.for);
  if (block.against > 0) addTo(out.against, "the prisci block", block.against);
  return out;
}

/** A vote source in words. `source` is the engine's key: a minion id,
 *  "edge", "caller", `grant:<card>`, `card:<card>`, `blood:<minion>`,
 *  `ownblood:<minion>`, `ballot:<minion>`, `hunted:<minion>` or
 *  `table:<card>:<seat>`. */
function sourceLabel(state: GameState, rf: ReferendumFrame, source: string): string {
  // Only the prisci block's row draws these, and it says they're ballots.
  if (source.startsWith("ballot:")) return sourceLabel(state, rf, source.slice("ballot:".length));
  if (source === "edge") return "the Edge";
  if (source === "caller") return "calling card";
  const grant = /^grant(?:For|Against)?:(.+)$/.exec(source);
  if (grant) return rf.voteGrants[grant[1]!]?.name ?? "a card";
  if (source.startsWith("card:")) return "card from hand";
  const bought = /^(?:own)?blood:(.+)$/.exec(source);
  if (bought) {
    const id = bought[1]!;
    return `${findMinion(state, id)?.name ?? nameOfGone(state, id)}, with blood`;
  }
  // Ilyana Ravidovich's votes are her controller's, a block apart from any
  // votes of her own, so the two never share a label.
  // docs/hand-play-design.md §14.17.20
  if (source.startsWith("hunted:")) {
    const id = source.slice("hunted:".length);
    return `${findMinion(state, id)?.name ?? nameOfGone(state, id)}'s ability`;
  }
  // Vox Senis: each Methuselah's vote from a card face up on the table, or
  // in an ash heap by now.
  if (source.startsWith("table:")) {
    const cards = state.seats.flatMap((s) => [...s.permanents.map((p) => p.card), ...(s.ashHeap ?? [])]);
    return cards.find((c) => source.startsWith(`table:${c.id}:`))?.name ?? "a card";
  }
  return findMinion(state, source)?.name ?? nameOfGone(state, source);
}

/** Add `count` under `label`, keeping the order labels first appear. */
function addTo(list: VoteSourceCount[], label: string, count: number): void {
  const at = list.find((e) => e.label === label);
  if (at) at.count += count;
  else list.push({ label, count });
}

const sum = (list: VoteSourceCount[]): number => list.reduce((n, e) => n + e.count, 0);

/**
 * The tally and the seat rows. Not cast walks the engine's own enumeration
 * of vote sources (`votesNotCast`) with no hand cards, and leaves out blood
 * purchases, which are repeatable and so have no fixed size: both can add
 * votes the window doesn't count.
 */
function votesFor(
  state: GameState,
  rf: ReferendumFrame,
): { tally: VoteTally; seats: SeatVotes[] } {
  const cast = referendumTally(state, rf);
  const uncast = votesNotCast(
    state,
    rf,
    () => false,
    (source) => !source.startsWith("blood:"),
  );
  const seats: SeatVotes[] = state.seats
    .filter((s) => !s.ousted)
    .map((s) => {
      const row: SeatVotes = {
        seat: s.id,
        for: [],
        against: [],
        notCast: [],
        totals: { for: 0, against: 0, notCast: 0 },
      };
      for (const v of rf.votes) {
        if (v.seat !== s.id) continue;
        addTo(v.inFavor ? row.for : row.against, sourceLabel(state, rf, v.source), v.count);
      }
      for (const u of uncast.sources) {
        // Ballots aren't votes: they have the prisci block's row.
        if (u.seat !== s.id || u.ballot) continue;
        // A source that could go either way is one block of votes: the
        // larger of its two sizes, never both.
        addTo(row.notCast, sourceLabel(state, rf, u.source), Math.max(u.for, u.against));
      }
      row.totals = { for: sum(row.for), against: sum(row.against), notCast: sum(row.notCast) };
      return row;
    });
  const now = prisciBlock(rf);
  const ballots: BlockVotes["ballots"] = { for: [], against: [], notCast: [] };
  for (const b of rf.ballots ?? []) {
    addTo(b.inFavor ? ballots.for : ballots.against, `${b.seat}: ${sourceLabel(state, rf, b.source)}`, b.count);
  }
  for (const u of uncast.sources) {
    if (u.ballot) addTo(ballots.notCast, `${u.seat}: ${sourceLabel(state, rf, u.source)}`, Math.max(u.for, u.against));
  }
  const inPlay = ballots.for.length + ballots.against.length + ballots.notCast.length > 0;
  // While the block abstains, any ballot still to come sends its votes one way.
  const blockNotCast = now.side === "abstain" && ballots.notCast.length > 0 ? PRISCI_BLOCK_VOTES : 0;
  return {
    tally: {
      for: cast.for,
      against: cast.against,
      notCast: seats.reduce((n, r) => n + r.totals.notCast, 0) + blockNotCast,
      unowned: unownedVotesIn(state, rf),
      block: inPlay ? { side: now.side, votes: now.votes, ballots } : null,
      wouldPass: referendumPasses(rf, cast),
    },
    seats,
  };
}
