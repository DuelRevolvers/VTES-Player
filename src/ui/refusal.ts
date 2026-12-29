/**
 * The words for why a hand card can't be played
 * (docs/meialua-ideas-design.md §4.6).
 *
 * The engine records a code and sometimes a detail; this is the one place
 * they become a sentence. Pure, so it is tested without a DOM.
 */

import type { Refusal, RefusalCode } from "../engine/refusals.ts";
import { RANGE_ALREADY_SET } from "../engine/state.ts";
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

/**
 * Why ONE version of a card isn't on offer, by code and detail (§4.6.2).
 * These are read only for a version, because a card's one reason can come
 * from one version of several.
 */
const VERSION_TEXT: Partial<Record<RefusalCode, Record<string, string>>> = {
  window: {
    "stealth not needed: no block attempt": "Needs stealth to matter: nobody is trying to block.",
    "stealth not needed": "Needs stealth to matter: the minion trying to block doesn't have enough intercept.",
    "intercept not needed: no block attempt": "Needs intercept to matter: nobody is trying to block.",
    "intercept not needed": "Needs intercept to matter: the minion trying to block already has enough.",
    "the block would fail anyway": "Not needed: the block would fail anyway.",
    "no block attempt": "Needs a minion that is trying to block.",
    "during a block attempt": "Can't be played while a minion is trying to block.",
    "not a bleed": "Needs a bleed action.",
    "a hunt that gains blood": "Needs a hunt that gains blood.",
    "no stealth": "Needs the acting minion to have stealth.",
    "cannot block this action": "Needs a minion that can still try to block this action.",
    "automatically passing": "This referendum passes automatically.",
    "before votes are cast": "Must be played before any votes are cast.",
    "before combat begins": "Must be played before combat begins.",
    "long range only": "Needs long range.",
    "close range only": "Needs close range.",
    "first round only": "Must be played in the first round.",
    "not in the first round": "Can't be played in the first round.",
    "strike already chosen": "Your strike is already chosen.",
    "only when choosing first": "Needs you to choose your strike first.",
    "not as an additional strike": "Can't be an additional strike.",
    "not during an additional strike": "Can't be played during an additional strike.",
    "only if combat would end": "Needs combat to be ending.",
    "only if combat is about to end": "Needs combat to be ending.",
    "no damage to prevent": "There's no damage to prevent.",
  },
  actor: {
    "the acting minion": "Only the acting minion can play it.",
    "a vampire other than the acting minion": "Needs a vampire other than the acting minion.",
    "the blocking minion": "Only the minion trying to block can play it.",
    "not the blocking minion": "The minion trying to block can't play it.",
    "a minion not attempting to block": "The minion trying to block can't play it.",
    "locked minion": "Needs a locked minion.",
    "unlocked vampire": "Needs an unlocked vampire.",
    "an unlocked vampire": "Needs an unlocked vampire.",
    vampire: "Needs a vampire.",
    "only a vampire not in this combat": "Needs a vampire that isn't in this combat.",
    "not the minion taking damage": "Only the minion taking damage can play it.",
  },
  limit: {
    "one limited bleed increase per action": "Only one limited bleed increase is allowed each action.",
    "one bleed a turn": "A minion can bleed only once each turn.",
    "once each turn at superior": "Its superior can be played only once each turn.",
    "one at superior each action": "Its superior can be played only once each action.",
    "one at superior each combat": "Its superior can be played only once each combat.",
    "one at superior each round": "Its superior can be played only once each round.",
    "one aim each strike": "Only one aim card is allowed for each strike.",
    "one limited additional strike each round": "Only one limited source of additional strikes is allowed each round.",
  },
  barred: {
    "only hand strikes this round": "Only hand strikes can be used this round.",
    "combat cannot end": "Strikes that end combat can't be used now.",
    "combat cannot end this round": "Strikes that end combat can't be used this round.",
    "no additional strikes this round": "Additional strikes can't be used this round.",
    "no strike left to choose this round": "There's no strike left to choose this round.",
    "cannot maneuver": "This minion can't maneuver now.",
    "cannot press to continue": "This minion can't press to continue combat.",
    "cannot press to end combat": "This minion can't press to end combat.",
    "minions cannot unlock": "Minions can't unlock during this action.",
    "this damage": "This damage can't be prevented.",
    [RANGE_ALREADY_SET]: "The range is already set this round.",
  },
  other: {
    "already at close range": "The range is already close.",
    "already at long range": "The range is already long.",
    "only to end combat": "It can only end combat, and combat isn't set to continue.",
    "only to continue combat": "It can only continue combat, and combat is already set to continue.",
    "needs flight": "Needs a minion with flight.",
    "the opposing minion must not have flight": "Needs an opposing minion without flight.",
    "needs more blood than the opposing vampire": "Needs more blood than the opposing vampire.",
    "needs a hand strike": "Needs a hand strike.",
  },
};

/** The sentence for a version that isn't on offer, or null when the reason
 *  says too little to be worth a line: a wrong or empty one is worse. */
export function versionRefusalText(r: Refusal): string | null {
  const known = r.detail === undefined ? undefined : VERSION_TEXT[r.code]?.[r.detail];
  if (known !== undefined) return known;
  // Only the minions that can play the card now were asked. A locked one may
  // have the Discipline, so the sentence mustn't say that nobody does.
  if (r.code === "discipline" && r.detail) {
    return `${refusalText(r).slice(0, -1)} on a minion that can play it now.`;
  }
  return r.code === "window" || r.code === "actor" || r.code === "other" ? null : refusalText(r);
}
