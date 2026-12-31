/**
 * The selection panel's model (docs/selection-panel-design.md). A choice that
 * combines players, minions, or cards is one row for each, instead of a
 * button for each combination.
 *
 * Pure, and built FROM the options: a draft is answered by looking it up
 * among them. Nothing here builds an option id, so a draft that isn't legal
 * has no id and can't be confirmed. All text is plain; the caller escapes it.
 */

import type { DecisionPoint, GameState, LegalOption, SeatId } from "../engine/index.ts";
import { capacityOf } from "../engine/index.ts";
import { cardSpecs } from "../cards/effects/cards.ts";
import { chosenSeatBurn, effectOnChosen } from "../cards/effects/chosenseats.ts";
import { parseAlloc } from "../cards/effects/compile.ts";
import type { EffectPrimitive } from "../cards/effects/spec.ts";
import { exitOption } from "./bars.ts";
import { cardText } from "./cardinfo.ts";
import { findCard, seatNote, seatsFromYou, shortNames } from "./choices.ts";

/** Row id → how many: 1 for a selected row, or the points on it. */
export type Draft = Readonly<Record<string, number>>;

/** Which list of ids the options differ in. */
export type SelectionList = "seats" | "minions" | "pick" | "alloc" | "equip";

/** One set of options that agree on everything but the list. An allocation
 *  that also asks who benefits (Camarilla's Iron Fist) has one for each. */
export interface SelectionContext {
  key: string;
  /** What the rest of the option says ("Bob gains"), or "". */
  label: string;
  /** The points to allocate, or 0. */
  points: number;
  /** Every row's id, in the order the engine lists them. */
  ids: string[];
  drafts: Draft[];
  /** `draftKey` → the id of the option that is that draft. */
  legal: Map<string, string>;
}

export interface Selection {
  /** Stable for one decision. */
  key: string;
  list: SelectionList;
  /** The minion that takes the equipment. */
  actor: string | null;
  contexts: SelectionContext[];
  /** The options the panel answers. */
  options: Set<string>;
}

// ---------------------------------------------------------------------------
// The options, by shape
// ---------------------------------------------------------------------------

/** Order-independent, so a draft made by hand equals the engine's. */
export function draftKey(draft: Draft): string {
  return Object.entries(draft)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, n]) => `${id}=${n}`)
    .join(",");
}

const sizeOf = (draft: Draft): number => Object.values(draft).filter((n) => n > 0).length;
const totalOf = (draft: Draft): number => Object.values(draft).reduce((a, n) => a + n, 0);

const LISTS = ["seats", "minions", "pick"] as const;
const splitIds = (list: string): string[] => list.split(",").filter(Boolean);

interface Entry {
  option: LegalOption;
  list: SelectionList;
  /** Options with one `group` differ only in the list and in `rest`. */
  group: string;
  actor: string | null;
  spelled: string;
  draft: Draft;
  rest: Array<[string, string]>;
}

function entryOf(o: LegalOption): Entry | null {
  const set = (ids: readonly string[]): Draft => Object.fromEntries(ids.map((id) => [id, 1]));
  if (o.kind === "takeAction") {
    if (o.action !== "equip" || !o.equipFrom || !o.equipCards) return null;
    // Which minion they come from follows from the cards.
    return {
      option: o, list: "equip", group: `equip:${o.minion}`, actor: o.minion,
      spelled: "", draft: set(o.equipCards), rest: [],
    };
  }
  if (o.kind !== "chooseTerms" && o.kind !== "answerChoice") return null;
  const params: Record<string, string> = o.params;
  const restOf = (list: string): Array<[string, string]> =>
    Object.entries(params)
      .filter(([k]) => k !== list)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const base = { option: o, actor: null };
  if (o.kind === "chooseTerms" && params["alloc"]) {
    const spelled = params["alloc"];
    return {
      ...base, list: "alloc", group: `${o.kind}:alloc`, spelled,
      draft: Object.fromEntries(parseAlloc(spelled)), rest: restOf("alloc"),
    };
  }
  const list = LISTS.find((k) => params[k] !== undefined);
  if (!list) return null;
  const spelled = params[list]!;
  const ids = list === "pick" && spelled === "none" ? [] : splitIds(spelled);
  return { ...base, list, group: `${o.kind}:${list}`, spelled, draft: set(ids), rest: restOf(list) };
}

