/**
 * The game log in plain English.
 *
 * `GameEvent` is the engine's internal record — precise, and unreadable to
 * a player ("BleedAmountModified actionId=action-12 delta=1"). This turns
 * each event into a sentence about what happened at the table.
 *
 * Two rules:
 *  - Names, not ids. A minion id means nothing to a human, so every event
 *    is rendered against the state to resolve `V1` to "Nikolaus Vermeulen".
 *  - Never leak. The log is rendered from the same redacted state the table
 *    is, so a card the viewer may not see is described as "a card".
 *
 * Every event type has a case, and the switch is exhaustive: a new type is
 * a compile error here until somebody writes its sentence, or decides that
 * it has none because the line beside it already says it.
 */

import { disciplineName } from "../cards/catalog.ts";
import type {
  ActionKind,
  BlockSide,
  GameEvent,
  GameState,
  HandZone,
  MinionId,
  SeatId,
  VampireTitle,
} from "../engine/index.ts";
import { OUST_POOL, isFaceDown, isOwnCard } from "../engine/index.ts";
import { PLACEHOLDER, sightOf } from "../engine/wire.ts";

/** How important a line is — the log dims the routine bookkeeping. */
export type LogWeight = "major" | "normal" | "minor";

export interface LogLine {
  text: string;
  weight: LogWeight;
}

/** What the log itself says about the cards it names. */
interface LogRecord {
  /** The events read so far, as the engine appends to one array. */
  read: number;
  /** Every card that a PUBLIC event named, and the last seat that the event
   *  gave it to. An id keeps its card for the whole game. */
  cards: Map<string, { name: string; seat: SeatId | null }>;
  /** The event type that last mentioned each card. */
  last: Map<string, GameEvent["type"]>;
  /** The trips to an ash heap that no line beside them explains. */
  unexplained: WeakSet<GameEvent>;
  /** The log's length when the table was last looked over (`rememberTable`). */
  lookedAt: number;
  /** The terms of each referendum, in its caller's words, kept from when it
   *  was on the table. */
  terms: WeakMap<GameEvent, string>;
}

const records = new WeakMap<GameState["eventLog"], LogRecord>();

/** The events that put a card in an ash heap and have a line of their own,
 *  or follow one ("plays X"). */
const EXPLAINS_ASH_HEAP: ReadonlySet<GameEvent["type"]> = new Set<GameEvent["type"]>([
  "CardPlayed",
  "CardResolved",
  "CardCanceled",
  "CardFailed",
  "CardDiscarded",
  "CardBurned",
  "LibraryTopBurned",
  "PermanentBurned",
]);

/**
 * Read the log once and keep it: a card that has left the table is still
 * named by the public event that showed it. Only events that EVENT_SIGHT
 * calls public are read, so nothing here names a card the table never saw.
 */
function recordOf(log: GameState["eventLog"]): LogRecord {
  let rec = records.get(log);
  if (!rec || rec.read > log.length) {
    rec = {
      read: 0,
      cards: new Map(),
      last: new Map(),
      unexplained: new WeakSet(),
      lookedAt: -1,
      terms: new WeakMap(),
    };
    records.set(log, rec);
  }
  for (; rec.read < log.length; rec.read++) {
    const ev = log[rec.read]!;
    const e = ev as { cardId?: unknown; name?: unknown; minion?: unknown; seat?: unknown; controller?: unknown };
    if (typeof e.cardId !== "string" || e.cardId === PLACEHOLDER) continue;
    if (ev.type === "CardToAshHeap" && !EXPLAINS_ASH_HEAP.has(rec.last.get(e.cardId) ?? ev.type)) {
      rec.unexplained.add(ev);
    }
    rec.last.set(e.cardId, ev.type);
    if (sightOf(ev) !== "public" || typeof e.name !== "string") continue;
    if (e.name === PLACEHOLDER || isFaceDown({ name: e.name })) continue;
    const before = rec.cards.get(e.cardId);
    const seat = ev.type === "PermanentEnteredPlay" ? (ev.controller ?? ev.seat) : (before?.seat ?? null);
    rec.cards.set(e.cardId, { name: e.name, seat });
    // A contested or recruited minion has an id of its own beside its card's.
    const named = ev.type === "ContestBegan" || ev.type === "AllyEnteredPlay" || ev.type === "VampireTokenEnteredPlay";
    if (named && ev.minion !== undefined) rec.cards.set(ev.minion, { name: e.name, seat });
  }
  return rec;
}

/** A peer is sent a new log with every message, so what it remembers is kept
 *  by the wire's stand-in ID, which is random and never means two cards. */
const WIRE_ID = /^k:[0-9a-f]{12}$/;
const wireNames = new Map<string, string>();

/**
 * Remember the minions that are face up in play. An ousted Methuselah's
 * minions leave the game with no event that names them (p. 43), and the
 * whole log above still talks about them. Asked once for each new length of
 * the log. A game that is loaded or rewound starts with nothing remembered.
 */
function rememberTable(state: GameState): void {
  const rec = recordOf(state.eventLog);
  if (rec.lookedAt === state.eventLog.length) return;
  rec.lookedAt = state.eventLog.length;
  for (const seat of state.seats) {
    for (const x of seat.minions) {
      if (isFaceDown(x) || x.id === PLACEHOLDER) continue;
      if (WIRE_ID.test(x.id)) wireNames.set(x.id, x.name);
      else if (!rec.cards.has(x.id)) rec.cards.set(x.id, { name: x.name, seat: null });
    }
  }
}

/** The name of a card in play, or of one that a public event named. Never a
 *  card that is only in a hand or a pile. */
function publicCard(state: GameState, id: string): { name: string; seat: SeatId | null } | null {
  for (const seat of state.seats) {
    for (const p of seat.permanents ?? []) {
      if (p.card.id === id && !isFaceDown(p.card)) return { name: p.card.name, seat: p.controller ?? seat.id };
    }
    for (const x of seat.minions) {
      for (const p of x.attached ?? []) {
        if (p.card.id === id && !isFaceDown(p.card)) return { name: p.card.name, seat: p.controller ?? seat.id };
      }
    }
  }
  return recordOf(state.eventLog).cards.get(id) ?? null;
}

/** May the viewer read the card that this event names? The wire masks a
 *  peer's log, but the host's own log is the engine's, so the host asks the
 *  same rule (`EVENT_SIGHT`) here. `redactFor` gives `ownPiles` to the
 *  viewer's seat alone, and only a state nobody redacted has a readable
 *  library or crypt. */
