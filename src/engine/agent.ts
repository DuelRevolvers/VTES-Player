/**
 * The Agent interface (architecture principle 5): humans and AI implement
 * the same contract. `view` is a masked projection of the state — the
 * hidden-information boundary. Other players' hands and everyone's
 * libraries (including your own — the deck is face down) are counts only.
 */

import type { DecisionPoint, LegalOption } from "./options.ts";
import type { ActionKind, CardInstance, CombatStep, GameState, MinionId, MinionState, PermanentInPlay, Range, SeatId, SecretFrame, Strike } from "./state.ts";
import {
  blockEligibleSeats,
  blockWouldSucceed,
  entersCombat,
  castsIn,
  currentBleed,
  currentIntercept,
  currentStealth,
  handCards,
  openHandsFor,
  predatorBleedsAt,
  referendumTally,
} from "./derived.ts";
import { CALLS, CALLS_ASIDE, HIDDEN_PICK, resolvePerSeat } from "./state.ts";

export interface PlayerView {
  you: SeatId;
  edge: SeatId | null;
  /** What the next predator to be paid for an oust earns instead of 6 pool
   *  (Political Flux). Absent when nothing changed it. */
  nextOustPool?: number;
  /** The next referendum that any vampire calls passes automatically
   *  (Charming Lobby). Absent when none is waiting to. */
  nextReferendumAutoPasses?: true;
  /**
   * Each of your predator's minions that will be able to bleed you, and for
   * how much (`predatorBleedsAt`): on their next turn, or on their own turn,
   * the bleeds still to come. All of it is face up.
   *
   * Present only where it can matter, because a view is made for every
   * decision: in your own minion and influence phases, and during an action
   * that you may block. Absent says nothing about the threat.
   * docs/ai-keep-blocker-design.md §6
   */
  predatorBleeds?: Array<{ minion: MinionId; amount: number }>;
  seats: Array<{
    id: SeatId;
    pool: number;
    ousted: boolean;
    victoryPoints: number;
    /** Ready and torpor minions — face up, so public (p. 14, p. 36). */
    minions: MinionState[];
    /** Cards in play are face up and public: locations, equipment on other
     *  minions, and anything else a Methuselah controls. */
    permanents: PermanentInPlay[];
    /**
     * Your own hand is visible; another seat's is a count — plus any
     * cards you have been SHOWN and therefore still know.
     *
     * `known` is the memory half of the hidden-information boundary, and
     * it is normally empty: only a card that reveals a hand puts anything
     * in it (Revelations). It is a SUBSET of `count`, never the whole
     * hand — the owner may have drawn since you looked
     * (docs/knowledge-design.md).
     */
    hand: CardInstance[] | { count: number; known: CardInstance[] };
    /** The uncontrolled region is dealt FACE DOWN and only its owner may
     *  look at it (p. 14: "deal the top four crypt cards face down into
     *  your uncontrolled region … you can look at the cards in your hand
     *  and in your uncontrolled region"); a vampire turns face up only when
     *  it moves to the ready region (p. 36). So `card` is null for another
     *  Methuselah's entries — but the blood counters stacked on a face-down
     *  card are still visible on the table, so `counters` always shows. */
    uncontrolled: Array<{ card: MinionState | null; counters: number }>;
    libraryCount: number;
    /** The crypt draw pile is face down — a count only, for everyone. */
    cryptCount: number;
    /** The discard pile, IN FULL for every seat: p. 16 says the ash heap
     *  "can be examined by any Methuselah at any time", so it is the one
     *  zone this projection never masks.
     *  docs/ash-heap-design.md */
    ashHeap: CardInstance[];
    /**
     * The deck this Methuselah brought, one entry per copy — present ONLY
     * for the viewer's own seat, because deck lists are private in VTES.
     *
     * Owner ruling, 2026-09-06: the AI should know what is in its own
     * deck. That is what a player knows, having built it, and it is the
     * half of the information model that was missing — masking could say
     * what you may not SEE and had no way to say what you already KNOW.
     *
     * Composition, never order: the library is still face down to
     * everyone including its owner (p. 14). Subtract what you have drawn
     * and played, and what is left is what remains in the deck — which is
     * arithmetic a player at a table does all the time.
     */
    deckList?: { crypt: string[]; library: string[] };
  }>;
  /**
   * The action in progress, if any — its PUBLIC facts.
   *
   * Added in phase 5, and the reason is worth recording: an agent could
   * not make a blocking decision without it. The rulebook is explicit
   * that a failed block may be retried "as often as the blocking
   * Methuselah wishes" (p. 25), so nothing stops a seat attempting the
   * same hopeless block forever — the termination is a JUDGEMENT, and a
   * judgement needs the numbers. A human reads them off the table;
   * `PlayerView` did not carry them at all.
   *
   * All of it is open information: the acting minion is face up, and
   * stealth and intercept are sums of cards played face up, which is why
   * exposing them is not a leak. Phase 6's remote seat needs exactly the
   * same. docs/ai-v1-design.md §3
   */
  action?: {
    actionId: string;
    kind: ActionKind;
    acting: MinionId;
    actingSeat: SeatId;
    /** The seat the action is directed at, if any (p. 25). */
    target: SeatId | null;
    /** Every Methuselah it's directed at, when that is several. */
    targetSeats?: SeatId[];
    directed: boolean;
    /** The acting minion's stealth as it stands. */
    stealth: number;
    /** The block attempt that is open, and whether it would succeed as the
     *  numbers stand. All face up, like the stealth.
     *  docs/anarchs-design.md §8.7 */
    attempt?: { blocker: MinionId; wouldSucceed: boolean };
    /** The action enters combat if it succeeds (a rush): announced face up
     *  (p. 25). */
    entersCombat?: true;
    /**
     * A BLEED's live value, if this action is one — every static, aura,
     * conditional and modifier already played folded in.
     *
     * The same gap the option's own `bleed` closed one decision earlier
     * (docs/richer-options-design.md §4), and it survived there: a seat
     * deciding whether to BLOCK was reading the acting minion's PRINTED
     * `bleedAmount`, so a card in play or a modifier that made the bleed
     * worth three looked like a bleed worth one — and blocking is exactly
     * where that number decides whether pool is defended. Measured, 236 of
     * 269 block decisions in real games are against a bleed.
     *
     * Open information like the stealth beside it: the amount is a fold
     * over face-up cards, and it is what every seat at the table can see
     * they are about to lose.
     */
    bleed?: number;
    /**
     * The card this action was announced with, or null for a built-in
     * (a bleed, a hunt, a rescue).
     *
     * It is announced FACE UP and its text is public (p. 25) — every
     * other seat at the table is reading it right now — and the
     * projection was dropping it, so `ActionKind` was all a blocker had.
     * Six kinds, one of which is `"cardEffect"`, meaning **every action
     * card in the game**: a Govern, an Embrace and a referendum about to
     * burn six pool all looked identical to the seat deciding whether to
     * stop them (docs/ai-block-action-value-design.md §2).
     */
    cardName: string | null;
    /**
     * That card is a POLITICAL ACTION, so success calls a referendum.
     *
     * A flag rather than a card type, and deliberately the ONLY thing
     * this projection says about what the card is: blocking the action is
     * the cheapest answer to politics in VTES, and it is the one
     * distinction that can be drawn without teaching the AI a table of
     * card names — the failure mode every doc in this set refuses.
     */
    political: boolean;
    /** Intercept each of the VIEWER's own minions currently has against
     *  this action — what a block attempt would be worth right now. */
    intercept: Record<MinionId, number>;
    /** Set once a block has succeeded. */
    blockedBy: MinionId | null;
  };
  /**
   * The combat in progress, if there is one.
   *
   * THE SAME GAP THE BLOCKING NUMBERS FILLED, one frame along. `action`
   * exists because a seat asked to block was given no numbers to judge it
   * with; a seat asked to choose a strike, press, or spend a prevention
   * credit was given nothing at all — not who it was fighting, not their
   * blood, not the range, not the round. The policy compensated by
   * scoring strikes on kind alone and approximating "are we losing" from
   * its own weakest minion, which is a guess about the wrong minion.
   *
   * Every field is OPEN INFORMATION: both combatants are face up, the
   * range is known to the table (p. 29), and the round is something
   * everyone has been watching. Exposing it leaks nothing, and phase 6's
   * remote seat needs exactly the same to play its own combats.
   */
  combat?: {
    round: number;
    step: CombatStep;
    range: Range;
    /** The two combatants, and which side the VIEWER is on. `null` when
     *  the viewer controls neither — a bystander may still act (p. 28). */
    acting: MinionId;
    actingSeat: SeatId;
    opposing: MinionId;
    opposingSeat: SeatId;
    side: "acting" | "opposing" | null;
    /** The minion opposing the VIEWER, when they are in this combat —
     *  the one their strike would land on. */
    opponent: MinionId | null;
    /** True when this combat came from a successful block. */
    fromBlock: boolean;
    /** True in End of Round when the VIEWER's own "Strike: combat ends"
     *  ended this combat. Open information: strikes are announced, and this
     *  one has resolved. Restarting the combat would lose what it won
     *  [RTR 20020501]. Hand play §14.17.19. */
    endedByMyStrike: boolean;
    /** True after strikes are chosen and before they resolve, when the other
     *  combatant's is a dodge or a "combat ends", so the VIEWER's own strike
     *  won't do its damage. Open
     *  information: strikes are announced. docs/tzimisce-design.md §8.5 */
    myStrikeStopped: boolean;
  };
  /**
   * The referendum in progress, if there is one.
   *
   * THE THIRD TIME THIS GAP HAS BEEN FOUND, and the last frame that was
   * being dropped. `action` exists because a seat asked to block was
   * given no numbers; `combat` exists because a seat asked to strike was
   * given nothing at all; and a seat asked to VOTE was given the option's
   * `source`, `count` and `inFavor` and nothing else — not who called it,
   * not what it does, not who it hits.
   *
   * The cost was measured before this was written: the policy voted **FOR
   * 70, AGAINST 0** over 20 games, because `voteOwn` and
   * `voteAgainstOthers` are named for a condition — "is this MY
   * referendum" — that nothing in scope could evaluate
   * (docs/ai-decision-profile-2026-09-18.md).
   *
   * Every field is OPEN INFORMATION, which is the same test `action` and
   * `combat` were held to: the calling card is announced face up and its
   * text is public (p. 25), the terms are declared aloud on success
   * (p. 27), and the running tally is what the table has been watching —
   * `src/ui/render.ts` already draws it for the human sitting there. The
   * bot was strictly worse informed than the person beside it.
   */
  /**
   * The card being played right now, while its as-played window is open
   * (p. 7) — what a cancel would cancel. Open information: the card is
   * face up on the table as it is played. Without it nothing in the policy
   * could tell whose card was on the stack, so a bot could cancel its own.
   * docs/out-of-turn-cancels-design.md §7
   */
  pendingCard?: {
    name: string;
    seat: SeatId;
    minion: MinionId | null;
    isMaster: boolean;
    isEvent: boolean;
  };
  referendum?: {
    /** Who called it — the question the vote weights are named for. */
    caller: SeatId;
    /** Handler key of the calling card; "" for a blood hunt (p. 35). */
    cardName: string;
    variant: "political" | "bloodHunt";
    /** The calling vampire, for the p. 28 modifier/reaction split. Null
     *  for a blood hunt, which has no calling minion. */
    callingMinion: MinionId | null;
    step: "terms" | "polling" | "afterResolution";
    /**
     * The caller's declared choices — structured params, not prose, so a
     * scorer never has to parse card text. Empty until the terms step has
     * been answered (they are chosen on success only: p. 25's one
     * exception, p. 27).
     *
     * **THE SAME KEY MEANS OPPOSITE THINGS ON DIFFERENT CARDS**, and this
     * was found the hard way while building this projection. A first cut
     * folded these keys into a signed per-seat pool delta on the
     * assumption that `alloc` names the seats that LOSE and `chosen`
     * names the beneficiary. Parity Shift is the other way round: "choose
     * a Methuselah who has more pool than you do and allocate 3 of THEIR
     * pool among 1 or more other Methuselahs" — the chosen seat loses and
     * the allocated seats gain.
     *
     * So a generic parse over these keys **cannot sign the pool**, and a
     * wrong sign is worse than no rule: it would aim a burn at the
     * voter's own prey believing it a gift. Signing belongs with the card
     * that knows, and is specified per card by the consumer that needs it
     * (docs/ai-vote-scoring-design.md).
     */
    terms: Record<string, string>;
    /** The running tally, as the table can count it. */
    votesFor: number;
    votesAgainst: number;
    /** Vote sources already spent, so an agent can price what is LEFT. */
    usedSources: string[];
    /** Which way each vampire that has cast votes or ballots cast them: true
     *  is for. A vampire that hasn't cast isn't here. */
    cast?: Record<MinionId, boolean>;
    /** The vampire a blood hunt would burn (p. 35), null otherwise. */
    bloodHuntTarget: MinionId | null;
    /** The card in play whose own referendum this is ("any vampire can call
     *  a referendum to burn this card", Rumors of Gehenna). */
    burnsCard?: CardInstance["id"];
    /** If it passes, the next referendum that any vampire calls passes
     *  automatically (Charming Lobby's action called this one). Public: the
     *  action was announced face up. */
    armsNextPass?: true;
    /**
     * WHICH WAY THIS REFERENDUM MOVES POOL — declared by the calling
     * card, not inferred (owner ruling, 2026-09-18).
     *
     * ABSENT means UNKNOWN — a blood hunt (p. 35 — no card at all), or a
     * handler that declares nothing — and must never be read as "no pool
     * moves". That is what `"other"` says, and it is a different claim.
     *
     * WHICH SEATS, and by how much, is `perSeat` — present only when the
     * card's terms name seats at all.
     */
    effectKind?: "burn" | "gain" | "other";
    /**
     * Signed pool deltas by seat, resolved from the declared terms:
     * **positive means that seat GAINS pool, negative means it LOSES it.**
     *
     * Empty during the terms step (nothing chosen yet), and **absent
     * where the card's terms name no seats** — which is most pool-moving
     * referendums, because they charge the whole table from the BOARD
     * (Anarch Salon per Sabbat vampire, Tithings per seat with more pool,
     * Diversity per distinct clan) rather than from anything the caller
     * declared. Absent is "I cannot say", never "nothing happens".
     *
     * The MAGNITUDE can be a floor: a conditional extra that depends on
     * what a seat controls is not counted (Empires Fall's +3). The SIGN
     * is exact, which is the right way round — a scorer that under-rates
     * a burn still votes for it, where a wrong sign votes backwards.
     */
    perSeat?: Record<SeatId, number>;
  };
}

