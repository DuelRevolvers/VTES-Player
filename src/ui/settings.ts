/**
 * Client-side preferences (docs/debug-ui-design.md §7).
 *
 * These are NOT game state. Nothing here goes in the command log, nothing
 * here changes what is legal, and a save file carries none of it: two
 * players with different settings play the identical game. That separation
 * is what lets auto-pass live outside the engine entirely.
 *
 * Persisted in localStorage so a preference survives a reload — every read
 * and write is guarded, because a private window or blocked site data
 * throws on access and a missing preference is never an error.
 */

import { isPlaystyle, type Playstyle } from "../ai/playstyles.ts";
import { cleanKeybinds, DEFAULT_KEYBINDS, type KeyAction } from "./keybinds.ts";
import { isColorId, isFontId, isHex, isLook, LOOKS, OWN_FONT, type LookSettings } from "./looks.ts";
import { nameProblem } from "./profile.ts";

const KEY = "vtes-ui-settings";

/** The look, its colors and its title font (`LookSettings`, looks.ts) are
 *  preferences like the rest; one choice serves the menus and the table. */
export interface UiSettings extends LookSettings {
  /** Seat id → answer automatically when Pass is that seat's only option. */
  autoPass: Record<string, boolean>;
  /** Seat id → "don't ask me to block undirected actions", the one standing
   *  auto-pass switch kept across games (docs/meialua-ideas-design.md
   *  §4.4). The other two name minions and cards, whose ids are per game,
   *  so they live in memory with the table. Optional: a blob from before
   *  it existed reads as all off. */
  passUndirected?: Record<string, boolean>;
  /** Seat id → "end my phase when there's nothing to do" (§4.8): on your own
   *  turn, a minion phase whose only option is `end` is ended for you, after
   *  the auto-pass wait. Kept across games, per seat, like `passUndirected`,
   *  and off unless stored `true`. Optional: a blob from before it existed
   *  reads as all off. */
  passEndPhase?: Record<string, boolean>;
  /** Seat id → an AI plays this seat (phase 5). A preference like the
   *  others: it never reaches the command log, so a save replays the same
   *  game whether or not the loading client hands the seat back to an AI. */
  aiSeats: Record<string, boolean>;
  /**
   * How long the table holds after each visible AI move, in milliseconds.
   *
   * An AI answers in well under a millisecond, so without this a whole
   * turn's worth of play lands between two repaints and a human at the
   * table sees only the aftermath. The pause is a preference like the rest
   * — it never reaches the command log, and the same game replays
   * identically at any speed.
   */
  aiDelayMs: number;
  /**
   * How long a PERSON may sit on an off-turn decision before the table
   * passes for them, in milliseconds. 0 is off, and off is the default.
   *
   * The owner's standing rule is that a player is never auto-skipped, and
   * this does not break it: it is a table setting the host turns on, it
   * only ever answers a decision where PASSING IS ALREADY LEGAL, and it
   * never touches a seat on its own turn (docs/pass-timeout-design.md).
   *
   * A CLIENT preference in the same sense as `autoPass` — it never reaches
   * the command log, so the same game replays identically with it on or
   * off — but unlike the rest of this file it is the HOST's copy that
   * decides, because the host is the authority that runs the engine.
   */
  passTimeoutMs: number;
  /**
   * Point size for the rules text under a magnified card.
   *
   * A card scan is read at a glance; its TEXT is read word by word, and at
   * the size the panel was first written the owner could not comfortably
   * do that. A preference rather than a fixed bump, because how large is
   * comfortable depends on the screen it is being read on.
   */
  cardTextPx: number;
  /** Debug: reveal every seat's hidden cards. */
  omniscient: boolean;
  /**
   * What a new table calls its bot seats, in order.
   *
   * A PREFERENCE, not a profile field: it is about the tables made on this
   * machine, not about the person, and it does not travel to somebody
   * else's room the way a name and a chat colour do.
   *
   * A blank entry — or a list shorter than the table — falls back to
   * "Bot 1", "Bot 2" and so on, so this can be partly filled in and the
   * rest still works. Positional on purpose (owner decision): bot seat 1
   * always gets the first name, which is what makes a leaderboard row
   * accumulate against one bot instead of scattering across a pool.
   *
   * These are DEFAULTS. Every bot seat is still renameable in the lobby,
   * per game — this is only what it starts as.
   */
  botNames: string[];
  /**
   * How each bot seat PLAYS, positionally — box 1 is bot seat 1, exactly
   * like `botNames` beside it.
   *
   * `"default"` (and an absent entry) means **whatever that seat's DECK
   * is set to**, which is the owner's requested behaviour: the styles are
   * attached to the precons and the dropdown is an override, not the
   * primary mechanism. Stored as the style's own value otherwise —
   * "balanced", "bruiser", "turtle", "politician".
   *
   * A LOCAL setting like `autoPass` and `aiSeats`: bots run on the host,
   * so the host's settings decide, and nothing here crosses the wire.
   */
  botPlaystyles: string[];
  /**
   * How STRONG each bot seat is, positionally like `botPlaystyles` beside
   * it, and separate from it: a Hard Turtle is possible. `"normal"` (and an
   * absent entry) is the usual bot; `"hard"` looks one move ahead
   * (`src/ai/search.ts`).
   */
  botDifficulties: string[];
  /**
   * Post a line in the game log saying why a bot made a clear choice
   * (docs/meialua-ideas-design.md §7.1). On by default (owner, December 4,
   * 2026). Like the pass clock, it is the HOST's copy that decides: the
   * host runs the bots, and guests read the lines it sends.
   */
  explainBots: boolean;
  /** Keyboard shortcuts, action → key name ("" = unbound). See keybinds.ts. */
  keybinds: Record<KeyAction, string>;
  /**
   * How often the backup file is rewritten, in minutes; 0 is off
   * (docs/backup-design.md §2). Inert until a file is chosen — the browser
   * will not let a page write anywhere the player has not picked.
   */
  autosaveMinutes: number;
  /**
   * Tell this player when the table is waiting for them: a notice for a
   * block, a vote or a combat choice, and a blinking tab title while the
   * page is hidden (docs/meialua-ideas-design.md §5.1). On by default.
   */
  alerts: boolean;
  /**
   * Every sound the table makes, the alert's included
   * (docs/meialua-ideas-design.md §11). Off by default, so nobody is
   * surprised. Replaces 5.1's `alertSound`, which is no longer read.
   */
  sound: boolean;
  /** The volume of those sounds, 0 to 1. */
  volume: number;
  /**
   * Hold **No block** for 1.5 seconds when a block question appears, so a
   * Pass pressed out of habit cannot throw the chance away
   * (docs/meialua-ideas-design.md §4.3). On by default.
   */
  misclickGuard: boolean;
  /**
   * Play what just happened as a banner over the table, one event at a
   * time (docs/meialua-ideas-design.md §3.2). On by default.
   */
  showEvents: boolean;
  /**
   * Hold this client's decision buttons until the banner has played (§3.2,
   * owner, December 4, 2026). Off by default. This client's alone: the
   * pass clock still runs on the host.
   */
  waitForEvents: boolean;
  /**
   * Slide cards that move, and show blood and pool moving
   * (docs/meialua-ideas-design.md §3.5, §3.6). On by default; the system's
   * reduced-motion setting turns it off too.
   */
  motion: boolean;
  /**
   * In your minion phase, light up each minion the decision offers an
   * action (docs/meialua-ideas-design.md §3.8). On by default.
   */
  glow: boolean;
  /**
   * A plain line under the header saying what the current step is for
   * (docs/meialua-ideas-design.md §8.4). On by default.
   */
  tips: boolean;
  /**
   * The 💡 Hint button on your decisions (docs/meialua-ideas-design.md
   * §7.3). On by default; a shared game also needs the host to allow it.
   */
  hints: boolean;
  /** How big the cards on the seat mats are (playfields.ts). */
  cardSize: CardSize;
}

