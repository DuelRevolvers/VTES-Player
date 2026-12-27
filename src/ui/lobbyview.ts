/**
 * The lobby, Join a game, and the Choose a deck window: what they draw and
 * what their bottom bars say. No DOM, so the tests can call all of it.
 * `shell.ts` gathers the data and wires the buttons.
 */

import type { LobbyState } from "../net/lobby.ts";
import type { LobbySeat } from "../net/protocol.ts";
import type { PreconSummary } from "./deckimport.ts";
import { preconStyle } from "./deckimport.ts";
import { DROP_WAIT_CHOICES, waitWords } from "./dropseat.ts";
import type { HandPreconSummary } from "./handprecons.ts";
import type { DeckSource, SeatKind, TableProblem } from "./newgame.ts";
import { deckLabel, MAX_SEATS, MIN_SEATS, RECOMMENDED_SEATS, TIME_LIMITS } from "./newgame.ts";
import { MAX_DECK_NAME } from "./decklibrary.ts";
import { MAX_NAME_LENGTH } from "./profile.ts";
import { esc } from "./saverows.ts";

// --- the frame ---------------------------------------------------------------

export function screenHead(
  backId: string,
  back: string,
  title: string,
  me: { name: string; avatar: string | null } | null,
): string {
  const face = me?.avatar ? `<img src="${esc(me.avatar)}" alt="" />` : esc((me?.name[0] ?? "?").toUpperCase());
  return `<header class="top fhead">
    <button id="${backId}">‹ ${esc(back)}</button><h1>${esc(title)}</h1><span class="grow"></span>
    ${me ? `<span class="me"><span class="avatar">${face}</span><span>${esc(me.name)}</span></span>` : ""}
  </header>`;
}

/** What the bottom bar says. Plain text: `barMarkup` escapes it. */
export interface BarText {
  who: string;
  q: string;
  why: string;
  /** Drawn as your move. */
  yours: boolean;
}

/** `picks` and `pass` are markup. */
export function barMarkup(t: BarText, picks: string, pass: string, id = ""): string {
  return `<div class="fbar"${id ? ` id="${id}"` : ""}><div class="decision askbar${t.yours ? " yours" : ""}">
    <div class="ask">
      <div class="eyebrow"><span class="who">${esc(t.who)}</span></div>
      <div class="q">${esc(t.q)}</div>
      <div class="why">${esc(t.why)}</div>
    </div>
    <div class="picks grid">${picks}</div>
    <div class="pass">${pass}</div>
  </div></div>`;
}

export function noticeMarkup(title: string, detail = ""): string {
  return `<div class="notice"><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ""}</div>`;
}

// --- why the game can't start ------------------------------------------------

// `buildTable`'s own words for the three problems the screen treats apart.
const NO_DECK = "no deck chosen";
const WAITING = "waiting for a player";
const SAME_NAME = "two seats share that name";

export const capital = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const line = (p: TableProblem): string => (p.seat ? `${p.seat}: ${p.problem}` : p.problem);

/** A guest is sent sentences; this puts the seat back beside its problem. */
export function parseProblems(lines: string[], seats: string[]): TableProblem[] {
  return lines.map((text) => {
    const seat = seats.find((name) => text.startsWith(`${name}: `));
    return seat === undefined ? { seat: null, problem: text } : { seat, problem: text.slice(seat.length + 2) };
  });
}

/** The problems that no seat card shows by itself, each with its whole reason. */
export function problemNotices(problems: TableProblem[]): Array<{ title: string; detail: string }> {
  return problems
    .filter((p) => p.problem !== NO_DECK && p.problem !== WAITING)
    .map((p) => {
      if (p.seat === null) return { title: capital(p.problem), detail: "" };
      if (p.problem === SAME_NAME) {
        return { title: `Two seats are named ${p.seat}`, detail: "Give one of them another name." };
      }
      return { title: `${p.seat}'s deck can't be used at this table`, detail: capital(p.problem) };
    });
}

