/**
 * CARD LINKS IN CHAT (docs/meialua-ideas-design.md §6.4).
 *
 * Typing `/` in a chat box suggests card names from the catalogue; picking
 * one writes the card's name into the line. Nothing about the line is
 * marked: the name is plain text on the wire, and every screen that draws
 * the line links the names it knows (`chatLinesMarkup` in render.ts, through
 * the log's own `linkifyCards`). So a guest on an older build still reads
 * the line, and a name typed by hand links exactly like a picked one.
 *
 * The rules are pure functions, tested in tests/ui/cardlinks.test.ts. The
 * box itself (`wireCardSuggest`) is a few lines of DOM on top of them.
 */

/** How many names the box shows at once. */
export const SUGGEST_LIMIT = 8;
/** Letters typed after `/` before the box suggests anything. */
export const SUGGEST_MIN = 2;
/** A query longer than any card name is a sentence with a slash in it. */
const MAX_QUERY = 48;

/**
 * The `/name` being typed at the caret, or null.
 *
 * The slash must start the line or follow a space, so a URL or "and/or"
 * never opens the box. The query may hold spaces, since card names do,
 * but not a leading one: "/ " is a slash, not a search.
 */
export function slashQuery(value: string, caret: number): { start: number; query: string } | null {
  const before = value.slice(0, caret);
  const start = before.lastIndexOf("/");
  if (start < 0) return null;
  if (start > 0 && !/\s/.test(before[start - 1] ?? "")) return null;
  const query = before.slice(start + 1);
  if (query.startsWith(" ") || query.length > MAX_QUERY) return null;
  return { start, query };
}

/** Lower case, no accents: "Étienne" is found by "etienne". */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** The names to search, folded once rather than on every keystroke. */
export interface NameIndex {
  names: string[];
  folded: string[];
}

export function nameIndex(names: Iterable<string>): NameIndex {
  const unique = [...new Set(names)].sort((a, b) => a.localeCompare(b));
  return { names: unique, folded: unique.map(fold) };
}

/**
 * The names that match, best first.
 *
 * A name that STARTS with the query comes first, then one with a word that
 * does, then one that merely contains it. Within each, the shorter name
 * first: typing "/govern" wants Govern the Unaligned before a name that
 * only mentions governing.
 */
