/**
 * Settings, Load a game, Leaderboard, and How to Play, outside a game. Markup
 * and bottom bars only, with no DOM, so the tests can call all of it.
 * `shell.ts` gathers the data and wires the buttons.
 *
 * The table's Settings and How to Play dialogs lay the same things out their
 * own way (looks.ts, keybinds.ts, render.ts), and share their words.
 */

import { PLAYSTYLES_LIST, PLAYSTYLE_DEFAULT_NOTE, PLAYSTYLE_LABELS, PLAYSTYLE_NOTES } from "../ai/playstyles.ts";
import {
  JUDGE_INTRO,
  JUDGE_LOADING,
  JUDGE_PLACEHOLDER,
  judgeAnswer,
  moreCards,
  type JudgeData,
} from "./judge.ts";
import { KEY_LABELS, MISCLICK_NOTE, keyButton, type KeyAction } from "./keybinds.ts";
import { barMarkup, capital } from "./lobbyview.ts";
import { COLOR_HELP, LOOKS, colorRows, fontNote, fontOptions, lookTiles, resetAllButton, type LookSettings } from "./looks.ts";
import {
  deckRows,
  rateText,
  sortRows,
  totals,
  unfinishedLine,
  type DeckSort,
  type DeckSortKey,
  type PlayStats,
} from "./playstats.ts";
import { MAX_NAME_LENGTH } from "./profile.ts";
import { playedOn, type GameResult, type Standing } from "./results.ts";
import { CREDITS, RULES_INTRO, RULE_SECTIONS, highlight, searchRules, type RuleSection } from "./rules.ts";
import type { SaveSlot } from "./savedgames.ts";
import { ago, esc, seatsText, turnText } from "./saverows.ts";
import {
  AUTOSAVE_CHOICES,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  MAX_BOT_NAMES,
  PLAYSTYLE_DEFAULT,
} from "./settings.ts";

export type SettingsTab = "profile" | "look" | "bots" | "controls";
export const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "profile", label: "Profile" },
  { id: "look", label: "Look" },
  { id: "bots", label: "Bots" },
  { id: "controls", label: "Controls" },
];

/**
 * The Load a game screen's tabs (owner request, 2026-12-06): everything that
 * brings a game or a whole browser back is in one place.
 */
export type LoadTab = "saves" | "backup";
export const LOAD_TABS: Array<{ id: LoadTab; label: string }> = [
  { id: "saves", label: "Saved games" },
  { id: "backup", label: "Backup" },
];

const HELP_TABS = [
  { id: "rules", label: "Rules" },
  { id: "judge", label: "Rulings" },
];

// --- the parts every screen uses ------------------------------------------------

function head(
  title: string,
  backId: string,
  back = "Main menu",
  tabs: Array<{ id: string; label: string }> = [],
  attr = "",
  on = "",
): string {
  const strip = tabs.length
    ? `<div class="dbtabs" role="tablist">${tabs
        .map(
          (t) =>
            `<button class="dbtab${t.id === on ? " on" : ""}" role="tab" aria-selected="${t.id === on}" ${attr}="${t.id}">${t.label}</button>`,
        )
        .join("")}</div>`
    : "";
  return `<header class="top fhead"><button id="${backId}">‹ ${back}</button><h1>${title}</h1>${strip}<span class="grow"></span></header>`;
}

const problemBox = (problem: string): string =>
  problem ? `<div class="notice err4" role="alert"><b>${esc(capital(problem))}</b></div>` : "";

/** A switch with its explanation. `title` and `detail` are markup. */
const switchRow = (id: string, title: string, detail: string, on: boolean): string =>
  `<label class="rule"><span><b>${title}</b><small>${detail}</small></span><input type="checkbox" id="${id}" ${on ? "checked" : ""} /></label>`;

