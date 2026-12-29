/**
 * STAND-IN CARD IDS ON THE WIRE (docs/stand-in-ids-design.md).
 *
 * A dealt card's ID is its place in the deck list (`Bob-lib-37`), so an
 * ID a peer can read is a card a peer can name whenever the list is
 * public — and it is, for every precon. `redactFor` blanks names and keeps
 * IDs, because the bots need the real ones (§3.1). This module is the
 * step AFTER `redactFor`, on the host's send path only: it rewrites every
 * card ID in what one viewer is sent, and masks the event log by a rule
 * each event type declares.
 *
 * Three stand-ins (§3.3):
 *  - a STABLE alias, `k:` and random hex, handed in by the caller (this
 *    module draws no randomness: the seeded RNG must not be touched, and a
 *    pure function is what the tests can pin);
 *  - a POSITIONAL alias, `p:<seat>:<zone>:<index>`, for a card face down to
 *    the viewer, in its pile and in the viewer's own options — only its
 *    place, recomputed on every send, so it follows nothing;
 *  - the PLACEHOLDER `?`, for a face-down card anywhere else.
 *
 * WHO decides what is face down: `redactFor`, and nothing here asks again
 * (§3.2). A card is face down to a viewer exactly when `isFaceDown` says so
 * of the copy that viewer was dealt.
 *
 * HOW IDS ARE FOUND: not by a list of fields — a list misses the field
 * somebody adds next. Every string the walk meets is searched for every
 * real ID, whole or inside a longer string (an option ID, a JSON param, a
 * label), and so is every object key.
 */

import { isFaceDown } from "./agent.ts";
import type { DecisionPoint } from "./options.ts";
import type {
  CardInstance,
  GameEvent,
  GameState,
  HandCardDef,
  HandVampireDef,
  MinionState,
  SeatId,
} from "./state.ts";

/** Who a message is for. `null` is a spectator: no seat, sees no hand. */
export type Viewer = SeatId | null;

/** What a hidden card is called outside its pile, and in a log line about
 *  a card the viewer did not see. The same for every card, so two of them
 *  can never be told apart. */
export const PLACEHOLDER = "?";

/** The host's side of the aliases: every real ID the game has dealt, and
 *  the stable alias of each. Kept by `AliasBook` (src/net/aliases.ts). */
export interface StandIns {
  readonly ids: ReadonlySet<string>;
  stable(id: string): string;
}

// ---------------------------------------------------------------------------
// Which events show their card to whom (§3.4)
// ---------------------------------------------------------------------------

type EventOf<K extends GameEvent["type"]> = Extract<GameEvent, { type: K }>;
type Field<E> = Exclude<keyof E, "type"> & string;

/**
 * An event about a card some viewer did not see.
 *
 * A viewer `saw` fails gets the placeholder in every `ids` field and, when
 * the name was hidden too, in every `names` field. Everything else in the
 * event is public and keeps its stable aliases.
 */
export interface HiddenSight<E> {
  saw: (e: E, viewer: Viewer) => boolean;
  ids: readonly Field<E>[];
  names: readonly Field<E>[];
  /** Absent: the `names` are hidden whenever the ID is. */
  nameHidden?: (e: E) => boolean;
  /**
   * The card goes somewhere face down, so it takes a NEW stable alias here:
   * nothing logged before this event can be matched to anything after it.
   * Without this, a card put back into a hand and later played again would
   * be recognisable as the same copy, which no player at a real table could
   * tell. Applied only when somebody did not see the event.
   */
  rekey: boolean;
}

export type Sight<E> = "public" | HiddenSight<E>;

const PUBLIC = "public" as const;
const bySeat = (e: { seat: SeatId }, v: Viewer): boolean => e.seat === v;
const nobody = (): boolean => false;

/**
 * EVERY event type declares, and there is no default: a new type is a
 * compile error here until somebody decides who saw its card (the
 * `referendumPolarity` treatment). Confirmed against every emitter on
 * December 4, 2026; the doc's §3.4 records the readings.
 */