/**
 * The name of a card the viewer may not see. Its `id` survives — an opaque
 * handle the viewer can already see on the table (a face-down card occupies
 * a position), and one that resolves to nothing without the name.
 */
export const FACE_DOWN = "";

/** Is this a card the viewer cannot see? */
export function isFaceDown(m: { name: string }): boolean {
  return m.name === FACE_DOWN;
}

/**
 * A crypt card the viewer may not see. BUILT from what is public, never
 * copied and then blanked: a copy leaks every field nobody thought to blank,
 * as `titleCity` and `path` did (docs/stand-in-ids-design.md §10). Don't
 * spread `m` here.
 */
function faceDownMinion(m: MinionState): MinionState {
  return {
    // Public: that the card is there, and whose it is.
    id: m.id,
    kind: m.kind,
    controller: m.controller,
    ...(m.owner !== undefined ? { owner: m.owner } : {}),
    // The same for every face-down card. The counters on an uncontrolled
    // vampire are public, and they sit beside the card, not on it.
    name: FACE_DOWN,
    blood: 0,
    capacity: 0,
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
  };
}

/** What another seat sees where a play names the card it set aside. An option
 *  ID joins its parts with colons (`playOptionId`), and a card ID has none. */
const HIDDEN_ASIDE = CALLS_ASIDE + HIDDEN_PICK;
const ASIDE_ID = new RegExp(`${CALLS_ASIDE}[^:]*`, "g");
const setsAside = (params: Record<string, string>): boolean => params[CALLS]?.startsWith(CALLS_ASIDE) === true;
const hideAside = (params: Record<string, string>): Record<string, string> => ({ ...params, [CALLS]: HIDDEN_ASIDE });

