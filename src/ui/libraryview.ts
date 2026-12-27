/**
 * The Library's screens: My decks, reading a deck, starting one, Paste a
 * deck, and the frame of the builder and the card search. Markup and bottom
 * bars only, with no DOM, so the tests can call all of it. `shell.ts` gathers
 * the data and wires the buttons.
 */

import type { CardView } from "./cardsearch.ts";
import type { PreconSummary } from "./deckimport.ts";
import { preconStyle } from "./deckimport.ts";
import { MAX_LIBRARY, MIN_CRYPT, MIN_LIBRARY } from "./decks.ts";
import type { HandPreconSummary } from "./handprecons.ts";
import { barMarkup, blockedWhy, deckSets, setFilter, tile } from "./lobbyview.ts";
import { MAX_DECK_NAME } from "./decklibrary.ts";
import { esc } from "./saverows.ts";

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Grid or List, as one two-part switch. `id` makes `#<id>-grid` and `-list`. */
export function viewSeg(id: string, view: CardView): string {
  const one = (v: CardView, label: string): string =>
    `<button id="${id}-${v}" class="csview${view === v ? " on" : ""}" aria-pressed="${view === v}">${label}</button>`;
  return `<div class="seg">${one("grid", "Grid")}${one("list", "List")}</div>`;
}

export function listHead(title: string, say: string, extra = ""): string {
  return `<div class="lhd"><h2>${esc(title)}</h2><span>${esc(say)}</span>${extra}</div>`;
}

const cell = (id: string, title: string, detail: string, attrs = "", cls = ""): string =>
  `<button${id ? ` id="${id}"` : ""} class="cell${cls}"${attrs}><span>${esc(title)}</span><small>${esc(detail)}</small></button>`;

const go = (id: string, label: string): string => `<button id="${id}" class="opt go">${esc(label)}</button>`;

// --- your saved decks ---------------------------------------------------------

export interface SavedView {
  name: string;
  ok: boolean;
  /** The store's own summary: the size, or why it can't be played. */
  detail: string;
  hash: string | null;
  /** Null until the catalogue arrives. */
  facts: {
    crypt: number;
    library: number;
    halfDeck: boolean;
    clans: string[];
    pic: { src: string; name: string } | null;
  } | null;
}

