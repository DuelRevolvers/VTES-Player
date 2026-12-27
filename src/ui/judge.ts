/**
 * The Judge tab: a search with no AI (docs/meialua-ideas-design.md §8.2).
 *
 * You type a question; it finds the card names in it and answers with
 * each card's text and KRCG's rulings. During a game, a card in your hand
 * also says whether you can play it now, with the §4.6 reason if not.
 *
 * It never quotes the rulebook, which is Paradox's: it links to it.
 * Everything here but `loadJudgeData` is pure, so it is tested without a
 * DOM.
 */

import type { CatalogCard, CatalogFile } from "../cards/catalog.ts";
import { loadCatalog } from "../cards/catalog.ts";
import {
  loadRulings,
  rulingParts,
  rulingsFor,
  safeUrl,
  type Ruling,
  type RulingsFile,
} from "../cards/rulings.ts";

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Where the official rulebook is published. Linked, never quoted. */
export const RULEBOOK_URL = "https://www.vekn.net/";

/**
 * A name as the search compares it: lower case, accents removed, every
 * run of punctuation and spaces one space. "Lázaro's" → "lazaro s".
 */
export function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Names shorter than this are left out: they match ordinary words. */
const MIN_NAME = 3;

export interface NameIndex {
  /** Normalized name → the cards it names. A crypt name without its group
   *  ("Agaitas") names every group's card. */
  byName: Map<string, number[]>;
  /** The longest name, in words, so the scan knows where to stop. */
  maxWords: number;
}

/**
 * Every way a question can name a card: its full name, its printed name,
 * the name without a crypt group or "(ADV)" suffix, and a "Name, The"
 * name turned round ("The Name").
 */
export function namesOf(c: Pick<CatalogCard, "name" | "printedName">): string[] {
  const out = new Set<string>();
  const add = (s: string): void => {
    const n = normalizeName(s);
    if (n.length >= MIN_NAME) out.add(n);
  };
  for (const name of [c.name, c.printedName]) {
    add(name);
    const bare = name.replace(/\s*\((?:G\d+|ADV|G\d+\s*ADV|ANY)\)\s*$/i, "");
    add(bare);
    const turned = /^(.*),\s*(The|An|A)$/i.exec(bare);
    if (turned) add(`${turned[2]} ${turned[1]}`);
    // "Agaitas, The Scholar of Antiquities" is asked about as "Agaitas".
    const head = /^([^,]+),\s/.exec(bare);
    if (head) add(head[1]!);
  }
  return [...out];
}

export function buildNameIndex(cards: readonly CatalogCard[]): NameIndex {
  const byName = new Map<string, number[]>();
  let maxWords = 1;
  for (const c of cards) {
    for (const n of namesOf(c)) {
      const ids = byName.get(n);
      if (ids) {
        if (!ids.includes(c.id)) ids.push(c.id);
      } else {
        byName.set(n, [c.id]);
      }
      maxWords = Math.max(maxWords, n.split(" ").length);
    }
  }
  return { byName, maxWords };
}

/**
 * The cards a question names, in the order it names them.
 *
 * Longest match wins: at each word, the longest run of words that is a
 * card name is taken, and the scan goes on after it. So "Blood Doll"
 * names Blood Doll, not a card called "Blood".
 */
export function findCards(question: string, index: NameIndex): number[] {
  const words = normalizeName(question).split(" ").filter((w) => w !== "");
  const found: number[] = [];
  let i = 0;
  while (i < words.length) {
    let took = 0;
    for (let len = Math.min(index.maxWords, words.length - i); len >= 1; len--) {
      const ids = index.byName.get(words.slice(i, i + len).join(" "));
      if (ids) {
        for (const id of ids) if (!found.includes(id)) found.push(id);
        took = len;
        break;
      }
    }
    i += took > 0 ? took : 1;
  }
  return found;
}

/** Whether a ruling names a card, by id or, failing that, by name. */
function mentions(r: Ruling, card: CatalogCard): boolean {
  if ((r.c ?? []).some(([, id]) => id === card.id)) return true;
  const text = normalizeName(r.t);
  return namesOf(card).some((n) => ` ${text} `.includes(` ${n} `));
}

