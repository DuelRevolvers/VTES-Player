/**
 * Build `src/cards/deck-norms.json`: what winning decks usually look like
 * (docs/deck-advice-design.md §5.4).
 *
 * GENERATED, never hand-edited. `npm run cards:registry` runs it after
 * the catalogue, so the generated files cannot drift.
 *
 * Phase 3 builds it from the TWDA snapshot in `data/twda-raw.json`
 * (`npm run cards:twda` fetches it; like `data/vtes-raw.json` it is not
 * committed). The file holds STATISTICS ONLY: no deck list, no player, no
 * event (§9.1 decision 2). Only three fields of each deck are read — its
 * cards, their copies, and the year of its event — and the rest of the
 * snapshot never leaves this script.
 *
 * WITHOUT THE SNAPSHOT — a fresh clone, or a worktree that never fetched
 * it — the script keeps the existing TWDA norms rather than replacing
 * them with the precons', which would quietly undo phase 3 the first time
 * a card wave ran `cards:registry`. Only when there are no TWDA norms at
 * all does it fall back to the full precons, as phase 1 did.
 *
 * The measures are the advisor's own (`measureDeck` in
 * src/ui/deckadvice.ts), imported rather than restated, so a norm and the
 * deck it is compared with are always measured the same way.
 */

import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CatalogCard, CatalogFile } from "../src/cards/catalog.ts";
import { buildNorms, measureDeck, type DeckNorms } from "../src/ui/deckadvice.ts";
import { buildTwdaNorms, type DatedDeck } from "../src/ui/decknorms.ts";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "src/cards/deck-norms.json");
const raw = path.join(root, "data/twda-raw.json");

/** The credit every tip citing the norms shows (§9.1: statistics, with credit). */
const TWDA_CREDIT = {
  title: "Tournament Winning Deck Archive (TWDA), via KRCG: this platform's statistics over it",
  url: "http://www.vekn.fr/decks/twd.htm",
};
const PRECON_CREDIT = { title: "This platform's full precons, measured", url: null };

type Row = { card: CatalogCard; copies: number };

const catalog = JSON.parse(await readFile(path.join(root, "src/cards/catalog.json"), "utf-8")) as CatalogFile;
const byId = new Map<number, CatalogCard>(catalog.cards.map((c) => [c.id, c]));

/** A full deck: the same bar the precons are held to (crypt 12+, library 60 to 90). */
const isFull = (rows: Row[]): boolean => {
  const m = measureDeck(rows);
  return m.cryptSize >= 12 && m.librarySize >= 60 && m.librarySize <= 90;
};

function toRows(cards: Array<{ id: number; copies: number }>): { rows: Row[]; unknown: number } {
  let unknown = 0;
  const rows = cards.flatMap((c) => {
    const card = byId.get(c.id);
    if (!card) unknown++;
    return card ? [{ card, copies: c.copies }] : [];
  });
  return { rows, unknown };
}

/**
 * One card per line for the two big tables, so a rebuild's diff shows
 * which cards moved instead of one 300 KB line.
 */
function serialise(n: DeckNorms): string {
  const { cards, affinity, themes, ...head } = n;
  const table = (o: Record<string, unknown>): string =>
    Object.entries(o)
      .map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`)
      .join(",\n");
  let s = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  if (cards) s += `,\n  "cards": {\n${table(cards)}\n  }`;
  if (affinity) s += `,\n  "affinity": {\n${table(affinity)}\n  }`;
  if (themes) s += `,\n  "themes": {\n${table(themes)}\n  }`;
  return `${s}\n}\n`;
}

let norms: DeckNorms;
if (existsSync(raw)) {
  const twda = JSON.parse(await readFile(raw, "utf-8")) as Record<
    string,
    { cards: Array<{ id: number; count: number }>; event?: { date?: string } }
  >;
  const decks: DatedDeck[] = [];
  let undated = 0;
  let partial = 0;
  let unknownCards = 0;
  for (const deck of Object.values(twda)) {
    const year = Number(deck.event?.date?.slice(0, 4));
    if (!(year > 0)) {
      undated++;
      continue;
    }
    const { rows, unknown } = toRows(deck.cards.map((c) => ({ id: c.id, copies: c.count })));
    unknownCards += unknown;
    if (!isFull(rows)) {
      partial++;
      continue;
    }
    decks.push({ year, rows });
  }
  norms = buildTwdaNorms(decks, TWDA_CREDIT);
  console.log(
    `deck-norms.json: ${decks.length} TWDA decks measured` +
      ` (${partial} not a full deck, ${undated} undated, ${unknownCards} card rows not in the catalogue);` +
      ` ${Object.keys(norms.cards ?? {}).length} cards, ${Object.keys(norms.affinity ?? {}).length} affinity lists,` +
      ` ${Object.keys(norms.eras?.moved ?? {}).length} norms moved across ${norms.eras?.cutoff}`,
  );
} else {
  const existing = existsSync(out) ? (JSON.parse(await readFile(out, "utf-8")) as DeckNorms) : null;
  if (existing?.cards) {
    console.log(
      `deck-norms.json KEPT: data/twda-raw.json is missing, so the TWDA norms were not rebuilt. ` +
        `Run "npm run cards:twda" to fetch it.`,
    );
    process.exit(0);
  }
  interface RegistryPrecon {
    cards: Array<{ id: number; copies: number }>;
  }
  const registry = JSON.parse(await readFile(path.join(root, "src/cards/registry.json"), "utf-8")) as {
    precons: RegistryPrecon[];
  };
  const decks = registry.precons.map((p) => toRows(p.cards).rows).filter(isFull);
  norms = { ...buildNorms("full precons", decks), credit: PRECON_CREDIT };
  console.log(`deck-norms.json: ${norms.decks} full precons measured (no TWDA snapshot)`);
}

await writeFile(out, serialise(norms));
