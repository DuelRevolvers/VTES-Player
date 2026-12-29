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

import type {
  ActionKind,
  ConditionalStatic,
  VampireTitle,
  AshRevive,
  HandCardDef,
  HandDamage,
  HandLook,
  HandSeatPhase,
  HandVampireDef,
  HandMergedLine,
  MergedLevel,
  HandCombatWindow,
  HandUnblockedIf,
  HandLimit,
  HandRestriction,
  HandRush,
  HandTiming,
  PlayCostCardType,
  PlayCostMod,
  Sect,
} from "../engine/index.ts";
import { ALL_CLANS, CITY_TITLES, isAdvancedName } from "../engine/index.ts";
import { VIRTUE_CODES, type CatalogCard } from "../cards/catalog.ts";
import { readCryptClause } from "./cardinfo.ts";
import { readAim } from "./handaim.ts";

/** The one-shot types steps 1 and 2 play by hand (§9). A card may print
 *  two of them, such as Action Modifier/Reaction. */
export const HAND_TYPES: ReadonlySet<string> = new Set([
  "Action",
  "Action Modifier",
  "Reaction",
  "Political Action",
  "Master",
  // Step 4 (0.12.37): played in the combat step its printed shape names
  // (`readCombatCard`). Only on its own: a Combat card with a second type
  // is refused by the DUAL_OK check below.
  "Combat",
  // Step 6 (0.12.55): put on the acting minion by an equip or employ
  // action, and used by hand from there (`readPermanent`). Only on its own.
  "Equipment",
  "Retainer",
  // §14.2 (0.13.47): recruited by the built recruit-ally action, its
  // stats from its header (`readPermanent`). Only on its own.
  "Ally",
  // Step 6 (0.12.57): played as a discard phase action into its player's
  // region, once a game (`readEvent`). Only on its own.
  "Event",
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
  magaji: "magaji",
  kholo: "kholo",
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

/** Trait requirements read as a tag on the playing vampire's crypt entry
 *  (§9.7 group 3, 0.12.48). "Infernal minion" too: only a vampire carries
 *  the tag, and no ally prints the trait. */
const TRAIT_REQUIREMENTS: ReadonlyArray<[RegExp, NonNullable<HandCardDef["requiresTag"]>]> = [
  [/\bseraph\b/i, "seraph"],
  [/\binfernal\b/i, "infernal"],
];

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
const SECT_CODES: ReadonlySet<string> = new Set(["Camarilla", "Anarch", "Sabbat", "Independent", "Laibon"]);

/** "Requires a ready non-titled, non-Anarch vampire" (Go Anarch, §13.12):
 *  a requirement word that names a sect the vampire must not be. */
const NOT_SECT: ReadonlyMap<string, string> = new Map([...SECT_CODES].map((s) => [`non-${s.toLowerCase()}`, s]));
/** The same sects, by the word a requirement prints. */
const SECT_BY_WORD: ReadonlyMap<string, string> = new Map([...SECT_CODES].map((s) => [s.toLowerCase(), s]));

/** Go Anarch's placement rider (§13.12), exactly as printed: the built
 *  sect change, unlock and burn rule. Group 1 is the sect. */
const SECT_CHANGE_RIDER =
  /; they become (Camarilla|Anarch|Sabbat|Independent|Laibon) and unlock\. If this vampire changes sects, burn this card\.$/;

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
  // §9.6 pattern A (0.12.39): who is acting or blocking. "Younger" is
  // younger than the minion playing the card (p. 5).
  ["Only usable if a younger vampire is acting.", ["actingYounger"]],
  [
    "Only usable if an ally or younger vampire is taking an action directed at you (or a card you control).",
    ["directedAtYou", "actingAllyOrYounger"],
  ],
  ["Only usable when a non-anarch minion is acting.", ["actingNotAnarch"]],
  ["Only usable when a vampire who is not Black Hand is bleeding you.", ["bleedingYou", "actingNotBlackHandVampire"]],
  ["Not usable if the acting minion has Celerity [cel].", ["actingNoCelerity"]],
  ["Not usable if the acting minion has superior Celerity [CEL].", ["actingNoSuperiorCelerity"]],
  ["Only usable when you are being bled by a younger vampire.", ["bleedingYou", "actingYounger"]],
  ["Only usable by a ready vampire other than the acting wraith.", ["byOther", "actingWraith"]],
  ["Only usable if a younger vampire attempts to block this vampire.", ["blockerYounger"]],
  ["Only usable if an ally or younger vampire attempts to block.", ["blockerAllyOrYounger"]],
  ["Only usable if an ally or younger vampire blocks, before block resolution.", ["blockerAllyOrYounger"]],
  ["Only usable when a Sabbat vampire attempts to block.", ["blockerSabbat"]],
  ["Not usable if the blocking minion is an older vampire.", ["blockerNotOlder"]],
  [
    "Only usable when a vampire who does not have Fortitude [for] attempts to block this acting minion.",
    ["blockerNoFortitude"],
  ],
  // §9.6 pattern B (0.12.40): what kind of action.
  ["Only usable on an undirected action.", ["actionUndirected"]],
  ["Only usable on an undirected action as the action is announced.", ["asAnnounced", "actionUndirected"]],
  ["Only usable as a directed action is announced.", ["asAnnounced", "actionDirected"]],
  ["Only usable as a bleed action is announced.", ["asAnnounced", "duringBleed"]],
  ["Not usable during a bleed or political action.", ["actionNotBleedOrPolitical"]],
  ["Only usable during a bleed, hunt, or equip action.", ["actionBleedHuntEquip"]],
  ["Only usable during an equip action.", ["actionEquip"]],
  ["Only usable during a political action, after blocks are declined.", ["actionPolitical", "afterBlocksDeclined"]],
  ["Only usable during an action directed at a minion or location you control.", ["actionAtYourMinionOrLocation"]],
  [
    "Only usable if an ally or younger vampire is performing an action directed at a minion you control.",
    ["actingAllyOrYounger", "actionAtYourMinion"],
  ],
  ["Only usable as an action to recruit or employ a wraith is announced.", ["asAnnounced", "recruitEmployWraith"]],
  ["Only usable as an action to recruit or employ an animal is announced.", ["asAnnounced", "recruitEmployAnimal"]],
  ["Only usable as an action requiring Necromancy [nec] or Giovanni is announced.", ["asAnnounced", "actionRequiresNecOrGiovanni"]],
  ["Only usable if a Ventrue antitribu is hunting.", ["ventrueAntitribuHunting"]],
  // §9.6 pattern C (0.12.41): your minion's block. "When attempting to
  // block" is the blocker during the attempt, where intercept is played
  // (p. 26).
  [
    "Only usable if this vampire blocks an action directed at you (or a card you control), before block resolution.",
    ["byBlockingMinion", "directedAtYou"],
  ],
  ["Only usable when attempting to block a directed action.", ["byBlockingMinion", "actionDirected"]],
  ["Only usable if this vampire blocks an employ retainer action, before block resolution.", ["byBlockingMinion", "actionEmploy"]],
  ["Only usable if this vampire blocks a recruit ally action, before block resolution.", ["byBlockingMinion", "actionRecruit"]],
  ["Not usable by a blocking minion.", ["notByBlocker"]],
  // After a successful block, before its combat: the blocker, in the
  // combat's first window, as the built Minor Irritation is played.
  ["Only usable by a vampire who successfully blocks an action.", ["successfulBlockByVampire"]],
  [
    "Only usable when this vampire successfully blocks an ally or younger vampire.",
    ["successfulBlockByVampire", "actingAllyOrYounger"],
  ],
  // "This vampire" / "this Baali" is the blocker playing the card.
  ["Only usable if this vampire blocks an ally or younger vampire, before block resolution.", ["byBlockingMinion", "actingAllyOrYounger"]],
  ["Only usable if this Baali blocks an ally or younger vampire, before block resolution.", ["byBlockingMinion", "actingAllyOrYounger"]],
  // §9.6 pattern D: entering combat. "About to enter combat" is the block
  // attempt, as for Obedience; the actor or the blocker plays it.
  ["Only usable if this vampire is about to enter combat with an ally.", ["aboutToEnterCombatWithAlly"]],
  ["Only usable when another vampire you control enters combat.", ["whenYourVampireEntersCombat"]],
  // §9.6 pattern E: a success payoff, played by the actor after its
  // action resolves (p. 27), as the built Freak Drive family is.
  ["Only usable on a successful bleed.", ["afterSuccessfulBleed"]],
  ["Only usable when this vampire successfully bleeds a Methuselah.", ["afterSuccessfulBleed"]],
  ["Only usable when this Akunanse successfully hunts.", ["afterSuccessfulHunt"]],
  // §9.6 pattern F: the board. A referendum passing automatically has no
  // votes, so "before votes are cast" already refuses it [PIB 20150105].
  ["Not usable on a referendum that is automatically passing.", ["polling", "beforeVotesCast"]],
  // §9.6 pattern G: who may play it.
  ["Only usable during a bleed action by a ready unlocked vampire other than the acting minion.", ["duringBleed", "byOtherUnlocked"]],
  [", not usable during a bleed action.", ["notDuringBleed"]],
]);

