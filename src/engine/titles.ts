/**
 * The title rule (p. 39), on its own so that a bot can ask it of the
 * minions in its `PlayerView` without importing the engine's derived reads.
 * Everything here is a question about one face-up vampire.
 * docs/anarchs-design.md §8.2
 */
import type { MinionState, Sect, VampireTitle } from "./state.ts";
import { TITLE_SECT } from "./state.ts";

/**
 * Can a minion of `sect` have `title`? "A vampire must belong to the
 * appropriate sect to receive a title" (p. 39), and which sect that is, is
 * `TITLE_SECT` (pp. 39–40). Independent votes are tied to none. A minion
 * with no sect at all is a test fixture (or an Imbued, who holds no title),
 * so it isn't refused.
 */
export function titleFitsSect(sect: Sect | null | undefined, title: VampireTitle): boolean {
  const needs = TITLE_SECT[title];
  return needs === null || sect === null || sect === undefined || sect === needs;
}

/**
 * THE title this vampire has, for every rule and card that asks: its votes,
 * its ballots, its city, "requires a prince", "a titled vampire", "a
 * non-titled vampire".
 *
 * "If a vampire with a title changes clans or sects to a clan or sect
 * inappropriate for their title, they lose the benefit of the title until
 * their clan or sect changes appropriately" (p. 39). So the title stays on
 * the minion (`title`) and is DORMANT, and a vampire "counts as untitled if
 * he has a dormant title" [ANK 20190211]. Derived, so a second sect change
 * gives it back with no bookkeeping. A contested title is off the vampire
 * (`titleContest`, p. 18), so that answers null here too.
 */
export function effectiveTitle(m: Pick<MinionState, "title" | "sect">): VampireTitle | null {
  return m.title !== null && m.title !== undefined && titleFitsSect(m.sect, m.title) ? m.title : null;
}