export function hostBar(
  seats: Array<{ name: string; kind: SeatKind }>,
  problems: TableProblem[],
): BarText & { ready: boolean } {
  const bar = (q: string, why: string): BarText & { ready: boolean } => ({
    who: "Not ready yet",
    q,
    why,
    yours: true,
    ready: false,
  });
  if (problems.length === 0) {
    const open = seats.findIndex((s) => s.kind === "open");
    return {
      who: "Ready",
      q: `${seats.length} seats, all set`,
      why: open < 0 ? "You can still change anything here." : `Seat ${open + 1} is still open.`,
      yours: false,
      ready: true,
    };
  }
  const noDeck = problems.find((p) => p.problem === NO_DECK);
  if (noDeck) {
    const kind = seats.find((s) => s.name === noDeck.seat)?.kind;
    return bar(
      `${noDeck.seat} needs a deck`,
      kind === "ai"
        ? "Choose one, or roll the die for a random one."
        : kind === "you"
          ? "One of yours, or a ready-made one."
          : "They're still choosing.",
    );
  }
  const waiting = problems.find((p) => p.problem === WAITING);
  if (waiting) {
    const at = seats.findIndex((s) => s.kind === "open" && s.name === waiting.seat);
    return bar("Waiting for a player", `Seat ${at + 1} is open. Send the room code, or set the seat to Bot.`);
  }
  const decks = [...new Set(problems.filter((p) => p.seat !== null && p.problem !== SAME_NAME).map((p) => p.seat))];
  if (decks.length > 0) {
    return bar(
      decks.length === 1 ? "1 deck needs a change" : `${decks.length} decks need a change`,
      `${decks[0]}'s deck can't be used. The reason is at the top.`,
    );
  }
  return bar(problemNotices(problems)[0]!.title, "Change that to start the game.");
}

export function guestBar(seats: LobbySeat[], problems: TableProblem[], host: string): BarText {
  const mine = seats.find((s) => s.mine);
  const starts = `${host} starts the game when everyone is ready.`;
  if (!mine) return { who: "Watching", q: "You're watching this table", why: starts, yours: false };
  if (mine.deck === null) return { who: "Your next step", q: "Choose your deck", why: starts, yours: true };
  const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : "";
  return {
    who: "Waiting",
    q: `Waiting for ${host} to start`,
    why: problems.length > 0 ? `Still missing: ${line(problems[0]!)}${more}` : starts,
    yours: false,
  };
}

export const SEATING_NOTE =
  "Seating is drawn at random when the game starts, so nobody's prey or predator is known yet.";

// --- the room and the seats --------------------------------------------------

/** `host` is the host's name on a guest's screen, null on the host's own. */
export function roomMarkup(code: string, link: string, host: string | null): string {
  const off = code ? "" : " disabled";
  return `<div class="room">
    <div class="rc"><small>Room code</small><b>${esc(code || "…")}</b></div>
    <p>${
      host === null
        ? "Send the code or the link to the people you want to play with."
        : `You're at ${esc(host)}'s table. Anyone with this code can join while a seat is open.`
    }</p>
    <button id="copy-code"${off}>Copy code</button>
    <button id="copy-link" data-link="${esc(link)}"${off}>Copy join link</button>
  </div>`;
}

export const PRIVATE_ROOM = `<div class="room private"><p><b>This is a private table.</b>
  It plays entirely on this computer, with bots. To play with other people, set a seat to
  <b>Open online</b>, and a room code appears here.</p></div>`;

export interface DeckLines {
  title: string;
  sub: string;
}

const joined = (...parts: Array<string | null>): string => parts.filter(Boolean).join(" · ");

/** A deck this screen holds itself. `older` is the older ready-made deck it
 *  came from, since those travel as lists. */