/** A printed timing sentence (p. 10's "Only usable…"). */
// ", not usable during a bleed action." ends Shroud of Night's "+1 stealth"
// clause (§9.6 pattern G): read as its own sentence, comma included.
const TIMING_SENTENCE = /(?:Only usable|Usable|Not usable|, not usable)[^.]*\./g;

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
  // "…as if he or she had the basic level" and "can play a card that
  // requires" (Infernal Familiar) slipped past the first spelling; found
  // by step 6 (0.12.55).
  [
    /as (?:if|though) (?:he or she|he|she|it|they|this (?:vampire|minion)) (?:had|has|were)|(?:can|may) play [^.]*cards? (?:requiring|that requires?)/i,
    "loosens",
  ],
  [/(?:even if|regardless of|ignor\w*)[^.]*requirement/i, "loosens"],
  [/(?:can|may) (?:attempt to )?block[^.]*(?:other Methuselahs?|any Methuselah|directed at (?:another|any))/i, "loosens"],
  [/even if (?:intercept|stealth) is not (?:yet )?needed/i, "loosens"],
  [/cannot be blocked|can(?:no|')t block (?:this|him|her)|(?:minions?|vampires?) [^.]*cannot (?:attempt to )?block/i, "restricts"],
  // "The acting vampire cannot cast any votes or ballots in this
  // referendum" (Confusion of the Eye): no vote bar is placed by hand.
  // Found when §9.6 pattern F read its timing (0.12.44).
  [/\bcannot cast\b[^.]*\b(?:votes?|ballots?)\b/i, "restricts"],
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
 * A card that becomes a minion: no hand path puts one in play (§12.10.4,
 * 0.13.08). Its "cannot act this turn" binds the new minion, not an
 * opponent, so the library reader gives this reason in place of the
 * restriction one.
 */
const BECOMES_MINION = /\b(?:it|this card) (?:becomes|represents) an?\b/i;
/** Blind Spot's pair (§12.10.4): the `spotBar` tool, read only in this
 *  exact shape. */
const SPOT_BAR =
  /\bChoose a vampire you control and an ally or younger vampire controlled by your prey\. While the first chosen vampire is acting this turn, the other chosen minion cannot block or play reaction cards\./;
/** Blessed Resilience (§12.10.4 build 2), read only in this exact shape. */
const BLESSED_MOVE =
  "Move a vampire in your ash heap with superior Fortitude [FOR] and superior Necromancy [NEC] who was burned from play to your ready region (with no blood).";
const BECOMES_MINION_WHY ="a card that becomes a minion can't be played by hand yet";

/**
 * Effects no hand tool applies (docs/hand-play-design.md §9.4 gap 4, the
 * table's refusals and the move tool's missing paths), with the reason. Read
 * over the whole text; an action of another kind (`OTHER_KIND_ACTION`) is
 * refused first, so its reason stays the one it was.
 */
const NO_TOOL: ReadonlyArray<[RegExp, string]> = [
  // The `votes` tool only adds votes to the card's own vampire; nothing
  // takes another vampire's away (Knotted Cord, admissible once its
  // infernal requirement was, 0.12.48).
  [/\babstain\b|\bcancel (?:their|his|her|its|that vampire's) votes\b/i, "forcing a vampire to abstain has no tool yet"],
  // "Retainers employed by minions opposing Stanislava in combat lose their
  // abilities": the engine does this for a built card (`silenced`, wave H3),
  // but no hand tool sets it, so a bot's retainer would keep them. Found
  // when §12.3 lifted her block bar (0.12.96).
  [/\blose (?:their|its|his|her|all) abilities\b/i, "taking a card's abilities away has no rule yet"],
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
    "putting a card into play needs a hand tool that isn't built yet (§12.5 path 3)",
  ],
  [
    // An ash heap card leaves the game by the move tool; a minion in play
    // doesn't (Vulture's Buffet's "in any Methuselah's ash heap" stays).
    /\bRemove (?:a|an|the) (?:(?!ash heap)[^.])*?\b(?:ally|retainer|vampire|mortal|ghoul|minion)\b(?:(?!ash heap)[^.])*\bfrom the game\b/i,
    "removing a minion in play from the game can't be played by hand yet",
  ],
  [
    // The merge (p. 37) is the engine's own option, for 4 transfers and 1
    // pool. A card that merges two versions some other way has no tool.
    /\bunder or over\b/i,
    "no move tool puts an advanced vampire with its base",
  ],
  // Found while building 0.12.36: effects of admitted cards that no tool
  // in the §9.4 table applies either.
  [
    // "Move a vampire from torpor to …" too (0.12.58, Renewed Vigor).
    /\bRescue (?:a|an|the) [^.]*?\bfrom torpor\b|\bmoves? (?:\w+ ){0,3}from torpor\b/i,
    "no tool takes a vampire out of torpor yet",
  ],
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
  // A line that is only "Ⓓ Enter combat with …" and its riders is played
  // as the built rush (`readRush`, step 4) and taken out before this runs;
  // any other way of starting a combat is not.
  [/\benters? combat\b/i, "a card that starts a combat is played by hand only as a plain rush"],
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
  // Goodnight, Sweet Prince: no path moves a crypt card to an ash heap.
  [/\btop card (?:in|of) the crypt\b[^.]*\bash heap\b/i, "no move tool puts a crypt card in an ash heap yet"],
  // A look at the top of a library is read by `readLook` after this list
  // (§13.3, 0.13.43), which refuses every form it doesn't read.
  [
    /\b(?:reveal|show) the top card of [^.]*\bcrypt\b|\bfrom your crypt and reveal it\b/i,
    "no tool reveals a card from a crypt yet",
  ],
  [
    /\breturn it to its owner's hand\b|\btake it back in(?:to)? your hand\b/i,
    "no move tool reaches the card an action was announced with",
  ],
  // Damage outside a strike is read by `readDamage` after this list
  // (§12.2, 0.12.93), so a card refused here keeps its reason.
  // Found by step 6's masters (0.12.56), in all three readers:
  // - A printed action of a kind ("as a +1 stealth political action"): the
  //   action readers match only a plain one, so the action was never
  //   offered at all (Bernard, the Scourge; Theo Bell; Montecalme).
  [
    /\bas an? (?:\+\d+ stealth )?(?:Ⓓ\s*)?(?:political|hunt|bleed|equip|employ|recruit|rescue) action\b/i,
    "a printed action of a kind a plain action can't be is not offered by hand yet",
  ],
  // - "Does not unlock as normal" is read by `readUnlock` after this list
  //   (§12.6, 0.12.94), which refuses every form it doesn't deal.
  // - A phase of another Methuselah's turn in which its player is never
  //   asked anything, so no window opens for the clause.
  [
    /\b(?:your (?:prey|predator)'s|each Methuselah's|any Methuselah's|another Methuselah's|that Methuselah's) (?:unlock|master|influence|discard) phase\b/i,
    "its player is asked nothing in another Methuselah's unlock, master, influence or discard phase",
  ],
  // - The same phase as "his or her" or "their", where the sentence's
  //   subject is a Methuselah ("During his or her unlock phase, a
  //   Methuselah with a target counter chooses …", Deploy the Hand; "Each
  //   Methuselah burns 1 pool … during his or her unlock phase", Sabbat
  //   Threat). Found by §12.7 (0.12.92). A minion's or a controller's "his
  //   or her" phase isn't matched here.
  [
    /\b(?:a|each|any|every|another|that) Methuselah\b[^.]*\b(?:his or her|their) (?:unlock|master|influence|discard) phase\b|\bDuring (?:his or her|their) (?:unlock|master|influence|discard) phase, (?:a|each|any|every|another|that) Methuselah\b/i,
    "its player is asked nothing in another Methuselah's unlock, master, influence or discard phase",
  ],
  // - A card whose control passes by itself.
  [/\bcontrol of [^.]*\bpasses\b/i, "taking control of a minion or a card can't be played by hand"],
  // Paying conviction (The Rose Foundation); a card that only names
  // conviction cards (Din of the Damned) is not barred by it.
  [/\bburn (?:a|\d+) conviction\b/i, "imbued cards are out of scope"],
];

/** Damage outside a strike (docs/hand-play-design.md §12.2). Found by step
 *  6 (0.12.55), refused until 0.12.93; "takes one point of aggravated
 *  damage" too (0.12.58, Sunrise Service). Group 1 the verb, 2 the amount,
 *  3 "R" (ranged), 4 the words before "damage". */
const DAMAGE =
  /\b(inflicts?|takes?|deals?) (\d+|X|an?|one|two|three)(R?) (?:points? of )?((?:additional |unpreventable |aggravated |non-aggravated |environmental )*)damage\b/gi;
const DAMAGE_WORDS: Readonly<Record<string, number>> = { a: 1, an: 1, one: 1, two: 2, three: 3 };
/** A sentence about a combat: damage there that isn't a strike enters
 *  only through `pushPendingDamage` (§9.5 fault 3), not a hand tool. */
const DAMAGE_IN_COMBAT = /\b(?:combat|strikes?|rounds?|range)\b/i;
/** Razor Bat's sentence, exactly: the built `combatRoundDamage`, which
 *  lands at long and close range in each round's normal strike resolution
 *  (§12.2 shape 2). */
const ROUND_DAMAGE =
  /^When the [\w-]+ with this retainer is in combat, the opposing minion takes (\d+)R damage during the initial strike resolution phase of each round, at long or close range\.$/;
/** No one inflicts it: an imperative ("Inflict 1 damage", "…and inflict"),
 *  "to inflict", or "an action that inflicts". Then it is environmental
 *  (p. 31). */
const DAMAGE_NO_SUBJECT = /(?:^|[,;:Ⓓ]|\b(?:and|or|to|then|that|which|As above))$/i;
/** A card in play is what inflicts it. */
const DAMAGE_CARD_SUBJECT = /\b(?:weapon|card|equipment|retainer|location|event|power)$/i;

interface DamageRead {
  damage?: HandDamage;
  round?: { amount: number; ranged: boolean };
  refused?: string;
}

/**
 * The damage a text prints outside a strike, for the `damage` tool
 * (§12.2): its amount, whether it is aggravated, and whether "this minion
 * inflicts" it (`byMinionOk` where the window knows that minion). Refused,
 * with the sentence: damage in a combat (except Razor Bat's sentence where
 * `roundOk`), an amount the card doesn't fix, damage a card in play
 * inflicts, and damage printed in more than one way.
 */
/** Any look at a library's cards: what `readLook` must account for. */
const LOOK_ANY = /\blook at (?:the top|the next \w+ cards?|up to \w+ cards? from the top)\b/gi;
/** The forms the `lookLibrary` tool carries: a fixed number of cards from
 *  the top of a named library. */
const LOOK_READ =
  /\blook at the (?:top|next) (?:card|(\w+) cards) (?:of|in) (your prey's|your|any Methuselah's|that Methuselah's) library\b/gi;
const LOOK_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const LOOK_WHOSE: Record<string, HandLook["whose"]> = {
  "your": "own",
  "your prey's": "prey",
  "any methuselah's": "any",
  "that methuselah's": "any",
};

/**
 * A look at the top of a library (§13.3): the `lookLibrary` tool, read
 * only where every look in the text is one it carries. Any other look
 * ("up to 3 cards from the top", "his or her library") and two different
 * looks on one card are refused, with the words.
 */
export function readLook(text: string): { look?: HandLook; refused?: string } {
  const any = [...text.matchAll(LOOK_ANY)];
  if (any.length === 0) return {};
  const read = [...text.matchAll(LOOK_READ)];
  const refused = { refused: `no tool shows one player a card in a library yet: "${any[0]![0].trim()}"` };
  if (read.length !== any.length) return refused;
  const looks = read.map((m) => {
    const n = m[1] === undefined ? 1 : (LOOK_WORDS[m[1].toLowerCase()] ?? Number(m[1]));
    return { count: n, whose: LOOK_WHOSE[m[2]!.toLowerCase()]! };
  });
  const first = looks[0]!;
  if (!(Number.isInteger(first.count) && first.count > 0)) return refused;
  if (looks.some((l) => l.count !== first.count || l.whose !== first.whose)) return refused;
  return { look: first };
}

function readDamage(text: string, opts: { byMinionOk: boolean; roundOk?: boolean; inCombat?: boolean }): DamageRead {
  const found: HandDamage[] = [];
  let round: DamageRead["round"];
  for (const raw of text.split(/(?<=\.)\s+|\n/)) {
    const s = raw.trim();
    if (s === "") continue;
    const r = opts.roundOk ? ROUND_DAMAGE.exec(s) : null;
    if (r) {
      round = { amount: Number(r[1]), ranged: true };
      continue;
    }
    for (const m of s.matchAll(DAMAGE)) {
      if (opts.inCombat || DAMAGE_IN_COMBAT.test(s) || m[3] === "R" || /additional/i.test(m[4]!)) {
        return { refused: `damage in a combat outside a strike has no tool yet: "${s}"` };
      }
      const word = m[2]!.toLowerCase();
      if (word === "x") return { refused: `an amount of damage the card doesn't fix can't be dealt by hand: "${s}"` };
      const amount = DAMAGE_WORDS[word] ?? Number(word);
      const aggravated = /(?:^|\s)aggravated/i.test(m[4]!);
      let byMinion = false;
      if (!/^takes?$/i.test(m[1]!)) {
        let before = s.slice(0, m.index).trim();
        for (let p = before; ; p = before) {
          before = before.replace(/\s*\b(?:can|may|also|then|will|must)$/i, "").trim();
          if (before === p) break;
        }
        if (DAMAGE_CARD_SUBJECT.test(before)) {
          return { refused: `damage a card in play inflicts can't be dealt by hand yet: "${s}"` };
        }
        if (!DAMAGE_NO_SUBJECT.test(before)) byMinion = true;
      }
      if (byMinion && !opts.byMinionOk) {
        return { refused: `damage a minion inflicts can't be dealt by hand from this card yet: "${s}"` };
      }
      found.push({ amount, ...(aggravated ? { aggravated: true as const } : {}), ...(byMinion ? { byMinion: true as const } : {}) });
    }
  }
  const first = found[0];
  if (first && found.some((d) => d.amount !== first.amount || d.aggravated !== first.aggravated || d.byMinion !== first.byMinion)) {
    return { refused: "it prints damage in more than one way, which the damage tool can't bound yet" };
  }
  return { ...(first ? { damage: first } : {}), ...(round ? { round } : {}) };
}

/** A line's damage with what it repeats, or the card's with a line's:
 *  either alone, or both when they agree. */
function mergeDamage(read: DamageRead, other: HandDamage | undefined): DamageRead {
  if (read.refused !== undefined || !other) return read;
  const d = read.damage;
  if (!d) return { ...read, damage: other };
  if (d.amount !== other.amount || d.aggravated !== other.aggravated || d.byMinion !== other.byMinion) {
    return { refused: "it prints damage in more than one way, which the damage tool can't bound yet" };
  }
  return read;
}

/** "Does not unlock as normal", in every spelling, and "choose not to
 *  unlock this minion as normal" (found by step 6, 0.12.56 and 0.12.58). */
const UNLOCK_AS_NORMAL = /\bunlock (?:\w+ ){0,2}as normal\b/i;
/** The one-shot form on a minion, `MinionState.skipNextUnlock`. */
const UNLOCK_ONE_SHOT =
  /\b(?:does|do)(?: not|n't) unlock as normal (?:during|on) (?:his or her|his|her|their|its|your) next unlock phase\b/i;
/** The lasting form on the minion the card is on, the built
 *  `bearerDoesNotUnlock` (Detection). */
const UNLOCK_BEARER =
  /^(?:The (?:attached )?(?:vampire|minion|ally)(?: with this card)?|This (?:vampire|minion|ally)) does(?: not|n't) unlock as normal\.$/i;

interface UnlockRead {
  skipUnlock?: true;
  bearerDoesNotUnlock?: true;
  refused?: string;
}

/**
 * "Does not unlock as normal" (docs/hand-play-design.md §12.6): the
 * engine unlocks every minion by itself (p. 17), so the table can't keep
 * one locked unless a built rule does. The one-shot form ("during their
 * next unlock phase") is the `skipUnlock` tool where `oneShotOk`; the
 * lasting form on the card's own minion is `bearerDoesNotUnlock` where
 * `bearer`, and only when no other sentence unlocks it: that sentence may
 * be one the engine would have to apply by itself ("burns 1 blood to
 * unlock or is burned", Obsession), so it isn't guessed at. Anything else
 * keeps the 0.12.56 refusal.
 */
function readUnlock(text: string, opts: { oneShotOk: boolean; bearer?: boolean }): UnlockRead {
  const sentences = text.split(/(?<=\.)\s+|\n/).map((s) => s.trim()).filter((s) => s !== "");
  const out: UnlockRead = {};
  for (const s of sentences) {
    const hit = UNLOCK_AS_NORMAL.exec(s);
    if (!hit) continue;
    if (opts.oneShotOk && UNLOCK_ONE_SHOT.test(s)) {
      out.skipUnlock = true;
      continue;
    }
    if (opts.bearer && UNLOCK_BEARER.test(s)) {
      const other = sentences.find((x) => x !== s && /\bunlock/i.test(x));
      if (other !== undefined) {
        return { refused: `its own way to unlock the minion it is on can't be read yet: "${other}"` };
      }
      out.bearerDoesNotUnlock = true;
      continue;
    }
    return { refused: `the engine unlocks a minion by itself, so the table can't stop it: "${hit[0]}"` };
  }
  return out;
}

/** Taken out of the text before `LOOSENING` reads it (see there). */
const NOT_LOOSENING: readonly RegExp[] = [
  /[^.]*cannot attempt to block this action again\.?/gi,
  /discard down to your hand size/gi,
  // "Draw (back) up to your hand size afterward" restates p. 7 after a
  // discard; it changes no rule (§9.7 group 4, 0.12.50).
  /draw (?:back )?up to your hand size(?: afterward)?/gi,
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

// ---------------------------------------------------------------------------
// Step 4 (0.12.37): rushes and combat cards
// ---------------------------------------------------------------------------

/** "Ⓓ Enter combat with <target>." */
const RUSH = /Ⓓ\s*Enter combat with ([^.]+)\./;
/** "As [spi] above, but enter combat with <target>." */
const BUT_RUSH = /,?\s*but enter combat with ([^.]+)\./i;
/** "This acting minion gets an optional maneuver in that combat." / "…,
 *  with an additional optional maneuver during that combat." / "…, and this
 *  acting vampire gets an optional maneuver during this combat." */
const RUSH_RIDER =
  /(?:,?\s*and this acting (?:minion|vampire) gets|This acting (?:minion|vampire) gets|,?\s*with) an? (?:additional )?optional (maneuver|press) (?:in|during) (?:that|this) combat\.?/gi;
/** The target terms `rushTargetOk` reads: "a ready locked minion controlled
 *  by another Methuselah", "a younger vampire", "any minion". */
const RUSH_TARGET =
  /^(?:a|an|any) (?:ready )?(?:(locked|younger|older) )?(?:ready )?(minion|vampire|ally)( controlled by another Methuselah)?$/;

/**
 * A line that is a rush (owner answer 4): its target terms and riders, the
 * spans read, or why the line can't be one. Null when the line starts no
 * combat. A line repeating a rush ("As [aus] above, …") starts from that
 * rush. Anything else the line says is refused, quoted: a rush's effect is
 * the combat, and no window opens for more.
 */
function readRush(body: string, repeats: HandRush | undefined): { rush: HandRush; spans: string[] } | { refused: string } | null {
  let rest = body;
  const spans: string[] = [];
  let rush: HandRush | undefined = repeats ? { ...repeats, ...(repeats.riders ? { riders: { ...repeats.riders } } : {}) } : undefined;
  const target = RUSH.exec(rest) ?? (rush ? BUT_RUSH.exec(rest) : null);
  if (target) {
    const t = RUSH_TARGET.exec(target[1]!.trim());
    if (!t) return { refused: `its rush target can't be checked yet: "${target[0].trim()}"` };
    rush = {
      targets: t[2] as HandRush["targets"],
      ...(t[1] === "locked" ? { lockedOnly: true } : {}),
      ...(t[1] === "younger" ? { youngerOnly: true } : {}),
      ...(t[1] === "older" ? { olderOnly: true } : {}),
      ...(t[3] ? { othersOnly: true } : {}),
      ...(rush?.riders ? { riders: rush.riders } : {}),
    };
    spans.push(target[0]);
    rest = rest.replace(target[0], " ");
  }
  if (!rush) return null;
  for (const r of rest.matchAll(RUSH_RIDER)) {
    const kind = r[1] as "maneuver" | "press";
    rush.riders = { ...rush.riders, [kind]: (rush.riders?.[kind] ?? 0) + 1 };
    spans.push(r[0]);
  }
  rest = rest.replace(RUSH_RIDER, " ").replace(AS_ABOVE, " ");
  const left = rest.replace(/[\s,.]+/g, " ").trim();
  if (left !== "") return { refused: `a rush that does more than enter combat can't be played by hand yet: "${body.trim()}"` };
  return { rush, spans };
}

/**
 * Combat timing sentences (owner answer 4): each a window the built
 * `combatWindowFor` would give, or a rule `compileCombatCard` enforces.
 * Exact sentences, as the catalogue prints them; anything else is refused.
 */
const COMBAT_TIMING: ReadonlyMap<string, { window?: HandCombatWindow; tags?: HandTiming[] }> = new Map<
  string,
  { window?: HandCombatWindow; tags?: HandTiming[] }
>([
  ["Only usable before range is determined.", { window: "beforeRange" }],
  ["Only usable before range is chosen.", { window: "beforeRange" }],
  ["Play before range is determined.", { window: "beforeRange" }],
  ["Only usable before range is determined during the first round.", { window: "beforeRange", tags: ["firstRound"] }],
  ["Only usable before range is determined on the first round.", { window: "beforeRange", tags: ["firstRound"] }],
  ["Only usable before range is determined in the first round.", { window: "beforeRange", tags: ["firstRound"] }],
  ["Only usable during the first round of combat.", { tags: ["firstRound"] }],
  ["Only usable on the first round of combat.", { tags: ["firstRound"] }],
  ["Only usable in the first round of combat.", { tags: ["firstRound"] }],
  ["Not usable during the first round of combat.", { tags: ["notFirstRound"] }],
  ["Not usable on the first round of combat.", { tags: ["notFirstRound"] }],
  ["Not usable in the first round of combat.", { tags: ["notFirstRound"] }],
  ["Not usable the first round of combat.", { tags: ["notFirstRound"] }],
  ["Not usable first round of combat.", { tags: ["notFirstRound"] }],
  ["Only usable at long range.", { tags: ["longRange"] }],
  ["Only usable at close range.", { tags: ["closeRange"] }],
  ["Only usable at close range before strikes are chosen.", { window: "beforeStrikes", tags: ["closeRange"] }],
  ["Only usable at close range, before strikes are chosen.", { window: "beforeStrikes", tags: ["closeRange"] }],
  ["Only usable before strikes are chosen.", { window: "beforeStrikes" }],
  ["Only usable after range is determined and before strikes are chosen.", { window: "beforeStrikes" }],
  ["Play after range is determined and before strikes are chosen.", { window: "beforeStrikes" }],
]);

/** "with first strike", "with 1 optional press, only usable to end combat",
 *  "with an additional strike (limited)": what the combat tools add beside
 *  a strike, each a credit the engine still decides on. */
const COMBAT_RIDER =
  /^,?\s*(?:with|and) (?:first strike|(?:an|1|one) (?:additional )?optional (?:maneuver|press)(?:,? only usable to (?:end|continue) combat|,? only usable to (?:get|go) to (?:close|long) range)?|(?:an|1|one) additional strike(?: \(limited\))?)/i;

/** The strike itself: a hand strike (at +N, aggravated), N damage (ranged,
 *  aggravated), a dodge, combat ends, steal N blood — the five the strike
 *  tool shapes. */
const STRIKE_CORE =
  /^(?:hand strike(?: at \+\d+ damage)?(?:,? aggravated)?|\d+R? (?:aggravated )?damage(?:,? aggravated)?|dodge|combat ends|steal \d+ blood(?: or life)?(?: \(becoming blood\))?(?: from the opposing (?:minion|vampire))?)/i;

/** One shape sentence of a combat line: the step it names, or `fx` for an
 *  effect any combat window's tools apply (strength, first strike, an
 *  optional credit, combat ends), whose step is the card's timing. */
type CombatShape = "strike" | "addl" | "range" | "press" | "both" | "prevent" | "setRange" | "fx";

const SHAPES: ReadonlyArray<[RegExp, CombatShape]> = [
  [/^(?:(?:1|One|An) optional )?[Mm]aneuver(?:,? only usable to (?:get|go) to (?:close|long) range)?\.$/, "range"],
  [/^Press(?:,? only usable to (?:end|continue) combat)?\.$/, "press"],
  [/^(?:Maneuver or press|Press or maneuver)\.$/, "both"],
  [/^Prevent (?:\d+|up to \d+|all) (?:non-aggravated )?damage(?: from (?:the opposing minion's|the opponent's) strike)?\.$/, "prevent"],
  [/^This (?:vampire|minion) gets (?:an|1|one) additional strike(?: \(limited\))?(?: this round)?\.$/, "addl"],
  [/^Set the range for (?:this|the) round to (?:close|long)\.$/, "setRange"],
  [/^This (?:vampire|minion) sets the range for this round\.$/, "setRange"],
  [/^This (?:vampire|minion) gets \+\d+ strength(?: this round| this combat| for the remainder of (?:the )?combat)?\.$/, "fx"],
  [/^The opposing (?:minion|vampire) gets -\d+ strength(?: this round| this combat| for the remainder of (?:the )?combat)?\.$/, "fx"],
  [/^This (?:vampire|minion) gets first strike(?: on (?:his or her|their) initial strike)?(?: this round)?\.$/, "fx"],
  [/^This (?:vampire|minion) gets (?:an|1|one) optional (?:maneuver|press)(?:,? only usable to (?:end|continue) combat)?(?: this round| this combat| during this combat)?\.$/, "fx"],
  [/^Combat ends\.$/, "fx"],
];

/** "Strike: …" — a strike the tool can shape, with riders the tools apply. */
function readStrike(sentence: string): boolean {
  const m = /^Strike: (.+)\.$/.exec(sentence);
  if (!m) return false;
  const core = STRIKE_CORE.exec(m[1]!);
  if (!core) return false;
  let rest = m[1]!.slice(core[0].length);
  for (let r = COMBAT_RIDER.exec(rest); r; r = COMBAT_RIDER.exec(rest)) rest = rest.slice(r[0].length);
  return rest.trim() === "";
}

/** "As above, with first strike." / "As [obe] above, but for 3 damage.":
 *  the repeated line, plus what the tools add or reshape. */
const AS_ABOVE_TAIL =
  /^(?:,?\s*(?:with|and) (?:first strike|(?:an|1|one) (?:additional )?optional (?:maneuver|press)(?:,? only usable to (?:end|continue) combat)?|(?:an|1|one) additional strike(?: \(limited\))?)|,?\s*but (?:for |at |the strike is at |this strike is at )?\+?\d+R? (?:aggravated )?damage|,?\s*but (?:it is |the damage is )?aggravated)/i;

/** §14.3 Tool B: "[, and] if this vampire was blocked while performing
 *  <the action>, the action continues as if unblocked." The built Form of
 *  Mist's and Torrent's clause, read only beside a combat-ends strike. The
 *  action is one of `UNBLOCKED_IF`'s exact phrases; any other is refused. */
const UNBLOCKED_CLAUSE =
  /^,?\s*(?:and )?(?:after combat ends, )?if this vampire was blocked while performing (.+?), the action continues as if unblocked\.$/i;
const UNBLOCKED_IF: ReadonlyMap<string, HandUnblockedIf> = new Map<string, HandUnblockedIf>([
  ["an action", "any"],
  ["a non-bleed action", "nonBleed"],
  ["an action other than bleeding", "nonBleed"],
  ["a non-bleed non-political action", "nonBleedNonPolitical"],
]);

/** §14.4 Tool C: "[, and] the opposing minion burns 1 blood or life after
 *  combat ends (even at long range)." Oubliette's clause, exactly, read only
 *  beside a combat-ends strike. "Even at long range" says range doesn't
 *  gate it. Any other sentence that does something "after combat ends" is
 *  refused (`AFTER_COMBAT`). */
const AFTER_COMBAT_BURN =
  /^,?\s*(?:and )?the opposing minion burns 1 blood or life after combat ends \(even at long range\)\.$/i;
const AFTER_COMBAT = /\bafter (?:the )?combat ends\b/i;

/** "A vampire can play only one Blight each combat." */
const COMBAT_LIMIT = /^A (?:vampire|minion) (?:can|may) play only (?:one|1) (.+?)( at superior)? (?:each|per) (round|combat)\.$/;

/** A combat card's sentences, the timing taken out. */
const sentencesOf = (s: string): string[] =>
  s
    .split(/(?<=\.)\s+/)
    .map((x) => x.trim())
    .filter((x) => x !== "");

type CombatRead =
  | {
      modes: HandCardDef["modes"];
      timing: HandTiming[];
      combatLimit?: "round" | "combat";
      keywords: string[];
    }
  | { refused: string };

/**
 * A Combat card's lines (owner answer 4): the window each plays in, from
 * its printed shape as `combatWindowFor` maps a built card's, or from its
 * printed timing; a line that names neither is refused, and so is any
 * sentence the combat tools and the built rules can't play, quoted.
 */
export function readCombatCard(name: string, text: string, hasDisciplines: boolean): CombatRead {
  const cardTiming: HandTiming[] = [];
  let cardWindow: HandCombatWindow | undefined;
  let combatLimit: "round" | "combat" | undefined;
  const superiorTags: HandTiming[] = [];
  const keywords: string[] = [];
  const iconLines = text.split("\n").filter((l) => ICONS.test(l));
  const bodies: Array<{ codes: string[]; body: string }> = [];

  /** Reads timing, limit and keyword sentences out of `s`; what is left
   *  is the shape. `into` gathers the line's own tags. */
  const readSentences = (
    s: string,
    into: HandTiming[],
  ): { window?: HandCombatWindow; shape: string[]; refused?: string } => {
    let window: HandCombatWindow | undefined;
    const shape: string[] = [];
    for (const sentence of sentencesOf(s)) {
      const t = COMBAT_TIMING.get(sentence);
      if (t) {
        if (t.window) {
          if (window && window !== t.window) return { shape, refused: `its timing names two combat steps: "${s.trim()}"` };
          window = t.window;
        }
        for (const tag of t.tags ?? []) if (!into.includes(tag)) into.push(tag);
        continue;
      }
      const lim = COMBAT_LIMIT.exec(sentence);
      if (lim) {
        if (lim[1] !== name) return { shape, refused: `it limits another card's plays: "${sentence}"` };
        if (lim[2]) superiorTags.push(lim[3] === "round" ? "oncePerRoundAtSuperior" : "oncePerCombatAtSuperior");
        else combatLimit = lim[3] as "round" | "combat";
        continue;
      }
      if (sentence === "Grapple.") {
        if (!keywords.includes("grapple")) keywords.push("grapple");
        continue;
      }
      if (/^Requires /.test(sentence)) continue;
      if (/^(?:Frenzy|Aim)\.$/.test(sentence)) {
        return { shape, refused: `${sentence.slice(0, -1).toLowerCase()} cards can't be played by hand yet` };
      }
      if (/^(?:Only usable|Usable|Not usable|Play |Do not replace)/.test(sentence)) {
        return { shape, refused: `its combat timing can't be read yet: "${sentence}"` };
      }
      shape.push(sentence);
    }
    return { ...(window ? { window } : {}), shape };
  };

  // The card's own lines (no icons): timing for every line, or, on a card
  // with no Discipline line at all, the one mode's body.
  const plain = text.split("\n").filter((l) => !ICONS.test(l));
  if (iconLines.length === 0) {
    if (hasDisciplines) return { refused: "its Disciplines can't be read from its text" };
    bodies.push({ codes: [], body: plain.join(" ") });
  } else {
    for (const l of plain) {
      const r = readSentences(l, cardTiming);
      if (r.refused) return { refused: r.refused };
      if (r.shape.length > 0) return { refused: `an effect printed for the whole card can't be read yet: "${r.shape.join(" ")}"` };
      if (r.window) cardWindow = r.window;
    }
    for (const l of iconLines) {
      const m = ICONS.exec(l)!;
      bodies.push({ codes: [...m[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!), body: l.slice(m[0].length) });
    }
  }

  const modes: HandCardDef["modes"] = [];
  // The modes whose strike is "combat ends", which "as if unblocked" rides
  // (§14.3), so an "As above, and if …" line can ask of the line it repeats.
  const endsModes = new Set<HandCardDef["modes"][number]>();
  for (const { codes, body: raw } of bodies) {
    const superior = codes.length > 0 && codes.every((c) => c === c.toUpperCase());
    const basic = codes.every((c) => c === c.toLowerCase());
    if (!superior && !basic) return { refused: "a mode that mixes basic and superior can't be read" };
    const level = superior ? ("superior" as const) : ("basic" as const);
    let body = raw.trim();
    // "As [obe] above, with first strike." repeats that line's step.
    let repeats: HandCardDef["modes"] | undefined;
    let reshaped = false;
    const asAbove = AS_ABOVE.exec(body);
    if (asAbove && asAbove.index === 0) {
      const named = [...asAbove[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!.toLowerCase()).sort().join();
      const prev = [...modes].reverse().find((p) => named === "" || [...p.disciplines].sort().join() === named);
      if (!prev) return { refused: "a mode that repeats another line can't be read" };
      // "Maneuver or press" made two lines from one; repeat both.
      repeats = modes.filter((p) => p.disciplines.join() === prev.disciplines.join() && p.level === prev.level);
      body = body.slice(asAbove[0].length);
      const tail = AS_ABOVE_TAIL.exec(body);
      if (tail) body = body.slice(tail[0].length);
      // "As above, but for 3 damage" is no longer the combat-ends strike.
      if (tail && /\bbut\b/i.test(tail[0])) reshaped = true;
      body = body.replace(/^[\s.]+/, "");
    }
    const lineTags: HandTiming[] = [];
    const r = readSentences(body, lineTags);
    if (r.refused) return { refused: r.refused };
    const shapes: CombatShape[] = [];
    // §14.3: the line's "the action continues as if unblocked", and whether
    // its own strike is "combat ends".
    let unblocked: HandUnblockedIf | undefined;
    // §14.4: the line's "the opposing minion burns 1 blood or life after
    // combat ends".
    let afterCombatBurn: number | undefined;
    let ends = false;
    for (const s of r.shape) {
      const ub = UNBLOCKED_CLAUSE.exec(s);
      if (ub) {
        const cond = UNBLOCKED_IF.get(ub[1]!.toLowerCase());
        if (!cond) return { refused: `the action it continues as if unblocked can't be read yet: "${s}"` };
        if (unblocked) return { refused: `a combat line that continues the action twice can't be read: "${raw.trim()}"` };
        unblocked = cond;
        continue;
      }
      if (AFTER_COMBAT_BURN.test(s)) {
        if (afterCombatBurn !== undefined) {
          return { refused: `a combat line that burns twice after combat ends can't be read: "${raw.trim()}"` };
        }
        afterCombatBurn = 1;
        continue;
      }
      if (AFTER_COMBAT.test(s)) return { refused: `what it does after combat ends can't be read yet: "${s}"` };
      if (readStrike(s)) {
        shapes.push("strike");
        if (/^Strike: combat ends\b/i.test(s)) ends = true;
        continue;
      }
      const hit = SHAPES.find(([re]) => re.test(s));
      if (!hit) return { refused: `a combat effect no tool applies yet: "${s}"` };
      shapes.push(hit[1]);
    }
    // "As above, and if …": the repeated line's strike, when every line it
    // repeats is a combat-ends strike and nothing reshaped it.
    const repeatsEnds =
      repeats !== undefined && repeats.length > 0 && !reshaped && repeats.every((p) => endsModes.has(p));
    if (unblocked && !(shapes.length === 0 ? repeatsEnds : ends)) {
      return { refused: `"the action continues as if unblocked" is read only beside a "Strike: combat ends": "${raw.trim()}"` };
    }
    if (afterCombatBurn !== undefined && !(shapes.length === 0 ? repeatsEnds : ends)) {
      return { refused: `"burns 1 blood or life after combat ends" is read only beside a "Strike: combat ends": "${raw.trim()}"` };
    }
    const riders = {
      ...(unblocked ? { unblocked } : {}),
      ...(afterCombatBurn !== undefined ? { afterCombatBurn } : {}),
    };
    const timing = [...(repeats?.[0]?.timing ?? []), ...lineTags.filter((t) => !(repeats?.[0]?.timing ?? []).includes(t))];
    if (superior) for (const t of superiorTags) if (!timing.includes(t)) timing.push(t);
    const timed = r.window ?? cardWindow;
    // The step the shape names, as `combatWindowFor` maps a built effect.
    const named = new Set<HandCombatWindow>();
    for (const s of shapes) {
      if (s === "strike" || s === "addl") named.add("chooseStrike");
      if (s === "range") named.add("range");
      if (s === "press") named.add("press");
      if (s === "prevent") named.add("damageResolution");
      if (s === "setRange") named.add("beforeRange");
    }
    const base = {
      level,
      disciplines: codes.map((c) => c.toLowerCase()),
      directed: false,
      bleed: false,
      ...(timing.length > 0 ? { timing } : {}),
    };
    if (repeats && shapes.length === 0) {
      // A repeat that only adds what the tools add: the repeated step(s).
      for (const p of repeats) {
        if (!p.combat) continue;
        const mode = { ...base, combat: { ...p.combat, ...riders } };
        if (repeatsEnds) endsModes.add(mode);
        modes.push(mode);
      }
      continue;
    }
    if (shapes.includes("both")) {
      if (shapes.length > 1 || named.size > 0 || timed) {
        return { refused: `a combat line played in two steps can't be read yet: "${raw.trim()}"` };
      }
      modes.push({ ...base, combat: { window: "range" } }, { ...base, combat: { window: "press" } });
      continue;
    }
    if (named.size > 1) return { refused: `a combat line played in two steps can't be read yet: "${raw.trim()}"` };
    const shapeWindow = [...named][0];
    if (shapeWindow && timed && shapeWindow !== timed) {
      return { refused: `its timing and its effect name two combat steps: "${raw.trim()}"` };
    }
    if (shapes.includes("strike") && shapes.filter((s) => s === "strike").length > 1) {
      return { refused: `a combat line with two strikes can't be read yet: "${raw.trim()}"` };
    }
    // An effect any window's tools apply, with no step of its own, plays in
    // the card's timing; with none printed, before range, where the built
    // strength, first-strike and combat-ends cards play.
    const window = shapeWindow ?? timed ?? (shapes.length > 0 ? "beforeRange" : undefined);
    if (!window) return { refused: `a combat card that names no combat step can't be played by hand: "${raw.trim()}"` };
    const mode = {
      ...base,
      combat: {
        window,
        ...(shapes.includes("strike") ? { strike: true as const } : {}),
        ...riders,
      },
    };
    if (ends) endsModes.add(mode);
    modes.push(mode);
  }
  if (modes.length === 0) return { refused: "a combat card that names no combat step can't be played by hand" };
  return { modes, timing: cardTiming, ...(combatLimit ? { combatLimit } : {}), keywords };
}

// ---------------------------------------------------------------------------
// Vampires (docs/hand-play-design.md §7, §9.5 step 5)
// ---------------------------------------------------------------------------

export type HandVampireVerdict = { def: HandVampireDef } | { refused: string };

/** A trait sentence the engine models, and what it sets. "Scarce." is a
 *  deck-building rule only. Any other one-word trait sentence is refused. */
type VampireTrait = "blackHand" | "sterile" | "nonUnique" | "seraph" | "bloodCursed" | "infernal" | "redList";
const VAMPIRE_TRAITS: Record<string, VampireTrait | null> = {
  "Black Hand.": "blackHand",
  "Sterile.": "sterile",
  "Non-unique.": "nonUnique",
  "Scarce.": null,
  // §9.7 group 3, 0.12.48.
  "Seraph.": "seraph",
  "Blood cursed.": "bloodCursed",
  "Infernal.": "infernal",
  // §9.7 group 5, 0.12.51 (p. 41).
  "Red List.": "redList",
};
/** A trait printed as a prefix to the ability: "Black Hand. Seraph:
 *  Elimelech strikes with first strike." */
const TRAIT_PREFIX = /^(Black Hand|Seraph|Red List):\s+/;
/** "Budapest circle." (p. 41): a Blood Brother's circle. */
const CIRCLE = /^([A-Z][a-z]+) circle\.$/;
/** "Tremere slave." or "Tremere slave: <ability>" (p. 41), §9.7 0.12.49. */
const SLAVE = /^([A-Z][a-z]+) slave(?:\.$|:\s+)/;

/** Loosening a vampire prints in its own name, which the library list
 *  (written for "this vampire") misses: "as if Angelo were a member",
 *  "may play cards that require Sanguinus". */
const VAMPIRE_LOOSENING = /\bas (?:if|though) \p{Lu}[\p{L}'-]+ (?:were|was|had|has)\b|\b(?:can|may) play cards? that requires?\b/u;

/** "…as a Ⓓ action that costs 1 pool": paid on success (p. 27), as a
 *  built grant's cost is. */
const ACTION_COST = /\baction that costs (\d+) (pool|blood)\b/;

/** "+1 hand size." / "While she is ready, you get +1 hand size." / "If
 *  Cassandra is ready, your hand size is increased by one.": the shapes the
 *  built `conditional` static spells (Carmelita Neillson). Any other hand
 *  size sentence is left for `LOOSENING` to refuse. */
/** A vampire naming itself: "he", "Lady Scarlett", "The Capuchin". */
const SELF = String.raw`(?:[Hh]e|[Ss]he|[Ii]t|\p{Lu}[\p{L}'-]+(?: \p{Lu}[\p{L}'-]+)*)`;
const LOOSE_TRANSFERS = new RegExp(String.raw`^If ${SELF} is ready at the start of your influence phase, you get \+(\d+) transfers?\.$`, "u");
const LOOSE_NO_LOCK_BELOW = new RegExp(String.raw`^${SELF} does not lock when (?:he|she) successfully blocks a vampire with a capacity below (\d+)\.$`, "u");
const LOOSE_NO_LOCK_ALLY = new RegExp(String.raw`^${SELF} does not lock for blocking an ally or a vampire with capacity (\d+) or less\.$`, "u");
const LOOSE_PLAYS_AS = new RegExp(
  String.raw`^(You and )?${SELF} can play cards requiring (.+?) as if (?:he|she|it) were (?:of that required clan|an? [^.]+)\.$`,
  "u",
);
const LOOSE_HAND_EACH = new RegExp(String.raw`^While ${SELF} is ready, each Methuselah gets ([+-]\d+) hand size\.$`, "u");
const LOOSE_HAND_EVERY_LESS = new RegExp(String.raw`^While ${SELF} is ready, every Methuselah's hand size is reduced by (\d+)\.$`, "u");
const LOOSE_HAND_PREY = new RegExp(String.raw`^While ${SELF} is ready, your prey gets ([+-]\d+) hand size\.$`, "u");
const LOOSE_HAND_LOCATION = new RegExp(String.raw`^While ${SELF} is ready, you get \+(\d+) hand size for each location you control\.$`, "u");
const LOOSE_HAND_COMBAT = new RegExp(String.raw`^While ${SELF} is in combat, you get \+(\d+) hand size\.$`, "u");
const SECT_WORDS = new Set(["Camarilla", "Sabbat", "Anarch", "Independent", "Laibon"]);

/**
 * A loosening a hand vampire prints that the engine ENFORCES through the
 * static a built card uses (owner answer 5; §9.7 group 4, 0.12.50). Null
 * for any other sentence, which the loosening lists then judge.
 */
function readLoosening(t: string): Partial<HandVampireDef> | null {
  let m = LOOSE_TRANSFERS.exec(t);
  if (m) return { transfers: Number(m[1]) };
  if ((m = LOOSE_NO_LOCK_BELOW.exec(t))) return { noLockForBlocking: { vampireCapacityAtMost: Number(m[1]) - 1 } };
  if ((m = LOOSE_NO_LOCK_ALLY.exec(t))) return { noLockForBlocking: { allies: true, vampireCapacityAtMost: Number(m[1]) } };
  if ((m = LOOSE_PLAYS_AS.exec(t))) {
    const items = m[2]!.split(/ or /).map((x) => x.replace(/^an? /, "").trim());
    const you = m[1] ? { controllerToo: true as const } : {};
    if (items.every((x) => TITLE_WORDS[x.toLowerCase()] !== undefined)) {
      return { playsAs: { titles: items.map((x) => TITLE_WORDS[x.toLowerCase()] as VampireTitle), ...you } };
    }
    // A clan: one capitalised word, or "<Clan> antitribu". A sect or "a
    // Camarilla vampire" (Victor Gerard) is not one, and stays refused.
    if (items.every((x) => /^\p{Lu}[\p{L}-]+(?: antitribu)?$/u.test(x) && !SECT_WORDS.has(x))) {
      return { playsAs: { clans: items, ...you } };
    }
    return null;
  }
  if ((m = LOOSE_HAND_EACH.exec(t))) return { handSizeAura: { amount: Number(m[1]), who: "each", whileReady: true } };
  if ((m = LOOSE_HAND_EVERY_LESS.exec(t))) return { handSizeAura: { amount: -Number(m[1]), who: "each", whileReady: true } };
  if ((m = LOOSE_HAND_PREY.exec(t))) return { handSizeAura: { amount: Number(m[1]), who: "prey", whileReady: true } };
  if ((m = LOOSE_HAND_LOCATION.exec(t))) {
    return { handSizeAura: { amount: Number(m[1]), who: "you", whileReady: true, perLocation: true } };
  }
  if ((m = LOOSE_HAND_COMBAT.exec(t))) return { handSizeAura: { amount: Number(m[1]), who: "you", whileInCombat: true } };
  return null;
}

const HAND_SIZE_PLAIN = /^\+(\d+) hand size\.$/;
const HAND_SIZE_READY =
  /^(?:While|If) (?:he|she|it|they|\p{Lu}[\p{L}'-]+) is ready, (?:you get \+(\d+) hand size|your hand size is increased by (\d+|one))\.$/u;

/**
 * A vampire's lasting clause that changes something the engine does BY
 * ITSELF, so the table can't honour it by declining a move or with a tool
 * (answer 5): a replacement it skips, a contest, a title or haven it
 * refuses, an effect that doesn't reach it, a cost or lock it waives.
 * Found when the step 5 tests met Hagar Stone (0.12.46).
 */
const VAMPIRE_FORCED: readonly RegExp[] = [
  /\bdo(?:es)? not replace\b/i,
  /\bcannot be contested\b/i,
  /\bcannot (?:receive|have) (?:any |a )?(?:title|haven)\b/i,
  /\bdo(?:es)? not affect (?:him|her|his|its)\b/i,
  /\bdo(?:es)? not (?:lock|tap)\b/i,
  /\bdo(?:es)? not burn blood to pay\b/i,
  // Cost sentences are read by `readCostChanges` (§12.10.1, 0.13.06), not
  // here.
];

/**
 * §12.10.1 (question 7, owner answer A): a cost sentence whose shape needs
 * a piece no built `playCostMod` has. The reason names the piece. Checked
 * before the fit reader, in this order: a "while ready" clause that
 * charges a clan is the clan row, not the "while ready" row.
 */
const CHANGE = String.raw`[^.]*(?:\b(?:additional|fewer|less)|[+-]\d+) (?:blood|pool)\b`;
const COST_REFUSED: ReadonlyArray<[RegExp, string]> = [
  [
    new RegExp(
      String.raw`\b(?:actions? directed at|directed actions|actions to burn a location|non-hunt actions|bleed actions|leave torpor action)\b[^.]*\bcosts?\b${CHANGE}`,
      "i",
    ),
    "a cost on an action, not on a card, has no built rule yet",
  ],
  [
    new RegExp(String.raw`^Rescuing (?!a vampire\b)[^.]*\bfrom torpor costs\b${CHANGE}`),
    "a cost for rescuing this vampire, or an older one, has no built rule yet (the built rescue discount is the rescuer's)",
  ],
  [/\bthe cost of contesting is increased\b/, "a contest cost charged to the other vampire has no built rule yet"],
  [
    new RegExp(String.raw`^(?:Non-[\w-]+ (?:cards|equipment)|[\w ]+ that do not require [^.]*|Cards that cost blood) costs?\b${CHANGE}`),
    "a negated cost filter, or one on the card's own cost, has no built rule yet",
  ],
  [
    new RegExp(String.raw`\bcosts? (?:you and )?(?:Harbingers of Skulls|Nosferatu|Followers of Set|Anarchs|Tremere)\b${CHANGE}`),
    "a cost charged to the minions of a clan or sect has no built rule yet",
  ],
  [
    new RegExp(String.raw`^(?:While|If) [^,]+ (?:is|are) ready, [^.]*\bcosts?\b${CHANGE}`),
    "a cost that holds only while a vampire is ready has no built rule yet",
  ],
  [
    new RegExp(String.raw`^While [^,]+ is acting, [^.]*\bcosts?\b${CHANGE}`),
    "a cost that holds only while the vampire acts has no built rule yet (the built one also counts blocking and combat)",
  ],
  [
    new RegExp(String.raw`\bcosts? an opposing vampire\b${CHANGE}`),
    "a cost on an opposing vampire alone has no built rule yet (the built one also charges an ally)",
  ],
  [
    new RegExp(String.raw`^(?:Frenzy cards played on|A haven played on or by)\b[^.]*\bcosts?\b${CHANGE}`),
    "a cost on frenzy cards or havens has no built rule yet (neither kind has a tag)",
  ],
  // §12.10.3 (question 12): two shapes the 0.13.00 audit missed.
  [/\bpays no (?:blood |pool )?costs?\b/, "a cost waived for a kind of card has no built rule yet (a built cost change is an amount)"],
  [/\b(?:can|to) reduce the cost of\b/, "a cost cut the vampire chooses, once each turn or by locking, has no built rule yet"],
  // §14.17.15: "The action to become Anarch costs vampires you control 0
  // blood" (Brunhilde, G3 ADV). It changes the rulebook's own action (p. 23,
  // p. 38: a +1 stealth undirected action costing 2 blood, or 1 with another
  // ready Anarch), which the engine doesn't have: sect change is a recorded
  // deviation. Go Anarch, the one way to become Anarch by hand (§13.12),
  // costs no blood, so the sentence would change nothing it can reach.
  [
    /\bactions? to become (?:an )?Anarch\b[^.]*\bcosts?\b/i,
    "the action to become Anarch (p. 23) isn't built, so its cost can't be changed (Go Anarch, the one way to become Anarch by hand, costs no blood)",
  ],
];

/** A cost sentence that fits a built shape: "<subject> cost(s) <payer>
 *  <amount> <resource>", with the riders cards print after it. */
const COST_FIT =
  /^(.+?) costs? (?:(.+?) )?((?:an|one|\d+) (?:fewer|less|additional)|[+-]\d+) (blood or pool|pool or blood|blood or life|blood|pool)(?: to (?:equip|play|recruit or employ))?(?: \(but never less than 0 pool\))?\.$/;
const DISC = String.raw`[A-Z][\w ]*? \[([a-z]{3})\]`;
const COST_TYPES: Record<string, PlayCostCardType> = {
  Combat: "combat",
  Reaction: "reaction",
  Strike: "strike",
  Action: "action",
  strike: "strike",
};

/**
 * Reads a hand vampire's cost sentences (§12.10.1). Each one that fits a
 * built `playCostMod` shape becomes that shape, or Doc Martina's
 * `rescueDiscount`, and leaves the ability; one whose shape needs a missing
 * piece refuses the vampire. Any other sentence stays as it was. A sect or
 * circle label ("Camarilla:", "Chicago Circle:") goes with its sentence.
 */
function readCostChanges(
  ability: string,
  name: string,
): { rest: string; mods: PlayCostMod[]; rescueDiscount?: { amount: number }; refused?: string } {
  const nameWords = name
    .replace(/\s*\(.*$/, "")
    .split(/[\s,]+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w !== "");
  // "Magdalena" on Magdelena Schaefer's card: a printed misspelling, so a
  // payer word matches a name word by its first four letters.
  const isSelf = (payer: string): boolean =>
    /^(?:him|her|them)$/.test(payer) ||
    payer
      .replace(/^the /i, "")
      .split(/\s+/)
      .every((w) => nameWords.some((n) => n === w.toLowerCase() || (w.length >= 4 && n.startsWith(w.toLowerCase().slice(0, 4)))));
  const mods: PlayCostMod[] = [];
  let rescueDiscount: { amount: number } | undefined;
  let rest = ability;
  for (const raw of ability.split(/(?<=\.)\s+/)) {
    const s = raw.replace(/^[A-Z][^:.]*: /, "");
    const refused = COST_REFUSED.find(([re]) => re.test(s));
    if (refused) return { rest, mods, refused: `${refused[1]}: "${raw.trim()}"` };
    // §12.10.3: "Javier burns 1 less blood when rescuing a vampire in
    // torpor" is the same rescuer's discount, in other words.
    const burns = /^(.+?) burns (\d+) (?:less|fewer) blood when rescuing a vampire (?:in|from) torpor\.$/.exec(s);
    if (burns && isSelf(burns[1]!)) {
      rescueDiscount = { amount: Number(burns[2]) };
      rest = rest.replace(raw, " ").trim();
      continue;
    }
    const m = COST_FIT.exec(s);
    if (!m) continue;
    const [, subject, payer, amt, res] = m as unknown as [string, string, string | undefined, string, string];
    const n = /^[+-]/.test(amt) ? Number(amt) : (/^(?:an|one)\b/.test(amt) ? 1 : Number(/^\d+/.exec(amt)![0])) * (/additional/.test(amt) ? 1 : -1);
    const pays: PlayCostMod["pays"] =
      res === "blood" ? "blood" : res === "pool" ? "pool" : res === "blood or life" ? "bloodOrLife" : "bloodOrPool";
    let mod: PlayCostMod | undefined;
    let d: RegExpExecArray | null;
    if (payer === undefined) {
      // "Strikes against Lucian cost an additional blood or life":
      // Djeneba's shape, charged to whoever is fighting him.
      const against = /^Strikes against (.+)$/.exec(subject);
      if (against && isSelf(against[1]!)) mod = { amount: n, pays, cardTypes: ["strike"], opposingBearer: {} };
    } else if (payer === "you") {
      // "Master cards targeting Walker cost you 1 additional pool": Secure
      // Haven's target key and Villein's controller.
      const target = /^Master cards targeting (.+)$/.exec(subject);
      if (target && isSelf(target[1]!)) mod = { amount: n, pays, cardTypes: ["master"], onTarget: true, controllerOnly: true };
    } else if (!isSelf(payer)) {
      continue;
    } else if (subject === "Rescuing a vampire from torpor") {
      if (n < 0 && pays === "blood") rescueDiscount = { amount: -n };
    } else if ((d = new RegExp(`^(?:Cards (?:requiring|that require) ${DISC}|${DISC} cards)$`).exec(subject))) {
      mod = { amount: n, pays, requiresDiscipline: [(d[1] ?? d[2])!] };
    } else if ((d = new RegExp(`^(Combat|Reaction|Strike|Action) cards(?: and (strike) cards)?(?: (?:requiring|that require) ${DISC})?$`).exec(subject))) {
      mod = {
        amount: n,
        pays,
        cardTypes: [COST_TYPES[d[1]!]!, ...(d[2] ? [COST_TYPES[d[2]]!] : [])],
        ...(d[3] ? { requiresDiscipline: [d[3]] } : {}),
      };
    } else if (subject === "Equipment") {
      mod = { amount: n, pays, cardTypes: ["equipment"] };
    } else if (subject === "Weapons") {
      mod = { amount: n, pays, tags: ["weapon"] };
    } else if ((d = /^Cards requiring an? ([A-Z][\w ]*)$/.exec(subject)) && ALL_CLANS.includes(d[1]!)) {
      mod = { amount: n, pays, requiresClan: [d[1]!] };
    } else if ((d = /^Allies requiring an? ([A-Z][\w ]*)$/.exec(subject)) && ALL_CLANS.includes(d[1]!)) {
      mod = { amount: n, pays, cardTypes: ["ally"], requiresClan: [d[1]!] };
    } else if ((d = /^(\w+)s \(allies and retainers\)$/.exec(subject))) {
      // The parenthetical describes the sub-type; Kuyén's built shape keys
      // on the tag alone.
      mod = { amount: n, pays, tags: [d[1]!.toLowerCase()] };
    } else if ((d = /^Actions to recruit or employ (\w+)s$/.exec(subject))) {
      mod = { amount: n, pays, cardTypes: ["ally", "retainer"], tags: [d[1]!] };
    } else if ((d = new RegExp(`^Allies and retainers(?: requiring (?:an? )?(?:([A-Z]\\w+)(?: or ${DISC})?|${DISC} or ([A-Z]\\w+)))?$`).exec(subject))) {
      const clan = d[1] ?? d[4];
      const disc = d[2] ?? d[3];
      if (clan !== undefined && !ALL_CLANS.includes(clan)) continue;
      mod = {
        amount: n,
        pays,
        cardTypes: ["ally", "retainer"],
        ...(clan !== undefined ? { requiresClan: [clan] } : {}),
        ...(disc !== undefined ? { requiresDiscipline: [disc] } : {}),
        ...(clan !== undefined && disc !== undefined ? { clanOrDiscipline: true } : {}),
      };
    }
    if (mod === undefined && !(subject === "Rescuing a vampire from torpor" && rescueDiscount)) continue;
    if (mod) mods.push(mod.opposingBearer || mod.onTarget ? mod : { ...mod, minions: "bearer" });
    rest = rest.replace(raw, " ").trim();
  }
  return { rest, mods, ...(rescueDiscount ? { rescueDiscount } : {}) };
}

/** "Princes cannot block Ellison", "Minions in combat with her cannot press
 *  to continue combat": a "cannot" whose subject is not the vampire itself
 *  restricts an opponent (answer 5). A subject that is a pronoun, or only
 *  words of the vampire's own name, tightens the vampire, which the table
 *  honours by declining the move. */
const CANNOT = /^(.*?)\b(?:cannot|can't|may not)\b/i;
function restrictsAnother(sentence: string, name: string): boolean {
  const m = CANNOT.exec(sentence.replace(/^Black Hand:\s*/, ""));
  if (!m) return false;
  const subject = m[1]!.split(",").pop()!.trim().replace(/\/|\./g, "");
  if (/^(?:he|she|it|they)$/i.test(subject)) return false;
  const own = new Set(name.replace(/\s*\(.*$/, "").split(/[\s,]+/).filter((w) => w !== ""));
  const words = subject.split(/\s+/).filter((w) => w !== "");
  return words.length === 0 || !words.every((w) => own.has(w));
}

/**
 * A hand vampire's bar on who may block it (§12.3), read into the statics
 * built cards use: "Allies cannot block <it>" is Libertas's
 * `alliesCannotBlock`; a clan list or a capacity bound is Rexton's and
 * Cloak of the Abalone's `cannotBeBlockedBy`. `<it>` is "him", "her",
 * "them", the vampire's first name or its full name. A sentence of this
 * shape with a term the statics can't check (a title, "younger", a named
 * vampire) is left in the ability, for the restriction readers to refuse.
 */
function readBlockBars(
  ability: string,
  name: string,
): {
  rest: string;
  alliesCannotBlock?: true;
  cannotBeBlockedBy?: NonNullable<HandVampireDef["cannotBeBlockedBy"]>;
} {
  const full = name.replace(/\s*\(.*$/, "");
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const it = `(?:him|her|them|${esc(full)}|${esc(/^[^\s,]+/.exec(full)![0])})`;
  const bar = new RegExp(`^(.+?) cannot (?:attempt to )?block ${it}\\.$`);
  let rest = ability;
  let alliesCannotBlock: true | undefined;
  const by: NonNullable<HandVampireDef["cannotBeBlockedBy"]> = {};
  for (const s of ability.split(/(?<=\.)\s+/)) {
    const m = bar.exec(s.trim());
    if (!m) continue;
    const who = m[1]!;
    let read = false;
    if (who === "Allies") {
      alliesCannotBlock = true;
      read = true;
    } else if (/^(?:Allies and v|V)ampires with capacity \d+ or (?:less|more)$/.test(who)) {
      const c = /capacity (\d+) or (less|more)$/.exec(who)!;
      if (who.startsWith("Allies")) {
        if (c[2] !== "less") continue;
        by.kinds = ["ally"];
      }
      if (c[2] === "less") by.maxCapacity = Number(c[1]);
      else by.minCapacity = Number(c[1]);
      read = true;
    } else {
      const clans = who.split(/,\s*|\s+(?:and|or)\s+/).map(clanOf);
      if (clans.length > 0 && clans.every((c) => ALL_CLANS.includes(c))) {
        by.clans = clans;
        read = true;
      }
    }
    if (read) rest = rest.replace(s, " ").replace(/\s+/g, " ").trim();
  }
  if ((by.kinds?.length ?? 0) > 0 && alliesCannotBlock) delete by.kinds;
  return {
    rest,
    ...(alliesCannotBlock ? { alliesCannotBlock } : {}),
    ...(Object.keys(by).length > 0 ? { cannotBeBlockedBy: by } : {}),
  };
}

/** "…as a +1 stealth Ⓓ action", "…as an action": the action a vampire's
 *  ability prints, played as a granted action whose success opens the
 *  window. Group 1 is the stealth, group 2 the "Ⓓ". */
const VAMPIRE_ACTION = /\bas an? (?:\+(\d+) stealth )?(Ⓓ\s*)?action\b/g;
/** `VAMPIRE_ACTION` as a plain test (that one is global). */
const VAMPIRE_ACTION_SENTENCE = /\bas an? (?:\+\d+ stealth )?(?:Ⓓ\s*)?action\b/;
/** A printed rush's target terms the built crypt rush reads (§12.4):
 *  "a locked minion", "any ready minion controlled by another Methuselah",
 *  "a younger vampire", "a vampire of capacity below 4 controlled by your
 *  predator or prey". Group 1 the state or age, 2 the kind, 3 the
 *  capacity bound, 4 whose. */
const VAMPIRE_RUSH_TARGET =
  /^(?:a|an|any) (?:ready )?(?:(locked|younger|older) )?(?:ready )?(minion|vampire)(?: of capacity below (\d+))?(?: controlled by (another Methuselah|your predator or prey))?$/;
/** An action of a kind a plain granted action can't be (p. 21–24). */
const VAMPIRE_ACTION_KIND = /\b(?:political|hunt|bleed|equip|employ|recruit|rescue|diablerize|enter combat)\b/i;

/** A Gargoyle's "Flight [FLIGHT]." (§14.16). */
const FLIGHT_SENTENCE = "Flight [FLIGHT].";

/**
 * Every action kind the engine announces. A `Record` so that a new kind
 * fails the typecheck here: "non-bleed actions" is every other kind, and a
 * kind left off this list would silently drop out of it (§14.17.14).
 */
const EVERY_ACTION_KIND: Record<ActionKind, true> = {
  bleed: true,
  hunt: true,
  leaveTorpor: true,
  diablerize: true,
  rescue: true,
  equip: true,
  becomeAnarch: true,
  cardEffect: true,
};
/** "bleed" / "bleeding" and "hunt" / "hunting": the two kinds a self-penalty
 *  names. */
const PENALTY_KIND: Record<string, ActionKind> = { bleed: "bleed", bleeding: "bleed", hunt: "hunt", hunting: "hunt" };
/** A title a self-penalty names ("a ready primogen"). */
const PENALTY_TITLES: ReadonlySet<string> = new Set([
  "primogen", "prince", "baron", "justicar", "bishop", "archbishop", "priscus", "cardinal", "regent",
]);

/**
 * §14.17.14 (owner, 2026-12-21): a vampire's own lasting penalty, read into
 * the built conditional static that fits it, so the engine applies it by
 * itself. `who` is the vampire's printed short name or a pronoun. Exact
 * sentences only, one shape each, with the minus sign printed; anything
 * else is left in the ability, where `vampireRefusal` refuses it.
 *
 * - "<who> gets -N stealth when bleeding | when hunting" (Royce, Volo):
 *   `actionKinds`.
 * - "<who> gets -N stealth | intercept on | during (non-)bleed | hunt
 *   actions" (Christine, Céleste, Harlan, Kisha): `actionKinds`, or every
 *   other kind for "non-".
 * - "<who> gets -N intercept against older vampires" (Delilah):
 *   `actingMinion` older vampire, Bret Stryker's and Azucena's field.
 * - "<who> gets -N intercept when attempting to block <clan> and <clan>"
 *   (Richard Tauber): `actingMinion.clan`, the union Hugo's reads.
 * - "<who> gets -N strength (when) in combat with an ally | a <clan>"
 *   (Alfred, Blythe, Erinyi): `inCombatWith`, Kevin Jackson's field.
 * - "<who> gets -N bleed when bleeding a Methuselah who controls a ready
 *   <title>" (Maldavis): a bleed with `targetControlsReadyTitle`, Sarah
 *   Brando's field.
 * - "<who> gets an additional +N stealth when hunting, but -M stealth on
 *   any other actions" (Jayne Jonestown): two statics, +N on hunts (over
 *   the hunt's own +1, p. 21) and -M on every other kind.
 */
export function readOwnPenalty(sentence: string, who: string): ConditionalStatic[] | undefined {
  const otherKinds = (kind: ActionKind): ActionKind[] => (Object.keys(EVERY_ACTION_KIND) as ActionKind[]).filter((k) => k !== kind);
  const when = new RegExp(`^${who} gets -(\\d) stealth when (bleeding|hunting)\\.$`).exec(sentence);
  if (when) return [{ stealth: -Number(when[1]), actionKinds: [PENALTY_KIND[when[2]!]!] }];
  const during = new RegExp(`^${who} gets -(\\d) (stealth|intercept) (?:on|during) (non-)?(bleed|hunt) actions\\.$`).exec(sentence);
  if (during) {
    const kind = PENALTY_KIND[during[4]!]!;
    return [{ [during[2] as "stealth" | "intercept"]: -Number(during[1]), actionKinds: during[3] ? otherKinds(kind) : [kind] }];
  }
  const huntOnly = new RegExp(`^${who} gets an additional \\+(\\d) stealth when hunting, but -(\\d) stealth on any other actions\\.$`).exec(sentence);
  if (huntOnly) {
    return [
      { stealth: Number(huntOnly[1]), actionKinds: ["hunt"] },
      { stealth: -Number(huntOnly[2]), actionKinds: otherKinds("hunt") },
    ];
  }
  const older = new RegExp(`^${who} gets -(\\d) intercept against older vampires\\.$`).exec(sentence);
  if (older) return [{ intercept: -Number(older[1]), actingMinion: { kind: "vampire", older: true } }];
  const block = new RegExp(`^${who} gets -(\\d) intercept when attempting to block (\\p{Lu}[\\p{L} ]*?)(?: and (\\p{Lu}[\\p{L} ]*?))?\\.$`, "u").exec(sentence);
  if (block) {
    const clans = [block[2]!, ...(block[3] !== undefined ? [block[3]] : [])].map(clanOf);
    return clans.every((c) => ALL_CLANS.includes(c)) ? [{ intercept: -Number(block[1]), actingMinion: { clan: clans } }] : undefined;
  }
  const combat = new RegExp(`^${who} gets -(\\d) strength (?:when )?in combat with (?:an (ally)|an? (\\p{Lu}[\\p{L} ]*?))\\.$`, "u").exec(sentence);
  if (combat) {
    if (combat[2] !== undefined) return [{ strength: -Number(combat[1]), inCombatWith: { kind: "ally" } }];
    const clan = clanOf(combat[3]!);
    return ALL_CLANS.includes(clan) ? [{ strength: -Number(combat[1]), inCombatWith: { clan } }] : undefined;
  }
  const title = new RegExp(`^${who} gets -(\\d) bleed when bleeding a Methuselah who controls a ready ([a-z]+)\\.$`).exec(sentence);
  if (title && PENALTY_TITLES.has(title[2]!)) {
    return [
      {
        bleed: -Number(title[1]),
        actionKinds: ["bleed"],
        controller: { targetControlsReadyTitle: [title[2] as VampireTitle] },
      },
    ];
  }
  return undefined;
}
/** What `vampireRefusal` says of a self-penalty `readOwnPenalty` doesn't
 *  read: its condition is one no built static checks (§14.17.14). */
const OWN_PENALTY_WHY = "its own penalty has a condition no built static checks, so the engine can't apply it by itself";

/**
 * §14.16 (step 6 of §14.7): the vampire reader audited against the lists
 * for a card in play. Every entry of `PERMANENT_REFUSED` and `ALLY_REFUSED`
 * is asked of a vampire's ability too, except the two a vampire's own
 * text answers differently:
 * - `FAILS_REFUSED`: "you may burn the Edge to cause the action to fail"
 *   (Victorine Lafourcade) is its player's choice, made from the vampire's
 *   window with the built `failAction` tool. A fail the vampire's player
 *   doesn't choose is still refused (`VAMPIRE_FAILS`).
 * - `REMOVED_REFUSED`: a card in an ash heap, or the top card of a crypt,
 *   leaves the game by the move tool ("remove … in any ash heaps from the
 *   game", Luna Giovanni). The vampire itself, or any other card, is still
 *   refused.
 * A vampire's own lasting penalty ("Royce gets -1 stealth when bleeding")
 * was the third until §14.17.14 (owner, 2026-12-21): one that fits a built
 * static is lifted by `readOwnPenalty` before this is asked, and any other,
 * by its name or a pronoun, is refused here (`extras`), as
 * `SELF_PENALTY_REFUSED` refuses "this vampire gets -1 …".
 * `extras` are the shapes those lists miss in a vampire's words.
 */
function vampireRefusal(text: string, name: string): string | undefined {
  const own = ownNames(name);
  const extras: Array<[RegExp, string]> = [
    // §14.17.14: "If Harlan is diablerized, no blood hunt can be called"
    // (Harlan Graves). The engine calls the blood hunt by itself
    // (`pushBloodHunt`, p. 35). March Halcyon's `noBloodHuntIfDiablerized`
    // is a built card's bar on the vampire diablerized, which this reader
    // doesn't lift yet.
    [/\bno blood hunt can be called\b/i, "a bar on the blood hunt for diablerizing this vampire can't be read yet"],
    // §14.17.14: "During your unlock phase, roll a 6-sided die. On a 1 or 2,
    // Ozzy gets +1 stealth, on a 5 or 6, Ozzy gets -1 bleed …" (J. Oswald
    // "Ozzy" Hyde-White): no built tool rolls a die and holds its result
    // on the vampire until the next unlock phase.
    [/\broll a \d+-sided die\b/i, "a die roll's lasting result on this vampire has no built tool, so the engine can't apply it by itself"],
    // §14.17.14: "Fabrizia gets -2 votes", "she gets -1 bleed" (Arriette,
    // Fairuza, Hillanvale): a penalty on the vampire itself whose condition
    // `readOwnPenalty` has no static for. The pronoun is the vampire's own:
    // no dealt vampire's text gives one to another minion (checked at build).
    [new RegExp(String.raw`\b(?:the )?(?:${own}|[Hh]e|[Ss]he|[Tt]hey) ${SELF_PENALTY_TERMS}`), OWN_PENALTY_WHY],
    // "Remove this Grotesque from the game", "you can remove her from the
    // game to gain 11 pool": no move tool takes a minion in play out.
    [
      new RegExp(String.raw`\bremove (?:him|her|them|itself|this [\w'-]+|${own}) from the game\b`, "i"),
      "removing a minion in play from the game can't be played by hand yet",
    ],
    // "Yavu moves to the uncontrolled region" (NO_TOOL's reason, for the
    // vampire's own move, which its pattern misses).
    [
      new RegExp(String.raw`\b(?:${own}) moves? to (?:the|his or her|their|your) uncontrolled region\b`),
      "no move tool sends a minion in play to an uncontrolled region yet",
    ],
    // "A non-titled vampire you control becomes Anarch" (Gilbert Duane):
    // `PERMANENT_REFUSED`'s "considered Camarilla", in other words.
    [/\b(?:vampire|minion) (?:you control )?becomes? (?:an? )?(?:Camarilla|Sabbat|Anarch|Independent|Laibon)\b/, "sect changes are out of scope"],
    // "Make a younger non-titled Sabbat vampire you control Black Hand"
    // (Gerald FitzGerald): `PERMANENT_REFUSED`'s trait a card gives.
    [/\bmake [^.]*\b(?:Black Hand|a Seraph|Red List|infernal)\b/, "giving a minion a trait can't be played by hand yet"],
    // "Skip the Determine Range step": refused for any wording but
    // Cailean's, which `handVampireDef` lifts before asking (§14.17.5),
    // as the range tool carries it out.
    [/\bskip the Determine Range step\b/i, "skipping the Determine Range step has no tool yet"],
  ];
  const lists = [
    ...extras,
    ...PERMANENT_REFUSED.filter((e) => e !== FAILS_REFUSED),
    ...ALLY_REFUSED.filter((e) => e !== REMOVED_REFUSED),
  ];
  for (const [re, why] of lists) {
    const hit = re.exec(text);
    if (hit) return `${why}: "${hit[0].trim()}"`;
  }
  for (const s of text.split(/(?<=\.)\s+/)) {
    if (FAILS_REFUSED[0].test(s) && !VAMPIRE_FAILS.test(s)) return `${FAILS_REFUSED[1]}: "${s.trim()}"`;
    // The move tool's two pairs out of the game: a card in any ash heap, and
    // the top card of any crypt (`ops.removeTopOfCryptFromGame`).
    if (REMOVED_REFUSED[0].test(s) && !/\bash heaps?\b|\btop card of [^.]*\bcrypt\b/i.test(s)) {
      return `${REMOVED_WHY}: "${s.trim()}"`;
    }
  }
  return undefined;
}
/** "<Someone> may burn … to cause <an action> to fail": the player's own
 *  choice, the `failAction` tool's (§14.16). */
const VAMPIRE_FAILS = /\b(?:may|can)\b[^.]*\bto cause\b[^.]*\bto fail\b/i;

/**
 * A vampire the registry lacks, as an Any card table deals it: its stats,
 * which the engine enforces, and its ability, which its player plays by
 * hand. Refused when its sect, title or a trait can't be modelled, or its
 * ability loosens a rule or needs a tool there isn't (owner answer 5).
 *
 * An advanced vampire's `[MERGED]` line never refuses the card. When the
 * line can't be played, only the merge is refused (owner, 2026-12-24;
 * docs/hand-play-merge-design.md §7).
 */
export function handVampireDef(card: CatalogCard): HandVampireVerdict {
  const v = unmergedVampireDef(card);
  if ("refused" in v || !isAdvancedName(card.name)) return v;
  const line = readMergedLine(card);
  if ("refused" in line) return { def: { ...v.def, mergeRefused: line.refused } };
  // One entry holds one granted action and one hand-size static, so a line
  // that gives a second one has no place to go. No card prints both.
  const { rush, handSizeAura } = line.merged;
  if ((rush && (v.def.rush || v.def.action || v.def.actionSearch)) || (handSizeAura && v.def.handSizeAura)) {
    return { def: { ...v.def, mergeRefused: "a second action or hand-size rule on one card has no built rule yet" } };
  }
  return { def: { ...v.def, merged: line.merged } };
}

export type MergedLineVerdict = { merged: HandMergedLine } | { refused: string };

const upperOrLower = (word: string): string => `[${word[0]!.toUpperCase()}${word[0]!}]${word.slice(1)}`;
const MERGED_TITLES = ["[Ii]nner [Cc]ircle", ...Object.keys(TITLE_WORDS).map(upperOrLower)].join("|");
/** An opening that names a title, whether or not the engine has it: Karsh's
 *  "Imperator (3 votes)", Kemintiri's "3 votes (titled)". */
const NAMES_A_TITLE = new RegExp(`\\b(?:${MERGED_TITLES}|[Ii]mperator|titled)\\b|\\(\\d+ votes?\\)`);
const MERGED_SECTS = "Camarilla|Sabbat|Anarch|Independent|Laibon";
/** Effects that no tool applies, and that the readers of a plain vampire and
 *  of a card in play let through. For `[MERGED]` lines only: cards that print
 *  the first two are dealt today (Basilia, Drum of Xipe Totec). */
const MERGED_REFUSED: ReadonlyArray<[RegExp, string]> = [
  // The aggravated tool works in the window of a strike made by hand, and a
  // vampire's own window isn't one.
  [/\bhand strikes?\b[^.]*\baggravated\b|\baggravated hand strikes?\b/i, "making hand strikes aggravated has no tool yet"],
  [/\bhas (?:basic|superior) (?:\[[a-zA-Z]{3}\]|[A-Z][a-z]+)/, "a Discipline grant can't be played by hand"],
  [/\bcapacity is (?:not )?(?:reduced|increased)\b/i, "a change of capacity has no tool yet"],
  [/\bbecomes? non-/i, "taking a trait away has no tool yet"],
];
const MERGED_DISC = String.raw`\p{Lu}[\p{L} ]*? \[([a-zA-Z]{3})\]`;

/**
 * An advanced vampire's `[MERGED]` line, or why the merge can't be played
 * (docs/hand-play-merge-design.md §2). It fails closed: a sect or a title is
 * read only when the whole opening, up to the first period or colon, is a
 * sect, the card's own clan, a title that the engine has, and its city.
 * The text goes through every check that a plain vampire's does, so the
 * decisions about what can be played by hand hold for it too.
 */
export function readMergedLine(card: CatalogCard): MergedLineVerdict {
  const lines = card.text.split("\n").filter((l) => /^\s*\[MERGED\]/.test(l));
  if (lines.length === 0) return { merged: {} };
  if (lines.length > 1) return { refused: "its [MERGED] text can't be read" };
  const line = lines[0]!.replace(/^\s*\[MERGED\]\s*/, "").trim();

  const opening = /^[^.:]*/.exec(line)![0].trim();
  const own = [card.clans[0] ?? "", ...Object.keys(CLAN_ALIASES).filter((a) => CLAN_ALIASES[a] === card.clans[0])]
    .filter((c) => c !== "")
    .join("|");
  const parts = new RegExp(
    `^(?:(${MERGED_SECTS})(?: |$))?(?:(?:${own})(?: |$))?(?:(${MERGED_TITLES})(?: of (\\p{Lu}[\\p{L}'-]*(?: \\p{Lu}[\\p{L}'-]*)*))?)?$`,
    "u",
  ).exec(opening);
  const merged: HandMergedLine = {};
  let text = line;
  if (parts && (parts[1] !== undefined || parts[2] !== undefined)) {
    // The one reader of sects, titles and cities wants a sect in front. The
    // card's own is lent to it, and not kept: a title alone mustn't move a
    // vampire that changed sects.
    const clause = readCryptClause(`${parts[1] === undefined ? `${card.sect ?? "Camarilla"} ` : ""}${opening}.`);
    const wantsCity = clause.title !== null && CITY_TITLES.includes(clause.title);
    if (
      clause.sect === null ||
      clause.ability !== null ||
      (clause.title === null) !== (parts[2] === undefined) ||
      wantsCity !== (parts[3] !== undefined) ||
      clause.titleCity !== parts[3]
    ) {
      return { refused: `its merged sect or title can't be read: "${opening}"` };
    }
    if (parts[1] !== undefined) merged.sect = clause.sect;
    if (clause.title !== null) merged.title = clause.title;
    if (clause.titleCity !== undefined) merged.city = clause.titleCity;
    text = line.slice(line.indexOf(opening) + opening.length + 1).trim();
  } else if (NAMES_A_TITLE.test(opening) || new RegExp(`^(?:${MERGED_SECTS}|${own})\\b`).test(opening)) {
    return { refused: `its merged sect or title can't be read: "${opening}"` };
  }

  // "Gengis gets +1 level of Auspex [aus] and Celerity [cel]." and "…, and
  // she has superior Spiritus [SPI].", whose first half stays as text.
  const first = /^[^\s,(]+/.exec(card.name)![0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const disciplines: Record<string, MergedLevel> = {};
  const more = new RegExp(`^(?:${first}|He|She) gets \\+1 level of ${MERGED_DISC}(?: and ${MERGED_DISC})?\\.$`, "u").exec(text);
  const superior = new RegExp(`^(?:(.+), and (?:he|she)|${first}|He|She) has superior ${MERGED_DISC}\\.$`, "u").exec(text);
  if (more) {
    for (const code of [more[1], more[2]]) if (code !== undefined) disciplines[code.toLowerCase()] = 1;
    text = "";
  } else if (superior) {
    disciplines[superior[2]!.toLowerCase()] = "superior";
    text = superior[1] === undefined ? "" : `${superior[1]}.`;
  }
  if (Object.keys(disciplines).length > 0) merged.disciplines = disciplines;

  if (text === "") return { merged };
  const noTool = MERGED_REFUSED.find(([re]) => re.test(text));
  if (noTool) return { refused: noTool[1] };
  const v = unmergedVampireDef({ ...card, title: null, text: `Independent: ${text}` });
  // The reason alone, because the table puts it in a sentence of its own.
  if ("refused" in v) return { refused: v.refused.replace(/: ".*"$/s, "") };
  const extra = Object.keys(v.def).filter((k) => !MERGED_TEXT_KEYS.has(k));
  if (extra.length > 0) return { refused: `a rule that applies only while merged isn't built yet (${extra.join(", ")})` };
  if (v.def.ability !== undefined) merged.ability = v.def.ability;
  if (v.def.rush) merged.rush = v.def.rush;
  if (v.def.handSizeAura) merged.handSizeAura = v.def.handSizeAura;
  return { merged };
}
/** What reading the line's text as a vampire's may fill in: the card's own
 *  face, and what `HandMergedLine` carries. */
const MERGED_TEXT_KEYS: ReadonlySet<string> = new Set([
  ...["id", "name", "clan", "capacity", "group", "disciplines", "sect", "title", "path", "text", "image"],
  ...["ability", "rush", "handSizeAura"],
]);

/** The vampire as it is before a merge, whatever its `[MERGED]` line says. */
function unmergedVampireDef(card: CatalogCard): HandVampireVerdict {
  if (card.kind !== "crypt" || !card.types.includes("Vampire")) {
    return { refused: "imbued are out of scope" };
  }
  if (card.capacity === null || card.group === null || card.clans.length !== 1) {
    return { refused: "its capacity, group or clan can't be read" };
  }
  const clause = readCryptClause(card.text);
  // The parse must agree with KRCG's own title field, or the vampire would
  // be dealt with the wrong votes.
  // KRCG writes a printed vote count as "1 vote" / "2 votes"; the engine
  // calls those titles `votes1` / `votes2` (p. 40).
  const squeezed = card.title?.toLowerCase().replace(/\s+/g, "") ?? null;
  const printed = squeezed === "1vote" ? "votes1" : squeezed === "2votes" ? "votes2" : squeezed;
  if ((printed ?? null) !== (clause.title?.toLowerCase() ?? null)) {
    return { refused: `its title can't be read: "${card.title ?? "none"}"` };
  }
  const disciplines: Record<string, "basic" | "superior"> = {};
  for (const [code, level] of Object.entries(card.levels)) disciplines[code.toLowerCase()] = level;

  const traits = new Set<VampireTrait>();
  let circle: string | undefined;
  let slaveOf: string | undefined;
  let flight = false;
  const loosened: Partial<HandVampireDef> = {};
  let handSize: HandVampireDef["handSize"];
  const kept: string[] = [];
  // The merged text is `readMergedLine`'s, so it never refuses the card.
  const lines = (clause.ability ?? "").split("\n").filter((l) => !/^\s*\[MERGED\]/.test(l));
  for (const s of lines.join("\n").split(/(?<=\.)\s+|\n/)) {
    let t = s.trim();
    for (let p = TRAIT_PREFIX.exec(t); p; p = TRAIT_PREFIX.exec(t)) {
      traits.add(VAMPIRE_TRAITS[`${p[1]}.`]!);
      t = t.slice(p[0].length).trim();
    }
    const slave = SLAVE.exec(t);
    if (slave) {
      slaveOf = slave[1]!;
      t = t.slice(slave[0].length).trim();
    }
    if (t === "") continue;
    if (t in VAMPIRE_TRAITS) {
      const trait = VAMPIRE_TRAITS[t];
      if (trait) traits.add(trait);
      continue;
    }
    // §14.16: a Gargoyle's "Flight [FLIGHT].", the `flight` tag every built
    // flight check reads. Any other sentence naming flight is refused below.
    if (t === FLIGHT_SENTENCE) {
      flight = true;
      continue;
    }
    const c = CIRCLE.exec(t);
    if (c) {
      circle = c[1]!;
      continue;
    }
    const plain = HAND_SIZE_PLAIN.exec(t);
    const ready = HAND_SIZE_READY.exec(t);
    if ((plain || ready) && handSize === undefined) {
      const n = plain ? plain[1]! : (ready![1] ?? ready![2]!);
      handSize = { amount: n === "one" ? 1 : Number(n), whileReady: ready !== null };
      continue;
    }
    const loose = readLoosening(t);
    if (loose) {
      Object.assign(loosened, loose);
      continue;
    }
    kept.push(t);
  }
  let ability = kept.join(" ");

  // §12.4: a printed rush ("Theo can enter combat with a minion as a Ⓓ
  // action") is the built crypt rush, and "When Michael enters combat, …"
  // opens its window as each combat it is in begins. Both are taken out of
  // the ability first, so the plain-action and `NO_TOOL` readers never see
  // them. The subject must be the vampire itself.
  const who = `(?:${/^[^\s,(]+/.exec(card.name)![0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|He|She|They)`;
  const ownRush = new RegExp(
    `^${who} (?:can|may) enter combat with (.+?) as an? (?:\\+(\\d+) stealth )?Ⓓ\\s*action(?: that costs (\\d+) (blood|pool))?\\.$`,
  );
  const ownTrigger = new RegExp(`^(?:When|After) ${who} enters combat, (.+)$`);
  let rush: HandVampireDef["rush"];
  let entersCombat = false;
  for (const s of ability.split(/(?<=\.)\s+/)) {
    if (new RegExp(`^${who} (?:can|may) enter combat with\\b`).test(s) && VAMPIRE_ACTION_SENTENCE.test(s)) {
      const r = ownRush.exec(s);
      const t = r ? VAMPIRE_RUSH_TARGET.exec(r[1]!) : null;
      if (!r || !t) return { refused: `its rush target can't be checked yet: "${s}"` };
      rush = {
        targets: t[2] as "minion" | "vampire",
        ...(t[1] === "locked" ? { lockedOnly: true as const } : {}),
        ...(t[1] === "younger" ? { youngerOnly: true as const } : {}),
        ...(t[1] === "older" ? { olderOnly: true as const } : {}),
        // "Of capacity below 4" is a capacity of 3 or less.
        ...(t[3] !== undefined ? { vampireMaxCapacity: Number(t[3]) - 1 } : {}),
        ...(t[4] === "another Methuselah" ? { othersOnly: true as const } : {}),
        ...(t[4] === "your predator or prey" ? { controlledBy: "predatorOrPrey" as const } : {}),
        ...(r[2] !== undefined ? { stealth: Number(r[2]) } : {}),
        ...(r[3] !== undefined ? { cost: { [r[4]!]: Number(r[3]) } as { blood?: number; pool?: number } } : {}),
      };
      ability = ability.replace(s, " ").trim();
      continue;
    }
    const trigger = ownTrigger.exec(s);
    if (trigger) {
      entersCombat = true;
      ability = ability.replace(s, trigger[1]!).trim();
    }
  }
  // "If that action is successful, she gets an optional maneuver in the
  // first round of the resulting combat" (Massassi): a rider of the rush,
  // which the built crypt rush carries no credit for. §12.4: refused.
  if (rush) {
    const rider = ability.split(/(?<=\.)\s+/).find((s) => /\b(?:resulting|that|this) combat\b/i.test(s));
    if (rider !== undefined) return { refused: `a rider on its rush that no built credit carries can't be played by hand yet: "${rider}"` };
  }

  // §12.3: "Allies cannot block her", "Toreador and Toreador antitribu
  // cannot block Antoinette", "Vampires with capacity 3 or less cannot
  // block Sha-Ennu": a bar on its blockers that a built static enforces
  // for every seat, bots included. Taken out of the ability, so the
  // restriction readers below never see it.
  const bars = readBlockBars(ability, card.name);
  ability = bars.rest;

  // §14.17.4: "Carolina is immune to damage from allies and retainers." The
  // built `immuneToDamageFrom` static on its crypt entry, asked wherever
  // damage is made (in combat, outside it, after it), so nothing is left to
  // apply by hand and the sentence is taken out of the ability. That exact
  // wording, by the printed short name; any other immunity is still refused
  // by the audit below (`PERMANENT_REFUSED`'s "immune to").
  // §14.17.16: "Mictlantecuhtli is immune to damage from weapons." The same
  // static, naming weapons: damage a weapon makes carries `fromWeapon`
  // (a weapon card's strike, and Talbot's Chainsaw's unlock damage).
  const first = /^[^\s,(]+/.exec(card.name)![0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ownImmunities: Array<[RegExp, NonNullable<HandVampireDef["immuneToDamageFrom"]>]> = [
    [new RegExp(`^${first} is immune to damage from allies and retainers\\.$`), ["ally", "retainer"]],
    [new RegExp(`^${first} is immune to damage from weapons\\.$`), ["weapon"]],
  ];
  let immuneToDamageFrom: HandVampireDef["immuneToDamageFrom"];
  for (const s of ability.split(/(?<=\.)\s+/)) {
    const own = ownImmunities.find(([re]) => re.test(s));
    if (!own) continue;
    immuneToDamageFrom = [...(immuneToDamageFrom ?? []), ...own[1]];
    ability = ability.replace(s, " ").replace(/\s+/g, " ").trim();
  }

  // §14.17.14 (owner, 2026-12-21): a penalty on the vampire itself that a
  // built conditional static expresses becomes that static on its crypt
  // entry, so the engine applies it and nothing is left to apply by hand.
  // The sentence is taken out of the ability; any other self-penalty is
  // refused by the audit below.
  const ownPenalties: ConditionalStatic[] = [];
  for (const s of ability.split(/(?<=\.)\s+/)) {
    const pen = readOwnPenalty(s, who);
    if (!pen) continue;
    ownPenalties.push(...pen);
    ability = ability.replace(s, " ").replace(/\s+/g, " ").trim();
  }

  // §14.17.20 (owner, 2026-12-22): the votes a vampire's text gives in a
  // blood hunt referendum become statics on its crypt entry, so the engine
  // counts them for every seat, bots included. Three exact sentences:
  // Styles Margs's, Ilyana Ravidovich's and Karsh's (G3 ADV).
  const huntVotes: Array<[RegExp, keyof NonNullable<HandVampireDef["bloodHuntVotes"]>]> = [
    [new RegExp(`^Blood hunt referendums called on ${first} get \\+(\\d) votes in favor of the referendum\\.$`), "inFavor"],
    [new RegExp(`^You get (\\d) additional votes in any referendum to call a blood hunt on ${first}\\.$`), "controller"],
    [new RegExp(`^${who} gets \\+(\\d) votes in blood hunt referendums\\.$`), "own"],
  ];
  let bloodHuntVotes: HandVampireDef["bloodHuntVotes"];
  for (const s of ability.split(/(?<=\.)\s+/)) {
    for (const [re, key] of huntVotes) {
      const v = re.exec(s);
      if (!v) continue;
      bloodHuntVotes = { ...bloodHuntVotes, [key]: Number(v[1]) };
      ability = ability.replace(s, " ").replace(/\s+/g, " ").trim();
    }
  }

  // §12.10.4 (question 14): "Reginald gets +1 strength in combat with a
  // Tremere or Tremere antitribu. He cannot block vampires of those clans or
  // take actions to enter combat with them." Both sentences, in this exact
  // shape and together, become built statics; neither alone is read.
  const foeStrength = new RegExp(
    `^${who} gets \\+(\\d) strength in combat with an? (\\p{Lu}[\\p{L} ]*?)(?: or (\\p{Lu}[\\p{L} ]*?))?\\.$`,
    "u",
  );
  const foeBars = new RegExp(
    `^${who} cannot block vampires of (?:those clans|that clan) or take actions to enter combat with them\\.$`,
  );
  let clanFoes: HandVampireDef["clanFoes"];
  const foeSentences = ability.split(/(?<=\.)\s+/);
  for (let i = 0; i + 1 < foeSentences.length; i++) {
    const st = foeStrength.exec(foeSentences[i]!);
    if (!st || !foeBars.test(foeSentences[i + 1]!)) continue;
    const clans = [st[2]!, ...(st[3] !== undefined ? [st[3]] : [])].map(clanOf);
    if (!clans.every((c) => ALL_CLANS.includes(c))) continue;
    clanFoes = { clans, strength: Number(st[1]) };
    ability = ability.replace(foeSentences[i]!, " ").replace(foeSentences[i + 1]!, " ").replace(/\s+/g, " ").trim();
    break;
  }

  // §12.5 path 1: "If Venere is in torpor during your unlock phase, he may
  // burn 1 blood to move to your ready region". The built ability option
  // enforces the region, the phase and the cost, so it's taken out of the
  // ability before `NO_TOOL` sees "to your ready region".
  const ownTorpor = new RegExp(
    `^If ${who} is in torpor during your unlock phase, (?:he|she|they) may burn 1 blood to move to your ready region\\.$`,
  );
  let torporToReady = false;
  for (const s of ability.split(/(?<=\.)\s+/)) {
    if (!ownTorpor.test(s)) continue;
    torporToReady = true;
    ability = ability.replace(s, " ").trim();
  }

  // §12.5 path 2: "an action to put a vampire in play" names an action (the
  // six Embrace-style cards, tagged `putsVampireInPlay`); it puts nothing in
  // play itself. Each sentence becomes the built static a pool card uses, so
  // it's taken out before `NO_TOOL` and the cost pattern see it. Exact
  // wording only.
  const putStealth = new RegExp(
    `^${who} gets \\+(\\d) stealth when recruiting, employing, or taking an action to put a vampire in play\\.$`,
  );
  const allyCut = new RegExp(`^Allies and retainers cost (?:him|her|them|${who}) (\\d) less blood or pool\\.$`);
  const putCut = new RegExp(`^Actions to put vampires in play cost ${who} -(\\d) blood or pool\\.$`);
  let recruitOrPutStealth: number | undefined;
  let costCut: HandVampireDef["costCut"];
  for (const s of ability.split(/(?<=\.)\s+/)) {
    const st = putStealth.exec(s);
    const ac = allyCut.exec(s);
    const pc = putCut.exec(s);
    if (st) recruitOrPutStealth = Number(st[1]);
    else if ((ac || pc) && costCut === undefined) {
      costCut = { amount: Number((ac ?? pc)![1]), on: ac ? "allyRetainer" : "putsVampireInPlay" };
    } else continue;
    ability = ability.replace(s, " ").trim();
  }

  // §12.10.1 (question 7, owner answer A): each cost sentence that fits a
  // built `playCostMod` shape becomes it, so the engine charges the change
  // and its gate; one that needs a missing piece refuses the vampire. Taken
  // out before the path 3 readers and `NO_TOOL` see "equip" or "recruit".
  const costs = readCostChanges(ability, card.name);
  if (costs.refused !== undefined) return { refused: costs.refused };
  ability = costs.rest;

  // §12.5 path 3a: a sentence that names a recruit, employ or equip action
  // and changes it puts nothing in play itself. The three that a built rule
  // enforces become that rule; the rest are refused with their own reason,
  // before `NO_TOOL` sees the verb. Exact wording only.
  const recruitStealth = new RegExp(`^${who} gets \\+(\\d) stealth (?:during|on) recruit and employ actions\\.$`);
  const waiver = new RegExp(
    `^${who} can recruit an? (werewolf|changeling) ally as if (?:he|she|they) met the requirements of playing that card\\.$`,
  );
  const employUnlock = new RegExp(
    `^If ${who} successfully performs an action to employ a retainer, (?:he|she|they) unlocks? at the end of the turn\\.$`,
  );
  const PATH3A_REFUSED: Array<[RegExp, string]> = [
    [
      /\bstealth during actions to equip [^.]*\band actions to enter combat\b/,
      "its stealth on actions to enter combat has no built rule yet",
    ],
    [
      /\bcan unlock when (?:he|she|they) successfully (?:recruits|employs|equips)\b/,
      "its unlock when a recruit or employ action succeeds has no built rule yet",
    ],
    [
      // Jolán and Yusuf only: "a successful equip action" (Idalia) never
      // reached `NO_TOOL` and stays as it was dealt.
      /\bsuccessful (?:recruit or employ action|action to equip\b[^.]*), (?:he|she|they) can unlock during the (?:next )?discard phase\b/,
      "its free unlock in the discard phase has no built rule yet (the built one costs 1 blood)",
    ],
  ];
  let recruitEmployStealth: number | undefined;
  let recruitsAsThoughRequired: string[] | undefined;
  let unlockAfterSuccessfulPlay: PlayCostCardType[] | undefined;
  for (const s of ability.split(/(?<=\.)\s+/)) {
    const refused = PATH3A_REFUSED.find(([re]) => re.test(s));
    if (refused) return { refused: `${refused[1]}: "${s.trim()}"` };
    const st = recruitStealth.exec(s);
    const wv = waiver.exec(s);
    if (st) recruitEmployStealth = Number(st[1]);
    else if (wv) (recruitsAsThoughRequired ??= []).push(wv[1]!);
    else if (employUnlock.test(s)) unlockAfterSuccessfulPlay = ["retainer"];
    else continue;
    ability = ability.replace(s, " ").trim();
  }

  // §12.5 path 3b: a weapon equipped from hand before range is determined,
  // the built `playFromHand` offered as the vampire's ability (Angel's
  // Gift's shape). Exact wording only; the full name, as "White Lily" is two
  // words.
  const whoFull = `${who}(?: \\p{Lu}[\\p{L}'-]*)*`;
  const equipOnce = new RegExp(
    `^Once each combat, before range is determined, ${whoFull} can equip with a weapon from your hand \\(requirements and cost apply as normal\\)\\.$`,
    "u",
  );
  const equipUnarmed = new RegExp(
    `^If ${whoFull} is in combat and does not have a melee weapon before range is determined, (?:he|she|they) can equip with a melee weapon from your hand \\(requirements and cost apply as normal\\)\\.$`,
    "u",
  );
  let combatEquip: HandVampireDef["combatEquip"];
  for (const s of ability.split(/(?<=\.)\s+/)) {
    if (equipOnce.test(s)) combatEquip = { tags: ["weapon"], once: true };
    else if (equipUnarmed.test(s)) combatEquip = { tags: ["melee"], unlessHolding: ["melee"] };
    else continue;
    ability = ability.replace(s, " ").trim();
  }

  // §12.10.2 question 11: an action whose effect is the built search for
  // named cards put in play (Bindusara). Exact wording only; it is the
  // vampire's action, taken out before the plain-action and `NO_TOOL`
  // readers see it.
  const ownSearch = new RegExp(
    `\\b${who} can take an action to allow you to search your library for an Arcane Library, Elder Library or Fragment of the Book of Nod and put that card in play\\. \\(Pay cost as normal\\.\\) Shuffle your library afterward\\.`,
  );
  let actionSearch: HandVampireDef["actionSearch"];
  const searched = ownSearch.exec(ability);
  if (searched) {
    actionSearch = { names: ["Arcane Library", "Elder Library", "Fragment of the Book of Nod"] };
    ability = ability.replace(searched[0], " ").trim();
  }

  // The printed action, if any: one, of a plain kind.
  let action: HandVampireDef["action"] = actionSearch ? { directed: false } : undefined;
  const actions = [...ability.matchAll(VAMPIRE_ACTION)];
  if (actions.length + (actionSearch ? 1 : 0) > 1) return { refused: "a vampire that prints two actions can't be played by hand yet" };
  if (actions.length === 1) {
    const sentence = ability.split(/(?<=\.)\s+/).find((x) => x.includes(actions[0]![0])) ?? "";
    const kind = VAMPIRE_ACTION_KIND.exec(sentence);
    if (kind) return { refused: `its ${kind[0]} action is played as a plain action by hand, so its kind can't be kept yet` };
    const stealth = actions[0]![1] !== undefined ? Number(actions[0]![1]) : 0;
    const cost = ACTION_COST.exec(sentence);
    const aim = readAim(sentence, actions[0]![2] !== undefined);
    action = {
      directed: actions[0]![2] !== undefined,
      ...(aim ? { aim } : {}),
      ...(stealth > 0 ? { stealth } : {}),
      ...(cost ? { cost: { [cost[2]!]: Number(cost[1]) } as { pool?: number; blood?: number } } : {}),
    };
  }
  const loose = VAMPIRE_LOOSENING.exec(ability);
  if (loose) return { refused: `it loosens a rule in a way the engine can't apply to a hand vampire yet: "${loose[0]}"` };

  // Loosening clauses and unenforced restrictions on an opponent, then the
  // effects no tool applies: the library reader's own lists (answer 5).
  let scan = ability;
  for (const re of NOT_LOOSENING) scan = scan.replace(re, " ");
  for (const s of scan.split(/(?<=\.)\s+/)) {
    const hit = LOOSENING.find(([re]) => re.test(s));
    if (!hit) continue;
    return {
      refused:
        hit[1] === "restricts"
          ? `it restricts an opponent in a way no block bar enforces yet: "${s.trim()}"`
          : `it loosens a rule in a way the engine can't apply to a hand vampire yet: "${s.trim()}"`,
    };
  }
  for (const s of scan.split(/(?<=\.)\s+/)) {
    if (VAMPIRE_FORCED.some((re) => re.test(s))) {
      return { refused: `it changes a rule the engine applies by itself, so the table can't honour it yet: "${s.trim()}"` };
    }
    if (restrictsAnother(s, card.name)) {
      return { refused: `it restricts an opponent in a way no block bar enforces yet: "${s.trim()}"` };
    }
  }
  const effects = actions.length === 1 ? ability.replace(actions[0]![0], " ") : ability;
  for (const [re, why] of NO_TOOL) {
    const hit = re.exec(effects);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  // Damage it prints outside a strike (§12.2): "he can inflict" is the
  // vampire's own, its source in the window of its ability or action.
  const dr = readDamage(effects, { byMinionOk: true });
  if (dr.refused !== undefined) return { refused: dr.refused };
  // "If Eddie successfully hunts, he does not unlock as normal during his
  // next unlock phase" (§12.6): the one-shot form only.
  const ur = readUnlock(effects, { oneShotOk: true });
  if (ur.refused !== undefined) return { refused: ur.refused };
  // "You may look at the top card of your library" (Kurt Densch, §13.3).
  const lr = readLook(effects);
  if (lr.refused !== undefined) return { refused: lr.refused };
  // §14.16, the audit of this reader against `PERMANENT_REFUSED` and
  // `ALLY_REFUSED`: what the readers for a card in play refuse and no tool
  // or built rule carries out for a vampire either. Last, so a vampire
  // refused before keeps the reason it had.
  //
  // §14.17.5: Cailean's exact two sentences. The hand `range` tool, in his
  // own window in Before Range, sets the range and the round's mark, and
  // the engine skips Determine Range for a marked round [RTR 19970630]
  // [ANK 20180720]. Both halves are carried out, so both are lifted from
  // the audit for this wording alone: the "skip" (the extras entry) and
  // "set the range" (`ALLY_REFUSED`'s entry, which the skip's reason hid
  // until it was lifted). Any other wording of either is still refused.
  // The ability keeps the whole text, for its player to read.
  const ownRangeSet = new RegExp(
    `\\bEach round of combat, before range is determined, ${first} can set the range for that round\\. If (?:he|she|they) does so, skip the Determine Range step for that round\\.`,
  );
  const vr = vampireRefusal(effects.replace(ownRangeSet, " "), card.name);
  if (vr !== undefined) return { refused: vr };

  return {
    def: {
      id: card.id,
      name: card.name,
      clan: card.clans[0]!,
      capacity: card.capacity,
      group: card.group === "ANY" ? "ANY" : Number(card.group),
      disciplines,
      sect: clause.sect,
      title: clause.title,
      ...(clause.titleCity !== undefined ? { titleCity: clause.titleCity } : {}),
      ...(card.path ? { path: card.path } : {}),
      ...(traits.has("nonUnique") ? { nonUnique: true as const } : {}),
      ...(traits.has("sterile") ? { sterile: true as const } : {}),
      ...(traits.has("blackHand") ? { blackHand: true as const } : {}),
      ...(traits.has("seraph") ? { seraph: true as const } : {}),
      ...(traits.has("bloodCursed") ? { bloodCursed: true as const } : {}),
      ...(traits.has("infernal") ? { infernal: true as const } : {}),
      ...(traits.has("redList") ? { redList: true as const } : {}),
      ...(flight ? { flight: true as const } : {}),
      ...(immuneToDamageFrom ? { immuneToDamageFrom } : {}),
      ...(ownPenalties.length > 0 ? { ownPenalties } : {}),
      ...(bloodHuntVotes ? { bloodHuntVotes } : {}),
      ...(circle !== undefined ? { circle } : {}),
      ...(slaveOf !== undefined ? { slaveOf } : {}),
      ...loosened,
      ...(ability !== "" ? { ability } : {}),
      ...(action ? { action } : {}),
      ...(handSize ? { handSize } : {}),
      ...(dr.damage ? { damage: dr.damage } : {}),
      ...(ur.skipUnlock ? { skipUnlock: true as const } : {}),
      ...(lr.look ? { look: lr.look } : {}),
      ...(rush ? { rush } : {}),
      ...(bars.alliesCannotBlock ? { alliesCannotBlock: true as const } : {}),
      ...(bars.cannotBeBlockedBy ? { cannotBeBlockedBy: bars.cannotBeBlockedBy } : {}),
      ...(clanFoes ? { clanFoes } : {}),
      ...(entersCombat ? { entersCombat: true as const } : {}),
      ...(torporToReady ? { torporToReady: true as const } : {}),
      ...(recruitOrPutStealth !== undefined ? { recruitOrPutStealth } : {}),
      ...(costCut ? { costCut } : {}),
      ...(recruitEmployStealth !== undefined ? { recruitEmployStealth } : {}),
      ...(recruitsAsThoughRequired ? { recruitsAsThoughRequired } : {}),
      ...(unlockAfterSuccessfulPlay ? { unlockAfterSuccessfulPlay } : {}),
      ...(combatEquip ? { combatEquip } : {}),
      ...(actionSearch ? { actionSearch } : {}),
      ...(costs.mods.length > 0 ? { playCostMods: costs.mods } : {}),
      ...(costs.rescueDiscount ? { rescueDiscount: costs.rescueDiscount } : {}),
      text: card.text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Equipment and retainers (docs/hand-play-design.md §9.8, step 6)
// ---------------------------------------------------------------------------

/** A sentence of a permanent's header: what it is, not what it does.
 *  "Unique melee weapon.", "Weapon: gun.", "Vehicle.", "Ghoul with 2 life.",
 *  "Gargoyle creature with 2 life.", "1 strength.", "Requires a Laibon." */
const HEADER_SENTENCE =
  /^(?:Unique\.|Equipment\.|Electronic\.|Vehicle\.|Haven\.|Gun\.|Weapon: gun\.|\d+ strength\.|\d+ strength, \d+ bleed\.|Requires [^.]*\.|(?:Unique )?(?:[A-Za-z-]+ ){0,3}(?:equipment|weapon|vehicle|haven|fragment)\.|(?:Unique )?(?:[A-Za-z'-]+ ){0,3}with \d+ life\.)$/i;

/** §14.2: an ally's "<It> can play cards requiring basic <Discipline>
 *  [<code>] as a vampire." Group 1 is the code. */
const PLAYS_AS_VAMPIRE = /^(?:The [\w'-]+|[A-Z][\w'-]+(?: [A-Z][\w'-]+)*|This ally|He|She|It) (?:can|may) play cards requiring basic [A-Z][a-z]+ \[([a-z]{3})\] as a vampire\.$/;

/** Where the equip action puts a card that is not the actor ("Put this
 *  equipment on any minion", "Put the Swarm on any ready minion"): the
 *  built `employOnAnyMinion`, which needs a target the def doesn't carry. */
const PUT_ON_ANOTHER = /\b[Pp]ut (?:this (?:equipment|retainer|card)|the [\w'-]+|[A-Z][\w'-]+) on (?:any|a|another)\b/;

/** A weapon's strike sentence the strike tool can shape: strength (+N),
 *  N damage (ranged), aggravated, or a hand strike at +N, with the riders
 *  the combat tools add. */
const WEAPON_STRIKE_OK =
  /^(?:Strike: )?(?:hand strike at \+\d+ damage|[Ss]trength(?:\+\d+)? (?:aggravated )?damage|\d+R? (?:aggravated )?damage)(?: each strike| as a strike)?(?:,? only usable at (?:close|long) range)?(?:,? with (?:1|an|one) optional (?:maneuver|press)(?: each (?:combat|round))?)?\.$/;
/** A sentence that IS a weapon's strike. */
const WEAPON_STRIKE_SENTENCE = /\b[Ss]trike:|\b(?:each strike|as a strike)\b/;

/** `PERMANENT_REFUSED`'s penalty on the minion carrying the card, in the
 *  words a card in play uses for it. `ownPenalty` adds the card's own name
 *  ("Courier gets -1 …"), found by §14.15. */
const SELF_PENALTY_WHY = "a penalty on the minion carrying it is one the engine would have to apply by itself";
const SELF_PENALTY_TERMS = String.raw`(?:gets?|has) -\d+ (?:stealth|bleed|strength|intercept|votes?|hunt)\b`;
const SELF_PENALTY_REFUSED: [RegExp, string] = [
  new RegExp(
    String.raw`\b(?:[Tt]his (?:vampire|minion|ally)|[Tt]he (?:bearer|employer|attached (?:minion|vampire|ally))|Bearer|[Tt]he (?:minion|vampire|ally) with this (?:card|equipment|retainer)) ${SELF_PENALTY_TERMS}`,
  ),
  SELF_PENALTY_WHY,
];
/** The card's own name and its first word, escaped for a pattern; KRCG's
 *  "Anarch Manifesto, An" is read bare. */
function ownNames(name: string): string {
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const full = name.replace(/\s*\(.*$/, "").replace(/, (?:An|A|The)$/, "");
  const first = /^[^\s,]+/.exec(full)![0];
  return full === first ? esc(full) : `${esc(full)}|${esc(first)}`;
}
/** §14.16: the self-penalty by the card's own name ("Courier gets -1
 *  intercept …"), for a card in play whose penalty no static reads. Asked
 *  beside `PERMANENT_REFUSED` wherever that list is. */
function ownPenalty(name: string): [RegExp, string] {
  return [new RegExp(String.raw`\b(?:the )?(?:${ownNames(name)}) ${SELF_PENALTY_TERMS}`), SELF_PENALTY_WHY];
}
/**
 * "…to cause the action to fail", "the block attempt fails", and (§14.17.13)
 * an action directed at someone that fails of itself: "Any action directed
 * at you fails", "Actions directed at him fail". Only the FINITE verb counts:
 * "fails" after a singular subject, a bare "fail" after a plural one that
 * isn't made to ("have actions directed at you fail"). A bare "fail" after
 * "an action directed at …" is a player's choice, which the engine carries
 * ("You can burn this retainer to have an action directed at a minion you
 * control fail", Szlachta Bodyguard; Screamer), so it still reads.
 */
const FAILS_REFUSED: [RegExp, string] = [
  /\b(?:attempt|action) fails\b|\bto fail\b|\bactions? directed at [^.;\n]*?\bfails\b|(?<!\b(?:have|cause|make|makes) (?:all |any |the )?)\bactions directed at [^.;\n]*?\bfail\b/i,
  "making an action or a block fail is one the engine would have to apply by itself",
];

/**
 * What a permanent prints that the engine applies by itself, or that no
 * tool or move path reaches, so the table can't honour it from play (owner
 * answer 5; §9.4 gap 4). Found by reading every equipment card and
 * retainer the step 6 reader first dealt.
 */
const PERMANENT_REFUSED: ReadonlyArray<[RegExp, string]> = [
  [/\bimmune to\b/i, "an immunity is one the engine would have to apply by itself"],
  [/\binstead\b/i, "a replacement is one the engine would have to apply by itself"],
  // Found reading the political actions 0.12.61 first dealt. Burned at 0
  // blood is a replacement for torpor (p. 34) with no "instead" (Anathema);
  // a rule every Methuselah keeps (First Tradition); a toll on another
  // Methuselah's blocker (Hierophant).
  [/\bblood is reduced to 0\b/i, "a replacement for going to torpor is one the engine would have to apply by itself"],
  [
    /\b(?:Each|Every|Any|A) Methuselah (?:must|can|may)\b|\bskip (?:his or her|their|your) (?:entire )?turn\b/i,
    "a rule every Methuselah keeps is one the engine would have to apply by itself",
  ],
  [/\bthe blocking (?:vampire|minion|ally) (?:burns|pays|loses)\b/i, "a toll on another Methuselah's blocker is one the engine would have to charge by itself"],
  [
    /\bcosts? [^.]*\b(?:additional|fewer|less|more|twice|[+-]\d+) (?:blood|pool)\b|\bhalf as much\b|\breduce [^.]*\bcost\b/i,
    "a change to what a card costs is one the engine charges by itself",
  ],
  [/[+-]\d+ capacity\b|\bgains? \d+ capacity\b/i, "a capacity change can't be played by hand"],
  [/\blevels? of (?:the chosen|a) Discipline\b|\badditional level of\b|\bconsidered to have\b/i, "a Discipline grant can't be played by hand"],
  [/\bconsidered (?:a |an )?(?:Camarilla|Sabbat|Anarch|Independent|Laibon)\b/, "sect changes are out of scope"],
  [
    /\bout of play\b|\bas if from (?:your|his or her|their) hand\b|\bput (?:that card|it|them|those cards|the card) on this\b/i,
    "no move tool puts a card on a card in play yet",
  ],
  [
    /\bshuffle (?:this|the) [^.]*\binto [^.]*\blibrary\b|\bback into (?:his|her|its|their|your|his or her) (?:owner's )?library\b/i,
    "no move tool returns a card in play to a library yet",
  ],
  [/\bremove (?:this|that) [^.]*\bfrom the game\b/i, "removing a minion in play from the game can't be played by hand yet"],
  [/\b(?:is|are) transferred to\b/i, "no tool moves a card in play from one minion to another yet"],
  [/\bcancel\b/i, "a cancel from a card in play can't be played by hand yet"],
  // "May heal" too, not only "to heal" (0.12.58, Repair the Undead Flesh).
  [/\bheals?\b/i, "healing is applied by the engine by itself"],
  // Found by the self-placing actions (0.12.58): rules the engine would
  // have to apply by itself, which no tool reaches.
  [/\bhas no effect\b/i, "making a card have no effect is one the engine would have to apply by itself"],
  FAILS_REFUSED,
  [/\bunblockable\b/i, "an unblockable action is one the engine would have to apply by itself"],
  [/\bflight\b/i, "flight is a rule the engine applies by itself"],
  [BECOMES_MINION, BECOMES_MINION_WHY],
  [/\bis (?:Black Hand|a Seraph|Red List|infernal)\b/i, "a trait a card gives its bearer can't be played by hand yet"],
  [/\bYour (?:prey|predator) (?:can|may|must)\b/i, "a clause another Methuselah uses can't be played by hand yet"],
  [/\bcosts? X\b/i, "a cost of X can't be paid by hand yet"],
  [/\bfor the remainder of the game\b|\buntil the end of the game\b/i, "an effect that lasts the rest of the game has no tool yet"],
  // Found reading the action modifiers 0.12.64 first dealt, and then in
  // two cards other readers dealt (Glass Walker Pact, Banshee Ironwail). A
  // burn at a set moment or on a condition ("Burn this card during your
  // discard phase", "…if another Methuselah controls a werewolf"): its
  // player is not asked then, or would not choose it. "Burn this card when
  // it has no counters" stays: a card with none left does nothing, and its
  // player burns it with the move tool. And a penalty on the minion
  // carrying it ("Bearer gets -1 stealth on each action"), which its own
  // player would have to apply against himself. One on an opponent's minion
  // ("Camarilla vampires get -1 intercept") is the player's tool to use.
  [
    /\bBurn this card (?:during|at|after|if|whenever)\b[^.]*\./i,
    "a burn at a set moment or on a condition is one the engine would have to make by itself",
  ],
  SELF_PENALTY_REFUSED,
];

type HandRequirements = Pick<
  HandCardDef,
  | "requiresClans"
  | "requiresSects"
  | "requiresTitles"
  | "requiresTitled"
  | "requiresUntitled"
  | "requiresNotSects"
  | "requiresVampire"
  | "requiresNonSterile"
  | "requiresCapacity"
  | "requiresMaxCapacity"
  | "requiresBlackHand"
  | "requiresTag"
>;

/**
 * An Equipment or Retainer card played by hand (step 6). The engine plays
 * its outside: the equip or employ action (pp. 20–22: undirected, +1
 * stealth, by a ready unlocked minion that then carries it), its cost and
 * requirements, "Unique" (p. 17), a retainer's life, and a weapon's tags.
 * The rest of its text is used by hand from play (`hand:use`), and an
 * action it prints is its carrier's to take (`action`), read as a hand
 * vampire's is. Refused, with the sentence: a card that is a location in
 * play, one put on a minion other than the actor, an equipment card's
 * Discipline line, a retainer whose life can't be read, a strike no strike
 * tool shapes, and every clause the vampire reader refuses (owner answer 5).
 */
function readPermanent(card: CatalogCard, reqs: HandRequirements): HandVerdict {
  const text = card.text;
  const equipment = card.types[0] === "Equipment";
  if (/\brepresents a location\b|\bdoes not count as equipment\b/i.test(text)) {
    return { refused: "an equipment card that is a location in play can't be played by hand yet" };
  }
  const put = PUT_ON_ANOTHER.exec(text);
  if (put) return { refused: `a card put on a minion other than the acting one can't be played by hand yet: "${put[0]}"` };
  if (equipment && card.disciplines.length > 0) {
    return { refused: "an equipment card that requires a Discipline can't be played by hand yet" };
  }
  const lines = text.split("\n");
  // The header: the leading sentences of the first line that say what the
  // card is. Everything after them is its ability.
  const first = sentencesOf(lines[0] ?? "");
  let h = 0;
  while (h < first.length && HEADER_SENTENCE.test(first[h]!)) h++;
  const header = first.slice(0, h).join(" ");
  const rest = [first.slice(h).join(" "), ...lines.slice(1)].filter((l) => l.trim() !== "");

  const unique = /\bUnique\b/.test(header);
  const weapon = /\bweapon\b/i.test(header) || /^Gun\.$/m.test(header)
    ? {
        ...(/\bmelee weapon\b/i.test(header) ? { melee: true as const } : {}),
        ...(/\bgun\b/i.test(header) ? { gun: true as const } : {}),
      }
    : undefined;
  let life: number | undefined;
  if (!equipment) {
    const l = /\bwith (\d+) life\b/.exec(header);
    if (!l) return { refused: "its life can't be read" };
    life = Number(l[1]);
  }
  // §14.2: an ally's "S strength, B bleed." (p. 22), which `allyEntry`
  // takes as a built ally's spec does.
  const allyCard = card.types[0] === "Ally";
  let allyStats: { strength: number; bleed: number } | undefined;
  if (allyCard) {
    const sb = /\b(\d+) strength, (\d+) bleed\./.exec(header);
    if (!sb) return { refused: "its strength and bleed can't be read" };
    allyStats = { strength: Number(sb[1]), bleed: Number(sb[2]) };
  }
  // Its printed kind, the words before "with N life" ("Gargoyle creature",
  // "Ghoul"), as the tags a built retainer carries (§12.5 path 3c).
  const kindWords = equipment ? null : /(?:^|\.\s)(?:Unique )?((?:[A-Za-z'-]+ ){0,3})with \d+ life\b/i.exec(header);
  const kinds = (kindWords?.[1] ?? "")
    .toLowerCase()
    .split(" ")
    .filter((w) => w !== "" && w !== "retainer" && w !== "ally");

  // A retainer's version is chosen as it is employed (p. 22): one mode per
  // Discipline line. Its ability is the whole text past the header, icons
  // and all, for the table to read.
  const modes: HandCardDef["modes"] = [];
  const body: string[] = [];
  for (const line of rest) {
    const m = ICONS.exec(line);
    if (!m) {
      body.push(line);
      continue;
    }
    const codes = [...m[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!);
    const superior = codes.every((c) => c === c.toUpperCase());
    const basic = codes.every((c) => c === c.toLowerCase());
    if (!superior && !basic) return { refused: "a mode that mixes basic and superior can't be read" };
    // "[NEC] As above, but Masquer has 2 life": one life per def.
    if (/\bhas \d+ life\b/.test(line)) return { refused: "a retainer whose life differs by version can't be played by hand yet" };
    modes.push({ level: superior ? "superior" : "basic", disciplines: codes.map((c) => c.toLowerCase()), directed: false, bleed: false });
    body.push(line.slice(m[0].length));
  }
  if (modes.length === 0) {
    if (card.disciplines.length > 0) return { refused: "its Disciplines can't be read from its text" };
    modes.push({ level: "basic", disciplines: [], directed: false, bleed: false });
  }
  // §14.2: "The thuggee can play cards requiring basic Obfuscate [obf] as
  // a vampire" is the built `playsAsVampire`, so the engine enforces it.
  // Only this exact shape: "as a 3-capacity vampire" (Rock Cat) and
  // "non-ally cards" (Nocturn) say more than the field holds, so they stay
  // in the text, where the scan refuses them (§14.9, question 2).
  let joined = body.join(" ").replace(/\s+/g, " ").trim();
  const playsAsVampire: string[] = [];
  if (allyCard) {
    for (const s of sentencesOf(joined)) {
      const pv = PLAYS_AS_VAMPIRE.exec(s);
      if (!pv) continue;
      playsAsVampire.push(pv[1]!);
      joined = joined.replace(s, " ").replace(/\s+/g, " ").trim();
    }
  }
  const read = readExclusive(joined, card.name);
  if ("refused" in read) return read;
  const scanned = allyCard ? readAllyAbility(card, read.ability) : scanAbility(card, read.ability, weapon !== undefined, true);
  if ("refused" in scanned) return scanned;
  const { ability } = read;
  const { action } = scanned;
  const exclusive = read.exclusive;

  return {
    def: {
      name: card.name,
      types: [...card.types],
      poolCost: card.poolCost ?? 0,
      bloodCost: card.bloodCost ?? 0,
      modes,
      ...reqs,
      ...(life !== undefined ? { life } : {}),
      ...(allyStats ? { ally: { ...allyStats, ...(playsAsVampire.length > 0 ? { playsAsVampire } : {}) } } : {}),
      ...(kinds.length > 0 ? { kinds } : {}),
      ...(unique ? { unique: true as const } : {}),
      ...(weapon ? { weapon } : {}),
      ...(ability !== "" ? { ability } : {}),
      ...(action ? { action } : {}),
      ...(exclusive ? { exclusive } : {}),
      ...scanned.extra,
      text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

/**
 * What an ally prints that no tool reaches and neither the vampire reader
 * nor `PERMANENT_REFUSED` catches in these words. Found by reading every
 * ally the §14.10 reader first dealt.
 */
const REMOVED_WHY = "removing a card from the game can't be played by hand yet";
const REMOVED_REFUSED: [RegExp, string] = [/\bremove [^.]*\bfrom the game\b/i, REMOVED_WHY];
const ALLY_REFUSED: ReadonlyArray<[RegExp, string]> = [
  REMOVED_REFUSED,
  [/\bnot affected by\b/i, "an immunity is one the engine would have to apply by itself"],
  [
    /\bas if played from your hand\b|\bput (?:a|an|that|the) [^.]*\bcard from your hand on\b|\bput (?:it|that card|them) on\b/i,
    "no move tool puts a card on a card in play yet",
  ],
  [/\b(?:can neither be played|cannot be played|can't be played)\b/i, "it restricts an opponent in a way no block bar enforces yet"],
  [/\bset the range\b/i, "setting the range has no tool yet"],
  // Brigitte Gebauer: her window closes when she's used, before the block.
  [/\bIf that action is blocked\b[^.]*\./i, "a clause that answers a later moment of the action has no window for its player yet"],
];

/** The fields of a hand vampire's def an ally carries as it is: who it is,
 *  and what its hand window and printed action need. */
const ALLY_SAFE_KEYS = new Set([
  "id", "name", "clan", "capacity", "group", "disciplines", "sect", "title",
  "ability", "action", "damage", "skipUnlock", "look", "text", "image",
]);

/**
 * An ally's text past its header (§14.2), read by the reader §7 uses for
 * a hand vampire, so the same clauses are refused for the same reasons.
 * That reader turns some clauses into rules only a vampire's handler
 * carries ("allies cannot block her"); an ally refuses those by name
 * rather than lose them. The sect prefix keeps "strike: dodge" from
 * being read as a sect clause.
 */
function readAllyAbility(
  card: CatalogCard,
  printed: string,
):
  | { action?: HandCardDef["action"]; extra: Pick<HandCardDef, "damage" | "skipUnlock" | "look" | "bledLook" | "interceptVsVampires"> }
  | { refused: string } {
  if (printed === "") return { extra: {} };
  const name = card.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // §14.15: Courier's trigger, look and discard, in this exact shape. The
  // engine opens the window after the bleed and names the bled Methuselah;
  // the look and the lock-to-discard are its tools there. Taken out before
  // the scans, so `readLook` never sees "the library of the Methuselah
  // being bled", which it refuses everywhere else.
  const bledLookRe = new RegExp(
    `^When a minion you control successfully bleeds, you may look at the top card of the library of the Methuselah being bled(, and you may lock (?:the )?${name} to discard that card)?\\.$`,
  );
  let ability = printed;
  let bledLook: HandCardDef["bledLook"];
  for (const s of sentencesOf(printed)) {
    const bl = bledLookRe.exec(s);
    if (!bl) continue;
    bledLook = bl[1] !== undefined ? { lockToDiscard: true } : {};
    ability = ability.replace(s, " ").replace(/\s+/g, " ").trim();
  }
  // §14.16: "Courier gets -1 intercept when attempting to block a vampire"
  // (or "This ally gets …", or Carlton Van Wyk's "against vampires"): the
  // built conditional static on the ally's own entry, so the engine lowers
  // its intercept against a vampire's action and never an ally's. Taken out
  // before `ownPenalty` and `PERMANENT_REFUSED`, which refuse every other
  // shape of a penalty on the ally.
  const interceptRe = new RegExp(
    String.raw`^(?:The )?(?:${ownNames(card.name)}|This ally) gets ([+-]\d+) intercept (?:when attempting to block a vampire|against vampires)\.$`,
  );
  let interceptVsVampires: number | undefined;
  for (const s of sentencesOf(ability)) {
    const ic = interceptRe.exec(s);
    if (!ic || interceptVsVampires !== undefined) continue;
    interceptVsVampires = Number(ic[1]);
    ability = ability.replace(s, " ").replace(/\s+/g, " ").trim();
  }
  const bled: Pick<HandCardDef, "look" | "bledLook" | "interceptVsVampires"> = {
    ...(bledLook ? { look: { count: 1, whose: "bled" as const }, bledLook } : {}),
    ...(interceptVsVampires !== undefined ? { interceptVsVampires } : {}),
  };
  if (ability === "") return { extra: bled };
  // A burn of the ally itself at a set moment or on a condition ("Burn
  // Abyssal Hunter if any ranged aggravated damage is inflicted on it"):
  // the retainer scan's own refusal, which the vampire reader has no
  // reason to make. Its player is not asked then, or would not choose it.
  const selfBurn = new RegExp(
    `\\bBurn (?:this (?:card|ally)|${name}|him|her|it) (?:during|at|after|if|whenever|when|unless)\\b[^.]*\\.`,
    "i",
  ).exec(ability);
  if (selfBurn) {
    return { refused: `a burn at a set moment or on a condition is one the engine would have to make by itself: "${selfBurn[0]}"` };
  }
  // An ally is a card in play, so what no card in play can honour by hand
  // (immunity, a replacement, flight, removal from the game, a cost
  // change) is refused here too: the retainer scan's list.
  for (const [re, why] of [...PERMANENT_REFUSED, ownPenalty(card.name), ...ALLY_REFUSED]) {
    const hit = re.exec(ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  const v = handVampireDef({
    ...card,
    kind: "crypt",
    types: ["Vampire"],
    capacity: 1,
    group: "1",
    clans: ["Caitiff"],
    title: null,
    levels: {},
    text: `Independent: ${ability}`,
  });
  if ("refused" in v) return v;
  const extra = Object.keys(v.def).filter((k) => !ALLY_SAFE_KEYS.has(k));
  if (extra.length > 0) return { refused: `an ally's ability a hand vampire carries as a rule can't be carried by an ally yet: ${extra.join(", ")}` };
  // Two looks on one card are refused, as `readLook` refuses them.
  if (v.def.look && bledLook) return { refused: "it prints two looks at a library, which the look tool can't tell apart yet" };
  return {
    ...(v.def.action ? { action: v.def.action } : {}),
    extra: {
      ...(v.def.damage ? { damage: v.def.damage } : {}),
      ...(v.def.skipUnlock ? { skipUnlock: true as const } : {}),
      ...(v.def.look ? { look: v.def.look } : {}),
      ...bled,
    },
  };
}

/** "A minion can have only one vehicle", "A vampire can have only one
 *  archetype": the built `exclusiveKey`, so the engine refuses a second
 *  one, hand or built, as it does for a built card (0.12.56). Taken out of
 *  the ability, since the engine applies it. */
const EXCLUSIVE = /\bA (?:minion|vampire) (?:may|can) (?:only have|have only) one ([^.]+)\.\s*/i;
function readExclusive(ability: string, name: string): { ability: string; exclusive?: string } | { refused: string } {
  const m = EXCLUSIVE.exec(ability);
  if (!m) return { ability };
  // A kind built cards share the key of, or the card's own name ("A
  // minion can have only one Secret Passage").
  const what = m[1]!.trim();
  // KRCG files "An Anarch Manifesto" as "Anarch Manifesto, An". And a
  // card's sentence can drop its article: "A vampire can have only one
  // Black Beast" is The Black Beast's own (found by 0.12.66).
  const bare = name.replace(/, (?:An|A|The)$/, "");
  const own = what === bare || what === bare.replace(/^(?:An|A|The) /, "");
  const key = /^(?:vehicle|archetype)$/i.test(what) ? what.toLowerCase() : own ? name : null;
  if (key === null) return { refused: `a limit no built rule enforces: "${m[0].trim()}"` };
  return { ability: ability.replace(m[0], "").trim(), exclusive: key };
}

/**
 * What a master in play prints that its player can't apply from the
 * window `hand:use` opens (step 6, 0.12.56). `seat` lists are for a card in
 * its controller's region, whose window has no minion: no voter for the
 * votes tool, and no combatant for the combat tools.
 */
const MASTER_REFUSED: ReadonlyArray<[RegExp, string, "seat" | "all"]> = [
  [/\bvotes?\b/i, "votes from a card in its controller's region have no tool yet", "seat"],
  [
    /\b(?:strikes?|strength|press(?:es)?|combat|range|maneuvers?)\b/i,
    "the combat tools need a combatant, and a card in its controller's region has none",
    "seat",
  ],
  [
    /\bWhen [^.]*\b(?:is burned|is ousted|leaves the ready region)\b/i,
    "a clause that answers a card leaving play has no window for its player yet",
    "all",
  ],
  [/\bneither your turn nor\b/i, "its player is asked nothing at that moment, so no window opens for it", "all"],
  [
    /\b(?:use|as) a master phase action\b/i,
    "spending a master phase action from a card in play has no tool yet",
    "all",
  ],
  [/\bthe chosen (?:vampire|minion) may\b/i, "a choice another Methuselah's minion may make can't be played by hand yet", "all"],
  [/\bmake [^.]*\b(?:Anarch|Sabbat|Camarilla|Independent|Laibon)\b/, "sect changes are out of scope", "all"],
  [/\bA Methuselah (?:may|can) (?:only have|have only) one\b/i, "a limit no built rule enforces", "all"],
  [/\bOnly one [^.]* (?:may|can) be played\b/i, "a limit no built rule enforces on a master that stays in play", "all"],
];
/** "Each Laibon gets +X stealth": an effect on minions its player doesn't
 *  control, used in their controllers' actions, where its player may not
 *  be asked. Group 1 the subject. */
const EACH_GETS = /^(?:Each|All|Any) ([^.]*?) (?:gets?|gains?|has|have)\b/;

/**
 * What a card in play prints past its header, read for the table to use
 * by hand (step 6): a weapon's strike, the action it grants, and every
 * clause the vampire reader refuses (owner answer 5). Shared by equipment,
 * retainers and masters that stay in play. `actions` false: a printed
 * action is refused, because no single minion takes it.
 */
function scanAbility(
  card: CatalogCard,
  ability: string,
  weapon: boolean,
  actions: boolean,
  /** A master put on a minion (Detection): its "this vampire" is the
   *  minion it is on, as an equipment card's or a retainer's is. */
  onMinionMaster = false,
):
  | {
      action?: HandCardDef["action"];
      extra: Pick<HandCardDef, "damage" | "combatRoundDamage" | "skipUnlock" | "bearerDoesNotUnlock" | "look">;
    }
  | { refused: string } {
  // The weapon's strike: one the strike tool shapes, or refused.
  for (const s of sentencesOf(ability)) {
    if (!WEAPON_STRIKE_SENTENCE.test(s)) continue;
    if (!weapon) return { refused: `a strike from a card that is not a weapon can't be played by hand yet: "${s}"` };
    if (!WEAPON_STRIKE_OK.test(s)) return { refused: `a weapon strike no strike tool shapes yet: "${s}"` };
  }

  // The action it grants its carrier, as a hand vampire's is read.
  let action: HandCardDef["action"];
  const printed = [...ability.matchAll(VAMPIRE_ACTION)];
  if (printed.length > 1) return { refused: "a card that prints two actions can't be played by hand yet" };
  if (printed.length === 1 && !actions) {
    return { refused: "an action a card in its controller's region gives a minion can't be played by hand yet" };
  }
  if (printed.length === 1) {
    const sentence = ability.split(/(?<=\.)\s+/).find((x) => x.includes(printed[0]![0])) ?? "";
    const kind = VAMPIRE_ACTION_KIND.exec(sentence);
    if (kind) return { refused: `its ${kind[0]} action is played as a plain action by hand, so its kind can't be kept yet` };
    const stealth = printed[0]![1] !== undefined ? Number(printed[0]![1]) : 0;
    const cost = ACTION_COST.exec(sentence);
    const aim = readAim(sentence, printed[0]![2] !== undefined);
    action = {
      directed: printed[0]![2] !== undefined,
      ...(aim ? { aim } : {}),
      ...(stealth > 0 ? { stealth } : {}),
      ...(cost ? { cost: { [cost[2]!]: Number(cost[1]) } as { pool?: number; blood?: number } } : {}),
    };
  }

  // Loosenings, unenforced restrictions on an opponent, rules the engine
  // applies by itself, and effects no tool applies: the vampire reader's
  // own lists (owner answer 5).
  let scan = ability;
  for (const re of NOT_LOOSENING) scan = scan.replace(re, " ");
  // A card that becomes a minion bars only that minion (§12.10.4).
  const becomes = BECOMES_MINION.exec(ability);
  for (const s of scan.split(/(?<=\.)\s+/)) {
    const hit = LOOSENING.find(([re]) => re.test(s));
    if (becomes && (hit?.[1] === "restricts" || (!hit && restrictsAnother(s, card.name)))) {
      return { refused: `${BECOMES_MINION_WHY}: "${becomes[0].trim()}"` };
    }
    if (hit) {
      return {
        refused:
          hit[1] === "restricts"
            ? `it restricts an opponent in a way no block bar enforces yet: "${s.trim()}"`
            : `it loosens a rule in a way the engine can't apply to a hand card yet: "${s.trim()}"`,
      };
    }
    if (VAMPIRE_FORCED.some((re) => re.test(s))) {
      return { refused: `it changes a rule the engine applies by itself, so the table can't honour it yet: "${s.trim()}"` };
    }
    if (restrictsAnother(s, card.name)) {
      return { refused: `it restricts an opponent in a way no block bar enforces yet: "${s.trim()}"` };
    }
  }
  const effects = printed.length === 1 ? ability.replace(printed[0]![0], " ") : ability;
  for (const [re, why] of [...NO_TOOL, ...PERMANENT_REFUSED, ownPenalty(card.name)]) {
    const hit = re.exec(effects);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  // Damage it prints outside a strike (§12.2): no single minion uses a
  // card in play, so damage "this minion inflicts" is refused here.
  // Each round's damage is the built static on a minion's retainer or
  // equipment only: the engine reads it off the combatant's cards.
  const onMinion = card.types.length === 1 && (card.types[0] === "Retainer" || card.types[0] === "Equipment");
  const dr = readDamage(effects, { byMinionOk: false, roundOk: onMinion });
  if (dr.refused !== undefined) return { refused: dr.refused };
  // "Does not unlock as normal" (§12.6): the one-shot form in its window,
  // and the lasting form on the minion it is on.
  const ur = readUnlock(effects, { oneShotOk: true, bearer: onMinion || onMinionMaster });
  if (ur.refused !== undefined) return { refused: ur.refused };
  // A look at the top of a library in its window (§13.3).
  const lr = readLook(effects);
  if (lr.refused !== undefined) return { refused: lr.refused };
  const extra = {
    ...(dr.damage ? { damage: dr.damage } : {}),
    ...(dr.round ? { combatRoundDamage: dr.round } : {}),
    ...(ur.skipUnlock ? { skipUnlock: true as const } : {}),
    ...(ur.bearerDoesNotUnlock ? { bearerDoesNotUnlock: true as const } : {}),
    ...(lr.look ? { look: lr.look } : {}),
  };
  return action ? { action, extra } : { extra };
}

/** A master's kinds that stay in play and how each is read (step 6,
 *  0.12.56): its tags in play. A kind not here is refused by name. */
const MASTER_KIND_TAGS: Record<string, readonly string[]> = {
  unique: [],
  location: ["location"],
  "hunting ground": ["huntingGround"],
  archetype: ["archetype"],
  investment: ["investment"],
};

/** Filchware's Pawn Shop's three sentences (§12.10.4 question 18): read
 *  only together and in this exact shape. */
const ASH_HEAP_EQUIP: readonly string[] = [
  "Any minion may equip with any non-location equipment card in any Methuselah's ash heap as an undirected +1 stealth equip action (he or she must meet the requirements of the card, if any).",
  "That action costs 1 additional pool if the minion chooses a card from his or her controller's ash heap.",
  "Otherwise, the action costs 1 less pool or blood (but never less than zero).",
];

/** "Put this card in play." — the region, which is where a master with no
 *  target goes anyway. */
const PUT_IN_PLAY = /^Put this card (?:in|into) play\.$/i;
/** "Put this card on a [ready] <target> [you control]": the built master
 *  `attach`. Group 1 "ready", 2 the target (`readPlacementTarget`), 3 "you
 *  control". */
const PUT_ON = /^Put this card on (?:a|an|any) (ready )?(.+?)( you control)?\.$/i;
/** A placement qualifier about what the vampire did, or when ("who entered
 *  your ready region during your last influence phase", Legendary
 *  Vampire): the built `attach` reads only what the vampire is. */
const PLACEMENT_WHEN = /\b(?:entered|was moved|has (?:successfully|performed|committed)|since|during|this turn|last turn)\b/i;
/** The sects a placement can name, as `MinionState.sect` spells them. */
const PLACEMENT_SECTS: Record<string, Sect> = {
  Camarilla: "camarilla",
  Sabbat: "sabbat",
  Anarch: "anarch",
  Independent: "independent",
  Laibon: "laibon",
};

/**
 * §14.5: the target of "Put this card on a <target>", read into the filters
 * the built master `attach` checks (`attachTargets`): its kind, Black Hand,
 * a clan or a union of clans, a sect, and a least capacity. Null for any
 * other word, so the card is refused. A title is not one of them: the built
 * `attach` has no title filter.
 */
function readPlacementTarget(target: string): Omit<NonNullable<NonNullable<HandCardDef["staysInPlay"]>["attach"]>, "scope" | "readyOnly"> | null {
  let t = target;
  let minCapacity: number | undefined;
  const cap = / with (?:a )?capacity (?:(\d+) or more|above (\d+))$/.exec(t);
  if (cap) {
    minCapacity = cap[1] !== undefined ? Number(cap[1]) : Number(cap[2]) + 1;
    t = t.slice(0, cap.index);
  }
  const withCap = minCapacity !== undefined ? { minCapacity } : {};
  if (t === "minion") return minCapacity === undefined ? {} : null;
  if (t === "vampire") return { kind: "vampire", ...withCap };
  if (t === "Black Hand vampire") return { kind: "vampire", blackHand: true, ...withCap };
  const sect = /^(\p{Lu}\p{Ll}+)(?: vampire)?$/u.exec(t);
  if (sect && PLACEMENT_SECTS[sect[1]!] !== undefined) return { kind: "vampire", sect: PLACEMENT_SECTS[sect[1]!]!, ...withCap };
  const clans = t.split(/ or /).map(clanOf);
  if (clans.every((c) => ALL_CLANS.includes(c))) {
    return clans.length === 1 ? { kind: "vampire", clan: clans[0]!, ...withCap } : { kind: "vampire", clans, ...withCap };
  }
  return null;
}
/** §14.5: "This [Black Hand] vampire can enter combat with any younger
 *  non-Black Hand vampire as a Ⓓ action" (Shakar): the built `rushGrant`
 *  from the bearer. Group 1 the subject's qualifier, which must be the
 *  placement's; 2 "younger"; 3 "non-Black Hand"; 4 the kind. */
const BEARER_RUSH =
  /^This (?:(.+?) )?vampire can enter combat with (?:a|any) (younger )?(non-Black Hand )?(vampire|minion) as a Ⓓ action\.$/;
/** §14.2: a master that becomes an ally. Group 1 "unique", 2 its kind,
 *  3–5 life, strength and bleed. */
const MASTER_BECOMES_ALLY =
  /^Put this card in play; it becomes an? (unique )?([a-z]+) ally with (\d+) life, (\d+) strength,? and (\d+) bleed\.$/i;

/**
 * A Master card that stays in play (step 6, 0.12.56). The engine plays its
 * outside: the master phase action and its pool cost (p. 17), "unique"
 * (p. 17), the requirement on its Methuselah, where it goes (the region,
 * or a vampire or minion chosen as it is played), its kind's tags, and
 * "only one archetype". The rest is used by hand from play, by its
 * controller (`hand:use`); an action it gives the vampire it is on is that
 * vampire's to take. Refused, with the sentence: a kind with rules of its
 * own (Discipline, path, contract, watchtower and the rest), any other
 * placement, an action a card in the region gives, and every clause the
 * permanent reader refuses.
 */
function readMaster(card: CatalogCard, reqs: HandRequirements, kinds: string[]): HandVerdict {
  const text = card.text;
  // "hunting ground" is two words the header reader splits.
  const named = kinds.join(" ").replace(/\bhunting ground\b/, "hunting-ground").split(" ").filter((k) => k !== "");
  const tags: string[] = [];
  for (const k of named) {
    const key = k === "hunting-ground" ? "hunting ground" : k;
    const t = MASTER_KIND_TAGS[key];
    if (!t) return { refused: `${key} masters have rules of their own, so they can't be played by hand yet` };
    for (const x of t) if (!tags.includes(x)) tags.push(x);
  }
  if (tags.includes("huntingGround") && !tags.includes("location")) tags.unshift("location");
  if (card.disciplines.length > 0) return { refused: "a master that requires a Discipline can't be played by hand yet" };
  const lines = text.split("\n");
  const header = MASTER_HEADER.exec(lines[0] ?? "")?.[0] ?? "";
  const printed = [lines[0]!.slice(header.length), ...lines.slice(1)].join(" ");
  // §12.10.4 question 18: Filchware's Pawn Shop's action, in this exact
  // shape, is the engine's to offer every seat's minions.
  const ashEquip = ASH_HEAP_EQUIP.every((s) => printed.includes(s));
  const body = ashEquip ? ASH_HEAP_EQUIP.reduce((b, s) => b.replace(s, " "), printed) : printed;
  // "Requires …" is read already; the placement sentence is the engine's.
  let attach: NonNullable<HandCardDef["staysInPlay"]>["attach"];
  // "Cannot be used during an action" limits the card's own ability, so
  // it's a timing on `hand:use`, not a restriction on an opponent (§12.7).
  let notDuringAction = false;
  // §14.2: "Put this card in play; it becomes a unique mortal ally with 1
  // life, 0 strength and 0 bleed" (Jake Washington).
  let becomesAlly: { life: number; strength: number; bleed: number; kind: string; unique: boolean } | undefined;
  // §14.5: the placement's target as printed, and Shakar's granted rush.
  let placedOn: string | undefined;
  let bearerRush: HandCardDef["bearerRush"];
  const kept: string[] = [];
  for (const s of sentencesOf(body)) {
    if (/^Requires\b/.test(s) || PUT_IN_PLAY.test(s)) continue;
    const ba = MASTER_BECOMES_ALLY.exec(s);
    if (ba && becomesAlly === undefined) {
      becomesAlly = { unique: ba[1] !== undefined, kind: ba[2]!.toLowerCase(), life: Number(ba[3]), strength: Number(ba[4]), bleed: Number(ba[5]) };
      continue;
    }
    if (/^Cannot be used during an action\.$/.test(s)) {
      notDuringAction = true;
      continue;
    }
    const on = PUT_ON.exec(s);
    if (on && attach === undefined) {
      // §14.5: a qualified target, read into the built `attach` filters.
      // One that asks what the vampire did, or when (Legendary Vampire),
      // or any other word, is refused with the sentence.
      const target = readPlacementTarget(on[2]!);
      if (target === null) {
        return {
          refused: PLACEMENT_WHEN.test(on[2]!)
            ? `a placement that depends on what the vampire did, or when, can't be played by hand yet: "${s}"`
            : `a placement target the engine doesn't check can't be played by hand yet: "${s}"`,
        };
      }
      attach = {
        scope: on[3] ? "own" : "any",
        ...target,
        ...(on[1] ? { readyOnly: true as const } : {}),
      };
      placedOn = on[2]!;
      continue;
    }
    // §14.5: Shakar's granted rush, from the vampire it is on.
    const br = BEARER_RUSH.exec(s);
    if (br && bearerRush === undefined) {
      const subjectOk = br[1] === undefined || `${br[1]} vampire` === placedOn;
      if (attach?.kind !== "vampire" || !subjectOk) {
        return { refused: `a rush granted to a minion other than the vampire this card is on can't be played by hand yet: "${s}"` };
      }
      if (br[4] === "minion" && (br[2] !== undefined || br[3] !== undefined)) {
        return { refused: `its rush target can't be checked yet: "${s}"` };
      }
      // §14.16: "This Black Hand vampire" is asked again as the action is
      // offered (`rushGrant.who.blackHand`). No other qualifier has a term
      // there, so the bearer it names couldn't be asked.
      if (br[1] !== undefined && br[1] !== "Black Hand") {
        return { refused: `its rush's acting vampire can't be checked yet: "${s}"` };
      }
      bearerRush = {
        ...(br[1] === "Black Hand" ? { blackHand: true as const } : {}),
        targets: br[4] as "vampire" | "minion",
        ...(br[2] !== undefined ? { youngerOnly: true as const } : {}),
        ...(br[3] !== undefined ? { notBlackHand: true as const } : {}),
      };
      continue;
    }
    kept.push(s);
  }
  const rest = kept.join(" ");
  if (/\b(?:put|place|move) this card\b|\bthis card (?:is put|is placed|comes into play|enters play)\b/i.test(rest)) {
    const s = sentencesOf(rest).find((x) => /\bthis card\b/i.test(x)) ?? rest;
    return { refused: `a master placed this way can't be played by hand yet: "${s}"` };
  }
  // An archetype goes on a vampire, which then may have only one.
  const read = readExclusive(rest.replace(/\s+/g, " ").trim(), card.name);
  // On a rival's vampire, its controller's choices and phases are another
  // Methuselah's (Society of Leopold), which the window can't give them.
  // §14.5: unless nothing of it is applied by hand, so the engine does all
  // of it, as for the built Dominion (Shakar: its placement, its granted
  // rush and "only one Shakar").
  if (attach?.scope === "any" && ("refused" in read || read.ability !== "")) {
    return { refused: "a master put on another Methuselah's minion can't be played by hand yet" };
  }
  if ("refused" in read) return read;
  // §14.2: once it's an ally, its text is an ally's, read as an Ally
  // card's is, and it's that ally's to use. Nothing else may place it.
  if (becomesAlly) {
    if (attach !== undefined || tags.length > 0 || read.exclusive) {
      return { refused: "a master that becomes an ally and is also placed can't be read" };
    }
    const scannedAlly = readAllyAbility(card, read.ability);
    if ("refused" in scannedAlly) return scannedAlly;
    return {
      def: {
        name: card.name,
        types: [...card.types],
        poolCost: card.poolCost ?? 0,
        bloodCost: 0,
        modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
        ...reqs,
        life: becomesAlly.life,
        ally: { strength: becomesAlly.strength, bleed: becomesAlly.bleed },
        kinds: [becomesAlly.kind],
        ...(becomesAlly.unique || /\bunique\b/i.test(header) ? { unique: true as const } : {}),
        ...(read.ability !== "" ? { ability: read.ability } : {}),
        ...(scannedAlly.action ? { action: scannedAlly.action } : {}),
        ...scannedAlly.extra,
        text,
        ...(card.image ? { image: card.image } : {}),
      },
    };
  }
  if (tags.includes("archetype") && (attach === undefined || read.exclusive !== "archetype")) {
    return { refused: "an archetype that doesn't go on one vampire can't be read" };
  }
  for (const [re, why, where] of MASTER_REFUSED) {
    if (where === "seat" && attach !== undefined) continue;
    const hit = re.exec(read.ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  for (const s of sentencesOf(read.ability)) {
    const each = EACH_GETS.exec(s);
    if (each && !/\byou control\b/i.test(each[1]!)) {
      return { refused: `an effect on minions its player doesn't control can't be played by hand yet: "${s}"` };
    }
  }
  const scanned = scanAbility(card, read.ability, false, attach !== undefined, attach !== undefined);
  if ("refused" in scanned) return scanned;
  const { action } = scanned;
  const ability = read.ability;
  return {
    def: {
      name: card.name,
      types: [...card.types],
      poolCost: card.poolCost ?? 0,
      bloodCost: card.bloodCost ?? 0,
      modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
      ...reqs,
      ...(/\bunique\b/i.test(header) ? { unique: true as const } : {}),
      ...(ability !== "" ? { ability } : {}),
      ...(notDuringAction ? { useNotDuringAction: true as const } : {}),
      ...(action ? { action } : {}),
      ...(read.exclusive ? { exclusive: read.exclusive } : {}),
      ...(bearerRush ? { bearerRush } : {}),
      ...(ashEquip ? { ashHeapEquipAction: { stealth: 1 } } : {}),
      staysInPlay: { tags, ...(attach ? { attach } : {}) },
      ...scanned.extra,
      text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

/** An event's subtypes, on its first line ("Gehenna.", "Transient."):
 *  tags on its entry, as a built event's ("event", "gehenna"), so every
 *  rule that counts Gehenna events counts it. */
const EVENT_SUBTYPE = /^(Gehenna|Inquisition|Government|Transient)\.$/;
/** "Other Methuselahs can …", "A Methuselah may use a discard phase action
 *  to burn this card": a clause another player uses, whom the card's
 *  window never reaches. */
const OTHER_METHUSELAH = /\b(?:Other Methuselahs|An?y? Methuselah|Each Methuselah|that Methuselah)\b[^.]*\b(?:can|may|must)\b/i;

/**
 * An Event card (step 6, 0.12.57). The engine plays its outside, as a built
 * event's: a discard phase action, once a game by name, into its player's
 * region with the `event` tag and its subtypes. The rest is used by hand
 * from play by its controller (`hand:use`), as a master in the region is.
 * Refused, with the sentence: a requirement, "do not replace", a timing
 * line, a placement with counters, a clause another Methuselah uses, and
 * every clause a master in the region is refused for. Most events change a
 * rule for the whole table, which the engine would have to apply itself.
 */
function readEvent(card: CatalogCard): HandVerdict {
  const lines = card.text.split("\n");
  const tags = ["event"];
  const kept: string[] = [];
  for (const [i, line] of lines.entries()) {
    for (const s of sentencesOf(line)) {
      const sub = i === 0 ? EVENT_SUBTYPE.exec(s) : null;
      if (sub) {
        tags.push(sub[1]!.toLowerCase());
        continue;
      }
      if (/^Requires\b/.test(s)) return { refused: `an event's requirement can't be checked by hand yet: "${s}"` };
      if (/^Do not replace\b/i.test(s)) return { refused: `an event's "do not replace" can't be played by hand yet: "${s}"` };
      if (/^Not usable\b/i.test(s)) return { refused: `its timing can't be read yet: "${s}"` };
      kept.push(s);
    }
  }
  const ability = kept.join(" ").replace(/\s+/g, " ").trim();
  const placed = /\b(?:put|place) this card in play with\b|\bthis card comes into play with\b/i.exec(ability);
  if (placed) return { refused: `an event placed with counters can't be played by hand yet: "${placed[0]}"` };
  const other = sentencesOf(ability).find((s) => OTHER_METHUSELAH.test(s));
  if (other) return { refused: `a clause another Methuselah uses can't be played by hand yet: "${other}"` };
  for (const [re, why] of MASTER_REFUSED) {
    const hit = re.exec(ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  for (const s of sentencesOf(ability)) {
    const each = EACH_GETS.exec(s);
    if (each && !/\byou control\b/i.test(each[1]!)) {
      return { refused: `an effect on minions its player doesn't control can't be played by hand yet: "${s}"` };
    }
  }
  const scanned = scanAbility(card, ability, false, false);
  if ("refused" in scanned) return scanned;
  return {
    def: {
      name: card.name,
      types: [...card.types],
      poolCost: 0,
      bloodCost: 0,
      modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
      requiresClans: [],
      requiresSects: [],
      requiresTitles: [],
      requiresTitled: false,
      ...(ability !== "" ? { ability } : {}),
      staysInPlay: { tags },
      ...scanned.extra,
      text: card.text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

/** Where an action card puts itself on success (0.12.58), as the first
 *  clause of a sentence. "Put this card in play[ with N counters][,
 *  locked]": the built `putInPlayOnSuccess`. Group 1 the counters, 2
 *  "locked". Anything after ", and" or " and" is a rider at resolution. */
const PLACE_REGION = /^Put this card (?:in|into) play(?: with (\d+) counters?)?(, locked)?(?:\.$|,? and |; )/i;
/** "Put this card on (this|the) [acting] vampire / minion / <the clan or
 *  trait the card requires>[, locked]": the built `attachSelf`, on the
 *  acting minion. Group 1 "locked". */
const PLACE_ACTOR =
  /^Put this card on (?:this|the) (?:acting )?(?:vampire|minion|\p{Lu}[\p{L}'-]+(?: of)?(?: \p{Lu}[\p{L}'-]+)*)(, locked)?(?:\.$|,? and |; )/u;
/** A sentence that places the card some other way. */
const PLACE_OTHER = /\b(?:put|place|move|give) this card\b|\bthis card (?:is put|is placed|comes into play|enters play|contests)\b|\bput the [\w'-]+ (?:in|into) play\b/i;
/** The header sentences of an action card that stays in play. */
const ACTION_HEADER = /^(?:\+\d+ stealth action\.|Unique\.|Requires [^.]*\.)$/;

type Placement = { onActor: boolean; counters?: number; locked?: true };

/** One sentence's placement and the rider left after it, or null. */
function readPlacement(s: string): { place: Placement; rider: string } | null {
  const r = PLACE_REGION.exec(s);
  if (r) {
    return {
      place: { onActor: false, ...(r[1] ? { counters: Number(r[1]) } : {}), ...(r[2] ? { locked: true as const } : {}) },
      rider: s.slice(r[0].length).trim(),
    };
  }
  const a = PLACE_ACTOR.exec(s);
  if (a) return { place: { onActor: true, ...(a[1] ? { locked: true as const } : {}) }, rider: s.slice(a[0].length).trim() };
  return null;
}

/**
 * An Action card that puts itself in play on success (step 6, 0.12.58).
 * The engine plays its outside: the action (undirected, its printed
 * stealth), its cost and requirements, "Unique" (p. 17), and where it goes
 * on success (p. 27): into its player's region (`putInPlayOnSuccess`,
 * with its counters and "locked"), or on the acting minion (`attachSelf`).
 * A rider in the same sentence ("…and unlock this vampire") is applied at
 * resolution from the hand window, as a one-shot action's effect is; the
 * rest is used by hand from play (`hand:use`). Refused, with the sentence:
 * a directed action (the card goes on another Methuselah's minion), any
 * other placement, a printed timing, and every clause a master in play is
 * refused for.
 */
function readSelfPlacing(card: CatalogCard, reqs: HandRequirements): HandVerdict {
  // Go Anarch's rider (§13.12) is built, so it's taken out before the
  // text is read; the def keeps the printed text.
  const sectRider = SECT_CHANGE_RIDER.exec(card.text);
  const text = sectRider ? card.text.replace(sectRider[0], ".") : card.text;
  // The rider's group is one of the five `Sect` values, capitalised.
  const becomesSect = sectRider ? (sectRider[1]!.toLowerCase() as Sect) : undefined;
  if (text.includes("Ⓓ")) {
    return { refused: "a directed action that puts itself in play can't be played by hand yet" };
  }
  const kind = OTHER_KIND_ACTION.exec(text);
  if (kind) return { refused: `its kind of action can't be kept by hand yet: "${kind[0]}"` };
  if (CONDITIONAL_STEALTH.test(text) || AS_ABOVE_STEALTH.test(text) || AS_ABOVE_PLUS_STEALTH.test(text)) {
    return { refused: "its starting stealth differs by version or by the board, which can't be read yet" };
  }
  if (/\bbecomes? (?:Sabbat|Camarilla|Anarch|Independent|Laibon)\b/.test(text)) {
    return { refused: "sect changes are out of scope" };
  }
  const t = new RegExp(TIMING_SENTENCE.source).exec(text);
  if (t) return { refused: `its timing can't be read yet: "${t[0]}"` };

  let stealth = 0;
  let unique = false;
  let place: Placement | undefined;
  const modes: HandCardDef["modes"] = [];
  const kept: string[] = [];
  /** Placed by a line that isn't a mode: every mode places. Else, by
   *  mode: its own line, or the line "As above" repeats. */
  let cardPlaced = false;
  const modePlaced: boolean[] = [];
  /** What each mode does as it resolves, for `readAim`: a line that places
   *  the card does only its rider ("…and unlock this vampire"), since the
   *  rest is used from play. */
  const modeAim: Array<{ rider: string; line: string }> = [];
  let cardRider = "";
  /** Take the placement out of one sentence; false if it disagrees. */
  const take = (s: string): string | false | null => {
    const p = readPlacement(s);
    if (!p) return null;
    if (place && JSON.stringify(place) !== JSON.stringify(p.place)) return false;
    place = p.place;
    return p.rider;
  };
  for (const [i, line] of text.split("\n").entries()) {
    const icons = ICONS.exec(line);
    let body = icons ? line.slice(icons[0].length) : line;
    if (icons) {
      const codes = [...icons[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!);
      const superior = codes.every((c) => c === c.toUpperCase());
      if (!superior && !codes.every((c) => c === c.toLowerCase())) {
        return { refused: "a mode that mixes basic and superior can't be read" };
      }
      if (/Requires /.test(body)) return { refused: "a requirement on one mode can't be checked yet" };
      modes.push({ level: superior ? "superior" : "basic", disciplines: codes.map((c) => c.toLowerCase()), directed: false, bleed: false });
      // "As above, but …": the line before, placement and all. A named
      // line ("As [tem] above") is not read: which line it repeats matters.
      const asAbove = /^As (?:(\[[a-zA-Z]{3}\])*\s*)?above[,.]\s*/i.exec(body);
      if (asAbove?.[1]) return { refused: "a line that repeats a named line can't be read yet" };
      modePlaced.push(asAbove !== null && modePlaced.at(-1) === true);
      modeAim.push(asAbove ? { ...(modeAim.at(-1) ?? { rider: "", line: "" }) } : { rider: "", line: "" });
      if (asAbove) body = body.slice(asAbove[0].length);
    }
    const out: string[] = [];
    for (const s of sentencesOf(body)) {
      if (i === 0 && !icons && ACTION_HEADER.test(s)) {
        const st = STEALTH_ACTION.exec(s);
        if (st) stealth = Number(st[1]);
        if (s === "Unique.") unique = true;
        continue;
      }
      const rider = take(s);
      if (rider === false) return { refused: "a card that goes to a different place by version can't be played by hand yet" };
      if (rider !== null) {
        if (icons) {
          modePlaced[modePlaced.length - 1] = true;
          modeAim.at(-1)!.rider += ` ${rider}`;
        } else {
          cardPlaced = true;
          cardRider += ` ${rider}`;
        }
        if (rider !== "") out.push(rider);
        continue;
      }
      // "As above, and unlock this vampire" happens as the action resolves.
      if (icons) modeAim.at(-1)![/^(?:and|but)\b/i.test(s) ? "rider" : "line"] += ` ${s}`;
      if (/^Requires\b/.test(s)) continue;
      if (PLACE_OTHER.test(s)) return { refused: `a card placed this way can't be played by hand yet: "${s}"` };
      out.push(s);
    }
    if (out.length > 0) kept.push(icons ? `${icons[0].trim()} ${out.join(" ")}` : out.join(" "));
  }
  if (!place) return { refused: "cards that stay in play can't be played by hand yet" };
  // The rider's "they" is the acting vampire the card goes on.
  if (becomesSect && !place.onActor) return { refused: "sect changes are out of scope" };
  if (modes.length === 0) {
    if (card.disciplines.length > 0) return { refused: "its Disciplines can't be read from its text" };
    modes.push({ level: "basic", disciplines: [], directed: false, bleed: false });
  }
  for (const [i, m] of modes.entries()) {
    if (stealth > 0) m.stealth = stealth;
    if (!cardPlaced && !modePlaced[i]) m.oneShot = true;
    // Whom it can be aimed at (§9.9).
    const own = modeAim[i];
    const aim = readAim(`${cardRider} ${own?.rider ?? ""} ${m.oneShot ? (own?.line ?? "") : ""}`, false);
    if (aim) m.aim = aim;
  }
  // A one-shot line's effect that outlasts its window: the window closes,
  // and no card in play is left to open another (Pulse of the Canaille).
  const lasting = /\bfor the remainder of (?:this|the) turn\b/i.exec(text);
  if (lasting && modes.some((m) => m.oneShot)) {
    return { refused: `an effect that outlasts its window, from a line that doesn't stay in play, has no tool yet: "${lasting[0]}"` };
  }

  const read = readExclusive(kept.join(" ").replace(/\s+/g, " ").trim(), card.name);
  if ("refused" in read) return read;
  // The built `attachSelf` bars a second copy on one minion by name
  // (owner, 2026-10-28), which is the only "only one" it can keep.
  if (read.exclusive !== undefined && !(place.onActor && read.exclusive === card.name)) {
    return { refused: "a limit no built rule enforces on an action card in play" };
  }
  for (const [re, why, where] of MASTER_REFUSED) {
    if (where === "seat" && place.onActor) continue;
    const hit = re.exec(read.ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  for (const s of sentencesOf(read.ability)) {
    const each = EACH_GETS.exec(s);
    if (each && !/\byou control\b/i.test(each[1]!)) {
      return { refused: `an effect on minions its player doesn't control can't be played by hand yet: "${s}"` };
    }
  }
  const scanned = scanAbility(card, read.ability, false, place.onActor);
  if ("refused" in scanned) return scanned;
  const { action } = scanned;
  const ability = read.ability;
  return {
    def: {
      name: card.name,
      types: [...card.types],
      poolCost: card.poolCost ?? 0,
      bloodCost: card.bloodCost ?? 0,
      modes,
      ...reqs,
      ...(unique ? { unique: true as const } : {}),
      ...(ability !== "" ? { ability } : {}),
      ...(action ? { action } : {}),
      staysInPlay: {
        tags: [],
        ...(place.onActor ? { onActor: true as const } : {}),
        ...(place.counters !== undefined ? { counters: place.counters } : {}),
        ...(place.locked ? { locked: true as const } : {}),
        ...(becomesSect ? { becomesSect } : {}),
      },
      ...scanned.extra,
      text: card.text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

/** A referendum's pass, as the political actions that stay in play print
 *  it: "If this referendum passes / is successful / succeeds, put this
 *  card …" and "Successful referendum means this card is put …". */
const REF_PASS = String.raw`(?:If (?:this|the) referendum (?:passes|is successful|succeeds), put this card|Successful referendum means this card is put)`;
const POL_REGION = new RegExp(String.raw`^${REF_PASS} (?:in|into) play\.$`);
const POL_ACTOR = new RegExp(String.raw`^${REF_PASS} on (?:the acting (?:vampire|\p{Lu}[\p{L}'-]+)|this vampire)\.$`, "u");
const POL_CHOSEN = new RegExp(String.raw`^${REF_PASS} on (?:the chosen|that) (?:vampire|\p{Lu}[\p{L}'-]+|anarch)\.$`, "u");
/** The Crusade and Praxis Seizure shape, the city taken out first (its
 *  full stops, "Washington, D.C.", would split the sentence). Group 1 the
 *  sect, 2 the title, 3 and 4 Istanbul's clan rider. */
const POL_TITLE = new RegExp(
  String.raw`^(?:If this referendum (?:passes|is successful|succeeds), put this card on the acting vampire|Successful referendum means this card is put on this vampire) to represent the unique (Camarilla|Sabbat) title of (Prince|Archbishop) of @CITY(?:, and if this vampire is not (?:an? )?(\p{Lu}[\p{L} ]*?), lock all (\p{Lu}[\p{L} ]*?))?\.$`,
  "u",
);
/** "This could lead to a contested title": reminder text for p. 39's rule,
 *  which applies whether or not a printing repeats it (as the built
 *  Crusades read it). */
const CONTESTED_REMINDER = /^This could lead to a contested title\.$/;
const UNLOCK_IF_CLAN = /^If this vampire is (?:an? )?(\p{Lu}[\p{L} ]*?), (?:he or she|they) unlocks? during your next discard phase\.$/u;
const VOTE_IF_CLAN = /^In this referendum, each ready (\p{Lu}[\p{L} ]*?) gets \+1 vote\.$/u;
/** "Choose a [ready] [<sect>] vampire.", "Choose any <clan>.": the terms
 *  the built `refAttachToChosen` offers. Group 1 "ready", 2 the sect, 3 a
 *  clan. */
const POL_CHOOSE =
  /^Choose (?:a|any) (ready )?(?:(Camarilla|Sabbat|Anarch|Independent|Laibon) vampire|vampire|(\p{Lu}[\p{L} ]*?))\.$/u;
/** "<Who> may call a referendum to burn this card as a +1 stealth
 *  political action": the built `vulnerableTo`. Group 1 the caller. */
const POL_BURN =
  /^((?:Any )?(?:titled |Sabbat |Camarilla |Anarch )?vampires?) (?:may|can) call a referendum to burn this card as a \+1 stealth political action\.$/i;
/** The card text's clan names the registry spells otherwise (CLAUDE.md,
 *  "The registry's clan names are not the card's"). */
const CLAN_ALIASES: Record<string, string> = {
  Assamite: "Banu Haqim",
  Assamites: "Banu Haqim",
  "Follower of Set": "Ministry",
  "Followers of Set": "Ministry",
};
const clanOf = (s: string): string => CLAN_ALIASES[s] ?? s;

/**
 * A Political Action card that puts itself in play when its referendum
 * passes (step 6, 0.12.61). The engine plays its outside through the built
 * political path: the referendum, the card held aside until it resolves,
 * and where it goes on a pass: on the calling vampire or into the caller's
 * region (`refPutInPlay`), or on the vampire the terms name
 * (`refAttachToChosen`). A Crusade or a Praxis Seizure is the built
 * factories' shape exactly: the title and its city, which the engine
 * contests (p. 39), and its clan rider. "<Who> may call a referendum to
 * burn this card" is the built `vulnerableTo`. The rest is used by hand
 * from play (`hand:use`). Refused, with the sentence: Discipline lines,
 * any other clause of the referendum itself, any other placement or title,
 * and every clause a master in play is refused for.
 */
function readPoliticalPlacing(card: CatalogCard, reqs: HandRequirements): HandVerdict {
  if (card.disciplines.length > 0 || /^\s*\[[a-zA-Z]{3}\]/m.test(card.text)) {
    return { refused: "a political action with Discipline lines that stays in play can't be played by hand yet" };
  }
  if (/\bbecomes? (?:Sabbat|Camarilla|Anarch|Independent|Laibon)\b|\bchoose to become\b/.test(card.text)) {
    return { refused: "sect changes are out of scope" };
  }
  // The city a Crusade or a Praxis Seizure names, out of the text first.
  const cityName = /^(?:Crusade|Praxis Seizure): (.+)$/.exec(card.name)?.[1];
  // A city ending in a full stop ("Washington, D.C.") ends its sentence
  // with that stop too, so the placeholder keeps it.
  const text =
    cityName === undefined ? card.text : card.text.split(cityName).join(cityName.endsWith(".") ? "@CITY." : "@CITY");

  let unique = false;
  let placement: "region" | "actor" | "chosen" | undefined;
  let chosen: NonNullable<HandCardDef["staysInPlay"]>["chosen"];
  let title: NonNullable<HandCardDef["staysInPlay"]>["title"];
  let unlockIfClan: string | undefined;
  let clanRider: string | undefined;
  let voteClan: string | undefined;
  let burnable: NonNullable<HandCardDef["staysInPlay"]>["burnable"];
  const kept: string[] = [];
  const place = (p: typeof placement): boolean => {
    if (placement !== undefined) return false;
    placement = p;
    return true;
  };
  for (const line of text.split("\n")) {
    for (const s of sentencesOf(line)) {
      if (s === "Title." || s === "Unique." || /^Requires\b/.test(s) || CONTESTED_REMINDER.test(s)) {
        if (s === "Unique.") unique = true;
        continue;
      }
      const t = POL_TITLE.exec(s);
      if (t) {
        const sect = t[1]!;
        const kind = t[2]!.toLowerCase() as "prince" | "archbishop";
        // The two built factories, by name: a prince of the Camarilla, an
        // archbishop of the Sabbat.
        const shape = card.name.startsWith("Crusade: ") ? "archbishop" : "prince";
        if (cityName === undefined || kind !== shape || (kind === "prince") !== (sect === "Camarilla")) {
          return { refused: `a title only the built Crusade and Praxis Seizure shapes grant by hand: "${s.replace("@CITY", cityName ?? "")}"` };
        }
        if (t[3] !== undefined && t[3] !== t[4]) {
          return { refused: `a clan rider that names two clans can't be read: "${s.replace("@CITY", cityName)}"` };
        }
        if (!place("actor")) return { refused: "a card that goes to two places can't be played by hand yet" };
        title = { title: kind, city: cityName };
        if (t[3] !== undefined) clanRider = clanOf(t[3]);
        continue;
      }
      const u = UNLOCK_IF_CLAN.exec(s);
      if (u) {
        unlockIfClan = clanOf(u[1]!);
        continue;
      }
      const v = VOTE_IF_CLAN.exec(s);
      if (v) {
        voteClan = clanOf(v[1]!);
        continue;
      }
      const c = POL_CHOOSE.exec(s);
      if (c) {
        chosen = {
          ...(c[1] ? { ready: true as const } : {}),
          ...(c[2] ? { sect: c[2].toLowerCase() as Sect } : {}),
          ...(c[3] ? { clan: clanOf(c[3]) } : {}),
        };
        continue;
      }
      const b = POL_BURN.exec(s);
      if (b) {
        const who = b[1]!.toLowerCase();
        const sect = /\b(sabbat|camarilla|anarch)\b/.exec(who)?.[1] as Sect | undefined;
        burnable = { ...(sect ? { sect } : {}), ...(/\btitled\b/.test(who) ? { titled: true as const } : {}) };
        continue;
      }
      const p = POL_REGION.test(s) ? "region" : POL_ACTOR.test(s) ? "actor" : POL_CHOSEN.test(s) ? "chosen" : undefined;
      if (p) {
        if (!place(p)) return { refused: "a card that goes to two places can't be played by hand yet" };
        continue;
      }
      if (/\bto represent\b/.test(s)) {
        return { refused: `a title only the built Crusade and Praxis Seizure shapes grant by hand: "${s}"` };
      }
      // A clause of the referendum itself: its terms, its votes, its
      // result. The window opens on a pass only, and the engine places the
      // card there, so nothing else of the referendum is applied.
      if (/^Choose\b|\b(?:this|the) referendum\b|\bSuccessful referendum\b|\bvotes? or ballots?\b.*\bthis referendum\b/i.test(s)) {
        return { refused: `a clause of the referendum itself can't be played by hand on a card that stays in play yet: "${s}"` };
      }
      if (PLACE_OTHER.test(s)) return { refused: `a card placed this way can't be played by hand yet: "${s}"` };
      kept.push(s);
    }
  }
  if (placement === undefined) return { refused: "cards that stay in play can't be played by hand yet" };
  if ((placement === "chosen") !== (chosen !== undefined)) {
    return { refused: "a card put on a chosen vampire needs its terms to name one, which can't be read here" };
  }
  // Istanbul's two halves name one clan, as the built rider keeps them.
  if (voteClan !== undefined && voteClan !== clanRider) {
    return { refused: "a vote rider with no lock beside it can't be read" };
  }
  if (unlockIfClan !== undefined && title === undefined) {
    return { refused: "an unlock rider on a card that isn't a title can't be read" };
  }

  const read = readExclusive(kept.join(" ").replace(/\s+/g, " ").trim(), card.name);
  if ("refused" in read) return read;
  if (read.exclusive !== undefined) return { refused: "a limit no built rule enforces on a political action in play" };
  const onMinion = placement !== "region";
  for (const [re, why, where] of MASTER_REFUSED) {
    if (where === "seat" && onMinion) continue;
    const hit = re.exec(read.ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  for (const s of sentencesOf(read.ability)) {
    const each = EACH_GETS.exec(s);
    if (each && !/\byou control\b/i.test(each[1]!)) {
      return { refused: `an effect on minions its player doesn't control can't be played by hand yet: "${s}"` };
    }
  }
  const scanned = scanAbility(card, read.ability, false, onMinion);
  if ("refused" in scanned) return scanned;
  const { action } = scanned;
  const ability = read.ability;
  // On another Methuselah's vampire, the card is its caller's (p. 16), but
  // the engine asks a card's abilities of the seat whose minion carries it,
  // so its caller would never be offered `hand:use` (as 0.12.56 refuses a
  // master on a rival's vampire). Only a card with nothing to use goes there.
  if (placement === "chosen" && (ability !== "" || action)) {
    return { refused: "a card put on a vampire another Methuselah may control can't be used by hand from there yet" };
  }
  return {
    def: {
      name: card.name,
      types: [...card.types],
      poolCost: card.poolCost ?? 0,
      bloodCost: card.bloodCost ?? 0,
      modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
      ...reqs,
      // "The UNIQUE … title" is a claim on the card too (p. 17), as the
      // built factories set it.
      ...(unique || title ? { unique: true as const } : {}),
      ...(ability !== "" ? { ability } : {}),
      ...(action ? { action } : {}),
      staysInPlay: {
        tags: [],
        ...(placement === "actor" ? { onActor: true as const } : {}),
        ...(chosen ? { chosen } : {}),
        ...(title ? { title } : {}),
        ...(unlockIfClan !== undefined ? { unlockIfClan } : {}),
        ...(clanRider !== undefined ? { clanRider } : {}),
        ...(burnable ? { burnable } : {}),
      },
      ...scanned.extra,
      text: card.text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}

/** "[…,] and put this card on this vampire." on an action modifier: the
 *  minion playing it is the acting one (p. 12), so "this", "the acting" and
 *  "this acting" name the same vampire. Group 1 is what the line does
 *  before it, applied from the hand window as the card resolves. */
const MOD_PLACE = /^(?:(.*?),? and )?[Pp]ut this card on (?:this|the acting|this acting) (?:vampire|minion)\.$/;
/** The same on a reaction (0.12.65): the minion playing it is the
 *  reacting one, "this" or "this reacting" vampire. */
const REACT_PLACE = /^(?:(.*?),? and )?[Pp]ut this card on (?:this|this reacting) (?:vampire|minion)\.$/;
/** "Put this card on the acting minion" on a reaction: on another
 *  Methuselah's minion (p. 12), the card still answering to its player
 *  (p. 16). What it prints binds that minion. "That vampire", on a
 *  reaction, is the acting one too: the one this vampire blocked (Cardinal
 *  Sin: Failure of Mission) or the one hunting (Immaculate Vitae). */
const REACT_ON_ACTOR = /\b[Pp]ut this card on (?:the acting|that acting|that) (?:vampire|minion)\b/;
/** The same on a combat card (0.12.66): the combatant playing it. */
const COMBAT_PLACE = /^(?:(.*?),? and )?[Pp]ut this card on this (?:vampire|minion)\.$/;
/** "…put this card on the opposing minion": a combat card on the other
 *  combatant, whose clauses bind that minion. */
const COMBAT_ON_OPPOSING = /\b(?:[Pp]ut|[Pp]lace) this card on the opposing (?:vampire|minion)\b/;
/** "As above" / "As [thn] above", opening a line. */
const LINE_AS_ABOVE = /^As ((?:\[[a-zA-Z]{3}\])*)\s*above(?:[,.]\s*|$)/i;

/**
 * An Action Modifier that stays in play (step 6, 0.12.64). The engine plays
 * its outside: the modifier itself, read as a one-shot one is (its timing,
 * its lines and their Disciplines, its requirements and limits), and, on a
 * line that places it, the built `afterResolutionAttach` as it resolves:
 * the card goes on the minion that played it, the acting one (p. 12), and
 * stays there. A printed "A vampire can have only one <its name>" is the
 * built `exclusiveKey`. What the line does before "and put this card on…"
 * is applied from the hand window as it resolves; what follows the
 * placement is the card in play, used by hand (`hand:use`) from that
 * minion. Refused, with the sentence: any other placement (its player's
 * region, another minion, a card), a repeated line whose card in play
 * would differ by version, and every clause a card in play is refused for.
 *
 * A Reaction that stays in play (0.12.65) is read the same way: "…and put
 * this card on this vampire" puts it on the reacting vampire, the minion
 * that played it. Refused besides, with the sentence: a reaction put on the
 * acting minion, which is another Methuselah's (p. 12), and one given to
 * another Methuselah: what either prints binds a minion or a player its
 * own player doesn't control, which no built rule applies from hand text.
 *
 * A Combat card that stays in play (0.12.66) too: "Put this card on this
 * vampire" on a line that is not a strike is the built `attachInCombat`
 * (`to: "self"`), as Wall of Filth and Focus the Blood use it, on
 * the combatant that played it, as it resolves. Refused besides, with the
 * sentence: a card put on the opposing minion (its clauses bind that
 * minion), and a strike that places the card (the hand strike is handed
 * to the built strike with no attachment).
 */
function readModifierPlacing(card: CatalogCard, type: "Action Modifier" | "Reaction" | "Combat"): HandVerdict {
  const reaction = type === "Reaction";
  const combat = type === "Combat";
  const PLACE = reaction ? REACT_PLACE : combat ? COMBAT_PLACE : MOD_PLACE;
  const what = reaction ? "a reaction" : combat ? "a combat card" : "an action modifier";
  const lines = card.text.split("\n");
  /** Per line: whether it places the card, its window text, its in-play
   *  text. A line with no icons is the whole card's. */
  const read: Array<{ icons: string; places: boolean; window: string; inPlay: string }> = [];
  for (const line of lines) {
    const icons = ICONS.exec(line)?.[0] ?? "";
    const body = line.slice(icons.length).trim();
    let places = false;
    const window: string[] = [];
    const inPlay: string[] = [];
    // "As [thn] above, …": the line it repeats, placement and all. What it
    // adds is the window's when it says so ("…for +2 stealth this action");
    // anything else would change the card in play by version, which the
    // entry doesn't record.
    const asAbove = icons !== "" ? LINE_AS_ABOVE.exec(body) : null;
    if (asAbove) {
      const named = [...asAbove[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!.toLowerCase()).sort().join();
      const prev = [...read]
        .reverse()
        .find(
          (r) =>
            r.icons !== "" &&
            (named === "" || [...r.icons.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!.toLowerCase()).sort().join() === named),
        );
      if (prev?.places) {
        const added = body.slice(asAbove[0].length).trim();
        // "…this action." and "…during the resulting combat if this vampire
        // blocks." (Eyes of the Beast) are the window's, not the card's.
        const windowOnly = /\b(?:this action|the resulting combat(?: if this (?:vampire|minion) blocks)?)\.$/;
        if (added !== "" && !windowOnly.test(added) && !PLACE.test(added)) {
          return { refused: `a card in play that differs by version can't be played by hand yet: "${body}"` };
        }
        places = true;
      }
    }
    let placed = false;
    for (const s of sentencesOf(body)) {
      if (placed) {
        inPlay.push(s);
        continue;
      }
      const p = PLACE.exec(s);
      if (p) {
        placed = true;
        places = true;
        if (p[1] !== undefined && p[1].trim() !== "") window.push(`${p[1].trim()}.`);
        continue;
      }
      if (combat && COMBAT_ON_OPPOSING.test(s)) {
        return { refused: `a combat card put on the opposing minion can't be played by hand yet: "${s}"` };
      }
      if (reaction && REACT_ON_ACTOR.test(s)) {
        return { refused: `a reaction put on the acting minion, another Methuselah's, can't be played by hand yet: "${s}"` };
      }
      if (/\bgive this card to\b|\bin play under the control of\b/i.test(s)) {
        return { refused: `a card given to another Methuselah can't be played by hand yet: "${s}"` };
      }
      if (/^Put this card (?:in|into) play\b/i.test(s)) {
        return { refused: `no built rule puts ${what} in its player's region yet: "${s}"` };
      }
      if (STAYS_IN_PLAY.some((re) => re.test(s)) || PLACE_OTHER.test(s)) {
        return { refused: `a card placed this way can't be played by hand yet: "${s}"` };
      }
      window.push(s);
    }
    read.push({ icons, places, window: window.join(" "), inPlay: inPlay.join(" ") });
  }
  if (!read.some((r) => r.places)) return { refused: "cards that stay in play can't be played by hand yet" };
  // One card in play, whichever line placed it.
  const inPlays = new Set(read.filter((r) => r.inPlay !== "").map((r) => r.inPlay));
  if (inPlays.size > 1) {
    return { refused: `a card in play that differs by version can't be played by hand yet: "${[...inPlays][1]}"` };
  }
  const ability0 = [...inPlays][0] ?? "";
  // A sentence of the card in play that places it again, or anywhere else.
  // "The vampire with this card…" names its bearer (Brother's Blood), so
  // only a verb that moves the card counts.
  const again = sentencesOf(ability0).find((s) => PLACE_OTHER.test(s));
  if (again) return { refused: `a card placed this way can't be played by hand yet: "${again}"` };

  // The modifier itself, read as a one-shot one: the text with the
  // placement and the card in play taken out.
  const windowText = read.map((r) => `${r.icons}${r.window}`.trim()).join("\n");
  const oneShot = handCardDef({ ...card, text: windowText });
  if ("refused" in oneShot) return oneShot;
  const iconLines = read.filter((r) => r.icons !== "");
  const cardPlaced = read.some((r) => r.icons === "" && r.places);
  const modes = oneShot.def.modes.map((m, i) => {
    const places = cardPlaced || (iconLines[i]?.places ?? false);
    return places ? m : { ...m, oneShot: true as const };
  });
  if (iconLines.length > 0 && modes.length !== iconLines.length) {
    return { refused: "its lines can't be matched to the ways it is played" };
  }
  // A modifier played in the polling step has no action to resolve in,
  // and the built attach needs one.
  const polled = (t: HandTiming[] | undefined): boolean => (t ?? []).some((x) => POLLING_TAGS.has(x));
  if (modes.some((m) => !m.oneShot && (polled(m.timing) || polled(oneShot.def.timing)))) {
    return { refused: "a card played in a referendum that stays in play can't be played by hand yet" };
  }
  // A strike is handed to the built strike from the hand window, which
  // carries no attachment.
  const strikes = modes.find((m) => !m.oneShot && m.combat?.strike);
  if (strikes) {
    const line = iconLines.length > 0 ? iconLines[modes.indexOf(strikes)] : read.find((r) => r.places);
    return { refused: `a strike that puts its card in play can't be played by hand yet${line ? `: "${line.window}"` : ""}` };
  }

  const ex = readExclusive(ability0, card.name);
  if ("refused" in ex) return ex;
  // `afterResolutionAttach` obeys the built `exclusiveKey`, which the
  // modifier's enumerator reads off its tags: its own name only.
  if (ex.exclusive !== undefined && ex.exclusive !== card.name) {
    return { refused: `a limit no built rule enforces on ${what} in play` };
  }
  const ability = ex.ability;
  for (const [re, why, where] of MASTER_REFUSED) {
    if (where === "seat") continue;
    const hit = re.exec(ability);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  for (const s of sentencesOf(ability)) {
    const each = EACH_GETS.exec(s);
    if (each && !/\byou control\b/i.test(each[1]!)) {
      return { refused: `an effect on minions its player doesn't control can't be played by hand yet: "${s}"` };
    }
  }
  const scanned = scanAbility(card, ability, false, true);
  if ("refused" in scanned) return scanned;
  const { action } = scanned;
  return {
    def: {
      ...oneShot.def,
      modes,
      ...(ability !== "" ? { ability } : {}),
      ...(action ? { action } : {}),
      ...(ex.exclusive !== undefined ? { exclusive: ex.exclusive } : {}),
      staysInPlay: { tags: [], onActor: true },
      ...scanned.extra,
      text: card.text,
    },
  };
}

/** §12.5 path 3b: an action line that plays a card from the hand onto the
 *  acting vampire, and the built `playFromHand` it becomes. A Discipline
 *  line of this shape is in `MODE_LINES` (path 3c). */
const FETCH_LINES: ReadonlyArray<[string, NonNullable<HandCardDef["modes"][number]["fetch"]>]> = [
  [
    "This vampire equips or employs an equipment or retainer from your hand. The cost of that card is reduced by 1 pool or by up to 2 blood.",
    { types: ["equipment", "retainer"], costCut: { pool: 1, blood: 2 } },
  ],
];

/** §12.5 path 3c: a Discipline line whose whole effect is a built play
 *  from a pile: `fetch` from the hand, chosen at announcement, or `search`,
 *  asked at resolution (p. 48) by the built `searchEquip`. Exact wording
 *  only, on an action; taken out before the loosening and `NO_TOOL` scans. */
const MODE_LINES: ReadonlyMap<string, Pick<HandCardDef["modes"][number], "fetch" | "search" | "revive">> = new Map([
  // §12.10.4 build 2: a minion card moved from an ash heap into play.
  ["[nec] Move a vampire from your ash heap to your uncontrolled region.", { revive: { from: "ownVampire", region: "uncontrolled", blood: 0 } }],
  ["[NEC] Move a vampire from your ash heap to your ready region with 1 blood.", { revive: { from: "ownVampire", region: "ready", blood: 1 } }],
  [
    "[nec] Choose a minion that was controlled by another Methuselah who has been burned since your last turn. Move the chosen minion from their owner's ash heap to your ready region with 1 blood or life, and lock them.",
    { revive: { from: "burnedFromOthersControl", region: "ready", blood: 1, lock: true } },
  ],
  ["[NEC] As above, but do not lock the chosen minion.", { revive: { from: "burnedFromOthersControl", region: "ready", blood: 1 } }],
  // §12.10.4 build 1: equipment moved from an ash heap. Kiss of Lachesis
  // reaches any ash heap, undirected even from another Methuselah's [LSJ
  // 20010627]; Grasp the Ghostly another Methuselah's, with its pathos.
  [
    "[TEM] Move a non-unique equipment card from an ash heap to this vampire. If the equipment card is moved from your ash heap, pay half the cost rounded down; otherwise, pay no cost.",
    { fetch: { types: ["equipment"], nonUniqueOnly: true, ashHeap: { seats: "any", cost: "halfOwnFreeOthers" } } },
  ],
  [
    "[nec] Move a non-unique non-location equipment card from another Methuselah's ash heap to this minion and put 3 pathos counters on that equipment. During your unlock phase, burn 1 pathos counter from that equipment. Remove the equipment from the game if it has no pathos counters.",
    {
      fetch: {
        types: ["equipment"],
        nonUniqueOnly: true,
        nonLocationOnly: true,
        ashHeap: { seats: "others", cost: "free", counters: 3, upkeep: true },
      },
    },
  ],
  [
    "[NEC] As above, but the equipment can be unique.",
    { fetch: { types: ["equipment"], nonLocationOnly: true, ashHeap: { seats: "others", cost: "free", counters: 3, upkeep: true } } },
  ],
  [
    "[PRE] Search your library for an ally. This vampire recruits that ally (requirements and cost apply as normal). Shuffle afterward.",
    { search: { types: ["ally"] } },
  ],
  [
    "[tha] Equip with an equipment card from your hand and reduce its cost by 1 pool or 1 blood (requirements apply as normal).",
    { fetch: { types: ["equipment"], costCut: { pool: 1, blood: 1 } } },
  ],
  [
    "[vis] Search your library (shuffle afterward) and/or hand for a gargoyle creature retainer and employ it (requirements and cost apply as normal).",
    { search: { types: ["retainer"], tags: ["gargoyle"], alsoHand: true } },
  ],
  [
    "[VIS] As [vis] above, but reduce its cost by 1 blood or pool.",
    { search: { types: ["retainer"], tags: ["gargoyle"], alsoHand: true, costCut: { pool: 1, blood: 1 } } },
  ],
  // §12.10.2 question 11: [myt]'s search to hand, with a haven on the
  // vampire as the other answer. "A location or equipment that is a
  // location while in play" is the `location` tag on either type.
  [
    "[MYT] As [myt] above, and if the location or equipment is a haven, you may put it on this vampire instead (requirements and cost, if any, must be met and paid as normal).",
    { search: { types: ["master", "equipment"], tags: ["location"], toHand: { intoPlayTags: ["haven"] } } },
  ],
]);

/** A counter a card gives a Methuselah: "each chosen Methuselah gets a
 *  target counter". Group 1 the counter's name. */
const SEAT_COUNTER = /\bgets? an? ([a-z]+) counter\b/gi;
/** A Methuselah's clause in their own unlock phase (§13.2). Only the
 *  unlock phase: the others keep `NO_TOOL`'s reason. */
const OWN_UNLOCK =
  /\b(?:a|each|any|every|another|that) Methuselah\b.*\b(?:his or her|their) unlock phase\b|^During (?:his or her|their) unlock phase, (?:a|each|any|every|another|that) Methuselah\b/i;
const EACH_UNLOCK = /^During each Methuselah's unlock phase, that Methuselah\b/i;
const CAP_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

interface SeatPhaseRead {
  phase?: HandSeatPhase;
  counter?: { name: string; cap?: number };
  refused?: string;
}

/**
 * A clause in the named Methuselah's own unlock phase (§13.2): read only
 * where there is one such sentence and it is one the window carries,
 * either a Methuselah who holds this card's counter ("a Methuselah with a
 * target counter chooses …") or each Methuselah while the card is in play.
 * Anything else reads as nothing, so `NO_TOOL` keeps today's reason. A cap
 * on the counter the reader can't read is refused, with the sentence.
 */
export function readSeatPhase(text: string): SeatPhaseRead {
  const sentences = text.split(/(?<=\.)\s+|\n/).map((s) => s.trim()).filter((s) => s !== "");
  const own = sentences.filter((s) => OWN_UNLOCK.test(s));
  const each = sentences.filter((s) => EACH_UNLOCK.test(s));
  if (own.length + each.length !== 1) return {};
  const clause = (own[0] ?? each[0])!;
  const dr = readDamage(clause, { byMinionOk: false });
  if (dr.refused !== undefined) return { refused: dr.refused };
  const phase = (whose: HandSeatPhase["whose"]): HandSeatPhase => ({
    whose,
    clause,
    ...(dr.damage ? { damage: dr.damage } : {}),
  });
  if (each.length === 1) return { phase: phase("each") };
  const names = new Set([...text.matchAll(SEAT_COUNTER)].map((m) => m[1]!.toLowerCase()));
  if (names.size !== 1) return {};
  const name = [...names][0]!;
  if (!new RegExp(`\\b${name} counter`, "i").test(clause)) return {};
  // "May never have more than two threat counters" (Sabbat Threat); "who
  // do not have a target counter" (Deploy the Hand) is one at most.
  let cap: number | undefined;
  for (const s of sentences) {
    if (!new RegExp(`\\b${name} counters?\\b`, "i").test(s) || !/\bmore than\b/i.test(s)) continue;
    const m = new RegExp(`\\bnever have more than (\\w+) ${name} counters\\b`, "i").exec(s);
    const n = m ? (CAP_WORDS[m[1]!.toLowerCase()] ?? Number(m[1])) : NaN;
    if (!Number.isInteger(n) || n < 1) return { refused: `a cap on a Methuselah's counters the reader can't read: "${s}"` };
    cap = cap === undefined ? n : Math.min(cap, n);
  }
  if (new RegExp(`\\bwho do not have an? ${name} counter\\b`, "i").test(text)) cap = Math.min(cap ?? 1, 1);
  return { phase: phase("counter"), counter: { name, ...(cap !== undefined ? { cap } : {}) } };
}

/**
 * Effects of built cards that no hand tool applies, beside `LOOSENING` and
 * `NO_TOOL`. The readers refuse these cards for another reason first, a
 * timing or a requirement, so neither list had to name them. Not added to
 * `NO_TOOL`, whose reasons the refused cards show.
 */
const BUILT_NO_TOOL: readonly RegExp[] = [
  /\bwakes?\b|\babstains\b/i,
  /\btarget of the bleed\b|\bis now bleeding\b|\bignore the excess\b/i,
  /\b(?:inflicts?|takes?|deals?) (?:only )?(?:\d+|X|an?|one|two|three)R? (?:points? of )?(?:[\w-]+ )*damage\b/i,
  /\bunlock as normal\b|\bcannot unlock\b/i,
  /\b(?:cannot|may not) (?:attempt to )?block\b|\bcannot be blocked\b|\bmay attempt to block in addition\b/i,
  /\bmust burn\b[^.]*\bto attempt to block\b|\bNo blood hunt\b/i,
  /\bresulting combat\b|\bnew combat\b|\bcannot strike\b|\bhand strikes are\b|\bstrength this action\b|^As above, with an optional press\b/i,
  /\b(?:in|during|of) that combat\b|\bcombatant\b|\bends? combat\b|\bchosen vampires enter combat\b|\bconsidered the acting minion\b/i,
  /\bcancel (?:the|a) (?:block|referendum|frenzy)\b|\bcannot perform (?:the|that) same\b/i,
  /\bpasses automatically\b|\breferendum fails\b|\bvotes and ballots\b|\bwhen the results\b/i,
  /\bif (?:they|this \w+) (?:did|do|does) not block\b/i,
  /\bat the end of the (?:turn|action)\b|\b(?:after|before) action resolution\b|\bAfter resolution\b/i,
  /\bcan burn (?:\d+|a|this) (?:blood|card)[^.]*\bto (?:get|unlock)\b/i,
  /\bblock with \+\d+ intercept\b|\bnot lock for\b|\bprey may take the Edge\b/i,
  /\bbecomes? Red List\b|\bleaves torpor\b/i,
  // Undoing a block from inside its combat (Horrific Countenance, Clan
  // Loyalty).
  /\baction is not blocked\b|\baction continues as normal\b/i,
];

/** Taken out of a sentence before `handCantDo` scans it, beside
 *  `NOT_LOOSENING`: a search filter, not a Discipline grant. */
const SEARCH_FILTER = /\bwith up to one level of \w+/gi;

/** Sentences the engine keeps for a built card played by hand, so its player
 *  has nothing to do for them (docs/hand-play-built-cards-design.md §2): its
 *  timing, requirements, limits, replacement, stealth as an action, the
 *  price another player can pay to cancel it, and a rush with its maneuver
 *  and press, which the action itself is. */
const ENGINE_KEEPS =
  /^(?:Ⓓ\s*)?(?:Enter combat with [^.;]*\.|(?:As above, and )?this [\w ]+ gets 1 optional (?:maneuver|press)(?:, only usable to continue combat,)? during that combat\.|Requires\b|Do not replace\b|Only one\b|\+\d+ stealth (?:hunt )?action\.|This is a \+\d+ stealth action\.|Unique\.|Trifle\.|Master\b|Title\.|Frenzy\b|Boon\.|A (?:vampire|minion) can play only one\b|A vampire cannot play both\b|Each Methuselah may play only one\b|[^.]*\bto cancel this card as it is played\b|As above, but canceling\b)/i;

/** One printed line of a card, or its text outside any line (`at` is ""),
 *  with the sentences on it that no hand tool can apply. */
export interface HandCantDo {
  /** The line's icons, such as "[dom]" or "[ANI][AUS]". */
  at: string;
  text: string;
}

/** Sentences on a combat line that the engine keeps for a built card played
 *  by hand: its timing, limits, replacement, and keywords. A sentence that
 *  goes on to do something ("Only usable …, this vampire burns") isn't one. */
const COMBAT_KEEPS =
  /^(?:(?:Only usable|Usable|Not usable|Play|Do not replace|Requires)\b[^.]*\.|(?:Grapple|Frenzy|Aim|Ammo)\.|A (?:vampire|minion) (?:can|may) (?:play|use) only\b[^.]*\.|No more than (?:one|1) ammo card can be used\b[^.]*\.|(?:They|The opposing minion) (?:can|may) discard (?:a|two) combat cards?(?: \[COMBAT\])? to cancel this card(?: as it is played)?\.)$/;

/** Sentences of built combat cards that the tools do in full, in words that
 *  the readers don't take. What the tools leave to the player stays with
 *  them, as for an unbuilt card: the X they burn, or the way an optional
 *  maneuver may go. */
const COMBAT_DOES: readonly RegExp[] = [
  /^(?:Additional strike|\d+ additional strikes)(?: \(limited\)| that does not count against the limit)?\.$/,
  /^Burn X blood to get X additional strikes \(limited\)\.$/,
  /^Strike(?:: ranged;|, ranged:) steal \d+ blood(?: or life \(becoming blood\))?(?:, with 1 optional maneuver)?\.$/,
  /^Strike: ranged\.$/,
  /^Steal \d+ blood\.$/,
  /^Strike: hand strike \(at strength damage\) with first strike\.$/,
  /^Strike: \d+R damage; only usable at long range\.$/,
  /^Strike: this vampire burns 1 blood to end combat\.$/,
  /^(?:Press, or )?maneuver,? with (?:an|1) optional press\.$/i,
  /^Press, or prevent 1 damage with 1 optional press\.$/,
  /^Prevent (?:four|X\+1) (?:non-aggravated )?damage(?: from the opposing minion's strike)?\.$/,
  /^Prevent all aggravated damage from the opposing minion's strike\.$/,
  /^Prevent all damage to that minion from the opposing minion's strike\.$/,
  /^This vampire has \+1 strength for the remainder of combat\.$/,
  /^This vampire gets a strength of \d+ this combat\.$/,
  /^This vampire gets an additional strike \(limited\) with \+1 strength during this round of combat\.$/,
  /^This round, this vampire gets 1 optional maneuver, only usable to get to close range\.$/,
  // The cancel tool, with the blood tool for its price.
  /^(?:Alternatively, )?(?:Maneuver or press or )?(?:burn 1 blood to )?cancel (?:an?|the opposing minion's) [^.]*\bas it is played\b[^.]*\.$/i,
];

/** What an "As above" sentence can add that the tools do, beside
 *  `AS_ABOVE_TAIL`. */
const COMBAT_ADDS =
  /^,? (?:but with \+\d+ strength|but for the remainder of combat|and this hand strike is at \+\d+ damage|and this vampire gets \+\d+ strength this combat|and prevent 1 damage|with 1 optional maneuver, only usable to get to close range|with an optional press this round)\.$/;

/**
 * A sentence on a combat line of a built card that the combat tools can't do
 * in full. The other way round from the scan of a non-combat line: a combat
 * tool does an exact thing, so a sentence is named unless it's one that the
 * tools do.
 */
function combatCantDo(sentence: string): boolean {
  if (COMBAT_TIMING.has(sentence) || COMBAT_LIMIT.test(sentence) || COMBAT_KEEPS.test(sentence)) return false;
  let s = sentence;
  const above = AS_ABOVE.exec(s);
  if (above?.index === 0) {
    s = s.slice(above[0].length);
    if (COMBAT_ADDS.test(s)) return false;
    for (let t = AS_ABOVE_TAIL.exec(s); t; t = AS_ABOVE_TAIL.exec(s)) s = s.slice(t[0].length);
    if (/^[\s.,]*$/.test(s)) return false;
  }
  return !(
    readStrike(s) ||
    SHAPES.some(([re]) => re.test(s)) ||
    COMBAT_DOES.some((re) => re.test(s)) ||
    UNBLOCKED_CLAUSE.test(s) ||
    AFTER_COMBAT_BURN.test(s)
  );
}

/** A line of a card with the Combat type that isn't played in a combat: it
 *  names its other type, or it's an action. */
const OTHER_TYPE_LINE = /^\s*(?:\[(?:ACTION MODIFIER|REACTION|ACTION)\]|Ⓓ|(?:This is a )?\+\d+ stealth\b)/;

/**
 * The text of a built card that the hand tools can't do, for its window to
 * name when the card is played by hand (docs/hand-play-built-cards-design.md
 * §12 question 1). Only names text: it refuses nothing. A line that says "As
 * above" repeats what the line before it can't do. `read`: the readers
 * accept the card, so the only text without a tool is what the engine
 * applies for an unbuilt card, and doesn't for this one: a bar on a chosen
 * vampire, or a card put into play. A clause in a Methuselah's own unlock
 * phase runs from the counter, so it isn't named. `combat`: the card is a
 * combat card, or one of its types is, and `combatCantDo` reads its lines.
 */
export function handCantDo(text: string, read: boolean, combat = false): HandCantDo[] {
  const out: HandCantDo[] = [];
  let above: string[] = [];
  const clause = read ? readSeatPhase(text).phase?.clause : undefined;
  for (const line of (clause ? text.replace(clause, " ") : text).split("\n")) {
    const icons = /^(?:\[[a-zA-Z]{3}\]\s*(?:or\s+)?)+/.exec(line)?.[0] ?? "";
    // "[REFLEX]": the cancel tool does all of it.
    if (/^\s*\[REFLEX\]/.test(line.slice(icons.length))) continue;
    const inCombat = combat && !OTHER_TYPE_LINE.test(line.slice(icons.length));
    const printed = line.slice(icons.length).replace(/^\s*(?:\[[A-Z ]+\]\s*)+/, "");
    const body = inCombat ? printed : printed.replace(SPOT_BAR, " ").replace(TIMING_SENTENCE, " ");
    const found = sentencesOf(body).filter((s) => {
      if (inCombat) return combatCantDo(s);
      if (ENGINE_KEEPS.test(s)) return false;
      // `NOT_LOOSENING` takes out a whole sentence, so `NO_TOOL` reads it
      // first ("burn 1 of your corruption counters … to have their block
      // attempt fail, and they cannot attempt to block this action again").
      const effect = s.replace(SEARCH_FILTER, " ");
      if (NO_TOOL.some(([re]) => re.test(effect))) return true;
      let scan = s;
      for (const re of NOT_LOOSENING) scan = scan.replace(re, " ");
      return LOOSENING.some(([re]) => re.test(scan)) || (!read && BUILT_NO_TOOL.some((re) => re.test(scan)));
    });
    const repeats = /^\s*As\b[^.]*\babove\b/i.test(body);
    const here = [...new Set([...(repeats ? above : []), ...found])];
    if (icons !== "") above = here;
    if (here.length > 0) out.push({ at: icons.replace(/\s+/g, ""), text: here.join(" ") });
  }
  return out;
}

/**
 * A library card read for an Any card table. A clause in a Methuselah's
 * own unlock phase (§13.2) is read first and taken out of the text, so the
 * rest of the card is read as before and the clause's damage is dealt only
 * in its own window, never in the card's.
 */
export function handCardDef(card: CatalogCard): HandVerdict {
  const sp = card.kind === "library" ? readSeatPhase(card.text) : {};
  if (sp.refused !== undefined) return { refused: sp.refused };
  if (!sp.phase) return readHandCard(card);
  const v = readHandCard({ ...card, text: card.text.replace(sp.phase.clause, " ") });
  if (!("def" in v)) return v;
  // "Each Methuselah's" phase only while the card is in play to say so.
  if (sp.phase.whose === "each" && !v.def.staysInPlay) return readHandCard(card);
  return {
    def: { ...v.def, text: card.text, seatPhase: sp.phase, ...(sp.counter ? { seatCounter: sp.counter } : {}) },
  };
}

function readHandCard(card: CatalogCard): HandVerdict {
  if (card.kind !== "library") {
    return { refused: "a vampire is read by handVampireDef" };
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
  // A sect the engine has no value for could never be told apart from one
  // nobody meets. Laibon joined `Sect` in 0.12.47 (§9.7 group 2).
  if (card.requiresSects.some((s) => !SECT_CODES.has(s))) {
    return { refused: `its requirement can't be checked yet: ${card.requiresSects.join(" or ")}` };
  }
  if (card.disciplines.some((d) => VIRTUE_CODES.includes(d)) || card.convictionCost !== null) {
    return { refused: "imbued cards are out of scope" };
  }
  const text = card.text;
  // Equipment and retainers stay in play by their type (step 6), so the
  // "stays in play" refusals below are not theirs.
  const permanent = types.length === 1 && (types[0] === "Equipment" || types[0] === "Retainer" || types[0] === "Ally");
  if (/out-of-turn/i.test(text)) return { refused: "out-of-turn masters can't be played by hand" };
  // "Master: unique location.", "Unique location.", "Master. Trophy." and
  // the like stay in play; only a plain master or a trifle is one-shot.
  // Step 6 (0.12.57): an event has its own header, and no requirement
  // the requirement reader below knows.
  if (types.length === 1 && types[0] === "Event") return readEvent(card);
  // Step 6 (0.12.56): such a master is read by `readMaster` below.
  let masterKinds: string[] | null = null;
  if (types.includes("Master")) {
    const header = MASTER_HEADER.exec(text.split("\n")[0] ?? "")?.[0] ?? "";
    const kinds = header
      .toLowerCase()
      .split(/[ :.]+/)
      .filter((w) => w !== "" && !ONE_SHOT_MASTER_WORDS.has(w));
    if (kinds.length > 0 || STAYS_IN_PLAY.some((re) => re.test(text))) {
      // "Master: trifle." stays one-shot; a trifle that stays in play is
      // still a trifle (p. 17), which the master spec reads off the text.
      masterKinds = kinds;
    }
  }
  // §12.10.4 (question 14): Blind Spot's pair, in this exact shape on a
  // one-shot master, is the `spotBar` tool. The card is read again without
  // the sentences, so every other check still applies to the rest.
  const spot = SPOT_BAR.exec(text);
  if (spot && types.length === 1 && types[0] === "Master" && masterKinds === null) {
    const rest = handCardDef({ ...card, text: text.replace(spot[0], "").trim() });
    return "refused" in rest ? rest : { def: { ...rest.def, spotBar: true, text } };
  }
  // §12.10.4 build 2: Blessed Resilience's move, in this exact shape on a
  // one-shot master, is the built `moveFromAshHeap`, read the same way.
  if (text.includes(BLESSED_MOVE) && types.length === 1 && types[0] === "Master" && masterKinds === null) {
    const rest = handCardDef({ ...card, text: text.replace(BLESSED_MOVE, "").trim() });
    if ("refused" in rest) return rest;
    const revive: AshRevive = { from: "ownBurnedFromPlay", region: "ready", blood: 0, superior: ["for", "nec"] };
    return { def: { ...rest.def, modes: rest.def.modes.map((m) => ({ ...m, revive: { ...revive } })), text } };
  }
  // Step 6 (0.12.58): an action card that puts itself in play is read by
  // `readSelfPlacing` below, and a political action (0.12.61) by
  // `readPoliticalPlacing`; every other type still waits.
  const selfPlacing = !permanent && masterKinds === null && STAYS_IN_PLAY.some((re) => re.test(text));
  // An action modifier (0.12.64) or a reaction (0.12.65) by
  // `readModifierPlacing`, which reads the card itself through this
  // function, the placement taken out.
  if (selfPlacing && types.length === 1 && (types[0] === "Action Modifier" || types[0] === "Reaction" || types[0] === "Combat")) {
    return readModifierPlacing(card, types[0]);
  }
  const political = types.length === 1 && types[0] === "Political Action";
  // The kholo titles' sentence (0.12.67): "Whenever this vampire is not a
  // ready Laibon X …, move this card to (one of) the oldest ready untitled
  // Laibon X (if any)". The engine moves a built kholo by itself (Bundle K,
  // wave K7), but no hand tool does that for a card played by hand
  // (docs/hand-play-design.md §9.8, 0.12.67).
  if (selfPlacing) {
    const moves = text
      .split("\n")
      .flatMap((l) => sentencesOf(l))
      .find((s) => /\bWhenever\b[^.]*\bmove this card to\b/i.test(s));
    if (moves) return { refused: `a card that moves itself to another vampire has no built rule yet: "${moves}"` };
  }
  if (selfPlacing && !(types.length === 1 && types[0] === "Action") && !political) {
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
  const titledSects = new Set<string>();
  let requiresUntitled = false;
  const requiresNotSects = new Set<string>();
  let requiresVampire = false;
  let requiresNonSterile = false;
  let requiresCapacity: number | undefined;
  let requiresMaxCapacity: number | undefined;
  let requiresBlackHand = false;
  let requiresTag: HandCardDef["requiresTag"];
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
    // "Requires a ready Seraph", "Requires an infernal vampire": the trait
    // tag on the vampire's crypt entry (§9.7 group 3). One tag a card: the
    // engine's tag list is "any of", so two would be read as either.
    for (const [re, tag] of TRAIT_REQUIREMENTS) {
      if (!re.test(sentence)) continue;
      if (requiresTag !== undefined || requiresBlackHand) {
        return { refused: `its requirement can't be checked yet: "${s[0]}"` };
      }
      requiresTag = tag;
      requiresVampire = true;
      sentence = sentence.replace(re, " ");
    }
    const words = sentence.toLowerCase().replace(/[,.]/g, " ").split(/\s+/).filter((w) => w !== "");
    // §13.12: "non-titled" and "non-<sect>" are each a bar every vampire
    // is asked. Inside an "or" ("a Laibon or non-titled vampire", Mozambique
    // Allure) either half would do, which the requirement list can't say.
    const nots = words.filter((w) => w === "non-titled" || NOT_SECT.has(w));
    if (nots.length > 0 && words.includes("or")) {
      return { refused: `its requirement can't be checked yet: "${s[0]}"` };
    }
    for (const w of nots) {
      if (w === "non-titled") requiresUntitled = true;
      else requiresNotSects.add(NOT_SECT.get(w)!);
    }
    const unknown = words.filter((w) => !REQUIREMENT_WORDS.has(w) && !clanWords.has(w) && !nots.includes(w));
    if (unknown.length > 0) {
      return { refused: `its requirement can't be checked yet: "${s[0]}"` };
    }
    for (const w of words) {
      const title = TITLE_WORDS[w];
      if (title) requiresTitles.add(title);
    }
    if (/inner circle/i.test(s[0])) requiresTitles.add("innerCircle");
    if (words.includes("titled")) {
      requiresTitled = true;
      // "Requires a titled Sabbat vampire" (Cold War): the catalogue doesn't
      // parse a sect out of this one, so it's read here.
      if (!words.includes("or")) for (const [w, sect] of SECT_BY_WORD) if (words.includes(w)) titledSects.add(sect);
    }
    if (words.includes("vampire") || cap) requiresVampire = true;
    if (words.includes("non-sterile")) {
      requiresNonSterile = true;
      requiresVampire = true;
    }
  }
  const requiresSects = [...new Set([...card.requiresSects, ...titledSects])];
  // §13.12's two bars, spread into every def below.
  const notReqs: Pick<HandCardDef, "requiresUntitled" | "requiresNotSects"> = {
    ...(requiresUntitled ? { requiresUntitled: true as const } : {}),
    ...(requiresNotSects.size > 0 ? { requiresNotSects: [...requiresNotSects] } : {}),
  };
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
      requiresUntitled ||
      requiresNotSects.size > 0 ||
      requiresNonSterile ||
      requiresBlackHand ||
      requiresTag !== undefined ||
      (requiresVampire && !asked)
    ) {
      return { refused: "its requirement can't be checked on a master yet" };
    }
  }

  // Step 6: an equipment card or a retainer, or a master that stays in
  // play, read by its own reader with the requirements read above.
  if (permanent || masterKinds !== null || selfPlacing) {
    const read = permanent
      ? readPermanent
      : selfPlacing
        ? political
          ? readPoliticalPlacing
          : readSelfPlacing
        : (c: CatalogCard, r: HandRequirements) => readMaster(c, r, masterKinds!);
    return read(card, {
      requiresClans: [...card.requiresClans],
      requiresSects,
      requiresTitles: [...requiresTitles],
      requiresTitled,
      ...notReqs,
      ...(requiresVampire ? { requiresVampire } : {}),
      ...(requiresNonSterile ? { requiresNonSterile } : {}),
      ...(requiresCapacity !== undefined ? { requiresCapacity } : {}),
      ...(requiresMaxCapacity !== undefined ? { requiresMaxCapacity } : {}),
      ...(requiresBlackHand ? { requiresBlackHand } : {}),
      ...(requiresTag ? { requiresTag } : {}),
    });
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
  // A Combat card (step 4, 0.12.37): its own reader, an allow-list of the
  // shapes and timings the combat tools and the built rules can play.
  if (types.length === 1 && types[0] === "Combat") {
    const read = readCombatCard(card.name, text, card.disciplines.length > 0);
    if ("refused" in read) return read;
    return {
      def: {
        name: card.name,
        types: [...types],
        poolCost: card.poolCost ?? 0,
        bloodCost: card.bloodCost ?? 0,
        modes: read.modes,
        ...(read.timing.length > 0 ? { timing: read.timing } : {}),
        requiresClans: [...card.requiresClans],
        requiresSects,
        requiresTitles: [...requiresTitles],
        requiresTitled,
        ...notReqs,
        ...(requiresVampire ? { requiresVampire } : {}),
        ...(requiresNonSterile ? { requiresNonSterile } : {}),
        ...(requiresCapacity !== undefined ? { requiresCapacity } : {}),
        ...(requiresMaxCapacity !== undefined ? { requiresMaxCapacity } : {}),
        ...(requiresBlackHand ? { requiresBlackHand } : {}),
        ...(requiresTag ? { requiresTag } : {}),
        ...(read.combatLimit ? { combatLimit: read.combatLimit } : {}),
        ...(read.keywords.length > 0 ? { keywords: read.keywords } : {}),
        text,
        ...(card.image ? { image: card.image } : {}),
      },
    };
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
  /** Each mode's effect, with what it repeats: what `readAim` reads. */
  const aimTexts = new Map<HandCardDef["modes"][number], string>();
  const looseningText: string[] = [];
  /** Lines (by index in `modes`) whose "but usable by a ready locked
   *  vampire" drops the card's "unlocked" (§9.6 pattern G). */
  const lockedOkModes = new Set<number>();
  /** The rush clauses `readRush` read, taken out before `NO_TOOL`. */
  const rushSpans: string[] = [];
  // Damage outside a strike (§12.2): "this minion inflicts" only where the
  // window knows the minion that played the card; none on a combat card.
  // A refusal waits until `NO_TOOL` has run, so its reasons come first.
  const damageOpts = {
    byMinionOk: types.every((ty) => ty === "Action" || ty === "Action Modifier" || ty === "Reaction"),
    inCombat: types.includes("Combat"),
  };
  let damageRefused: string | undefined;
  // "Does not unlock as normal during their next unlock phase" (§12.6): the
  // `skipUnlock` tool in the line's window. A combat card's window doesn't
  // carry it, so there it keeps the 0.12.56 refusal. A refusal waits until
  // `NO_TOOL` has run, as damage's does.
  const unlockOpts = { oneShotOk: !types.includes("Combat") };
  let unlockRefused: string | undefined;
  /** The lines that aren't a mode, read for damage every mode deals. */
  const cardLines: string[] = [];
  // §12.5 path 3b: a line whose whole effect is the built `playFromHand`,
  // on an action with no Discipline line. Exact wording only; it is taken
  // out before the loosening and `NO_TOOL` scans see "reduced" or "equips".
  const fetchLine =
    types.length === 1 && types[0] === "Action"
      ? FETCH_LINES.find(([line]) => text.split("\n").includes(line))
      : undefined;
  /** The §12.5 path 3c lines read as built modes. */
  const modeLineSpans: string[] = [];
  for (const line of text.split("\n")) {
    if (fetchLine && line === fetchLine[0]) continue;
    const m = ICONS.exec(line);
    if (!m) {
      looseningText.push(line.replace(TIMING_SENTENCE, " "));
      cardLines.push(line.replace(TIMING_SENTENCE, " "));
      continue;
    }
    const codes = [...m[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!);
    const superior = codes.every((c) => c === c.toUpperCase());
    const basic = codes.every((c) => c === c.toLowerCase());
    if (!superior && !basic) return { refused: "a mode that mixes basic and superior can't be read" };
    if (/Requires /.test(line)) return { refused: "a requirement on one mode can't be checked yet" };
    const built = types.length === 1 && types[0] === "Action" ? MODE_LINES.get(line) : undefined;
    if (built) {
      modeLineSpans.push(line);
      looseningText.push("");
      // "As [myt] above" keeps that line's stealth (Goblinism's +1); a line
      // that repeats nothing has the card's.
      const named = AS_ABOVE.exec(line.slice(m[0].length));
      const codesAbove = named ? [...named[1]!.matchAll(/\[([a-zA-Z]{3})\]/g)].map((x) => x[1]!.toLowerCase()).sort() : [];
      // A bare "As above" (Grasp the Ghostly [NEC]) is the line before it.
      const above = !named
        ? undefined
        : codesAbove.length === 0
          ? modes[modes.length - 1]
          : [...modes].reverse().find((p) => [...p.disciplines].sort().join() === codesAbove.join());
      if (named && !above) return { refused: "a mode that repeats another line can't be read" };
      const lineStealth = above ? (above.stealth ?? 0) : (cardStealth ?? 0);
      modes.push({
        level: superior ? "superior" : "basic",
        disciplines: codes.map((c) => c.toLowerCase()),
        directed: false,
        bleed: false,
        ...(lineStealth > 0 ? { stealth: lineStealth } : {}),
        ...(built.fetch ? { fetch: { ...built.fetch, types: [...built.fetch.types] } } : {}),
        ...(built.revive ? { revive: { ...built.revive } } : {}),
        ...(built.search
          ? {
              search: {
                ...built.search,
                types: [...built.search.types],
                ...(built.search.tags ? { tags: [...built.search.tags] } : {}),
                ...(built.search.toHand ? { toHand: { intoPlayTags: [...built.search.toHand.intoPlayTags] } } : {}),
              },
            }
          : {}),
      });
      continue;
    }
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
    // "As above, but usable if a minion is attempting to block" (Nightshades,
    // Day Operation superior): the repeated line's as-announced window,
    // widened to a block attempt (§9.6 pattern C).
    const orBlock = /\bbut usable if a minion (?:is attempting|attempts) to block\./i.exec(body);
    if (orBlock) {
      if (!repeats?.timing?.includes("asAnnounced")) return { refused: `its timing can't be read yet: "${orBlock[0]}"` };
      body = body.replace(orBlock[0], " ");
      timingSentences.push(orBlock[0]);
    }
    // "As above, but usable by a ready locked vampire" (Empowering the
    // Puppet King superior): the card's "ready unlocked vampire other than
    // the acting minion", with the unlocked dropped for this line (§9.6
    // pattern G). Moved onto each line after the loop.
    const lockedOk = /\bbut usable by a ready locked vampire\./i.exec(body);
    if (lockedOk) {
      if (!repeats || !cardTiming.includes("byOtherUnlocked")) {
        return { refused: `its timing can't be read yet: "${lockedOk[0]}"` };
      }
      body = body.replace(lockedOk[0], " ");
      timingSentences.push(lockedOk[0]);
      lockedOkModes.add(modes.length);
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
    const timing = [...(repeats?.timing ?? [])].map((tag): HandTiming =>
      orBlock && tag === "asAnnounced" ? "asAnnouncedOrBlockAttempt" : tag,
    );
    for (const tag of [...t.tags, ...(ap.tag ? [ap.tag] : [])]) if (!timing.includes(tag)) timing.push(tag);
    // Restrictions on an opponent a block bar enforces (owner answer 5).
    const restrictions = [...(repeats?.restrictions ?? [])];
    for (const [re, r] of ENFORCED_RESTRICTIONS) {
      if (!re.test(body)) continue;
      if (!restrictions.includes(r)) restrictions.push(r);
      body = body.replace(re, " ");
    }
    // "Ⓓ Enter combat with …": the built rush (step 4, owner answer 4).
    let rush: HandRush | undefined;
    if (types.length === 1 && types[0] === "Action") {
      const r = readRush(body, repeats?.rush);
      if (r && "refused" in r) return { refused: r.refused };
      if (r) {
        rush = r.rush;
        rushSpans.push(...r.spans);
      }
    }
    looseningText.push(rush ? "" : body);
    // The line's damage, and what it repeats ("As above, and inflict 1
    // damage on that minion" adds to a line that dealt none).
    const lineDamage = mergeDamage(readDamage(rush ? "" : body, damageOpts), repeats?.damage);
    if (lineDamage.refused !== undefined) damageRefused ??= lineDamage.refused;
    const lineUnlock = readUnlock(rush ? "" : body, unlockOpts);
    if (lineUnlock.refused !== undefined) unlockRefused ??= lineUnlock.refused;
    const skipUnlock = lineUnlock.skipUnlock ?? repeats?.skipUnlock;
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
    const directed = rush !== undefined || body.includes("Ⓓ") || (repeats?.directed ?? false);
    // Whom the line can be aimed at, with what it repeats (§9.9). A bleed's
    // target is the engine's, and so is a rush's.
    const aimText = `${repeats ? (aimTexts.get(repeats) ?? "") : ""} ${body.replace(AS_ABOVE, " ")}`;
    const aim = types.includes("Action") && !bleed && !rush ? readAim(aimText, directed) : undefined;
    modes.push({
      level: superior ? "superior" : "basic",
      disciplines: codes.map((c) => c.toLowerCase()),
      directed,
      ...(aim ? { aim } : {}),
      bleed,
      ...(rush ? { rush } : {}),
      ...(types.includes("Action") && stealth > 0 ? { stealth } : {}),
      ...(timing.length > 0 ? { timing } : {}),
      ...(bleed && bleedAt ? { bleedAt } : {}),
      ...(ownRole ? { role: ownRole } : {}),
      ...(restrictions.length > 0 ? { restrictions } : {}),
      ...(lineDamage.damage ? { damage: lineDamage.damage } : {}),
      ...(skipUnlock ? { skipUnlock: true as const } : {}),
    });
    aimTexts.set(modes.at(-1)!, aimText);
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
      ...(fetchLine ? { fetch: { ...fetchLine[1], types: [...fetchLine[1].types] } } : {}),
    };
    if (/\bor Ⓓ/.test(text) && !one.bleed) {
      // "Unlock a younger Black Hand vampire or Ⓓ burn any Gehenna card":
      // the player picks one of two actions, and only the second prints the
      // Ⓓ (§9.3 item 5). Whom it's aimed at is what differs (§9.9), so it's
      // one way to play, aimed either way.
      modes.push({ ...one, directed: false, aim: "either" });
    } else {
      const directed = text.includes("Ⓓ");
      const aim = types.includes("Action") && !one.bleed && !fetchLine ? readAim(text, directed) : undefined;
      modes.push({ ...one, directed, ...(aim ? { aim } : {}) });
    }
  }
  // A line that drops the card's "unlocked": the card's timing goes onto
  // every line, that line's with `byOther` for `byOtherUnlocked`, since a
  // line can add to the card's tags but not take one away.
  if (lockedOkModes.size > 0) {
    modes.forEach((md, i) => {
      const own = cardTiming.map((tg): HandTiming => (lockedOkModes.has(i) && tg === "byOtherUnlocked" ? "byOther" : tg));
      const timing = [...own, ...(md.timing ?? []).filter((tg) => !own.includes(tg))];
      md.timing = timing;
    });
    cardTiming.length = 0;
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
  // Damage on a line that isn't a mode is dealt by every mode (§12.2).
  const cardDamage = readDamage(cardLines.join("\n"), damageOpts);
  if (cardDamage.refused !== undefined) damageRefused ??= cardDamage.refused;
  else if (cardDamage.damage) {
    for (let i = 0; i < modes.length; i++) {
      const merged = mergeDamage(cardDamage, modes[i]!.damage);
      if (merged.refused !== undefined) {
        damageRefused ??= merged.refused;
        break;
      }
      modes[i] = { ...modes[i]!, ...(merged.damage ? { damage: merged.damage } : {}) };
    }
  }
  // And a one-shot "does not unlock as normal" there (§12.6).
  const cardUnlock = readUnlock(cardLines.join("\n"), unlockOpts);
  if (cardUnlock.refused !== undefined) unlockRefused ??= cardUnlock.refused;
  else if (cardUnlock.skipUnlock) {
    for (let i = 0; i < modes.length; i++) modes[i] = { ...modes[i]!, skipUnlock: true };
  }
  // Loosening clauses, and restrictions on an opponent no bar enforces
  // (owner answer 5): refused, with the sentence.
  let scan = looseningText.join("\n");
  for (const re of NOT_LOOSENING) scan = scan.replace(re, " ");
  for (const s of scan.split(/(?<=\.)\s+|\n/)) {
    const hit = LOOSENING.find(([re]) => re.test(s));
    if (!hit) continue;
    // A card that becomes a minion bars only that minion (§12.10.4).
    const becomes = hit[1] === "restricts" ? BECOMES_MINION.exec(text) : null;
    if (becomes) return { refused: `${BECOMES_MINION_WHY}: "${becomes[0].trim()}"` };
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
  let effects = text.replace(TIMING_SENTENCE, " ");
  for (const s of rushSpans) effects = effects.replace(s, " ");
  if (fetchLine) effects = effects.replace(fetchLine[0], " ");
  for (const s of modeLineSpans) effects = effects.replace(s, " ");
  for (const [re, why] of NO_TOOL) {
    const hit = re.exec(effects);
    if (hit) return { refused: `${why}: "${hit[0].trim()}"` };
  }
  // A look at the top of a library, on any line (§13.3).
  const lookRead = readLook(text);
  if (lookRead.refused !== undefined) return { refused: lookRead.refused };
  if (damageRefused !== undefined) return { refused: damageRefused };
  if (unlockRefused !== undefined) return { refused: unlockRefused };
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
      requiresSects,
      requiresTitles: [...requiresTitles],
      requiresTitled,
      ...notReqs,
      ...(requiresVampire ? { requiresVampire } : {}),
      ...(requiresNonSterile ? { requiresNonSterile } : {}),
      ...(requiresCapacity !== undefined ? { requiresCapacity } : {}),
      ...(requiresMaxCapacity !== undefined ? { requiresMaxCapacity } : {}),
      ...(requiresBlackHand ? { requiresBlackHand } : {}),
      ...(requiresTag ? { requiresTag } : {}),
      ...(limits.limits.length > 0 ? { limits: limits.limits } : {}),
      ...(lookRead.look ? { look: lookRead.look } : {}),
      text,
      ...(card.image ? { image: card.image } : {}),
    },
  };
}