/** `faceDownMinion` for a library card, and built for the same reason: an
 *  ally back from the ash heap still carries its `burnedTurn`. */
function faceDownCard(c: CardInstance): CardInstance {
  return { id: c.id, name: FACE_DOWN };
}

/**
 * THE hidden-information boundary (architecture principle 5): the state as
 * one seat may legitimately see it, as a `GameState` — so it can be
 * rendered by the same code as the real thing, and sent to a peer as-is in
 * phase 6.
 *
 * What is hidden, with citations:
 *  - other Methuselahs' HANDS (p. 7 — cards in hand are yours to see);
 *  - every CRYPT and LIBRARY pile including your own, which are face down
 *    (you may not read your own deck);
 *  - other Methuselahs' UNCONTROLLED regions — dealt face down, and "you
 *    can look at the cards in your hand and in your uncontrolled region"
 *    is written about your own (p. 14). A vampire turns face up only when
 *    it moves to the ready region (p. 36). The blood counters stacked on a
 *    face-down card ARE visible, so counts survive.
 *
 * What stays visible: minions in the ready and torpor regions, every
 * Methuselah's cards in play, pools, victory points, the Edge — all face
 * up on the table.
 *
 * Deliberately NOT modelled yet: "who has looked at this card". An effect
 * that reveals a hand or the top of a library means that player keeps
 * knowing those cards afterwards, which structural masking cannot express
 * (docs/cockatrice-lessons.md §3). No implemented card reveals hidden
 * information yet, so nothing is wrong today — but it must be built before
 * phase 6 ships, not after.
 */