/** The terms beside a list that ask something else. One that repeats the list
 *  (`wounds`), names everyone it leaves out (`others`), or is the same for
 *  every option doesn't. */
function secondChoices(entries: readonly Entry[]): Set<string> {
  const everyId = [...new Set(entries.flatMap((e) => Object.keys(e.draft)))];
  const follows = (e: Entry, value: string): boolean => {
    if (value === e.spelled) return true;
    const ids = splitIds(value);
    const leftOut = everyId.filter((id) => !e.draft[id]);
    return ids.length === leftOut.length && ids.every((id) => leftOut.includes(id));
  };
  const values = new Map<string, Array<[Entry, string]>>();
  for (const e of entries) for (const [k, v] of e.rest) values.set(k, [...(values.get(k) ?? []), [e, v]]);
  const out = new Set<string>();
  for (const [key, of] of values) {
    const same = of.length === entries.length && new Set(of.map(([, v]) => v)).size === 1;
    if (!same && !of.every(([e, v]) => follows(e, v))) out.add(key);
  }
  return out;
}

/** "Bob gains; allocate Alice=1,…" → "Bob gains". */
function contextLabel(e: Entry): string {
  if (e.list !== "alloc") return e.rest.map(([, v]) => v).join(", ");
  return e.option.label
    .replace(e.spelled, "")
    .replace(/;?\s*allocate:?\s*$/i, "")
    .replace(/[:;\s]+$/, "")
    .trim();
}

/** Every selection in a decision. Read from the options alone. */
export function selectionsOf(dp: DecisionPoint | null): Selection[] {
  const groups = new Map<string, Entry[]>();
  for (const o of dp?.options ?? []) {
    const e = entryOf(o);
    if (e) groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  }
  const out: Selection[] = [];
  for (const [key, entries] of groups) {
    // Beside a split, every other term is one: who gains, or who loses.
    const list = entries[0]!.list;
    const second = list === "alloc" ? null : secondChoices(entries);
    const contexts = new Map<string, SelectionContext>();
    for (const entry of entries) {
      const rest = entry.rest.filter(([k]) => second === null || second.has(k));
      const e = { ...entry, rest };
      const ctxKey = rest.map(([k, v]) => `${k}=${v}`).join(";");
      let ctx = contexts.get(ctxKey);
      if (!ctx) {
        ctx = {
          key: ctxKey,
          label: rest.length === 0 ? "" : contextLabel(e),
          points: e.list === "alloc" ? totalOf(e.draft) : 0,
          ids: [],
          drafts: [],
          legal: new Map(),
        };
        contexts.set(ctxKey, ctx);
      }
      // A second option for one draft stays a button: nothing here could
      // tell the two apart.
      if (ctx.legal.has(draftKey(e.draft))) continue;
      ctx.legal.set(draftKey(e.draft), e.option.id);
      ctx.drafts.push(e.draft);
      for (const id of Object.keys(e.draft)) if (!ctx.ids.includes(id)) ctx.ids.push(id);
    }
    // One at a time isn't a combination: "Choose a Methuselah" stays a row
    // of buttons.
    const kept = [...contexts.values()].filter((c) => list === "alloc" || c.drafts.some((d) => sizeOf(d) > 1));
    if (kept.length === 0) continue;
    out.push({
      key,
      list,
      actor: entries[0]!.actor,
      contexts: kept,
      options: new Set(kept.flatMap((c) => [...c.legal.values()])),
    });
  }
  return out;
}