/** The card sizes offered in the header's Menu; `px` is a minion card's
 *  width, and Auto has none. */
export const CARD_SIZES = [
  { id: "auto", label: "Auto", px: null },
  { id: "large", label: "Large", px: 108 },
  { id: "medium", label: "Medium", px: 80 },
  { id: "small", label: "Small", px: 56 },
] as const;
export type CardSize = (typeof CARD_SIZES)[number]["id"];

/** The autosave intervals offered in Load a game → Backup. Off first. */
export const AUTOSAVE_CHOICES: { minutes: number; label: string }[] = [
  { minutes: 0, label: "Off" },
  { minutes: 1, label: "Every minute" },
  { minutes: 5, label: "Every 5 minutes" },
  { minutes: 10, label: "Every 10 minutes" },
  { minutes: 15, label: "Every 15 minutes" },
  { minutes: 30, label: "Every 30 minutes" },
  { minutes: 60, label: "Every hour" },
];

/**
 * The most bot seats a table can have: every seat but the host's.
 *
 * Derived from `MAX_SEATS` would be the obvious thing, and it is
 * deliberately not — `newgame.ts` imports this module's `seatSeed`, and
 * importing back the other way would be a cycle. The two are pinned to
 * each other by a test instead.
 */
export const MAX_BOT_NAMES = 5;