export function redactFor(state: GameState, seat: SeatId): GameState {
  // "While the employer is in combat, the opposing minion's controller
  // plays with an OPEN HAND" (Owl Companion) — derived from the live
  // combat, so it lifts by itself (docs/retainer-wave-design.md §1).
  const openHands = openHandsFor(state, seat);
  const known = new Set(state.knowledge?.[seat] ?? []);
  // A secret choice in progress (docs/malkavian-design.md §15.2): who has
  // answered is public — a hand held out — and what they chose is not.
  // The command log names every answer in its option id, so another
  // seat's answer to a frame still open is masked there too; once the
  // frame has popped, `SecretRevealed` has shown it to everyone anyway.
  // (A tie in Malkavian Game re-asks under the same prefix, so an earlier,
  // already revealed round is masked in the log too: over-masking, never
  // a leak.)
  const secrets = state.frames.filter((f): f is SecretFrame => f.kind === "secret");
  const hidden = secrets.flatMap((f) =>
    Object.keys(f.picks)
      .filter((s) => s !== seat)
      .map((s) => ({ seat: s, prefix: `choice:${f.cardName}:${f.cardId}:${f.key}:` })),
  );
  const masked: Partial<Pick<GameState, "frames" | "commandLog">> = hidden.length === 0
    ? {}
    : {
        frames: state.frames.map((f) =>
          f.kind !== "secret"
            ? f
            : {
                ...f,
                picks: Object.fromEntries(
                  Object.entries(f.picks).map(([s, p]) => [s, s === seat ? p : HIDDEN_PICK]),
                ),
              },
        ),
        commandLog: state.commandLog.map((c) =>
          hidden.some((h) => h.seat === c.seat && c.option.startsWith(h.prefix))
            ? { ...c, option: c.option.slice(0, c.option.lastIndexOf(":") + 1) + HIDDEN_PICK }
            : c,
        ),
      };
  // A card that another Methuselah set aside "need not to be shown: it can be
  // kept apart face down" (Charming Lobby) [ANK 20220704]. The play, its
  // action, and its option in the command log each name it by ID, and an ID
  // names a card that this viewer has seen. Masked for good in the log, even
  // once the card has been played: over-masking, never a leak.
  const frames = (masked.frames ?? state.frames).map((f) => {
    if (f.kind === "cardPlay" && f.seat !== seat && setsAside(f.params)) return { ...f, params: hideAside(f.params) };
    if (f.kind === "action" && f.actingSeat !== seat && f.card && setsAside(f.card.params)) {
      return { ...f, card: { ...f.card, params: hideAside(f.card.params) } };
    }
    return f;
  });
  const commandLog = (masked.commandLog ?? state.commandLog).map((c) =>
    c.seat !== seat && c.option.includes(CALLS_ASIDE) ? { ...c, option: c.option.replace(ASIDE_ID, HIDDEN_ASIDE) } : c,
  );
  return {
    ...state,
    frames,
    commandLog,
    seats: state.seats.map((seatState) => {
      const mine = seatState.id === seat;
      // Taken OUT of the spread rather than overwritten with undefined:
      // `exactOptionalPropertyTypes` makes those different things, and
      // the field must be genuinely absent for another Methuselah — a
      // present-but-undefined key would still say "this seat has a deck
      // list" to anything walking the object.
      const { deckList, setAside, ...s } = seatState;
      const handOpen = mine || openHands.includes(s.id);
      // For everybody else the card that's set aside is one of the hand, in
      // its place, so its Methuselah still has that many cards and nobody
      // can tell which it is. That there is one is public: the action is.
      const hand = mine ? s.hand : handCards(seatState);
      return {
        ...s,
        ...(mine && setAside ? { setAside: { ...setAside, card: { ...setAside.card } } } : {}),
        // The ash heap passes through the spread UNMASKED, and that is
        // deliberate: p. 16 says it "can be examined by any Methuselah at
        // any time", which makes it the one fully public zone in the
        // game. Do not add it to the masked list below.
        // docs/ash-heap-design.md §8.1
        // Face-down piles: length is public, contents are not — including
        // your own, since you may not read your own deck.
        library: s.library.map(faceDownCard),
        crypt: s.crypt.map(faceDownMinion),
        // YOUR OWN deck list is yours to know — you built it (owner
        // ruling 2026-09-06). Another Methuselah's is not: deck lists are
        // private in VTES, which is the whole reason a search agent has
        // to GUESS at their hand rather than deduce it.
        //
        // Note this does not weaken the line above. The library stays
        // face down for everyone including its owner (p. 14), so what the
        // owner gains is the COMPOSITION and never the order.
        ...(mine && deckList ? { deckList } : {}),
        // …and what is STILL in them, sorted. Same ruling, one step on:
        // the composition of your own piles is yours to know, the order
        // is not, and sorting HERE is what makes that true on the wire
        // rather than only on the screen.
        ...(mine
          ? {
              ownPiles: {
                library: s.library.map((c) => c.name).sort((a, b) => a.localeCompare(b)),
                crypt: s.crypt.map((c) => c.name).sort((a, b) => a.localeCompare(b)),
              },
            }
          : {}),
        // A card this viewer has been SHOWN stays readable even in
        // somebody else's hand — they saw it, and a rule that made them
        // forget would be modelling a worse memory than a person has
        // (docs/knowledge-design.md). Cheap: `known` is empty in every
        // game where no card has revealed anything.
        hand: handOpen
          ? hand.map((c) => ({ ...c }))
          : hand.map((c) => (known.has(c.id) ? { ...c } : faceDownCard(c))),
        uncontrolled: s.uncontrolled.map((u) => ({
          card: mine ? { ...u.card } : faceDownMinion(u.card),
          counters: u.counters,
        })),
        // Attached cards are copied properly rather than shared, because
        // an EQUIPMENT can carry a face-down store (Shilmulo Tarot) and
        // redaction had never reached inside a minion before.
        minions: s.minions.map((m) => ({
          ...m,
          attached: m.attached.map((p) => maskStore(p, mine)),
          ...(m.turnedDown ? { turnedDown: m.turnedDown.map((p) => maskStore(p, mine)) } : {}),
        })),
        permanents: s.permanents.map((p) => maskStore(p, mine)),
      };
    }),
  };
}