/** A status box. `title`, `detail`, and `buttons` are markup. */
const status = (kind: "" | "fine" | "warn" | "bad", title: string, detail: string, buttons = ""): string =>
  `<div class="chk${kind ? ` ${kind}` : ""}"><b>${title}</b><p>${detail}</p>${buttons ? `<div class="chkb">${buttons}</div>` : ""}</div>`;

const cell = (id: string, title: string, detail: string, cls = ""): string =>
  `<button id="${id}" class="cell${cls}"><span>${title}</span><small>${detail}</small></button>`;

const go = (id: string, label: string): string => `<button id="${id}" class="opt go">${label}</button>`;

// --- Settings ---------------------------------------------------------------------

const settingsHead = (on: SettingsTab): string =>
  head("Settings", "pback", "Main menu", SETTINGS_TABS, "data-stab", on);

/** `cardDatabase()`'s answer (localcards.ts). */
export type CardSource =
  | { kind: "krcg" }
  | { kind: "local"; folder: string; images: number }
  | { kind: "reconnect"; folder: string };

export interface ProfileView {
  name: string;
  avatar: string | null;
  color: string;
  /** Why the last Save, picture, or folder didn't work, or "". */
  problem: string;
  cards: CardSource;
  /** The play stats, and how the deck table shows them. */
  play: { stats: PlayStats; sort: DeckSort; all: boolean };
}

function cardPanel(db: CardSource): string {
  const now =
    db.kind === "local"
      ? status(
          "fine",
          `Using the folder ${esc(db.folder)}`,
          `${db.images.toLocaleString("en-US")} card image${db.images === 1 ? "" : "s"}. A card it does not have still comes from krcg.org.`,
        )
      : db.kind === "reconnect"
        ? status(
            "warn",
            "Your folder needs your OK again",
            `This browser won't read <b>${esc(db.folder)}</b> until you allow it. Until then, images come from krcg.org.`,
            `<button id="carddb-reconnect" class="opt4">Reconnect folder</button>`,
          )
        : status("fine", "Using static.krcg.org", "The official VEKN card scans.");
  return `<section class="fpanel"><h2>Card Database</h2>
    ${now}
    <div class="btns4"><button id="carddb-pick">${db.kind === "local" ? "Choose another folder…" : "Use a local folder…"}</button>${
      db.kind === "krcg" ? "" : `<button id="carddb-krcg">Use krcg.org</button>`
    }</div>
    <p class="t4">The folder is matched by file name, the way KRCG names its scans (<code>44magnum.jpg</code>). Subfolders are searched too, and .png or .webp work as well. Card text and rules are part of the game itself and do not change. Nothing is uploaded: the images stay on this computer.</p></section>`;
}

/** A thing that moved keeps a way there, or it looks deleted. */
const moved = (id: string, what: string, where: string): string =>
  `<div><p><b>${what}</b><small>${where}</small></p><button id="${id}">Open it</button></div>`;

/** How many decks the play stats list before "Show all". */
const FEW_DECKS = 6;

const DECK_COLUMNS: Array<[DeckSortKey, string]> = [
  ["deck", "Deck"],
  ["games", "Games"],
  ["wins", "Wins"],
  ["losses", "Losses"],
  ["draws", "Draws"],
  ["rate", "Win rate"],
];

