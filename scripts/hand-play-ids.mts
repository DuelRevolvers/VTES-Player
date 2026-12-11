/**
 * Prints, as a JSON array, the id of every card hand play deals at an Any
 * card table (docs/hand-play-design.md): a card that isn't built, whose
 * verdict from `handCardDef` / `handVampireDef` is not a refusal.
 *
 * The same two questions `handPrecons` asks (src/ui/handprecons.ts), so
 * the report and the Any card chooser can't disagree. Run by
 * `scripts/card-status-by-set.cjs`, which can't import TypeScript itself.
 */

import { readFileSync } from "node:fs";
import type { CatalogFile } from "../src/cards/catalog.ts";
import { handCardDef, handVampireDef } from "../src/ui/handcards.ts";

const file = JSON.parse(
  readFileSync(new URL("../src/cards/catalog.json", import.meta.url), "utf8"),
) as CatalogFile;

const ids: number[] = [];
for (const card of file.cards) {
  if (card.status === "playable") continue;
  const verdict = card.kind === "crypt" ? handVampireDef(card) : handCardDef(card);
  if (!("refused" in verdict)) ids.push(card.id);
}
process.stdout.write(JSON.stringify(ids));
