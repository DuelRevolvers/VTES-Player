/**
 * The import fixer (docs/meialua-ideas-design.md §10.1).
 *
 * A pasted deck line that `parseDraft` cannot read used to be listed in a
 * note and left out. Now each one is a box the person can edit, with up to
 * three card names that are close to what was typed. A choice or an edit
 * replaces THAT LINE in the pasted text and the text is read again.
 *
 * Everything here is pure. It attaches to `parseDraft` (the paste path the
 * deck builder uses), not to `importDeck`, and it suggests only names
 * `parseDraft` can resolve: the keys of the SAME `byName` map it is given,
 * so a suggestion that is taken is read, never reported a second time.
 */

import type { CatalogCard } from "../cards/catalog.ts";
import { COUNT_LINE, type DeckDraft, type UnreadableLine } from "./deckbuild.ts";
import { normalise, sideboardLine } from "./deckimport.ts";

const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ---------------------------------------------------------------------------
// Edit distance
// ---------------------------------------------------------------------------

/**
 * How many single-letter changes turn `a` into `b`: an insertion, a
 * deletion, a substitution, or swapping two neighbours (the commonest slip
 * when typing, "Blood Dlol"), each counted as ONE. This is the "optimal
 * string alignment" form of Damerau-Levenshtein distance.
 *
 * `max` is a cutoff: once the answer is certain to exceed it, the result is
 * `max + 1` and the rest of the work is skipped. A suggestion list asks
 * about thousands of names and wants only the near ones, so most of those
 * asks end in a length check or after a few rows.
 */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  // Three rows: the one being filled, the one before, and the one before
  // that (a swap of neighbours reaches back two rows).
  let beforePrev = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let cur = new Array<number>(b.length + 1).fill(0);
  let prevMin = 0;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, beforePrev[j - 2]! + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    // Every path to the end crosses row i or row i - 1 (a swap steps over
    // one row, never two), and a path's cost never goes down.
    if (Math.min(rowMin, prevMin) > max) return max + 1;
    prevMin = rowMin;
    const spare = beforePrev;
    beforePrev = prev;
    prev = cur;
    cur = spare;
  }
  const d = prev[b.length]!;
  return d > max ? max + 1 : d;
}

/**
 * How far a card name may be from what was typed and still be offered.
 *
 * One letter of difference for every four letters of the real name, at
 * least one and at most four: "Blood Doll" (10 letters) allows 2, "Anneke"
 * allows 1, a 24-letter name allows 4. A name of three letters or fewer
 * allows none, because one letter is a third of it and half the short
 * names would then be offered for any other ("Fog" for "Dog"). An accent
 * or a capital is no difference at all: both sides are `normalise`d first.
 * Nothing close enough means no suggestion rather than a bad one.
 */
export function allowedDistance(nameLength: number): number {
  if (nameLength < 4) return 0;
  return Math.min(4, Math.max(1, Math.floor(nameLength / 4)));
}

// ---------------------------------------------------------------------------
// Reading a line the way parseDraft does
// ---------------------------------------------------------------------------

/**
 * A deck line in two: everything BEFORE the name (an "SB:" mark, the count
 * and its separator) and the name with whatever follows it (a vampire's
 * stat columns, its group). A line with no count is all name.
 *
 * Through `sideboardLine` and `COUNT_LINE`, the very readers `parseDraft`
 * goes through, so the two cannot disagree about where a name starts.
 */
export function splitLine(line: string): { lead: string; rest: string } {
  const trimmed = line.trim();
  const marked = sideboardLine(trimmed);
  const body = marked ?? trimmed;
  const m = COUNT_LINE.exec(body);
  const rest = m ? m[2]!.trim() : body;
  return { lead: trimmed.slice(0, trimmed.length - rest.length), rest };
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

interface Candidate {
  /** The name as `parseDraft` accepts it, and as the card shows it. */
  name: string;
  norm: string;
  words: number;
}

/**
 * Every name `byName` can resolve, once per map. Maps from `indexCatalog`
 * are built once and never changed, which is what makes the cache safe.
 */
const candidateCache = new WeakMap<Map<string, CatalogCard>, Candidate[]>();

function candidatesOf(byName: Map<string, CatalogCard>): Candidate[] {
  const known = candidateCache.get(byName);
  if (known) return known;
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const [key, card] of byName) {
    // The key is lower case, and the list wants the card's own spelling:
    // the full name ("Anneke (G4)") or the printed one ("Anneke").
    const name =
      card.name.toLowerCase() === key
        ? card.name
        : card.printedName.toLowerCase() === key
          ? card.printedName
          : null;
    if (name === null || seen.has(name)) continue;
    seen.add(name);
    const norm = normalise(name);
    out.push({ name, norm, words: norm.split(" ").length });
  }
  candidateCache.set(byName, out);
  return out;
}