/**
 * A card's rulings, with the ones that also name another card from the
 * question first (§8.2). The order is otherwise KRCG's.
 */
export function orderRulings(rulings: readonly Ruling[], others: readonly CatalogCard[]): Ruling[] {
  if (others.length === 0) return [...rulings];
  const both = rulings.filter((r) => others.some((o) => mentions(r, o)));
  return [...both, ...rulings.filter((r) => !both.includes(r))];
}

/**
 * One ruling as markup. `link` draws a card the ruling names; citations
 * open their source in a new tab.
 */
export function rulingMarkup(r: Ruling, link: (id: number, label: string) => string): string {
  return rulingParts(r)
    .map((p) => {
      if (p.kind === "text") return esc(p.text);
      if (p.kind === "card") return link(p.id, p.text);
      return safeUrl(p.url)
        ? `<a class="ruleref" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.text)}</a>`
        : esc(p.text);
    })
    .join("");
}

/** The Judge's data: the catalogue and the rulings, both lazy chunks. */
export interface JudgeData {
  catalog: CatalogFile;
  byId: Map<number, CatalogCard>;
  index: NameIndex;
  rulings: RulingsFile;
}

let pending: Promise<JudgeData> | null = null;
let ready: JudgeData | null = null;

export function loadJudgeData(): Promise<JudgeData> {
  pending ??= Promise.all([loadCatalog(), loadRulings()]).then(([catalog, rulings]) => {
    ready = {
      catalog,
      byId: new Map(catalog.cards.map((c) => [c.id, c])),
      index: buildNameIndex(catalog.cards),
      rulings,
    };
    return ready;
  });
  return pending;
}

/** The Judge's data if it has arrived, or null (and the download starts). */
export function judgeDataNow(): JudgeData | null {
  if (!ready) void loadJudgeData().catch(() => {});
  return ready;
}

/**
 * The table zoom's line (§8.1): how many rulings the card has and where
 * to read them. The zoom follows the pointer and can't be clicked, so
 * the rulings themselves are read in the Judge tab.
 */
export function zoomRulingsLine(name: string, file: RulingsFile | null): string {
  if (!file) return "";
  const id = file.names[name];
  const n = id === undefined ? 0 : rulingsFor(file, id).length;
  return n > 0 ? `Rulings (${n}): read them in How to Play → Judge.` : "";
}

/** The How to Play panel's tabs: the rules summary, and the Judge. */
export type HelpTab = "rules" | "judge";

/** The Judge's view state, kept by whoever draws the panel. */
export interface JudgeState {
  tab: HelpTab;
  query: string;
  /** Earlier questions, for Back, newest last. */
  back: string[];
}

let repaintQueued = false;

/**
 * Wire the How to Play tabs and the Judge. One function for the table and
 * the main menu, which draw the same panel. Elements are recreated by
 * every repaint, so listeners can't stack up.
 */
export function wireHelpTabs(root: HTMLElement, st: JudgeState, paint: () => void): void {
  root.querySelectorAll<HTMLElement>("[data-helptab]").forEach((el) => {
    el.addEventListener("click", () => {
      st.tab = el.dataset["helptab"] === "judge" ? "judge" : "rules";
      paint();
    });
  });
  if (st.tab !== "judge") return;
  if (!judgeDataNow() && !repaintQueued) {
    repaintQueued = true;
    void loadJudgeData()
      .then(() => paint())
      .catch(() => {})
      .finally(() => {
        repaintQueued = false;
      });
  }
  const box = root.querySelector<HTMLInputElement>("#judge-search");
  box?.addEventListener("input", () => {
    st.query = box.value;
    const caret = box.selectionStart;
    paint();
    const again = root.querySelector<HTMLInputElement>("#judge-search");
    if (again) {
      again.focus();
      if (caret !== null) again.setSelectionRange(caret, caret);
    }
  });
  root.querySelectorAll<HTMLElement>(".judgelink").forEach((el) => {
    el.addEventListener("click", () => {
      const name = el.dataset["judge"];
      if (!name) return;
      st.back.push(st.query);
      st.query = name;
      paint();
    });
  });
  root.querySelector("#judge-back")?.addEventListener("click", () => {
    const q = st.back.pop();
    if (q === undefined) return;
    st.query = q;
    paint();
  });
}

