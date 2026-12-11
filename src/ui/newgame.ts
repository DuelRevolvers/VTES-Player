/**
 * Setting up a game — the part with no DOM in it (docs/shell-design.md).
 *
 * A table is a list of seats, each with a name, someone to play it, and a
 * deck to play. This turns that into a `GameSetup` the engine can deal, or
 * into the exact list of what is stopping it.
 *
 * Kept separate from the screen that collects it for the reason the whole
 * project is arranged this way: this is where the decisions are, so this
 * is what gets tested. The screen is markup.
 */

import { deckHash } from "./deckhash.ts";
import type { DeckList, GameSetup } from "./decks.ts";
import { validateDecks } from "./decks.ts";
import type { HandPlayCatalog, ImportReport } from "./deckimport.ts";
import { findHalfDeck, importDeck, preconDeck, supportedPrecons } from "./deckimport.ts";

/** Where a seat's deck comes from. */
export type DeckSource =
  | { kind: "precon"; set: string; name: string }
  | { kind: "paste"; text: string; name?: string };

/**
 * What a seat's deck is CALLED, never what is in it: a precon by name and
 * set, a saved deck by its saved name, and only an anonymous paste as
 * "pasted deck list". The one label the seat boxes, the lobby and the
 * results all read, so they cannot disagree.
 */
export function deckLabel(deck: DeckSource, anonymous = "pasted deck list"): string {
  if (deck.kind === "precon") return `${deck.name} — ${deck.set}`;
  // `name` can arrive from a guest, so it is checked rather than trusted.
  const name = typeof deck.name === "string" ? deck.name.trim().slice(0, 80) : "";
  return name || anonymous;
}

/**
 * Who plays a seat.
 *
 * "open" is a seat waiting for someone to join; "remote" is one a peer has
 * taken. The two must be distinct or a lobby hands the same seat to every
 * arrival in turn, renaming it each time — which is exactly what happened
 * when this type had only three values (docs/lobby-design.md §3).
 *
 * "remote" needs no special handling anywhere else: a seat held by a
 * distant human behaves like one held by the local human, and only `open`
 * (nobody yet) and `ai` (a bot to attach) are asked about.
 */
export type SeatKind = "you" | "ai" | "open" | "remote";

export interface SeatConfig {
  /** The name on the mat. Unique within the table — that is as far as
   *  uniqueness goes without a backend (see profile.ts). */
  name: string;
  kind: SeatKind;
  deck: DeckSource | null;
  /**
   * Whether the table may copy this seat's deck list once the game is
   * over (docs/meialua-ideas-design.md §9.3). Absent means yes: on by
   * default. A bot's is always shared, whatever this says.
   */
  share?: boolean;
  /**
   * The player's picture, as a data URI, or null.
   *
   * NOT game state — the engine knows a seat by its id and nothing else —
   * so it never reaches the command log and a save replays the same game
   * without it. It is here because this is where a seat is described.
   */
  avatar?: string | null;
}

export interface TableConfig {
  seats: SeatConfig[];
  /** Null seeds from the clock, so two games are not identical. */
  seed: number | null;
  /** Engine safeguard, not a rule. */
  maxTurns: number | null;
  /** No network: everything is played or bot-driven on this machine. */
  privateGame: boolean;
  /** An Any card table: unbuilt cards are dealt and played by hand.
   *  docs/hand-play-design.md §3, §9.1 */
  handPlay?: boolean;
  /** How long an online table waits for a player whose connection drops,
   *  before it votes on a bot. docs/meialua-ideas-design.md §6.1 */
  dropWaitMs?: number;
  /** Tournament rules (VEKN 3.7, 3.1.1): absent or null is Off; otherwise
   *  the time limit, null for none. docs/meialua-ideas-design.md §9.4.2 */
  tournament?: { timeLimitMs: number | null } | null;
  /** Tournament-legal decks only (VEKN 4.1, 6.2): no banned card, and no
   *  half deck. Reads the catalogue, as an Any card table does. §9.4.2 */
  legalDecks?: boolean;
  /** The host allows the Hint button (docs/meialua-ideas-design.md §7.3).
   *  Off unless set, and always off under tournament rules. */
  hints?: boolean;
}

/** The Tournament rules choices (VEKN 3.1.1: "a minimum of two hours").
 *  `undefined` is Off; null is tournament scoring with no time limit. */
