/**
 * Which unbuilt cards an Any card table can deal, and their printed data
 * (docs/hand-play-design.md §1, §5, §8, §9.1).
 *
 * A card is played by hand only when the engine can still enforce what
 * §1 lists: its type, cost, Disciplines and requirements. A card whose
 * text names something the engine can't check is refused here, with the
 * reason, rather than dealt and let through. Pure: it reads a catalogue
 * card and returns a def or a reason.
 */

import type { HandCardDef, HandLimit, HandRestriction, HandTiming } from "../engine/index.ts";
import { VIRTUE_CODES, type CatalogCard } from "../cards/catalog.ts";

/** The one-shot types steps 1 and 2 play by hand (§9). A card may print
 *  two of them, such as Action Modifier/Reaction. */
export const HAND_TYPES: ReadonlySet<string> = new Set([
  "Action",
  "Action Modifier",
  "Reaction",
  "Political Action",
  "Master",
]);

const TITLE_WORDS: Record<string, string> = {
  primogen: "primogen",
  prince: "prince",
  baron: "baron",
  justicar: "justicar",
  bishop: "bishop",
  archbishop: "archbishop",
  priscus: "priscus",
  cardinal: "cardinal",
  regent: "regent",
};

/** Words a "Requires" sentence may hold and still be checked: the sect
 *  words the catalogue parses into `requiresSects`, the titles, "vampire"
 *  (an ally may not play it), "non-sterile" (p. 42), and the words around
 *  them. A capacity clause is read by `CAPACITY`, and "Black Hand" by
 *  `BLACK_HAND`, and both are taken out first. A word naming one of the
 *  card's own clan icons is checked by the icon. Anything else is a trait
 *  the engine doesn't model: Seraph, infernal, Red List, magaji,
 *  Inquisitor, "non-Anarch", Blood Brother circles, merging, mortals,
 *  ghouls and mages (docs/hand-play-design.md §9, step 3). */
const REQUIREMENT_WORDS = new Set([
  "requires",
  "a",
  "an",
  "ready",
  "vampire",
  "minion",
  "titled",
  "non-sterile",
  "or",
  "and",
  "inner",
  "circle",
  "member",
  "anarch",
  "sabbat",
  "camarilla",
  "laibon",
  "independent",
  ...Object.keys(TITLE_WORDS),
]);

/** "…with capacity 7 or more", "…with capacity above 7", "…of capacity
 *  less than 3": a bound on the playing vampire's capacity, which the
 *  engine models (`requiresCapacity`, `requiresMaxCapacity`). */
const CAPACITY =
  /\b(?:with |of )?(?:a )?capacity (?:(\d+) or more|(\d+) or less|above (\d+)|more than (\d+)|below (\d+)|less than (\d+))/i;

/** "Requires a (ready) Black Hand vampire": a trait, not a title [LSJ
 *  20070322], which the engine carries as a `blackHand` tag on the
 *  vampire's own crypt entry (Mosfair, Selena). */
const BLACK_HAND = /\bblack hand\b/i;

/** What a capacity clause asks, as an inclusive floor or ceiling. */
function capacityBound(m: RegExpExecArray): { min?: number; max?: number } {
  const n = (i: number): number | undefined => (m[i] !== undefined ? Number(m[i]) : undefined);
  const orMore = n(1) ?? (n(3) ?? n(4) ?? NaN) + 1;
  const orLess = n(2) ?? (n(5) ?? n(6) ?? NaN) - 1;
  return {
    ...(Number.isFinite(orMore) ? { min: orMore } : {}),
    ...(Number.isFinite(orLess) ? { max: orLess } : {}),
  };
}

/**
 * The card itself stays in play: it goes on a minion or into a region, is
 * given to someone, or contests a card. Each phrasing is one the catalogue
 * prints ("Put this card into play", "Successful referendum means this card
 * is put on the chosen vampire", "place this card on the acting anarch",
 * "Put the Diary in play", "This card comes into play with…", "Give this
 * card to another Methuselah", "The minion with this card…"). Such a card
 * waits for step 6 (docs/hand-play-design.md §9).
 */
