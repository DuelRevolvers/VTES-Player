/**
 * Copy a deck after the game (docs/meialua-ideas-design.md §9.3).
 *
 * THE LIST IS THE ONE THAT WAS DEALT. Every table, whatever kind, ends
 * holding its `GameSetup`, and its `decks` are exactly what was played —
 * so one reading serves a private game, a hotseat, the host, a loaded
 * save and (through the host's sync) a guest. The source each player
 * brought would keep their formatting, but a save does not hold it, and
 * two readings of "what deck was that" would drift (owner, 2026-12-10).
 *
 * WHO MAY COPY WHAT is not decided here. The caller hands over only the
 * decks this client is allowed to see (`TableIdentity.decksToCopy`).
 */

import { importCryptCard } from "./cardinfo.ts";
import type { DeckDef, DeckList } from "./decks.ts";
import { deckNameProblem, loadDecks, MAX_DECK_NAME, saveDeck, type SavedDeck } from "./decklibrary.ts";
import type { SeatConfig } from "./newgame.ts";

/** What a copy is made from: the parts of a dealt deck it reads. A
 *  `DeckList` is one; so is what a guest's sync carries. */
export interface DeckToCopy {
  crypt: ReadonlyArray<{ id: number }>;
  library: readonly string[];
  /** A vampire the registry lacks, named (an Any card table). */
  handVampires?: ReadonlyArray<{ id: number; name: string }>;
}

/** One seat's deck as the end screen can copy it. `label` is what the
 *  seat's deck was called in the lobby, when this client knows it. */
export interface CopyableDeck {
  deck: DeckToCopy;
  label: string | null;
}

/** Whether the table may copy this seat's deck after the game. On by
 *  default; a bot's precon is public anyway, so a bot always shares. */
export function sharesDeck(seat: Pick<SeatConfig, "kind" | "share">): boolean {
  return seat.kind === "ai" || seat.share !== false;
}

/** p. 14's minimums. A dealt deck under either was declared a half deck,
 *  and the copy has to say so again or it will not import. */
const MIN_CRYPT = 12;
const MIN_LIBRARY = 60;

/** Whether the game is over. Read from the end, where `GameEnded` is. */
export function gameEnded(eventLog: readonly { type: string }[]): boolean {
  for (let i = eventLog.length - 1; i >= 0; i--) if (eventLog[i]!.type === "GameEnded") return true;
  return false;
}

/**
 * The `decks` field of a sync, checked. It is data off the wire, and it
 * becomes text in My decks, so only the shape a dealt deck has gets
 * through: whole-number crypt ids and string library names. Anything
 * else drops that seat rather than the lot.
 */
export function cleanDecks(raw: unknown): Record<string, DeckToCopy> {
  const out: Record<string, DeckToCopy> = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [seat, d] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof d !== "object" || d === null) continue;
    const { crypt, library, handVampires } = d as Record<string, unknown>;
    if (!Array.isArray(crypt) || !Array.isArray(library)) continue;
    if (!crypt.every((v) => typeof v === "object" && v !== null && Number.isInteger((v as { id: unknown }).id))) continue;
    if (!library.every((n) => typeof n === "string")) continue;
    const names = Array.isArray(handVampires)
      ? handVampires.filter(
          (v): v is { id: number; name: string } =>
            typeof v === "object" && v !== null && Number.isInteger(v.id) && typeof v.name === "string",
        )
      : [];
    out[seat] = {
      crypt: crypt.map((v) => ({ id: (v as { id: number }).id })),
      library: [...(library as string[])],
      ...(names.length > 0 ? { handVampires: names.map((v) => ({ id: v.id, name: v.name })) } : {}),
    };
  }
  return out;
}

/** The real decks in a setup, by seat. A hand-authored snapshot is a
 *  position, not a deck, and there is nothing to copy. */
export function dealtDecks(decks: readonly DeckDef[]): Record<string, DeckList> {
  const out: Record<string, DeckList> = {};
  for (const d of decks) if ("kind" in d && d.kind === "deck") out[d.seat] = d;
  return out;
}

/**
 * A dealt deck as deck-list text that `importDeck` reads back into the
 * same deck. Copies are counted in the order each card first appears.
 * A vampire the registry lacks (an Any card table) is named from the
 * setup's own record of it.
 */
export function deckListText(deck: DeckToCopy, name: string | null = null): string {
  const lines: string[] = [];
  if (name && name.trim() !== "") lines.push(`Deck Name: ${name.trim()}`);
  if (deck.crypt.length < MIN_CRYPT || deck.library.length < MIN_LIBRARY) {
    lines.push("Half deck: yes");
  }
  if (lines.length > 0) lines.push("");

  const handNames = new Map((deck.handVampires ?? []).map((v) => [v.id, v.name]));
  const crypt = tally(deck.crypt.map((v) => handNames.get(v.id) ?? cryptName(v.id)));
  lines.push(`Crypt (${deck.crypt.length} cards)`);
  for (const [n, copies] of crypt) lines.push(`${copies}x ${n}`);

  const library = tally(deck.library);
  lines.push("", `Library (${deck.library.length} cards)`);
  for (const [n, copies] of library) lines.push(`${copies}x ${n}`);
  return lines.join("\n");
}

function cryptName(id: number): string {
  try {
    return importCryptCard(id).name;
  } catch {
    // Not in the pool any more (a widened save on a narrower build). The
    // id is still a valid line for a reader that knows the card.
    return `#${id}`;
  }
}

function tally(names: readonly string[]): Array<[string, number]> {
  const out = new Map<string, number>();
  for (const n of names) out.set(n, (out.get(n) ?? 0) + 1);
  return [...out];
}

/**
 * The name a copy is saved under: the deck's lobby label and whose it
 * was, or just whose it was. Cut to fit `MAX_DECK_NAME`, then numbered
 * if My decks already has that name.
 */
export function copyName(seat: string, label: string | null, existing: readonly SavedDeck[]): string {
  const owner = seat.trim() || "a player";
  const base = label && label.trim() !== "" ? fit(label.trim(), ` (${owner})`) : fit(`${owner}'s deck`, "");
  const taken = (n: string) => existing.some((d) => d.name.toLowerCase() === n.toLowerCase());
  if (!taken(base)) return base;
  for (let i = 2; ; i++) {
    const numbered = fit(base, ` ${i}`);
    if (!taken(numbered)) return numbered;
  }
}

/** `head + tail`, with `head` cut so the whole fits a deck name. */
function fit(head: string, tail: string): string {
  const room = Math.max(1, MAX_DECK_NAME - tail.length);
  return (head.length > room ? head.slice(0, room).trimEnd() : head) + tail;
}

/** Save one seat's deck to My decks. The saved name, or why it failed. */
export function copyDeck(
  seat: string,
  copy: CopyableDeck,
): { ok: true; name: string } | { ok: false; problem: string } {
  const existing = loadDecks();
  const name = copyName(seat, copy.label, existing);
  // Checked here too: a name off the wire can carry anything.
  const bad = deckNameProblem(name, existing);
  if (bad) return { ok: false, problem: bad };
  const problem = saveDeck(name, { kind: "paste", text: deckListText(copy.deck, name), name });
  return problem ? { ok: false, problem } : { ok: true, name };
}