/**
 * A card in play may hold cards OUT OF PLAY on it (§5 of
 * docs/library-search-design.md). Face up, they are public; face down,
 * only the owner may look — so the count survives and the names do not.
 */
function maskStore(p: PermanentInPlay, mine: boolean): PermanentInPlay {
  if (!p.stored || p.storedFaceUp || mine) return { ...p };
  return { ...p, stored: p.stored.map(faceDownCard) };
}

/** Does this chosen strike stop the other one from doing its damage: a dodge
 *  (p. 33), or a "combat ends", which resolves first (p. 33)? */
const strikeStops = (s: Strike | null): boolean => s !== null && (s.dodge || s.combatEnds);

/** Is this a moment when `seat` weighs its predator's bleeds? See
 *  `PlayerView.predatorBleeds`. */
function weighsBleeds(state: GameState, seat: SeatId): boolean {
  const top = state.frames[state.frames.length - 1];
  if (top?.kind === "turn") return top.seat === seat && (top.phase === "minion" || top.phase === "influence");
  return top?.kind === "action" && top.actingSeat !== seat && blockEligibleSeats(state, top).includes(seat);
}

/**
 * The Agent-facing projection. Defined in terms of `redactFor` so there is
 * exactly ONE set of masking rules to get right — a second implementation
 * would be a second chance to leak.
 */
