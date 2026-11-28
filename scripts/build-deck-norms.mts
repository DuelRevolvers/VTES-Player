/**
 * Build `src/cards/deck-norms.json`: what full decks usually look like
 * (docs/deck-advice-design.md §5.4).
 *
 * GENERATED, never hand-edited. `npm run cards:registry` runs it after
 * the catalogue, so the three generated files cannot drift.
 *
 * Phase 1 measures the FULL precons in the registry (crypt 12+, library
 * 60+; the New Blood half decks would drag every number down). Phase 3
 * adds the TWDA. Either way the file holds STATISTICS ONLY: no deck list,
 * no player, no event.
 *
 * The measures are the advisor's own (`measureDeck` in
 * src/ui/deckadvice.ts), imported rather than restated, so a norm and the
 * deck it is compared with are always measured the same way.
 */

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CatalogCard, CatalogFile } from "../src/cards/catalog.ts";
import { buildNorms, measureDeck } from "../src/ui/deckadvice.ts";

const root = path.resolve(import.meta.dirname, "..");

interface RegistryPrecon {
  set: string;
  name: string;
  cards: Array<{ id: number; copies: number }>;
}

const registry = JSON.parse(
  await readFile(path.join(root, "src/cards/registry.json"), "utf-8"),
) as { precons: RegistryPrecon[] };
const catalog = JSON.parse(
  await readFile(path.join(root, "src/cards/catalog.json"), "utf-8"),
) as CatalogFile;
const byId = new Map<number, CatalogCard>(catalog.cards.map((c) => [c.id, c]));

const decks = registry.precons
  .map((p) =>
    p.cards.flatMap((c) => {
      const card = byId.get(c.id);
      return card ? [{ card, copies: c.copies }] : [];
    }),
  )
  .filter((rows) => {
    const m = measureDeck(rows);
    return m.cryptSize >= 12 && m.librarySize >= 60;
  });

const norms = buildNorms("full precons", decks);
await writeFile(
  path.join(root, "src/cards/deck-norms.json"),
  `${JSON.stringify(norms, null, 2)}\n`,
);
console.log(`deck-norms.json: ${norms.decks} full precons measured`);