export function sourceLines(
  deck: DeckSource,
  hash: string | null,
  owner: string,
  older: { set: string; name: string } | null = null,
): DeckLines {
  const ready = deck.kind === "precon" ? deck : older;
  if (ready) return { title: ready.name, sub: joined(ready.set, hash) };
  return { title: deckLabel(deck, "Pasted list"), sub: joined(owner, hash) };
}

/** A deck somebody else holds: only its label and fingerprint are known. */
export function labelLines(label: string, hash: string | null, precons: PreconSummary[]): DeckLines {
  const p = precons.find((d) => deckLabel({ kind: "precon", set: d.set, name: d.name }) === label);
  return p ? { title: p.name, sub: joined(p.set, hash) } : { title: capital(label), sub: hash ?? "" };
}

export interface SeatCard {
  name: string;
  role: string;
  /** Markup from `lobbyFace`. */
  face: string;
  you: boolean;
  open: boolean;
  /** An editable name: the host's `data-i` box, or the guest's own. */
  edit: "host" | "guest" | null;
  removable: boolean;
  /** Which of Bot and Open online is pressed; null hides the pair. */
  kind: "ai" | "open" | null;
  deck: DeckLines | null;
  /** This person may choose the deck. */
  choose: boolean;
  die: boolean;
  /** The second line of an empty deck box. */
  empty: string;
  /** Markup under the deck. */
  foot: string;
}

export function seatMarkup(s: SeatCard, i: number): string {
  const name =
    s.edit === "host"
      ? `<input type="text" class="lobbyname" data-i="${i}" value="${esc(s.name)}" maxlength="${MAX_NAME_LENGTH}" aria-label="Name" />`
      : s.edit === "guest"
        ? `<input type="text" class="lobbyname" id="guest-name" value="${esc(s.name)}" maxlength="${MAX_NAME_LENGTH}" aria-label="Name" />`
        : `<b class="sname">${esc(s.open ? `Seat ${i + 1}` : s.name)}</b>`;
  const kind = (value: "ai" | "open", label: string): string =>
    `<button class="kindbtn" data-i="${i}" data-kind="${value}" aria-pressed="${s.kind === value}">${label}</button>`;
  const words = `<b>${esc(s.deck?.title ?? (s.choose ? "Choose a deck" : "No deck yet"))}</b>
    <small>${esc(s.deck?.sub ?? s.empty)}</small>`;
  const deck = s.choose
    ? `<div class="sdrow"><button class="sdeck deckbtn${s.deck ? "" : " none"}" data-i="${i}">${words}</button>${
        s.die ? `<button class="die deckrand" data-i="${i}" title="Give this bot a random ready-made deck">🎲</button>` : ""
      }</div>`
    : `<div class="sdeck fixed${s.deck ? "" : " none"}">${words}</div>`;
  return `<div class="seat${s.you ? " you" : ""}${s.open ? " open" : ""}">
    <div class="shead">${s.open ? `<span class="seatface">?</span>` : s.face}${name}
      <span class="srole">${esc(s.role)}</span>${
        s.removable ? `<button class="sx seatx" data-i="${i}" title="Remove this seat">✕</button>` : ""
      }</div>
    ${s.kind ? `<div class="seg">${kind("ai", "Bot")}${kind("open", "Open online")}</div>` : ""}
    ${s.open ? `<div class="swait"><b>Waiting for a player</b><small>They bring their own deck.</small></div>` : deck}
    ${s.foot ? `<div class="sfoot">${s.foot}</div>` : ""}
  </div>`;
}

/** `add` draws the box that adds a seat: the host's, under the maximum. */
export function seatsMarkup(cards: SeatCard[], add: boolean, watching: number): string {
  return `<section class="fgroup">
    <div class="shd"><h2>Seats</h2><span>${cards.length} of ${MAX_SEATS}. The rulebook is written for
      ${RECOMMENDED_SEATS.join(" or ")} players (p. 1), and ${MIN_SEATS} to ${MAX_SEATS} can play.${
        watching > 0 ? ` ${watching} watching.` : ""
      }</span></div>
    <div class="seats">${cards.map(seatMarkup).join("")}${
      add ? `<button class="seat addseat" id="seat-add"><span>+</span>Add a player</button>` : ""
    }</div>
  </section>`;
}

