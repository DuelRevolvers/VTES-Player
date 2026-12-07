/**
 * The words for why a hand card can't be played
 * (docs/meialua-ideas-design.md §4.6).
 *
 * The engine records a code and sometimes a detail; this is the one place
 * they become a sentence. Pure, so it is tested without a DOM.
 */

import type { Refusal, RefusalCode } from "../engine/refusals.ts";
import { disciplineName } from "../cards/catalog.ts";

/** "innerCircle" → "Inner Circle", "camarilla" → "Camarilla". */
function titleCase(word: string): string {
  const spaced = word.replace(/([a-z])([A-Z])/g, "$1 $2");
  return spaced.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Each alternative of an "a or b" detail, in title case. */
function names(detail: string): string {
  return detail
    .split(" or ")
    .map((d) => titleCase(d.trim()))
    .join(" or ");
}

/** "superior ani and for" → "superior Animalism and Fortitude";
 *  "basic obf or pre or pro" → "Obfuscate, Presence or Protean". */
function disciplines(detail: string): string {
  const [level, ...rest] = detail.split(" ");
  const body = rest.join(" ");
  const joiner = body.includes(" and ") ? " and " : " or ";
  const list = body
    .split(joiner)
    .map((c) => disciplineName(c.trim()));
  const words =
    list.length > 2 ? `${list.slice(0, -1).join(", ")}${joiner}${list[list.length - 1]}` : list.join(joiner);
  return level === "superior" ? `superior ${words}` : words;
}

/** One sentence per code. A detail is used only where it makes the
 *  sentence more useful; every code reads correctly without one. */
export const REFUSAL_TEXT: Record<RefusalCode, (r: Refusal) => string> = {
  window: () => "You can't play this card at this point in the turn.",
  actor: () => "None of your minions can play this card now.",
  discipline: (r) => (r.detail ? `Needs ${disciplines(r.detail)}.` : "Needs a Discipline no minion of yours has."),
  clan: (r) => (r.detail ? `Needs clan ${names(r.detail)}.` : "Needs a clan no minion of yours has."),
  sect: (r) => (r.detail ? `Needs sect ${names(r.detail)}.` : "Needs a sect no minion of yours has."),
  title: (r) =>
    r.detail === "any title"
      ? "Needs a titled vampire."
      : r.detail
        ? `Needs the title ${names(r.detail)}.`
        : "Needs a title no vampire of yours has.",
  capacity: (r) => (r.detail ? `Needs capacity ${r.detail}.` : "No vampire of yours has the capacity it needs."),
  cost: () => "You can't pay its cost.",
  target: () => "It has no legal target.",
  limit: () => "Its limit is used up.",
  barred: () => "A card in play forbids it.",
  other: () => "You can't play this card now.",
};

/** The sentence for a refusal. */
export function refusalText(r: Refusal): string {
  return REFUSAL_TEXT[r.code](r);
}
