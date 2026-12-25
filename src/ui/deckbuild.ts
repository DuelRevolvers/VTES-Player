/**
 * The deck builder (docs/deck-builder-design.md §5).
 *
 * A draft is a BAG OF COUNTS — card id to copies — and nothing else. It
 * is not a `DeckList`, not a `SnapshotDeck` and not a third model of a
 * deck: it serialises to the very text `importDeck` already reads, so a
 * deck built here is saved by the same `saveDeck`, into the same store,
 * and is picked in the lobby exactly like one that was pasted in. That is
 * the whole architectural trick, and it is what keeps this file free of
 * engine concerns.
 *
 * Everything here is pure. The rules it applies are NOT restated: the
 * minimums and the group rule live in `decks.ts` and are imported, so the
 * builder cannot come to a different answer about legality than the
 * lobby does (CLAUDE.md, "one question asked in two places will drift").
 */

import type { CatalogCard, CatalogFile } from "../cards/catalog.ts";
import { isAdvancedName, vampireNameOf } from "../engine/index.ts";
import { cryptGroupProblem, MAX_LIBRARY, MIN_CRYPT, MIN_LIBRARY } from "./decks.ts";
import { findDeckName, findHalfDeck, isSideboardHeader, sideboardLine } from "./deckimport.ts";
import { findTheme, type ThemeId } from "./deckthemes.ts";
import type { ScopeMiss } from "./cardsearch.ts";
import { scopeMiss, scopeOf } from "./cardsearch.ts";
import { cardState } from "./cardstate.ts";
import { handVampireDef } from "./handcards.ts";

/**
 * A deck being edited.
 *
 * `counts` never holds a zero — removing the last copy deletes the key,
 * so "is this card in the deck" is one question (`id in counts`) rather
 * than two.
 */
export interface DeckDraft {
  name: string;
  counts: Record<number, number>;
  /**
   * Half a deck ON PURPOSE (owner request, 2026-09-22).
   *
   * A New Blood starter prints six crypt cards and about fifty library
   * cards, and the platform has always been able to DEAL one. What it
   * could not do was let you BUILD one: the exemption was matched on
   * `kind === "precon"`, so anything you made yourself was measured
   * against p. 14's minimums whatever you meant by it.
   *
   * It is a DECLARATION, not a deduction. A deck that is short because
   * it is a starter and a deck that is short because it is unfinished
   * look exactly the same from the counts, and guessing would silently
   * excuse the second. So the builder asks, the answer is written into
   * the deck's own text, and the screen labels it everywhere.
   */
  halfDeck: boolean;
  /**
   * The saved deck this was opened from, so Save overwrites it instead of
   * leaving a second copy behind. Null for a deck that has never been
   * saved — including one started from a precon, because a precon is a
   * PRINTED deck and editing it makes something new rather than changing
   * what came in the box.
   */
  savedAs: string | null;
  /**
   * The theme chosen on the guide's first step, or none
   * (deck-advice-design.md §11). Saved with the deck (owner, 2026-11-28),
   * as a `Theme:` line that `findTheme` reads back. Advice only: it never
   * changes legality, and the tips still judge the deck by what it looks
   * like.
   */
  theme?: ThemeId | null;
  /**
   * Cards set aside while building, by id (deck-builder-design.md §21).
   * A SECOND BAG, not a flag on the first: everything that judges a deck
   * (counts, minimums, the advisor, "can't be dealt here") reads `counts`
   * and so ignores the sideboard without being told to. The rules have
   * no sideboard (p. 14); it is a note and is never dealt.
   */
  sideboard?: Record<number, number>;
  /** Free notes about the deck, saved as `Description:` lines (§21.2). */
  description?: string;
}

export function emptyDraft(name = "", halfDeck = false): DeckDraft {
  return { name, counts: {}, halfDeck, savedAs: null };
}

/** Total copies in the draft, crypt and library kept apart. */
export interface DraftCounts {
  crypt: number;
  library: number;
}

/**
 * How a library card list is ordered on screen.
 *
 * The conventional VTES decklist order, which is neither alphabetical nor
 * the registry's: a reader scanning a list wants the engine of the deck
 * (masters, then what it DOES) before its defences.
 */
export const LIBRARY_TYPE_ORDER = [
  "Master",
  "Action",
  "Political Action",
  "Action Modifier",
  "Combat",
  "Reaction",
  "Ally",
  "Equipment",
  "Retainer",
  "Event",
];