/** Settings → Profile's right side (docs/play-stats-design.md §1). */
export function playStatsPanel(v: ProfileView["play"]): string {
  const all = totals(v.stats);
  const left = unfinishedLine(all.unfinished, all.games > 0);
  const unfinished = left ? `<p class="t4"><b>${left.lead}</b> ${left.text}</p>` : "";
  const panel = (body: string): string =>
    `<section class="fpanel ps4"><h2>Your play stats</h2>${body}
        <p class="t4 line4">Every game you finish on this device counts, with bots or people. The tutorial doesn't.</p></section>`;
  if (all.games === 0) {
    return panel(
      `<div class="psnone"><b>No finished games yet</b><p>Your results and each deck's record show here after you finish a game.</p>${unfinished}</div>`,
    );
  }
  const tile = (n: number | string, label: string): string => `<div><b>${n}</b><span>${label}</span></div>`;
  const heads = DECK_COLUMNS.map(([key, label]) => {
    const on = key === v.sort.key;
    const mark = on ? `<span aria-hidden="true">${v.sort.down ? "▾" : "▴"}</span>` : "";
    const order = on ? (v.sort.down ? "descending" : "ascending") : "none";
    // The mark is on the inside, so the words stay lined up with the numbers.
    const text = key === "deck" ? `${label} ${mark}` : `${mark} ${label}`;
    return `<th scope="col" aria-sort="${order}"><button type="button" id="ps-by-${key}" class="linkish" data-decksort="${key}">${text.trim()}</button></th>`;
  }).join("");
  const rows = sortRows(deckRows(v.stats), v.sort);
  const shown = (v.all ? rows : rows.slice(0, FEW_DECKS))
    .map(
      (r) =>
        `<tr><th scope="row">${esc(r.deck)}</th><td>${r.games}</td><td>${r.wins}</td><td>${r.losses}</td><td>${r.draws}</td><td>${rateText(r)}</td></tr>`,
    )
    .join("");
  const more =
    rows.length > FEW_DECKS
      ? `<div class="btns4"><button type="button" id="ps-all" aria-expanded="${v.all}">${
          v.all ? `Show ${FEW_DECKS} decks` : `Show all ${rows.length} decks`
        }</button></div>`
      : "";
  return panel(`<div class="pstiles">${tile(all.games, "Games")}${tile(all.wins, "Wins")}${tile(all.losses, "Losses")}${tile(all.draws, "Draws")}${tile(rateText(all), "Win rate")}</div>
        ${unfinished}
        <h3>Your decks</h3>
        <table><thead><tr>${heads}</tr></thead><tbody>${shown}</tbody></table>${more}`);
}

export function profileScreenMarkup(v: ProfileView): string {
  const face = v.avatar ? `<img src="${esc(v.avatar)}" alt="" />` : esc((v.name.trim()[0] ?? "?").toUpperCase());
  return `${settingsHead("profile")}
    <main class="fbody"><div class="two4 prof4">${problemBox(v.problem)}
      <section class="fpanel"><h2>Your profile</h2>
        <label class="field"><span>Name</span><input id="pname" type="text" maxlength="${MAX_NAME_LENGTH}" value="${esc(v.name)}" placeholder="Methuselah" />
          <small>How other players see you at a table. It needs to be unique in a room, not in the world.</small></label>
        <div class="field"><span>Picture (optional)</span><span class="pickrow"><span class="avatar myface">${face}</span><button id="ppick">Choose a picture…</button><input id="pavatar" type="file" accept="image/*" hidden /></span>
          <small>Pictures are shrunk to 128 × 128 before they are stored.</small></div>
        <label class="field"><span>Chat name color</span><span class="pickrow"><input id="pcolor" type="color" value="${esc(v.color)}" /><small>The color your name is written in when you talk at a table.</small></span></label>
        <p class="t4 line4">Your profile lives <b>in this browser only</b>. There is no account and no server.</p></section>
      ${playStatsPanel(v.play)}
      <div class="stack4">${cardPanel(v.cards)}
        <section class="fpanel moved4"><h2>Looking for something else?</h2>
          ${moved("p-decks", "Saved decks and the deck importer", "In the Library")}
          ${moved("p-load", "Saved games and backups", "In Load a game")}</section></div>
    </div></main>
    ${barMarkup(
      { who: "Settings", q: "Your profile", why: "Save keeps your changes and goes back to the main menu.", yours: false },
      cell("pclear", "Delete profile", "Your play stats go too. Decks and saves stay", " del"),
      go("psave", "Save"),
    )}`;
}