export const EVENT_SIGHT: { [K in GameEvent["type"]]: Sight<EventOf<K>> } = {
  TurnBegan: PUBLIC,
  ActionAnnounced: PUBLIC,
  CardPlayed: PUBLIC,
  CardResolved: PUBLIC,
  CardCanceled: PUBLIC,
  // The card was face up as it was played, and so was its minion.
  CardFailed: PUBLIC,
  // Draws: only the drawer knows what they drew — even with an open hand,
  // where the card is visible in the hand but the log still says "a card"
  // (§3.4). A fresh alias, so the drawn card cannot be matched to the card
  // that went into the library earlier.
  CardDrawn: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  LibraryShuffled: PUBLIC,
  // "Move a card from your hand to the bottom of your library" (Heart of
  // Nizchetus): nothing shows it.
  CardBuried: { saw: bySeat, ids: ["cardId"], names: ["name"], rekey: true },
  CoinFlipped: PUBLIC,
  LibraryTopRevealed: PUBLIC,
  LibraryTopBurned: PUBLIC,
  // From the ash heap: the table saw which card; nobody sees where it sits.
  CardToLibraryBottom: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  // A reorder the owner looks at; "nothing is revealed to the table".
  LibraryCardMoved: { saw: bySeat, ids: ["cardId"], names: [], rekey: false },
  CardStored: {
    saw: (e, v) => e.faceUp || e.seat === v,
    ids: ["cardId"],
    names: ["name"],
    rekey: true,
  },
  StoredCardDrawn: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  // Discarded cards go to the ash heap face up (p. 16).
  CardDiscarded: PUBLIC,
  BleedAmountModified: PUBLIC,
  StealthModified: PUBLIC,
  InterceptModified: PUBLIC,
  // A hand tool's use: the card's name is public (it was played face up),
  // and so is what the tool did, which the table checks it by.
  HandToolUsed: PUBLIC,
  // Blind Spot's pair (hand play §12.10.4): a master played face up, and
  // two minions in play.
  MinionBarredThisTurn: PUBLIC,
  // A counter on a Methuselah (hand play §13.2): put there by a card
  // played face up, and counted in the open.
  SeatCounterChanged: PUBLIC,
  // A secret choice shows no card: the pick carries no answer, and the
  // reveal is everyone's at once (docs/malkavian-design.md §15.2).
  SecretPicked: PUBLIC,
  SecretRevealed: PUBLIC,
  SeatsSwitched: PUBLIC,
  TargetChanged: PUBLIC,
  BlocksDeclined: PUBLIC,
  BlockDeclared: PUBLIC,
  BlockSucceeded: PUBLIC,
  BlockFailed: PUBLIC,
  BlockAttemptCancelled: PUBLIC,
  MinionLocked: PUBLIC,
  MinionUnlocked: PUBLIC,
  MinionWoke: PUBLIC,
  TitleGranted: PUBLIC,
  TitleLost: PUBLIC,
  PermanentMoved: PUBLIC,
  PermanentSetAside: PUBLIC,
  RedListMarked: PUBLIC,
  RedListGained: PUBLIC,
  TrophyAwarded: PUBLIC,
  MinionSectChanged: PUBLIC,
  HuntingGroundUsed: PUBLIC,
  CorruptionChanged: PUBLIC,
  MinionCountersChanged: PUBLIC,
  BloodBurned: PUBLIC,
  BloodGained: PUBLIC,
  PoolBurned: PUBLIC,
  PoolGained: PUBLIC,
  EdgeTaken: PUBLIC,
  ActionResolved: PUBLIC,
  ActionCanceled: PUBLIC,
  ActionContinued: PUBLIC,
  ActionInterceptModified: PUBLIC,
  BlockCostImposed: PUBLIC,
  CombatBegan: PUBLIC,
  RangeSet: PUBLIC,
  StrikeChosen: PUBLIC,
  StrengthSet: PUBLIC,
  DamagePrevented: PUBLIC,
  PressUsed: PUBLIC,
  PressGranted: PUBLIC,
  DamageInflicted: PUBLIC,
  DamageMended: PUBLIC,
  CapacityReduced: PUBLIC,
  DamageImmune: PUBLIC,
  WentToTorpor: PUBLIC,
  CombatEnded: PUBLIC,
  CombatCancelled: PUBLIC,
  Ousted: PUBLIC,
  VictoryPointGained: PUBLIC,
  VictoryPointLost: PUBLIC,
  PoolDebtChanged: PUBLIC,
  NextOustPoolSet: PUBLIC,
  NextReferendumAutoPassSet: PUBLIC,
  // A card is set aside "face down" and taken back unshown [ANK 20220704].
  // The events say only that, so there's nothing to mask.
  CardSetAside: PUBLIC,
  SetAsideReturned: PUBLIC,
  ReferendumNotCalled: PUBLIC,
  GameEnded: PUBLIC,
  WithdrawalAnnounced: PUBLIC,
  WithdrawalFailed: PUBLIC,
  Withdrew: PUBLIC,
  TimeCalled: PUBLIC,
  DrawAgreed: PUBLIC,
  ConcessionAgreed: PUBLIC,
  HandPlaySwitched: PUBLIC,
  // "Look at your prey's hand" (Revelations): the look is the actor's alone.
  // Not a move, so no new alias — the victim's own hand keeps its keys.
  CardsRevealed: { saw: (e, v) => e.to === v, ids: ["cards"], names: [], rekey: false },
  PermanentEnteredPlay: PUBLIC,
  CountersChanged: PUBLIC,
  PermanentCountersChanged: PUBLIC,
  PermanentBurned: PUBLIC,
  // Contested cards are turned face down (p. 17), but everybody knows which
  // they are: they were in play a moment ago.
  ContestBegan: PUBLIC,
  ContestPaid: PUBLIC,
  ContestYielded: PUBLIC,
  ContestWon: PUBLIC,
  // Political Seizure contests in the open, and what it takes is face up.
  ContestLapsed: PUBLIC,
  ContestSeized: PUBLIC,
  TitleContested: PUBLIC,
  TitleYielded: PUBLIC,
  PermanentShuffledIntoLibrary: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  PermanentLocked: PUBLIC,
  PermanentUnlocked: PUBLIC,
  // The uncontrolled region is face down to everybody but its owner
  // (p. 14): which card takes a counter is a position, never a name.
  PoolMovedToUncontrolled: { saw: bySeat, ids: ["minion"], names: [], rekey: false },
  CounterMovedToPool: { saw: bySeat, ids: ["minion"], names: [], rekey: false },
  CryptCardDrawn: { saw: bySeat, ids: ["minion"], names: [], rekey: true },
  // "Show it to all players and place it face down in your uncontrolled
  // region": the name is public, the card then sits face down.
  CryptCardSearched: { saw: bySeat, ids: ["minion"], names: [], rekey: true },
  CryptShuffled: PUBLIC,
  CryptCardBuried: { saw: bySeat, ids: ["minion"], names: [], rekey: true },
  UncontrolledRemovedFromGame: { saw: bySeat, ids: ["minion"], names: [], rekey: false },
  // Face down in, face down out: only the owner knew the card, and it
  // lands in a crypt nobody looks through (Memory's Fading Glimpse).
  UncontrolledBuried: { saw: bySeat, ids: ["minion"], names: [], rekey: true },
  VampireEnteredPlay: PUBLIC,
  // The other version leaves the uncontrolled region face up (p. 37), so
  // everybody saw it. Its IDs are declared all the same: while the merged
  // vampire is face down, or out of the game, a host that starts again finds
  // the second card's ID nowhere but here, and must not send the real one.
  VampireMerged: { saw: () => true, ids: ["minion", "cardId"], names: [], rekey: false },
  LeftTorpor: PUBLIC,
  TorporPending: PUBLIC,
  TorporPrevented: PUBLIC,
  BurnPending: PUBLIC,
  BurnReplaced: PUBLIC,
  CardBurned: PUBLIC,
  CardToAshHeap: PUBLIC,
  // Every emitter takes it from the ash heap or names it on the way out of
  // the game (Innocent Bystander's crypt card is "named in the event").
  CardRemovedFromGame: PUBLIC,
  AshHeapCardToLibrary: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  // Maabara's store carries no face-up flag, so the cautious reading.
  StoredCardToLibrary: { saw: bySeat, ids: ["cardId"], names: ["name"], rekey: true },
  // Every emitter takes the card from the ash heap or a pile straight into
  // play, where everybody sees it.
  CardLeftZone: PUBLIC,
  CardTakenFromAshHeap: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  // Dominica and Sakhar "reveal it"; Inconnu Tutelage does not, and marks
  // its event `hidden`.
  CardSearchedToHand: {
    saw: bySeat,
    ids: ["cardId"],
    names: ["name"],
    nameHidden: (e) => e.hidden === true,
    rekey: true,
  },
  CardReturnedToHand: { saw: bySeat, ids: ["cardId"], names: [], rekey: true },
  VampireAbstained: PUBLIC,
  VotesChanged: PUBLIC,
  ReferendumCancelled: PUBLIC,
  MinionExpelled: PUBLIC,
  ActionRepeatGranted: PUBLIC,
  VotesGained: PUBLIC,
  UncontrolledBloodAdded: { saw: bySeat, ids: ["minion"], names: [], rekey: false },
  UncontrolledBloodBurned: { saw: bySeat, ids: ["minion"], names: [], rekey: false },
  // "Choose a vampire in your uncontrolled region" (Gather): the event names
  // no seat, and the card in play already tells its owner which.
  UncontrolledChosen: { saw: nobody, ids: ["minion"], names: [], rekey: false },
  EquipmentMoved: PUBLIC,
  // Kerrie goes face down out of play, but everybody saw it in play.
  CardTurnedDown: PUBLIC,
  CardTurnedUp: PUBLIC,
  DisciplineGained: PUBLIC,
  AllyEnteredPlay: PUBLIC,
  VampireTokenEnteredPlay: PUBLIC,
  MinionBurned: PUBLIC,
  // An ash heap is public, and so is the region it moves to.
  MinionMovedFromAshHeap: PUBLIC,
  MinionRemovedFromGame: PUBLIC,
  RetainerLifeBurned: PUBLIC,
  RetainerLifeGained: PUBLIC,
  ReferendumCalled: PUBLIC,
  TermsChosen: PUBLIC,
  VoteCast: PUBLIC,
  EdgeBurned: PUBLIC,
  ReferendumResolved: PUBLIC,
  // Banishment: everybody saw which vampire went; it then sits face down.
  MovedToUncontrolled: { saw: bySeat, ids: ["minion"], names: [], rekey: true },
  ControlChanged: PUBLIC,
  DiablerieCommitted: PUBLIC,
  BloodHuntCalled: PUBLIC,
};

