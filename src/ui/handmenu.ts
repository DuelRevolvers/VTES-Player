/**
 * THE HAND PLAY MENU: a hand window's tools, sorted and searchable.
 *
 * A card played by hand raises one choice that offers every tool at once,
 * often more than a hundred, and raises it again after each one until its
 * player picks Done. This module sorts those options into categories and
 * rows, one row to a target, and draws them under a header whose Done
 * button never leaves the screen.
 *
 * It only arranges. Every option the engine offers is in the model exactly
 * once, submitted by its own id: one this file can't place keeps its engine
 * label, so a legal move is never hidden. Options are grouped by their
 * params, never by reading their labels.
 *
 * NAMES COME FROM WHAT THE LABEL ALREADY SAYS. Another player's hand card or
 * uncontrolled vampire is named by its place, as the engine names it. An
 * option's `card` field is never read: the engine fills it in from the whole
 * state, for a card in another hand too.
 */

import type { DecisionPoint, GameState, HandTool, HandZone, LegalOption, MinionState, SeatId } from "../engine/index.ts";
import { capacityOf, isAdvancedName, isFaceDown, isMergedCard } from "../engine/index.ts";
import { cardText } from "./cardinfo.ts";
import { fold } from "./cardlinks.ts";
import { optionTargets } from "./pointers.ts";

type Answer = Extract<LegalOption, { kind: "answerChoice" }>;

export type HandCategoryId = "blood" | "pool" | "lock" | "damage" | "action" | "combat" | "move" | "look" | "other";

/** The categories, in the order they are listed. */
const CATEGORY_LABEL: Record<HandCategoryId, string> = {
  blood: "Blood and life",
  pool: "Pool, Edge, and votes",
  lock: "Lock and unlock",
  damage: "Damage, torpor, and burn",
  action: "Current action",
  combat: "Combat",
  move: "Move cards",
  look: "Draw, look, and show",
  other: "Other",
};

/** Where each tool is listed. A `Record` over the engine's own union, so a
 *  tool added there is a compile error here until somebody places it. */
const TOOL_CATEGORY: Record<HandTool, HandCategoryId> = {
  blood: "blood",
  life: "blood",
  // The menu opens on this category, so a card's counters are in sight.
  counter: "blood",
  pool: "pool",
  votes: "pool",
  takeEdge: "pool",
  burnEdge: "pool",
  // A counter on a Methuselah, beside their pool.
  seatCounter: "pool",
  lock: "lock",
  unlock: "lock",
  skipUnlock: "lock",
  damage: "damage",
  torpor: "damage",
  burnMinion: "damage",
  burnCard: "damage",
  stealth: "action",
  intercept: "action",
  bleed: "action",
  endAction: "action",
  failAction: "action",
  unblocked: "action",
  blockFails: "action",
  cancel: "action",
  spotBar: "action",
  strike: "combat",
  maneuver: "combat",
  press: "combat",
  pressCombat: "combat",
  additionalStrike: "combat",
  strength: "combat",
  prevent: "combat",
  firstStrike: "combat",
  range: "combat",
  endCombat: "combat",
  // Offered beside a combat-ends strike, and only there.
  asIfUnblocked: "combat",
  move: "move",
  draw: "look",
  look: "look",
  lookLibrary: "look",
  show: "look",
  // A log entry's tool, never an option in the window.
  use: "other",
};

type GroupId =
  | "strike"
  | "combat"
  | "action"
  | "players"
  | "minions"
  | "uncontrolled"
  | "cards"
  | "hand"
  | "library"
  | "ashHeap"
  | "crypt"
  | "other";

/** The groups inside a category, in the order they are listed. */
const GROUP_LABEL: Record<GroupId, string> = {
  strike: "The strike",
  combat: "This combat",
  action: "The action",
  players: "Players",
  minions: "Minions",
  uncontrolled: "Uncontrolled vampires",
  cards: "Cards in play",
  hand: "Hand",
  library: "Library",
  ashHeap: "Ash heap",
  crypt: "Crypt",
  other: "Other",
};

