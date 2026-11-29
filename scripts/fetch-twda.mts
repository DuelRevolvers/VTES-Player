/**
 * Fetch the Tournament Winning Deck Archive snapshot into
 * `data/twda-raw.json` (docs/deck-advice-design.md §3.1, §5.1).
 *
 * About 30 MB, from the same KRCG host as the card data. The snapshot is
 * not committed (it holds deck lists and player names; the platform ships
 * statistics only), so run this before `npm run cards:registry` when you
 * want the norms rebuilt from a fresh archive. Needs the network.
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";

const URL = "https://static.krcg.org/data/twda.json";
const out = path.resolve(import.meta.dirname, "../data/twda-raw.json");

const res = await fetch(URL);
if (!res.ok) throw new Error(`${URL}: HTTP ${res.status}`);
const text = await res.text();
// Refuse anything that is not the object of decks the build script reads.
const parsed = JSON.parse(text) as unknown;
if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
  throw new Error(`${URL}: expected an object of decks`);
}
await writeFile(out, text);
console.log(`data/twda-raw.json: ${Object.keys(parsed).length} decks, ${text.length} bytes`);