/**
 * The one type a library card is filed under.
 *
 * A card can print two ("Action Modifier/Reaction" is common), and a
 * decklist files it once. The FIRST match in the conventional order wins,
 * so a card is always in the same section rather than moving depending on
 * which type the data happened to list first.
 */
export function sectionOf(card: CatalogCard): string {
  for (const t of LIBRARY_TYPE_ORDER) if (card.types.includes(t)) return t;
  return card.types[0] ?? "Other";
}

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

/**
 * Add or remove copies, and never go below zero.
 *
 * THERE IS NO UPPER BOUND, and that is the rule, not an omission: p. 14
 * says "A Methuselah can include any number of copies of a given card in
 * either their library or crypt". Deck builders routinely invent a limit
 * here — this one must not, because a Ventrue deck really does run twelve
 * Govern the Unaligned.
 */
export function withCard(draft: DeckDraft, id: number, delta: number): DeckDraft {
  const now = (draft.counts[id] ?? 0) + delta;
  const counts = { ...draft.counts };
  if (now > 0) counts[id] = now;
  else delete counts[id];
  return { ...draft, counts };
}

export function setCount(draft: DeckDraft, id: number, copies: number): DeckDraft {
  return withCard(draft, id, copies - (draft.counts[id] ?? 0));
}

/** Add or remove sideboard copies, and never go below zero (§21). */
export function withSideCard(draft: DeckDraft, id: number, delta: number): DeckDraft {
  const now = (draft.sideboard?.[id] ?? 0) + delta;
  const sideboard = { ...(draft.sideboard ?? {}) };
  if (now > 0) sideboard[id] = now;
  else delete sideboard[id];
  return { ...draft, sideboard };
}

/**
 * S and M: move ONE copy between the main deck and the sideboard (owner,
 * 2026-11-28, §21.6). Nothing happens when the side it comes from has no
 * copy, so a stale button can never create a card.
 */
export function moveCard(draft: DeckDraft, id: number, to: "side" | "main"): DeckDraft {
  if (to === "side") {
    if ((draft.counts[id] ?? 0) < 1) return draft;
    return withSideCard(withCard(draft, id, -1), id, +1);
  }
  if ((draft.sideboard?.[id] ?? 0) < 1) return draft;
  return withCard(withSideCard(draft, id, -1), id, +1);
}

/** Every card in the draft, resolved, with its copies. Unknown ids drop. */
export function draftCards(
  draft: DeckDraft,
  byId: Map<number, CatalogCard>,
): Array<{ card: CatalogCard; copies: number }> {
  return bagCards(draft.counts, byId);
}

/** The sideboard's cards, resolved, with their copies (§21). */
export function sideboardCards(
  draft: DeckDraft,
  byId: Map<number, CatalogCard>,
): Array<{ card: CatalogCard; copies: number }> {
  return bagCards(draft.sideboard ?? {}, byId);
}

function bagCards(
  bag: Record<number, number>,
  byId: Map<number, CatalogCard>,
): Array<{ card: CatalogCard; copies: number }> {
  const out: Array<{ card: CatalogCard; copies: number }> = [];
  for (const [key, copies] of Object.entries(bag)) {
    const card = byId.get(Number(key));
    if (card) out.push({ card, copies });
  }
  return out;
}

export function countsOf(rows: Array<{ card: CatalogCard; copies: number }>): DraftCounts {
  let crypt = 0;
  let library = 0;
  for (const { card, copies } of rows) {
    if (card.kind === "crypt") crypt += copies;
    else library += copies;
  }
  return { crypt, library };
}

// ---------------------------------------------------------------------------
// Is it legal? Is it playable HERE? Two different questions.
// ---------------------------------------------------------------------------

