/**
 * What dropping a hand card on a target does. It plays the card only when
 * one play fits; with several (Basic and Superior on one minion, say) the
 * player picks in the card's own menu.
 */

import type { LegalOption } from "../engine/index.ts";
import { builtPlays } from "./byhandplays.ts";
import { narrowPlays } from "./render.ts";

/** Which table entities an option is aimed at (minion ids and seat ids). */
export function targetsOf(o: LegalOption): string[] {
  if (o.kind !== "playCard") return [];
  return [...(o.minion ? [o.minion] : []), ...Object.values(o.params)];
}

/** `submit` an option, open the card's `menu` with these answers already
 *  given, or do nothing. `legal` is whether the target was lit for the drag. */
export type DropChoice = { submit: string } | { menu: Record<string, string> } | null;

export function dropChoice(all: LegalOption[], target: string, legal: boolean): DropChoice {
  // A drop never plays by hand: by-hand options don't count beside built
  // ones, and a card with nothing else opens its menu
  // (docs/hand-play-built-cards-design.md §8).
  const plays = builtPlays(all);
  if (plays.length === 0 && all.length > 0) {
    return legal || all.length === 1 || all.some((o) => targetsOf(o).includes(target)) ? { menu: {} } : null;
  }
  const matches = plays.filter((o) => targetsOf(o).includes(target));
  if (matches.length === 1) return { submit: matches[0]!.id };
  // A lone untargeted play can be dropped anywhere sensible.
  if (matches.length === 0 && plays.length === 1) return { submit: plays[0]!.id };
  if (matches.length === 0) return legal && plays.length > 1 ? { menu: {} } : null;
  // Where one of the menu's own answers leaves exactly these plays, give it.
  const keys = new Set(["minion", ...matches.flatMap((o) => (o.kind === "playCard" ? Object.keys(o.params) : []))]);
  for (const key of keys) {
    const kept = narrowPlays(plays, { [key]: target });
    if (kept.length === matches.length && kept.every((o) => matches.includes(o))) {
      return { menu: kept.length < plays.length ? { [key]: target } : {} };
    }
  }
  return { menu: {} };
}
