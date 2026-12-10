/**
 * Build src/cards/rulings.json: every card's rulings, for the Rulings
 * panel and the Judge tab (docs/meialua-ideas-design.md §8.1, §8.2).
 *
 * Derived from the same `data/vtes-raw.json` snapshot as the registry and
 * the catalogue, and chained into `npm run cards:registry`, so the three
 * can't drift. The rulings text is KRCG's, used with permission (owner,
 * 2026-12-09); the credit is in `CREDITS` (src/ui/rules.ts).
 *
 * The file is a lazily loaded chunk. The engine never imports it.
 *
 * Run: npm run cards:rulings  (or npm run cards:registry, which chains it)
 */
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { loadRawCards } from "./krcg-common.mts";
import type { Ruling, RulingsFile } from "../src/cards/rulings.ts";

const RAW = path.join(process.cwd(), "data", "vtes-raw.json");
const OUT = path.join(process.cwd(), "src", "cards", "rulings.json");

interface RawRuling {
  text?: unknown;
  references?: Array<{ text?: unknown; url?: unknown }>;
  cards?: Array<{ text?: unknown; id?: unknown }>;
}

/** One KRCG ruling, kept to what the panel draws. */
function compact(r: RawRuling): Ruling | null {
  if (typeof r.text !== "string" || r.text === "") return null;
  const out: Ruling = { t: r.text };
  const refs = (r.references ?? [])
    .filter((x) => typeof x.text === "string" && typeof x.url === "string")
    .map((x) => [x.text as string, x.url as string] as [string, string]);
  if (refs.length > 0) out.r = refs;
  const cards = (r.cards ?? [])
    .filter((x) => typeof x.text === "string" && typeof x.id === "number")
    .map((x) => [x.text as string, x.id as number] as [string, number]);
  if (cards.length > 0) out.c = cards;
  return out;
}

async function main(): Promise<void> {
  const raw = await loadRawCards(RAW);
  const file: RulingsFile = { byId: {}, names: {} };
  let count = 0;
  for (const card of raw) {
    const list = (card as unknown as { rulings?: RawRuling[] }).rulings;
    if (!Array.isArray(list)) continue;
    const rulings = list.map(compact).filter((r): r is Ruling => r !== null);
    if (rulings.length === 0) continue;
    file.byId[String(card.id)] = rulings;
    file.names[card.name] = card.id;
    count += rulings.length;
  }
  await writeFile(OUT, JSON.stringify(file), "utf-8");
  console.log(`Rulings: ${count} rulings on ${Object.keys(file.byId).length} cards`);
  console.log(`Wrote ${OUT}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