export interface DraftReview {
  counts: DraftCounts;
  /**
   * Rules failures (p. 14, p. 4). This deck cannot be played at a table
   * by anybody, with any software.
   */
  illegal: string[];
  /**
   * Legal, but worth knowing. The rulebook's OWN word for the duplicate-
   * unique case is "CAUTION" (p. 14), and a tournament ban is not a rule
   * of the game at all — the word "banned" appears nowhere in the
   * rulebook. Neither may be reported as illegality.
   */
  cautions: string[];
  /** Cards this platform cannot deal at any table, with how many copies. */
  unplayable: Array<{ card: CatalogCard; copies: number }>;
  /** Unbuilt cards an Any card table deals, to be played by hand. */
  handOnly: Array<{ card: CatalogCard; copies: number }>;
  /** Vampires whose printed ability is not implemented. Never fatal. */
  inert: string[];
  /** What the crypt brings: discipline codes, clans and sects. */
  cryptScope: { disciplines: string[]; clans: string[]; sects: string[] };
  /**
   * Library cards in the deck that NO vampire in the crypt can play, and
   * WHY each one cannot (owner request, 2026-09-22; clans and sects added
   * the same day).
   *
   * Never illegal — the rules do not stop you putting a Dominate card in
   * a Gangrel deck, they just make sure you regret it. It is the single
   * most common way a real deck is quietly broken, which is why it is
   * reported by name rather than left for a playtest to discover.
   *
   * `missing` says which gate failed, so the screen can name the thing
   * the card actually wants rather than guessing it is a discipline.
   */
  offScope: Array<{ card: CatalogCard; copies: number; missing: ScopeMiss }>;
  /**
   * The two minimums were waived because this deck declares itself half
   * a deck. Carried on the review so the screen can SAY so — "legal"
   * with the minimums silently skipped would be the one reading nobody
   * should have to guess at.
   */
  halfDeck: boolean;
  /** Legal by the rules of the game. */
  legal: boolean;
  /** …and this platform can actually deal every card in it, at any table. */
  dealable: boolean;
  /** …legal, and every card is dealt, but only at an Any card table. */
  anyCardTable: boolean;
}

/**
 * Is a duplicated card one the rulebook cautions about?
 *
 * A vampire is unique unless it says otherwise — five in the whole game
 * print "Non-unique" (Aabbt Kindred, Fida'i, Grotesque, The Horde and
 * one more), which is why this is a negative test rather than a list. A
 * library card is unique only when it says "Unique." (554 of them).
 */
export function isUnique(card: CatalogCard): boolean {
  if (card.kind === "crypt") return !/non-unique/i.test(card.text);
  return /(^|[^-\w])unique\b/i.test(card.text);
}

/** What an advanced vampire can do with its base card at this table. */
function mergeCaution(advanced: CatalogCard): string {
  const merges = "With one in play, you can merge the other with it for 4 transfers and 1 pool (p. 37).";
  if (cardState(advanced) === "built") return merges;
  const v = handVampireDef(advanced);
  if ("refused" in v) return "The advanced card can't be played here yet.";
  return v.def.mergeRefused === undefined ? merges : `Here they can't merge, because ${v.def.mergeRefused}.`;
}