function mayRead(state: GameState, ev: GameEvent): boolean {
  const sight = sightOf(ev);
  if (sight === "public" || (sight.nameHidden && !sight.nameHidden(ev))) return true;
  const viewer = state.seats.find((s) => s.ownPiles !== undefined)?.id ?? null;
  if (viewer !== null) return sight.saw(ev, viewer);
  const open = state.seats.some((s) => [...(s.library ?? []), ...(s.crypt ?? [])].some((c) => !isFaceDown(c)));
  return open || sight.saw(ev, null);
}

/** What a minion is called when nothing public names it any more. */
const A_MINION = "a minion";

/** Resolve a minion id to its name, wherever it is on the table. Never the
 *  id: a minion that nothing names any more is "a minion". */
export function minionName(state: GameState, id: MinionId | null | undefined): string {
  if (!id) return "someone";
  for (const seat of state.seats) {
    // `isOwnCard`: a line from before a merge names the card that joined.
    for (const m of seat.minions) if (isOwnCard(m, id)) return isFaceDown(m) ? "a vampire" : m.name;
    for (const u of seat.uncontrolled) {
      if (isOwnCard(u.card, id)) return isFaceDown(u.card) ? "a face-down vampire" : u.card.name;
    }
    for (const m of seat.crypt) if (m.id === id) return "a vampire in the crypt";
  }
  // Burned or otherwise gone: the log still has to name it. The log is
  // narrated against the CURRENT state, so a vampire that came into play
  // and has since burned is in its owner's ash heap — the one fully public
  // zone (p. 16) — and keeps its id there.
  for (const seat of state.seats) {
    for (const c of seat.ashHeap ?? []) if (c.id === id) return c.name;
  }
  return recordOf(state.eventLog).cards.get(id)?.name ?? wireNames.get(id) ?? A_MINION;
}

/** "Alice's Nikolaus Vermeulen" — a minion with its controller. */
export function owned(state: GameState, id: MinionId | null | undefined): string {
  if (!id) return "someone";
  for (const seat of state.seats) {
    if (seat.minions.some((m) => isOwnCard(m, id))) {
      return `${seat.id}'s ${minionName(state, id)}`;
    }
  }
  return minionName(state, id);
}

/** A drawn card's name, while it is in a hand that the viewer may read. */
function handCardName(state: GameState, cardId: string): string {
  for (const seat of state.seats) {
    for (const c of seat.hand) {
      if (c.id === cardId) return isFaceDown(c) ? "a card" : c.name;
    }
  }
  return "a card";
}

/** A minion's owned name, or a card in play's name, for an id that may be
 *  either (a hand tool's lock and counter reach both). */
function inPlayName(state: GameState, id: string | undefined): string {
  if (!id) return "a card";
  if (state.seats.some((seat) => seat.minions.some((x) => x.id === id))) return owned(state, id);
  return publicCard(state, id)?.name ?? "a card";
}

/** A name from an event, or "a card" when the wire masked it. */
const seen = (name: string): string =>
  name === PLACEHOLDER || isFaceDown({ name }) ? "a card" : name;