/** Asked before a profile is deleted. `clearProfile` and `clearPlayStats` remove these and nothing else. */
export const DELETE_PROFILE_ASK = {
  title: "Delete your profile?",
  body:
    "This deletes your name, picture, chat name color, and play stats from this browser. " +
    "Your saved decks, saved games, leaderboard, settings, and card folder stay.\n\nThis cannot be undone.",
  ok: "Delete",
  danger: true,
};

export function lookScreenMarkup(s: LookSettings): string {
  const label = LOOKS.find((l) => l.id === s.look)!.label;
  return `${settingsHead("look")}
    <main class="fbody"><div class="two4 lookpane">
      <section class="fpanel"><h2>Look</h2>
        <div class="looktiles" role="radiogroup" aria-label="Look">${lookTiles(s)}</div>
        <label class="field font4"><span>Title font</span><select data-lookfont>${fontOptions(s)}</select><small>${fontNote(s.look)}</small></label></section>
      <section class="fpanel"><div class="lhd"><h2>Colors for ${label}</h2><span></span>${resetAllButton(s)}</div>
        ${colorRows(s)}
        <p class="t4 line4">${COLOR_HELP}</p></section>
    </div></main>`;
}

export interface BotsView {
  /** One entry for each bot seat; a missing one is the default. */
  names: string[];
  styles: string[];
  levels: string[];
  explain: boolean;
  problem: string;
}

const option = (value: string, label: string, selected: boolean): string =>
  `<option value="${value}"${selected ? " selected" : ""}>${label}</option>`;

function botRow(i: number, v: BotsView): string {
  const style = v.styles[i - 1] ?? PLAYSTYLE_DEFAULT;
  const level = v.levels[i - 1] ?? "normal";
  // "Default" is a stored value, not a style: whatever this seat's deck is set to.
  const styles =
    option(PLAYSTYLE_DEFAULT, "Default", style === PLAYSTYLE_DEFAULT) +
    PLAYSTYLES_LIST.map((p) => option(p, PLAYSTYLE_LABELS[p], style === p)).join("");
  const levels = DIFFICULTIES.map((d) => option(d, DIFFICULTY_LABELS[d], level === d)).join("");
  return `<div class="br4"><span>Bot ${i}</span>
    <input type="text" id="bot-name-${i}" class="botname" data-bot="${i}" maxlength="${MAX_NAME_LENGTH}" aria-label="Bot ${i} name" value="${esc(v.names[i - 1] ?? "")}" placeholder="Bot ${i}" />
    <select class="botstyle" id="bot-style-${i}" data-bot="${i}" aria-label="Bot ${i} playstyle">${styles}</select>
    <select class="botdifficulty" id="bot-level-${i}" data-bot="${i}" aria-label="Bot ${i} difficulty">${levels}</select></div>`;
}

/** Settings → Bots: whether bots post their reasons in the game log
 *  (docs/meialua-ideas-design.md §7.1). */
export const explainBotsSwitch = (on: boolean): string =>
  switchRow(
    "explain-bots",
    "Bots explain some moves",
    "Adds a line to the game log when a bot has a clear reason for a bleed, a block or a vote. A line only says what everyone can see on the table. Takes effect from the next game you start or load. In a shared game, the host's setting decides.",
    on,
  );

/** What each choice in the Playstyle dropdown does, in the dropdown's order. */
function playstyleNotes(): string {
  const item = (name: string, note: string): string => `<dt>${name}</dt><dd>${esc(note)}</dd>`;
  return `<dl>${item("Default", PLAYSTYLE_DEFAULT_NOTE)}${PLAYSTYLES_LIST.map((p) => item(PLAYSTYLE_LABELS[p], PLAYSTYLE_NOTES[p])).join("")}</dl>`;
}