/** The store's reason, in the words the tiles use. */
export function whyNot(detail: string): string {
  const s = detail.replace(
    /^(\d+) card\(s\) not in the V5 pool$/,
    (_, n: string) => `${plural(Number(n), "card")} can't be dealt here yet`,
  );
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const counts = (d: SavedView): string =>
  d.facts
    ? `${d.facts.crypt} crypt, ${d.facts.library} library${d.facts.halfDeck ? " · Half deck" : ""}`
    : d.ok
      ? d.detail
      : "";

/**
 * Tiles or rows. `open` is the class that says what a click does, and
 * `manage` draws Rename and Delete, or nothing.
 */
export function savedList(
  decks: SavedView[],
  view: CardView,
  open: string,
  openTitle: string,
  manage: (name: string) => string,
): string {
  const acts = (name: string): string => {
    const buttons = manage(name);
    return buttons ? `<div class="lact">${buttons}</div>` : "";
  };
  const button = (d: SavedView, body: string): string =>
    `<button class="lopen ${open}" data-deck="${esc(d.name)}" title="${esc(openTitle)}">${body}</button>`;
  if (view === "list") {
    return `<div class="lrows">${decks
      .map(
        (d) => `<div class="lrow${d.ok ? "" : " bad"}">${button(
          d,
          `<b>${esc(d.name)}</b><small>${esc(counts(d))}</small>${d.ok ? "" : `<span class="lbad">${esc(whyNot(d.detail))}</span>`}`,
        )}${d.hash ? `<span class="dhash" title="deck fingerprint">${esc(d.hash)}</span>` : ""}${acts(d.name)}</div>`,
      )
      .join("")}</div>`;
  }
  return `<div class="lgrid">${decks
    .map((d) => {
      const f = d.facts;
      const pic = f?.pic
        ? `<img loading="lazy" src="${esc(f.pic.src)}" alt="${esc(f.pic.name)}" />`
        : `<span class="dtblank">${f ? "No vampires yet" : ""}</span>`;
      const size = counts(d);
      return `<div class="ltile${d.ok ? "" : " bad"}">${button(
        d,
        `<span class="lpic">${pic}</span><span class="ltxt"><b>${esc(d.name)}</b>${size ? `<small>${esc(size)}</small>` : ""}${
          f && f.clans.length > 0 ? `<small>${esc(f.clans.join(" · "))}</small>` : ""
        }${d.ok ? "" : `<span class="lbad">${esc(whyNot(d.detail))}</span>`}</span>`,
      )}${acts(d.name)}</div>`;
    })
    .join("")}</div>`;
}

export function emptyDecks(): string {
  return `<div class="lempty"><h2>Your decks will be here</h2>
    <p>They're saved in this browser, and you choose one of them when you start or join a game.
    Start from scratch, paste a list, or copy a ready-made deck with the buttons in the bar below.</p></div>`;
}

export function mineBar(decks: number, precons: number): string {
  return barMarkup(
    {
      who: decks ? "My decks" : "Your next step",
      q: decks ? plural(decks, "deck") : "Make your first deck",
      why: decks ? "Click a deck to look at its cards." : "Every way to start opens the builder.",
      yours: !decks,
    },
    cell("ld-paste", "Paste a deck", "A deck list as text") +
      cell("ld-precons", "Copy a ready-made deck", `${precons} to pick from`),
    go("ld-scratch", "Start from scratch"),
  );
}

// --- reading a saved deck -----------------------------------------------------

export function readBar(deck: string, verdict: string, crypt: number, library: number): string {
  const data = ` data-deck="${esc(deck)}"`;
  return barMarkup(
    {
      who: "Your deck",
      q: verdict,
      why: `${plural(crypt, "crypt card")} and ${plural(library, "library card")}.`,
      yours: false,
    },
    cell("", "Rename", "Give it another name", data, " deckrename") +
      cell("", "Delete", "Asks you first", data, " deckdelete del"),
    go("dv-edit", "Edit"),
  );
}

// --- starting a deck ----------------------------------------------------------

/** "mine", "all", "set:<name>", "ok" or "no". */
export type StartSet = string;

export interface StartScreen {
  set: StartSet;
  saved: number;
  /** The list or tiles of saved decks, drawn by `savedList`. */
  savedMarkup: string;
  savedToggle: string;
  precons: PreconSummary[];
  older: HandPreconSummary[];
  error: string;
}

const COPY = "Opening one makes a copy for you to change. The printed deck stays as it is.";
const OLD =
  "Older ready-made decks that aren't fully built. Only an Any card table deals them, with the unbuilt cards played by hand.";

const grid = (tiles: string): string => `<div class="dgrid">${tiles}</div>`;
const data = (set: string, name: string): string => `data-set="${esc(set)}" data-name="${esc(name)}"`;

function startBody(s: StartScreen): string {
  if (s.set === "mine") {
    return (
      listHead("Your decks", "Click one to open it in the builder.", s.savedToggle) +
      (s.saved ? s.savedMarkup : `<p class="dhint first">No saved decks yet.</p>`)
    );
  }
  if (s.set === "ok") {
    const ok = s.older.filter((p) => p.dealable);
    return (
      listHead("Ready to deal", OLD) +
      (ok.length
        ? grid(
            ok
              .map((p) =>
                tile({
                  cls: "dbprecon",
                  name: p.name,
                  size: `${p.set} · ${plural(p.byHand, "card")} played by hand`,
                  style: preconStyle(p.name, p.set) ?? "",
                  data: data(p.set, p.name),
                }),
              )
              .join(""),
          )
        : `<p class="dhint first">None yet.</p>`)
    );
  }
  if (s.set === "no") {
    const blocked = s.older.filter((p) => !p.dealable);
    return (
      listHead("Not dealable yet", OLD) +
      grid(
        blocked
          .map((p) => {
            const { why, detail } = blockedWhy(p);
            // A div, so the tooltip with every reason still shows.
            return `<div class="dtile off" aria-disabled="true" title="${esc(detail)}">
              <span><b>${esc(p.name)}</b></span><small>${esc(p.set)}</small><p>${esc(why)}</p></div>`;
          })
          .join(""),
      )
    );
  }
  const only = s.set.startsWith("set:") ? s.set.slice(4) : "";
  return (
    listHead("Ready-made decks", COPY) +
    deckSets(s.precons)
      .filter(([set]) => !only || set === only)
      .map(
        ([set]) =>
          `<h3>${esc(set)}</h3>${grid(
            s.precons
              .filter((p) => p.set === set)
              .map((p) => {
                const size = `${p.cryptCount} crypt, ${p.libraryCount} library`;
                return tile({
                  cls: "dbprecon",
                  name: p.name,
                  size: p.halfDeck ? `Half deck · ${size}` : size,
                  style: preconStyle(p.name, p.set) ?? "",
                  title: p.halfDeck ? "Half a deck by design: not legal on its own, p. 14" : "",
                  data: data(p.set, p.name),
                });
              })
              .join(""),
          )}`,
      )
      .join("")
  );
}

export function startMarkup(s: StartScreen): string {
  const nav = (key: string, label: string, n: number): string =>
    setFilter(`data-startset="${esc(key)}"`, label, n, s.set === key);
  const ok = s.older.filter((p) => p.dealable).length;
  return `<div class="room lrule"><p><b>A legal deck</b> has at least 12 crypt cards and between 60 and 90
      library cards (p. 14). Your crypt can use one group, or two consecutive ones (p. 4). There's no limit
      on copies of any one card.</p></div>
    <div class="lbody">
      <nav class="dsets"><h3>Saved</h3>${nav("mine", "Your decks", s.saved)}
        <h3>Ready-made</h3>${nav("all", "All sets", s.precons.length)}${deckSets(s.precons)
          .map(([set, n]) => nav(`set:${set}`, set, n))
          .join("")}
        ${
          s.older.length
            ? `<h3>Older, played partly by hand</h3>${nav("ok", "Ready to deal", ok)}${nav("no", "Not dealable yet", s.older.length - ok)}`
            : ""
        }</nav>
      <div class="lscroll">${s.error ? `<p class="err">${esc(s.error)}</p>` : ""}${startBody(s)}</div>
    </div>`;
}

export function startBar(): string {
  return barMarkup(
    { who: "Your next step", q: "Choose how to start", why: "Click a deck to open it here, or start with no cards.", yours: true },
    cell("db-paste", "Paste a deck", "A deck list as text"),
    go("db-scratch", "Start from scratch"),
  );
}

export function askBar(): string {
  return barMarkup(
    {
      who: "One question",
      q: "Do you want the tutorial guide?",
      why: "It builds a deck in six steps, with a short lesson and the tips for each.",
      yours: true,
    },
    cell("db-scratchplain", "No, just start", "With an empty deck") +
      `<span class="say two">The <b>Tutorial guide</b> switch at the top stops this question.</span>`,
    go("db-scratchguide", "Yes, guide me"),
  );
}

export function pasteMarkup(text: string, error: string): string {
  // The newline after <textarea> is the one the parser drops, so a pasted
  // list that starts with a blank line comes back as it was.
  return `<div class="lscroll paste">${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
    <label class="field"><span>Deck list</span>
      <textarea id="db-pastebox" placeholder="2x Blood Doll&#10;…">
${esc(text)}</textarea>
      <small>Paste a list from VDB, Amaranth, ARDB, JOL, Lackey, or the TWD archive. Cards this platform
        can't deal yet are kept and marked, and lines it can't read are listed.</small></label></div>`;
}

export function pasteBar(): string {
  return barMarkup(
    {
      who: "Your next step",
      q: "Paste your deck list",
      why: "Load opens it in the builder, where you can change it and save it.",
      yours: true,
    },
    cell("db-pastecancel", "Cancel", "Back to Build a deck"),
    go("db-pasteload", "Load"),
  );
}

// --- the checks ---------------------------------------------------------------

export function checkCard(kind: "bad" | "warn" | "hand" | "fine" | "", title: string, body = "", buttons = ""): string {
  return `<div class="chk${kind ? ` ${kind === "hand" ? "byhand" : kind}` : ""}"><b>${esc(title)}</b>${body}${
    buttons ? `<div class="chkb">${buttons}</div>` : ""
  }</div>`;
}

export function verdictOf(r: { dealable: boolean; anyCardTable: boolean; legal: boolean; halfDeck: boolean }): string {
  if (r.dealable) return r.halfDeck ? "Half deck, playable here" : "Legal, and playable here";
  if (r.anyCardTable) return r.halfDeck ? "Half deck, but only at an Any card table" : "Legal, but only at an Any card table";
  return r.legal ? "Legal, but not all of it plays here" : "Not a legal deck yet";
}

// --- the builder --------------------------------------------------------------

export type DeckSub = "cards" | "checks" | "tips" | "guide" | "about";

/** The deck column: the name, the tabs, and the one tab's body. */
export function deckColumn(o: {
  name: string;
  sub: DeckSub;
  /** Null hides the tab: its switch at the top is off. */
  tips: number | null;
  guide: boolean;
  checks: number;
  error: string;
  body: string;
}): string {
  const tabs: Array<[DeckSub, string, number]> = [
    ["cards", "Cards", 0],
    ["checks", "Checks", o.checks],
    ...(o.tips === null ? [] : [["tips", "Tips", o.tips] as [DeckSub, string, number]]),
    ...(o.guide ? [["guide", "Guide", 0] as [DeckSub, string, number]] : []),
    ["about", "Details", 0],
  ];
  return `<div class="dhead3">
      <input id="db-name" class="dbname" type="text" maxlength="${MAX_DECK_NAME}" value="${esc(o.name)}"
             placeholder="Name this deck" aria-label="Deck name" />
      ${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ""}
      <div class="subs" role="tablist">${tabs
        .map(
          ([k, label, n]) =>
            `<button class="dwtab${o.sub === k ? " on" : ""}" role="tab" aria-selected="${o.sub === k}" data-sub="${k}">${label}${
              n ? `<i class="${k}">${n}</i>` : ""
            }</button>`,
        )
        .join("")}</div>
    </div>
    <div class="dbdeck" role="tabpanel">${o.body}</div>`;
}

export interface BuilderBar {
  verdict: string;
  why: string;
  crypt: number;
  library: number;
  halfDeck: boolean;
}

export function builderBar(o: BuilderBar): string {
  const meter = (label: string, n: number, want: string, ok: boolean): string =>
    `<div class="mtr ${o.halfDeck ? "half" : ok ? "enough" : "short"}"><b>${n}</b><span>${label}<small>${
      o.halfDeck ? "Half deck" : want
    }</small></span></div>`;
  return barMarkup(
    { who: "Your deck", q: o.verdict, why: o.why, yours: true },
    meter("crypt", o.crypt, `Needs ${MIN_CRYPT} or more`, o.crypt >= MIN_CRYPT) +
      meter(
        "library",
        o.library,
        `Needs ${MIN_LIBRARY} to ${MAX_LIBRARY}`,
        o.library >= MIN_LIBRARY && o.library <= MAX_LIBRARY,
      ) +
      cell("db-close", "Close", "Asks to save changes", "", " mid"),
    go("db-save", "Save"),
  );
}