/** The pile a move is listed under, by where the card comes from. */
const MOVE_GROUP: Record<HandZone, GroupId> = {
  hand: "hand",
  library: "library",
  libraryTop: "library",
  libraryBottom: "library",
  ashHeap: "ashHeap",
  removed: "other",
  crypt: "crypt",
  uncontrolled: "crypt",
};

/** What a move's button says, by where the card goes. */
const MOVE_TEXT: Record<HandZone, string> = {
  hand: "Take into hand",
  library: "Shuffle into library",
  libraryTop: "Top of library",
  libraryBottom: "Bottom of library",
  ashHeap: "Burn",
  removed: "Remove from the game",
  crypt: "Put in crypt",
  uncontrolled: "To uncontrolled region",
};

const STRIKE_TEXT: Record<string, string> = {
  "kind:hand": "Hand strike",
  "kind:damage": "Damage strike",
  "kind:dodge": "Dodge",
  "kind:ends": "Combat ends",
  "kind:steal": "Steal blood",
};

export interface HandButton {
  option: LegalOption;
  /** The short text on the button. */
  text: string;
  /** The engine's label, whole, for the tooltip and the search. */
  label: string;
}

export interface HandRow {
  key: string;
  /** Empty for an option that couldn't be placed: its button says it all. */
  name: string;
  /** Whose it is, or what it's on: what tells two of one name apart. */
  where: string;
  /** Its counters and lock state now. */
  detail: string;
  buttons: HandButton[];
}

export interface HandGroup {
  id: string;
  label: string;
  rows: HandRow[];
}

export interface HandCategory {
  id: HandCategoryId;
  label: string;
  /** Its groups are tabs, one open at a time. Otherwise they're headings. */
  tabs: boolean;
  groups: HandGroup[];
  /** Rows in all of its groups. */
  count: number;
}

export interface HandMenu {
  /** The played card's id. */
  key: string;
  card: string;
  done: LegalOption;
  /** Only those that hold something. */
  categories: HandCategory[];
  /** Buttons in all, besides Done. */
  buttons: number;
}