export function reviewDraft(draft: DeckDraft, byId: Map<number, CatalogCard>): DraftReview {
  const rows = draftCards(draft, byId);
  const counts = countsOf(rows);
  const illegal: string[] = [];
  const cautions: string[] = [];

  // p. 14. There is deliberately NO upper bound on the crypt: "There is
  // no maximum limit on the number of cards Methuselahs can have in
  // their crypt."
  //
  // A HALF DECK IS EXEMPT FROM THE TWO MINIMUMS AND NOTHING ELSE. The
  // maximum below, the group rule and every playability check still
  // apply — the same list of what the exemption does not cover that
  // `validateDecks` states for a half-deck seat (decks.ts).
  if (counts.crypt < MIN_CRYPT && !draft.halfDeck) {
    illegal.push(
      `The crypt has ${counts.crypt} card${counts.crypt === 1 ? "" : "s"}; ` +
        `at least ${MIN_CRYPT} are needed (p. 14).`,
    );
  }
  if (counts.library < MIN_LIBRARY && !draft.halfDeck) {
    illegal.push(
      `The library has ${counts.library} cards; at least ${MIN_LIBRARY} are needed (p. 14).`,
    );
  } else if (counts.library > MAX_LIBRARY) {
    illegal.push(
      `The library has ${counts.library} cards; at most ${MAX_LIBRARY} are allowed (p. 14).`,
    );
  }

  // p. 4, through the SAME helper the lobby validates with.
  const groupProblem = cryptGroupProblem(
    rows
      .filter((r) => r.card.kind === "crypt" && r.card.group !== null)
      .map((r) => r.card.group!),
  );
  if (groupProblem) illegal.push(`${groupProblem[0]!.toUpperCase()}${groupProblem.slice(1)}.`);

  const dupes = rows.filter((r) => r.copies > 1 && isUnique(r.card));
  if (dupes.length > 0) {
    cautions.push(
      `${dupes.length} unique card${dupes.length === 1 ? " is" : "s are"} in here more than ` +
        `once (${dupes.map((d) => `${d.card.name} ×${d.copies}`).join(", ")}). ` +
        `That is legal, but you can only control one at a time (p. 14).`,
    );
  }

  // A base card and an advanced card are the same vampire (p. 37), so they
  // are a duplicate too, but a useful one: they merge, unless the advanced
  // card's [MERGED] line can't be played (docs/hand-play-merge-design.md §5).
  for (const adv of rows) {
    if (adv.card.kind !== "crypt" || !isAdvancedName(adv.card.name) || !isUnique(adv.card)) continue;
    const base = rows.find(
      (r) =>
        r.card.kind === "crypt" &&
        !isAdvancedName(r.card.name) &&
        vampireNameOf(r.card.name) === vampireNameOf(adv.card.name),
    );
    if (!base) continue;
    cautions.push(
      `${base.card.name} and ${adv.card.name} are the same vampire, so you can't have them ` +
        `in play as two vampires. ${mergeCaution(adv.card)}`,
    );
  }

  const banned = rows.filter((r) => r.card.banned);
  if (banned.length > 0) {
    cautions.push(
      `${banned.map((b) => b.card.name).join(", ")} ` +
        `${banned.length === 1 ? "is" : "are"} banned in VEKN tournament play. ` +
        `That is a tournament restriction, not a rule of the game — this deck is ` +
        `still legal and still plays here.`,
    );
  }

  // WHAT THE CRYPT CAN ACTUALLY PLAY. Read off the vampires in the deck,
  // never from their clans: a Malkavian with Dominate is a real card and
  // a clan's "usual" disciplines are a guideline, not a fact about this
  // crypt.
  const crypt = rows.filter((r) => r.card.kind === "crypt").map((r) => r.card);
  // The library too: Infernal Pact lets one of its vampires play any
  // Discipline (§6.6).
  const scope = scopeOf(
    crypt,
    rows.filter((r) => r.card.kind === "library").map((r) => r.card),
  );
  // Only worth asking once there IS a crypt — with none, every card in
  // the deck with any requirement would be reported and the warning
  // would be noise on a deck that is simply unfinished. `scopeMiss`
  // already ignores an empty half of the scope, so a crypt with no sects
  // never triggers the sect half on its own.
  const offScope =
    crypt.length === 0
      ? []
      : rows.flatMap((r) => {
          if (r.card.kind !== "library") return [];
          const missing = scopeMiss(r.card, scope);
          return missing ? [{ ...r, missing }] : [];
        });
  // NOT pushed onto `cautions`. It stays structured because the screen
  // offers a button that acts on it, and because the alternative — the
  // screen fishing this one sentence back out of a list of strings by
  // matching on its words — is a vocabulary kept in a regex, which is a
  // list nobody greps (CLAUDE.md).

  // Hand playable cards are dealt, at an Any card table only, so they are
  // not "unplayable" (owner request, 2026-12-07; src/ui/cardstate.ts).
  const handOnly = rows.filter((r) => cardState(r.card) === "hand");
  const unplayable = rows.filter((r) => {
    const s = cardState(r.card);
    return s !== "built" && s !== "hand";
  });
  const inert = rows
    .filter((r) => r.card.kind === "crypt" && r.card.status === "pool")
    .map((r) => r.card.name);

  return {
    counts,
    illegal,
    cautions,
    unplayable,
    handOnly,
    inert,
    cryptScope: {
      disciplines: [...scope.disciplines].sort(),
      clans: [...scope.clans].sort(),
      sects: [...scope.sects].sort(),
    },
    offScope,
    halfDeck: draft.halfDeck,
    legal: illegal.length === 0,
    dealable: illegal.length === 0 && unplayable.length === 0 && handOnly.length === 0,
    anyCardTable: illegal.length === 0 && unplayable.length === 0 && handOnly.length > 0,
  };
}

// ---------------------------------------------------------------------------
// To text and back
// ---------------------------------------------------------------------------