// --- table rules -------------------------------------------------------------

const ANY_CARD = "Cards that aren't built yet are dealt too, and you apply their effects by hand.";
const HINT = "The 💡 Hint button shows the options a bot would rate best.";
const SCORING = "VEKN scoring, with the game win and tournament points on the end screen.";
const SCORING_ON =
  "VEKN scoring: ½ VP for a withdrawal, ½ VP to each player still in when time runs out or a draw is agreed, and the game win and tournament points on the end screen.";

const words = (title: string, detail: string): string =>
  `<span><b>${esc(title)}</b><small>${esc(detail)}</small></span>`;

export interface HostRules {
  legalDecks: boolean;
  tournament: { timeLimitMs: number | null } | null;
  handPlay: boolean;
  /** Someone may join, so the two online rules apply. */
  online: boolean;
  hints: boolean;
  dropWaitMs: number;
}

export function hostRulesMarkup(r: HostRules): string {
  const limit = r.tournament ? r.tournament.timeLimitMs : undefined;
  const box = (id: string, on: boolean, off = false): string =>
    `<input type="checkbox" id="${id}"${on ? " checked" : ""}${off ? " disabled" : ""} />`;
  return `<section class="fgroup"><h2>Table rules</h2><div class="rules">
    <label class="rule">${words("Tournament-legal decks", "No banned cards, and no half decks.")}${box("ng-legaldecks", r.legalDecks)}</label>
    <label class="rule">${words("Tournament rules", r.tournament ? SCORING_ON : SCORING)}<select id="ng-tournament">${TIME_LIMITS.map(
      (t, i) => `<option value="${i}"${t.ms === limit ? " selected" : ""}>${esc(t.label)}</option>`,
    ).join("")}</select></label>
    <label class="rule">${words("Any card table", `${ANY_CARD} Bots hold built cards only.`)}${box("ng-handplay", r.handPlay)}</label>
    ${
      r.online
        ? `<label class="rule"${r.tournament ? ` title="Not under tournament rules: a bot's advice is outside help."` : ""}>${words(
            "Allow hints",
            r.tournament ? `${HINT} Off under tournament rules.` : HINT,
          )}${box("ng-hints", r.hints, r.tournament !== null)}</label>
    <label class="rule">${words("If a player's connection drops", "Wait this long, then vote on giving their seat to a bot.")}<select id="ng-dropwait">${DROP_WAIT_CHOICES.map(
      (ms) => `<option value="${ms}"${ms === r.dropWaitMs ? " selected" : ""}>${esc(waitWords(ms))}</option>`,
    ).join("")}</select></label>`
        : ""
    }
  </div></section>`;
}

/** What the host has switched on, in the host's order, so nobody sits down
 *  to a tournament or an Any card table by surprise. */
export function guestRulesMarkup(
  lobby: Pick<LobbyState, "legalDecks" | "tournament" | "handPlay" | "hints">,
): string {
  const on: string[] = [];
  if (lobby.legalDecks) on.push(words("Tournament-legal decks", "No banned cards, and no half decks."));
  if (lobby.tournament) {
    const ms = lobby.tournament.timeLimitMs;
    const limit = ms === null ? "" : `, ${TIME_LIMITS.find((t) => t.ms === ms)?.label ?? "a time limit"}`;
    on.push(words(`Tournament rules${limit}`, SCORING_ON));
  }
  if (lobby.handPlay) on.push(words("Any card table", ANY_CARD));
  if (lobby.hints) on.push(words("Hints allowed", HINT));
  if (on.length === 0) return "";
  return `<section class="fgroup"><h2>Table rules, set by the host</h2><div class="rules read">${on
    .map((w) => `<div class="rule">${w}</div>`)
    .join("")}</div></section>`;
}