/** The selection that opens by itself: every option belongs to it, except
 *  the one that moves on. */
export function autoSelection(
  dp: DecisionPoint | null,
  selections: readonly Selection[] = selectionsOf(dp),
): Selection | null {
  if (!dp || selections.length !== 1) return null;
  const exit = exitOption(dp);
  return dp.options.every((o) => selections[0]!.options.has(o.id) || o === exit) ? selections[0]! : null;
}

// ---------------------------------------------------------------------------
// The draft
// ---------------------------------------------------------------------------

/** Whether some legal option holds this draft and one more of `id`. */
export function canAdd(ctx: SelectionContext, draft: Draft, id: string): boolean {
  const next = { ...draft, [id]: (draft[id] ?? 0) + 1 };
  return ctx.drafts.some((d) => Object.entries(next).every(([k, n]) => (d[k] ?? 0) >= n));
}

/** One more of `id`, or one less. An addition that leads nowhere changes
 *  nothing. */
export function changeDraft(ctx: SelectionContext, draft: Draft, id: string, by: 1 | -1): Draft {
  if (by === 1 && !canAdd(ctx, draft, id)) return draft;
  const { [id]: had = 0, ...others } = draft;
  const n = had + by;
  return n > 0 ? { ...others, [id]: n } : others;
}

/** The option that is this draft, or null when none is. */
export function optionFor(ctx: SelectionContext, draft: Draft): string | null {
  return ctx.legal.get(draftKey(draft)) ?? null;
}