/**
 * The order a crypt is shown in: biggest capacity first, then A to Z.
 *
 * ONE COMPARATOR for every place a crypt is listed — the saved text, the
 * deck view, and the deck tile's thumbnail, which is "the first vampire
 * in the crypt" (owner, 2026-11-28). If the tile sorted on its own, the
 * picture could name a vampire the deck view does not put first.
 */
export function byCryptOrder(
  a: { card: CatalogCard },
  b: { card: CatalogCard },
): number {
  return (
    (b.card.capacity ?? 0) - (a.card.capacity ?? 0) ||
    a.card.name.localeCompare(b.card.name, "en")
  );
}

/**
 * The draft as a deck list — the format `importDeck` reads.
 *
 * Section headers and counts in brackets are written for a HUMAN reading
 * the saved text; the importer ignores every line that does not start
 * with a number, so they cost nothing. The card name is written exactly
 * as the catalogue holds it, disambiguator and all ("Anneke (G4)"),
 * because that is also exactly what the registry holds — so the round
 * trip is an identity rather than a re-resolution that could pick a
 * different vampire of the same name.
 */
export function draftToText(draft: DeckDraft, byId: Map<number, CatalogCard>): string {
  const rows = draftCards(draft, byId);
  const counts = countsOf(rows);
  const lines: string[] = [];
  if (draft.name.trim() !== "") lines.push(`Deck Name: ${draft.name.trim()}`);
  // THE DECLARATION TRAVELS WITH THE DECK. It is written next to the
  // name because that is the only place it survives everything a deck
  // goes through — saved as text, re-read as text, handed to the lobby
  // as text, pasted into a forum post and back. `findHalfDeck` in
  // deckimport.ts is what reads it at the other end.
  if (draft.halfDeck) lines.push(`Half deck: yes`);
  // The theme travels the same way, for the same reason (§11).
  if (draft.theme) lines.push(`Theme: ${draft.theme}`);
  // EVERY description line carries the prefix (§21.2), so no line of it
  // can start with a count and be read as a card ("2 Taste of Vitae is
  // plenty"). A bare prefix keeps a blank line between paragraphs.
  for (const l of descriptionLines(draft.description ?? "")) {
    lines.push(l === "" ? "Description:" : `Description: ${l}`);
  }
  if (lines.length > 0) lines.push("");

  const crypt = rows.filter((r) => r.card.kind === "crypt").sort(byCryptOrder);
  lines.push(`Crypt (${counts.crypt} cards)`);
  for (const r of crypt) lines.push(`${r.copies}x ${r.card.name}`);

  lines.push("", `Library (${counts.library} cards)`);
  const library = rows.filter((r) => r.card.kind === "library");
  for (const type of LIBRARY_TYPE_ORDER) {
    const inType = sortedByName(library.filter((r) => sectionOf(r.card) === type));
    if (inType.length === 0) continue;
    const n = inType.reduce((acc, r) => acc + r.copies, 0);
    lines.push("", `${type} (${n})`);
    for (const r of inType) lines.push(`${r.copies}x ${r.card.name}`);
  }

  // THE SIDEBOARD LAST, and every line marked "SB:" (§21.2). The header
  // alone would be enough for `importDeck`, which stops dealing at it;
  // the mark is for every other reader, which then skips the line
  // instead of dealing it.
  const side = sideboardCards(draft, byId);
  if (side.length > 0) {
    const n = side.reduce((acc, r) => acc + r.copies, 0);
    lines.push("", `Sideboard (${n} card${n === 1 ? "" : "s"})`);
    const sideCrypt = side.filter((r) => r.card.kind === "crypt").sort(byCryptOrder);
    const sideLibrary = side.filter((r) => r.card.kind === "library");
    const sideOrdered = LIBRARY_TYPE_ORDER.flatMap((type) =>
      sortedByName(sideLibrary.filter((r) => sectionOf(r.card) === type)),
    );
    for (const r of [...sideCrypt, ...sideOrdered]) lines.push(`SB: ${r.copies}x ${r.card.name}`);
  }
  return lines.join("\n");
}

function sortedByName<T extends { card: CatalogCard }>(rows: T[]): T[] {
  return rows.sort((a, b) => a.card.name.localeCompare(b.card.name, "en"));
}

/**
 * A description as the lines it is saved as: trailing spaces off each
 * line, and no blank lines at either end. Both `draftToText` and
 * `parseDraft` go through it, so a description round-trips exactly.
 */