/** Every set with a ready-made deck on offer, with how many. */
export function deckSets(precons: PreconSummary[]): Array<[string, number]> {
  const sets = new Map<string, number>();
  for (const p of precons) sets.set(p.set, (sets.get(p.set) ?? 0) + 1);
  return [...sets];
}

export function playableMarkup(precons: PreconSummary[]): string {
  const half = precons.filter((p) => p.halfDeck).length;
  return `<details class="cando"><summary>What you can play here</summary>
    <p><b>Ready-made decks:</b> ${deckSets(precons)
      .map(([set, n]) => `${esc(set)} (${n})`)
      .join(", ")}.</p>
    <p>${precons.length - half} are playable as printed, plus ${half} New Blood starters. Every card
      in a starter plays, but a starter is half a deck by design, under p. 14's minimums, so it's
      labelled <i>half deck</i> and isn't a tournament-legal deck.</p>
    <p>The Library's card search shows which cards are built.</p>
  </details>`;
}

// --- Choose a deck -----------------------------------------------------------

export type DeckWindowTab = "mine" | "pre" | "old" | "paste";

/** Why an older deck can't be dealt: the line shown, and every card. */
export function blockedWhy(p: HandPreconSummary): { why: string; detail: string } {
  const reasons = [
    ...p.problems,
    ...(p.blocked.length > 0
      ? [`${p.blocked.length} ${p.blocked.length === 1 ? "card" : "cards"} can't be played by hand yet`]
      : []),
  ];
  const names = p.blocked.slice(0, 3).map((b) => b.name);
  const more = p.blocked.length > 3 ? ` +${p.blocked.length - 3} more` : "";
  return {
    why: `${reasons.join("; ")}${names.length > 0 ? `: ${names.join(", ")}${more}` : ""}`,
    detail: [...p.problems, ...p.blocked.map((b) => `${b.name}: ${b.reason}`)].join("\n"),
  };
}

export interface MineDeck {
  name: string;
  ok: boolean;
  /** Its size, or why it can't be played. */
  line: string;
}

export interface DeckWindow {
  /** Whose seat is being chosen for. */
  who: string;
  tab: DeckWindowTab;
  /** The set filter; "" is all sets. */
  set: string;
  /** The Older tab is showing the decks that can't be dealt yet. */
  notYet: boolean;
  mine: MineDeck[];
  precons: PreconSummary[];
  /** Null hides the tab; "loading" waits for the catalogue. */
  older: HandPreconSummary[] | "loading" | null;
  /** `mine:name`, `pre:set:name` or `old:set:name` for the deck in use. */
  inUse: Set<string>;
  paste: string;
  pasteName: string;
  error: string;
}

/** A ready-made or saved deck as a tile: Choose a deck's and the Library's. */
export function tile(o: {
  name: string;
  size: string;
  style?: string;
  used?: boolean;
  data: string;
  title?: string;
  cls?: string;
}): string {
  return `<button class="dtile${o.used ? " on" : ""}${o.cls ? ` ${o.cls}` : ""}" ${o.data}${o.title ? ` title="${esc(o.title)}"` : ""}>
    <span><b>${esc(o.name)}</b>${o.used ? "<em>In use</em>" : ""}</span><small>${esc(o.size)}</small>${
      o.style ? `<p>${esc(o.style)}</p>` : ""
    }</button>`;
}

const pick = (kind: string, set: string, name: string): string =>
  `data-pick="${kind}" data-set="${esc(set)}" data-name="${esc(name)}"`;

/** One entry in the set list on the left. */
export const setFilter = (data: string, label: string, n: number, on: boolean): string =>
  `<button ${data} aria-pressed="${on}">${esc(label)}<i>${n}</i></button>`;