const STAYS_IN_PLAY: readonly RegExp[] = [
  /\bput this card (?:in|into|on|onto|with|and)\b/i,
  /\bthis card is (?:put|placed) (?:in|into|on|onto)\b/i,
  /\bplace this card (?:in|into|on|onto)\b/i,
  /\bput the [\w'-]+ (?:in|into) play\b/i,
  /\bthis card (?:comes|enters) (?:into )?play\b/i,
  /\bgive this card to\b/i,
  /\bmove this card (?:to|onto)\b/i,
  /\bthis card contests\b/i,
  /\b(?:minion|vampire|ally|retainer) with this card\b/i,
  /\bto your ready region with this card\b/i,
];

/** A master's header (p. 10), on its first line: "Master: unique
 *  location.", "Unique location.", "Master. Trophy.", "Unique master.
 *  Path." Every word but "master" and "trifle" names a kind of master that
 *  stays in play. */
const MASTER_HEADER =
  /^(?:(?:master|unique|trifle|location|trophy|archetype|contract|investment|path|watchtower|discipline|hunter-list|hunting ground|title)\b[ :.]*)+/i;
const ONE_SHOT_MASTER_WORDS = new Set(["master", "trifle"]);

/** "As above", "As [ani][obf] above": a mode that repeats another line
 *  and adds to it. The codes, when printed, name the line it repeats. */
const AS_ABOVE = /\bas ((?:\[[a-zA-Z]{3}\])*)\s*above\b/i;

/** The one two-type card a hand table plays. */
const DUAL_OK = ["Action Modifier", "Reaction"];

/** The catalogue's sects the engine has (`Sect`, lower-cased). */
const SECT_CODES: ReadonlySet<string> = new Set(["Camarilla", "Anarch", "Sabbat", "Independent"]);

/** "Ⓓ Bleed": a mode played as a bleed at the prey (§9.2). */
const DIRECTED_BLEED = /Ⓓ\s*Bleed\b/;

const ICONS = /^((?:\[[a-zA-Z]{3}\]\s*)+)/;

/** "[ACTION MODIFIER]", "[REACTION]", "[REFLEX]" after a line's icons: the
 *  way an Action Modifier/Reaction line is played (§9.4 gap 1). */
const ROLE_TAGS = /^\s*((?:\[(?:ACTION MODIFIER|REACTION|REFLEX)\]\s*)+)/;

/**
 * Every printed timing sentence the engine enforces, mapped to the tags
 * `handSpecFor` turns into the built rules (docs/hand-play-design.md §9.4
 * gaps 1 and 2; owner answer 3, December 6, 2026). Exact sentences, as the
 * catalogue prints them: a sentence not in this table is not guessed at,
 * and the card is refused with it quoted (`TIMING_SENTENCE`).
 */
const TIMING: ReadonlyMap<string, readonly HandTiming[]> = new Map<string, readonly HandTiming[]>([
  ["Only usable during a bleed action.", ["duringBleed"]],
  ["Only usable as the action is announced.", ["asAnnounced"]],
  ["Only usable when the action is announced.", ["asAnnounced"]],
  ["Only usable as an action is announced.", ["asAnnounced"]],
  ["Only usable when an action is announced.", ["asAnnounced"]],
  ["Only usable during the polling step of a political action.", ["polling"]],
  ["Only usable during a referendum.", ["polling"]],
  ["Only usable during the polling step of a political action before votes and ballots are cast.", ["polling", "beforeVotesCast"]],
  ["Only usable during a referendum before any votes and ballots are cast.", ["polling", "beforeVotesCast"]],
  ["Only usable during a referendum, before votes and ballots are cast.", ["polling", "beforeVotesCast"]],
  ["Usable by a locked vampire.", ["alsoByLocked"]],
  ["Only usable by a locked vampire.", ["byLocked"]],
  ["Only usable after resolution of a successful action.", ["afterSuccessfulAction"]],
  ["Only usable after resolution of a successful bleed.", ["afterSuccessfulBleed"]],
  ["Only usable after action resolution (successful or not).", ["afterAction"]],
  ["Only usable after a vampire successfully bleeds you.", ["afterBledYou"]],
  ["Only usable during an action directed at you (or a card you control).", ["directedAtYou"]],
  ["Only usable if a minion is bleeding you.", ["bleedingYou"]],
  ["Only usable if a minion attempts to block.", ["duringBlockAttempt"]],
  ["Only usable if this vampire is blocked, before block resolution.", ["duringBlockAttempt"]],
  ["Only usable if this minion is blocked, before block resolution.", ["duringBlockAttempt"]],
  // The card requires an Anarch, so "this Anarch" is the acting vampire.
  ["Only usable if this Anarch is blocked, before block resolution.", ["duringBlockAttempt"]],
  ["Only usable if this vampire blocks, before block resolution.", ["byBlockingMinion"]],
  ["Only usable by a blocking vampire.", ["byBlockingMinion"]],
  ["Only usable by a ready vampire other than the acting minion.", ["byOther"]],
  ["Only usable by a ready unlocked vampire other than the acting minion.", ["byOtherUnlocked"]],
  ["Usable by a ready unlocked vampire other than the acting minion.", ["byOtherUnlocked"]],
  ["Only usable by a ready vampire other than the acting minion if a minion attempts to block.", ["byOther", "duringBlockAttempt"]],
  ["Only usable by a ready unlocked vampire other than the acting minion if a minion attempts to block.", ["byOtherUnlocked", "duringBlockAttempt"]],
]);

/** A printed timing sentence (p. 10's "Only usable…"). */
const TIMING_SENTENCE = /(?:Only usable|Usable|Not usable)[^.]*\./g;

/** The tags that put a card in the polling step, and the one tag that may
 *  stand beside them there: the polling branch asks nothing else. */
const POLLING_TAGS: ReadonlySet<HandTiming> = new Set(["polling", "beforeVotesCast"]);

/** The types a timing sentence is read on: the modifier/reaction family,
 *  whose compiler asks the rules. On an action, a political action or a
 *  master, the same sentence would be dropped, so the card is refused. */
const TIMED_TYPES: ReadonlySet<string> = new Set(["Action Modifier", "Reaction"]);

/**
 * A restriction on an OPPONENT that one of the engine's block bars
 * enforces (owner answer 5, December 6, 2026): Deed the Heart's Desire's
 * shape, which is Seduction's built `blockRestriction` with a younger
 * chosen vampire, plus Unleashing the Bestial Soul's `noReactionsFromChosen`.
 * Matched on a mode's own line, after its icons.
 */
const ENFORCED_RESTRICTIONS: ReadonlyArray<[RegExp, HandRestriction]> = [
  [/Choose a younger vampire\. The chosen vampire cannot block this action\./, "chosenYoungerCannotBlock"],
  [/,? and the chosen vampire cannot play reaction cards during this action\./, "chosenNoReactions"],
];

/**
 * Text a hand card can print and the engine can't be made to honour:
 * clauses that LOOSEN a rule, and restrictions on an OPPONENT with no block
 * bar to enforce them (owner answer 5). The patterns are the survey the
 * owner answered from (docs/hand-play-design.md §9.5), run over the text
 * with its timing and requirement sentences, the bars enforced above, a
 * fail-block's own "cannot attempt to block this action again" (gap 4's
 * tool, part 2) and "discard down to your hand size" taken out.
 */
const LOOSENING: ReadonlyArray<[RegExp, string]> = [
  [/block[^.]*even (?:if|though|when) (?:locked|tapped)|(?:can|may) (?:attempt to )?block[^.]*\blocked\b/i, "loosens"],
  [/actions?[^.]*even (?:if|though|when) (?:locked|tapped)|act even if locked/i, "loosens"],
  [/(?:reaction|react)[^.]*even (?:if|though|when) (?:locked|tapped)/i, "loosens"],
  [/additional action|(?:perform|take) (?:one )?(?:more|another|a second) action/i, "loosens"],
  [/does ?n[o']t (?:lock|tap)|without (?:locking|tapping)|(?:is|are) not locked/i, "loosens"],
  [/hand size/i, "loosens"],
  [/(?:additional|extra|\+\d) master phase actions?/i, "loosens"],
  [/(?:additional|extra|\+\d) transfers?/i, "loosens"],
  [/as (?:if|though) (?:he|she|it|they|this (?:vampire|minion)) (?:had|has|were)|(?:can|may) play [^.]*cards? requiring/i, "loosens"],
  [/(?:even if|regardless of|ignor\w*)[^.]*requirement/i, "loosens"],
  [/(?:can|may) (?:attempt to )?block[^.]*(?:other Methuselahs?|any Methuselah|directed at (?:another|any))/i, "loosens"],
  [/even if (?:intercept|stealth) is not (?:yet )?needed/i, "loosens"],
  [/cannot be blocked|can(?:no|')t block (?:this|him|her)|(?:minions?|vampires?) [^.]*cannot (?:attempt to )?block/i, "restricts"],
];

/**
 * "Cancel an action modifier … as it is played" / "Cancel a reaction card
 * … as it is played": a line played in another card's as-played window
 * (p. 7), tagged `asPlayed` (docs/hand-play-design.md §9.4 gap 4). Group 1
 * is what it cancels.
 */
const AS_PLAYED = /\bCancel (?:an? |the )?([^.]*?)\bas (?:it is|they are) played\b/i;

/** What an as-played cancel may name and be offered for: a card played
 *  inside an action, whose as-played window the compiler reaches. An
 *  action card's play has no action yet, and a master or a political action
 *  is played outside one, so a cancel that could name them is refused. */
const asPlayedReaches = (what: string): boolean =>
  /^(?:action modifier|reaction)\b/i.test(what.trim()) &&
  !/\b(?:action card|political|master|non-combat|combat card|event)\b/i.test(what);

/** A line's as-played cancel: `asPlayed`, or why it can't be offered. */
function readAsPlayed(line: string): { tag?: "asPlayed"; refused?: string } {
  const m = AS_PLAYED.exec(line);
  if (!m) return {};
  if (!asPlayedReaches(m[1]!)) {
    return { refused: `a card played outside an action can't be cancelled by hand yet: "${m[0]}"` };
  }
  return { tag: "asPlayed" };
}

/**
 * Effects no hand tool applies (docs/hand-play-design.md §9.4 gap 4, the
 * table's refusals and the move tool's missing paths), with the reason. Read
 * over the whole text; an action of another kind (`OTHER_KIND_ACTION`) is
 * refused first, so its reason stays the one it was.
 */
const NO_TOOL: ReadonlyArray<[RegExp, string]> = [
  [
    /\b(?:take|takes|gains?) control of\b|\bsteals? (?:a|an|the|any|that|this|target|equipment)\b/i,
    "taking control of a minion or a card can't be played by hand",
  ],
  [
    /\b(?:corruption|disease) counters?\b|\bput (?:\d+|a|an|one) (?!blood\b)[\w-]+ counters? on (?:a|an|the|any|this|that|each) (?:[\w-]+ ){0,3}(?:minion|vampire|ally|retainer)s?\b/i,
    "counters that mean something on a minion can't be played by hand",
  ],
  [
    /\b(?:gains?|gets?) (?:an? )?(?:\[[a-zA-Z]{3}\]|(?:basic|superior) (?:level of )?[A-Z][a-z]+)|\blevels? of (?:\[[a-zA-Z]{3}\]|[A-Z][a-z]+)\b|\bas if (?:he or she|they|it) possessed\b/,
    "a Discipline grant can't be played by hand",
  ],
  [
    /\b(?:loses?|gains?) (?:his or her |their |its |the |a )?title\b|\bbecomes? (?:a |an |the )?(?:prince|baron|bishop|archbishop|justicar|primogen|cardinal|regent|priscus)\b/i,
    "a title change can't be played by hand",
  ],
  [
    /\b(?:equips?|employs?|recruits?)\b(?! action)|\bput [^.]{0,40}\b(?:in|into) play\b|\bto (?:your|his or her|their) ready region\b|\bequipment card from [^.]*\bto this (?:vampire|minion)\b|\bput it on this (?:vampire|minion)\b/i,
    "putting a card into play waits for permanents played by hand",
  ],
  [
    // An ash heap card leaves the game by the move tool; a minion in play
    // doesn't (Vulture's Buffet's "in any Methuselah's ash heap" stays).
    /\bRemove (?:a|an|the) (?:(?!ash heap)[^.])*?\b(?:ally|retainer|vampire|mortal|ghoul|minion)\b(?:(?!ash heap)[^.])*\bfrom the game\b/i,
    "removing a minion in play from the game can't be played by hand yet",
  ],
  [
    // An advanced vampire is dealt as a plain one, with no merge (§9.5
    // answer 6), so nothing puts one under or over its base.
    /\bunder or over\b/i,
    "no move tool puts an advanced vampire with its base",
  ],
  // Found while building 0.12.36: effects of admitted cards that no tool
  // in the §9.4 table applies either.
  [/\bRescue (?:a|an|the) [^.]*?\bfrom torpor\b/i, "no tool takes a vampire out of torpor yet"],
  [/\bDiablerize (?:a|an|the)\b/, "diablerie can't be played by hand yet"],
  [
    /\b(?:move|transfer)s? (?:[^.]*?\b)?(?:equipment|retainers?|a card played)\b[^.]*?\bto (?:this|another|any|a|an)\b|\bequipment among\b|\brearrange the equipment\b/i,
    "no tool moves a card in play from one minion to another yet",
  ],
  [
    /\bBlood hunt referendum\b/i,
    "a blood hunt referendum is called as a plain one by hand, so its kind can't be kept yet",
  ],
  [
    /\bas a \+\d+ stealth (?:Ⓓ\s*)?action\b|\bas (?:your|his or her|their) next action\b/i,
    "a further action can't be played by hand",
  ],
  [/\benters? combat\b/i, "a card whose effect starts a combat waits for combat played by hand"],
  // The move tool's missing paths: nothing moves a card there today.
  [
    /uncontrolled regions?[^.]*\bto (?:the bottom of )?(?:his or her|their|its|your|the) crypts?\b/i,
    "no move tool puts a vampire back in a crypt yet",
  ],
  [
    /\b(?:move|send)s? (?:a|an|the|that) (?:[\w-]+ ){0,3}(?:vampire|minion)\b[^.]*\bto (?:his or her|their|its|the) (?:controller's |owner's )?uncontrolled region\b|\bvampire is moved to the uncontrolled region\b/i,
    "no move tool sends a minion in play to an uncontrolled region yet",
  ],
  [
    /\bburns? (?:a|an|one) (?:[\w-]+ )?vampire\b[^.]*\bin (?:his or her|their|your|an?|any) uncontrolled region\b/i,
    "no move tool burns a vampire in an uncontrolled region yet",
  ],
  [/\bresearch area\b/i, "no move tool reaches a research area"],
  [
    /\blook at (?:the top|up to \w+ cards? from the top)\b/i,
    "no tool shows one player a card in a library yet",
  ],
  [
    /\b(?:reveal|show) the top card of [^.]*\bcrypt\b|\bfrom your crypt and reveal it\b/i,
    "no tool reveals a card from a crypt yet",
  ],
  [
    /\breturn it to its owner's hand\b|\btake it back in(?:to)? your hand\b/i,
    "no move tool reaches the card an action was announced with",
  ],
];

/** Taken out of the text before `LOOSENING` reads it (see there). */
const NOT_LOOSENING: readonly RegExp[] = [
  /[^.]*cannot attempt to block this action again\.?/gi,
  /discard down to your hand size/gi,
  /Requires [^.]*\./g,
];

/** "+N stealth action." opening a line: the action's starting stealth
 *  (p. 24). "This is a +N stealth action." says the same. */
const STEALTH_ACTION = /^(?:This is a )?\+(\d+) stealth action\./;
/** "Ⓓ Bleed … at +N stealth", "…but bleed at +N stealth". */
const BLEED_AT_STEALTH = /\bbleed\b[^.]*?\bat \+(\d+) stealth\b/i;
/** "As above, and this is a +N stealth action" / "…and this action is at
 *  +N stealth": the line's own stealth, in place of the repeated one's. */
const AS_ABOVE_STEALTH = /\bas (?:\[[a-zA-Z]{3}\])*\s*above, and this (?:is a \+(\d+) stealth action|action is at \+(\d+) stealth)/i;
/** "As above, with +N stealth" / "…with an additional +N stealth": added
 *  to the repeated line's. */
const AS_ABOVE_PLUS_STEALTH = /\bas (?:\[[a-zA-Z]{3}\])*\s*above, with (?:an additional )?\+(\d+) stealth\b/i;
/** "If …, this action is at +1 stealth": a starting stealth that depends
 *  on the board, which the def can't carry. */
const CONDITIONAL_STEALTH = /\bIf\b[^.]*,\s*this (?:action is at|is a) \+\d+ stealth/i;

/** An Action card whose action is of another kind (p. 21–24: political,
 *  hunt, equip, employ, recruit). Played by hand it would be a plain action,
 *  the Psychophagia trap (docs/hunt-success-design.md §1). */
const OTHER_KIND_ACTION =
  /\+\d+ stealth (?:Ⓓ\s*)?(?:political|hunt|equip|employ(?: retainer)?|recruit(?: ally)?) action\b|(?:^|\n|\]\s*)(?:Ⓓ\s*)?Hunt\b|\bIf this hunt is successful\b|\bfrom the game to hunt\b/;

export type HandVerdict = { def: HandCardDef } | { refused: string };

/** A line's timing sentences as tags, the line with them taken out, and
 *  which sentence each tag came from. `refused` on the first sentence the
 *  table lacks, or on a "usable" left over ("As above, but usable by…"). */
function readTiming(line: string): { tags: HandTiming[]; sentences: string[]; rest: string; refused?: string } {
  const tags: HandTiming[] = [];
  const sentences: string[] = [];
  let rest = line;
  let refused: string | undefined;
  for (const s of line.matchAll(TIMING_SENTENCE)) {
    rest = rest.replace(s[0], " ");
    const known = TIMING.get(s[0]);
    if (!known) {
      refused ??= `its timing can't be read yet: "${s[0]}"`;
      continue;
    }
    for (const t of known) if (!tags.includes(t)) tags.push(t);
    sentences.push(s[0]);
  }
  const left = /[^.]*\busable\b[^.]*\.?/i.exec(rest);
  if (left) refused ??= `its timing can't be read yet: "${left[0].trim()}"`;
  return { tags, sentences, rest, ...(refused !== undefined ? { refused } : {}) };
}

/** The def for a card the registry lacks, or why it can't be played by
 *  hand on an Any card table yet. */
/**
 * A limit on the card's own plays (owner answer 7, §9.5), in the two ways
 * the cards print it:
 * - "A vampire can play only one Forced March each turn." / "A Methuselah
 *   can play only 1 Retribution in a game." / "You may play only one
 *   Patronage per turn." — the subject says who the limit is counted by.
 * - "Only one Siphon can be played each turn." — the whole table.
 * Either may name a level: "at superior", or a line by its icon, "at [val]"
 * (p. 6: lowercase basic, uppercase superior).
 */
const OWN_LIMIT_SUBJECT =
  /\b(A vampire|A Methuselah|You) (?:can|may) play only (?:one|1) (.+?)( at superior| at \[([a-zA-Z]{3})\])? (?:each|per|in a|during a) (turn|action|game)\./g;
const OWN_LIMIT_TABLE =
  /\bOnly (?:one|1) (.+?) (?:can|may) be played( at superior| at \[([a-zA-Z]{3})\])? (?:each|per|in a|during a) (turn|action|game)\./g;
/** Whatever else reads as a limit on plays, which is refused, not guessed. */
const OTHER_LIMIT = /\b(?:only (?:one|1)\b[^.]*\bplay(?:ed)?\b|no more\b[^.]*\bcan be played)[^.]*\./i;

function limitOf(
  per: HandLimit["per"],
  scope: string,
  at: string | undefined,
  code: string | undefined,
): HandLimit {
  const limit: HandLimit = { scope: scope as HandLimit["scope"], per };
  if (code !== undefined) {
    limit.level = code === code.toUpperCase() ? "superior" : "basic";
    limit.disciplines = [code.toLowerCase()];
  } else if (at !== undefined) {
    limit.level = "superior";
  }
  return limit;
}

export function readLimits(name: string, text: string): { limits: HandLimit[] } | { refused: string } {
  const limits: HandLimit[] = [];
  let rest = text;
  for (const m of text.matchAll(OWN_LIMIT_SUBJECT)) {
    if (m[2] !== name) return { refused: `it limits another card's plays: "${m[0]}"` };
    const per = m[1] === "A vampire" ? "vampire" : "seat";
    limits.push(limitOf(per, m[5]!, m[3], m[4]));
    rest = rest.replace(m[0], " ");
  }
  for (const m of text.matchAll(OWN_LIMIT_TABLE)) {
    if (m[1] !== name) return { refused: `it limits another card's plays: "${m[0]}"` };
    limits.push(limitOf("table", m[4]!, m[2], m[3]));
    rest = rest.replace(m[0], " ");
  }
  const other = OTHER_LIMIT.exec(rest);
  if (other) return { refused: `a limit on its plays can't be read yet: "${other[0].trim()}"` };
  return { limits };
}

export function handCardDef(card: CatalogCard): HandVerdict {
  if (card.kind !== "library") {
    return { refused: "vampires that aren't in the pool can't be dealt yet" };
  }
  const types = card.types;
  if (types.length === 0 || !types.every((t) => HAND_TYPES.has(t))) {
    return { refused: `${types.join("/") || "this type of"} cards can't be played by hand yet` };
  }
  // Two types are played one way or the other, and only one pairing has a
  // compiler that splits it: Action Modifier/Reaction, by who plays it
  // (docs/hand-play-design.md §9.2). Action/Reaction waits.
  if (types.length > 1 && !(types.length === 2 && DUAL_OK.every((t) => types.includes(t)))) {
    return { refused: `${types.join("/")} cards can't be played by hand yet` };
  }
  // The engine has no Laibon sect (no Laibon vampire is in the pool), so the
  // requirement could never be told apart from one nobody meets.
  if (card.requiresSects.some((s) => !SECT_CODES.has(s))) {
    return { refused: `its requirement can't be checked yet: ${card.requiresSects.join(" or ")}` };
  }
  if (card.disciplines.some((d) => VIRTUE_CODES.includes(d)) || card.convictionCost !== null) {
    return { refused: "imbued cards are out of scope" };
  }
  const text = card.text;
  if (/out-of-turn/i.test(text)) return { refused: "out-of-turn masters can't be played by hand" };
  // "Master: unique location.", "Unique location.", "Master. Trophy." and
  // the like stay in play; only a plain master or a trifle is one-shot.
  if (types.includes("Master")) {
    const header = MASTER_HEADER.exec(text.split("\n")[0] ?? "")?.[0] ?? "";
    const kinds = header
      .toLowerCase()
      .split(/[ :.]+/)
      .filter((w) => w !== "" && !ONE_SHOT_MASTER_WORDS.has(w));
    if (kinds.length > 0) {
      return { refused: `${kinds.join(" ")} masters stay in play and can't be played by hand yet` };
    }
  }
  if (STAYS_IN_PLAY.some((re) => re.test(text))) {
    return { refused: "cards that stay in play can't be played by hand yet" };
  }
  if (card.rawCost !== null && /X/.test(card.rawCost)) {
    return { refused: "an X cost can't be paid by hand yet" };
  }

  // Requirements: the clan icon and the sects come parsed from the
  // catalogue; the titles, "vampire", "non-sterile", capacity and Black
  // Hand are read here. Read before the §9.4 text shapes, so a card that
  // fails both is refused for its requirement, as before.
  const requiresTitles = new Set<string>();
  let requiresTitled = false;
  let requiresVampire = false;
  let requiresNonSterile = false;
  let requiresCapacity: number | undefined;
  let requiresMaxCapacity: number | undefined;
  let requiresBlackHand = false;
  // "Requires a non-sterile Gargoyle": the clan the icon already requires.
  const clanWords = new Set(card.requiresClans.flatMap((c) => c.toLowerCase().split(/\s+/)));
  for (const s of text.matchAll(/Requires ([^.]*)\./g)) {
    let sentence = s[0];
    const cap = CAPACITY.exec(sentence);
    if (cap) {
      const bound = capacityBound(cap);
      if (bound.min !== undefined) requiresCapacity = bound.min;
      if (bound.max !== undefined) requiresMaxCapacity = bound.max;
      sentence = sentence.replace(cap[0], " ");
    }
    if (BLACK_HAND.test(sentence)) {
      requiresBlackHand = true;
      sentence = sentence.replace(BLACK_HAND, " ");
    }
    const words = sentence.toLowerCase().replace(/[,.]/g, " ").split(/\s+/).filter((w) => w !== "");
    const unknown = words.filter((w) => !REQUIREMENT_WORDS.has(w) && !clanWords.has(w));
    if (unknown.length > 0) {
      return { refused: `its requirement can't be checked yet: "${s[0]}"` };
    }
    for (const w of words) {
      const title = TITLE_WORDS[w];
      if (title) requiresTitles.add(title);
    }
    if (/inner circle/i.test(s[0])) requiresTitles.add("innerCircle");
    if (words.includes("titled")) requiresTitled = true;
    if (words.includes("vampire") || cap) requiresVampire = true;
    if (words.includes("non-sterile")) {
      requiresNonSterile = true;
      requiresVampire = true;
    }
  }
  // A master's requirement is on its Methuselah: a ready vampire they
  // control must meet it, and the engine asks that of a sect, a clan, a
  // title and a capacity floor (`controllerRefusal`) — never of a ceiling,
  // of sterility, of Black Hand, or of "a ready vampire" with nothing more.
  if (types.includes("Master")) {
    const asked =
      card.requiresSects.length > 0 ||
      card.requiresClans.length > 0 ||
      requiresTitles.size > 0 ||
      requiresTitled ||
      requiresCapacity !== undefined;
    if (
      requiresMaxCapacity !== undefined ||
      requiresNonSterile ||
      requiresBlackHand ||
      (requiresVampire && !asked)
    ) {
      return { refused: "its requirement can't be checked on a master yet" };
    }
  }

  // A card that names itself to be burned is in play to be burned
  // (Nosferatu Hosting's "may burn Nosferatu Hosting as a Ⓓ action").
  if (new RegExp(`\\bburn ${card.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text)) {
    return { refused: "cards that stay in play can't be played by hand yet" };
  }
  // The text shapes §9.4 found the reader getting wrong (§9.4 gap 1).
  if (/More than one Discipline can be used/i.test(text)) {
    return { refused: "a card played with more than one Discipline at once can't be read yet" };
  }
  if (/\[REFLEX\]/.test(text)) return { refused: "reflex cards can't be played by hand yet" };
  if (/\bis not a Discipline\b/i.test(text)) {
    return { refused: "a card whose icon isn't a Discipline can't be read yet" };
  }
  // A sect change is out of scope (CLAUDE.md, Known deviations).
  if (/\bbecomes? (?:Sabbat|Camarilla|Anarch|Independent|Laibon)\b/.test(text)) {
    return { refused: "sect changes are out of scope" };
  }
  if (types.includes("Action")) {
    const kind = OTHER_KIND_ACTION.exec(text);
    if (kind) {
      // "Hunt at +4 hunt" or "+1 stealth hunt action": both are a hunt action.
      const what = /hunt/i.test(kind[0]) ? "hunt action" : kind[0].replace(/^.*stealth (?:Ⓓ\s*)?/, "");
      return {
        refused: `${/^[aeiou]/.test(what) ? "an" : "a"} ${what} is played as a plain action by hand, so its kind can't be kept yet`,
      };
    }
    const cond = CONDITIONAL_STEALTH.exec(text);
    if (cond) return { refused: `its starting stealth depends on the board: "${cond[0]}"` };
  }

  // Timing printed for the whole card: every line that isn't a mode.
  const cardTiming: HandTiming[] = [];
  const timingSentences: string[] = [];
  let cardStealth: number | undefined;
  for (const line of text.split("\n")) {
    if (ICONS.test(line)) continue;
    const t = readTiming(line);
    if (t.refused !== undefined) return { refused: t.refused };
    const ap = readAsPlayed(t.rest);
    if (ap.refused !== undefined) return { refused: ap.refused };
    for (const tag of [...t.tags, ...(ap.tag ? [ap.tag] : [])]) if (!cardTiming.includes(tag)) cardTiming.push(tag);
    timingSentences.push(...t.sentences);
    if (ap.tag) timingSentences.push(AS_PLAYED.exec(t.rest)![0]);
    const st = STEALTH_ACTION.exec(line.trim());
    if (st) cardStealth = Number(st[1]);
  }

  // Modes: one per line that starts with Discipline icons (p. 6:
  // lowercase is basic, uppercase superior).
  const modes: HandCardDef["modes"] = [];
  const looseningText: string[] = [];
  for (const line of text.split("\n")) {
    const m = ICONS.exec(line);
    if (!m) {
      looseningText.push(line.replace(TIMING_SENTENCE, " "));
      continue;
    }
    const codes = [...m[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!);
    const superior = codes.every((c) => c === c.toUpperCase());
    const basic = codes.every((c) => c === c.toLowerCase());
    if (!superior && !basic) return { refused: "a mode that mixes basic and superior can't be read" };
    if (/Requires /.test(line)) return { refused: "a requirement on one mode can't be checked yet" };
    let body = line.slice(m[0].length);
    // "[mel] [ACTION MODIFIER][REACTION] …": the ways this line is played.
    let role: "modifier" | "reaction" | undefined;
    const tagged = ROLE_TAGS.exec(body);
    if (tagged) {
      const mod = tagged[1]!.includes("[ACTION MODIFIER]");
      const rea = tagged[1]!.includes("[REACTION]");
      role = mod && !rea ? "modifier" : rea && !mod ? "reaction" : undefined;
      body = body.slice(tagged[0].length);
    }
    // "[ANI][OBF] As [ani][obf] above, and …" repeats that line, so it is
    // directed, or a bleed, when that line is. Without the codes, "As
    // above" repeats the mode just before it. Cheat the Fates' "[TEM] As
    // [tem] above" is the [tem] bleed, not the [pre] line between them.
    let repeats: HandCardDef["modes"][number] | undefined;
    const asAbove = AS_ABOVE.exec(body);
    if (asAbove) {
      const named = [...asAbove[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!.toLowerCase()).sort();
      repeats =
        named.length === 0
          ? modes.at(-1)
          : [...modes].reverse().find((p) => [...p.disciplines].sort().join() === named.join());
      if (!repeats) return { refused: "a mode that repeats another line can't be read" };
    }
    const t = readTiming(body);
    if (t.refused !== undefined) return { refused: t.refused };
    timingSentences.push(...t.sentences);
    body = t.rest;
    // "Cancel a reaction card … as it is played": this line is played in
    // that card's as-played window (§9.4 gap 4).
    const ap = readAsPlayed(body);
    if (ap.refused !== undefined) return { refused: ap.refused };
    if (ap.tag) timingSentences.push(AS_PLAYED.exec(body)![0]);
    // The line's own timing, plus what it repeats (As above inherits it,
    // as it inherits directed and bleed).
    const timing = [...(repeats?.timing ?? [])];
    for (const tag of [...t.tags, ...(ap.tag ? [ap.tag] : [])]) if (!timing.includes(tag)) timing.push(tag);
    // Restrictions on an opponent a block bar enforces (owner answer 5).
    const restrictions = [...(repeats?.restrictions ?? [])];
    for (const [re, r] of ENFORCED_RESTRICTIONS) {
      if (!re.test(body)) continue;
      if (!restrictions.includes(r)) restrictions.push(r);
      body = body.replace(re, " ");
    }
    looseningText.push(body);
    // Starting stealth (p. 24; owner answer 2): the line's own, else what
    // it repeats, else the card's.
    const inherited = repeats ? (repeats.stealth ?? 0) : (cardStealth ?? 0);
    const own = STEALTH_ACTION.exec(body.trim()) ?? BLEED_AT_STEALTH.exec(body);
    const absolute = AS_ABOVE_STEALTH.exec(body);
    const plus = AS_ABOVE_PLUS_STEALTH.exec(body);
    const stealth = own
      ? Number(own[1])
      : absolute
        ? Number(absolute[1] ?? absolute[2])
        : plus
          ? inherited + Number(plus[1])
          : inherited;
    const bleed = DIRECTED_BLEED.test(body) || (repeats?.bleed ?? false);
    const bleedAt: "any" | "predatorOrPrey" | undefined = /Ⓓ\s*Bleed any Methuselah\b/.test(body)
      ? "any"
      : /Ⓓ\s*Bleed your predator or prey\b/.test(body)
        ? "predatorOrPrey"
        : repeats?.bleedAt;
    const ownRole = role ?? repeats?.role;
    modes.push({
      level: superior ? "superior" : "basic",
      disciplines: codes.map((c) => c.toLowerCase()),
      directed: body.includes("Ⓓ") || (repeats?.directed ?? false),
      bleed,
      ...(types.includes("Action") && stealth > 0 ? { stealth } : {}),
      ...(timing.length > 0 ? { timing } : {}),
      ...(bleed && bleedAt ? { bleedAt } : {}),
      ...(ownRole ? { role: ownRole } : {}),
      ...(restrictions.length > 0 ? { restrictions } : {}),
    });
  }
  if (modes.length === 0) {
    if (card.disciplines.length > 0) {
      return { refused: "its Disciplines can't be read from its text" };
    }
    // A line marked for one way of playing needs its own mode.
    if (/\[(?:ACTION MODIFIER|REACTION)\]/.test(text)) {
      return { refused: "a line played one way only can't be read without its Disciplines" };
    }
    const stealth = types.includes("Action") ? (cardStealth ?? 0) : 0;
    const one = {
      level: "basic" as const,
      disciplines: [],
      bleed: DIRECTED_BLEED.test(text),
      ...(stealth > 0 ? { stealth } : {}),
    };
    if (/\bor Ⓓ/.test(text) && !one.bleed) {
      // "Unlock a younger Black Hand vampire or Ⓓ burn any Gehenna card":
      // the player picks one of two actions, and only the second is
      // directed (§9.3 item 5), so it is two ways to play.
      modes.push({ ...one, directed: false }, { ...one, directed: true });
    } else {
      modes.push({ ...one, directed: text.includes("Ⓓ") });
    }
  }

  // The timing read is only enforced on the modifier/reaction family; on
  // any other type the sentence would be dropped (owner answer 3).
  const allTiming = [...cardTiming, ...modes.flatMap((md) => md.timing ?? [])];
  if (allTiming.length > 0 && !types.every((ty) => TIMED_TYPES.has(ty))) {
    return { refused: `its timing can't be read on ${types.join("/")} cards yet: "${timingSentences[0]}"` };
  }
  for (const md of modes) {
    const tags = new Set([...cardTiming, ...(md.timing ?? [])]);
    // "Usable by a locked vampire" is read for the whole card only.
    if (md.timing?.includes("alsoByLocked")) {
      return { refused: "a timing on one line can't be read yet: \"Usable by a locked vampire.\"" };
    }
    // The polling branch asks nothing but whether votes are cast yet.
    if ((tags.has("polling") || tags.has("beforeVotesCast")) && [...tags].some((tg) => !POLLING_TAGS.has(tg))) {
      return { refused: `its timing can't be read during a referendum yet: "${timingSentences.join(" ")}"` };
    }
    // "Other than the acting minion" is the modifier's half (p. 12).
    if ((tags.has("byOther") || tags.has("byOtherUnlocked")) && !types.includes("Action Modifier")) {
      return { refused: `its timing can't be read on a reaction yet: "${timingSentences.join(" ")}"` };
    }
    // A bar on an opponent is placed by the acting minion's modifier.
    if ((md.restrictions?.length ?? 0) > 0 && !(types.length === 1 && types[0] === "Action Modifier")) {
      return { refused: "its restriction on an opponent can't be enforced on this type yet" };
    }
    if (md.restrictions?.includes("chosenNoReactions") && !md.restrictions.includes("chosenYoungerCannotBlock")) {
      return { refused: "its restriction on an opponent names no chosen vampire" };
    }
  }
  // Loosening clauses, and restrictions on an opponent no bar enforces
  // (owner answer 5): refused, with the sentence.
  let scan = looseningText.join("\n");
  for (const re of NOT_LOOSENING) scan = scan.replace(re, " ");
  for (const s of scan.split(/(?<=\.)\s+|\n/)) {
    const hit = LOOSENING.find(([re]) => re.test(s));
    if (!hit) continue;
    return {
      refused:
        hit[1] === "restricts"
          ? `it restricts an opponent in a way no block bar enforces yet: "${s.trim()}"`
          : `it loosens a rule in a way the engine can't apply to a hand card yet: "${s.trim()}"`,
    };
  }
  // §9.4 gap 4: an effect no hand tool applies. Read last, so a card
  // refused for its timing or a loosening keeps that reason, and with the
  // timing sentences taken out, so "Only usable … enters combat" is a
  // timing, not an effect.
  const effects = text.replace(TIMING_SENTENCE, " ");
  for (const [re, why] of NO_TOOL) {
    const hit = re.exec(effects);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  // A limit on the card's own plays is ENFORCED (owner answer 7, §9.5).
  const limits = readLimits(card.name, text);
  if ("refused" in limits) return { refused: limits.refused };

  return {
    def: {
      name: card.name,
      types: [...types],
      poolCost: card.poolCost ?? 0,
      bloodCost: card.bloodCost ?? 0,
      modes,
      ...(cardTiming.length > 0 ? { timing: cardTiming } : {}),
      requiresClans: [...card.requiresClans],
      requiresSects: [...card.requiresSects],
      requiresTitles: [...requiresTitles],
      requiresTitled,
      ...(requiresVampire ? { requiresVampire } : {}),
      ...(requiresNonSterile ? { requiresNonSterile } : {}),
      ...(requiresCapacity !== undefined ? { requiresCapacity } : {}),
      ...(requiresMaxCapacity !== undefined ? { requiresMaxCapacity } : {}),
      ...(requiresBlackHand ? { requiresBlackHand } : {}),
      ...(limits.limits.length > 0 ? { limits: limits.limits } : {}),
      text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}