/** The farthest a prefix of the typed words may be, in words, either way. */
const WORD_SLACK = 1;

/**
 * The card names closest to what a line says, nearest first, at most
 * `limit` of them (3 by default). None when nothing is close enough
 * (`allowedDistance`).
 *
 * `text` is a whole deck line: the count and any "SB:" mark are taken off
 * the way `parseDraft` takes them off. What is left is compared, after
 * `normalise`, with each candidate's name — and also with only its first
 * few words, because a site prints a vampire's stat columns after the name
 * ("Arianne 5 cel pot pre prince Brujah:5"), and the importer reads the
 * longest prefix that is a card. Each candidate is compared with the
 * prefix of its own word count, and one word either side of it.
 *
 * Candidates are the keys of `byName`, so every name returned is one
 * `parseDraft` reads. Nearest first; among equals, the name that shares
 * the longest start with what was typed ("Dodg" gives "Dodge" before
 * "Dodd"), then alphabetically.
 */
export function suggestNames(
  text: string,
  byName: Map<string, CatalogCard>,
  limit = 3,
): string[] {
  if (limit <= 0) return [];
  const q = normalise(splitLine(text).rest);
  if (q === "") return [];
  const words = q.split(" ");
  const prefixes: string[] = [""];
  for (let take = 1; take <= words.length; take++) prefixes.push(words.slice(0, take).join(" "));

  const found: Array<{ name: string; distance: number; shared: number }> = [];
  for (const c of candidatesOf(byName)) {
    const max = allowedDistance(c.norm.length);
    let best = max + 1;
    let shared = 0;
    const from = Math.max(1, c.words - WORD_SLACK);
    const to = Math.min(words.length, c.words + WORD_SLACK);
    for (let take = from; take <= to && best > 0; take++) {
      const d = editDistance(prefixes[take]!, c.norm, Math.min(max, best - 1));
      if (d < best) {
        best = d;
        shared = sharedStart(prefixes[take]!, c.norm);
      }
    }
    if (best <= max) found.push({ name: c.name, distance: best, shared });
  }
  found.sort(
    (x, y) =>
      x.distance - y.distance || y.shared - x.shared || x.name.localeCompare(y.name, "en"),
  );
  return found.slice(0, limit).map((f) => f.name);
}