function mineBody(w: DeckWindow): string {
  if (w.mine.length === 0) {
    return `<div class="dscroll"><p class="dhint first">You haven't saved a deck yet. Paste a list and
      choose <b>Save to my decks</b>, or build one in the Library.</p></div>`;
  }
  return `<div class="dscroll"><div class="dgrid">${w.mine
    .map((d) =>
      d.ok
        ? tile({ name: d.name, size: d.line, used: w.inUse.has(`mine:${d.name}`), data: pick("mine", "", d.name) })
        : `<button class="dtile off" disabled><span><b>${esc(d.name)}</b></span><small>${esc(d.line)}</small></button>`,
    )
    .join("")}</div>
    <p class="dhint">These are the decks you saved in the Library. Decks that can't be played here are gray,
      with the reason.</p></div>`;
}

function preconBody(w: DeckWindow): string {
  const sets = deckSets(w.precons);
  const shown = sets.filter(([s]) => !w.set || s === w.set);
  return `<nav class="dsets">${setFilter(`data-dwset=""`, "All sets", w.precons.length, !w.set)}${sets
    .map(([s, n]) => setFilter(`data-dwset="${esc(s)}"`, s, n, w.set === s))
    .join("")}</nav>
    <div class="dscroll">${shown
      .map(
        ([set]) => `<h3>${esc(set)}</h3><div class="dgrid">${w.precons
          .filter((p) => p.set === set)
          .map((p) => {
            const size = `${p.cryptCount} crypt, ${p.libraryCount} library`;
            return tile({
              name: p.name,
              size: p.halfDeck ? `Half deck · ${size}` : size,
              style: preconStyle(p.name, p.set) ?? "",
              used: w.inUse.has(`pre:${p.set}:${p.name}`),
              data: pick("precon", p.set, p.name),
              title: p.halfDeck ? "Half a deck by design: not legal on its own, p. 14" : "",
            });
          })
          .join("")}</div>`,
      )
      .join("")}</div>`;
}

function olderBody(w: DeckWindow): string {
  if (w.older === null || w.older === "loading") {
    return `<div class="dscroll"><p class="dhint first">Loading the older decks…</p></div>`;
  }
  const ok = w.older.filter((p) => p.dealable);
  const blocked = w.older.filter((p) => !p.dealable);
  const tiles = w.notYet
    ? blocked
        .map((p) => {
          const { why, detail } = blockedWhy(p);
          // A div, so the tooltip with every reason still shows.
          return `<div class="dtile off" aria-disabled="true" title="${esc(detail)}">
            <span><b>${esc(p.name)}</b></span><small>${esc(p.set)}</small><p>${esc(why)}</p></div>`;
        })
        .join("")
    : ok
        .map((p) =>
          tile({
            name: p.name,
            size: `${p.set} · ${p.byHand} played by hand`,
            style: preconStyle(p.name, p.set) ?? "",
            used: w.inUse.has(`old:${p.set}:${p.name}`),
            data: pick("hand", p.set, p.name),
          }),
        )
        .join("");
  return `<nav class="dsets">${setFilter(`data-older="ok"`, "Ready to deal", ok.length, !w.notYet)}${setFilter(
    `data-older="no"`,
    "Not yet",
    blocked.length,
    w.notYet,
  )}</nav>
    <div class="dscroll"><p class="dhint first">Older ready-made decks that aren't fully built. You play their
      unbuilt cards by hand. Bots can't use them.</p>
      <div class="dgrid">${tiles || `<p class="dhint first">None yet.</p>`}</div></div>`;
}

function pasteBody(w: DeckWindow): string {
  // The newline after <textarea> is the one the parser drops, so a pasted
  // list that starts with a blank line comes back as it was.
  return `<div class="dscroll paste">
    <label class="field"><span>Deck list</span>
      <textarea id="dw-paste" placeholder="2x Blood Doll&#10;…">
${esc(w.paste)}</textarea>
      <small>Paste a text export from VDB, Amaranth, ARDB, JOL, Lackey, or the TWD archive. Cards it
        doesn't know are listed, never dropped.</small></label>
    <div class="pasterow">
      <label class="field"><span>Save it as (optional)</span>
        <input type="text" id="dw-name" maxlength="${MAX_DECK_NAME}" value="${esc(w.pasteName)}"
               placeholder="My Malkavian deck" /></label>
      <button id="dw-save">Save to my decks</button>
      <button id="dw-use" class="primary">Use this list</button>
    </div>
  </div>`;
}

