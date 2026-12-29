/**
 * Build src/cards/hand-built.json: the by-hand definition of every built
 * library card that the hand readers accept
 * (docs/hand-play-built-cards-design.md §3). The engine must never import
 * the catalogue the readers need, so they run here.
 *
 * Reads only the tracked registry.json and catalog.json, so it runs in a
 * fresh clone. `npm run cards:registry` runs it after the catalogue.
 *
 * Run: npx tsx scripts/build-hand-built.mts
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CatalogFile } from "../src/cards/catalog.ts";
import type { CardRegistry } from "../src/cards/types.ts";
import type { StoredHandDef } from "../src/cards/hand-built.ts";
import { handCantDo, handCardDef, type HandCantDo } from "../src/ui/handcards.ts";

/** The types whose text the hand window names when the tools can't do it. */
const ONE_SHOT: ReadonlySet<string> = new Set(["Action", "Action Modifier", "Combat", "Reaction", "Master", "Political Action"]);

const root = path.resolve(import.meta.dirname, "..");
export const OUT = path.join(root, "src/cards/hand-built.json");

const load = async <T,>(file: string): Promise<T> =>
  JSON.parse(await readFile(path.join(root, file), "utf-8")) as T;

export async function buildHandBuilt(): Promise<{ json: string; refused: Map<string, string> }> {
  const registry = await load<CardRegistry>("src/cards/registry.json");
  const catalog = await load<CatalogFile>("src/cards/catalog.json");
  const byId = new Map(catalog.cards.map((c) => [c.id, c]));

  const rows: Array<[string, StoredHandDef]> = [];
  const cantDo: Array<[string, HandCantDo[]]> = [];
  const refused = new Map<string, string>();
  for (const { card, supported } of Object.values(registry.entries)) {
    if (!supported || card.kind !== "library") continue;
    const printed = byId.get(card.id);
    if (!printed) throw new Error(`${card.name} is in the registry and not in the catalogue`);
    const verdict = handCardDef(printed);
    if (card.types.every((t) => ONE_SHOT.has(t))) {
      // A card with two types is played from its built spec, so what the
      // readers would apply for it isn't applied.
      const read = "def" in verdict && card.types.length === 1;
      const lines = handCantDo(card.cardText, read, card.types.includes("Combat"));
      if (lines.length > 0) cantDo.push([card.name, lines]);
    }
    if ("refused" in verdict) {
      refused.set(card.name, verdict.refused);
      continue;
    }
    const { text: _text, image: _image, ...def } = verdict.def;
    rows.push([card.name, def]);
  }
  // One card per line, so a rebuild's diff shows which cards moved.
  const block = (of: Array<[string, unknown]>): string =>
    [...of]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, value]) => `${JSON.stringify(name)}:${JSON.stringify(value)}`)
      .join(",\n");
  return { json: `{"cards":{\n${block(rows)}\n},"cantDo":{\n${block(cantDo)}\n}}\n`, refused };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { json, refused } = await buildHandBuilt();
  await writeFile(OUT, json, "utf-8");
  const accepted = Object.keys((JSON.parse(json) as { cards: object }).cards).length;
  console.log(`hand-built.json: ${accepted} built cards read, ${refused.size} refused`);
}