/** One event's rule, widened so a caller holding a plain `GameEvent` can
 *  apply it. The `Record` above is what keeps each rule honest. */
export function sightOf(e: GameEvent): Sight<GameEvent> {
  return EVENT_SIGHT[e.type] as unknown as Sight<GameEvent>;
}

/** The real card IDs a hidden event names in its `ids` fields. */
export function hiddenIdsOf(e: GameEvent, sight: HiddenSight<GameEvent>): string[] {
  const out: string[] = [];
  const rec = e as unknown as Record<string, unknown>;
  for (const f of sight.ids) {
    const v = rec[f];
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === "string") out.push(x);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

const patterns = new WeakMap<ReadonlySet<string>, { size: number; re: RegExp | null }>();

/**
 * One regular expression for every real ID, longest first, that will not
 * match inside a longer ID: `Bob-lib-3` must not fire inside `Bob-lib-37`.
 * Rebuilt only when the set grows.
 */
function patternFor(ids: ReadonlySet<string>): RegExp | null {
  const hit = patterns.get(ids);
  if (hit && hit.size === ids.size) return hit.re;
  const sorted = [...ids].sort((a, b) => b.length - a.length);
  const escaped = sorted.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = escaped.length
    ? new RegExp(`(?<![\\w-])(?:${escaped.join("|")})(?![\\w-])`, "g")
    : null;
  patterns.set(ids, { size: ids.size, re });
  return re;
}

function rewriteString(s: string, re: RegExp | null, map: (id: string) => string): string {
  return re ? s.replace(re, map) : s;
}

/** A deep copy with every real ID, in a value or a key, put through `map`. */
function rewrite(v: unknown, re: RegExp | null, map: (id: string) => string): unknown {
  if (typeof v === "string") return rewriteString(v, re, map);
  if (Array.isArray(v)) return v.map((x) => rewrite(x, re, map));
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[rewriteString(k, re, map)] = rewrite(x, re, map);
    return out;
  }
  return v;
}