export function botsScreenMarkup(v: BotsView): string {
  const rows = Array.from({ length: MAX_BOT_NAMES }, (_, i) => botRow(i + 1, v)).join("");
  return `${settingsHead("bots")}
    <main class="fbody lib withside"><div class="lscroll">${problemBox(v.problem)}
      <div class="lhd"><h2>Default bot names</h2><span>What a new table calls its bot seats. You can still rename any seat in the lobby before a game starts.</span></div>
      <div class="bots4"><div class="bh4"><span></span><span>Name</span><span>Playstyle</span><span>Difficulty</span></div>${rows}</div>
      <div class="lhd log4"><h2>In the game log</h2><span></span></div>
      ${explainBotsSwitch(v.explain)}</div>
      <aside class="lside notes4"><h2>Names</h2>
        <p>Leave one blank and that seat is called "Bot 1", "Bot 2" and so on.</p>
        <p>A bot's name fixes its luck: the AI is seeded from it, so "Bea" makes the same choices in the same spots every game, and renaming a bot shuffles which way its close calls fall. Leaderboard standings are kept per name too.</p>
        <h2>Playstyle</h2><p>Decides how a bot <em>plays</em>.</p>
        ${playstyleNotes()}
        <h2>Difficulty</h2><p>Separate from the playstyle. <b>Hard</b> looks one move ahead before it decides. It never sees hidden cards.</p>
        <p>In a hosted game, the host's settings here decide. A bot that takes over for a player who leaves always plays Normal.</p></aside></main>
    ${barMarkup(
      { who: "Settings", q: "Your bots", why: "Save names keeps the names, playstyles, and difficulties.", yours: false },
      cell("botnames-reset", `Reset to Bot 1…${MAX_BOT_NAMES}`, "Clears all three columns"),
      go("botnames-save", "Save names"),
    )}`;
}

/** Each group of keys is one column, and a column may hold two (owner, 2026-12-27). */
export const KEY_COLUMNS: Array<Array<{ title: string; actions: KeyAction[] }>> = [
  [
    {
      title: "Answering a decision",
      actions: [
        "primary",
        "option1",
        "option2",
        "option3",
        "option4",
        "option5",
        "option6",
        "option7",
        "option8",
        "option9",
      ],
    },
  ],
  [
    { title: "Table buttons", actions: ["undo", "undoAction", "save", "load", "moderation", "settings", "help"] },
    { title: "Windows and events", actions: ["stageWindow", "continueEvents"] },
  ],
];

export function controlsScreenMarkup(
  binds: Record<KeyAction, string>,
  capturing: KeyAction | null,
  misclickGuard: boolean,
): string {
  const row = (a: KeyAction): string =>
    `<label class="key4"><span>${KEY_LABELS[a]}</span>${keyButton(a, binds, capturing)}</label>`;
  const columns = KEY_COLUMNS.map(
    (groups) =>
      `<div class="kcol">${groups
        .map((g) => `<h3>${g.title}</h3><div class="keys4">${g.actions.map(row).join("")}</div>`)
        .join("")}</div>`,
  ).join("");
  const space = esc(binds.primary || "—");
  return `${settingsHead("controls")}
    <main class="fbody lib withside"><div class="lscroll">
      <div class="lhd"><h2>Keyboard shortcuts</h2><span>Click a key to change it, then press the new one.</span><button id="keybinds-reset">Reset to defaults</button></div>
      <div class="kcols">${columns}</div></div>
      <aside class="lside notes4"><h2>Changing a key</h2><p><b>Esc</b> cancels. <b>Backspace</b> leaves the action unbound.</p>
        <p>Shortcuts are ignored while you are typing in a box.</p>
        <h2>The ${space} key</h2><p><b>${space}</b> answers the only option on the action bar, or Pass, or a hand strike. When there are several choices, such as in a vote, each option shows its number.</p>
        ${switchRow("misclick-guard", "Misclick guard", MISCLICK_NOTE, misclickGuard)}</aside></main>`;
}

// --- Load a game --------------------------------------------------------------------

const loadHead = (on: LoadTab): string => head("Load a game", "lg-back", "Main menu", LOAD_TABS, "data-ltab", on);