/** Where an option is in the panel: its context and its draft. */
export function draftOf(selection: Selection, optionId: string): { context: string; draft: Draft } | null {
  for (const c of selection.contexts) {
    for (const d of c.drafts) if (optionFor(c, d) === optionId) return { context: c.key, draft: d };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

export interface SelectionRow {
  id: string;
  name: string;
  /** "your prey" and the like. */
  tag: string | null;
  sub: string | null;
  /** The card to draw, or null for a player or a face-down card. */
  scan: string | null;
  seat: SeatId | null;
  pool: number;
  /** Pool gained (or burned, below 0) when chosen, or for each point; null
   *  when the card moves no pool. */
  amount: number | null;
  /** The same for a player who isn't chosen. */
  otherwise: number | null;
}

export interface SelectionModel {
  selection: Selection;
  context: SelectionContext;
  /** Each context as the player reads it, in the selection's order. */
  contexts: Array<{ key: string; label: string }>;
  /** The card's name, or what the minion does. */
  name: string;
  /** The card whose scan the header shows on hover. */
  card: string | null;
  question: string;
  rule: string;
  groups: Array<{ label: string; note: string | null; rows: SelectionRow[] }>;
}

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const word = (n: number): string => NUMBERS[n] ?? String(n);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Built on first use: one name → its first effect. */
let effects: Map<string, EffectPrimitive | undefined> | null = null;
function effectOf(cardName: string): EffectPrimitive | null {
  effects ??= new Map(cardSpecs.map((s) => [s.name, s.modes[0]?.effects[0]]));
  return effects.get(cardName) ?? null;
}

/** How many rows a legal draft can have. `none`: choosing nobody is legal. */
function sizes(ctx: SelectionContext): { none: boolean; min: number; max: number } {
  const all = ctx.drafts.map(sizeOf);
  const some = all.filter((n) => n > 0);
  return { none: all.includes(0), min: Math.min(...some), max: Math.max(...some) };
}

function howMany(ctx: SelectionContext): string {
  const { none, min, max } = sizes(ctx);
  if (none) return max === ctx.ids.length ? "any number, or none" : `up to ${word(max)}`;
  if (min === max) return word(min);
  return max === ctx.ids.length ? `${word(min)} or more` : `${word(min)} to ${word(max)}`;
}

const NOUN: Record<SelectionList, string> = {
  seats: "Methuselah",
  minions: "minion",
  pick: "card",
  alloc: "Methuselah",
  equip: "card",
};

/** What kind of equipment the card says it is. */
function equipmentKind(name: string): string {
  const text = cardText(name) ?? "";
  const first = text.split("\n")[0]!;
  const gun = /^(?:unique )?weapon[:,] gun\b/i.test(first);
  const melee = /^(?:unique )?melee weapon\b/i.test(first);
  const weapon = /^(?:unique )?weapon\b/i.test(first);
  const kind = gun ? "Weapon: gun" : melee ? "Melee weapon" : weapon ? "Weapon" : "Equipment";
  return /^unique\b/i.test(first) ? `${kind}, unique` : kind;
}

function rowOf(
  id: string,
  selection: Selection,
  state: GameState,
  you: SeatId | null,
  names: ReadonlyMap<string, string>,
  seatWords: (seat: SeatId) => Pick<SelectionRow, "sub" | "amount" | "otherwise">,
): SelectionRow {
  const plain = { tag: null, pool: 0, amount: null, otherwise: null };
  const seat = selection.list === "seats" || selection.list === "alloc" ? state.seats.find((s) => s.id === id) : undefined;
  if (seat) {
    return {
      id, name: id === you ? "You" : id, tag: seatNote(state, you, id), scan: null, seat: id,
      pool: seat.pool, ...seatWords(id),
    };
  }
  const c = findCard({ state, viewer: you }, id);
  if (c && c.name === null) return { ...plain, id, name: "A face-down card", sub: null, scan: null, seat: c.seat };
  // A library card isn't on the table: the engine names it in the option
  // that picks it alone.
  const name = c?.name ?? names.get(id) ?? "A card";
  const m = c?.minion;
  const facts = m
    ? [
        m.kind === "vampire" ? (m.clan ?? "Vampire") : "Ally",
        m.kind === "vampire" ? `capacity ${capacityOf(m)}` : `${m.blood} life`,
        ...(m.inTorpor ? ["in torpor"] : m.locked ? ["locked"] : []),
      ].join(", ")
    : selection.list === "equip"
      ? equipmentKind(name)
      : null;
  return { ...plain, id, name, sub: facts, scan: c?.name ?? names.get(id) ?? null, seat: c?.seat ?? null };
}

/**
 * The panel for one selection, in words. `contextKey` picks one of its
 * contexts; null, or one that isn't there, is the first.
 */
export function selectionModel(
  selection: Selection,
  dp: DecisionPoint,
  state: GameState,
  you: SeatId | null,
  contextKey: string | null = null,
): SelectionModel {
  const { list } = selection;
  const context = selection.contexts.find((c) => c.key === contextKey) ?? selection.contexts[0]!;
  const top = [...state.frames].reverse();
  const vote = top.find((f) => f.kind === "referendum");
  const ask = top.find((f) => f.kind === "choice");
  const card =
    dp.window === "choice" && ask?.kind === "choice"
      ? ask.cardName
      : vote?.kind === "referendum" && list !== "equip"
        ? vote.cardName
        : null;
  const effect = card && list !== "equip" ? effectOf(card) : null;

  // The same key names the seats that lose on one card and those that gain
  // on another, so the card's own seat map says which way the points go.
  const map = vote?.kind === "referendum" ? vote.seatMap : undefined;
  const sign = list !== "alloc" ? 0 : map?.gainers?.key === "alloc" ? 1 : map?.losers?.key === "alloc" ? -1 : 0;
  const seatWords = (seat: SeatId): Pick<SelectionRow, "sub" | "amount" | "otherwise"> => {
    if (list === "alloc") {
      const pool = state.seats.find((s) => s.id === seat)!.pool;
      return { sub: `${pool} pool`, amount: sign === 0 ? null : sign, otherwise: null };
    }
    if (effect?.kind !== "refChooseSeatsBurn") return { sub: null, amount: null, otherwise: null };
    const burn = chosenSeatBurn(effect, state, seat);
    const all = effect.everySeatBurns ?? 0;
    const other = (effect.othersGain ?? 0) - all;
    return { sub: burn.reason, amount: -(burn.amount + all), otherwise: other === 0 ? null : other };
  };

  const names = new Map<string, string>();
  for (const o of dp.options) {
    const e = entryOf(o);
    if (e && o.kind === "answerChoice" && o.card && sizeOf(e.draft) === 1) names.set(Object.keys(e.draft)[0]!, o.card);
  }
  const rows = context.ids.map((id) => rowOf(id, selection, state, you, names, seatWords));
  const actor = selection.actor === null ? null : findCard({ state, viewer: you }, selection.actor);
  const bearers = state.seats.flatMap((s) => s.minions).filter((m) => m.attached.some((p) => context.ids.includes(p.card.id)));
  const short = shortNames(state, [...rows.map((r) => r.name), ...bearers.map((m) => m.name), actor?.name ?? null]);
  for (const r of rows) {
    // The scan keeps the full name: it finds the picture.
    r.name = short(r.name);
    if (r.sub) r.sub = short(r.sub);
  }

  const order = seatsFromYou(state, you);
  const at = (r: SelectionRow): number => (r.seat === null ? order.length : order.indexOf(r.seat));
  const sorted = [...rows].sort((a, b) => at(a) - at(b));
  const groups: SelectionModel["groups"] =
    list === "equip"
      ? bearers.map((m) => ({
          label: `On ${short(findCard({ state, viewer: you }, m.id)?.name ?? "a face-down card")}`,
          note: null,
          rows: rows.filter((r) => m.attached.some((p) => p.card.id === r.id)),
        }))
      : list === "minions" && rows.every((r) => r.seat !== null)
        ? order
            .map((seat) => ({
              label: seat === you ? "You" : seat,
              note: seatNote(state, you, seat),
              rows: rows.filter((r) => r.seat === seat),
            }))
            .filter((x) => x.rows.length > 0)
        : [{ label: "", note: null, rows: sorted }];

  const actorName = actor?.name ? short(actor.name) : "This minion";
  const { min } = sizes(context);
  const does = effect ? effectOnChosen(effect) : null;
  const each = does ?? (sign === 0 ? null : `Each ${sign > 0 ? "gains" : "burns"} 1 pool for each point.`);
  const points = `${context.points} point${context.points === 1 ? "" : "s"}`;
  const words: Record<SelectionList, [question: string, rule: string]> = {
    seats: ["Which Methuselahs are chosen?", `Choose ${howMany(context)}.`],
    minions: ["Which minions are chosen?", `Choose ${howMany(context)}.`],
    pick: ["Which cards do you take?", `Choose ${howMany(context)}.`],
    alloc: [
      context.points === 1 ? "Who gets the point?" : `How are the ${points} allocated?`,
      `Allocate ${points} among ${word(min)} or more ${
        state.seats.some((s) => !s.ousted && !context.ids.includes(s.id)) ? "other " : ""
      }Methuselahs.`,
    ],
    equip: [`Which equipment does ${actorName} take?`, "Select one or more cards from one minion."],
  };
  const [question, rule] = words[list];
  return {
    selection,
    context,
    contexts: selection.contexts.map((c) => ({
      key: c.key,
      label: you !== null && c.label === `${you} gains` ? "You gain" : c.label,
    })),
    name: list === "equip" ? `${actorName}: equip from another minion` : (card ?? "Your choice"),
    card: card !== null && cardText(card) !== null ? card : null,
    question,
    rule: list === "equip" || !each ? rule : `${rule} ${each}`,
    groups,
  };
}

/** "14 → 10": pool before and after. */
const poolMove = (pool: number, change: number): string => `${pool} → ${Math.max(0, pool + change)}`;

/** What the draft does to one row's player, or null. */
export function rowResult(row: SelectionRow, draft: Draft, points: boolean): { text: string; detail: string } | null {
  const n = draft[row.id] ?? 0;
  if (points) {
    if (row.amount === null || n === 0) return null;
    const change = row.amount * n;
    return { text: `${poolMove(row.pool, change)} pool${row.pool + change <= 0 ? ", ousted" : ""}`, detail: "" };
  }
  // A player who gains by not being chosen is shown as the draft stands.
  const change = n === 0 && row.otherwise !== null ? row.otherwise : row.amount;
  if (change === null) return null;
  return {
    text: `${change < 0 ? "Burns" : "Gains"} ${Math.abs(change)} pool`,
    detail: `${poolMove(row.pool, change)}${row.pool + change <= 0 ? ", ousted" : ""}`,
  };
}

export interface DraftStatus {
  /** What the draft does, or what's missing. */
  summary: string;
  /** Why the gray rows can't be added, or "". */
  note: string;
  /** The option that Confirm sends, or null while there is none. */
  option: string | null;
}

export function draftStatus(model: SelectionModel, draft: Draft): DraftStatus {
  const { context, selection } = model;
  const { list } = selection;
  const rows = model.groups.flatMap((g) => g.rows);
  const picked = rows.filter((r) => (draft[r.id] ?? 0) > 0);
  const option = optionFor(context, draft);
  const { min, max } = sizes(context);
  const noun = NOUN[list];
  const least = `Select at least ${word(min)} ${noun}${min === 1 ? "" : "s"}.`;

  const pool = picked.length > 0 && picked.every((r) => r.amount !== null);
  const amounts = picked
    .map((r) => {
      const change = r.amount! * (list === "alloc" ? draft[r.id]! : 1);
      const verb = change < 0 ? "burn" : "gain";
      return `${r.name} ${verb}${r.name === "You" ? "" : "s"} ${Math.abs(change)}`;
    })
    .join(", ");

  if (list === "alloc") {
    const left = context.points - totalOf(draft);
    const told = picked.length === 0
      ? ""
      : `${pool ? amounts : picked.map((r) => `${r.name}: ${draft[r.id]}`).join(", ")}. `;
    const stuck = left > 0 && picked.some((r) => !canAdd(context, draft, r.id));
    return {
      summary: `${told}${
        left > 0
          ? `${left} of ${context.points} points left to allocate.`
          : `All ${context.points} points allocated.`
      }`,
      note: stuck && min > 1 ? `The points must go to at least ${word(min)} ${noun}s.` : "",
      option,
    };
  }

  if (picked.length === 0) {
    return {
      summary: option === null ? least : `No ${noun} is chosen. You can confirm this.`,
      note: "",
      option,
    };
  }
  const summary = `${pool ? `${amounts} pool` : picked.map((r) => r.name).join(", ")}.${option === null ? ` ${least}` : ""}`;
  const gray = rows.filter((r) => !draft[r.id] && !canAdd(context, draft, r.id));
  if (gray.length === 0) return { summary, note: "", option };
  const notes: string[] = [];
  const groupOf = (r: SelectionRow): number => model.groups.findIndex((g) => g.rows.includes(r));
  if (list === "equip" && gray.some((r) => groupOf(r) !== groupOf(picked[0]!))) {
    notes.push(
      `All the equipment must come from one minion. To take from ${
        model.groups.length === 2 ? "the other" : "another"
      } minion, clear your selection.`,
    );
  }
  if (list === "equip" && gray.some((r) => groupOf(r) === groupOf(picked[0]!))) {
    // Two cards that say a minion can have only one of them.
    notes.push("One minion can’t have the gray card and what you selected.");
  }
  if (list !== "equip") {
    notes.push(
      picked.length === max
        ? `${capital(word(max))} of ${word(max)} selected. To change one, clear it first.`
        : "The gray rows can’t be added to this selection.",
    );
  }
  return { summary, note: notes.join(" "), option };
}
