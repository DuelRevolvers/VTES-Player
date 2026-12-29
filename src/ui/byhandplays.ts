/**
 * Built cards played by hand, as the table draws them
 * (docs/hand-play-built-cards-design.md §8).
 *
 * A by-hand option claims only that you may play the card and apply its
 * effect yourself. So everything that speaks about the built card (the glow,
 * the playable row, counts, drops, hints) asks `builtPlays`, and only the
 * card's own menu shows the rest.
 */

import { playedByHand, type LegalOption } from "../engine/index.ts";

export function isByHand(o: LegalOption): boolean {
  return o.kind === "playCard" && playedByHand(o.params);
}

/** `plays` without the by-hand ones. */
export function builtPlays<T extends LegalOption>(plays: readonly T[]): T[] {
  return plays.filter((o) => !isByHand(o));
}

/** What every by-hand variant starts with (`hand-play` on Vox Senis). */
const HAND_STEM = /^hand(?:-play)?(?:-|$)/;

/**
 * A by-hand play as its group of the card menu words it: the mark and the
 * variant's stem are plumbing. The ID is the option's own.
 */
export function asByHandChoice(o: LegalOption): LegalOption {
  if (o.kind !== "playCard") return o;
  const { byHand: _mark, variant, ...params } = o.params;
  return {
    ...o,
    params: variant === undefined ? params : { ...params, variant: variant.replace(HAND_STEM, "") },
  };
}