export const TIME_LIMITS: ReadonlyArray<{ label: string; ms: number | null | undefined }> = [
  { label: "Off", ms: undefined },
  { label: "No time limit", ms: null },
  { label: "2 hours", ms: 2 * 3_600_000 },
  { label: "2½ hours", ms: 2.5 * 3_600_000 },
  { label: "3 hours", ms: 3 * 3_600_000 },
];

const bannedIds = new WeakMap<HandPlayCatalog, Map<number, string>>();

/**
 * The cards in `deck` that VEKN bans (4.1), by KRCG's `banned` date in the
 * catalogue, so there is no list here to fall behind. A vampire by id; a
 * library card by name, which also finds a card played by hand.
 */
export function bannedCards(deck: DeckList, catalog: HandPlayCatalog): string[] {
  let ids = bannedIds.get(catalog);
  if (!ids) {
    ids = new Map();
    for (const c of catalog.byName.values()) if (c.banned) ids.set(c.id, c.name);
    bannedIds.set(catalog, ids);
  }
  const found = new Set<string>();
  for (const v of deck.crypt) {
    const name = ids.get(v.id);
    if (name) found.add(name);
  }
  for (const name of deck.library) {
    if (catalog.byName.get(name.toLowerCase())?.banned) found.add(name);
  }
  return [...found];
}

export interface TableProblem {
  /** Which seat, or null for a problem with the table as a whole. */
  seat: string | null;
  problem: string;
}

export interface TableBuild {
  setup: GameSetup | null;
  problems: TableProblem[];
  /** Per-seat import report, when that seat pasted a deck. The screen
   *  shows it whether or not the table is playable — an unsupported card
   *  is something to read, not just something to block on. */
  reports: Record<string, ImportReport>;
}

/**
 * p. 1: "a card game in which four or five players take on the role of
 * ancient vampires". Four is the default here for that reason.
 *
 * The engine runs any number from two up, and a two-player game is a real
 * thing people play, so the range is wider than the recommendation — but
 * the recommendation is what the screen should say.
 */
export const MIN_SEATS = 2;
export const MAX_SEATS = 6;
export const DEFAULT_SEATS = 4;
export const RECOMMENDED_SEATS = [4, 5];

/**
 * A table to start from: you, three bots, and a precon each.
 *
 * `botNames` is the player's configured defaults (`settings.ts`), asked
 * for as a function rather than passed as a list so this and the button
 * that adds a seat go through the same `botNameFor` — the two used to
 * both spell `Bot ${i}` inline, which is exactly the shape of thing that
 * drifts the moment one of them learns something the other does not.
 */
export function defaultTable(
  playerName: string,
  botName: (index: number) => string = (i) => `Bot ${i}`,
): TableConfig {
  const precons = supportedPrecons().filter((p) => p.playable);
  const seats: SeatConfig[] = [];
  for (let i = 0; i < DEFAULT_SEATS; i++) {
    const p = precons[i % Math.max(1, precons.length)];
    seats.push({
      name: i === 0 ? playerName : botName(i),
      kind: i === 0 ? "you" : "ai",
      // Spread every seat across a different precon, so a first game is
      // not four copies of one deck playing itself.
      deck: p ? { kind: "precon", set: p.set, name: p.name } : null,
    });
  }
  return { seats, seed: null, maxTurns: null, privateGame: true };
}

/**
 * `base`, or the first "base 2", "base 3" … that nobody at the table has.
 *
 * Seat names are the engine's seat IDS, so a duplicate is a table that
 * will not deal — `buildTable` reports it, which is right when a player
 * typed it and wrong when the app produced it. Adding a seat picks a name
 * on the player's behalf, so it must pick one that works: with configured
 * bot names, "add a seat" on a five-seat table would otherwise hand out a
 * name already on the mat and blame the player for it.
 */
export function uniqueSeatName(base: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.trim()));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/** Resolve one seat's deck source, with the reason if it cannot be. */
function deckFor(
  seat: SeatConfig,
  handPlay?: HandPlayCatalog,
): { deck: DeckList | null; problem: string | null; report?: ImportReport } {
  if (!seat.deck) return { deck: null, problem: "no deck chosen" };
  if (seat.deck.kind === "precon") {
    const deck = preconDeck(seat.deck.set, seat.deck.name, seat.name);
    if (!deck) return { deck: null, problem: `no precon "${seat.deck.name}" in ${seat.deck.set}` };
    return { deck, problem: null };
  }
  const { deck, report } = importDeck(seat.deck.text, seat.name, handPlay);
  if (!deck) {
    // The report holds the detail; this is the one-line summary the seat
    // row shows next to it.
    const why =
      report.unknown.length > 0
        ? `${report.unknown.length} card(s) not in the V5 pool`
        : report.unsupported.length > 0
          ? `${report.unsupported.length} card(s) not implemented`
          : (report.illegal[0] ?? "the deck list could not be read");
    return { deck: null, problem: why, report };
  }
  return { deck, problem: null, report };
}