/**
 * What bot seat `index` (1-based) is called by default.
 *
 * THE ONE PLACE THAT ANSWERS IT. A table is built in two places — a fresh
 * default table, and the button that adds a seat to an existing one — and
 * those two drifting apart is how a table ends up with "Bea, Cato, Bot 3"
 * where the third name was configured all along.
 */
export function botNameFor(settings: UiSettings, index: number): string {
  const configured = settings.botNames[index - 1]?.trim();
  return configured ? configured : `Bot ${index}`;
}

/** The stored value meaning "use whatever this seat's deck is set to". */
export const PLAYSTYLE_DEFAULT = "default";

/**
 * The OVERRIDE for bot seat `index` (1-based), or null when that seat
 * should use its deck's style.
 *
 * THE ONE PLACE THAT ANSWERS IT, for the same reason `botNameFor` is:
 * the rule is read wherever a bot is built, and five copies of a
 * two-branch rule is five chances to drift.
 */
export function botPlaystyleFor(settings: UiSettings, index: number): Playstyle | null {
  const configured = settings.botPlaystyles[index - 1];
  return isPlaystyle(configured) ? configured : null;
}

/** The bot difficulties, the default first. */
export const DIFFICULTIES = ["normal", "hard"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = { normal: "Normal", hard: "Hard" };

export function isDifficulty(value: unknown): value is Difficulty {
  return (DIFFICULTIES as readonly unknown[]).includes(value);
}

/** The difficulty of bot seat `index` (1-based); Normal unless chosen. */
export function botDifficultyFor(settings: UiSettings, index: number): Difficulty {
  const configured = settings.botDifficulties[index - 1];
  return isDifficulty(configured) ? configured : "normal";
}

/** The dropdowns of the Settings → Bots rows, as Save stores them.
 *  `values` reads every box matching a selector, in row order. */
export function botRowChoices(
  values: (selector: string) => string[],
): Pick<UiSettings, "botPlaystyles" | "botDifficulties"> {
  return { botPlaystyles: values(".botstyle"), botDifficulties: values(".botdifficulty") };
}

/** The card-text sizes offered in Settings. */
export const CARD_TEXT_SIZES: { px: number; label: string }[] = [
  { px: 12, label: "Small" },
  { px: 15, label: "Normal" },
  { px: 18, label: "Large" },
  { px: 21, label: "Very large" },
];

/** The pacing choices offered in Settings, slowest last. */
export const AI_SPEEDS: { ms: number; label: string }[] = [
  { ms: 0, label: "Instant" },
  { ms: 400, label: "Fast" },
  { ms: 900, label: "Normal" },
  { ms: 1800, label: "Slow" },
  { ms: 3000, label: "Very slow" },
];

/**
 * The pass-clock choices offered in Moderation: off, then every five
 * seconds up to a minute (owner request 2026-09-21).
 *
 * GENERATED rather than written out, so the increments cannot drift from
 * the sentence that describes them, and so the twelve labels are spelled
 * one way. `0` first, because off is the default and the list is read top
 * to bottom.
 */
export const PASS_TIMEOUTS: { ms: number; label: string }[] = [
  { ms: 0, label: "Off" },
  ...Array.from({ length: 12 }, (_, i) => {
    const seconds = (i + 1) * 5;
    return { ms: seconds * 1000, label: seconds === 60 ? "1 minute" : `${seconds} seconds` };
  }),
  { ms: 120_000, label: "2 minutes" },
  { ms: 150_000, label: "2.5 minutes" },
  { ms: 180_000, label: "3 minutes" },
];

/** The longest pass clock the panel offers, and the cap a stored setting
 *  is clamped to — see `loadSettings`. */
export const MAX_PASS_TIMEOUT_MS = PASS_TIMEOUTS[PASS_TIMEOUTS.length - 1]!.ms;

/**
 * The beat between the deal and the first bot move (owner request
 * 2026-09-07: "give it a few seconds before the bots start their first
 * plays … it appears as though the game starts with the first bots
 * already having done their turns").
 *
 * NOT a setting — it happens once, at the start of a game, and a control
 * for it would be a control almost nobody would ever find a reason to
 * touch. The per-move rhythm IS a setting, and it is a separate one:
 * `aiDelayMs`, above.
 */
export const OPENING_DELAY_MS = 2500;

export const DEFAULT_SETTINGS: UiSettings = {
  autoPass: {},
  aiSeats: {},
  aiDelayMs: 900,
  // OFF. A clock that answered for a player by default would be exactly
  // the auto-skip the owner ruled out; the host turns it on when a table
  // needs it.
  passTimeoutMs: 0,
  // Larger than the 11px the panel shipped with — the owner could not read
  // card text at that size, and this is text you read rather than glance at.
  cardTextPx: 15,
  omniscient: false,
  // Empty rather than ["Bot 1", …]: an unset name and a name that happens
  // to read "Bot 1" should behave the same, and `botNameFor` is the one
  // place that knows what unset looks like.
  botNames: [],
  // Empty rather than five "default" strings, for the reason above it: an
  // unset entry and a chosen "Default" must behave identically.
  botPlaystyles: [],
  botDifficulties: [],
  explainBots: true,
  keybinds: { ...DEFAULT_KEYBINDS },
  // On, so choosing a file is all it takes; it writes nothing until then.
  autosaveMinutes: 5,
  alerts: true,
  sound: false,
  volume: 0.6,
  misclickGuard: true,
  showEvents: true,
  waitForEvents: false,
  motion: true,
  glow: true,
  tips: true,
  hints: true,
  cardSize: "auto",
  look: "classic",
  lookColors: {},
  lookFonts: {},
};

/** A stable per-seat seed, so two AI seats do not make identical choices
 *  in identical spots and a reload keeps a seat playing the same way. */
export function seatSeed(seat: string): number {
  let h = 2166136261;
  for (let i = 0; i < seat.length; i++) {
    h ^= seat.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 1000000 || 1;
}

/**
 * A stored bot-name list, made safe to use.
 *
 * A name that would be REFUSED if it were typed in must not survive being
 * stored either — a hand edit or an older version could have put a control
 * character or a 200-character string in here, and this list becomes seat
 * ids. Anything `nameProblem` objects to becomes blank, which is the same
 * as never having been set: `botNameFor` falls back to "Bot N".
 *
 * Note the empty string is kept as a POSITION rather than dropped. The
 * list is positional, so removing a blank third entry would silently
 * promote the fourth name to the third bot.
 */
function cleanBotNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_BOT_NAMES)
    .map((n) => (typeof n === "string" && !nameProblem(n) ? n.trim() : ""));
}