/**
 * Every card ID in a state: the `id` of every object that also carries a
 * `name` — a `CardInstance` or a `MinionState`, wherever it sits. An ally's
 * minion ID is its card's ID, and nothing is dealt after the deal, so this
 * finds them all from any state, redacted or not (names are blanked, IDs
 * are kept).
 */
export function collectCardIds(state: GameState, into: Set<string>): void {
  const visit = (v: unknown): void => {
    if (Array.isArray(v)) {
      for (const x of v) visit(x);
      return;
    }
    if (!v || typeof v !== "object") return;
    const rec = v as Record<string, unknown>;
    if (typeof rec["id"] === "string" && typeof rec["name"] === "string") into.add(rec["id"]);
    for (const x of Object.values(rec)) visit(x);
  };
  const { eventLog: _log, commandLog: _cmds, ...rest } = state;
  visit(rest);
}

// ---------------------------------------------------------------------------
// Piles: where a card may carry a positional alias
// ---------------------------------------------------------------------------

interface Piles {
  /** Real ID → its stand-in in its pile: stable if the viewer sees it,
   *  positional if not. */
  alias: Map<string, string>;
  /** The cards face down to this viewer. */
  hidden: Set<string>;
}

/** Every pile and region in the redacted state, as this viewer was dealt
 *  it (§3.3). The ash heap is not here: it is public (p. 16). */