/** At most this many cards are answered, so a long question stays readable. */
export const MAX_CARDS = 6;

/** A link to another card inside an answer: clicking it asks about it. */
function judgeLink(id: number, label: string, data: JudgeData): string {
  const card = data.byId.get(id);
  if (!card) return esc(label);
  return `<button type="button" class="judgelink" data-judge="${esc(card.name)}">${esc(label)}</button>`;
}

// The words and the answer both How to Play screens draw.

export const JUDGE_INTRO = `Ask about cards by name, for example <i>Can Deflection redirect a
      Govern the Unaligned?</i> The Judge finds the cards in your question
      and shows their text and rulings. It doesn't quote the rulebook: read
      it at <a href="${RULEBOOK_URL}" target="_blank" rel="noopener noreferrer">vekn.net</a>,
      or in the <b>Rules</b> tab.`;

export const JUDGE_PLACEHOLDER = "Ask about a card — e.g. Can I play Majesty in combat?";
export const JUDGE_LOADING = "Loading the cards and rulings…";

export const moreCards = (more: number): string => `${more} more card(s) named; ask about fewer at a time.`;

export type JudgeAnswer =
  | { kind: "empty" }
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "cards"; articles: string[]; more: number };

export function judgeAnswer(
  question: string,
  data: JudgeData | null,
  hand: ReadonlyMap<string, string> = new Map(),
): JudgeAnswer {
  const q = question.trim();
  if (q === "") return { kind: "empty" };
  if (!data) return { kind: "loading" };

  const ids = findCards(q, data.index);
  if (ids.length === 0) return { kind: "none" };
  const cards = ids.map((id) => data.byId.get(id)).filter((c): c is CatalogCard => !!c);
  const shown = cards.slice(0, MAX_CARDS);
  const more = cards.length - shown.length;

  const section = (c: CatalogCard): string => {
    const others = shown.filter((o) => o.id !== c.id);
    const rulings = orderRulings(rulingsFor(data.rulings, c.id), others);
    const play = hand.get(c.name);
    return `
      <article class="judgecard">
        <h4>${esc(c.name)} <span class="rulepage">${esc(c.types.join(" / "))}</span></h4>
        ${play ? `<p class="judgeplay" role="status">${esc(play)}</p>` : ""}
        <div class="cstext">${esc(c.text).replace(/\n/g, "<br />")}</div>
        ${
          rulings.length === 0
            ? `<p class="setnote">No rulings for this card.</p>`
            : `<h5>Rulings (${rulings.length})</h5>
               <ul class="rulings">${rulings
                 .map((r) => `<li>${rulingMarkup(r, (id, label) => judgeLink(id, label, data))}</li>`)
                 .join("")}</ul>`
        }
      </article>`;
  };
  return { kind: "cards", articles: shown.map(section), more };
}

/**
 * The in-game dialog's Judge tab.
 *
 * `hand` is, during a game, a sentence per card name in the viewer's
 * hand: "You can play it now." or the §4.6 reason.
 */
export function judgeMarkup(
  question: string,
  data: JudgeData | null,
  hand: ReadonlyMap<string, string> = new Map(),
  canGoBack = false,
): string {
  const head = `
    <p class="setnote">
      ${JUDGE_INTRO}
    </p>
    <div class="row judgerow">
      ${canGoBack ? `<button type="button" id="judge-back" class="judgeback">‹ Back</button>` : ""}
      <input id="judge-search" class="helpsearch" type="search"
             placeholder="${JUDGE_PLACEHOLDER}"
             value="${esc(question)}" />
    </div>`;
  const a = judgeAnswer(question, data, hand);
  if (a.kind === "empty") return head;
  if (a.kind === "loading") return `${head}<p class="setnote">${JUDGE_LOADING}</p>`;
  if (a.kind === "none") {
    return `${head}<p class="setnote">No card name found in <b>${esc(question.trim())}</b>. Type a card's name as it is printed.</p>`;
  }
  return `${head}
    ${a.articles.join("")}
    ${a.more > 0 ? `<p class="setnote">${moreCards(a.more)}</p>` : ""}`;
}