/** What is open in the menu. Kept by the caller, across repaints. */
export interface HandMenuView {
  key: string;
  category: HandCategoryId | null;
  subgroup: string | null;
  query: string;
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

interface Target {
  key: string;
  group: GroupId;
  name: string;
  where: string;
  detail: string;
}

interface Placed {
  category: HandCategoryId;
  target: Target;
  text: string;
  /** A pile's own row comes before the cards in it. */
  first?: boolean;
}

const DONE_ID = ":hand:done";
const DONE_LABEL = " by hand: done";

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const facts = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(" · ");

/** "−1 blood": a real minus sign, as wide as the plus beside it. */
const signed = (delta: number, what: string): string => `${delta < 0 ? "−" : "+"}${Math.abs(delta)} ${what}`;

function minionTarget(m: MinionState, seat: SeatId): Target {
  return {
    key: `minion:${m.id}`,
    group: "minions",
    name: m.name,
    where: seat,
    detail: facts(
      // An ally's life is its blood, and has no capacity (p. 11).
      m.kind === "vampire" ? `${m.blood}/${capacityOf(m)} blood` : `${m.blood} life`,
      m.locked ? "locked" : "unlocked",
      m.inTorpor && "in torpor",
    ),
  };
}

/** The player, minion or card an id names, or null when this view of the
 *  table doesn't hold it. */
function targetOf(state: GameState, me: SeatId, id: string): Target | null {
  for (const s of state.seats) {
    if (s.id === id) {
      const counters = Object.entries(s.counters ?? {}).filter(([, c]) => c.count > 0);
      return {
        key: `seat:${id}`,
        group: "players",
        name: s.id,
        where: s.id === me ? "you" : "",
        detail: facts(
          `${s.pool} pool`,
          state.edge === s.id && "has the Edge",
          ...counters.map(([name, c]) => plural(c.count, `${name} counter`)),
        ),
      };
    }
    for (const m of s.minions) if (m.id === id) return minionTarget(m, s.id);
    const entries = [
      ...s.permanents.map((p) => ({ p, where: s.id })),
      ...s.minions.flatMap((m) => m.attached.map((p) => ({ p, where: `on ${m.name}, ${s.id}` }))),
    ];
    for (const { p, where } of entries) {
      if (p.card.id !== id) continue;
      return {
        key: `card:${id}`,
        group: "cards",
        name: isFaceDown(p.card) ? "Face-down card" : p.card.name,
        where,
        detail: facts(
          p.locked ? "locked" : "unlocked",
          (p.counters ?? 0) > 0 && plural(p.counters ?? 0, "counter"),
          ...Object.entries(p.namedCounters ?? {}).map(([kind, n]) => n > 0 && plural(n, `${kind} counter`)),
          p.life !== undefined && `${p.life} life`,
        ),
      };
    }
    const at = s.uncontrolled.findIndex((u) => u.card.id === id);
    const u = s.uncontrolled[at];
    if (u) {
      // Face down to everyone but its owner (p. 14), so another seat's is
      // named by its place even where this state would name it.
      return {
        key: `uncontrolled:${id}`,
        group: "uncontrolled",
        name: s.id === me ? u.card.name : `Vampire ${at + 1}`,
        where: `${s.id}'s uncontrolled region`,
        detail: `${u.counters} blood`,
      };
    }
  }
  for (const f of state.frames) {
    if (f.kind === "cardPlay" && f.card.id === id && !isFaceDown(f.card)) {
      return { key: `play:${id}`, group: "action", name: f.card.name, where: f.seat, detail: "being played" };
    }
  }
  return null;
}

/** A row that is about the action or the combat, not one target. */
const about = (group: GroupId, key: string, name: string): Target => ({ key, group, name, where: "", detail: "" });

/** A move's row and button, or null for one whose card this view can't
 *  name. */
function placeMove(p: Record<string, string>, state: GameState, me: SeatId, plain: string): Omit<Placed, "category"> | null {
  const from = p["from"] as HandZone;
  const to = p["to"] as HandZone;
  const pile = state.seats.find((s) => s.id === p["target"]);
  if (!pile || !Object.hasOwn(MOVE_GROUP, from) || !Object.hasOwn(MOVE_TEXT, to)) return null;
  const group = MOVE_GROUP[from];
  const card = p["card"];
  const row = (key: string, name: string, where: string, detail = ""): Target => ({
    key: `${from}:${pile.id}:${key}`,
    group,
    name,
    where,
    detail,
  });
  switch (from) {
    case "hand": {
      if (p["random"] !== "1" && pile.id === me) {
        const c = pile.hand.find((x) => x.id === card);
        if (!c || isFaceDown(c)) return null;
        return { target: row(c.id, c.name, `${me}'s hand`), text: to === "ashHeap" ? "Discard" : MOVE_TEXT[to] };
      }
      // Another hand is one row, its cards by place: their player may not
      // read them (p. 7).
      const target = row("", `${pile.id}'s hand`, "", plural(pile.hand.length, "card"));
      if (p["random"] === "1") return { target, text: "Discard at random", first: true };
      const at = pile.hand.findIndex((x) => x.id === card);
      return at < 0 ? null : { target, text: `Discard card ${at + 1}`, first: true };
    }
    case "library": {
      if (p["top"] === "1") {
        const target = row("", `Top of ${pile.id}'s library`, "", plural(pile.library.length, "card"));
        // A cost beside the move (Courier's lock) has to be on the button.
        const text = p["lock"] !== undefined ? plain : to === "libraryTop" ? "Reveal to the table" : MOVE_TEXT[to];
        return { target, text, first: true };
      }
      const name = p["name"];
      if (name === undefined) return null;
      return { target: row(name, name, `${pile.id}'s library`), text: to === "libraryTop" ? "Reveal on top" : MOVE_TEXT[to] };
    }
    case "ashHeap": {
      const c = pile.ashHeap?.find((x) => x.id === card);
      return c ? { target: row(c.id, c.name, `${pile.id}'s ash heap`), text: MOVE_TEXT[to] } : null;
    }
    case "crypt": {
      if (p["top"] === "1") {
        const target = row("", `Top of ${pile.id}'s crypt`, "", plural(pile.crypt.length, "card"));
        return { target, text: to === "uncontrolled" ? "Draw a vampire" : MOVE_TEXT[to], first: true };
      }
      const name = p["name"];
      return name === undefined ? null : { target: row(name, name, `${pile.id}'s crypt`), text: MOVE_TEXT[to] };
    }
    case "uncontrolled": {
      const t = card === undefined ? null : targetOf(state, me, card);
      return t && { target: { ...t, group }, text: MOVE_TEXT[to] };
    }
    default:
      return null;
  }
}

/** The row and the button text for one tool, or null when its target can't
 *  be found. */
function placeTool(
  tool: HandTool,
  p: Record<string, string>,
  state: GameState,
  me: SeatId,
  plain: string,
): Omit<Placed, "category"> | null {
  const delta = Number(p["delta"] ?? "0");
  const limited = p["limited"] === "1" ? " (limited)" : "";
  const target = p["target"] === undefined ? null : targetOf(state, me, p["target"]);
  const on = (text: string): Omit<Placed, "category"> | null => target && { target, text };
  switch (tool) {
    case "blood": {
      const life = target?.group === "minions" && !target.detail.includes("blood");
      return on(signed(delta, life ? "life" : "blood"));
    }
    case "life":
      return on(signed(delta, "life"));
    case "counter":
      return on(signed(delta, "counter"));
    case "pool":
      return on(signed(delta, "pool"));
    case "votes":
      return on(signed(delta, "vote"));
    case "takeEdge":
      return on("Take the Edge");
    case "burnEdge":
      return on("Burn the Edge");
    case "seatCounter":
      return on(signed(delta, `${p["counter"] ?? ""} counter`));
    case "lock":
      return on("Lock");
    case "unlock":
      return on("Unlock");
    case "skipUnlock":
      return on("Doesn't unlock next unlock phase");
    case "damage":
      // The params don't say the damage is aggravated; only the label does.
      return on(plain.startsWith("1 aggravated") ? "1 aggravated damage" : "1 damage");
    case "torpor":
      return on("Send to torpor");
    case "burnMinion":
    case "burnCard":
      return on("Burn");
    case "stealth":
      return { target: about("action", "action", "This action"), text: signed(delta, "stealth") };
    case "bleed":
      return { target: about("action", "action", "This action"), text: signed(delta, `bleed${limited}`) };
    case "endAction":
      return { target: about("action", "outcome", "Its outcome"), text: "End the action" };
    case "failAction":
      return { target: about("action", "outcome", "Its outcome"), text: "The action fails" };
    case "unblocked":
      return { target: about("action", "outcome", "Its outcome"), text: "Continue as if unblocked" };
    case "intercept":
      return on(signed(delta, "intercept"));
    case "blockFails":
      return on("Block attempt fails");
    case "cancel":
      return on("Cancel as it is played");
    case "spotBar": {
      const acting = p["acting"] === undefined ? null : targetOf(state, me, p["acting"]);
      return acting && on(`Can't block or react while ${acting.name} acts`);
    }
    case "strike": {
      const aspect = p["target"] ?? "";
      const kind = STRIKE_TEXT[aspect];
      if (kind) return { target: about("strike", "strikeKind", "Make the strike"), text: kind };
      const text =
        aspect === "amount"
          ? signed(delta, "to the strike")
          : aspect === "ranged"
            ? delta < 0 ? "Not ranged" : "Ranged"
            : aspect === "aggravated"
              ? delta < 0 ? "Not aggravated" : "Aggravated"
              : aspect === "first"
                ? delta < 0 ? "No first strike" : "First strike"
                : plain;
      return { target: about("strike", "strike", "Change the strike"), text };
    }
    case "asIfUnblocked":
      return { target: about("strike", "strike", "Change the strike"), text: "Then continue the action as if unblocked" };
    case "maneuver":
      return on("Maneuver");
    case "press":
      return on("Press this round");
    case "pressCombat":
      return on("Press this combat");
    case "additionalStrike":
      return on(`Additional strike${limited}`);
    case "strength":
      return on(signed(delta, `strength this ${p["scope"] === "combat" ? "combat" : "round"}`));
    case "prevent":
      return on("Prevent 1 damage");
    case "firstStrike":
      return on("First strike");
    case "range":
      return { target: about("combat", "combat", "This combat"), text: `Set range: ${p["target"] ?? ""}` };
    case "endCombat":
      return { target: about("combat", "combat", "This combat"), text: "End combat" };
    case "move":
      return placeMove(p, state, me, plain);
    case "draw":
      return on("Draw a card");
    case "look":
      return on("Look at hand");
    case "lookLibrary":
      return on(delta === 1 ? "Look at top library card" : `Look at top ${delta} library cards`);
    case "show": {
      const c = state.seats.find((s) => s.id === me)?.hand.find((x) => x.id === p["card"]);
      if (!c || isFaceDown(c)) return null;
      return { target: { key: `show:${c.id}`, group: "hand", name: c.name, where: `${me}'s hand`, detail: "" }, text: "Show to the table" };
    }
    case "use":
      return null;
  }
}

/** An option as the engine words it, in a row of its own. */
const unplaced = (o: LegalOption, category: HandCategoryId, plain: string): Placed => ({
  category,
  target: { key: `option:${o.id}`, group: "other", name: "", where: "", detail: "" },
  text: plain,
});

function place(o: LegalOption, state: GameState, me: SeatId, plain: string): Placed {
  const p = o.kind === "answerChoice" ? o.params : {};
  const tool = p["tool"];
  if (tool === undefined || !Object.hasOwn(TOOL_CATEGORY, tool)) return unplaced(o, "other", plain);
  const category = TOOL_CATEGORY[tool as HandTool];
  const placed = placeTool(tool as HandTool, p, state, me, plain);
  return placed ? { category, ...placed } : unplaced(o, category, plain);
}

/** The buttons of one tool side by side, minus before plus, and otherwise
 *  in the engine's order. */
function sortButtons(buttons: HandButton[]): void {
  const param = (b: HandButton, k: string): string => (b.option.kind === "answerChoice" ? (b.option.params[k] ?? "") : "");
  const family = (b: HandButton): string => ["tool", "target", "scope", "counter"].map((k) => param(b, k)).join("|");
  const order = new Map<string, number>();
  for (const b of buttons) if (!order.has(family(b))) order.set(family(b), order.size);
  buttons.sort(
    (a, b) => order.get(family(a))! - order.get(family(b))! || Number(param(a, "delta")) - Number(param(b, "delta")),
  );
}

/** Two rows that still read the same (two copies of one ally on one side)
 *  are numbered. */
function numberTwins(rows: HandRow[]): void {
  const by = new Map<string, HandRow[]>();
  for (const r of rows) {
    if (r.name === "") continue;
    const k = JSON.stringify([r.name, r.where]);
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  for (const twins of by.values()) {
    if (twins.length > 1) twins.forEach((r, i) => (r.name = `${r.name} #${i + 1}`));
  }
}

/**
 * The menu for a hand window, or null when the decision isn't one: a hand
 * window is the choice that offers the hand's own Done.
 */
export function handMenu(dp: Pick<DecisionPoint, "seat" | "options"> | null, state: GameState): HandMenu | null {
  const done = dp?.options.find(
    (o): o is Answer => o.kind === "answerChoice" && o.params["tool"] === "done" && o.id.endsWith(DONE_ID),
  );
  if (!dp || !done || !done.label.endsWith(DONE_LABEL)) return null;
  const card = done.label.slice(0, -DONE_LABEL.length);
  // `choice:<card>:<card id>:hand:done`. A card's name and a stand-in id can
  // both hold a colon, so the id is what is left once the ends are off.
  const key = done.id.slice(`choice:${card}:`.length, -DONE_ID.length);
  const prefix = `${card} by hand: `;

  const cats = new Map<HandCategoryId, Map<GroupId, Map<string, { row: HandRow; first: boolean }>>>();
  let buttons = 0;
  for (const o of dp.options) {
    if (o === done) continue;
    buttons += 1;
    const plain = o.label.startsWith(prefix) ? o.label.slice(prefix.length) : o.label;
    const { category, target, text, first } = place(o, state, dp.seat, plain);
    const groups = cats.get(category) ?? new Map<GroupId, Map<string, { row: HandRow; first: boolean }>>();
    cats.set(category, groups);
    const rows = groups.get(target.group) ?? new Map<string, { row: HandRow; first: boolean }>();
    groups.set(target.group, rows);
    const entry = rows.get(target.key) ?? {
      row: { key: target.key, name: target.name, where: target.where, detail: target.detail, buttons: [] },
      first: first === true,
    };
    rows.set(target.key, entry);
    entry.row.buttons.push({ option: o, text, label: o.label });
  }

  const categories = (Object.keys(CATEGORY_LABEL) as HandCategoryId[]).flatMap((id): HandCategory[] => {
    const held = cats.get(id);
    if (!held) return [];
    const groups = (Object.keys(GROUP_LABEL) as GroupId[]).flatMap((g): HandGroup[] => {
      const entries = [...(held.get(g)?.values() ?? [])];
      if (entries.length === 0) return [];
      const rows = [...entries.filter((e) => e.first), ...entries.filter((e) => !e.first)].map((e) => e.row);
      rows.forEach((r) => sortButtons(r.buttons));
      numberTwins(rows);
      return [{ id: g, label: GROUP_LABEL[g], rows }];
    });
    const count = groups.reduce((n, g) => n + g.rows.length, 0);
    return [{ id, label: CATEGORY_LABEL[id], tabs: id === "move", groups, count }];
  });
  return { key, card, done, categories, buttons };
}

// ---------------------------------------------------------------------------
// What is open
// ---------------------------------------------------------------------------

/**
 * The view to draw. What was open stays open while the same card's window
 * comes back, tool after tool. A category or a tab that has emptied falls
 * back to the first, and a new card starts afresh.
 */
export function resolveHandMenuView(menu: HandMenu, view: HandMenuView | null): HandMenuView {
  const kept = view?.key === menu.key ? view : null;
  const category = menu.categories.find((c) => c.id === kept?.category) ?? menu.categories[0];
  const tab = category?.tabs ? (category.groups.find((g) => g.id === kept?.subgroup) ?? category.groups[0]) : undefined;
  return { key: menu.key, category: category?.id ?? null, subgroup: tab?.id ?? null, query: kept?.query ?? "" };
}

/** The view after a click on a `data-hm-cat`, `data-hm-sub` or
 *  `data-hm-clear` button, or null when the element is none of them. A
 *  category closes the search, which would otherwise still cover it. */
export function handMenuClick(view: HandMenuView, data: Readonly<Record<string, string | undefined>>): HandMenuView | null {
  const cat = data["hmCat"];
  if (cat !== undefined && Object.hasOwn(CATEGORY_LABEL, cat)) {
    return { ...view, category: cat as HandCategoryId, subgroup: null, query: "" };
  }
  if (data["hmSub"] !== undefined) return { ...view, subgroup: data["hmSub"] };
  if (data["hmClear"] !== undefined) return { ...view, query: "" };
  return null;
}

/** The categories holding only the buttons that match every word typed. */
export function searchHandMenu(menu: HandMenu, query: string): HandCategory[] {
  // The buttons say "−1" with a real minus sign; a keyboard types a hyphen.
  const flat = (s: string): string => fold(s).replaceAll("−", "-");
  const words = flat(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return menu.categories;
  return menu.categories.flatMap((c): HandCategory[] => {
    const groups = c.groups.flatMap((g): HandGroup[] => {
      const rows = g.rows.flatMap((r): HandRow[] => {
        const buttons = r.buttons.filter((b) => {
          const hay = flat([c.label, g.label, r.name, r.where, b.text, b.label].join(" "));
          return words.every((w) => hay.includes(w));
        });
        return buttons.length > 0 ? [{ ...r, buttons }] : [];
      });
      return rows.length > 0 ? [{ ...g, rows }] : [];
    });
    return groups.length > 0 ? [{ ...c, groups, count: groups.reduce((n, g) => n + g.rows.length, 0) }] : [];
  });
}

// ---------------------------------------------------------------------------
// The markup
// ---------------------------------------------------------------------------

/** `render.ts`'s own helpers, handed in so the two files don't import each
 *  other. */
export interface HandMenuDraw {
  esc: (s: string) => string;
  cardImage: (name: string, cls: string) => string;
}

/** At this many buttons or fewer, everything is listed at once. */
const SMALL_MENU = 8;
/** A row with more buttons than this takes the pane's whole width. */
const WIDE_ROW = 4;

/** Whether an advanced vampire's `[MERGED]` text, which its player applies
 *  here, is on (p. 37). Nothing for a card that prints none.
 *  docs/hand-play-merge-design.md §5 */
function mergedTextLine(menu: HandMenu, state: GameState, text: string): string {
  if (!isAdvancedName(menu.card) || !text.includes("[MERGED]")) return "";
  const on = state.seats.some((s) => s.minions.some((m) => isMergedCard(m, menu.key)));
  return `<div class="hmmerged">${
    on ? "Merged: the [MERGED] text applies now." : "Not merged: the [MERGED] text doesn't apply."
  }</div>`;
}

export function handMenuMarkup(
  menu: HandMenu,
  view: HandMenuView | null,
  state: GameState,
  draw: HandMenuDraw,
  /** The option a hint points at. */
  hinted: string | null = null,
  /** False where the bar draws Done itself (table-bars-design §2). */
  withDone = true,
): string {
  const { esc, cardImage } = draw;
  const open = resolveHandMenuView(menu, view);
  const small = menu.buttons <= SMALL_MENU;
  const searching = !small && open.query.trim() !== "";

  const button = (b: HandButton): string => {
    const targets = optionTargets(b.option, state);
    return `<button class="opt ${b.option.kind}${b.option.id === hinted ? " hinted" : ""}" data-opt="${esc(
      b.option.id,
    )}" title="${esc(b.label)}"${targets.length > 0 ? ` data-targets="${esc(targets.join(" "))}"` : ""}>${esc(b.text)}</button>`;
  };
  const row = (r: HandRow): string => `
    <div class="hmrow${r.buttons.length > WIDE_ROW ? " hmwide" : ""}">
      ${
        r.name === ""
          ? ""
          : `<div class="hmname"><b>${esc(r.name)}</b>${r.where ? ` <span class="hmwhere">${esc(r.where)}</span>` : ""}${
              r.detail ? ` <span class="dim">${esc(r.detail)}</span>` : ""
            }</div>`
      }
      <div class="hmbuttons">${r.buttons.map(button).join("")}</div>
    </div>`;
  const heading = (label: string): string => `<div class="hmheading">${esc(label)}</div>`;
  const byCategory = (cats: HandCategory[]): string =>
    cats.map((c) => heading(c.label) + c.groups.flatMap((g) => g.rows.map(row)).join("")).join("");
  const holds = (groups: HandGroup[]): boolean =>
    hinted !== null && groups.some((g) => g.rows.some((r) => r.buttons.some((b) => b.option.id === hinted)));

  const category = menu.categories.find((c) => c.id === open.category);
  const shown = category?.groups.filter((g) => !category.tabs || g.id === open.subgroup) ?? [];
  const found = searching ? searchHandMenu(menu, open.query) : [];
  // Where the hinted option is out of sight, the way to it is outlined.
  const hintShown = small || holds(searching ? found.flatMap((c) => c.groups) : shown);

  let rows: string;
  if (menu.buttons === 0) rows = `<div class="hmempty">Nothing more to do by hand with this card.</div>`;
  else if (small) rows = byCategory(menu.categories);
  else if (searching) rows = found.length > 0 ? byCategory(found) : `<div class="hmempty">No action matches</div>`;
  else rows = shown.map((g) => (shown.length > 1 ? heading(g.label) : "") + g.rows.map(row).join("")).join("");

  // The pane's scroll belongs to what it lists, so the caller can tell a
  // repaint of the same list from a new one.
  const list = small ? "all" : searching ? `search:${open.query}` : `${open.category}:${open.subgroup ?? ""}`;
  const pane = `<div class="hmrows" id="handmenu-rows" data-hm-list="${esc(list)}">${rows}</div>`;

  const columns = menu.categories
    .map((c) => {
      const pressed = !searching && c.id === open.category;
      const hint = !hintShown && !pressed && holds(c.groups) ? " hinted" : "";
      return `<button class="hmcat${hint}" data-hm-cat="${c.id}" aria-pressed="${pressed}">
        <span>${esc(c.label)}</span><span class="hmcount">${c.count}</span></button>`;
    })
    .join("");
  const tabs = searching
    ? `<b>Search results</b>`
    : category?.tabs
      ? category.groups
          .map((g) => {
            const pressed = g.id === open.subgroup;
            const hint = !hintShown && !pressed && holds([g]) ? " hinted" : "";
            return `<button class="hmsub${hint}" data-hm-sub="${esc(g.id)}" aria-pressed="${pressed}">${esc(
              g.label,
            )} <span class="hmcount">${g.rows.length}</span></button>`;
          })
          .join("")
      : `<b>${esc(category?.label ?? "")}</b>`;

  const text = cardText(menu.card) ?? state.handPlay?.cards[menu.card]?.text ?? "";
  // A built card played by hand: the text that no tool here can do
  // (docs/hand-play-built-cards-design.md §12, question 1).
  const top = state.frames?.at(-1);
  const cantDo = top && "params" in top ? (top.params as Record<string, string>)["cantDo"] : undefined;
  return `
    <div class="handmenu${small ? " hmsmall" : ""}" id="handmenu">
      <div class="hmhead">
        ${cardImage(menu.card, "tiny")}
        <div class="hmcard">
          <div class="hmtitle">Playing by hand: <b>${esc(menu.card)}</b></div>
          ${cantDo ? `<div class="hmcant"><b>The tools can't do this:</b>\n${esc(cantDo)}</div>` : ""}
          ${mergedTextLine(menu, state, text)}
          ${text ? `<div class="hmtext" title="${esc(text)}">${esc(text)}</div>` : ""}
        </div>
        ${
          withDone
            ? `<button class="opt handdone${menu.done.id === hinted ? " hinted" : ""}" data-opt="${esc(menu.done.id)}"
                title="${esc(menu.done.label)}">Done with this card</button>`
            : ""
        }
      </div>
      ${
        small
          ? pane
          : `<div class="hmbody">
              <div class="hmcats" role="group" aria-label="Kinds of action">${columns}</div>
              <div class="hmpane">
                <div class="hmbar">
                  <div class="hmtabs">${tabs}</div>
                  <input id="handmenu-search" type="text" value="${esc(open.query)}" placeholder="Search all actions"
                         aria-label="Search all actions" autocomplete="off" spellcheck="false" />
                  <button class="hmclear" data-hm-clear="1" title="Clear the search" aria-label="Clear the search"${
                    open.query === "" ? " disabled" : ""
                  }>✕</button>
                </div>
                ${pane}
              </div>
            </div>`
      }
    </div>`;
}