function readPiles(redacted: GameState, s: StandIns): Piles {
  const alias = new Map<string, string>();
  const hidden = new Set<string>();
  const place = (prefix: string, cards: ReadonlyArray<{ id: string; name: string }>): void => {
    cards.forEach((c, i) => {
      if (isFaceDown(c)) {
        alias.set(c.id, `${prefix}:${i}`);
        hidden.add(c.id);
      } else {
        alias.set(c.id, s.stable(c.id));
      }
    });
  };
  for (const seat of redacted.seats) {
    place(`p:${seat.id}:hand`, seat.hand);
    place(`p:${seat.id}:lib`, seat.library);
    place(`p:${seat.id}:crypt`, seat.crypt);
    place(`p:${seat.id}:unc`, seat.uncontrolled.map((u) => u.card));
    for (const p of [...seat.permanents, ...seat.minions.flatMap((m) => m.attached)]) {
      if (p.stored) place(`p:${s.stable(p.card.id)}:store`, p.stored);
    }
  }
  return { alias, hidden };
}

function withPileIds<T extends CardInstance | MinionState>(cards: T[], piles: Piles): T[] {
  return cards.map((c) => ({ ...c, id: piles.alias.get(c.id) ?? c.id }));
}

// ---------------------------------------------------------------------------
// What goes on the wire
// ---------------------------------------------------------------------------

/** One event as one viewer is sent it. Never shorter, never dropped, so a
 *  notice's `afterEvent` still points at the right line (§3.4). */
export function maskEvent(e: GameEvent, viewer: Viewer, s: StandIns): GameEvent {
  const sight = sightOf(e);
  const out: Record<string, unknown> = { ...e };
  if (sight !== "public" && !sight.saw(e, viewer)) {
    for (const f of sight.ids) {
      const v = out[f];
      out[f] = Array.isArray(v) ? v.map(() => PLACEHOLDER) : PLACEHOLDER;
    }
    if (!sight.nameHidden || sight.nameHidden(e)) {
      for (const f of sight.names) out[f] = PLACEHOLDER;
    }
  }
  return rewrite(out, patternFor(s.ids), (id) => s.stable(id)) as GameEvent;
}