/** "2 votes", but "2 blood" and "2 pool", as every card prints them. */
const plural = (n: number, one: string, many = one === "blood" || one === "pool" ? one : `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/** Where the prisci block stands after a ballot moved, or nothing when none
 *  did (p. 40). docs/ballots-design.md §2 */
const blockSays = (side: BlockSide | undefined): string =>
  side === undefined
    ? ""
    : side === "abstain"
      ? " The prisci block abstains."
      : ` The prisci block's 3 votes go ${side}.`;

/** " (2 votes and 1 ballot cancelled)", or nothing when none were. */
const castsMoved = (votes: number, ballots: number | undefined, verb: string): string => {
  const parts = [
    ...(votes > 0 ? [plural(votes, "vote")] : []),
    ...(ballots ? [plural(ballots, "ballot")] : []),
  ];
  return parts.length > 0 ? ` (${parts.join(" and ")} ${verb})` : "";
};

/** A hand tool's move, in words: which pile, where to, and the card only
 *  when the line names it (it came from a public ash heap). The move's own
 *  event names it to whoever saw it (docs/hand-play-design.md §9.4 gap 4). */
function handMove(ev: Extract<GameEvent, { type: "HandToolUsed" }>): string {
  const card = ev.name !== undefined ? seen(ev.name) : ev.random ? "a card at random" : "a card";
  const pile = ev.target ?? "someone";
  const from: Record<HandZone, string> = {
    hand: "hand",
    library: "library",
    libraryTop: "library",
    libraryBottom: "library",
    ashHeap: "ash heap",
    removed: "removed cards",
    crypt: "crypt",
    uncontrolled: "uncontrolled region",
  };
  const to: Record<HandZone, string> = {
    hand: "the hand",
    library: "shuffled into the library",
    libraryTop: "the top of the library",
    libraryBottom: "the bottom of the library",
    ashHeap: "the ash heap",
    removed: "out of the game",
    crypt: "the crypt",
    uncontrolled: "the uncontrolled region",
  };
  const where = ev.to === "library" ? to.library : `to ${to[ev.to ?? "ashHeap"]}`;
  return `move ${card} from ${pile}'s ${from[ev.from ?? "hand"]} ${where}`;
}

/** A title as the table says it: the noun, and the noun with its article. */
const TITLES: Record<VampireTitle, readonly [string, string]> = {
  primogen: ["primogen", "a primogen"],
  prince: ["prince", "a prince"],
  baron: ["baron", "a baron"],
  justicar: ["justicar", "a justicar"],
  innerCircle: ["Inner Circle member", "an Inner Circle member"],
  bishop: ["bishop", "a bishop"],
  archbishop: ["archbishop", "an archbishop"],
  priscus: ["priscus", "a priscus"],
  cardinal: ["cardinal", "a cardinal"],
  regent: ["regent", "the regent"],
  // Printed on independent vampires (p. 40), never granted or contested.
  votes1: ["1 vote", "titled, with 1 vote"],
  votes2: ["2 votes", "titled, with 2 votes"],
  magaji: ["magaji", "a magaji"],
  kholo: ["kholo", "a kholo"],
};

/** A source that is no card. The stealth that an action has of its own names
 *  the action's kind. */
const SOURCES: Record<ActionKind | "unlock-and-block", string> = {
  bleed: "bleed",
  hunt: "hunt",
  leaveTorpor: "leaving torpor",
  diablerize: "diablerie",
  rescue: "rescue",
  equip: "equip",
  becomeAnarch: "becoming Anarch",
  cardEffect: "the action",
  "unlock-and-block": "unlocking to block",
};
const sourceSays = (source: string): string => (SOURCES as Record<string, string | undefined>)[source] ?? source;

/** "gets a stun counter", "loses 2 stun counters", "gets 3 counters". */
const countersMoved = (delta: number, kind = ""): string => {
  const what = kind ? `${kind} counter` : "counter";
  const n = Math.abs(delta);
  return `${delta > 0 ? "gets" : "loses"} ${n === 1 ? `a ${what}` : `${n} ${what}s`}`;
};

/**
 * A referendum's terms in words, or null when nothing readable is left.
 *
 * While the referendum is on the table, that is the sentence its caller
 * chose (`termsLabel`), and it is kept. When nobody saw it there, only the
 * event is left, so the line names who and what was chosen; the line before
 * it names the card.
 */
function termsSay(ev: Extract<GameEvent, { type: "TermsChosen" }>, state: GameState): string | null {
  const isSeat = (x: string): boolean => state.seats.some((s) => s.id === x);
  /** A chosen thing by name, or null for an id that nothing names. */
  const thing = (id: string): string | null => {
    if (isSeat(id)) return id;
    const name = minionName(state, id);
    return name === A_MINION ? (publicCard(state, id)?.name ?? null) : owned(state, id);
  };
  const ids: string[] = [];
  const parts: string[] = [];
  for (const [key, value] of Object.entries(ev.terms)) {
    // `x` and `swap` count and flag; `others` is everyone not chosen.
    if (key === "x" || key === "swap" || key === "others") continue;
    if (key === "clan") {
      parts.push(value);
      continue;
    }
    for (const item of value.split(",").filter(Boolean)) {
      // "Bob=2" and "card:<id>=1" carry their own amounts.
      const [who = "", amount] = item.split("=");
      const id = who.replace(/^card:/, "");
      if (!isSeat(id)) ids.push(id);
      const name = thing(id);
      if (name !== null) parts.push(amount !== undefined && isSeat(id) ? `${amount} to ${name}` : name);
    }
  }
  const kept = recordOf(state.eventLog).terms;
  const frame = (state.frames ?? []).find((f) => f.kind === "referendum" && f.actionId === ev.actionId);
  const label = frame?.kind === "referendum" && frame.step !== "terms" ? frame.termsLabel : undefined;
  // A label can spell a choice by its id ("Expel: …"). Those terms are read
  // from the event instead.
  if (label && !ids.some((id) => label.includes(id))) {
    // "Allocate: Bob=2,Carol=1" is "allocate 2 to Bob, 1 to Carol".
    let said = label.replace(/^Choose:? /, "").replace(/^Allocate: /, "allocate ");
    for (const s of [...state.seats].sort((a, b) => b.id.length - a.id.length)) {
      said = said
        .split(`${s.id}=`)
        .map((rest, i) => (i === 0 ? rest : rest.replace(/^\d+/, (n) => `${n} to ${s.id}`)))
        .join("");
    }
    said = said.replace(/,(?=\S)/g, ", ").replace(/^(Grant|Take|Banish|Burn|Lock) /, (verb) => verb.toLowerCase());
    kept.set(ev, said);
    return said;
  }
  return kept.get(ev) ?? (parts.length > 0 ? parts.join(", ") : null);
}

/**
 * One event as a sentence, or null to omit it — used only for events that
 * repeat the line beside them, or that the table can't see.
 */
export function narrate(ev: GameEvent, state: GameState): LogLine | null {
  if (state.eventLog) rememberTable(state);
  const line = sentence(ev, state);
  // "A minion locks.", but a player's own name keeps the case they gave it.
  return line && /^an? /.test(line.text) ? { ...line, text: `A${line.text.slice(1)}` } : line;
}

function sentence(ev: GameEvent, state: GameState): LogLine | null {
  const M = (id: MinionId | null | undefined): string => owned(state, id);
  const m = (id: MinionId | null | undefined): string => minionName(state, id);

  switch (ev.type) {
    // -- turn structure ----------------------------------------------------
    case "TurnBegan":
      return { text: `— ${ev.seat}'s turn ${ev.turnNumber} —`, weight: "major" };

    // -- actions -----------------------------------------------------------
    case "ActionAnnounced": {
      const who = M(ev.acting);
      const seats = ev.targetSeats ?? (ev.target ? [ev.target] : []);
      const at = seats.length > 0 ? ` targeting ${seats.join(" and ")}` : "";
      const kind =
        ev.actionKind === "bleed"
          ? `bleeds ${ev.target ?? "their prey"}`
          : ev.actionKind === "hunt"
            ? "hunts"
            : ev.actionKind === "leaveTorpor"
              ? "tries to leave torpor"
              : ev.actionKind === "diablerize"
                ? "attempts diablerie"
                : ev.actionKind === "rescue"
                  ? "attempts a rescue"
                  : ev.actionKind === "equip"
                    ? "equips from another minion"
                    : ev.actionKind === "becomeAnarch"
                    ? "tries to become Anarch"
                    : // NAME THE ACTION. A card-driven action used to read
                    // "takes an action", which is the commonest line in
                    // the game saying the least of any of them; the card
                    // now travels on the event.
                    ev.cardName
                    ? `takes the ${ev.cardName} action${at}${ev.playsCard ? ` with ${ev.playsCard}` : ""}${
                        ev.callsReferendumOf ? ` to call the referendum of ${ev.callsReferendumOf}` : ""
                      }`
                    : `takes an action${at}`;
      return { text: `${who} ${kind}.`, weight: "major" };
    }
    case "ActionResolved":
      return {
        text: ev.success ? "The action succeeds." : "The action fails.",
        weight: "normal",
      };
    case "ActionContinued":
      return { text: "The action continues as if unblocked.", weight: "normal" };
    case "CardResolved":
      // "X plays Y" has already said it.
      return null;
    case "ActionCanceled":
      return { text: "The action is canceled.", weight: "normal" };
    case "CardPlayed":
      return {
        text: `${ev.minion ? M(ev.minion) : ev.seat} plays ${ev.name}${
          ev.mode === "superior" ? " (superior)" : ""
        }${ev.byHand ? " by hand" : ""}${ev.playsCard ? `, naming ${ev.playsCard}` : ""}${ev.through ? ` with ${ev.through}` : ""}.`,
        weight: "normal",
      };
    case "CardCanceled":
      return { text: `${ev.name} is cancelled.`, weight: "major" };
    case "CardFailed":
      return { text: `${ev.name} fails: the minion playing it left play.`, weight: "major" };
    case "TargetChanged":
      return { text: `The action is redirected from ${ev.from} to ${ev.to}.`, weight: "major" };
    case "MinionBarredThisTurn":
      return {
        text: `${ev.name}: ${M(ev.minion)} can't block or play reaction cards while ${M(ev.acting)} acts this turn.`,
        weight: "major",
      };
    case "SeatCounterChanged":
      // The tool's own line (`HandToolUsed`) says who did it; this is the
      // count the table now sees.
      return {
        text: `${ev.seat} ${countersMoved(ev.delta, ev.name)} (${ev.card}).`,
        weight: "minor",
      };
    case "MinionExpelled":
      return {
        text: `${M(ev.minion)} can't block, play reaction cards, or cast votes or ballots this turn.`,
        weight: "major",
      };
    case "RedListMarked":
      return { text: `${ev.seat} marks ${M(ev.minion)}, a Red List minion, for this turn.`, weight: "normal" };
    case "RedListGained":
      return { text: `${M(ev.minion)} becomes Red List.`, weight: "major" };

    // -- blocking ----------------------------------------------------------
    case "BlocksDeclined":
      return { text: `${ev.seat} doesn't block.`, weight: "minor" };
    case "BlockDeclared":
      return { text: `${M(ev.blocker)} attempts to block.`, weight: "normal" };
    case "BlockSucceeded":
      return { text: `${m(ev.blocker)} blocks!`, weight: "major" };
    case "BlockFailed":
      return { text: `${m(ev.blocker)} fails to block.`, weight: "normal" };
    case "BlockAttemptCancelled":
      // Withdrawing is a choice, not a failure — the log has to say which.
      return { text: `${M(ev.blocker)} withdraws from the block.`, weight: "normal" };
    case "StealthModified":
      return {
        text: `Stealth ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${sourceSays(ev.source)}).`,
        weight: "minor",
      };
    case "InterceptModified":
      return {
        text: `${m(ev.minion)}: intercept ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${sourceSays(ev.source)}).`,
        weight: "minor",
      };
    case "HandToolUsed": {
      // The line the table checks a hand-played card by
      // (docs/hand-play-design.md §2): who applied what, to whom.
      const d = ev.delta ?? 0;
      const n = `${d > 0 ? "+" : ""}${d}`;
      const to = d > 0 ? "to" : "from";
      const what = ((): string => {
        switch (ev.tool) {
          case "pool":
            return `${n} pool ${to} ${ev.target ?? "someone"}`;
          case "blood": {
            // §14.13 (0.13.49): the clause's own words, after combat ends.
            if (ev.afterCombat) return `after combat ends, ${M(ev.target)} burns ${-d} blood or life`;
            if (ev.pile === undefined) return `${n} blood ${to} ${M(ev.target)}`;
            // Face down to all but its owner (p. 14): named only to them.
            const nm = minionName(state, ev.target);
            const named = nm !== A_MINION && nm !== "a face-down vampire" && nm !== PLACEHOLDER;
            return `${n} blood ${to} ${named ? nm : `a vampire in ${ev.pile}'s uncontrolled region`}`;
          }
          case "lock":
          case "unlock":
            return `${ev.tool} ${inPlayName(state, ev.target)}`;
          case "counter":
            return `${n} counter ${d > 0 ? "on" : "from"} ${inPlayName(state, ev.target)}`;
          case "draw":
            return `${ev.target ?? "someone"} draws a card`;
          case "stealth":
            return `${n} stealth`;
          case "intercept":
            return `${n} intercept to ${M(ev.target)}`;
          case "bleed":
            return `${n} bleed`;
          case "votes":
            // To a vampire, or to a Methuselah (Vox Senis).
            return `${n} ${Math.abs(d) === 1 ? "vote" : "votes"} to ${
              state.seats.some((s) => s.id === ev.target) ? ev.target : M(ev.target)
            }`;
          // §9.4 gap 4 (0.12.36).
          case "endAction":
            return "the action ends";
          case "failAction":
            return "the action fails";
          case "blockFails":
            return `${M(ev.target)}'s block attempt fails`;
          case "unblocked":
            return "the action continues as if unblocked";
          case "cancel":
            return `cancel ${ev.name !== undefined ? seen(ev.name) : "a card"} as it is played`;
          case "takeEdge":
            return "take the Edge";
          case "burnEdge":
            return "burn the Edge";
          case "torpor":
            return `send ${M(ev.target)} to torpor`;
          case "burnMinion":
            return `burn ${ev.name !== undefined ? seen(ev.name) : M(ev.target)}`;
          case "burnCard":
            return `burn ${ev.name !== undefined ? seen(ev.name) : inPlayName(state, ev.target)}`;
          case "life":
            return `-1 life from ${ev.name !== undefined ? seen(ev.name) : inPlayName(state, ev.target)}`;
          case "damage":
            return `1 damage to ${M(ev.target)}`;
          case "skipUnlock":
            return `${M(ev.target)} does not unlock as normal next unlock phase`;
          case "spotBar":
            return `${M(ev.target)} is barred from blocking and reactions this turn`;
          case "move":
            return handMove(ev);
          case "look":
            return `look at ${ev.target ?? "someone"}'s hand`;
          // §13.3 (0.13.43): what was seen is named only in the looker's
          // own choice, never here.
          case "lookLibrary":
            return `look at the top ${d === 1 ? "card" : `${d} cards`} of ${ev.target ?? "someone"}'s library`;
          case "show":
            return `show a card from their hand to the table`;
          // §9.5 step 4 (0.12.37): the combat tools.
          case "strike": {
            const aspect = ev.target ?? "";
            if (aspect.startsWith("kind:")) return `the strike is ${aspect.slice("kind:".length)}`;
            if (aspect === "amount") return `${n} to the strike`;
            return `${d > 0 ? "" : "no longer "}${aspect === "first" ? "first strike" : aspect}`;
          }
          case "maneuver":
            return `an optional maneuver for ${M(ev.target)} this combat`;
          case "press":
            return `an optional press for ${M(ev.target)} this round`;
          case "pressCombat":
            return `an optional press for ${M(ev.target)} this combat`;
          case "additionalStrike":
            return `an additional strike${ev.limited ? " (limited)" : ""} for ${M(ev.target)}`;
          case "strength":
            return `${n} strength to ${M(ev.target)} ${ev.scope === "combat" ? "this combat" : "this round"}`;
          case "prevent":
            return `prevent ${d} damage to ${M(ev.target)}`;
          case "firstStrike":
            return `${M(ev.target)} gets first strike this round`;
          case "range":
            return `the range is ${ev.target ?? "set"}`;
          case "endCombat":
            return "combat ends";
          // §14.3 (0.13.48): queued with the combat-ends strike.
          case "asIfUnblocked":
            return `after combat ends, ${M(ev.target)}'s action continues as if unblocked`;
          // §9.5 step 5: a hand vampire's ability opens its window.
          case "use":
            // §13.2: a counter's clause, in its holder's own unlock phase.
            if (ev.target?.startsWith("seatCounter:")) {
              return `apply the ${ev.target.slice("seatCounter:".length)} counter's clause`;
            }
            return `use ${M(ev.target)}'s ability`;
          case "seatCounter":
            return `${n} ${ev.name ?? ""} counter ${to} ${ev.target ?? "someone"}`;
        }
      })();
      const behalf = ev.onBehalfOf !== undefined ? ` for ${ev.onBehalfOf}` : "";
      return { text: `${ev.seat} applied ${seen(ev.card)} by hand${behalf}: ${what}.`, weight: "normal" };
    }
    case "ActionInterceptModified":
      return {
        text: `All minions: intercept ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };
    case "BlockCostImposed":
      return {
        text: `Blocking this action now costs ${plural(ev.amount, "blood")} (${ev.source}).`,
        weight: "normal",
      };
    case "BleedAmountModified":
      return {
        text: `Bleed ${ev.delta >= 0 ? "+" : ""}${ev.delta} (${ev.source}).`,
        weight: "minor",
      };

    // -- combat ------------------------------------------------------------
    case "CombatBegan":
      return { text: `Combat: ${m(ev.acting)} vs ${m(ev.opposing)}.`, weight: "major" };
    case "RangeSet":
      return { text: `Range is now ${ev.range}.`, weight: "minor" };
    case "StrikeChosen":
      return { text: `${m(ev.minion)} strikes: ${ev.strike}.`, weight: "normal" };
    case "DamageInflicted":
      return {
        text: `${m(ev.minion)} takes ${plural(ev.amount, "damage", "damage")}${
          ev.aggravated ? " (aggravated)" : ""
        }.`,
        weight: "normal",
      };
    case "DamagePrevented":
      return { text: `${m(ev.minion)} prevents ${plural(ev.amount, "damage", "damage")}.`, weight: "normal" };
    case "DamageMended":
      return { text: `${m(ev.minion)} mends ${plural(ev.amount, "damage", "damage")}.`, weight: "minor" };
    case "CapacityReduced":
      return { text: `${m(ev.minion)} loses ${ev.amount} capacity.`, weight: "normal" };
    case "DamageImmune":
      return {
        text: `${m(ev.minion)} is immune to ${plural(ev.amount, "damage", "damage")}${ev.source ? ` from ${m(ev.source)}` : ""}.`,
        weight: "normal",
      };
    case "WentToTorpor":
      return { text: `${M(ev.minion)} goes to torpor.`, weight: "major" };
    case "LeftTorpor":
      return { text: `${M(ev.minion)} leaves torpor.`, weight: "major" };
    case "TorporPending":
      return { text: `${M(ev.minion)} is going to torpor.`, weight: "normal" };
    case "TorporPrevented":
      return { text: `${M(ev.minion)} is kept out of torpor.`, weight: "major" };
    case "BurnPending":
      return { text: `${M(ev.minion)} is about to be burned.`, weight: "normal" };
    case "BurnReplaced":
      return { text: `${M(ev.minion)} is saved from being burned.`, weight: "major" };
    case "CombatEnded":
      return { text: `Combat ends after ${plural(ev.rounds, "round")}.`, weight: "normal" };
    case "CombatCancelled":
      return { text: `${m(ev.acting)} and ${m(ev.opposing)} don't enter combat.`, weight: "normal" };
    case "PressGranted":
      return { text: `${m(ev.minion)} gets an optional press.`, weight: "minor" };
    case "PressUsed":
      return {
        text: ev.toContinue ? `${ev.seat} presses to continue combat.` : `${ev.seat} cancels the press.`,
        weight: "normal",
      };
    case "StrengthSet":
      return { text: `${m(ev.minion)}: strength set to ${ev.value}.`, weight: "minor" };

    // -- counters ----------------------------------------------------------
    case "BloodGained":
      return { text: `${M(ev.minion)} gains ${plural(ev.amount, "blood")}.`, weight: "normal" };
    case "BloodBurned":
      return { text: `${M(ev.minion)} burns ${plural(ev.amount, "blood")}.`, weight: "normal" };
    case "PoolGained":
      return { text: `${ev.seat} gains ${plural(ev.amount, "pool")}.`, weight: "normal" };
    case "PoolBurned":
      return { text: `${ev.seat} burns ${plural(ev.amount, "pool")}.`, weight: "major" };
    case "EdgeTaken":
      return { text: `${ev.seat} takes the Edge.`, weight: "normal" };
    case "EdgeBurned":
      return { text: `${ev.seat} burns the Edge.`, weight: "normal" };
    case "HuntingGroundUsed":
      // Bookkeeping for "one hunting ground each turn": the blood gained has
      // its own line.
      return null;
    case "CorruptionChanged":
      return {
        text: `${M(ev.minion)} ${countersMoved(ev.delta, "corruption")} of ${ev.seat}'s.`,
        weight: "normal",
      };
    case "MinionCountersChanged":
      return { text: `${M(ev.minion)} ${countersMoved(ev.delta, ev.kind)}.`, weight: "normal" };
    case "CountersChanged":
      if (ev.delta === 0) return null;
      return { text: `${inPlayName(state, ev.cardId)} ${countersMoved(ev.delta)}.`, weight: "minor" };
    case "PermanentCountersChanged":
      return { text: `${inPlayName(state, ev.cardId)} ${countersMoved(ev.delta, ev.kind)}.`, weight: "normal" };
    case "RetainerLifeBurned":
      return { text: `${inPlayName(state, ev.cardId)} burns ${ev.amount} life.`, weight: "normal" };
    case "RetainerLifeGained":
      return { text: `${inPlayName(state, ev.cardId)} gains ${ev.amount} life.`, weight: "normal" };
    case "CoinFlipped":
      return { text: `${M(ev.minion)} flips a coin: ${ev.tails ? "tails" : "heads"}.`, weight: "normal" };
    case "SecretPicked":
      return { text: `${ev.seat} chooses secretly.`, weight: "minor" };
    case "SecretRevealed": {
      const picks = Object.entries(ev.picks).map(([s, p]) => `${s} ${p}`).join(", ");
      return { text: `Revealed: ${picks}.`, weight: "major" };
    }
    case "SeatsSwitched":
      return { text: `${ev.a} and ${ev.b} switch places.`, weight: "major" };

    // -- minions in and out ------------------------------------------------
    case "MinionLocked":
      return { text: `${m(ev.minion)} locks.`, weight: "minor" };
    case "MinionUnlocked":
      return { text: `${m(ev.minion)} unlocks.`, weight: "minor" };
    // Nocturn at superior, and Political Struggle's payoff.
    case "ActionRepeatGranted":
      return {
        text: `${M(ev.minion)} can perform ${ev.cardName} again this turn, for ${ev.blood} more blood.`,
        weight: "minor",
      };
    case "VotesGained":
      return { text: `${M(ev.minion)} gains ${plural(ev.amount, "vote")} from ${ev.source}.`, weight: "major" };
    case "MinionWoke":
      return { text: `${m(ev.minion)} wakes.`, weight: "minor" };
    case "MinionBurned":
      return { text: `${M(ev.minion)} is burned.`, weight: "major" };
    case "MinionRemovedFromGame":
      return { text: `${M(ev.minion)} is removed from the game.`, weight: "major" };
    case "DiablerieCommitted":
      return { text: `${M(ev.diablerist)} commits diablerie on ${M(ev.victim)}.`, weight: "major" };
    case "BloodHuntCalled":
      return { text: `A blood hunt is called on ${M(ev.diablerist)}.`, weight: "major" };
    case "DisciplineGained":
      return { text: `${M(ev.minion)} gains a level of ${disciplineName(ev.discipline)}.`, weight: "normal" };
    case "TitleGranted": {
      const [noun, withArticle] = TITLES[ev.title];
      const title = ev.city ? `${noun} of ${ev.city}` : withArticle;
      return {
        text: ev.restored ? `${M(ev.minion)} is ${title} again.` : `${M(ev.minion)} becomes ${title}.`,
        weight: "major",
      };
    }
    case "TitleLost":
      return { text: `${M(ev.minion)} loses their title.`, weight: "major" };
    case "MinionMovedFromAshHeap":
      return {
        text:
          ev.region === "uncontrolled"
            ? `${ev.seat} moves ${ev.name} from ${ev.heapSeat}'s ash heap to their uncontrolled region.`
            : `${ev.seat} moves ${ev.name} from ${ev.heapSeat}'s ash heap to their ready region with ${plural(ev.blood, "blood")}${ev.locked ? ", locked" : ""}.`,
        weight: "major",
      };
    case "VampireEnteredPlay":
      return {
        text: `${ev.seat} brings ${minionName(state, ev.minion)} into play with ${plural(ev.blood, "blood")}.`,
        weight: "major",
      };
    case "VampireMerged":
      return {
        text: `${ev.seat} merges ${ev.base} and ${ev.advanced} into one vampire.`,
        weight: "major",
      };
    case "AllyEnteredPlay":
      return { text: `${ev.seat} brings ${ev.name} into play.`, weight: "major" };
    case "VampireTokenEnteredPlay": {
      // "a capacity-1 anarch Brujah vampire" / "a capacity-1 vampire".
      const kind = [ev.sect, ev.clan, "vampire"].filter(Boolean).join(" ");
      return {
        text: `${ev.seat} creates ${ev.name}, a capacity-${ev.capacity} ${kind} with no blood.`,
        weight: "major",
      };
    }
    case "CardLeftZone":
      return {
        text: `${ev.seat} takes ${ev.name} from their ${
          ev.zone === "ashHeap" ? "ash heap" : ev.zone
        }.`,
        weight: "minor",
      };
    case "ControlChanged":
      return {
        text: `${ev.target === "minion" ? m(ev.id) : inPlayName(state, ev.id)} now answers to ${ev.to}.`,
        weight: "major",
      };

    // -- cards in play -----------------------------------------------------
    case "PermanentEnteredPlay":
      return {
        text: `${ev.seat} puts ${ev.name} into play${
          // A minion's own card text rides in as a SELF-attached entry
          // (an ally, a token vampire), and `attachedTo` is then the card
          // itself — "puts War Ghoul into play on War Ghoul". Say it once.
          ev.attachedTo && ev.attachedTo !== ev.cardId ? ` on ${m(ev.attachedTo)}` : ""
        }.`,
        weight: "normal",
      };
    case "PermanentBurned":
      return { text: `${ev.name} is ${ev.removed ? "removed from the game" : "burned"}.`, weight: "normal" };
    case "CardRemovedFromGame":
      return { text: `${ev.name} is removed from the game.`, weight: "normal" };
    case "PermanentMoved": {
      const card = inPlayName(state, ev.cardId);
      if (ev.because === undefined) return { text: `${card} moves to ${M(ev.to)}.`, weight: "normal" };
      // A kholo moves by itself, so its line says why.
      const from = ev.from === undefined ? "" : ` from ${M(ev.from)}`;
      const why = ev.because === "older" ? "who is older and has no title" : "because its bearer can't have it now";
      return { text: `${card} moves${from} to ${M(ev.to)}, ${why}.`, weight: "normal" };
    }
    case "PermanentSetAside":
      // Held only until its card's question is answered: that answer is the
      // next line about it, "moves to" or "is burned".
      return null;
    case "EquipmentMoved":
      return {
        text: `${inPlayName(state, ev.cardId)} moves from ${M(ev.from)} to ${M(ev.to)}.`,
        weight: "normal",
      };
    case "CardTurnedDown":
      return {
        text: `${ev.name} on ${m(ev.minion)} is turned face down: it's out of play until ${ev.contest ? "its title is no longer contested" : "the end of the action"}.`,
        weight: "normal",
      };
    case "CardTurnedUp":
      return ev.minion === null
        ? null
        : { text: `${ev.name} on ${m(ev.minion)} is turned face up, back in play.`, weight: "normal" };
    case "TrophyAwarded":
      return { text: `${inPlayName(state, ev.cardId)} is awarded to ${M(ev.to)}.`, weight: "major" };

    // -- contests (p. 17-18) -----------------------------------------------
    case "ContestLapsed":
      return { text: `${ev.seat}'s ${ev.name} is burned: its contest is over.`, weight: "normal" };
    case "ContestSeized":
      return {
        text: `${ev.from} yields ${ev.name}, and ${ev.seat} takes control of it, face up.`,
        weight: "major",
      };
    case "ContestBegan":
      if (ev.contests) {
        return { text: `${ev.seat} contests ${ev.contests.name} with ${ev.name}.`, weight: "major" };
      }
      return {
        text: `${ev.name} is contested: ${ev.seat}'s copy goes face down, out of play.`,
        weight: "major",
      };
    case "ContestPaid":
      return {
        text: `${ev.seat} pays 1 pool to keep contesting ${ev.name}.`,
        weight: "normal",
      };
    case "ContestYielded":
      return { text: `${ev.seat} yields ${ev.name}; it is burned.`, weight: "major" };
    case "ContestWon":
      return {
        text: `${ev.seat} wins the contest for ${ev.name}; it returns, unlocked.`,
        weight: "major",
      };
    case "MinionSectChanged":
      return {
        text: `${m(ev.minion)} becomes ${ev.sect[0]!.toUpperCase()}${ev.sect.slice(1)}.`,
        weight: "major",
      };
    case "TitleContested":
      return {
        text: `${m(ev.minion)}'s claim to ${TITLES[ev.title][0]}${
          ev.city ? ` of ${ev.city}` : ""
        } is contested — no title until it is settled.`,
        weight: "major",
      };
    case "TitleYielded":
      return {
        text: `${m(ev.minion)} yields the title of ${TITLES[ev.title][0]}, for good.`,
        weight: "major",
      };
    case "PermanentLocked":
    case "PermanentUnlocked": {
      const verb = ev.type === "PermanentLocked" ? "lock" : "unlock";
      const card = publicCard(state, ev.cardId);
      return {
        text: card?.seat ? `${card.seat} ${verb}s ${card.name}.` : `${card?.name ?? "a card"} ${verb}s.`,
        weight: "minor",
      };
    }
    case "CardBurned":
      return { text: `${ev.name} goes to the ash heap.`, weight: "minor" };
    case "CardToAshHeap":
      // Every other trip there follows a line that says why, and names it.
      return recordOf(state.eventLog).unexplained.has(ev)
        ? { text: `${ev.name} goes to ${ev.seat}'s ash heap.`, weight: "minor" }
        : null;
    case "LibraryTopRevealed":
      return { text: `${ev.name} is revealed on top of ${ev.seat}'s library.`, weight: "normal" };
    case "LibraryTopBurned":
      return { text: `${ev.name} is burned from ${ev.seat}'s library.`, weight: "normal" };

    // -- hidden zones (never name a card the viewer cannot see) ------------
    case "CardDrawn":
      return {
        text: `${ev.seat} draws ${mayRead(state, ev) ? handCardName(state, ev.cardId) : "a card"}.`,
        weight: "minor",
      };
    case "CardDiscarded":
      // Face up in the ash heap (p. 16), so the log's own record names it.
      return {
        text: `${ev.seat} ${ev.burned ? "burns" : "discards"} ${publicCard(state, ev.cardId)?.name ?? "a card"}${ev.burned ? " from their hand" : ""}.`,
        weight: "minor",
      };
    case "CryptCardDrawn":
      return { text: `${ev.seat} draws a vampire from their crypt.`, weight: "minor" };
    case "CryptCardSearched":
      // Public by the card's own word: "show it to all players".
      return {
        text: `${ev.seat} finds ${ev.name} in their crypt and moves them to the uncontrolled region.`,
        weight: "minor",
      };
    case "CryptShuffled":
      return { text: `${ev.seat} shuffles their crypt.`, weight: "minor" };
    case "LibraryShuffled":
      return { text: `${ev.seat} shuffles their library.`, weight: "minor" };
    case "CardStored":
      // A face-DOWN store must not name the card: the event itself carries
      // the real name, so it is only used when it is public. The card it
      // sits on is in play, and always is.
      return {
        text: ev.faceUp
          ? `${ev.seat} puts ${ev.name} on ${inPlayName(state, ev.holder)}, out of play.`
          : `${ev.seat} puts a card face down on ${inPlayName(state, ev.holder)}.`,
        weight: "minor",
      };
    case "StoredCardDrawn":
      return {
        text: `${ev.seat} draws from ${inPlayName(state, ev.holder)} instead of their library.`,
        weight: "minor",
      };

    // -- cards moving somewhere face down ----------------------------------
    // A peer is sent these MASKED (docs/stand-in-ids-design.md §3.4): the
    // card's ID is a placeholder and, where nobody was shown it, so is its
    // name. `seen` reads either; none of these lines needs the ID. The
    // host's own log is not masked, so `mayRead` asks the same rule here.
    case "CardBuried":
      return {
        text: `${ev.seat} puts ${mayRead(state, ev) ? seen(ev.name) : "a card"} from their hand on the bottom of their library.`,
        weight: "minor",
      };
    case "LibraryCardMoved":
      return { text: `${ev.seat} rearranges their library.`, weight: "minor" };
    case "CardToLibraryBottom":
    case "AshHeapCardToLibrary":
      return {
        text: `${ev.seat} puts ${seen(ev.name)} from their ash heap into their library.`,
        weight: "minor",
      };
    case "StoredCardToLibrary":
      return {
        text: `${ev.seat} puts ${mayRead(state, ev) ? seen(ev.name) : "a card"} from ${inPlayName(state, ev.holder)} into their library.`,
        weight: "minor",
      };
    case "PermanentShuffledIntoLibrary":
      return {
        text: `${ev.seat} shuffles ${seen(ev.name)} into their library.`,
        weight: "minor",
      };
    case "CardTakenFromAshHeap":
      // The ash heap is public, so the table saw which card.
      return {
        text: `${ev.seat} takes ${publicCard(state, ev.cardId)?.name ?? "a card"} from their ash heap into their hand.`,
        weight: "minor",
      };
    case "CardSearchedToHand":
      return {
        text: `${ev.seat} searches their library and takes ${mayRead(state, ev) ? seen(ev.name) : "a card"} into their hand.`,
        weight: "minor",
      };
    case "CardReturnedToHand":
      return { text: `${seen(ev.name)} returns to ${ev.seat}'s hand.`, weight: "minor" };
    case "CryptCardBuried":
      return {
        text: `${ev.seat} puts a vampire from their uncontrolled region on the bottom of their crypt.`,
        weight: "minor",
      };
    case "UncontrolledBuried":
      return {
        text: `A card from ${ev.seat}'s uncontrolled region goes to the bottom of their crypt.`,
        weight: "normal",
      };
    case "UncontrolledRemovedFromGame":
      return {
        text: `${ev.seat} removes a vampire in their uncontrolled region from the game.`,
        weight: "minor",
      };
    case "MovedToUncontrolled":
      return { text: `A vampire returns to ${ev.seat}'s uncontrolled region.`, weight: "normal" };
    case "UncontrolledChosen":
      return { text: `${inPlayName(state, ev.cardId)} chooses a vampire in an uncontrolled region.`, weight: "minor" };
    case "UncontrolledBloodAdded":
    case "PoolMovedToUncontrolled":
      return {
        text: `${ev.seat} moves blood onto a vampire in their uncontrolled region.`,
        weight: "minor",
      };
    case "UncontrolledBloodBurned":
      return {
        text: `${ev.amount} blood is burned from a vampire in ${ev.seat}'s uncontrolled region.`,
        weight: "minor",
      };
    case "CounterMovedToPool":
      return {
        text: `${ev.seat} moves blood from a vampire in their uncontrolled region to their pool.`,
        weight: "minor",
      };

    // -- politics ----------------------------------------------------------
    case "ReferendumCalled":
      return { text: `${ev.seat} calls a referendum with ${ev.cardName}.`, weight: "major" };
    case "TermsChosen": {
      const terms = termsSay(ev, state);
      return { text: terms === null ? "The terms are chosen." : `Terms: ${terms}.`, weight: "normal" };
    }
    case "ReferendumCancelled":
      return {
        text: `The ${ev.cardName ? `referendum with ${ev.cardName}` : "blood hunt referendum"} is cancelled.`,
        weight: "major",
      };
    case "VoteCast":
      return {
        text:
          `${ev.seat} casts ${plural(ev.count, ev.ballot ? "ballot" : "vote")} ` +
          `${ev.inFavor ? "for" : "against"}${ev.ignored ? `, but the tally ignores ${ev.count === 1 ? "it" : "them"}` : ""}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "VampireAbstained":
      return {
        text: `${M(ev.minion)} abstains${castsMoved(ev.votesCancelled, ev.ballotsCancelled, "cancelled")}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "VotesChanged":
      return {
        text:
          `${M(ev.minion)}'s ${ev.ballotsChanged ? "votes and ballots" : "votes"} now go ${ev.inFavor ? "for" : "against"}` +
          `${castsMoved(ev.votesChanged, ev.ballotsChanged, "changed")}.${blockSays(ev.block)}`,
        weight: "normal",
      };
    case "ReferendumResolved":
      return {
        text: `The referendum ${ev.passed ? "PASSES" : "fails"} (${ev.votesFor} for, ${ev.votesAgainst} against).`,
        weight: "major",
      };

    // -- endgame -----------------------------------------------------------
    case "Ousted":
      return { text: `${ev.seat} is ousted!`, weight: "major" };
    case "WithdrawalAnnounced":
      return {
        text: `${ev.seat} announces a withdrawal from the game — it succeeds at their next unlock phase if they lose no blood or pool and fight nothing.`,
        weight: "major",
      };
    case "WithdrawalFailed":
      return { text: `${ev.seat}'s withdrawal fails: ${ev.why}.`, weight: "major" };
    case "Withdrew":
      return {
        text: `${ev.seat} withdraws from the game for ${ev.half ? "½ victory point" : "1 victory point"}. Their predator gets nothing.`,
        weight: "major",
      };
    case "TimeCalled":
      return {
        text:
          ev.phase === "minion"
            ? "Time is called. The game ends when the current minion action does."
            : `Time is called. The game ends at the end of the ${ev.phase} phase.`,
        weight: "major",
      };
    case "HandPlaySwitched":
      return {
        text: ev.on
          ? "The host turned on Play cards by hand for the whole table."
          : "The host turned off Play cards by hand.",
        weight: "major",
      };
    case "DrawAgreed":
      return { text: "Every Methuselah still in agrees to a draw.", weight: "major" };
    case "ConcessionAgreed": {
      // "Bea, Carl and Dee concede to Ann." (VEKN 3.5)
      const who =
        ev.conceded.length < 2
          ? ev.conceded.join("")
          : `${ev.conceded.slice(0, -1).join(", ")} and ${ev.conceded[ev.conceded.length - 1]}`;
      return { text: `${who} ${ev.conceded.length === 1 ? "concedes" : "concede"} to ${ev.winner}.`, weight: "major" };
    }
    case "CardsRevealed":
      // WHAT was seen is deliberately not named: the log is read by
      // whoever is at the screen, and the look is the actor's alone.
      return {
        text: `${ev.to} looks at ${ev.cards.length} card${ev.cards.length === 1 ? "" : "s"}.`,
        weight: "normal",
      };
    case "VictoryPointGained":
      return {
        text: ev.half ? `${ev.seat} gains ½ victory point.` : `${ev.seat} gains a victory point.`,
        weight: "major",
      };
    case "VictoryPointLost":
      return { text: `${ev.seat} loses a victory point.`, weight: "major" };
    case "GameEnded":
      return { text: ev.winner ? `${ev.winner} wins the game.` : "The game ends with no winner.", weight: "major" };
    case "PoolDebtChanged":
      return {
        text:
          ev.debt > 0
            ? `${ev.seat} owes ${ev.debt} pool to the blood bank.`
            : `${ev.seat} has repaid their debt.`,
        weight: "normal",
      };
    case "NextOustPoolSet":
      // Used up, it needs no line: the payout has its own.
      return ev.amount === null
        ? null
        : { text: `The next predator paid for an oust gains ${ev.amount} pool, instead of ${OUST_POOL}.`, weight: "major" };
    case "NextReferendumAutoPassSet":
      return ev.on
        ? { text: "The next referendum that any vampire calls passes automatically.", weight: "major" }
        : { text: "This referendum passes automatically.", weight: "major" };
    case "CardSetAside":
      return { text: `${ev.seat} sets a political action card aside, face down.`, weight: "normal" };
    case "SetAsideReturned":
      return { text: `${ev.seat} takes the card set aside back into their hand.`, weight: "normal" };
    case "ReferendumNotCalled":
      return {
        text:
          ev.notReady !== undefined
            ? `No referendum is called: ${m(ev.notReady)} isn't ready after the combat.`
            : "No referendum is called: the one chosen can't be paid for, or isn't allowed any more.",
        weight: "major",
      };

    default: {
      // A new event type is a compile error here until it has a case. At run
      // time only a newer host or a newer save gets this far, and a type
      // this build doesn't know has no line: its fields may hold an id.
      const unknown: never = ev;
      void unknown;
      return null;
    }
  }
}