export function viewFor(state: GameState, seat: SeatId): PlayerView {
  const redacted = redactFor(state, seat);
  // The innermost action, and the numbers that decide a block. Read off
  // the REAL state rather than the redacted copy: these are derived sums
  // over the event log, and every term in them was played face up.
  const af = [...state.frames].reverse().find((f) => f.kind === "action");
  const ba = [...state.frames].reverse().find((f) => f.kind === "blockAttempt");
  const attempt =
    af?.kind === "action" && ba?.kind === "blockAttempt" && ba.actionId === af.actionId && !ba.cancelled
      ? { blocker: ba.blocker, wouldSucceed: blockWouldSucceed(state, ba.actionId, ba.blocker) }
      : null;
  const action =
    af && af.kind === "action"
      ? {
          actionId: af.actionId,
          kind: af.actionKind,
          acting: af.acting,
          actingSeat: af.actingSeat,
          target: af.target,
          ...(af.targetSeats ? { targetSeats: [...af.targetSeats] } : {}),
          directed: af.directed,
          stealth: currentStealth(state, af.actionId),
          ...(attempt ? { attempt } : {}),
          ...(entersCombat(af) ? { entersCombat: true as const } : {}),
          cardName: af.card?.instance.name ?? null,
          political: af.political === true,
          // Only for a bleed: every other action kind has no such number,
          // and reporting a 0 would read as "a bleed worth nothing".
          ...(af.actionKind === "bleed" ? { bleed: currentBleed(state, af) } : {}),
          intercept: Object.fromEntries(
            (state.seats.find((s) => s.id === seat)?.minions ?? []).map((m) => [
              m.id,
              currentIntercept(state, af.actionId, m.id),
            ]),
          ),
          blockedBy: af.blockedBy,
        }
      : null;
  // The combat in progress, same treatment and the same argument: every
  // field is face up at a real table, so none of it is a leak.
  const cf = [...state.frames].reverse().find((f) => f.kind === "combat");
  const combat =
    cf && cf.kind === "combat"
      ? {
          round: cf.round,
          step: cf.step,
          range: cf.range,
          acting: cf.acting,
          actingSeat: cf.actingSeat,
          opposing: cf.opposing,
          opposingSeat: cf.opposingSeat,
          // Which side the viewer is on, and null for a BYSTANDER — who
          // is not a mistake to handle: p. 28 lets a minion controlled by
          // any Methuselah play into a combat it is not in.
          side:
            cf.actingSeat === seat
              ? ("acting" as const)
              : cf.opposingSeat === seat
                ? ("opposing" as const)
                : null,
          opponent:
            cf.actingSeat === seat ? cf.opposing : cf.opposingSeat === seat ? cf.acting : null,
          fromBlock: cf.fromBlock,
          // Read from the frame, not stored on it: the strikes stay on it
          // until the next round's reset, and a new round clears
          // `endedPrematurely`.
          endedByMyStrike:
            cf.step === "endOfRound" &&
            cf.endedPrematurely &&
            ((cf.actingSeat === seat && !!cf.strikes.acting?.combatEnds) ||
              (cf.opposingSeat === seat && !!cf.strikes.opposing?.combatEnds)),
          // A resolved strike stays on the frame, so ask only in this step.
          myStrikeStopped:
            cf.step === "beforeResolution" &&
            ((cf.actingSeat === seat && strikeStops(cf.strikes.opposing)) ||
              (cf.opposingSeat === seat && strikeStops(cf.strikes.acting))),
        }
      : null;
  // The referendum, same treatment and the same argument: a card
  // announced face up, terms declared aloud, and a tally the table has
  // been counting. Innermost first, like the two above — a referendum can
  // sit under another frame, and the one being voted on is the live one.
  const rf = [...state.frames].reverse().find((f) => f.kind === "referendum");
  const tally = rf && rf.kind === "referendum" ? referendumTally(state, rf) : { for: 0, against: 0 };
  const referendum =
    rf && rf.kind === "referendum"
      ? {
          caller: rf.caller,
          cardName: rf.cardName,
          variant: rf.variant,
          callingMinion: rf.callingMinion,
          step: rf.step,
          terms: { ...rf.terms },
          // Counted from the cast votes rather than read from `votesFor`,
          // which the frame only fills in AT THE TALLY — so a seat
          // deciding mid-polling would otherwise be told 0 to 0 while
          // votes were plainly on the table. THE tally, so the prisci
          // block and the votes nobody casts are in it, as they will be
          // when it is resolved.
          votesFor: tally.for,
          votesAgainst: tally.against,
          usedSources: [...rf.usedSources],
          cast: Object.fromEntries(
            castsIn(rf).flatMap((v) => (v.minion === undefined ? [] : [[v.minion, v.inFavor]])),
          ),
          bloodHuntTarget: rf.bloodHuntTarget,
          ...(rf.fromCardInPlay && rf.cardInstanceId ? { burnsCard: rf.cardInstanceId } : {}),
          ...((rf.postTally ?? []).some((p) => p.kind === "nextReferendumAutoPasses")
            ? { armsNextPass: true as const }
            : {}),
          ...(rf.effectKind ? { effectKind: rf.effectKind } : {}),
          ...(rf.seatMap ? { perSeat: resolvePerSeat(rf.terms, rf.seatMap) } : {}),
        }
      : null;
  // The count/array split has to agree with the masking above, so it asks
  // the same helper rather than deriving the answer a second time.
  const openHands = openHandsFor(state, seat);
  const top = state.frames[state.frames.length - 1];
  const pendingCard =
    top?.kind === "cardPlay" && !top.canceled
      ? {
          name: top.card.name,
          seat: top.seat,
          minion: top.minion,
          isMaster: top.isMaster,
          isEvent: top.isEvent === true,
        }
      : null;
  return {
    you: seat,
    edge: redacted.edge,
    ...(redacted.nextOustPool !== undefined ? { nextOustPool: redacted.nextOustPool } : {}),
    ...(redacted.nextReferendumAutoPasses ? { nextReferendumAutoPasses: true as const } : {}),
    // Read off the MASKED copy, so a hidden card can't reach it.
    ...(weighsBleeds(redacted, seat) ? { predatorBleeds: predatorBleedsAt(redacted, seat) } : {}),
    seats: redacted.seats.map((s) => ({
      id: s.id,
      pool: s.pool,
      ousted: s.ousted,
      victoryPoints: s.victoryPoints,
      minions: s.minions,
      permanents: s.permanents,
      // Whole: a card that its own Methuselah set aside is still in the hand.
      // `redacted` has put it back in every other seat's already.
      hand:
        s.id === seat || openHands.includes(s.id)
          ? handCards(s)
          : {
              count: s.hand.length,
              // `redacted` has already unmasked what this viewer knows, so
              // the readable ones ARE the remembered ones — no second set
              // of rules, which is why `viewFor` is defined in terms of
              // `redactFor` in the first place.
              known: s.hand.filter((c) => !isFaceDown(c)),
            },
      uncontrolled: s.uncontrolled.map((u) => ({
        card: isFaceDown(u.card) ? null : u.card,
        counters: u.counters,
      })),
      libraryCount: s.library.length,
      cryptCount: s.crypt.length,
      ashHeap: [...(s.ashHeap ?? [])],
      // `redacted` has already stripped this from every seat but the
      // viewer's, so this carries no rule of its own — the same reason
      // `viewFor` is defined in terms of `redactFor` at all.
      ...(s.deckList ? { deckList: s.deckList } : {}),
    })),
    ...(action ? { action } : {}),
    ...(combat ? { combat } : {}),
    ...(pendingCard ? { pendingCard } : {}),
    ...(referendum ? { referendum } : {}),
  };
}