export function descriptionLines(description: string): string[] {
  const lines = description.split(/\r?\n/).map((l) => l.trimEnd());
  while (lines.length > 0 && lines[0] === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * A line that claims to be a card: a count, then a name. The same shapes
 * the importer accepts: "2 Name", "2x Name", "2 x Name", "2. Name",
 * "2 - Name", "2<tab>Name". Group 1 is the count, group 2 the name (and
 * whatever follows it). `importfix.ts` splits a line with this too, so the
 * fixer and the reader cannot disagree about where a name starts.
 */
export const COUNT_LINE = /^(\d+)\s*(?:x|\.|-)?\s+(.+)$/i;

/**
 * Read a deck list back into a draft, AGAINST THE CATALOGUE.
 *
 * Deliberately not `importDeck`, which resolves against the REGISTRY —
 * it would report every card this platform cannot deal as an unknown
 * line and drop it. A draft may legitimately contain those (the owner's
 * call, 2026-09-22: build your real paper deck and be told what is
 * missing), so reopening a saved deck must not silently delete them.
 *
 * Lines that name nothing are returned rather than thrown away, so the
 * screen can say which ones it could not read.
 *
 * IT READS A PASTED LIST TOO (Paste a deck, 0.11.81), so it reads the
 * shapes the sites export and not only the clean lines `draftToText`
 * writes: the deck's name however the site spells it, a crypt line with
 * its stat columns after the name (VDB, the TWDA, ARDB), and the group
 * column that says which printing of a vampire is meant. Pass `byPrinted`
 * (from `indexCatalog`) for that last part; without it a bare name takes
 * the one printing `byName` holds, as it always did.
 *
 * `unreadableLines` is `unreadable` with WHERE each line sits (Meia Lua
 * 10.1, the import fixer): the same lines in the same order, each with its
 * index in the text split on line breaks, so a screen can replace that one
 * line and read the list again (`replaceDeckLine`, `importfix.ts`).
 */
export function parseDraft(
  text: string,
  byName: Map<string, CatalogCard>,
  byPrinted?: Map<string, CatalogCard[]>,
): { draft: DeckDraft; unreadable: string[]; unreadableLines: UnreadableLine[] } {
  const draft = emptyDraft();
  const unreadable: string[] = [];
  const unreadableLines: UnreadableLine[] = [];
  const description: string[] = [];
  const sideboard: Record<number, number> = {};
  // After a "Sideboard" header every counted line is a sideboard card —
  // the importer's reading, through the same helpers (§21.3).
  let inSideboard = false;
  const rawLines = text.split(/\r?\n/);
  for (let index = 0; index < rawLines.length; index++) {
    const raw = rawLines[index]!;
    const line = raw.trim();
    // FIRST, before anything reads the line as a name or a card: a
    // description line can say anything ("Name: …", "2 bleeds a turn").
    const said = /^description\s*[:=] ?(.*)$/i.exec(raw.trimStart());
    if (said) {
      description.push(said[1] ?? "");
      continue;
    }
    if (line === "") continue;
    if (isSideboardHeader(line)) {
      inSideboard = true;
      continue;
    }
    const marked = sideboardLine(line);
    if (marked !== null || inSideboard) {
      const m = COUNT_LINE.exec(marked ?? line);
      if (!m) continue;
      const card = resolveDraftLine(m[2]!.trim(), byName, byPrinted);
      if (!card) {
        unreadable.push(line);
        unreadableLines.push({ index, text: line });
        continue;
      }
      sideboard[card.id] = (sideboard[card.id] ?? 0) + Number(m[1]);
      continue;
    }
    // The importer's own reading of a name line, on this one line, for
    // the same reason as the half-deck line that follows.
    const named = findDeckName([line]);
    if (named) {
      draft.name = named.trim();
      continue;
    }
    // Read through the SAME function the importer uses, on this one
    // line, rather than a second regex that agrees with it today. The
    // two must never disagree about what declares a half deck.
    if (/^half[\s-]*deck\s*[:=]/i.test(line)) {
      draft.halfDeck = findHalfDeck([line]);
      continue;
    }
    if (/^theme\s*[:=]/i.test(line)) {
      draft.theme = findTheme([line]);
      continue;
    }
    // The same shapes the importer accepts: "2 Name", "2x Name",
    // "2 x Name", "2. Name", "2 - Name", "2<tab>Name".
    const m = COUNT_LINE.exec(line);
    // Not a claim to be a card — a section header, a title, a note.
    if (!m) continue;
    const copies = Number(m[1]);
    const card = resolveDraftLine(m[2]!.trim(), byName, byPrinted);
    if (!card) {
      unreadable.push(line);
      unreadableLines.push({ index, text: line });
      continue;
    }
    draft.counts[card.id] = (draft.counts[card.id] ?? 0) + copies;
  }
  // Only a deck that HAS them gets the fields, so a deck without either
  // reads back exactly as it did before §21.
  if (Object.keys(sideboard).length > 0) draft.sideboard = sideboard;
  const notes = descriptionLines(description.join("\n"));
  if (notes.length > 0) draft.description = notes.join("\n");
  return { draft, unreadable, unreadableLines };
}

/** A pasted line that named no card, and where it sits (`parseDraft`). */
export interface UnreadableLine {
  /** Its index in the text split on line breaks, counting from 0. */
  index: number;
  /** The line, trimmed — the same string `unreadable` holds. */
  text: string;
}

const ADVANCED = /\badv\b/i;

/**
 * The card one deck line names, or null.
 *
 * The whole text first, then the LONGEST PREFIX of its words that is a
 * card — the importer's rule (deckimport.ts `resolveLine`), because a
 * site prints "Ariane  5  cel pot pre  prince  Brujah:5" and only the
 * first word is the name. Longest first, because a shorter card name can
 * be the start of a longer one, and the longer one is the real card.
 */
function resolveDraftLine(
  rest: string,
  byName: Map<string, CatalogCard>,
  byPrinted: Map<string, CatalogCard[]> | undefined,
): CatalogCard | null {
  const words = rest.split(/\s+/).filter(Boolean);
  for (let take = words.length; take > 0; take--) {
    const key = words.slice(0, take).join(" ").toLowerCase();
    const hit = byName.get(key);
    if (!hit) continue;
    // A FULL name ("Anneke (G4)") already says which printing it means.
    if (hit.name.toLowerCase() === key || !byPrinted) return hit;
    return pickPrinting(hit, rest, byPrinted);
  }
  return null;
}

/**
 * Which printing a BARE vampire name means.
 *
 * A bare name means the base card unless the line says "adv" — the
 * importer's rule (`wantsAdvanced`): every deck list marks the advanced
 * printing, and the catalogue happens to list it first, so taking the
 * first one would hand a pasted "Alan Sovereign" the advanced card. Then
 * the group, when the line prints one ("Brujah:5", "(G5)"). With no group
 * and several printings, the first base printing, as before.
 */
function pickPrinting(
  hit: CatalogCard,
  rest: string,
  byPrinted: Map<string, CatalogCard[]>,
): CatalogCard {
  const all = byPrinted.get(hit.printedName.toLowerCase()) ?? [hit];
  if (all.length < 2) return hit;
  const advanced = ADVANCED.test(rest);
  const matching = all.filter((c) => ADVANCED.test(c.name) === advanced);
  const pool = matching.length > 0 ? matching : all;
  const group = /:(\d+)\s*$/.exec(rest)?.[1] ?? /\(g\s*(\d+)/i.exec(rest)?.[1];
  const inGroup = group ? pool.filter((c) => c.group === group) : [];
  return inGroup[0] ?? pool[0]!;
}

/** Index the catalogue once, for everything above. */
export function indexCatalog(file: CatalogFile): {
  byId: Map<number, CatalogCard>;
  byName: Map<string, CatalogCard>;
  /** Every printing of each printed name, for `parseDraft`'s group column. */
  byPrinted: Map<string, CatalogCard[]>;
} {
  const byId = new Map<number, CatalogCard>();
  const byName = new Map<string, CatalogCard>();
  const byPrinted = new Map<string, CatalogCard[]>();
  for (const c of file.cards) {
    byId.set(c.id, c);
    byName.set(c.name.toLowerCase(), c);
    // The printed name too, so a list written by hand ("Anneke") finds a
    // card the catalogue calls "Anneke (G4)" — but never OVERWRITING a
    // full name, which is the more specific answer.
    const printed = c.printedName.toLowerCase();
    if (!byName.has(printed)) byName.set(printed, c);
    byPrinted.set(printed, [...(byPrinted.get(printed) ?? []), c]);
  }
  return { byId, byName, byPrinted };
}