/**
 * A stored playstyle list, made safe to use — the sibling of
 * `cleanBotNames`, and for the same reason.
 *
 * **A stored settings blob is untrusted input.** A hand edit, or a
 * version of this build that knew a style this one does not, can put
 * anything in here, and these values select a weight table. Anything
 * that is not one of the four becomes `PLAYSTYLE_DEFAULT`, which is
 * identical to never having chosen — `botPlaystyleFor` returns null and
 * the seat falls back to its deck.
 */
function cleanBotPlaystyles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, MAX_BOT_NAMES)
    .map((s) => (isPlaystyle(s) ? s : PLAYSTYLE_DEFAULT));
}

/** A stored difficulty list, made safe to use like the one above: anything
 *  unknown is Normal. */
function cleanBotDifficulties(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_BOT_NAMES).map((d) => (isDifficulty(d) ? d : "normal"));
}

/** Stored colors, made safe to use: they are written into inline styles, so
 *  only known looks, known ids and `#rrggbb` survive. */
function cleanLookColors(value: unknown): LookSettings["lookColors"] {
  const out: LookSettings["lookColors"] = {};
  if (!value || typeof value !== "object") return out;
  for (const { id: look } of LOOKS) {
    const stored = (value as Record<string, unknown>)[look];
    if (!stored || typeof stored !== "object") continue;
    const colors = Object.entries(stored).filter(([id, hex]) => isColorId(id) && isHex(hex));
    if (colors.length > 0) out[look] = Object.fromEntries(colors);
  }
  return out;
}