/** How many letters two strings start with in common. */
function sharedStart(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

// ---------------------------------------------------------------------------
// Replacing a line
// ---------------------------------------------------------------------------

/**
 * `line` with its NAME replaced by `name`, keeping the count, the "SB:"
 * mark and whatever the line says after the name (a group column picks the
 * printing of a vampire).
 *
 * Which words of the line were the name? The leading run of words nearest
 * to `name`, by `editDistance` on normalised text — the run `suggestNames`
 * compared. "2x Arianne 5 cel pot" with "Ariane" gives "2x Ariane 5 cel
 * pot", and `parseDraft` reads the longest prefix that is a card.
 */
export function replaceName(line: string, name: string): string {
  const { lead, rest } = splitLine(line);
  const tokens = [...rest.matchAll(/\S+/g)];
  if (tokens.length === 0) return lead + name;
  const target = normalise(name);
  let take = 1;
  let best = Number.POSITIVE_INFINITY;
  for (let n = 1; n <= tokens.length; n++) {
    const last = tokens[n - 1]!;
    const d = editDistance(normalise(rest.slice(0, last.index + last[0].length)), target);
    if (d < best) {
      best = d;
      take = n;
    }
  }
  const last = tokens[take - 1]!;
  return lead + name + rest.slice(last.index + last[0].length);
}

/**
 * What a typed edit of a line becomes. A blank box drops the line. A line
 * typed with its count stands as typed; a bare name gets the count (and
 * "SB:" mark) the line had, so correcting a name cannot lose how many.
 */
export function editedLine(original: string, typed: string): string {
  const t = typed.trim();
  if (t === "") return "";
  const body = sideboardLine(t) ?? t;
  if (COUNT_LINE.test(body)) return t;
  return splitLine(original).lead + body;
}

/**
 * `text` with line `index` (counting from 0, the way `parseDraft` numbers
 * the lines it cannot read) replaced by `replacement`. Every other line
 * and every line break stays exactly as it was; an `index` past the end
 * changes nothing. A line break typed into `replacement` becomes a space,
 * so one line stays one line and the indexes of the rest hold.
 */
export function replaceDeckLine(text: string, index: number, replacement: string): string {
  // Capturing the break keeps it: even positions are lines, odd are breaks.
  const parts = text.split(/(\r?\n)/);
  const at = index * 2;
  if (index < 0 || at >= parts.length) return text;
  parts[at] = replacement.replace(/[\r\n]+/g, " ");
  return parts.join("");
}

/**
 * The working deck after the text it came from was read again.
 *
 * `before` and `after` are what `parseDraft` made of the text before and
 * after one line was replaced. Their DIFFERENCE is added to `draft`, so the
 * card a fix reads lands in the deck while everything done in the builder
 * since the paste (cards added, removed, the name, the notes) stays. A
 * count that falls to nothing is removed, as the draft never holds a zero.
 */
export function applyImportDelta(draft: DeckDraft, before: DeckDraft, after: DeckDraft): DeckDraft {
  const merge = (
    now: Record<number, number>,
    was: Record<number, number>,
    next: Record<number, number>,
  ): Record<number, number> => {
    const out = { ...now };
    const ids = new Set([...Object.keys(was), ...Object.keys(next)].map(Number));
    for (const id of ids) {
      const delta = (next[id] ?? 0) - (was[id] ?? 0);
      if (delta === 0) continue;
      const n = (out[id] ?? 0) + delta;
      if (n > 0) out[id] = n;
      else delete out[id];
    }
    return out;
  };
  const counts = merge(draft.counts, before.counts, after.counts);
  const sideboard = merge(draft.sideboard ?? {}, before.sideboard ?? {}, after.sideboard ?? {});
  const out: DeckDraft = { ...draft, counts };
  // Only a deck that HAS a sideboard carries the field, as `parseDraft` does.
  if (Object.keys(sideboard).length > 0) out.sideboard = sideboard;
  else delete out.sideboard;
  return out;
}

// ---------------------------------------------------------------------------
// The box
// ---------------------------------------------------------------------------

/** How many unreadable lines are boxes at once; fixing one shows the next. */
export const FIX_ROWS = 8;

/**
 * The markup for the lines a paste could not read: one editable box each,
 * holding the line, and a button for each suggested name. Every piece of
 * text that came from the list or the catalogue is escaped.
 *
 * Wired by `shell.ts`: `.fixpick` (data-ix, data-name) on click, and
 * `.fixbox` (data-ix) on change, which fires on Enter or on leaving the
 * box. Both go through `replaceDeckLine` on the pasted text.
 */
export function fixerMarkup(
  lines: UnreadableLine[],
  byName: Map<string, CatalogCard>,
  rows = FIX_ROWS,
): string {
  if (lines.length === 0) return "";
  const shown = lines.slice(0, rows);
  const items = shown.map((l) => {
    const names = suggestNames(l.text, byName);
    const picks =
      names.length === 0
        ? `<span class="fixnone dim">no close card name</span>`
        : `<span class="fixsug dim">Did you mean</span> ${names
            .map(
              (n) =>
                `<button class="fixpick" data-ix="${l.index}" data-name="${esc(n)}" title="Use ${esc(n)} on this line">${esc(n)}</button>`,
            )
            .join(" ")}`;
    return `<li class="fixrow">
      <input class="fixbox" type="text" data-ix="${l.index}" value="${esc(l.text)}"
             spellcheck="false" autocomplete="off"
             aria-label="Line ${l.index + 1} of the list, which names no card. Edit it and press Enter, or clear it to leave it out.">
      <span class="fixpicks">${picks}</span>
    </li>`;
  });
  const more =
    lines.length > shown.length
      ? `<p class="note dim">${lines.length - shown.length} more after these.</p>`
      : "";
  return `<ul class="fixlist">${items.join("")}</ul>${more}`;
}