/**
 * Seats whose chosen deck is half a deck ON PURPOSE (a New Blood starter).
 *
 * Matched through `supportedPrecons()` rather than by naming the New Blood
 * sets here, so the day a set of starters is added or a precon becomes
 * fully implemented this answer moves with the registry and not with a
 * list in this file. The seat name is the one the deck will carry, so it
 * lines up with `deck.seat` inside the validation.
 */
function halfDeckSeats(config: TableConfig): Set<string> {
  const half = new Set(
    supportedPrecons()
      .filter((p) => p.halfDeck)
      .map((p) => `${p.set} ${p.name}`),
  );
  const seats = new Set<string>();
  for (const s of config.seats) {
    if (s.deck?.kind === "precon" && half.has(`${s.deck.set} ${s.deck.name}`)) {
      seats.add(s.name);
    }
    // TWO WAYS TO BE HALF A DECK, since 0.11.10 (owner request). A
    // printed starter is one; a deck built in the builder and DECLARED
    // half in its own text is the other. Only the first existed before,
    // so a half deck built here saved perfectly and then could not be
    // seated — the feature would have been half-delivered in the most
    // literal sense.
    if (s.deck?.kind === "paste" && findHalfDeck(s.deck.text.split(/\r?\n/))) {
      seats.add(s.name);
    }
  }
  return seats;
}

/**
 * Turn a table into something the engine can deal.
 *
 * Every problem is collected rather than thrown on the first one: a player
 * fixing a lobby wants the whole list, not one error at a time.
 */
export function buildTable(config: TableConfig, catalog?: HandPlayCatalog): TableBuild {
  const problems: TableProblem[] = [];
  const reports: Record<string, ImportReport> = {};

  if (config.seats.length < MIN_SEATS) {
    problems.push({ seat: null, problem: `a table needs at least ${MIN_SEATS} seats` });
  }
  if (config.seats.length > MAX_SEATS) {
    problems.push({ seat: null, problem: `a table holds at most ${MAX_SEATS} seats` });
  }

  // Seat names are the seat IDS the engine uses, so they must be distinct
  // and non-empty — this is the "unique within a room" rule, and it is the
  // only place uniqueness is enforced at all.
  const seen = new Set<string>();
  for (const seat of config.seats) {
    const name = seat.name.trim();
    if (name === "") problems.push({ seat: null, problem: "a seat has no name" });
    else if (seen.has(name)) {
      problems.push({ seat: name, problem: "two seats share that name" });
    }
    seen.add(name);
  }

  // An online table needs somebody other than the host and the bots — but
  // "an open seat" is the wrong test, because once everyone has ARRIVED
  // there are no open seats left and the game must still be able to start.
  // A seat that is open OR already taken by a peer both satisfy it.
  if (!config.privateGame && !config.seats.some((s) => s.kind === "open" || s.kind === "remote")) {
    problems.push({
      seat: null,
      problem: "an online table needs a seat for someone to join",
    });
  }

  // An Any card table reads the catalogue to deal unbuilt cards, so the
  // screen loads it first (docs/hand-play-design.md §9.1).
  const handPlay = config.handPlay ? catalog : undefined;
  if (config.handPlay && !catalog) {
    problems.push({ seat: null, problem: "loading the card list for an Any card table" });
  } else if (config.legalDecks && !catalog) {
    problems.push({ seat: null, problem: "loading the card list for tournament-legal decks" });
  }

  const decks: DeckList[] = [];
  for (const seat of config.seats) {
    // An OPEN seat's deck arrives with the player who takes it, so it is
    // not a problem now — but it does mean the table cannot be dealt yet.
    if (seat.kind === "open" && !seat.deck) {
      problems.push({ seat: seat.name, problem: "waiting for a player" });
      continue;
    }
    const { deck, problem, report } = deckFor(seat, handPlay);
    if (report) reports[seat.name] = report;
    if (problem) problems.push({ seat: seat.name, problem });
    // A bot never holds a card played by hand (hand-play-design §4).
    if (seat.kind === "ai" && deck?.handCards) {
      problems.push({
        seat: seat.name,
        problem: `a bot can't hold a card played by hand: ${deck.handCards.map((d) => d.name).join(", ")}`,
      });
    }
    // Nor a vampire played by hand (§9.5 step 5).
    if (seat.kind === "ai" && deck?.handVampires) {
      problems.push({
        seat: seat.name,
        problem: `a bot can't hold a vampire played by hand: ${deck.handVampires.map((d) => d.name).join(", ")}`,
      });
    }
    if (deck) decks.push(deck);
  }

  // The registry check the playtest decks already go through, so an
  // imported deck and a hand-authored one are held to one standard.
  if (problems.length === 0) {
    // Tournament-legal decks have no half-deck exemption (VEKN 6.2).
    const half = config.legalDecks ? new Set<string>() : halfDeckSeats(config);
    const check = validateDecks(decks, half, config.handPlay === true);
    for (const d of check.illegalDecks) problems.push({ seat: d.seat, problem: d.problem });
    for (const name of check.unknown) problems.push({ seat: null, problem: `unknown card: ${name}` });
    for (const name of check.unsupported) {
      problems.push({ seat: null, problem: `not implemented: ${name}` });
    }
    if (config.legalDecks && catalog) {
      for (const deck of decks) {
        const banned = bannedCards(deck, catalog);
        if (banned.length > 0) {
          problems.push({ seat: deck.seat, problem: `banned in tournaments: ${banned.join(", ")}` });
        }
      }
    }
  }

  if (problems.length > 0) return { setup: null, problems, reports };
  return {
    setup: {
      decks,
      // A null seed means "a different game each time"; the seed is still
      // recorded in the setup, so the game stays reproducible from its save.
      seed: config.seed ?? Math.floor(Math.random() * 0x7fffffff),
      maxTurns: config.maxTurns,
      // WHO SITS WHERE IS NOT DECIDED UNTIL THE DEAL (owner request). A
      // lobby row is a place in a queue, not a place at the table, so
      // this table is shuffled by `buildGame` with the seeded RNG.
      randomSeating: true,
      ...(config.handPlay ? { handPlay: true as const } : {}),
      ...(config.tournament ? { tournament: { timeLimitMs: config.tournament.timeLimitMs } } : {}),
    },
    problems,
    reports,
  };
}

