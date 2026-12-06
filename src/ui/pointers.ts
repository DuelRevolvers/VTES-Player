/**
 * SMALLER HELPERS (docs/meialua-ideas-design.md §3.9): which table cards an
 * option is about, and whose they are.
 *
 * An option button that names a minion outlines that minion while it is
 * hovered, and a play menu groups its targets by the seat that controls
 * them. Both read the ids the way `resolveId` in `render.ts` does: a value
 * is a table card when the table holds a card with that id, and anything
 * else (a number, a clan, a seat) is left alone. Nothing here works out a
 * rule; it only finds cards the option already names.
 */

import type { GameState, LegalOption } from "../engine/index.ts";
import { isFaceDown } from "../engine/index.ts";

/** The seat controlling a table card (a minion, a card attached to one, a
 *  card in play, an uncontrolled vampire), or null when `id` names none. */
export function tableOwner(state: GameState, id: string): string | null {
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.id === id) return s.id;
      if (m.attached.some((p) => p.card.id === id)) return s.id;
    }
    if (s.permanents.some((p) => p.card.id === id)) return s.id;
    if (s.uncontrolled.some((u) => u.card.id === id)) return s.id;
  }
  return null;
}

/** A table card's name for its scan, or null when it is face down to
 *  this viewer or is no table card. */
export function tableCardName(state: GameState, id: string): string | null {
  for (const s of state.seats) {
    for (const m of s.minions) {
      if (m.id === id) return isFaceDown(m) ? null : m.name;
      for (const p of m.attached) if (p.card.id === id) return isFaceDown(p.card) ? null : p.card.name;
    }
    for (const p of s.permanents) if (p.card.id === id) return isFaceDown(p.card) ? null : p.card.name;
    for (const u of s.uncontrolled) if (u.card.id === id) return isFaceDown(u.card) ? null : u.card.name;
  }
  return null;
}

/**
 * Every table card the option names, in the order met: its own fields (a
 * minion, a source, a target) and then its params. A hand card or a seat is
 * not on the table and is left out.
 */
export function optionTargets(o: LegalOption, state: GameState): string[] {
  const out: string[] = [];
  const consider = (v: unknown): void => {
    if (typeof v !== "string" || out.includes(v)) return;
    if (tableOwner(state, v) !== null) out.push(v);
  };
  const rec = o as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(rec)) {
    if (k === "id" || k === "label" || k === "kind") continue;
    if (k === "params" && v && typeof v === "object") {
      for (const p of Object.values(v as Record<string, unknown>)) consider(p);
      continue;
    }
    consider(v);
  }
  // `castVote` names a card by `card:<id>`.
  if (o.kind === "castVote" && o.source.startsWith("card:")) consider(o.source.slice(5));
  return out;
}

/**
 * Group values by the seat controlling the table card each one names, in
 * table order, values that name no table card last under null. Returns one
 * group when grouping would say nothing: every value under one seat, or
 * none naming a table card.
 */
export function groupByOwner<T>(
  values: readonly T[],
  idOf: (t: T) => string,
  state: GameState,
): Array<{ seat: string | null; items: T[] }> {
  const by = new Map<string | null, T[]>();
  for (const v of values) {
    const seat = tableOwner(state, idOf(v));
    by.set(seat, [...(by.get(seat) ?? []), v]);
  }
  if (by.size <= 1) return [{ seat: by.keys().next().value ?? null, items: [...values] }];
  const order = [...state.seats.map((s) => s.id), null];
  return order.filter((s) => by.has(s)).map((seat) => ({ seat, items: by.get(seat)! }));
}