/** Stored title fonts: known ids only, and never a look's own. */
function cleanLookFonts(value: unknown): LookSettings["lookFonts"] {
  const out: LookSettings["lookFonts"] = {};
  if (!value || typeof value !== "object") return out;
  for (const { id: look } of LOOKS) {
    const font = (value as Record<string, unknown>)[look];
    if (isFontId(font) && font !== OWN_FONT[look]) out[look] = font;
  }
  return out;
}

export function loadSettings(): UiSettings {
  try {
    const raw = localStorage.getItem(KEY);
    // The spread would share DEFAULT_SETTINGS' own objects and arrays with
    // every caller, so each mutable field is replaced with a fresh one.
    if (!raw) return { ...DEFAULT_SETTINGS, autoPass: {}, passUndirected: {}, passEndPhase: {}, aiSeats: {}, botNames: [], botPlaystyles: [], botDifficulties: [], keybinds: { ...DEFAULT_KEYBINDS }, lookColors: {}, lookFonts: {} };
    const parsed = JSON.parse(raw) as Partial<UiSettings>;
    return {
      autoPass:
        parsed.autoPass && typeof parsed.autoPass === "object" ? { ...parsed.autoPass } : {},
      // Only a stored `true` turns a seat's switch on: it decides when a
      // block question is answered for somebody.
      passUndirected:
        parsed.passUndirected && typeof parsed.passUndirected === "object"
          ? Object.fromEntries(
              Object.entries(parsed.passUndirected).filter(([, on]) => on === true),
            )
          : {},
      // The same rule for the end-my-phase switch (§4.8): only a stored
      // `true` turns it on.
      passEndPhase:
        parsed.passEndPhase && typeof parsed.passEndPhase === "object"
          ? Object.fromEntries(
              Object.entries(parsed.passEndPhase).filter(([, on]) => on === true),
            )
          : {},
      aiSeats:
        parsed.aiSeats && typeof parsed.aiSeats === "object" ? { ...parsed.aiSeats } : {},
      // A stored preference from before this setting existed, or a hand-
      // edited one, must not be able to hang the table on a huge pause.
      aiDelayMs:
        typeof parsed.aiDelayMs === "number" && Number.isFinite(parsed.aiDelayMs)
          ? Math.min(10000, Math.max(0, parsed.aiDelayMs))
          : DEFAULT_SETTINGS.aiDelayMs,
      // Clamped to the longest clock the panel offers, for the reason
      // above AND a sharper one: this value decides when a decision is
      // answered for somebody, so a stored blob must not be able to name
      // an interval nobody could have chosen.
      passTimeoutMs:
        typeof parsed.passTimeoutMs === "number" && Number.isFinite(parsed.passTimeoutMs)
          ? Math.min(MAX_PASS_TIMEOUT_MS, Math.max(0, Math.round(parsed.passTimeoutMs)))
          : DEFAULT_SETTINGS.passTimeoutMs,
      // Clamped for the same reason as the pause: a hand-edited or stale
      // value must not be able to make the panel unreadable.
      cardTextPx:
        typeof parsed.cardTextPx === "number" && Number.isFinite(parsed.cardTextPx)
          ? Math.min(32, Math.max(9, Math.round(parsed.cardTextPx)))
          : DEFAULT_SETTINGS.cardTextPx,
      omniscient: parsed.omniscient === true,
      botNames: cleanBotNames(parsed.botNames),
      botPlaystyles: cleanBotPlaystyles(parsed.botPlaystyles),
      botDifficulties: cleanBotDifficulties(parsed.botDifficulties),
      keybinds: cleanKeybinds(parsed.keybinds),
      // Only an interval the panel offers: a stored blob is untrusted, and
      // a 0.001-minute timer would rewrite the file in a tight loop.
      autosaveMinutes: AUTOSAVE_CHOICES.some((c) => c.minutes === parsed.autosaveMinutes)
        ? (parsed.autosaveMinutes as number)
        : DEFAULT_SETTINGS.autosaveMinutes,
      // On unless stored OFF: a blob from before these existed keeps the
      // defaults, and only an explicit `false` turns one off.
      explainBots: parsed.explainBots !== false,
      alerts: parsed.alerts !== false,
      // Off unless stored ON (§11); the old `alertSound` is not read.
      sound: parsed.sound === true,
      volume:
        typeof parsed.volume === "number" && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : DEFAULT_SETTINGS.volume,
      misclickGuard: parsed.misclickGuard !== false,
      showEvents: parsed.showEvents !== false,
      // Off unless stored ON.
      waitForEvents: parsed.waitForEvents === true,
      motion: parsed.motion !== false,
      glow: parsed.glow !== false,
      tips: parsed.tips !== false,
      hints: parsed.hints !== false,
      cardSize: CARD_SIZES.find((c) => c.id === parsed.cardSize)?.id ?? DEFAULT_SETTINGS.cardSize,
      look: isLook(parsed.look) ? parsed.look : DEFAULT_SETTINGS.look,
      lookColors: cleanLookColors(parsed.lookColors),
      lookFonts: cleanLookFonts(parsed.lookFonts),
    };
  } catch {
    return { ...DEFAULT_SETTINGS, autoPass: {}, passUndirected: {}, passEndPhase: {}, aiSeats: {}, botNames: [], botPlaystyles: [], botDifficulties: [], keybinds: { ...DEFAULT_KEYBINDS }, lookColors: {}, lookFonts: {} };
  }
}

/**
 * Why this bot name cannot be used, or null.
 *
 * BLANK IS ALLOWED here and nowhere else: an empty box means "no name of
 * my own, call it Bot N", which is the only way to unset one. Everything
 * else is the seat-name rule, asked of `profile.ts` so a bot and a person
 * are held to one standard.
 */
export function botNameProblem(name: string): string | null {
  return name.trim() === "" ? null : nameProblem(name);
}

export function saveSettings(settings: UiSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Preferences are a convenience; failing to store one is not an error.
  }
}