export function deckWindowMarkup(w: DeckWindow): string {
  const tabs: Array<[DeckWindowTab, string]> = [
    ["mine", `Your decks (${w.mine.length})`],
    ["pre", `Ready-made decks (${w.precons.length})`],
    ...(w.older === null ? [] : [["old", "Older decks"] as [DeckWindowTab, string]]),
    ["paste", "Paste a list"],
  ];
  const body = { mine: mineBody, pre: preconBody, old: olderBody, paste: pasteBody }[w.tab](w);
  return `<div class="scrim" id="deck-scrim"></div>
    <div class="modal deckmodal"><div class="modalcard dwin" role="dialog" aria-label="Choose a deck">
      <header><h2>Choose a deck</h2><span class="dfor">for ${esc(w.who)}</span>
        <div class="dwtabs" role="tablist">${tabs
          .map(
            ([k, t]) =>
              `<button class="dwtab${w.tab === k ? " on" : ""}" role="tab" aria-selected="${w.tab === k}" data-dwtab="${k}">${t}</button>`,
          )
          .join("")}</div>
        <button class="deckclose">Close</button></header>
      ${w.error ? `<p class="dwerr" role="alert">${esc(w.error)}</p>` : ""}
      <div class="dbody">${body}</div>
      ${w.tab === "paste" ? "" : "<footer>Click a deck to use it.</footer>"}
    </div></div>`;
}

// --- Join a game -------------------------------------------------------------

export function joinBar(code: string, watch: boolean, busy: boolean): BarText & { go: string; off: boolean } {
  const v = code.trim().toUpperCase();
  const go = watch ? "Watch the game" : "Join the table";
  if (busy) {
    return { who: "Connecting", q: `Looking for table ${v}…`, why: "This can take a few seconds.", yours: false, go, off: true };
  }
  if (!v) {
    return { who: "Your next step", q: "Enter the room code", why: "Type or paste the code the host gave you.", yours: true, go, off: true };
  }
  return {
    who: "Ready",
    q: `${watch ? "Watch" : "Join"} table ${v}`,
    why: watch ? "You can talk in the chat, but you don't play." : "You'll see who's there, and then choose your deck.",
    yours: false,
    go,
    off: false,
  };
}

/** The code box, and Play or Watch. `drawJoin` fills the bar in. */
export function joinBody(code: string, watch: boolean, error: string): string {
  const way = (value: "play" | "watch", title: string, detail: string): string =>
    `<button class="mtile" data-way="${value}" aria-pressed="${(value === "watch") === watch}"><b>${title}</b><small>${detail}</small></button>`;
  return `<main class="fbody"><div class="join">
    ${error ? noticeMarkup(capital(error)) : ""}
    <section class="fpanel"><h2>Room code</h2>
      <input id="joincode" type="text" value="${esc(code)}" placeholder="K7M2QP" maxlength="12"
             aria-label="Room code" autocomplete="off" spellcheck="false" />
      <p>The host sends you this code, or a link that fills it in. There's no list of public rooms.</p></section>
    <section class="fgroup"><h2>How you'll join</h2><div class="ways">
      ${way("play", "Play", "Take an open seat. You choose your deck next.")}
      ${way("watch", "Watch", "Take no seat. Every hand stays face down to you.")}
    </div></section>
  </div></main>
  <div class="fbar" id="join-bar"><div class="decision askbar">
    <div class="ask"><div class="eyebrow"><span class="who"></span></div><div class="q"></div><div class="why"></div></div>
    <div class="picks grid"></div>
    <div class="pass"><button id="dojoin" class="opt go" disabled></button></div>
  </div></div>`;
}