export function suggestCards(index: NameIndex, query: string, limit = SUGGEST_LIMIT): string[] {
  const q = fold(query).trim();
  if (q.length < SUGGEST_MIN) return [];
  const hits: Array<{ name: string; rank: number }> = [];
  for (let i = 0; i < index.names.length; i++) {
    const f = index.folded[i]!;
    const at = f.indexOf(q);
    if (at < 0) continue;
    const rank = at === 0 ? 0 : /[\s\-'"(:.,]/.test(f[at - 1] ?? "") ? 1 : 2;
    hits.push({ name: index.names[i]!, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return hits.slice(0, limit).map((h) => h.name);
}

/**
 * The box's text once `name` replaces the `/query` that ended at the caret.
 * A space follows the name unless one is already there, so the player can
 * keep typing.
 */
export function applySuggestion(
  value: string,
  start: number,
  caret: number,
  name: string,
): { value: string; caret: number } {
  const after = value.slice(caret);
  const insert = after.startsWith(" ") ? name : `${name} `;
  return { value: value.slice(0, start) + insert + after, caret: start + insert.length };
}

// ---------------------------------------------------------------------------
// The box
// ---------------------------------------------------------------------------

/**
 * Every catalogue name, loaded the first time somebody types `/`.
 *
 * The catalogue is 3.2 MB in its own chunk, so it is not fetched until a
 * player asks for it. Every card, not only the pool's: what a player wants
 * to name is up to them, as at a real table. The PROMISE is kept, so two
 * chat boxes never start two loads.
 */
let catalogNames: Promise<NameIndex> | null = null;
function loadNames(): Promise<NameIndex> {
  catalogNames ??= import("../cards/catalog.ts")
    .then((m) => m.loadCatalog())
    .then((c) => nameIndex(c.cards.map((card) => card.name)));
  return catalogNames;
}
let loadedNames: NameIndex | null = null;

/**
 * Attach the suggestion box to a chat input. Call it after every paint
 * that draws the input, BEFORE the input's own Enter handler is added: a
 * listener here runs in the capture phase, so the Enter that picks a name
 * never also sends the line.
 */
export function wireCardSuggest(input: HTMLInputElement): void {
  const box = document.createElement("div");
  box.className = "cardsuggest";
  box.setAttribute("role", "listbox");
  box.hidden = true;
  input.insertAdjacentElement("afterend", box);

  let items: string[] = [];
  let active = 0;
  /** The slash the player closed with Escape: stays shut until it changes. */
  let dismissed: number | null = null;

  const close = (): void => {
    items = [];
    box.hidden = true;
    box.replaceChildren();
  };

  const pick = (name: string): void => {
    const caret = input.selectionStart ?? input.value.length;
    const q = slashQuery(input.value, caret);
    if (!q) return close();
    const next = applySuggestion(input.value, q.start, caret, name);
    input.value = next.value;
    input.focus();
    input.setSelectionRange(next.caret, next.caret);
    close();
  };

  const draw = (note: string | null): void => {
    box.replaceChildren();
    if (note) {
      const row = document.createElement("div");
      row.className = "cardsuggest-note";
      row.textContent = note;
      box.append(row);
    }
    items.forEach((name, i) => {
      const row = document.createElement("div");
      row.className = `cardsuggest-item${i === active ? " active" : ""}`;
      row.setAttribute("role", "option");
      row.textContent = name;
      // MOUSEDOWN, with the default stopped, so the input keeps its focus
      // and its caret: a click would blur it first and close the box.
      row.addEventListener("mousedown", (ev) => {
        ev.preventDefault();
        pick(name);
      });
      box.append(row);
    });
    box.hidden = false;
  };

  const refresh = (): void => {
    const q = slashQuery(input.value, input.selectionStart ?? input.value.length);
    if (!q) {
      dismissed = null;
      return close();
    }
    if (dismissed === q.start) return close();
    dismissed = null;
    if (!loadedNames) {
      draw("Loading cards…");
      void loadNames().then((index) => {
        loadedNames = index;
        if (input.isConnected && document.activeElement === input) refresh();
      });
      return;
    }
    if (fold(q.query).trim().length < SUGGEST_MIN) {
      items = [];
      return draw("Type a card name…");
    }
    const next = suggestCards(loadedNames, q.query);
    if (next.length === 0) return close();
    if (next.join("\n") !== items.join("\n")) active = 0;
    items = next;
    draw(null);
  };

  input.addEventListener("input", refresh);
  input.addEventListener("click", refresh);
  input.addEventListener("blur", close);
  input.addEventListener(
    "keydown",
    (ev) => {
      if (box.hidden) return;
      const key = ev.key;
      let handled = true;
      if (key === "Escape") {
        dismissed = slashQuery(input.value, input.selectionStart ?? 0)?.start ?? null;
        close();
      } else if (items.length === 0) {
        handled = false;
      } else if (key === "ArrowDown") {
        active = (active + 1) % items.length;
        draw(null);
      } else if (key === "ArrowUp") {
        active = (active - 1 + items.length) % items.length;
        draw(null);
      } else if (key === "Enter" || key === "Tab") {
        pick(items[active]!);
      } else {
        handled = false;
      }
      if (!handled) return;
      // The chat's own Enter (send) and the table's keybinds never see it.
      ev.preventDefault();
      ev.stopImmediatePropagation();
    },
    { capture: true },
  );
  // Moving the caret with the arrow keys can leave or enter a `/name`.
  input.addEventListener("keyup", (ev) => {
    if (ev.key === "ArrowLeft" || ev.key === "ArrowRight" || ev.key === "Home" || ev.key === "End") refresh();
  });
}