/**
 * The state one viewer is sent: `redactFor`'s copy with every card ID
 * replaced, the log swapped for that viewer's masked log, and the three
 * fields no peer reads and every peer could learn from left off (§3.5).
 */
export function wireState(
  redacted: GameState,
  maskedLog: GameEvent[],
  s: StandIns,
): GameState {
  const piles = readPiles(redacted, s);
  const {
    commandLog: _commands,
    rngState: _rng,
    knowledge: _knowledge,
    eventLog: _log,
    seats,
    ...rest
  } = redacted;
  const placed = seats.map((seat) => ({
    ...seat,
    hand: withPileIds(seat.hand, piles),
    library: withPileIds(seat.library, piles),
    crypt: withPileIds(seat.crypt, piles),
    uncontrolled: seat.uncontrolled.map((u) => ({
      ...u,
      card: { ...u.card, id: piles.alias.get(u.card.id) ?? u.card.id },
    })),
    permanents: seat.permanents.map((p) =>
      p.stored ? { ...p, stored: withPileIds(p.stored, piles) } : p,
    ),
    minions: seat.minions.map((m) => ({
      ...m,
      attached: m.attached.map((p) =>
        p.stored ? { ...p, stored: withPileIds(p.stored, piles) } : p,
      ),
    })),
  }));
  // Outside its pile a hidden card is the placeholder: nothing on a peer
  // needs its identity there, and a placeholder links nothing (§3.3).
  const elsewhere = (id: string): string =>
    piles.hidden.has(id) ? PLACEHOLDER : s.stable(id);
  const walked = rewrite({ ...rest, seats: placed }, patternFor(s.ids), elsewhere) as object;
  // `rngState` is left OFF, not zeroed: a peer runs no engine, and a field
  // that is absent cannot be mistaken for a real seed. The cast is the one
  // place that says so.
  const sent = { ...walked, eventLog: maskedLog, commandLog: [] } as unknown as GameState;
  return redacted.handPlay ? { ...sent, handPlay: handPlaySeenIn(sent, redacted.handPlay) } : sent;
}

/**
 * The hand-card defs one viewer is sent (docs/hand-play-design.md §9.3):
 * only those whose name is already somewhere in what that viewer is sent.
 * `handPlay` holds every deck's unbuilt cards, so sending it whole would
 * tell each peer what the other decks hold. A def arrives with the first
 * state that shows its card: a draw into the viewer's own hand, a play,
 * an ash heap. A peer runs no engine, so a def is only ever drawn.
 */
function handPlaySeenIn(
  sent: GameState,
  all: NonNullable<GameState["handPlay"]>,
): NonNullable<GameState["handPlay"]> {
  const strings = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") strings.add(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v !== null && typeof v === "object") for (const x of Object.values(v)) walk(x);
  };
  const { handPlay: _all, ...rest } = sent;
  walk(rest);
  const cards: Record<string, HandCardDef> = {};
  for (const [name, def] of Object.entries(all.cards)) if (strings.has(name)) cards[name] = def;
  // A hand vampire's def by the same rule (step 5): face down in a crypt or
  // another seat's uncontrolled region, so sent once its name is.
  const vampires: Record<string, HandVampireDef> = {};
  for (const [id, def] of Object.entries(all.vampires ?? {})) if (strings.has(def.name)) vampires[id] = def;
  return Object.keys(vampires).length > 0 ? { cards, vampires } : { cards };
}

/**
 * The deciding viewer's own decision, with the same stand-ins as their
 * state — a face-down card they may act on is named by its place, which is
 * how the table draws it (§3.3) — and the way back to the real options.
 */
export function wireDecision(
  dp: DecisionPoint,
  redacted: GameState,
  s: StandIns,
): { decision: DecisionPoint; answers: Map<string, string> } {
  const piles = readPiles(redacted, s);
  const decision = rewrite(dp, patternFor(s.ids), (id) => piles.alias.get(id) ?? s.stable(id)) as DecisionPoint;
  const answers = new Map<string, string>();
  decision.options.forEach((o, i) => answers.set(o.id, dp.options[i]!.id));
  return { decision, answers };
}
