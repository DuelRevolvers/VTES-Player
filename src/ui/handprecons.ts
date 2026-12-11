/**
 * Half-built legacy precons at an Any card table (hand-play-design.md §11).
 *
 * The registry deals a legacy precon only when it is whole
 * (libertine-ball-design.md §5), so the chooser's list never saw the rest.
 * An Any card table can deal a card that isn't built yet, by hand, so a
 * half-built precon is dealable there when EVERY card in it is either built
 * or one hand play accepts. The answer comes from the same two checks the
 * importer runs (`handCardDef`, `handVampireDef`), so the chooser can't
 * offer a deck the table would then refuse.
 *
 * The decks come from the catalogue (`handPrecons` in `catalog.json`), which
 * the engine never imports. A deck hand play can't carry yet is still
 * listed, greyed out, with the cards that block it (owner, 2026-12-11).
 */
import type { CatalogCard, CatalogFile } from "../cards/catalog.ts";
import { cryptGroupProblem, MAX_LIBRARY, MIN_CRYPT, MIN_LIBRARY } from "./decks.ts";
import { handCardDef, handVampireDef } from "./handcards.ts";
import type { DeckSource } from "./newgame.ts";

export interface HandPreconSummary {
  set: string;
  name: string;
  cryptCount: number;
  libraryCount: number;
  /** Copies dealt to be played by hand: unbuilt library cards and vampires. */
  byHand: number;
  /** Each distinct card hand play refuses, with its reason, by name. */
  blocked: Array<{ name: string; reason: string }>;
  /** What's wrong with the deck's shape (p. 4, p. 14), apart from its cards. */
  problems: string[];
  /** Every card is built or played by hand, and the shape is legal. */
  dealable: boolean;
}

const cache = new WeakMap<CatalogFile, HandPreconSummary[]>();

/** Every half-built legacy precon in the catalogue, dealable or not. */
export function handPrecons(file: CatalogFile): HandPreconSummary[] {
  const hit = cache.get(file);
  if (hit) return hit;
  const byId = new Map(file.cards.map((c) => [c.id, c]));
  const out = (file.handPrecons ?? []).map((deck) => {
    let cryptCount = 0;
    let libraryCount = 0;
    let byHand = 0;
    const blocked = new Map<string, string>();
    const groups: string[] = [];
    for (const { id, copies } of deck.cards) {
      const card = byId.get(id);
      if (!card) {
        blocked.set(`#${id}`, "not in the catalogue");
        continue;
      }
      const crypt = card.kind === "crypt";
      if (crypt) {
        cryptCount += copies;
        if (card.group !== null) groups.push(card.group);
      } else {
        libraryCount += copies;
      }
      if (card.status === "playable") continue;
      const verdict = crypt ? handVampireDef(card) : handCardDef(card);
      if ("refused" in verdict) blocked.set(card.name, verdict.refused);
      else byHand += copies;
    }
    const problems: string[] = [];
    if (cryptCount < MIN_CRYPT) problems.push(`only ${cryptCount} crypt cards`);
    if (libraryCount < MIN_LIBRARY) problems.push(`only ${libraryCount} library cards`);
    if (libraryCount > MAX_LIBRARY) problems.push(`${libraryCount} library cards`);
    const group = cryptGroupProblem(groups);
    if (group) problems.push(group);
    return {
      set: deck.set,
      name: deck.name,
      cryptCount,
      libraryCount,
      byHand,
      blocked: [...blocked]
        .map(([name, reason]) => ({ name, reason }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      problems,
      dealable: blocked.size === 0 && problems.length === 0,
    };
  });
  cache.set(file, out);
  return out;
}

/** The catalogue cards of one half-built precon, with their copies. */
export function handPreconCards(
  file: CatalogFile,
  set: string,
  name: string,
): Array<{ card: CatalogCard; copies: number }> | null {
  const deck = (file.handPrecons ?? []).find((d) => d.set === set && d.name === name);
  if (!deck) return null;
  const byId = new Map(file.cards.map((c) => [c.id, c]));
  const out: Array<{ card: CatalogCard; copies: number }> = [];
  for (const { id, copies } of deck.cards) {
    const card = byId.get(id);
    if (card) out.push({ card, copies });
  }
  return out;
}

/**
 * A dealable half-built precon as a seat's deck source: its list as text,
 * named as the precon is.
 *
 * Text rather than a new kind of source, so it goes through `importDeck`
 * with the catalogue, the path every Any card deck takes. That path deals
 * the unbuilt cards by hand, refuses them to a bot (§4), and travels to a
 * host unchanged. Null for a deck that isn't dealable.
 */
export function handPreconSource(file: CatalogFile, set: string, name: string): DeckSource | null {
  const summary = handPrecons(file).find((p) => p.set === set && p.name === name);
  const cards = handPreconCards(file, set, name);
  if (!summary?.dealable || !cards) return null;
  const crypt = cards.filter((c) => c.card.kind === "crypt");
  const library = cards.filter((c) => c.card.kind !== "crypt");
  const lines = [
    "Crypt",
    ...crypt.map((c) => `${c.copies} ${c.card.name}`),
    "Library",
    ...library.map((c) => `${c.copies} ${c.card.name}`),
  ];
  return { kind: "paste", text: lines.join("\n"), name: `${name} — ${set}` };
}