function saveRow(s: SaveSlot, now: number): string {
  const id = `data-save="${esc(s.id)}"`;
  return `<div class="lrow sv4${s.auto ? " auto" : ""}">
    <div class="svt"><b>${esc(s.name)}</b><small>${esc(capital(turnText(s.turn)))} · ${esc(seatsText(s.seats))}</small></div>
    <span class="when4">${esc(ago(s.savedAt, now))}</span>
    <div class="lact"><button class="saveload ${s.auto ? "primary" : "opt4"}" ${id}>Load</button>${
      s.auto ? `<button class="savekeep" ${id}>Keep</button>` : `<button class="saverename" ${id}>Rename</button>`
    }<button class="savedelete danger" ${id}>Delete</button></div></div>`;
}

export function savedGamesMarkup(saves: SaveSlot[], problem: string, now = Date.now()): string {
  const rows = (list: SaveSlot[]): string => `<div class="lrows">${list.map((s) => saveRow(s, now)).join("")}</div>`;
  const auto = saves.filter((s) => s.auto);
  const own = saves.filter((s) => !s.auto);
  const list =
    saves.length === 0
      ? `<div class="lempty"><h2>No saved games yet</h2><p>One will appear here once you have played a turn. Saves are kept in this browser.</p></div>`
      : (auto.length
          ? `<div class="lhd"><h2>Last game</h2><span>Kept for you automatically at the top of every turn. Press <b>Keep</b> to hold on to a position before the next turn overwrites it.</span></div>${rows(auto)}`
          : "") +
        (own.length
          ? `<div class="lhd${auto.length ? " log4" : ""}"><h2>Your saves</h2><span>Saved in this browser.</span></div>${rows(own)}`
          : "");
  return `${loadHead("saves")}
    <main class="fbody lib withside"><div class="lscroll">${problemBox(problem)}${list}</div>
      <aside class="lside notes4 file4"><h2>From a file</h2>
        <button id="save-file">Load from file…</button><p>Play on from a saved game or a report.</p>
        <button id="report-file" title="step through a report or a saved game; nobody plays">Open a report…</button><p>Step through a report or a saved game. Nobody plays.</p>
        <h2>Sending a save</h2><p>A save holds the whole game, with every deck and every decision, so it can be handed over with a bug report and replayed exactly.</p></aside></main>`;
}

export interface BackupView {
  /** False where the browser can't keep a file up to date by itself. */
  canAutosave: boolean;
  /** The autosave file's name, or null when none is chosen. */
  file: string | null;
  granted: boolean;
  /** This browser's data was cleared while the game was open. */
  lost: boolean;
  minutes: number;
  /** When the file was last written this visit, as an ISO date. */
  lastSaved: string | null;
  problem: string;
}

function autosavePanel(v: BackupView, now: number): string {
  if (!v.canAutosave) {
    return status(
      "",
      "Not available in this browser",
      "This browser cannot keep a file up to date by itself. It needs Chrome, Edge or Opera. Download a backup from time to time instead.",
    );
  }
  const file = v.file === null ? "" : `<b>${esc(v.file)}</b>`;
  const last = v.lastSaved ? ` Last written ${esc(ago(v.lastSaved, now))}.` : "";
  const every = (AUTOSAVE_CHOICES.find((c) => c.minutes === v.minutes)?.label ?? "").toLowerCase();
  const paused = v.file !== null && !v.lost && !v.granted;
  const state =
    v.file === null
      ? status("", "Autosave is off", "No file chosen.")
      : v.lost
        ? status("bad", "Autosave has stopped", `This browser's data was cleared while the game was open.${last}`)
        : paused
          ? status(
              "warn",
              "Autosave is paused",
              `The browser needs your OK to write to ${file}.${last}`,
              `<button id="bk-resume" class="primary">Resume autosave</button>`,
            )
          : v.minutes === 0
            ? status("", "Autosave is off", `${file} is written only when you press Save now.${last}`)
            : status("fine", "Autosave is on", `Saving to ${file} ${esc(every)}.${last}`);
  const writing = v.file !== null && v.granted && !v.lost;
  return `<p class="t4 first">Autosave keeps one backup file up to date by itself. It writes only when something has changed.</p>
    ${state}
    <label class="field"><span>How often</span><select id="bk-interval">${AUTOSAVE_CHOICES.map((c) =>
      option(String(c.minutes), esc(c.label), c.minutes === v.minutes),
    ).join("")}</select></label>
    <div class="btns4"><button id="bk-choose"${v.file === null ? ` class="primary"` : ""}>${v.file === null ? "Choose a file…" : "Use a different file…"}</button>${
      writing ? `<button id="bk-now">Save now</button>` : ""
    }${v.file === null ? "" : `<button id="bk-forget">Stop using this file</button>`}</div>`;
}