export interface Agent {
  /**
   * `masked` is the SAME information as `view`, in the form the engine
   * itself uses — `redactFor(state, seat)`, which is a real `GameState`
   * with everything this seat may not see already blanked.
   *
   * It exists for a SEARCH agent, which needs to apply a candidate move
   * and look at the result, and cannot do that with a `PlayerView`
   * (a projection, not a game). It is not extra knowledge: it is exactly
   * the object multiplayer already sends to a remote player, so anything
   * readable in it is readable by a person playing that seat from another
   * machine (docs/ai-v2-design.md §2).
   *
   * Optional, so every existing agent, test and fixture is unchanged, and
   * so an agent that does not want it cannot accidentally depend on it.
   */
  decide(
    dp: DecisionPoint,
    options: LegalOption[],
    view: PlayerView,
    masked?: GameState,
  ): string;
  /**
   * Why the last `decide` chose what it did, in words the WHOLE TABLE may
   * read, or null when there is nothing to say
   * (docs/meialua-ideas-design.md §7.1).
   *
   * Asked right after `decide`, before the choice is applied. A reason is
   * posted to every player, so it must name only public facts, and whether
   * one is given must not depend on a hidden card either.
   *
   * Optional, so a human seat, `PassAgent` and `SearchAgent` satisfy the
   * interface unchanged.
   */
  explain?(): string | null;
}

/** Always passes when possible; otherwise takes the first option. Useful
 *  as a filler seat and for termination checks. */
export class PassAgent implements Agent {
  decide(_dp: DecisionPoint, options: LegalOption[], _view: PlayerView): string {
    const pass = options.find((o) => o.kind === "pass");
    const first = options[0];
    if (pass) return pass.id;
    if (!first) throw new Error("no options offered");
    return first.id;
  }
}
