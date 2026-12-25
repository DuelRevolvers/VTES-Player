/**
 * Whom an action played by hand can be aimed at, read from its text
 * (docs/hand-play-design.md §9.9).
 *
 * An action is directed because of what it targets, not because of a printed
 * Ⓓ, which is "a reminder that the action is typically directed" (p. 25).
 * In hand play the engine doesn't know the target, so when the text allows
 * both, the player says at announcement whom the action is aimed at.
 *
 * It fails toward "either": every phrase that surely isn't such a target is
 * taken out, and whatever still names something keeps both ways. An offer
 * that's too wide is a choice the player can make correctly, and a missing
 * one isn't.
 */

/** A verb after "or" starts a second effect, so a noun phrase ends there. */
const VERB = "(?:Ⓓ|unlock|lock|burn|move|add|search|draw|gain|inflict|put|steal|remove|exchange|take|discard|to)";
const DET =
  "(?:an?|any|another|each(?: other)?|every|all|up to (?:one|two|three|\\d+)|one or more|(?:one|two|three|\\d+)(?! or\\b))";
/** The rest of a noun phrase: "ready Laibon", "ally or younger vampire". */
const NP = `(?:(?!\\b(?:and|to|from|for|then)\\b|\\bor ${VERB}\\b)[^.,;:#])*?`;
/** The same, and not across "on": "a contract on a minion you control" is a
 *  contract that another Methuselah may control. */
const NP_OWN = `(?:(?!\\b(?:and|to|from|for|then|on)\\b|\\bor ${VERB}\\b)[^.,;:#])*?`;
const OTHERS = "(?:another Methuselah|other Methuselahs|your (?:predator|prey)(?: or (?:predator|prey))?)";

/** What a count counts when it isn't a minion or a card in play. */
const QUANTITY =
  "(?:additional |unpreventable |aggravated |non-aggravated |environmental |non-unique |random |\\w+ )?" +
  "(?:blood|life|pool|cards?(?! (?:in play|on|played)\\b)|counters?|votes?|damage|levels?|points?|bleed|strength|stealth|intercept|transfers?)";

const re = (source: string): RegExp => new RegExp(source, "gi");

const PLURAL = "(?:minions|vampires|allies|retainers|locations|equipment|imbued)";
/** A target with no article: "unlock ready vampires", "burn target ally". */
const BARE = new RegExp(String.raw`\b(?:${PLURAL}|target (?:minion|vampire|ally|retainer|location|equipment|card))\b`, "i");

/** Phrases that never name another Methuselah's minion or card in play. */
const NEVER: readonly RegExp[] = [
  /\([^)]*\)/g,
  /"[^"]*"/g,
  // The card's header, its limits, and what a block does.
  /\bRequires [^.]*\./g,
  /\b(?:Only one|You may play only one|You can play only one) [^.]*\./gi,
  /\bA (?:minion|vampire) (?:can|may) have only one [^.]*\./gi,
  /\bDo not replace until [^.]*\./gi,
  /\bIf this action is blocked[^.]*\./gi,
  /(?:\bThis is )?\ba?\s*\+\d+ stealth action\b/gi,
  re(String.raw`\bas an? [^.;#]*?\baction\b`),
  // A search, and cards in your own hand, library, crypt, and regions.
  re(String.raw`\bsearch your (?:library|crypt|hand|ash heap)(?:,? (?:and|or) (?:library|crypt|hand|ash heap))* for ${DET} [^.,;#]*`),
  re(String.raw`\b${DET} ${NP_OWN}\b(?:in|from|of) your (?:hand|library|crypt|ash heap|(?:ready|uncontrolled|torpor) region)\b`),
  re(String.raw`\b${DET} ${NP_OWN}\byou control\b`),
  re(String.raw`\b(?:each|all|any|one|another) of your ${NP}(?=\b(?:gets?|gains?|has|have|and|to)\b|[.,;'])`),
  // Who acts: "older vampires with Presence [pre] can …".
  re(String.raw`\b${PLURAL}\b[^.,;#]*? (?:can|may)\b`),
  /\bthis (?:equipment|retainer|location)\b/gi,
  re(String.raw`\b${PLURAL} you control\b`),
  re(String.raw`\byour (?:\w+ )?${PLURAL}\b`),
  // Counts, times, and the words that take an article without a target.
  re(String.raw`\bfor each card (?:named [^.,;#]*|discarded[^.,;#]*)`),
  re(String.raw`\bto all (?:players|Methuselahs)\b`),
  re(String.raw`\ball those (?:cards|hands)\b`),
  re(String.raw`\b(?:one|two|\d+) optional\b`),
  re(String.raw`\bup to \w+ ${QUANTITY}\b`),
  re(String.raw`\b(?:an?|one|two|three|\d+) ${QUANTITY}\b`),
  re(String.raw`\b(?:an?|any|each|another|every) (?:other )?(?:additional|optional|turn|round|combat|action|bleed action|referendum|clan|Discipline|copy|card by name)\b`),
  re(String.raw`\beach (?=gains?\b|gets?\b|burns?\b)`),
];

/** Phrases that name only what other Methuselahs control: they never keep a
 *  printed Ⓓ from being the only way. */
const OTHERS_ONLY: readonly RegExp[] = [
  re(String.raw`\b${DET} ${NP}\bcontrolled by ${OTHERS}`),
  re(String.raw`\b${DET} ${NP}\b(?:in|from|of) ${OTHERS}'s [^.,;#]*`),
  re(String.raw`\beach of ${OTHERS}'s ${NP}(?=[.,;#]|$)`),
  re(String.raw`\ba Methuselah who is contesting [^.#]*? with you\b`),
  re(String.raw`\b(?:another|each other|each|any other) Methuselah's (?:hand|library|crypt|uncontrolled region|pool|ash heap)\b`),
  re(String.raw`\banother Methuselah\b`),
  re(String.raw`\b${PLURAL} controlled by ${OTHERS}`),
  re(String.raw`\ball (?:but one of the cards|[^.,;#]*?) in (?:his or her|their) hand\b`),
];

/**
 * "either" when an action with this text can be aimed at the acting
 * Methuselah's own side (or at nobody) and at another Methuselah: they pick
 * as they announce it. Undefined when the printed Ⓓ, or its absence, is the
 * only way.
 */
export function readAim(text: string, printed: boolean): "either" | undefined {
  // "This action is undirected, no matter who controls the event."
  if (/\bThis action is undirected\b/i.test(text)) return undefined;
  let rest = text;
  for (const r of printed ? [...OTHERS_ONLY, ...NEVER] : NEVER) rest = rest.replace(r, " # ");
  if (new RegExp(String.raw`\b${DET}\s+(?!#)\S`, "i").test(rest)) return "either";
  if (BARE.test(rest)) return "either";
  // With no Ⓓ, anything of another Methuselah's is a target too.
  if (!printed && /\bMethuselahs?\b|\byour (?:prey|predator)\b/i.test(rest)) return "either";
  return undefined;
}