export function backupScreenMarkup(v: BackupView, now = Date.now()): string {
  return `${loadHead("backup")}
    <main class="fbody"><div class="two4">${problemBox(v.problem)}
      <section class="fpanel"><h2>Back up everything</h2>
        <p class="t4 first">Your profile, saved decks, saved games, results and settings live <b>in this browser only</b>. Clearing its cache and cookies deletes them. A backup file keeps a copy outside the browser that you can load back in, here or on another computer.</p>
        <div class="big4"><button id="bk-download"><b>Download a backup</b><small>One file with everything in it</small></button><button id="bk-load"><b>Load a backup…</b><small>Replaces what is in this browser now. It asks first.</small></button></div>
        <p class="t4 line4">Not in a backup: the card-image folder (choose it again after loading one) and which file autosave writes to.</p></section>
      <section class="fpanel"><h2>Autosave</h2>${autosavePanel(v, now)}</section>
    </div></main>`;
}

// --- Leaderboard ------------------------------------------------------------------

const bot = (is: boolean): string => (is ? ` <i>bot</i>` : "");

/** Seats are listed by VP, not by seat: the result is what's being read. */
function gameCard(r: GameResult): string {
  const seats = [...r.seats].sort((a, b) => b.victoryPoints - a.victoryPoints || a.name.localeCompare(b.name));
  const rows = seats
    .map(
      (s) =>
        `<tr class="${s.name === r.winner ? "won" : ""}"><td class="gname">${esc(s.name)}${bot(s.bot)}${
          s.name === r.you ? ` <i>(you)</i>` : ""
        }</td><td class="gdeck">${s.deck ? esc(s.deck) : `<i>deck not recorded</i>`}</td><td class="gout">${
          s.ousted ? "ousted" : ""
        }</td><td class="gvp">${s.victoryPoints} VP</td></tr>`,
    )
    .join("");
  return `<section class="game4"><header><b>${r.winner ? `${esc(r.winner)} won` : "A draw"}</b><span>${esc(playedOn(r.played))}</span></header><table><tbody>${rows}</tbody></table></section>`;
}

export function leaderboardMarkup(results: GameResult[], table: Standing[]): string {
  const top = head("Leaderboard", "lb-back");
  if (table.length === 0) {
    return `${top}<main class="fbody lib"><div class="lscroll"><div class="lempty"><h2>No finished games yet</h2><p>A game counts when it ends: the last Methuselah standing, or the turn cap. Only games finished on this device are listed, because there is no server to share them with.</p></div></div></main>`;
  }
  const rows = table
    .map(
      (r) =>
        `<tr class="${r.bot ? "isbot" : ""}"><td>${esc(r.name)}${bot(r.bot)}</td><td>${r.games}</td><td>${r.wins}</td><td>${r.victoryPoints}</td></tr>`,
    )
    .join("");
  return `${top}
    <main class="fbody lib board4"><aside class="lside st4"><h2>Standings</h2>
      <table><thead><tr><th>Player</th><th>Games</th><th>Wins</th><th>VP</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="t4">Games finished on <b>this device</b>. There is no server to share them with, which is the same reason your profile is local.</p></aside>
      <div class="lscroll"><div class="lhd"><h2>Games played</h2><span>${results.length} game${results.length === 1 ? "" : "s"} recorded, newest first.</span>${
        results.length ? `<button id="lb-clear" class="danger">Clear history</button>` : ""
      }</div><div class="games4">${results.map(gameCard).join("")}</div></div></main>`;
}