/** Which seats an AI should play, for the transport to be told. */
export function botSeats(config: TableConfig): string[] {
  return config.seats.filter((s) => s.kind === "ai").map((s) => s.name.trim());
}

/**
 * A seat's deck fingerprint, or null when it has no valid build.
 *
 * Resolved through the SAME path the game will be dealt from, so the
 * fingerprint cannot describe a deck other than the one that gets played.
 * Lives here rather than in the lobby because the new-game screen wants it
 * too, and one definition cannot disagree with itself.
 */
export function seatDeckHash(seat: SeatConfig, catalog?: HandPlayCatalog): string | null {
  if (!seat.deck) return null;
  const deck =
    seat.deck.kind === "precon"
      ? preconDeck(seat.deck.set, seat.deck.name, seat.name)
      : importDeck(seat.deck.text, seat.name, catalog).deck;
  return deck ? deckHash(deck) : null;
}

/**
 * Is this table one other people join?
 *
 * DERIVED from the seats rather than stored beside them, so the answer can
 * never disagree with the table it describes — a "play online" switch and
 * a set of seats are two facts that can contradict each other, and this is
 * one that cannot.
 */
export function isOnlineTable(config: TableConfig): boolean {
  return config.seats.some((s) => s.kind === "open" || s.kind === "remote");
}

/**
 * Who sits either side of a seat (p. 15).
 *
 * "Your prey is the Methuselah on your left; your predator is the one on
 * your right." The table is a CYCLE, so this is a rotation of the seat
 * list rather than a lookup with an edge case at each end — the same
 * reading `firstSeat` takes when it rotates the array to choose who
 * starts (docs/fresh-game-design.md).
 *
 * Here rather than in the screen because it is a rule, not markup.
 */
export function seatRelations(
  names: string[],
  i: number,
): { prey: string; predator: string } | null {
  if (names.length < 2 || i < 0 || i >= names.length) return null;
  return {
    prey: names[(i + 1) % names.length]!,
    predator: names[(i - 1 + names.length) % names.length]!,
  };
}