// --- How to Play ------------------------------------------------------------------

export interface HelpView {
  tab: "rules" | "judge";
  /** Where the back button goes, by name. */
  back: "Main menu" | "Library";
  search: string;
  /** The section being read, when not searching. */
  section: string;
  judge: { query: string; data: JudgeData | null; canGoBack: boolean };
}

const credits = `<footer class="cred4">${CREDITS}</footer>`;
const pagesOf = (s: RuleSection): string => s.pages.replace("—", "");

function rulesTab(search: string, section: string): string {
  const query = search.trim();
  const searching = query !== "";
  const matches = searchRules(query);
  const chosen = RULE_SECTIONS.find((s) => s.id === section) ?? RULE_SECTIONS[0]!;
  const article = (s: RuleSection): string =>
    `<article class="rule4" data-rule="${esc(s.id)}"><header><h2>${esc(s.title)}</h2>${
      pagesOf(s) ? `<span>${esc(pagesOf(s))}</span>` : ""
    }</header><div class="rulebody">${searching ? highlight(s.body, query) : s.body}</div></article>`;
  const list = matches
    .map(
      (s) =>
        `<button data-rulenav="${esc(s.id)}" aria-pressed="${!searching && s.id === chosen.id}"><span>${esc(s.title)}</span><i>${esc(pagesOf(s))}</i></button>`,
    )
    .join("");
  const count = !searching
    ? ""
    : `<p class="t4">${
        matches.length
          ? `${matches.length} of ${RULE_SECTIONS.length} sections match <b>${esc(query)}</b>.`
          : `Nothing matches <b>${esc(query)}</b>.`
      }</p>`;
  const read = !searching
    ? article(chosen)
    : matches.length
      ? matches.map(article).join("")
      : `<div class="lempty"><h2>Nothing matches ${esc(query)}</h2><p>Try one word from the rules, such as block, torpor, or bleed.</p></div>`;
  return `<main class="fbody lib help4"><nav class="nav4"><input id="help-search" class="find4" type="search" placeholder="Search the rules, e.g. torpor" value="${esc(search)}" />
      ${count}<div class="dsets">${list}</div></nav>
    <div class="lscroll"><p class="sum4">${RULES_INTRO}</p>${read}${credits}</div></main>`;
}

function judgeTab(j: HelpView["judge"]): string {
  const a = judgeAnswer(j.query, j.data);
  const answer =
    a.kind === "cards"
      ? `<div class="ans4">${a.articles.join("")}</div>${a.more > 0 ? `<p class="sum4 more4">${moreCards(a.more)}</p>` : ""}`
      : a.kind === "none"
        ? `<div class="lempty"><h2>No card name found</h2><p>Nothing in <b>${esc(j.query.trim())}</b> is the name of a card. Type a card's name as it is printed.</p></div>`
        : a.kind === "loading"
          ? `<p class="sum4" role="status">${JUDGE_LOADING}</p>`
          : `<div class="lempty"></div>`;
  return `<main class="fbody lib ask4"><div class="lscroll">
    <div class="q4">${j.canGoBack ? `<button type="button" id="judge-back">‹ Back</button>` : ""}<input id="judge-search" class="find4" type="search" placeholder="${JUDGE_PLACEHOLDER}" value="${esc(j.query)}" /></div>
    <p class="sum4">${JUDGE_INTRO}</p>
    ${answer}${credits}</div></main>`;
}

export function helpScreenMarkup(v: HelpView): string {
  return `${head("How to Play", "help-back", v.back, HELP_TABS, "data-helptab", v.tab)}
    ${v.tab === "judge" ? judgeTab(v.judge) : rulesTab(v.search, v.section)}`;
}
