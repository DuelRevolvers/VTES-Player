/**
 * Cards played by hand on an Any card table (docs/hand-play-design.md §2,
 * §9.2).
 *
 * The engine enforces a hand card's TYPE, cost, Disciplines and
 * requirements exactly as it does a built card's, because each def is
 * compiled into an ordinary `CardSpec` by its type and run through the
 * same `compileSpec`. Only the card's EFFECT is left to its player: when
 * it is due, the player gets a hand window, a choice frame whose options
 * are the tools of §2, each an event, until Done.
 *
 * The defs are per game (they travel in the setup and sit on
 * `GameState.handPlay`), so the registry is too: `registryFor` returns the
 * shared registry plus one handler per def, in a NEW object, and never
 * writes to the shared one.
 */

import type {
  ActionFrame,
  AfterCombatRider,
  BlockAttemptFrame,
  CardHandler,
  CardPlayFrame,
  CardStrikeParams,
  ChoiceFrame,
  CombatFrame,
  EngineOps,
  GameState,
  HandCardDef,
  HandDamage,
  HandLimit,
  HandLook,
  HandVampireDef,
  HandlerRegistry,
  PermanentInPlay,
  PlayContext,
  PlayCostCardType,
  PlayCostMod,
  HandRestriction,
  HandTiming,
  HandTool,
  HandUnblockedIf,
  HandZone,
  LegalOption,
  MinionState,
  Sect,
  SeatId,
  VampireTitle,
} from "../../engine/index.ts";
import { RED_LIST_TAG, SLAVE_TAG_PREFIX, TITLE_SECT, blockedActionOf, canAct, capacityOf, combatEndsBarred, currentBleed, findMinion, handCards, handPlayBuiltOn, isMergedCard, isOwnCard, isReady, newCycle, playedByHand, preyOf, rangeAlreadySet } from "../../engine/index.ts";
import { builtHandDef, withBuiltByHand } from "./byhand.ts";
import { backfillCentralQueries } from "./cards.ts";
import {
  HAND_WINDOW_KEY,
  addCombatEquip,
  afterCombatParams,
  applyPlayFromHand,
  compileSpec,
  hasLimitedBleedIncrease,
  interceptNeeded,
  playFromHandChoices,
  raiseHandWindow,
  refuse,
  searchChoice,
  stealthNeeded,
} from "./compile.ts";
import type { ActionCondition, CardMode, CardSpec, EffectPrimitive, PartyCondition, PlayFromHandFilter, UsabilityRule } from "./spec.ts";

// ---------------------------------------------------------------------------
// The spec, by type
// ---------------------------------------------------------------------------

const SECTS: Record<string, Sect> = {
  Camarilla: "camarilla",
  Anarch: "anarch",
  Sabbat: "sabbat",
  Independent: "independent",
  Laibon: "laibon",
};

const ALL_TITLES = Object.keys(TITLE_SECT) as VampireTitle[];

/** The tag a Black Hand vampire's crypt spec carries (cards.ts, wave 130). */
export const BLACK_HAND_TAG = "blackHand";

/** "Master: trifle." / "Master: unique trifle." (p. 10). */
const TRIFLE = /^Master: (?:unique )?trifle/i;

type HandMode = HandCardDef["modes"][number];

function cardTypeOf(def: HandCardDef): CardSpec["cardType"] {
  const t = new Set(def.types);
  if (t.size === 2 && t.has("Action Modifier") && t.has("Reaction")) return "modifierOrReaction";
  if (t.size === 1) {
    if (t.has("Action")) return "action";
    if (t.has("Action Modifier")) return "actionModifier";
    if (t.has("Reaction")) return "reaction";
    if (t.has("Political Action")) return "politicalAction";
    if (t.has("Master")) return "master";
    // Step 4 (0.12.37): a Combat card, played in the window its printed
    // shape names (`HandCardDef` modes' `combat`).
    if (t.has("Combat")) return "combat";
    // Step 6 (0.12.55): put on the acting minion by an equip or employ
    // action (pp. 20–22), through the built compilers.
    if (t.has("Equipment")) return "equipment";
    if (t.has("Retainer")) return "retainer";
    // §14.2 (0.13.47): the built recruit-ally action, `compileAlly`.
    if (t.has("Ally") && def.ally) return "ally";
    // Step 6 (0.12.57): a discard phase action into its player's region,
    // once a game, through the built `compileEventCard`.
    if (t.has("Event")) return "event";
  }
  // `handCardDef` refuses every other type line, so a def carrying one was
  // never dealt by the setup this engine was built from.
  throw new Error(`${def.name}: ${def.types.join("/")} cards can't be played by hand`);
}

/** "[ani][obf]" needs both (p. 7); no icon needs nothing. */
function disciplineOf(codes: string[]): CardMode["discipline"] {
  if (codes.length === 0) return null;
  if (codes.length === 1) return codes[0]!;
  return { all: [...codes] };
}

/**
 * What the engine does for an ACTION, before the player's window: the
 * action's shape (p. 22, p. 25). A bleed is a bleed at the prey, whose
 * window opens BEFORE the pool is burned so the bleed tool can change the
 * amount (owner's answer (a), §9.2) — or at the seat chosen, when the line
 * says "any Methuselah" or "your predator or prey" (§9.4 gap 3). A
 * directed action names the Methuselah it is aimed at, who alone may
 * block. Its starting stealth is the printed "+N stealth action", and 0
 * when it prints none, directed or not (p. 24: "Unless otherwise noted on
 * the card, these actions are at 0 stealth"; owner answer 2, December 6,
 * 2026). Until 0.12.35 an undirected mode got a blanket +1, read from the
 * basic actions of pp. 21–22.
 */
function actionEffects(mode: HandMode): EffectPrimitive[] {
  const stealth: EffectPrimitive[] =
    mode.stealth !== undefined && mode.stealth > 0 ? [{ kind: "actionStealth", amount: mode.stealth }] : [];
  // The damage the line prints outside a strike (§12.2), and its one-shot
  // "does not unlock as normal" (§12.6).
  const dmg = {
    ...(mode.damage ? { damage: mode.damage } : {}),
    ...(mode.skipUnlock ? { skipUnlock: true as const } : {}),
  };
  // "Ⓓ Enter combat with …" (step 4, owner answer 4): the built rush, its
  // target chosen at announcement (p. 25) and checked again at resolution
  // by `rushTargetOk`. Its effect IS the combat, so no window opens: the
  // reader admits a rush line only when it says nothing else.
  if (mode.rush) {
    const r = mode.rush;
    const riders = {
      ...(r.riders?.maneuver ? { maneuver: r.riders.maneuver } : {}),
      ...(r.riders?.press ? { press: r.riders.press } : {}),
    };
    return [
      {
        kind: "actionEnterCombat",
        targets: r.targets,
        ...(r.lockedOnly ? { lockedOnly: true } : {}),
        ...(r.othersOnly ? { othersOnly: true } : {}),
        ...(r.olderOnly ? { olderOnly: true } : {}),
        ...(r.youngerOnly ? { youngerOnly: true } : {}),
        ...(Object.keys(riders).length > 0 ? { riders } : {}),
      },
      ...stealth,
    ];
  }
  // §12.5 path 3b: the card is chosen at announcement and rides in the
  // option id, as Biothaumaturgic Experiment's does; its effect is the play.
  if (mode.fetch) {
    const f = mode.fetch;
    return [
      {
        kind: "playFromHand",
        types: [...f.types],
        ...(f.tags ? { tags: [...f.tags] } : {}),
        ...(f.costCut ? { costCut: { ...f.costCut } } : {}),
        // §12.10.4: moved from an ash heap; Grasp's pathos counters and
        // their upkeep go on the moved card.
        ...(f.ashHeap
          ? {
              ashHeap: {
                seats: f.ashHeap.seats,
                cost: f.ashHeap.cost,
                ...(f.ashHeap.counters !== undefined ? { counters: f.ashHeap.counters } : {}),
                ...(f.ashHeap.upkeep ? { statics: { counterUpkeep: true } } : {}),
              },
            }
          : {}),
        ...(f.nonUniqueOnly ? { nonUniqueOnly: true } : {}),
        ...(f.nonLocationOnly ? { nonLocationOnly: true } : {}),
      },
      ...stealth,
    ];
  }
  // §12.10.4 build 2: a minion card moved from an ash heap into play, the
  // card chosen at announcement. No window opens.
  if (mode.revive) {
    return [{ kind: "moveFromAshHeap", revive: { ...mode.revive } }, ...stealth];
  }
  // §12.5 path 3c: searched at resolution, never announced (p. 48), by the
  // built `searchEquip`, which asks the acting seat and shuffles.
  if (mode.search) {
    const s = mode.search;
    return [
      {
        kind: "searchEquip",
        cardTypes: [...s.types],
        ...(s.tags ? { tags: [...s.tags] } : {}),
        ...(s.alsoHand ? { alsoHand: true as const } : {}),
        ...(s.costCut ? { costCut: { ...s.costCut } } : {}),
        ...(s.toHand ? { toHand: { intoPlayTags: [...s.toHand.intoPlayTags] } } : {}),
      },
      ...stealth,
    ];
  }
  if (mode.bleed) {
    const aim: EffectPrimitive[] =
      mode.bleedAt === "any"
        ? [{ kind: "actionTargetSeat" }]
        : mode.bleedAt === "predatorOrPrey"
          ? [{ kind: "actionTargetSeat", seats: "predatorOrPrey" }]
          : [];
    return [{ kind: "actionBleed", bonus: 0 }, ...aim, ...stealth, { kind: "handWindow", beforeBurn: true, ...dmg }];
  }
  // The text can target the player's own side or another Methuselah's, and
  // the target decides (p. 25, §9.9): the player says which. A def saved
  // before December 24, 2026 has no `aim` and keeps the printed Ⓓ's way.
  if (mode.aim === "either") {
    return [{ kind: "actionTargetSeat", orUndirected: true }, ...stealth, { kind: "handWindow", ...dmg }];
  }
  if (mode.directed) return [{ kind: "actionTargetSeat" }, ...stealth, { kind: "handWindow", ...dmg }];
  return [...stealth, { kind: "handWindow", ...dmg }];
}

/**
 * Each printed timing tag, as the built rules that say the same thing
 * (docs/hand-play-design.md §9.4 gaps 1 and 2; owner answer 3). A
 * `Record`, so a new tag is a compile error until it is mapped — the
 * `referendumPolarity` pattern. `polling` puts the mode's window in the
 * polling step of a referendum instead of an action's windows; `asPlayed`
 * in another card's as-played window, where the cancel tool reaches that
 * card (§9.4 gap 4).
 */
export const HAND_TIMING_RULES: Record<
  HandTiming,
  {
    rules: readonly UsabilityRule[];
    polling?: true;
    asPlayed?: true;
    /** §9.6 pattern A: merged into the mode's `actingIf` / `blockerIf`. */
    acting?: PartyCondition;
    blocker?: PartyCondition;
    /** §9.6 pattern B: merged into the mode's `actionIf`. */
    action?: ActionCondition;
    /** §9.6 pattern D: merged into the mode's `opposingIf`. */
    opposing?: PartyCondition;
    /** §9.6 pattern C: the mode's `notByBlocker`. */
    notByBlocker?: true;
  }
> = {
  duringBleed: { rules: ["onlyDuringBleed"] },
  asAnnounced: { rules: ["onlyAsAnnounced"] },
  polling: { rules: [], polling: true },
  beforeVotesCast: { rules: ["beforeVotesCast"], polling: true },
  alsoByLocked: { rules: ["alsoByLockedMinion"] },
  byLocked: { rules: ["byLockedMinion"] },
  afterSuccessfulAction: { rules: ["afterResolutionByActor", "ifActionSucceeded"] },
  afterSuccessfulBleed: { rules: ["afterResolutionByActor", "ifBleedSucceeded"] },
  afterAction: { rules: ["afterResolutionByActor"] },
  afterBledYou: { rules: ["afterResolutionByTarget", "ifBleedSucceeded"] },
  directedAtYou: { rules: ["actionDirectedAtYou"] },
  bleedingYou: { rules: ["bleedTargetsYou"] },
  duringBlockAttempt: { rules: ["duringBlockAttempt"] },
  byBlockingMinion: { rules: ["byBlockingMinion"] },
  byOther: { rules: ["byOtherVampire"] },
  byOtherUnlocked: { rules: ["byOtherUnlockedVampire"] },
  asPlayed: { rules: [], asPlayed: true },
  // Step 4 (0.12.37): the combat rules `compileCombatCard` asks of `usable`.
  longRange: { rules: ["onlyAtLongRange"] },
  closeRange: { rules: ["onlyAtCloseRange"] },
  firstRound: { rules: ["onlyFirstRound"] },
  notFirstRound: { rules: ["onlyAfterFirstRound"] },
  oncePerCombatAtSuperior: { rules: ["oncePerCombatAtSuperior"] },
  oncePerRoundAtSuperior: { rules: ["oncePerRoundAtSuperior"] },
  // §9.6 pattern A (0.12.39).
  actingYounger: { rules: [], acting: { vampire: true, younger: true } },
  actingAllyOrYounger: { rules: [], acting: { allyOrYounger: true } },
  actingNotAnarch: { rules: [], acting: { notSects: ["anarch"] } },
  actingNotBlackHandVampire: { rules: [], acting: { vampire: true, notBlackHand: true } },
  actingNoCelerity: { rules: [], acting: { lacksDiscipline: ["cel"] } },
  actingNoSuperiorCelerity: { rules: [], acting: { lacksSuperior: ["cel"] } },
  actingWraith: { rules: [], acting: { tags: ["wraith"] } },
  blockerYounger: { rules: ["duringBlockAttempt"], blocker: { vampire: true, younger: true } },
  blockerAllyOrYounger: { rules: ["duringBlockAttempt"], blocker: { allyOrYounger: true } },
  blockerSabbat: { rules: ["duringBlockAttempt"], blocker: { vampire: true, sects: ["sabbat"] } },
  blockerNotOlder: { rules: [], blocker: { notOlder: true, ifAny: true } },
  blockerNoFortitude: { rules: ["duringBlockAttempt"], blocker: { vampire: true, lacksDiscipline: ["for"] } },
  // §9.6 pattern B (0.12.40).
  actionUndirected: { rules: [], action: { directed: false } },
  actionDirected: { rules: [], action: { directed: true } },
  actionNotBleedOrPolitical: { rules: [], action: { notKinds: ["bleed", "political"] } },
  actionBleedHuntEquip: { rules: [], action: { kinds: ["bleed", "hunt", "equip"] } },
  actionEquip: { rules: [], action: { kinds: ["equip"] } },
  actionPolitical: { rules: [], action: { kinds: ["political"] } },
  afterBlocksDeclined: { rules: ["afterBlocksDeclined"] },
  actionAtYourMinion: { rules: [], action: { atYours: "minion" } },
  actionAtYourMinionOrLocation: { rules: [], action: { atYours: "minionOrLocation" } },
  recruitEmployWraith: { rules: [], action: { kinds: ["recruit", "employ"], announcedTags: ["wraith"] } },
  recruitEmployAnimal: { rules: [], action: { kinds: ["recruit", "employ"], announcedTags: ["animal"] } },
  actionRequiresNecOrGiovanni: { rules: [], action: { requiresAny: { disciplines: ["nec"], clans: ["Giovanni"] } } },
  ventrueAntitribuHunting: {
    rules: [],
    acting: { clans: ["Ventrue antitribu"] },
    action: { kinds: ["hunt"] },
  },
  // §9.6 pattern C (0.12.41).
  actionEmploy: { rules: [], action: { kinds: ["employ"] } },
  actionRecruit: { rules: [], action: { kinds: ["recruit"] } },
  notByBlocker: { rules: [], notByBlocker: true },
  asAnnouncedOrBlockAttempt: { rules: ["asAnnouncedOrBlockAttempt"] },
  successfulBlockByVampire: { rules: ["afterBlockResolution", "byVampire"] },
  aboutToEnterCombatWithAlly: { rules: ["aboutToEnterCombat"], opposing: { ally: true } },
  whenYourVampireEntersCombat: { rules: ["whenYourVampireEntersCombat"] },
  afterSuccessfulHunt: { rules: ["afterResolutionByActor", "ifActionSucceeded"], action: { kinds: ["hunt"] } },
  notDuringBleed: { rules: ["notDuringBleed"] },
};

/** The tags' `acting` / `blocker` / `action` conditions, merged (fields
 *  ANDed). */
function partyOf<K extends "acting" | "blocker" | "action" | "opposing">(
  tags: readonly HandTiming[],
  key: K,
): (typeof HAND_TIMING_RULES)[HandTiming][K] | undefined {
  let out: (typeof HAND_TIMING_RULES)[HandTiming][K] | undefined;
  for (const t of tags) {
    const c = HAND_TIMING_RULES[t][key];
    if (c) out = { ...(out ?? {}), ...c };
  }
  return out;
}

function rulesOf(tags: readonly HandTiming[] | undefined): UsabilityRule[] {
  const out: UsabilityRule[] = [];
  for (const t of tags ?? []) for (const r of HAND_TIMING_RULES[t].rules) if (!out.includes(r)) out.push(r);
  return out;
}

const polls = (tags: readonly HandTiming[] | undefined): boolean =>
  (tags ?? []).some((t) => HAND_TIMING_RULES[t].polling === true);

const cancelsAsPlayed = (tags: readonly HandTiming[] | undefined): boolean =>
  (tags ?? []).some((t) => HAND_TIMING_RULES[t].asPlayed === true);

/** The engine half of a restriction on an opponent (owner answer 5): the
 *  built bars, put before the window so they bind every seat, bots too. */
const RESTRICTION_EFFECTS: Record<HandRestriction, EffectPrimitive> = {
  chosenYoungerCannotBlock: { kind: "blockRestriction", who: "chosen", chosenScope: "younger" },
  chosenNoReactions: { kind: "noReactionsFromChosen" },
};

/** The spec a def compiles to. Pure: the same def gives the same spec. */
/**
 * Where an action card that stays in play goes on success (step 6,
 * 0.12.58): on the acting minion through the built `attachSelf`, which
 * bars a second copy by name (owner, 2026-10-28), or into its player's
 * region through the built `putInPlayOnSuccess`. Tagged with its name
 * only: `putInPlayOnSuccess` would otherwise call it a location.
 */
function placementOf(def: HandCardDef): EffectPrimitive[] {
  const s = def.staysInPlay;
  if (!s) return [];
  if (s.onActor) {
    return [
      {
        kind: "attachSelf",
        ...(s.locked ? { locked: true } : {}),
        // Go Anarch (§13.12): the sect change, the unlock and the burn
        // rule, all built.
        ...(s.becomesSect
          ? { becomesSect: s.becomesSect, unlockActor: true, statics: { burnOnSectChange: true } }
          : {}),
      },
    ];
  }
  return [
    {
      kind: "putInPlayOnSuccess",
      tags: [def.name],
      ...(s.counters !== undefined ? { counters: s.counters } : {}),
      ...(s.locked ? { locked: true } : {}),
    },
  ];
}

type Stays = NonNullable<HandCardDef["staysInPlay"]>;

/**
 * Where a political action that stays in play goes when its referendum
 * passes (step 6, 0.12.61): on the vampire the terms name (the built
 * `refAttachToChosen`), or through the built `refPutInPlay` on the calling
 * vampire or into the caller's region, with a Crusade's or a Praxis
 * Seizure's title and city as the built factories grant them. The one
 * referendum primitive, so the political compiler reads it as `effects[0]`.
 */
function politicalPlacement(s: Stays): EffectPrimitive {
  if (s.chosen) return { kind: "refAttachToChosen", who: { ...s.chosen } };
  return {
    kind: "refPutInPlay",
    ...(s.onActor ? { onActor: true } : {}),
    ...(s.title ? { grantsTitle: s.title.title, grantsTitleCity: s.title.city } : {}),
    ...(s.clanRider !== undefined ? { lockAllOfClanUnlessBearer: s.clanRider } : {}),
  };
}

/** The entry a political action leaves in play, as the built Crusade and
 *  Praxis Seizure factories write it: the title's tag, the unlock rider,
 *  and "<who> may call a referendum to burn this card" (`vulnerableTo`). */
function politicalPermanent(s: Stays): NonNullable<CardSpec["permanent"]> {
  const named = s.title ? s.title.title[0]!.toUpperCase() + s.title.title.slice(1) : "";
  return {
    where: s.onActor || s.chosen ? "bearer" : "seat",
    statics: {},
    tags: s.title ? [`${named} of ${s.title.city}`] : [],
    ...(s.unlockIfClan !== undefined ? { unlockBearerAtNextDiscardIfClan: s.unlockIfClan } : {}),
    ...(s.burnable
      ? {
          vulnerableTo: {
            who: {
              kind: "vampire" as const,
              ...(s.burnable.sect ? { sect: s.burnable.sect } : {}),
              ...(s.burnable.titled ? { titled: true } : {}),
            },
            stealth: 1,
            via: "politicalAction" as const,
          },
        }
      : {}),
  };
}

export function handSpecFor(def: HandCardDef): CardSpec {
  const cardType = cardTypeOf(def);
  // Two modes at one level ("[aus] … [dom] …") need a variant to tell them
  // apart in the option id; the Disciplines name it.
  const repeats = new Set(def.modes.map((m) => m.level)).size < def.modes.length;
  const used = new Set<string>();
  const variantOf = (stem: string): string => {
    let v = stem;
    for (let i = 2; used.has(v); i++) v = `${stem}${i}`;
    used.add(v);
    return v;
  };
  const modes: CardMode[] = [];
  // A permanent (step 6): the equip or employ action is the built
  // compiler's, and the card does nothing by itself once it is on its
  // minion, so its modes carry no effects; a retainer's carry its life.
  // A master that stays in play (0.12.56) is one too: the built master
  // path puts it in its controller's region or on the vampire chosen.
  const stays = cardType === "master" || cardType === "event" ? def.staysInPlay : undefined;
  const permanent = cardType === "equipment" || cardType === "retainer" || cardType === "ally" || stays !== undefined;
  // A political action that stays in play (0.12.61): its referendum's one
  // effect is where the card goes; the rest is used by hand from play.
  const polStays = cardType === "politicalAction" ? def.staysInPlay : undefined;
  // An action modifier that stays in play (0.12.64): a line that places it
  // goes on the minion that played it as it resolves, through the built
  // `afterResolutionAttach`, after its hand window opens. A reaction
  // (0.12.65) the same: the minion that played it is the reacting one.
  const modStays = cardType === "actionModifier" || cardType === "reaction" ? def.staysInPlay : undefined;
  // A combat card that stays in play (0.12.66): a line that places it goes
  // on the combatant that played it as it resolves, through the built
  // `attachInCombat` (`to: "self"`), after its hand window opens.
  const combatStays = cardType === "combat" ? def.staysInPlay : undefined;
  for (const m of def.modes) {
    const discs = m.disciplines.join("+") || "any";
    if (polStays) {
      modes.push({ level: m.level, discipline: disciplineOf(m.disciplines), effects: [politicalPlacement(polStays)] });
      continue;
    }
    // §14.2: a master that becomes an ally does nothing else as it
    // resolves; the built master path puts it in play as an ally.
    if (cardType === "master" && def.ally) {
      modes.push({ level: m.level, discipline: disciplineOf(m.disciplines), effects: [] });
      continue;
    }
    if (permanent) {
      modes.push({
        level: m.level,
        discipline: disciplineOf(m.disciplines),
        ...(repeats ? { variant: variantOf(discs) } : {}),
        ...(cardType === "retainer" && def.life !== undefined ? { retainerLife: def.life } : {}),
        effects: [],
      });
      continue;
    }
    // A card's timing applies to every line; a line's to itself (§9.4).
    const polling = polls(def.timing) || polls(m.timing);
    const asPlayed = cancelsAsPlayed(def.timing) || cancelsAsPlayed(m.timing);
    const bars = (m.restrictions ?? []).map((r) => RESTRICTION_EFFECTS[r]);
    const effects: EffectPrimitive[] =
      cardType === "action"
        ? [...actionEffects(m), ...(m.oneShot ? [] : placementOf(def))]
        : cardType === "combat"
          ? [
              {
                kind: "handCombat",
                // `handCardDef` gives every Combat line its window; a def
                // with none was not dealt by that reader.
                window: `combat.${m.combat?.window ?? "beforeRange"}` as const,
                ...(m.combat?.strike ? { strike: true as const } : {}),
                ...(m.combat?.unblocked ? { unblocked: m.combat.unblocked } : {}),
                ...(m.combat?.afterCombatBurn ? { afterCombatBurn: m.combat.afterCombatBurn } : {}),
              },
              ...(combatStays?.onActor && !m.oneShot
                ? [{ kind: "attachInCombat" as const, to: "self" as const, when: "beforeRange" as const, tags: [] }]
                : []),
            ]
          : m.revive
            ? // §12.10.4 build 2: a master whose whole effect moves a
              // minion from an ash heap (Blessed Resilience). No window.
              [{ kind: "moveFromAshHeap" as const, revive: { ...m.revive } }]
            : [
              ...bars,
              {
                kind: "handWindow",
                ...(polling ? { polling: true as const } : {}),
                ...(asPlayed ? { asPlayed: true as const } : {}),
                ...(m.damage ? { damage: m.damage } : {}),
                ...(m.skipUnlock ? { skipUnlock: true as const } : {}),
              },
              ...(modStays?.onActor && !m.oneShot ? [{ kind: "afterResolutionAttach" as const, tags: [] }] : []),
            ];
    // `compileCombatCard` reads a combat card's rules off its MODES only,
    // so the card's own timing rides on every line there.
    const usable = cardType === "combat" ? rulesOf([...(def.timing ?? []), ...(m.timing ?? [])]) : rulesOf(m.timing);
    // §9.6 pattern A: the card's and the line's conditions on who acts or
    // blocks, per mode.
    const allTags = [...(def.timing ?? []), ...(m.timing ?? [])];
    const actingIf = partyOf(allTags, "acting");
    const blockerIf = partyOf(allTags, "blocker");
    const actionIf = partyOf(allTags, "action");
    const opposingIf = partyOf(allTags, "opposing");
    const base = {
      level: m.level,
      discipline: disciplineOf(m.disciplines),
      ...(usable.length > 0 ? { usable } : {}),
      ...(actingIf ? { actingIf } : {}),
      ...(blockerIf ? { blockerIf } : {}),
      ...(actionIf ? { actionIf } : {}),
      ...(opposingIf ? { opposingIf } : {}),
      ...(allTags.some((t) => HAND_TIMING_RULES[t].notByBlocker) ? { notByBlocker: true as const } : {}),
    };
    if (cardType === "modifierOrReaction") {
      // Each printed mode either way: by the acting minion as a modifier,
      // by another Methuselah's minion as a reaction (p. 12) — or the one
      // way its line is marked, "[ACTION MODIFIER]" or "[REACTION]".
      for (const role of m.role ? [m.role] : (["modifier", "reaction"] as const)) {
        const variant = variantOf(repeats ? `${role}-${discs}` : role);
        modes.push({ ...base, role, variant, effects: [...effects] });
      }
      continue;
    }
    modes.push({ ...base, ...(repeats ? { variant: variantOf(discs) } : {}), effects });
  }

  const sects = def.requiresSects.map((s) => SECTS[s]).filter((s): s is Sect => s !== undefined);
  const notSects = (def.requiresNotSects ?? []).map((s) => SECTS[s]).filter((s): s is Sect => s !== undefined);
  const titles = def.requiresTitles.filter((t): t is VampireTitle => t in TITLE_SECT);
  const requirements: Partial<CardSpec> =
    cardType === "master"
      ? // A master's "Requires a ready …" is a condition on its Methuselah:
        // a ready vampire they control must meet it, one vampire all of it.
        // `handCardDef` refuses the clauses `controllerRefusal` can't ask.
        {
          ...(def.requiresClans.length > 0 ? { requiresControlledClan: [...def.requiresClans] } : {}),
          ...(sects.length > 0 ? { requiresControlledSect: sects } : {}),
          ...(titles.length > 0
            ? { requiresControlledTitle: titles }
            : def.requiresTitled
              ? { requiresControlledTitle: [...ALL_TITLES] }
              : {}),
          // "…capacity N or more" is "above N − 1".
          ...(def.requiresCapacity !== undefined
            ? { requiresControlledCapacityAbove: def.requiresCapacity - 1 }
            : {}),
        }
      : // Everything else: the minion playing it (p. 10).
        {
          ...(def.requiresClans.length > 0 ? { requiresClan: [...def.requiresClans] } : {}),
          ...(sects.length > 0 ? { requiresSect: sects } : {}),
          ...(titles.length > 0 ? { requiresTitle: titles } : {}),
          ...(def.requiresTitled ? { requiresTitled: true } : {}),
          // §13.12: "non-titled", "non-Anarch".
          ...(def.requiresUntitled ? { requiresUntitled: true } : {}),
          ...(notSects.length > 0 ? { requiresNotSect: notSects } : {}),
          ...(def.requiresVampire ? { requiresVampire: true } : {}),
          ...(def.requiresNonSterile ? { requiresNonSterile: true } : {}),
          ...(def.requiresCapacity !== undefined ? { requiresCapacity: def.requiresCapacity } : {}),
          ...(def.requiresMaxCapacity !== undefined ? { requiresMaxCapacity: def.requiresMaxCapacity } : {}),
          // Black Hand rides on the vampire's own crypt entry, which is an
          // attached entry like any other (Mosfair, Selena).
          ...(def.requiresBlackHand ? { requiresAttachedTag: [BLACK_HAND_TAG] } : {}),
          // `handCardDef` never sets both: the tag list is "any of".
          ...(def.requiresTag ? { requiresAttachedTag: [def.requiresTag] } : {}),
        };

  return {
    // Not a KRCG id the registry holds: a hand card has no entry there,
    // and nothing compiles or looks one up by it.
    krcgId: 0,
    name: def.name,
    cardType,
    bloodCost: cardType === "master" ? 0 : def.bloodCost,
    ...(def.poolCost > 0 ? { poolCost: def.poolCost } : {}),
    ...(cardType === "master" && TRIFLE.test(def.text) ? { trifle: true } : {}),
    // §14.2: an ally's printed stats, which the built `allyEntry` reads
    // (p. 22), and its "as a vampire" Disciplines at basic.
    // A master that becomes one (Jake Washington) has no `permanent`
    // block, so its kind rides as the built sub-type where there is one.
    ...((cardType === "ally" || cardType === "master") && def.ally
      ? {
          ally: {
            life: def.life ?? 1,
            strength: def.ally.strength,
            bleed: def.ally.bleed,
            ...(cardType === "master" && def.kinds?.[0] && ALLY_SUBTYPES.has(def.kinds[0])
              ? { subtype: def.kinds[0] as AllySubtype }
              : {}),
            ...(def.ally.playsAsVampire
              ? { playsAsVampire: Object.fromEntries(def.ally.playsAsVampire.map((d) => [d, "basic" as const])) }
              : {}),
          },
        }
      : {}),
    // The terms are the player's, so the bots' vote scorer reads the
    // referendum as one it cannot price (ai-vote-scoring-design.md §5.1).
    ...(cardType === "politicalAction" ? { referendumEffect: "other" as const } : {}),
    ...requirements,
    // A printed self-limit the built rules already spell rides on the
    // built flag (owner answer 7, §9.5); the rest go to `withHandLimits`.
    ...((def.limits ?? []).some((l) => builtLimit(cardType, l) === "oncePerGameByName")
      ? { oncePerGameByName: true }
      : {}),
    ...((def.limits ?? []).some((l) => builtLimit(cardType, l) === "oncePerTurnPerVampire")
      ? { oncePerTurnPerVampire: true }
      : {}),
    ...(def.combatLimit ? { combatLimit: def.combatLimit } : {}),
    ...(def.keywords && def.keywords.length > 0 ? { keywords: [...def.keywords] } : {}),
    // Step 6: "Unique" (p. 17), and what the entry is in play. A weapon
    // carries the tags a built weapon's entry does, so every rule that asks
    // "is this a weapon / a gun / melee" sees it.
    ...((permanent || cardType === "action" || polStays || (cardType === "master" && def.ally)) && def.unique
      ? { unique: true }
      : {}),
    ...(polStays ? { permanent: politicalPermanent(polStays) } : {}),
    // "A vampire can have only one <its name>": the built `exclusiveKey`,
    // which the modifier's enumerator reads off the minion's entries, as
    // for the built Fever Pitch.
    // A combat card's (0.12.66) is asked in the hand combat branch.
    ...((modStays || combatStays) && def.exclusive
      ? { permanent: { where: "bearer" as const, statics: {}, tags: [def.name], exclusiveKey: def.exclusive } }
      : {}),
    // "In this referendum, each ready <clan> gets +1 vote" (Praxis Seizure:
    // Venice), as the built Istanbul carries it.
    ...(polStays?.clanRider !== undefined ? { referendumRiders: { voteBonusClan: polStays.clanRider } } : {}),
    ...(permanent
      ? {
          permanent: {
            where: stays && !stays.attach ? ("seat" as const) : ("bearer" as const),
            // "The opposing minion takes 1R damage … each round" (Razor
            // Bat): the built retainers' static (§12.2 shape 2).
            statics: {
              ...(def.combatRoundDamage ? { combatRoundDamage: { ...def.combatRoundDamage } } : {}),
              // "The vampire with this card does not unlock as normal"
              // (Detection's static, §12.6): the reader sets it only on a
              // card that goes on a minion.
              ...(def.bearerDoesNotUnlock && !(stays && !stays.attach) ? { bearerDoesNotUnlock: true } : {}),
              // §14.16: an ally's "<It> gets -1 intercept when attempting to
              // block a vampire" (Courier), the built Carlton Van Wyk's
              // conditional static on the ally's own entry.
              ...(cardType === "ally" && def.interceptVsVampires !== undefined
                ? { conditional: [{ intercept: def.interceptVsVampires, actingMinion: { kind: "vampire" as const } }] }
                : {}),
            },
            tags: stays
              ? [...stays.tags]
              : def.weapon
                ? ["weapon", ...(def.weapon.melee ? ["melee"] : []), ...(def.weapon.gun ? ["gun"] : [])]
                : // A retainer's printed kind ("Gargoyle creature"), §12.5 path 3c.
                  [...(def.kinds ?? [])],
            ...(stays?.attach
              ? {
                  attach: {
                    scope: stays.attach.scope,
                    ...(stays.attach.kind ? { kind: stays.attach.kind } : {}),
                    ...(stays.attach.readyOnly ? { readyOnly: true } : {}),
                    // §14.5: the qualifier, as the built master `attach`
                    // filters it (`attachTargets`) for Dominion, Regent and
                    // Abombwe.
                    ...(stays.attach.blackHand ? { blackHand: true } : {}),
                    ...(stays.attach.clan !== undefined ? { clan: stays.attach.clan } : {}),
                    ...(stays.attach.clans ? { anyOf: stays.attach.clans.map((clan) => ({ clan })) } : {}),
                    ...(stays.attach.sect !== undefined ? { sect: stays.attach.sect } : {}),
                    ...(stays.attach.minCapacity !== undefined ? { minCapacity: stays.attach.minCapacity } : {}),
                  },
                }
              : {}),
            // §14.5: "This Black Hand vampire can enter combat with any
            // younger non-Black Hand vampire as a Ⓓ action" (Shakar): the
            // built `rushGrant` from the bearer, its terms `rushTargetOk`'s.
            ...(stays?.attach && def.bearerRush
              ? {
                  rushGrant: {
                    // §14.16: "This Black Hand vampire" — still Black Hand
                    // when the action is offered [LSJ 2008].
                    who: { scope: "bearer" as const, ...(def.bearerRush.blackHand ? { blackHand: true } : {}) },
                    target: {
                      scope: "any" as const,
                      ...(def.bearerRush.targets === "vampire" ? { kind: "vampire" as const } : {}),
                      ...(def.bearerRush.youngerOnly ? { youngerOnly: true } : {}),
                      ...(def.bearerRush.notBlackHand ? { notBlackHand: true } : {}),
                    },
                  },
                }
              : {}),
            // "Only one vehicle / archetype / Secret Passage" (p. 17's
            // built rule for a second copy on one minion).
            ...(def.exclusive ? { exclusiveKey: def.exclusive } : {}),
          },
        }
      : {}),
    usable: cardType === "combat" ? [] : rulesOf(def.timing),
    modes,
  };
}

// ---------------------------------------------------------------------------
// Self-limits (owner answer 7, §9.5): "only one X each turn" and the like
// ---------------------------------------------------------------------------

/**
 * The built rule a limit IS, when one spells it exactly:
 * - "Only one X can be played in a game" (Political Stranglehold's
 *   `oncePerGameByName`, a query over the log the engine's one hand
 *   enumerator asks), for every card type.
 * - "A vampire can play only one X each turn" (Fillip's
 *   `oncePerTurnPerVampire`, read off `playedSinceUnlock`), for an ACTION
 *   MODIFIER only: it is played on its own controller's turn, so "since
 *   the unlock phase" and "this turn" are the same span. A reaction is
 *   played on other turns too, where they are not.
 * Anything narrower (a level, a Discipline line, a seat) has no built rule
 * and is enforced by `withHandLimits`.
 */
function builtLimit(
  cardType: CardSpec["cardType"],
  l: HandLimit,
): "oncePerGameByName" | "oncePerTurnPerVampire" | null {
  if (l.level !== undefined || l.disciplines !== undefined) return null;
  if (l.scope === "game" && l.per === "table") return "oncePerGameByName";
  if (l.scope === "turn" && l.per === "vampire" && cardType === "actionModifier") return "oncePerTurnPerVampire";
  return null;
}

const modeKeyOf = (level: string | null, variant: string | undefined): string => `${level ?? ""}|${variant ?? ""}`;

/**
 * The modes (level and variant, as `CardPlayed` records them) a limit
 * names, or null when it names the whole card. Walks the def's lines and
 * the spec's modes together: `handSpecFor` makes one mode per line, or one
 * per role for a card that is either a modifier or a reaction.
 */
function limitedModeKeys(def: HandCardDef, l: HandLimit): Set<string> | null {
  if (l.level === undefined && l.disciplines === undefined) return null;
  const spec = handSpecFor(def);
  const keys = new Set<string>();
  let i = 0;
  for (const m of def.modes) {
    const n = spec.cardType === "modifierOrReaction" ? (m.role ? 1 : 2) : 1;
    const named =
      (l.level === undefined || m.level === l.level) &&
      (l.disciplines === undefined || l.disciplines.some((d) => m.disciplines.includes(d)));
    for (let k = 0; k < n; k++) {
      const sm = spec.modes[i++];
      if (named && sm) keys.add(modeKeyOf(sm.level, sm.variant));
    }
  }
  return keys;
}

/** Has this limit already been spent for an option by `minion`? A query
 *  over the log, like `oncePerGameByName`: nothing to reset or serialize. */
function limitReached(
  state: GameState,
  ctx: { seat: SeatId; action: ActionFrame | null },
  def: HandCardDef,
  l: HandLimit,
  keys: Set<string> | null,
  minion: string | null,
): boolean {
  const log = state.eventLog;
  let from = 0;
  if (l.scope === "turn") {
    for (let i = log.length - 1; i >= 0; i--) {
      if (log[i]?.type === "TurnBegan") {
        from = i;
        break;
      }
    }
  } else if (l.scope === "action") {
    if (!ctx.action) return false;
    from = log.length;
    for (let i = log.length - 1; i >= 0; i--) {
      const ev = log[i];
      if (ev?.type === "ActionAnnounced" && ev.actionId === ctx.action.actionId) {
        from = i;
        break;
      }
    }
  }
  // p. 16: "If an action card is cancelled … they can play the same action
  // card again." Any other cancelled card "is still considered played".
  const canceled = new Set<string>();
  if (cardTypeOf(def) === "action") {
    for (let i = from; i < log.length; i++) {
      const ev = log[i];
      if (ev?.type === "CardCanceled") canceled.add(ev.cardId);
    }
  }
  for (let i = from; i < log.length; i++) {
    const ev = log[i];
    if (ev?.type !== "CardPlayed" || ev.name !== def.name) continue;
    if (canceled.has(ev.cardId)) continue;
    if (l.per === "seat" && ev.seat !== ctx.seat) continue;
    if (l.per === "vampire" && ev.minion !== minion) continue;
    if (keys !== null && !keys.has(modeKeyOf(ev.mode, ev.variant))) continue;
    return true;
  }
  return false;
}

function limitDetail(l: HandLimit): string {
  const scope = l.scope === "action" ? "each action" : l.scope === "turn" ? "each turn" : "per game";
  const per = l.per === "vampire" ? " per vampire" : l.per === "seat" ? " per Methuselah" : "";
  const at =
    l.level === "superior" ? " at superior" : l.disciplines !== undefined ? ` at [${l.disciplines.join("/")}]` : "";
  return `once ${scope}${per}${at}`;
}

/** Enforces the limits no built rule spells: a play whose limit is spent
 *  is not offered, and the refusal says why (code `limit`). */
export function withHandLimits(def: HandCardDef, h: CardHandler): CardHandler {
  const type = cardTypeOf(def);
  const limits = (def.limits ?? []).filter((l) => builtLimit(type, l) === null);
  if (limits.length === 0) return h;
  const keys = limits.map((l) => limitedModeKeys(def, l));
  const options = h.options;
  h.options = (card, ctx) =>
    options(card, ctx).filter((o) => {
      if (o.kind !== "playCard") return true;
      for (let i = 0; i < limits.length; i++) {
        const l = limits[i];
        const k = keys[i] ?? null;
        if (!l) continue;
        if (k !== null && !k.has(modeKeyOf(o.mode, o.params["variant"]))) continue;
        if (limitReached(ctx.state, ctx, def, l, k, o.minion)) {
          refuse(ctx, "limit", limitDetail(l));
          return false;
        }
      }
      return true;
    });
  return h;
}

// ---------------------------------------------------------------------------
// The hand window's tools (§2)
// ---------------------------------------------------------------------------

/** The action the window was opened in, while it is still on the stack. */
function windowAction(state: GameState, frame: ChoiceFrame) {
  const id = frame.params["actionId"];
  if (!id) return null;
  const af = state.frames.find((f) => f.kind === "action" && f.actionId === id);
  return af?.kind === "action" ? af : null;
}

/** Stealth and intercept matter only while a block can still be declared. */
function blockOpen(af: ActionFrame): boolean {
  return af.resolvedSuccess === undefined && (af.step === "announce" || af.step === "A" || af.step === "B");
}

/** The bleed amount matters until it is burned: through state C, or in the
 *  window a bleed opens just before its burn — which a blocked bleed
 *  continued as if unblocked reaches after its failed resolution. */
function bleedOpen(af: ActionFrame, frame: ChoiceFrame): boolean {
  if (af.actionKind !== "bleed") return false;
  if (frame.params["beforeBurn"] === "1") return true;
  return af.resolvedSuccess === undefined && (blockOpen(af) || af.step === "C");
}

/** The innermost action on the stack: the one `ops.endAction`,
 *  `ops.failAction`, `ops.failBlockAttempt` and
 *  `ops.continueActionAsUnblocked` act on. */
function innermostAction(state: GameState): ActionFrame | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "action") return f;
  }
  return null;
}

/** The window's action, while it is also the one those ops reach, so a
 *  tool can never end or fail some other action than the card's. */
function reachableAction(state: GameState, frame: ChoiceFrame): ActionFrame | null {
  const af = windowAction(state, frame);
  return af !== null && innermostAction(state) === af ? af : null;
}

/** p. 27: not resolved yet — announced, open to blocks, or past them and
 *  about to succeed (state C, where a bleed's before-burn window opens). */
function unresolved(af: ActionFrame): boolean {
  return (
    af.resolvedSuccess === undefined &&
    (af.step === "announce" || af.step === "A" || af.step === "B" || af.step === "C")
  );
}

/** The play of the card the window may cancel (`pending`): the frame right
 *  under the window, while that card is still being played and is not
 *  cancelled yet. Gone once its play resolves, so the tool is too. */
function pendingPlay(state: GameState, frame: ChoiceFrame): CardPlayFrame | null {
  const id = frame.params["pending"];
  if (id === undefined) return null;
  const at = state.frames.lastIndexOf(frame);
  const below = state.frames[(at >= 0 ? at : state.frames.length - 1) - 1];
  return below?.kind === "cardPlay" && below.card.id === id && !below.canceled ? below : null;
}

/** Is this the vampire whose burn the window's card answers, still waiting to
 *  be burned? Torpor then replaces the burn, which would come after it. */
const answersBurn = (frame: ChoiceFrame, m: MinionState): boolean =>
  frame.params["burning"] === m.id && m.burnPending !== undefined;

/** The name of a card in play: a seat's, or on a minion. */
function inPlayEntryName(state: GameState, id: string): string | undefined {
  for (const s of state.seats) {
    const p =
      s.permanents.find((x) => x.card.id === id) ?? s.minions.flatMap((m) => m.attached).find((x) => x.card.id === id);
    if (p) return p.card.name;
  }
  return undefined;
}

/** Each distinct name in a pile, sorted: what its owner may know of a
 *  face-down pile is its composition, never its order (`redactFor`'s
 *  `ownPiles`), so a search is offered by name and never by place. */
const namesIn = (cards: ReadonlyArray<{ name: string }>): string[] =>
  [...new Set(cards.map((c) => c.name))].sort((a, b) => a.localeCompare(b));

const sign = (d: number): string => (d > 0 ? `+${d}` : `${d}`);

/** The damage the window's card prints outside a strike, carried in its
 *  params by `raiseHandWindow` (§12.2). */
function windowDamage(frame: ChoiceFrame): HandDamage | undefined {
  const n = Number(frame.params["damage"] ?? "0");
  if (!(n > 0)) return undefined;
  return {
    amount: n,
    ...(frame.params["damageAgg"] === "1" ? { aggravated: true as const } : {}),
    ...(frame.params["damageBy"] === "1" ? { byMinion: true as const } : {}),
  };
}

/** The damage tool's tally in this window, per minion. */
function dealtIn(frame: ChoiceFrame): Map<string, number> {
  const out = new Map<string, number>();
  for (const pair of (frame.params["dealt"] ?? "").split(",")) {
    const at = pair.lastIndexOf(":");
    if (at > 0) out.set(pair.slice(0, at), Number(pair.slice(at + 1)));
  }
  return out;
}

/** The tally after one more point on `minion`. */
function dealtAfter(frame: ChoiceFrame, minion: string): string {
  const d = dealtIn(frame);
  d.set(minion, (d.get(minion) ?? 0) + 1);
  return [...d].map(([m, n]) => `${m}:${n}`).join(",");
}

/**
 * Every tool the window offers now. Done is FIRST: a walker that answers
 * in offered order closes the window instead of pumping a tool forever.
 * Each bound is the rulebook's or the reducer's, so a tool never offers a
 * move that would change nothing (docs/futile-options-design.md): no
 * blood past a vampire's capacity (p. 11), nothing below zero.
 */
export function handToolOptions(frame: ChoiceFrame, state: GameState): LegalOption[] {
  const me = state.seats.find((s) => s.id === frame.seat);
  // An ousted player has no window: a mandatory frame with no options is
  // popped, so the effect simply ends.
  if (!me || me.ousted) return [];
  const out: LegalOption[] = [];
  const opt = (answer: string, label: string, params: Record<string, string>): void => {
    out.push({
      id: `choice:${frame.cardName}:${frame.cardId}:${HAND_WINDOW_KEY}:${answer}`,
      kind: "answerChoice",
      label: `${frame.cardName} by hand: ${label}`,
      params,
    });
  };
  const tool = (t: HandTool, target: string | null, delta: number | null): Record<string, string> => ({
    tool: t,
    ...(target !== null ? { target } : {}),
    ...(delta !== null ? { delta: String(delta) } : {}),
  });
  opt("done", "done", { tool: "done" });

  // §14.13: the window that opens after combat ends for "the opposing minion
  // burns N blood or life after combat ends" (Oubliette). It applies that
  // clause and nothing else: the built blood tool on that minion, whose
  // blood is an ally's life (p. 11), up to N in this window. An ally burned
  // at 0 life, or a minion gone, leaves only Done.
  const burnOn = frame.params["burnOn"];
  if (burnOn !== undefined) {
    const m = findMinion(state, burnOn);
    const amount = Number(frame.params["burnAfter"] ?? "0");
    const burned = Number(frame.params["burned"] ?? "0");
    if (m && m.blood > 0 && burned < amount) {
      const what = m.kind === "ally" ? "life" : "blood";
      opt(`blood:${m.id}:-1`, `${m.name} burns 1 ${what} ("the opposing minion burns ${amount} blood or life after combat ends")`, {
        ...tool("blood", m.id, -1),
        afterCombat: "1",
      });
    }
    return out;
  }
  // §14.15: the window a successful bleed opens for Courier's clause. It
  // applies that clause and nothing else, as Oubliette's does: the look at
  // the bled Methuselah's library, then the lock-to-discard. Its other
  // sentence ("-1 intercept when attempting to block a vampire") is the
  // ally's own `hand:use` window's.
  if (frame.params["bled"] !== undefined) {
    const bl = handLookOf(state, frame.cardName);
    if (bl?.whose === "bled") out.push(...bledLookOptions(frame, state, me, bl.count));
    return out;
  }

  const standing = state.seats.filter((s) => !s.ousted);
  for (const s of standing) {
    opt(`pool:${s.id}:+1`, `+1 pool to ${s.id}`, tool("pool", s.id, 1));
    if (s.pool > 0) opt(`pool:${s.id}:-1`, `-1 pool from ${s.id}`, tool("pool", s.id, -1));
  }
  for (const s of standing) {
    if (s.library.length > 0) opt(`draw:${s.id}`, `${s.id} draws a card`, tool("draw", s.id, null));
  }
  for (const s of standing) {
    for (const m of s.minions) {
      // An ally's life is its blood and has no capacity (p. 11).
      if (m.kind !== "vampire" || m.blood < capacityOf(m)) {
        opt(`blood:${m.id}:+1`, `+1 blood to ${m.name}`, tool("blood", m.id, 1));
      }
      if (m.blood > 0) opt(`blood:${m.id}:-1`, `-1 blood from ${m.name}`, tool("blood", m.id, -1));
      if (m.locked) opt(`unlock:${m.id}`, `unlock ${m.name}`, tool("unlock", m.id, null));
      else opt(`lock:${m.id}`, `lock ${m.name}`, tool("lock", m.id, null));
      // §9.4 gap 4: torpor and burning, through the ops a built card uses,
      // so attached cards burn with the minion (p. 11) and a combat it was
      // in ends (p. 30). Torpor is a vampire's, and not one already there
      // or on the way (`sendToTorpor` would change nothing).
      // "Instead, this vampire goes to torpor" (Reform Body): in that card's
      // window, for the vampire whose burn it answers, in torpor or not.
      if (answersBurn(frame, m)) {
        opt(`torpor:${m.id}`, `${m.name} goes to torpor instead of being burned`, tool("torpor", m.id, null));
      } else if (m.kind === "vampire" && !m.inTorpor && !m.torporPending) {
        opt(`torpor:${m.id}`, `send ${m.name} to torpor`, tool("torpor", m.id, null));
      }
      // Offered for a minion whose own card is still being played too: that
      // card then fails as it resolves (owner ruling, §9.5 answer 8).
      opt(`burn:${m.id}`, `burn ${m.name}`, tool("burnMinion", m.id, null));
    }
  }
  // §12.2: the damage its card prints outside a strike, one point a use, up
  // to the printed amount on each minion, so the table can't deal more or
  // other damage than the card says. Not while a combat is on: damage there
  // that isn't a strike enters only through `pushPendingDamage` (§9.5
  // fault 3). Damage "this minion inflicts" needs that minion still in play.
  const dmg = windowDamage(frame);
  const actor = frame.params["actor"];
  if (
    dmg &&
    !state.frames.some((f) => f.kind === "combat") &&
    (!dmg.byMinion || (actor !== undefined && findMinion(state, actor)))
  ) {
    const dealt = dealtIn(frame);
    const kind = dmg.aggravated ? "aggravated damage" : "damage";
    for (const s of standing) {
      for (const m of s.minions) {
        if ((dealt.get(m.id) ?? 0) < dmg.amount) opt(`damage:${m.id}`, `1 ${kind} to ${m.name}`, tool("damage", m.id, 1));
      }
    }
  }
  // §12.6: "does not unlock as normal during their next unlock phase", the
  // one-shot `skipNextUnlock`, only where the window's card prints it. Not
  // on a minion that already has it: setting it again would change nothing.
  if (frame.params["skipUnlock"] === "1") {
    for (const s of standing) {
      for (const m of s.minions) {
        if (m.skipNextUnlock !== true) {
          opt(`skipunlock:${m.id}`, `${m.name} does not unlock as normal next unlock phase`, tool("skipUnlock", m.id, null));
        }
      }
    }
  }
  // §12.10.4: Blind Spot's one pair, only where the window's card prints it
  // and until this copy has set it (derived from the turn frame). "A vampire
  // you control and an ally or younger vampire controlled by your prey";
  // younger than the first chosen vampire, by capacity (p. 5).
  const turn = state.frames.find((f) => f.kind === "turn");
  if (
    handDefOf(state, frame.cardName)?.spotBar === true &&
    turn?.kind === "turn" &&
    !(turn.minionBars ?? []).some((b) => b.card === frame.cardId)
  ) {
    const prey = state.seats.find((s) => s.id === preyOf(state, me.id));
    for (const a of me.minions) {
      if (a.kind !== "vampire" || !prey || prey.id === me.id) continue;
      for (const m of prey.minions) {
        if (m.kind === "vampire" && capacityOf(m) >= capacityOf(a)) continue;
        opt(`spotbar:${a.id}:${m.id}`, `${m.name} can't block or play reaction cards while ${a.name} acts this turn`, {
          ...tool("spotBar", m.id, null),
          acting: a.id,
        });
      }
    }
  }
  // Blood on a vampire in an uncontrolled region ("add 2 blood to a … in
  // your uncontrolled region"): face down to everyone but its owner
  // (p. 14), so another seat's is named by its place.
  for (const s of standing) {
    s.uncontrolled.forEach((u, i) => {
      const who = s.id === me.id ? u.card.name : `vampire ${i + 1} in ${s.id}'s uncontrolled region`;
      const params = (d: number): Record<string, string> => ({ ...tool("blood", u.card.id, d), pile: s.id });
      opt(`blood:${u.card.id}:+1`, `+1 blood to ${who}`, params(1));
      if (u.counters > 0) opt(`blood:${u.card.id}:-1`, `-1 blood from ${who}`, params(-1));
    });
  }
  // Cards in play: a seat's, and those on its minions — never a minion's
  // own ability entry, which is the minion itself.
  for (const s of standing) {
    const entries = [
      ...s.permanents,
      ...s.minions.flatMap((m) => m.attached.filter((p) => !isOwnCard(m, p.card.id))),
    ];
    for (const p of entries) {
      const name = p.card.name;
      if (p.locked) opt(`unlock:${p.card.id}`, `unlock ${name}`, tool("unlock", p.card.id, null));
      else opt(`lock:${p.card.id}`, `lock ${name}`, tool("lock", p.card.id, null));
      opt(`counter:${p.card.id}:+1`, `+1 counter on ${name}`, tool("counter", p.card.id, 1));
      if ((p.counters ?? 0) > 0) {
        opt(`counter:${p.card.id}:-1`, `-1 counter from ${name}`, tool("counter", p.card.id, -1));
      }
      opt(`burncard:${p.card.id}`, `burn ${name}`, tool("burnCard", p.card.id, null));
      // A retainer's life (step 6): only down, as damage takes it; it burns
      // at 0 through the engine's own path.
      if (p.life !== undefined && p.life > 0) opt(`life:${p.card.id}:-1`, `-1 life from ${name}`, tool("life", p.card.id, -1));
    }
  }

  // The Edge (p. 28): the player takes it, or burns it when they hold it.
  if (state.edge !== me.id) opt("edge:take", "take the Edge", tool("takeEdge", me.id, null));
  else opt("edge:burn", "burn the Edge", tool("burnEdge", me.id, null));

  // The live action's own totals, so the ENGINE still decides the block
  // and the bleed (§2). Stealth and intercept matter only while a block
  // can still be declared; the bleed amount until it is burned.
  const af = windowAction(state, frame);
  if (af) {
    if (blockOpen(af)) {
      // Stealth and intercept are ADDED only when needed (p. 26), asked
      // through the helpers `effectsRefusal` asks for a built card, so the
      // two can't drift (docs/hand-play-design.md §9.4). Taking them away
      // is not "adding", and p. 26 says nothing of it.
      const ba = blockAttemptOn(state, af);
      if (stealthNeeded(state, af, ba)) opt("stealth:+1", "+1 stealth", tool("stealth", null, 1));
      opt("stealth:-1", "-1 stealth", tool("stealth", null, -1));
      for (const s of standing) {
        if (s.id === af.actingSeat) continue;
        for (const m of s.minions) {
          if (m.inTorpor) continue;
          if (interceptNeeded(state, af, ba, m.id)) {
            opt(`intercept:${m.id}:+1`, `+1 intercept to ${m.name}`, tool("intercept", m.id, 1));
          }
          opt(`intercept:${m.id}:-1`, `-1 intercept to ${m.name}`, tool("intercept", m.id, -1));
        }
      }
    }
    if (bleedOpen(af, frame)) {
      opt("bleed:+1", "+1 bleed", tool("bleed", null, 1));
      // "+1 bleed (limited)": one limited increase per action (p. 20),
      // asked and recorded as a built modifier's is.
      if (!hasLimitedBleedIncrease(state, af)) {
        opt("bleed:+1:limited", "+1 bleed (limited)", { ...tool("bleed", null, 1), limited: "1" });
      }
      if (currentBleed(state, af) > 0) opt("bleed:-1", "-1 bleed", tool("bleed", null, -1));
    }
  }

  // §9.4 gap 4: the action's outcome, each only while the op it calls
  // would change something, as the built cards' gates are.
  const live = reachableAction(state, frame);
  if (live) {
    const ba = blockAttemptOn(state, live);
    if (unresolved(live)) {
      // "End the action" (p. 27: before block resolution it has neither
      // consequence); an open block attempt is cancelled with it, as
      // Change of Target's is (`ops.endAction`).
      opt("endaction", "end the action", tool("endAction", null, null));
      // "The action fails": not while a block attempt is open, whose
      // failure would send the action back to state A and undo it.
      if (!ba) opt("failaction", "the action fails", tool("failAction", null, null));
    }
    // "That block attempt fails, and the blocking minion cannot attempt to
    // block this action again" (`ops.failBlockAttempt`): only while one is
    // open and nothing has settled it yet.
    if (ba && !ba.forceFail && !ba.cancelled && !ba.asIfUnblocked) {
      const blocker = findMinion(state, ba.blocker);
      opt("blockfails", `${blocker?.name ?? "the blocker"}'s block attempt fails`, tool("blockFails", ba.blocker, null));
    }
    // "Continue the action as if unblocked": the built `continueAsUnblocked`
    // gate — after resolution of a BLOCKED action, by its actor's player
    // (`afterResolutionByActor` and `ifActionBlocked`), once.
    if (
      live.step === "afterResolution" &&
      live.resolvedSuccess === false &&
      live.blockedBy !== null &&
      live.continueUnblocked !== true &&
      live.actingSeat === me.id &&
      findMinion(state, live.acting) !== null
    ) {
      opt("unblocked", "continue the action as if unblocked", tool("unblocked", null, null));
    }
  }

  // "Cancel … as it is played" (p. 7): the card whose as-played window the
  // card was played in, while it is still being played.
  const pend = pendingPlay(state, frame);
  if (pend) opt("cancel", `cancel ${pend.card.name} as it is played`, tool("cancel", pend.card.id, null));

  // The move tool (§9.4 gap 4): each pair through the op or event the
  // engine already moves a card with, so its sight is already declared in
  // `EVENT_SIGHT`. A pair with no such path is not offered.
  out.push(...moveOptions(frame, state, me, standing));

  // Looking at a hand, and showing a card from your own: `CardsRevealed`,
  // which records who saw what (docs/knowledge-design.md). Not offered
  // when every card in it is already known, which would change nothing.
  const known = new Set(state.knowledge?.[me.id] ?? []);
  for (const s of standing) {
    if (s.id === me.id || s.hand.length === 0 || s.hand.every((c) => known.has(c.id))) continue;
    opt(`look:${s.id}`, `look at ${s.id}'s hand`, tool("look", s.id, null));
  }
  // §13.3: the look at a library the window's card prints, its count and
  // whose library read from the text. Not offered while every card it
  // would show is already known, so it is offered once per look.
  // A look at the bled Methuselah's library is offered only in the window
  // the bleed opens (above), never here.
  const look = handLookOf(state, frame.cardName);
  if (look && look.whose !== "bled") {
    for (const s of standing) {
      if (look.whose === "own" && s.id !== me.id) continue;
      if (look.whose === "prey" && s.id !== preyOf(state, me.id)) continue;
      const top = s.library.slice(0, look.count);
      if (top.length === 0 || top.every((c) => known.has(c.id))) continue;
      const cards = top.length === 1 ? "the top card" : `the top ${top.length} cards`;
      const whose = s.id === me.id ? "your" : `${s.id}'s`;
      opt(`looklib:${s.id}`, `look at ${cards} of ${whose} library`, tool("lookLibrary", s.id, top.length));
    }
  }
  // §13.2: the counter the window's card gives a Methuselah, one at a
  // time and never past the cap it prints; and burning one from a seat
  // that has one ("burn the Edge to burn his or her target counter").
  const sc = handDefOf(state, frame.cardName)?.seatCounter;
  if (sc) {
    for (const s of standing) {
      const have = s.counters?.[sc.name]?.count ?? 0;
      const p = (d: number): Record<string, string> => ({ ...tool("seatCounter", s.id, d), counter: sc.name });
      if (sc.cap === undefined || have < sc.cap) opt(`seatcounter:${s.id}:${sc.name}:+1`, `give ${s.id} a ${sc.name} counter`, p(1));
      if (have > 0) opt(`seatcounter:${s.id}:${sc.name}:-1`, `burn a ${sc.name} counter from ${s.id}`, p(-1));
    }
  }
  const others = standing.filter((s) => s.id !== me.id);
  for (const c of me.hand) {
    if (others.length === 0 || others.every((s) => (state.knowledge?.[s.id] ?? []).includes(c.id))) continue;
    opt(`show:${c.id}`, `show ${c.name} to the table`, { ...tool("show", me.id, null), card: c.id });
  }
  // The polling step: "This vampire gets +N votes", one at a time, for the
  // vampire that played the card while it can still cast them (§9.4 gap 1).
  const voter = frame.params["voter"];
  if (voter !== undefined && (pollingOpen(state) || justCalled(state, frame.cardName))) {
    const v = findMinion(state, voter);
    if (v && isReady(v)) opt(`votes:${voter}:+1`, `+1 vote to ${v.name}`, tool("votes", voter, 1));
  }
  // "…to gain 3 votes in that referendum" (Vox Senis): the player's own.
  if (frame.params["ownVotes"] === "1" && pollingOpen(state)) {
    opt(`votes:${me.id}:+1`, `+1 vote to ${me.id}`, tool("votes", me.id, 1));
  }
  combatToolOptions(frame, state, opt, tool);
  return out;
}

// ---------------------------------------------------------------------------
// The combat tools (§9.5 step 4, 0.12.37)
// ---------------------------------------------------------------------------

/** The combat a combat card's window was opened in, while its combatant is
 *  still in it: the innermost combat, which every combat op reaches. */
function windowCombat(
  state: GameState,
  frame: ChoiceFrame,
): { cf: CombatFrame; side: "acting" | "opposing"; m: MinionState } | null {
  const id = frame.params["combatant"];
  if (id === undefined) return null;
  let cf: CombatFrame | null = null;
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "combat") {
      cf = f;
      break;
    }
  }
  if (!cf) return null;
  const side = cf.acting === id ? "acting" : cf.opposing === id ? "opposing" : null;
  const m = findMinion(state, id);
  return side && m ? { cf, side, m } : null;
}

/** The strike a strike card's window is shaping, from the window's params.
 *  `hand`: a hand strike at +`n` (p. 29: melee, so nothing at long range);
 *  `damage`: `n` damage; `dodge`; `ends`: combat ends; `steal`: steal `n`
 *  blood. The floor is where a smaller number would be another kind. */
type StrikeKind = "hand" | "damage" | "dodge" | "ends" | "steal";
const STRIKE_KINDS: readonly StrikeKind[] = ["hand", "damage", "dodge", "ends", "steal"];
const STRIKE_FLOOR: Record<StrikeKind, number> = { hand: 0, damage: 1, dodge: 0, ends: 0, steal: 1 };
const STRIKE_LABEL: Record<StrikeKind, string> = {
  hand: "a hand strike",
  damage: "a damage strike",
  dodge: "a dodge",
  ends: "combat ends",
  steal: "steal blood",
};
const COMBAT_PARAMS = [
  "combatant",
  "window",
  "mode",
  "variant",
  "disciplines",
  "strike",
  "weapon",
  "sk",
  "sn",
  "sr",
  "sa",
  "sf",
  // §14.3: the action the line's "continues as if unblocked" is printed
  // for, and `ub` once the `asIfUnblocked` tool has been used.
  "unblockedIf",
  "ub",
  // §14.4: what the opposing minion burns after combat ends, put on the
  // combat-ends strike at Done.
  "burnAfter",
  // A built strike card played by hand for its maneuver (p. 29): Done holds
  // the strike and makes the maneuver.
  "forManeuver",
];

/** Can the strike that this window shapes still be its minion's? In the
 *  choose strike step, or in the range step for a card played for its
 *  maneuver. The one question for the strike tool and for Done. */
function strikeOpen(frame: ChoiceFrame, cf: CombatFrame, side: "acting" | "opposing"): boolean {
  if (frame.params["strike"] !== "1" || cf.strikes[side] !== null) return false;
  if (cf.step === "chooseStrike") return true;
  return (
    cf.step === "range" && !cf.endedPrematurely && frame.params["forManeuver"] === "1" && cf.committedStrike[side] === null
  );
}

/**
 * "If this vampire was blocked while performing <a non-bleed non-political
 * action>, the action continues as if unblocked" (§14.3): whether the
 * window's combat is the block of an action by its combatant that the
 * line names. The guards are the built `continueAction` rider's (Form of
 * Mist, Torrent), `blockedActionOf`, asked early, so the tool is never
 * offered where the rider would do nothing: the combat came from a block
 * [RTR 19970630], of the action below it, which is still blocked by this
 * combat's opponent, and its actor is the card's minion, never the
 * blocker. The built cards' question, asked in one place (§14.17.12).
 */
function unblockedHolds(state: GameState, cf: CombatFrame, minion: string, cond: HandUnblockedIf): boolean {
  return blockedActionOf(state, cf, minion, cond) !== null;
}

function strikeOf(frame: ChoiceFrame): { kind: StrikeKind; n: number; ranged: boolean; agg: boolean; first: boolean } {
  const kind = (frame.params["sk"] ?? "hand") as StrikeKind;
  return {
    kind: STRIKE_KINDS.includes(kind) ? kind : "hand",
    n: Number(frame.params["sn"] ?? "0"),
    ranged: frame.params["sr"] === "1",
    agg: frame.params["sa"] === "1",
    first: frame.params["sf"] === "1",
  };
}

/** A press printed to last past this round: "1 optional press this combat"
 *  (Form of the Wolf), "each combat", "during that combat". "Only usable
 *  to continue combat" names no span and stays this round. */
const PRESS_ALL_COMBAT = /optional press(?:es)?\b[^.]*?\b(?:this|each|that|the) combat/i;

/** Before strikes resolve: the steps first strike still orders (p. 33). */
const BEFORE_RESOLUTION = new Set(["beforeRange", "range", "beforeStrikes", "chooseStrike"]);

/**
 * The combat tools, offered only in a combat card's window, for its
 * combatant, while the combat goes on (§9.5 step 4). Each credit is handed
 * to the engine, which still decides whether it can be used: a maneuver
 * credit is spent through the range step's own option, which
 * `maneuverBarred` gates; a press through the press step's. Damage is not
 * a tool: a strike's damage is the engine's, from the strike Done hands it.
 */
function combatToolOptions(
  frame: ChoiceFrame,
  state: GameState,
  opt: (answer: string, label: string, params: Record<string, string>) => void,
  tool: (t: HandTool, target: string | null, delta: number | null) => Record<string, string>,
): void {
  const wc = windowCombat(state, frame);
  if (!wc) {
    // A card played in a combat by a minion not in it ("Lock this reacting
    // vampire and end combat", Legacy of Power, §9.6 pattern D): only
    // "combat ends", and only when that combat is the innermost frame, so
    // nothing played in an action inside it reaches out to it.
    if (frame.params["combatant"] !== undefined) return;
    for (let i = state.frames.length - 1; i >= 0; i--) {
      const f = state.frames[i]!;
      if (f.kind === "choice" || f.kind === "cardPlay") continue;
      if (f.kind === "combat" && f.step !== "endOfRound" && !f.endedPrematurely) {
        opt("endcombat", "combat ends", tool("endCombat", null, null));
      }
      break;
    }
    return;
  }
  const { cf, side, m } = wc;
  if (cf.step === "endOfRound" || cf.endedPrematurely) return;
  // The card's own strike, while it can still be the strike (p. 30).
  if (strikeOpen(frame, cf, side)) {
    const s = strikeOf(frame);
    // "Strikes that are not hand strikes cannot be used this round" (Immortal
    // Grapple) and the combat-ends bars hold for a strike by hand too.
    const kinds = cf.handStrikesOnly ? (["hand"] as const) : STRIKE_KINDS;
    for (const k of kinds) {
      if (k === s.kind || (k === "ends" && combatEndsBarred(state, cf, side))) continue;
      opt(`strike:kind:${k}`, `the strike is ${STRIKE_LABEL[k]}`, tool("strike", `kind:${k}`, null));
    }
    if (s.kind === "hand" || s.kind === "damage" || s.kind === "steal") {
      opt("strike:amount:+1", "+1 to the strike", tool("strike", "amount", 1));
      if (s.n > STRIKE_FLOOR[s.kind]) opt("strike:amount:-1", "-1 to the strike", tool("strike", "amount", -1));
    }
    // A melee weapon's strike is never ranged (p. 29).
    const melee = m.attached.some((p) => p.card.id === frame.params["weapon"] && p.tags.includes("melee"));
    if ((s.kind === "damage" || s.kind === "steal") && !melee) {
      opt("strike:ranged", s.ranged ? "the strike is not ranged" : "the strike is ranged", tool("strike", "ranged", s.ranged ? -1 : 1));
    }
    if (s.kind === "hand" || s.kind === "damage") {
      opt("strike:aggravated", s.agg ? "the damage is not aggravated" : "the damage is aggravated", tool("strike", "aggravated", s.agg ? -1 : 1));
    }
    opt("strike:first", s.first ? "no first strike" : "with first strike", tool("strike", "first", s.first ? -1 : 1));
    // §14.3: "As above [Strike: combat ends], and if this vampire was
    // blocked while performing a non-bleed non-political action, the action
    // continues as if unblocked" — beside the combat-ends strike only, once.
    const cond = frame.params["unblockedIf"] as HandUnblockedIf | undefined;
    if (cond && s.kind === "ends" && frame.params["ub"] !== "1" && unblockedHolds(state, cf, m.id, cond)) {
      opt("asifunblocked", "after combat ends, the action continues as if unblocked", tool("asIfUnblocked", m.id, null));
    }
  }
  const who = m.name;
  opt(`maneuver:${m.id}`, `an optional maneuver for ${who} this combat`, tool("maneuver", m.id, null));
  opt(`press:${m.id}`, `an optional press for ${who} this round`, tool("press", m.id, null));
  // "With an optional press" is this round only (owner, §9.5 answer 11);
  // a press that lasts is offered only when the card prints one that does.
  const def = handDefOf(state, frame.cardName);
  if (def && PRESS_ALL_COMBAT.test(def.text)) {
    opt(`press:${m.id}:combat`, `an optional press for ${who} this combat`, tool("pressCombat", m.id, null));
  }
  // p. 32: additional strikes come in the normal strike pair, and a minion
  // barred from them (Target Head) gets none; one "(limited)" each round.
  if (cf.strikeRound === "normal" && !cf.noAdditionalStrikes?.[side]) {
    opt(`strikes:${m.id}:+1`, `an additional strike for ${who}`, tool("additionalStrike", m.id, 1));
    if (!cf.usedLimitedAddl[side]) {
      opt(`strikes:${m.id}:+1:limited`, `an additional strike (limited) for ${who}`, {
        ...tool("additionalStrike", m.id, 1),
        limited: "1",
      });
    }
  }
  // Strength, this round or this combat, for either combatant ("the
  // opposing minion gets -1 strength"); never below 0.
  for (const id of [cf.acting, cf.opposing]) {
    const x = findMinion(state, id);
    if (!x) continue;
    const s = id === cf.acting ? "acting" : "opposing";
    const now = x.strength + cf.strengthBonus[s] + cf.strengthBonusRound[s];
    for (const scope of ["round", "combat"] as const) {
      const span = scope === "round" ? "this round" : "this combat";
      opt(`strength:${id}:+1:${scope}`, `+1 strength to ${x.name} ${span}`, { ...tool("strength", id, 1), scope });
      if (now > 0) opt(`strength:${id}:-1:${scope}`, `-1 strength to ${x.name} ${span}`, { ...tool("strength", id, -1), scope });
    }
  }
  // Prevention: only the minion taking damage prevents it (p. 31), only
  // while it is pending, and not damage the card's Disciplines can't touch.
  const pd = cf.pendingDamage[0];
  if (cf.step === "damageResolution" && pd && pd.minion === m.id) {
    const discs = (frame.params["disciplines"] ?? "").split(",").filter((d) => d !== "");
    if (!discs.some((d) => pd.noPreventBy?.includes(d))) {
      opt(`prevent:${m.id}:+1`, `prevent 1 damage to ${who}`, tool("prevent", m.id, 1));
    }
  }
  if (BEFORE_RESOLUTION.has(cf.step) && !cf.firstStrikeRound?.[side]) {
    opt(`firststrike:${m.id}`, `${who} gets first strike this round`, tool("firstStrike", m.id, null));
  }
  // "Set the range for this round": before it is determined (p. 29), and
  // only once a round, as "that effect has priority" [PIB 20120214]. Both
  // ranges, the current one too: setting it skips Determine Range, so
  // close set at close still stops a maneuver to long [RTR 19970630]
  // (Cailean). Hand play §14.17.5.
  if (cf.step === "beforeRange" && !rangeAlreadySet(cf)) {
    for (const to of ["close", "long"] as const) {
      opt(`range:${to}`, `set the range to ${to} for this round (no maneuvers)`, tool("range", to, null));
    }
  }
  opt("endcombat", "combat ends", tool("endCombat", null, null));
}

/** The play a combat op reads (`chooseCardStrike`, `grantPress`), rebuilt
 *  from the window: the card's own play was popped as it resolved. */
function rebuiltPlay(frame: ChoiceFrame, minion: string): CardPlayFrame {
  const variant = frame.params["variant"];
  const mode = frame.params["mode"];
  return {
    kind: "cardPlay",
    card: { id: frame.cardId, name: frame.cardName },
    seat: frame.seat,
    minion,
    mode: mode === "basic" || mode === "superior" ? mode : null,
    params: variant !== undefined ? { variant } : {},
    asAction: false,
    isMaster: false,
    isCombat: true,
    isReaction: false,
    isStrike: frame.params["strike"] === "1",
    isFrenzy: false,
    requires: [],
    paid: { blood: 0, pool: 0 },
    canceled: false,
    cycle: newCycle([]),
  };
}

/** Done in a strike card's window: the strike it shaped, through the op a
 *  built strike card uses, while it can still be this minion's strike. */
function submitStrike(frame: ChoiceFrame, ops: EngineOps): void {
  const wc = windowCombat(ops.state, frame);
  if (!wc || !strikeOpen(frame, wc.cf, wc.side)) return;
  const forManeuver = wc.cf.step === "range";
  const s = strikeOf(frame);
  const first = s.first ? { firstStrike: true } : {};
  const params: CardStrikeParams =
    s.kind === "hand"
      ? {
          handBonus: s.n,
          // A weapon played by hand strikes for strength, but not by hand.
          ...(frame.params["weapon"] === undefined ? { handStrike: true } : {}),
          ...(s.agg ? { aggravated: true } : {}),
          ...first,
        }
      : s.kind === "damage"
        ? { damage: s.n, ...(s.ranged ? { ranged: true } : {}), ...(s.agg ? { aggravated: true } : {}), ...first }
        : s.kind === "dodge"
          ? { dodge: true, ...first }
          : s.kind === "ends"
            ? { combatEnds: true, ...first }
            : { stealBlood: s.n, ...(s.ranged ? { ranged: true } : {}), ...first };
  // §14.4: "As above [Strike: combat ends], and the opposing minion burns 1
  // blood or life after combat ends (even at long range)". It rides the
  // combat-ends strike only, and is queued as that strike RESOLVES undodged
  // [LSJ 19980526], never here: the engine's `burnWindow` rider then opens
  // this card's window for its player once combat has ended.
  const riders: AfterCombatRider[] = [];
  const burn = Number(frame.params["burnAfter"] ?? "0");
  if (burn > 0 && s.kind === "ends") {
    const foe = wc.side === "acting" ? wc.cf.opposing : wc.cf.acting;
    riders.push({
      kind: "burnWindow",
      minion: foe,
      seat: frame.seat,
      cardId: frame.cardId,
      name: frame.cardName,
      key: HAND_WINDOW_KEY,
      params: { card: frame.cardName, ...afterCombatParams({ minion: foe, amount: burn, burned: 0 }) },
    });
  }
  // §14.3: the built Torrent's rider, no blood, no stealth, on the
  // combat-ends strike beside `burnWindow`: queued only as that strike
  // RESOLVES (§14.17.2), and a dodge doesn't cancel it (p. 33). Re-derived
  // here, not trusted from the click. The engine still asks, after combat
  // ends, that the action is blocked and its actor ready; a new combat drops
  // it [LSJ 19980109].
  const cond = frame.params["unblockedIf"] as HandUnblockedIf | undefined;
  if (cond && frame.params["ub"] === "1" && s.kind === "ends" && unblockedHolds(ops.state, wc.cf, wc.m.id, cond)) {
    riders.push({ kind: "continueAction", minion: wc.m.id, bloodCost: 0, stealth: 0 });
  }
  if (riders.length) params.ridersOnResolve = riders;
  // A weapon played by hand strikes as that weapon (step 6).
  const weapon = frame.params["weapon"];
  const play = rebuiltPlay(frame, wc.m.id);
  ops.chooseCardStrike(play, weapon !== undefined ? { ...params, weaponCard: weapon } : params);
  if (forManeuver) ops.maneuverWithChosenStrike(play);
}

/** The window's combat params after a strike tool: what the re-raised
 *  window carries. A new kind starts at its floor, plain. */
function nextCombatParams(frame: ChoiceFrame, choice: Extract<LegalOption, { kind: "answerChoice" }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of COMBAT_PARAMS) {
    const v = frame.params[k];
    if (v !== undefined) out[k] = v;
  }
  // §14.3: marked for Done, which queues the rider.
  if (choice.params["tool"] === "asIfUnblocked") out["ub"] = "1";
  if (choice.params["tool"] !== "strike") return out;
  const aspect = choice.params["target"] ?? "";
  const delta = Number(choice.params["delta"] ?? "0");
  if (aspect.startsWith("kind:")) {
    const k = aspect.slice("kind:".length) as StrikeKind;
    out["sk"] = k;
    out["sn"] = String(STRIKE_FLOOR[k] ?? 0);
    delete out["sr"];
    delete out["sa"];
    // The clause rides the combat-ends strike only ("As above, and …").
    delete out["ub"];
  } else if (aspect === "amount") {
    out["sn"] = String(Number(out["sn"] ?? "0") + delta);
  } else {
    const key = aspect === "ranged" ? "sr" : aspect === "aggravated" ? "sa" : "sf";
    if (delta > 0) out[key] = "1";
    else delete out[key];
  }
  return out;
}

/**
 * The move tool's options (docs/hand-play-design.md §9.4 gap 4): one per
 * (card, destination) pair that has a path the engine already uses.
 * `hand:move:<card>:<zone>`, where a card in a pile its player may not
 * read is named by what they may know of it: a hand by its place, their
 * own library and crypt by name (a search), a library or crypt by its top,
 * a hand at random. Each option's params carry the seat whose pile it is
 * (`target`), `from` and `to`, and the card or the name.
 *
 * | From | To | Path |
 * | --- | --- | --- |
 * | your hand | ash heap | `ops.discardFromHand`, no replacement (p. 7) |
 * | your hand | bottom of your library | `ops.buryInLibrary` |
 * | your hand | top of your library | `ops.buryInLibrary`, then `ops.moveLibraryCardTo` (position 0) |
 * | another hand, by place or at random | its ash heap | `ops.discardFromHand` (`ops.randomIndex`) |
 * | your library, by name | your hand | `CardSearchedToHand`, then `ops.shuffleLibrary` (p. 14) |
 * | your library, by name | its top, revealed | `ops.shuffleLibrary`, `ops.moveLibraryCardTo`, `LibraryTopRevealed` |
 * | the top of any library | its ash heap | `LibraryTopBurned` |
 * | a library card in your ash heap | your hand | `ops.takeFromAshHeap` |
 * | a library card in your ash heap | top, bottom, or shuffled into your library | `ops.ashToLibrary` (and `ops.shuffleLibrary`) |
 * | any card in any ash heap | out of the game | `ops.removeFromAshHeap` |
 * | your crypt, by name | your uncontrolled region | `CryptCardSearched`, then `CryptShuffled` (p. 14) |
 * | the top of your crypt | your uncontrolled region | `ops.drawFromCrypt` |
 * | the top of any crypt | out of the game | `ops.removeTopOfCryptFromGame` |
 * | a card in any uncontrolled region | out of the game | `ops.removeUncontrolledFromGame` |
 *
 * Not offered, because no path exists: an uncontrolled vampire back to a
 * crypt, a card from a hand out of the game, a library card onto a minion
 * or into play (step 6), and a minion in play to an uncontrolled region.
 */
function moveOptions(
  frame: ChoiceFrame,
  state: GameState,
  me: GameState["seats"][number],
  standing: ReadonlyArray<GameState["seats"][number]>,
): LegalOption[] {
  const out: LegalOption[] = [];
  const move = (
    key: string,
    label: string,
    pile: SeatId,
    from: HandZone,
    to: HandZone,
    extra: Record<string, string> = {},
  ): void => {
    out.push({
      id: `choice:${frame.cardName}:${frame.cardId}:${HAND_WINDOW_KEY}:move:${key}:${to}`,
      kind: "answerChoice",
      label: `${frame.cardName} by hand: ${label}`,
      params: { tool: "move", target: pile, from, to, ...extra },
    });
  };
  // Hands. Your own by name; another's by place, since its player may not
  // read it; any at random.
  for (const c of me.hand) {
    move(c.id, `discard ${c.name}`, me.id, "hand", "ashHeap", { card: c.id });
    move(c.id, `put ${c.name} on top of your library`, me.id, "hand", "libraryTop", { card: c.id });
    move(c.id, `put ${c.name} on the bottom of your library`, me.id, "hand", "libraryBottom", { card: c.id });
  }
  for (const s of standing) {
    if (s.id === me.id) continue;
    s.hand.forEach((c, i) => {
      move(c.id, `${s.id} discards card ${i + 1} of their hand`, s.id, "hand", "ashHeap", { card: c.id });
    });
  }
  for (const s of standing) {
    if (s.hand.length > 0) move(`random:${s.id}`, `${s.id} discards a card at random`, s.id, "hand", "ashHeap", { random: "1" });
  }
  // Libraries: a search of your own, by name; the top of any.
  for (const name of namesIn(me.library)) {
    move(`library:${name}`, `search your library for ${name}`, me.id, "library", "hand", { name });
    move(`library:${name}`, `search your library for ${name} and reveal it on top`, me.id, "library", "libraryTop", {
      name,
    });
  }
  for (const s of standing) {
    if (s.library.length > 0) {
      move(`top:${s.id}`, `burn the top card of ${s.id}'s library`, s.id, "library", "ashHeap", { top: "1" });
      // §13.3: "show it to all players" (Reliquary: Biague).
      move(`top:${s.id}`, `reveal the top card of ${s.id}'s library to the table`, s.id, "library", "libraryTop", {
        top: "1",
      });
    }
  }
  // §13.3: "move that card to the bottom of your library" (Kurt Densch).
  // Only your own, and only where the move changes the order.
  if (me.library.length > 1) {
    move(`top:${me.id}`, "put the top card of your library on the bottom", me.id, "library", "libraryBottom", {
      top: "1",
    });
  }
  // Ash heaps: public (p. 16), so every card by name. A library card of
  // your own goes back; any card in any ash heap can leave the game.
  for (const c of me.ashHeap ?? []) {
    if (c.crypt) continue;
    move(c.id, `take ${c.name} from your ash heap into your hand`, me.id, "ashHeap", "hand", { card: c.id });
    move(c.id, `put ${c.name} on top of your library`, me.id, "ashHeap", "libraryTop", { card: c.id });
    move(c.id, `put ${c.name} on the bottom of your library`, me.id, "ashHeap", "libraryBottom", { card: c.id });
    move(c.id, `shuffle ${c.name} into your library`, me.id, "ashHeap", "library", { card: c.id });
  }
  for (const s of standing) {
    for (const c of s.ashHeap ?? []) {
      move(c.id, `remove ${c.name} in ${s.id}'s ash heap from the game`, s.id, "ashHeap", "removed", { card: c.id });
    }
  }
  // Crypts and uncontrolled regions.
  for (const name of namesIn(me.crypt)) {
    move(`crypt:${name}`, `search your crypt for ${name}`, me.id, "crypt", "uncontrolled", { name });
  }
  if (me.crypt.length > 0) {
    move(`cryptTop:${me.id}`, "draw a vampire from your crypt", me.id, "crypt", "uncontrolled", { top: "1" });
  }
  for (const s of standing) {
    if (s.crypt.length > 0) {
      move(`cryptTop:${s.id}`, `remove the top card of ${s.id}'s crypt from the game`, s.id, "crypt", "removed", {
        top: "1",
      });
    }
    s.uncontrolled.forEach((u, i) => {
      const who = s.id === me.id ? u.card.name : `vampire ${i + 1} in ${s.id}'s uncontrolled region`;
      move(u.card.id, `remove ${who} from the game`, s.id, "uncontrolled", "removed", { card: u.card.id });
    });
  }
  return out;
}

/** One move, through its path (see `moveOptions`). */
function applyMove(choice: Extract<LegalOption, { kind: "answerChoice" }>, ops: EngineOps): void {
  const p = choice.params;
  const pile = p["target"];
  if (pile === undefined) return;
  const seat = ops.state.seats.find((s) => s.id === pile);
  if (!seat) return;
  const from = p["from"] as HandZone;
  const to = p["to"] as HandZone;
  const card = p["card"];
  switch (from) {
    case "hand": {
      const id =
        p["random"] === "1" ? seat.hand[ops.randomIndex(seat.hand.length)]?.id : seat.hand.find((c) => c.id === card)?.id;
      if (id === undefined) return;
      if (to === "ashHeap") ops.discardFromHand(pile, id, false);
      else if (to === "libraryBottom") ops.buryInLibrary(pile, id);
      else if (to === "libraryTop") {
        // To the bottom, then to the top: two moves the engine already
        // makes, each seen by name by its owner only.
        ops.buryInLibrary(pile, id);
        ops.moveLibraryCardTo(pile, id, 0);
      }
      return;
    }
    case "library": {
      if (p["top"] === "1") {
        const top = seat.library[0];
        // §14.15: "lock the Courier to discard that card": the lock is the
        // cost, paid first, and only for the card the look showed, still on
        // top (`bledLookOptions`).
        const lock = p["lock"];
        if (lock !== undefined) {
          const courier = findMinion(ops.state, lock);
          if (!top || top.id !== card || !courier || courier.locked || to !== "ashHeap") return;
          ops.emit({ type: "MinionLocked", minion: courier.id });
        }
        if (top && to === "ashHeap") ops.emit({ type: "LibraryTopBurned", seat: pile, cardId: top.id, name: top.name });
        // §13.3: shown to the table where it is, and moved unseen to the
        // bottom (`LibraryCardMoved` names no card).
        if (top && to === "libraryTop") ops.emit({ type: "LibraryTopRevealed", seat: pile, name: top.name });
        if (top && to === "libraryBottom") ops.moveLibraryCardTo(pile, top.id, seat.library.length - 1);
        return;
      }
      const found = seat.library.find((c) => c.name === p["name"]);
      // "Searching can result in not finding the card" (p. 14); the search
      // is shuffled afterwards either way.
      if (found && to === "hand") {
        ops.emit({ type: "CardSearchedToHand", seat: pile, cardId: found.id, name: found.name, hidden: true });
      }
      ops.shuffleLibrary(pile);
      // "Search your library for a minion card (shuffle afterward), reveal
      // it, and move it to the top of your library" (Scarlet Lore): after
      // the shuffle, so the shuffle can't bury it again.
      if (found && to === "libraryTop") {
        ops.moveLibraryCardTo(pile, found.id, 0);
        ops.emit({ type: "LibraryTopRevealed", seat: pile, name: found.name });
      }
      return;
    }
    case "ashHeap":
      if (card === undefined) return;
      if (to === "removed") ops.removeFromAshHeap(pile, card);
      else if (to === "hand") ops.takeFromAshHeap(pile, card);
      else if (to === "libraryTop") ops.ashToLibrary(pile, card, "top");
      else if (to === "libraryBottom") ops.ashToLibrary(pile, card, "bottom");
      else if (to === "library") {
        ops.ashToLibrary(pile, card, "top");
        ops.shuffleLibrary(pile);
      }
      return;
    case "crypt": {
      if (p["top"] === "1") {
        if (to === "uncontrolled") ops.drawFromCrypt(pile);
        else if (to === "removed") ops.removeTopOfCryptFromGame(pile);
        return;
      }
      const found = seat.crypt.find((c) => c.name === p["name"]);
      if (found && to === "uncontrolled") {
        // "Show it to all players and place it face down in your
        // uncontrolled region": the built search's two events.
        ops.emit({ type: "CryptCardSearched", seat: pile, minion: found.id, name: found.name });
      }
      ops.emit({ type: "CryptShuffled", seat: pile });
      return;
    }
    case "uncontrolled":
      if (card !== undefined && to === "removed") ops.removeUncontrolledFromGame(pile, card);
      return;
    default:
      return;
  }
}

/** The block attempt underway on this action, if any. */
function blockAttemptOn(state: GameState, af: ActionFrame): BlockAttemptFrame | null {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "blockAttempt" && f.actionId === af.actionId) return f;
  }
  return null;
}

/** A referendum is in its polling step, where votes can still be cast. */
function pollingOpen(state: GameState): boolean {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind === "referendum") return f.step === "polling";
  }
  return false;
}

/** A referendum that this card called with another card's text has begun, and
 *  no terms are chosen yet: "this vampire gains 2 votes in that first
 *  referendum" (Charming Lobby). */
function justCalled(state: GameState, card: string): boolean {
  return state.frames.some((f) => f.kind === "referendum" && f.step === "terms" && f.calledThrough === card);
}

/** One tool use: its public log line, then its own state event. */
export function applyHandTool(
  frame: ChoiceFrame,
  choice: Extract<LegalOption, { kind: "answerChoice" }>,
  ops: EngineOps,
): void {
  const t = choice.params["tool"];
  if (t === "done" || t === undefined) {
    // A strike card's Done hands its strike to the engine (§9.5 step 4).
    if (t === "done" && frame.params["strike"] === "1") submitStrike(frame, ops);
    return;
  }
  const tool = t as HandTool;
  const target = choice.params["target"];
  const delta = Number(choice.params["delta"] ?? "0");
  // The window stays open until Done. Raised again BEFORE the tool acts,
  // so a choice the tool itself raises (a draw a store may supply) sits
  // above it and is asked first — choice frames are a stack.
  const voter = frame.params["voter"];
  const pending = frame.params["pending"];
  const damage = windowDamage(frame);
  const dealt = tool === "damage" && target ? dealtAfter(frame, target) : frame.params["dealt"];
  // §14.13: the after-combat window keeps its minion, its bound and its tally.
  const burnOn = frame.params["burnOn"];
  const afterCombat =
    burnOn !== undefined
      ? {
          minion: burnOn,
          amount: Number(frame.params["burnAfter"] ?? "0"),
          burned: Number(frame.params["burned"] ?? "0") + (tool === "blood" && target === burnOn ? 1 : 0),
        }
      : undefined;
  // §14.15: the bleed's window keeps the bled Methuselah, and the look
  // latches it on the card it shows (`bledLookOptions`).
  const bledSeat = frame.params["bled"];
  const looked =
    frame.params["bledLooked"] ??
    (tool === "lookLibrary" && bledSeat !== undefined && target === bledSeat
      ? ops.state.seats.find((s) => s.id === bledSeat)?.library[0]?.id
      : undefined);
  raiseHandWindow(ops, {
    seat: frame.seat,
    cardName: frame.cardName,
    cardId: frame.cardId,
    actionId: frame.params["actionId"] ?? null,
    beforeBurn: frame.params["beforeBurn"] === "1",
    ...(bledSeat !== undefined ? { bled: { seat: bledSeat, ...(looked !== undefined ? { looked } : {}) } } : {}),
    ...(voter !== undefined ? { voter } : {}),
    ownVotes: frame.params["ownVotes"] === "1",
    ...(frame.params["burning"] !== undefined ? { burning: frame.params["burning"] } : {}),
    ...(pending !== undefined ? { pending } : {}),
    // The damage tool's bound and tally, and whose damage it is (§12.2).
    actor: frame.params["actor"] ?? null,
    ...(damage ? { damage } : {}),
    ...(dealt ? { dealt } : {}),
    skipUnlock: frame.params["skipUnlock"] === "1",
    // A built card's window still names the text the tools can't do.
    ...(frame.params["cantDo"] !== undefined ? { cantDo: frame.params["cantDo"] } : {}),
    ...(afterCombat ? { afterCombat } : {}),
    // A combat card's window keeps its combatant and the strike it is
    // shaping, which a strike tool changes (§9.5 step 4).
    ...(frame.params["combatant"] !== undefined ? { combat: nextCombatParams(frame, choice) } : {}),
  });
  // A move's line names zones and the seat whose pile it is, never the
  // card, unless the card was public where it came from (an ash heap);
  // the move's own event names it to whoever saw it (`EVENT_SIGHT`). A
  // card burned or cancelled is named too: it was face up in play or being
  // played, and once gone the log could not find its name any more.
  const p = choice.params;
  const fromAsh =
    tool === "move" && p["from"] === "ashHeap"
      ? ops.state.seats.find((s) => s.id === target)?.ashHeap?.find((c) => c.id === p["card"])?.name
      : tool === "burnMinion" && target
        ? findMinion(ops.state, target)?.name
        : (tool === "burnCard" || tool === "life") && target
          ? inPlayEntryName(ops.state, target)
          : tool === "cancel"
            ? ops.state.frames.find((f): f is CardPlayFrame => f.kind === "cardPlay" && f.card.id === target)?.card
                .name
            : undefined;
  ops.emit({
    type: "HandToolUsed",
    seat: frame.seat,
    card: frame.cardName,
    tool,
    ...(target !== undefined ? { target } : {}),
    ...(delta !== 0 ? { delta } : {}),
    ...(tool === "move" ? { from: p["from"] as HandZone, to: p["to"] as HandZone } : {}),
    ...(fromAsh !== undefined ? { name: fromAsh } : {}),
    ...(tool === "seatCounter" && p["counter"] !== undefined ? { name: p["counter"] } : {}),
    ...(p["pile"] !== undefined ? { pile: p["pile"] } : {}),
    ...(p["random"] === "1" ? { random: true as const } : {}),
    ...(tool === "strength" ? { scope: p["scope"] === "combat" ? ("combat" as const) : ("round" as const) } : {}),
    ...(tool === "additionalStrike" && p["limited"] === "1" ? { limited: true as const } : {}),
    ...(p["afterCombat"] === "1" ? { afterCombat: true as const } : {}),
  });
  const source = frame.cardName;
  switch (tool) {
    case "pool":
      if (!target) return;
      ops.emit(
        delta > 0
          ? { type: "PoolGained", seat: target, amount: delta }
          : { type: "PoolBurned", seat: target, amount: -delta },
      );
      return;
    case "blood":
      if (!target) return;
      // A vampire in an uncontrolled region holds its blood as counters
      // (p. 36): the event the built cards add them with, both ways.
      if (p["pile"] !== undefined) {
        ops.emit({ type: "UncontrolledBloodAdded", seat: p["pile"], minion: target, amount: delta });
        return;
      }
      ops.emit(
        delta > 0
          ? { type: "BloodGained", minion: target, amount: delta }
          : { type: "BloodBurned", minion: target, amount: -delta },
      );
      return;
    case "lock":
    case "unlock": {
      if (!target) return;
      const isMinion = ops.state.seats.some((s) => s.minions.some((m) => m.id === target));
      if (isMinion) {
        ops.emit({ type: tool === "lock" ? "MinionLocked" : "MinionUnlocked", minion: target });
      } else {
        ops.emit({ type: tool === "lock" ? "PermanentLocked" : "PermanentUnlocked", cardId: target });
      }
      return;
    }
    case "counter":
      if (!target) return;
      ops.emit({ type: "CountersChanged", cardId: target, delta });
      return;
    case "draw":
      if (!target) return;
      // The engine's own draw, so a store that supplies draws is honoured.
      ops.drawCards(target, 1);
      return;
    case "stealth":
    case "intercept":
    case "bleed": {
      // Offered only while `blockOpen` / `bleedOpen` held; the choice was
      // validated against those options, so the frame is the same one.
      const af = windowAction(ops.state, frame);
      if (!af) return;
      if (tool === "stealth") {
        ops.emit({ type: "StealthModified", actionId: af.actionId, delta, source });
      } else if (tool === "intercept") {
        if (!target) return;
        ops.emit({ type: "InterceptModified", actionId: af.actionId, minion: target, delta, source });
      } else {
        // Plain: the card's own printed amount (an action card's bleed),
        // not p. 10's one limited bonus. Limited: a "+1 bleed (limited)"
        // modifier, which `hasLimitedBleedIncrease` then sees, both ways.
        const limited = choice.params["limited"] === "1";
        ops.emit({ type: "BleedAmountModified", actionId: af.actionId, delta, source, limited });
      }
      return;
    }
    case "votes":
      // Offered only in the polling step, for the card's own vampire; the
      // grant sits on the referendum frame, as `modifyVotes`'s does.
      if (!target) return;
      ops.grantVotes(
        target === voter ? { minion: target } : { seat: frame.seat, card: frame.cardId, name: frame.cardName },
        delta,
      );
      return;
    // §9.4 gap 4. Each was offered only while `reachableAction` held, so
    // the innermost action and block attempt the ops reach are the
    // window's own: nothing between the option and here moved them.
    case "endAction":
      ops.endAction();
      return;
    case "failAction":
      ops.failAction();
      return;
    case "blockFails":
      ops.failBlockAttempt();
      return;
    case "unblocked":
      ops.continueActionAsUnblocked();
      return;
    case "cancel": {
      // The window was raised again above the card being played, so that
      // card's play is named rather than read off the top of the stack;
      // the canceller is this card's player (Johannes Castelein reads it).
      const cp = ops.state.frames.find(
        (f): f is CardPlayFrame => f.kind === "cardPlay" && f.card.id === target && !f.canceled,
      );
      if (cp) ops.cancelPendingCard(false, cp, frame.seat);
      return;
    }
    case "takeEdge":
      ops.takeEdge(frame.seat);
      return;
    case "burnEdge":
      ops.burnEdge(frame.seat);
      return;
    case "torpor": {
      const m = target ? findMinion(ops.state, target) : null;
      if (!m) return;
      if (answersBurn(frame, m)) ops.replaceBurn(m.id, 0);
      else ops.sendToTorpor(m.id);
      return;
    }
    case "burnMinion":
      if (target) ops.burnMinion(target);
      return;
    case "burnCard":
      if (target) ops.burnPermanent(target);
      return;
    case "life":
      if (target) ops.burnRetainerLife(target, 1);
      return;
    case "damage":
      // Offered only within the printed bound, outside combat (§12.2):
      // "this minion inflicts" carries the minion as its source; any other
      // damage is environmental (p. 31). Mended, or torpor, by the engine.
      if (target && damage) {
        const source = damage.byMinion ? (frame.params["actor"] ?? null) : null;
        ops.applyDamageOutsideCombat(target, 1, damage.aggravated === true, source);
      }
      return;
    case "skipUnlock": {
      // §12.6: the one-shot form a built card sets (Stolen Police Cruiser),
      // spent by the unlock sweep; a stun counter is untouched.
      const m = target ? findMinion(ops.state, target) : null;
      if (m) m.skipNextUnlock = true;
      return;
    }
    case "spotBar": {
      // §12.10.4: the pair goes on the turn frame through its reducer.
      const acting = p["acting"];
      if (!target || !acting || !findMinion(ops.state, target) || !findMinion(ops.state, acting)) return;
      ops.emit({ type: "MinionBarredThisTurn", acting, minion: target, card: frame.cardId, name: frame.cardName });
      return;
    }
    case "move":
      applyMove(choice, ops);
      return;
    case "look": {
      const seat = ops.state.seats.find((s) => s.id === target);
      const hand = seat ? handCards(seat) : [];
      if (hand.length > 0) {
        ops.emit({ type: "CardsRevealed", to: frame.seat, cards: hand.map((c) => c.id) });
      }
      return;
    }
    case "seatCounter": {
      // §13.2: on the seat, with the card that gave it and who applied it.
      const name = p["counter"];
      if (!target || !name) return;
      ops.emit({ type: "SeatCounterChanged", seat: target, name, delta, card: frame.cardName, by: frame.seat });
      return;
    }
    case "lookLibrary": {
      // §13.3: recorded as seen, then named in a choice only this seat is
      // asked. The frame carries the pile and the count, never the names,
      // so no other seat's view of the frame shows them.
      const seat = ops.state.seats.find((s) => s.id === target);
      const top = seat?.library.slice(0, delta) ?? [];
      if (!seat || top.length === 0) return;
      ops.emit({ type: "CardsRevealed", to: frame.seat, cards: top.map((c) => c.id) });
      ops.raiseChoice({
        seat: frame.seat,
        cardName: frame.cardName,
        cardId: frame.cardId,
        key: HAND_LOOK_KEY,
        params: { pile: seat.id, count: String(top.length) },
      });
      return;
    }
    case "show": {
      // "Show it to all players": one look per other seat, so each records
      // that it saw the card (docs/knowledge-design.md).
      const shown = p["card"];
      if (shown === undefined) return;
      for (const s of ops.state.seats) {
        if (s.id === frame.seat || s.ousted) continue;
        ops.emit({ type: "CardsRevealed", to: s.id, cards: [shown] });
      }
      return;
    }
    // §9.5 step 4. Each was offered only while `windowCombat` held, so the
    // combat the ops reach is the window's own.
    case "strike":
    case "asIfUnblocked":
      // Shapes the strike the re-raised window carries; Done submits it,
      // and with it the as-if-unblocked rider (§14.3).
      return;
    case "maneuver":
      if (target) ops.grantManeuverCreditTo(target);
      return;
    case "press":
      if (target) ops.grantPress(rebuiltPlay(frame, target));
      return;
    case "pressCombat":
      if (target) ops.grantCombatPressToMinion(target);
      return;
    case "additionalStrike":
      if (target) ops.grantAdditionalStrikeTo(target, 1, p["limited"] === "1");
      return;
    case "strength":
      if (!target) return;
      if (p["scope"] === "combat") ops.addCombatStrengthTo(target, delta);
      else ops.addRoundStrengthTo(target, delta);
      return;
    case "prevent":
      if (target) {
        const requires = (frame.params["disciplines"] ?? "").split(",").filter((d) => d !== "");
        ops.preventDamageFor(target, 1, requires);
      }
      return;
    case "firstStrike": {
      const wc = windowCombat(ops.state, frame);
      if (wc && target) ops.grantFirstStrike(wc.cf.acting === target ? "acting" : "opposing");
      return;
    }
    case "range":
      // `setCombatRange` sets the round's mark, and keeps a range another
      // effect set first [PIB 20120214].
      if (target === "close" || target === "long") ops.setCombatRange(target);
      return;
    case "endCombat":
      ops.endCombatFromOutside();
      return;
  }
}

/** Puts the window's tools on a compiled handler, beside whatever choice
 *  frames its spec raises under other keys. */
export function withHandWindow(h: CardHandler): CardHandler {
  const options = h.choiceOptions;
  const apply = h.applyChoice;
  h.choiceOptions = (frame, state, registry) =>
    frame.key === HAND_WINDOW_KEY
      ? handToolOptions(frame, state)
      : frame.key === HAND_LOOK_KEY
        ? handLookOptions(frame, state)
        : (options?.(frame, state, registry) ?? []);
  h.applyChoice = (frame, choice, ops) => {
    if (frame.key === HAND_WINDOW_KEY) applyHandTool(frame, choice, ops);
    // The look's one answer only closes it: the cards stay where they are.
    else if (frame.key === HAND_LOOK_KEY) return;
    else apply?.(frame, choice, ops);
  };
  return h;
}

/** The choice that names what a library look showed (§13.3). */
export const HAND_LOOK_KEY = "handLook";

/** The def of the card that a hand window is for: the game's own for an
 *  unbuilt card, and the generated one for a built card played by hand
 *  (docs/hand-play-built-cards-design.md §4). The one place that asks. */
function handDefOf(state: GameState, name: string): HandCardDef | undefined {
  return state.handPlay?.cards[name] ?? (state.handPlayBuilt ? builtHandDef(name) : undefined);
}

/** The look a hand card or vampire prints, by the window's card name. */
function handLookOf(state: GameState, name: string): HandLook | undefined {
  return handDefOf(state, name)?.look ?? Object.values(state.handPlay?.vampires ?? {}).find((v) => v.name === name)?.look;
}

/**
 * §14.15: Courier's tools in the window a successful bleed opens ("you may
 * look at the top card of the library of the Methuselah being bled, and you
 * may lock the Courier to discard that card"). Only in that window, which
 * names the bled Methuselah (`bled`); never in the ally's own `hand:use`
 * window, which names no bleed.
 *
 * - The look, once per window: "One Courier only lets you look at the top
 *   library card once per bleed" [LSJ 20001102-2]. The latch is the
 *   window's `bledLooked`, not what the player already knows, because
 *   "multiple Courier can look at and discard the top library card in
 *   succession" [LSJ 20001102]: a second Courier may look at a card the
 *   first one saw, and then discard it. The Courier "needs not be unlocked
 *   to let you look at a card" [LSJ 20001102], so a locked one looks too.
 * - The discard, only after the look, only while the card it saw is still
 *   on top, and only while this Courier is in play, its player's and
 *   unlocked: locking it is the cost, so the one move locks it and then puts
 *   the card in its owner's ash heap (`MinionLocked`, then the built
 *   `LibraryTopBurned` the "burn the top card" pair uses). It may be locked
 *   the turn it was recruited [ANK 20180517].
 */
function bledLookOptions(frame: ChoiceFrame, state: GameState, me: GameState["seats"][number], count: number): LegalOption[] {
  const pile = state.seats.find((s) => s.id === frame.params["bled"]);
  if (!pile || pile.ousted || pile.library.length === 0) return [];
  const out: LegalOption[] = [];
  const base = `choice:${frame.cardName}:${frame.cardId}:${HAND_WINDOW_KEY}`;
  const whose = pile.id === me.id ? "your" : `${pile.id}'s`;
  const looked = frame.params["bledLooked"];
  if (looked === undefined) {
    const top = pile.library.slice(0, count);
    const cards = top.length === 1 ? "the top card" : `the top ${top.length} cards`;
    out.push({
      id: `${base}:looklib:${pile.id}`,
      kind: "answerChoice",
      label: `${frame.cardName} by hand: look at ${cards} of ${whose} library (the Methuselah being bled)`,
      params: { tool: "lookLibrary", target: pile.id, delta: String(top.length) },
    });
    return out;
  }
  const courier = findMinion(state, frame.cardId);
  const top = pile.library[0]!;
  if (
    handDefOf(state, frame.cardName)?.bledLook?.lockToDiscard === true &&
    top.id === looked &&
    courier !== null &&
    courier.controller === me.id &&
    !courier.locked
  ) {
    out.push({
      id: `${base}:move:lockdiscard:${pile.id}:ashHeap`,
      kind: "answerChoice",
      label: `${frame.cardName} by hand: lock ${courier.name} to discard ${top.name} from the top of ${whose} library`,
      params: { tool: "move", target: pile.id, from: "library", to: "ashHeap", top: "1", card: top.id, lock: courier.id },
    });
  }
  return out;
}

/** The look's one option, naming the cards top first: offered only to the
 *  seat that looked, so only that seat is shown them. */
function handLookOptions(frame: ChoiceFrame, state: GameState): LegalOption[] {
  const pile = state.seats.find((s) => s.id === frame.params["pile"]);
  const top = pile?.library.slice(0, Number(frame.params["count"] ?? "0")) ?? [];
  if (!pile || top.length === 0) return [];
  const whose = pile.id === frame.seat ? "your" : `${pile.id}'s`;
  return [
    {
      id: `choice:${frame.cardName}:${frame.cardId}:${HAND_LOOK_KEY}:ok`,
      kind: "answerChoice",
      label: `${frame.cardName} by hand: on top of ${whose} library, top first: ${top.map((c) => c.name).join(", ")}`,
      params: {},
    },
  ];
}

// ---------------------------------------------------------------------------
// Vampires played by hand (docs/hand-play-design.md §7, §9.5 step 5)
// ---------------------------------------------------------------------------

/**
 * The window a `hand:use` is taken in, as a key: the turn, the engine
 * window, the action and the combat round it sits in, and how many actions
 * this turn has announced, so the minion phase's window opens afresh after
 * each action. The unlock and master windows are asked until they are
 * empty, and an option that consumes nothing is offered again forever (§2,
 * the Shilmulo Tarot bug), so `hand:use` is offered once per key. A QUERY
 * over the log back to the turn's start, like `oncePerGameByName`, not a
 * latch stored on the entry.
 */
function useLatch(ctx: PlayContext): { key: string; used: Set<string> } {
  const used = new Set<string>();
  let actions = 0;
  let turn = 0;
  for (let i = ctx.state.eventLog.length - 1; i >= 0; i--) {
    const ev = ctx.state.eventLog[i]!;
    if (ev.type === "TurnBegan") {
      turn = ev.turnNumber;
      break;
    }
    if (ev.type === "ActionAnnounced") actions++;
    if (ev.type === "HandToolUsed" && ev.tool === "use" && ev.target && ev.latch) used.add(`${ev.target}#${ev.latch}`);
  }
  const key = [
    turn,
    ctx.window,
    actions,
    ctx.action?.actionId ?? "",
    ctx.combat ? `r${ctx.combat.round}` : "",
    ctx.referendum ? "ref" : "",
  ].join("|");
  return { key, used };
}

/** The live combat this vampire is in, for the window's combat tools. */
function combatantParams(state: GameState, id: string): Record<string, string> {
  for (let i = state.frames.length - 1; i >= 0; i--) {
    const f = state.frames[i]!;
    if (f.kind !== "combat") continue;
    return f.acting === id || f.opposing === id ? { combatant: id, window: f.step } : {};
  }
  return {};
}

/**
 * The handler of a vampire dealt by hand. Its crypt entry carries what the
 * engine enforces (the hand-size static, the Black Hand tag); its ability
 * opens the hand window for its controller wherever a built crypt ability
 * is offered (`hand:use`, latched by `useLatch`), and a printed action is a
 * granted action whose success opens the window (`act:…:hand`). Abilities
 * work in torpor [LSJ 20011022], so `hand:use` is offered there too; the
 * action is not, as no action is (p. 34).
 */
function handVampireHandler(def: HandVampireDef): CardHandler {
  const line = def.merged;
  // A vampire has one granted rush and one hand-size static of its own, so
  // the reader refuses a line that would add a second (`handVampireDef`).
  const rush = def.rush ?? line?.rush;
  const handSizeAura = def.handSizeAura ?? (line?.handSizeAura ? { ...line.handSizeAura, whileMerged: true } : undefined);
  const conditional = [
    ...(def.handSize
      ? [{ handSize: def.handSize.amount, ...(def.handSize.whileReady ? { whileReady: true as const } : {}) }]
      : []),
    ...(def.transfers ? [{ transfers: def.transfers, whileReady: true as const }] : []),
    // §12.5 path 2: João Bilé's stealth static, and its ally/retainer twin.
    ...(def.recruitOrPutStealth
      ? [
          { stealth: def.recruitOrPutStealth, actionCardTypes: ["ally", "retainer"] as PlayCostCardType[] },
          { stealth: def.recruitOrPutStealth, actionCardTags: ["putsVampireInPlay"] },
        ]
      : []),
    // §12.5 path 3a: the ally/retainer half alone (Guillaume, Sébastien).
    ...(def.recruitEmployStealth
      ? [{ stealth: def.recruitEmployStealth, actionCardTypes: ["ally", "retainer"] as PlayCostCardType[] }]
      : []),
    // §12.10.4: "+1 strength in combat with a Tremere or Tremere antitribu",
    // Alessandro Garcia's static once per clan (its clan is one name).
    ...(def.clanFoes?.clans.map((clan) => ({ strength: def.clanFoes!.strength, inCombatWith: { clan } })) ?? []),
    // §14.17.14: its own lasting penalty, each in the built shape it fits
    // (`actionKinds`, `actingMinion`, `inCombatWith`, a target's ready title).
    ...structuredClone(def.ownPenalties ?? []),
  ];
  const h = compileSpec({
    krcgId: 0,
    name: def.name,
    cardType: "crypt",
    bloodCost: 0,
    poolCost: 0,
    // §12.4: its printed rush, as the built Theo Bell (G6) carries it.
    ...(rush ? { rush: { ...rush, ...(rush.cost ? { cost: { ...rush.cost } } : {}) } } : {}),
    // An advanced card whose [MERGED] line can be played (p. 37). A def from
    // before December 24, 2026 has none, so an old game replays with no
    // merge. docs/hand-play-merge-design.md §2
    ...(line
      ? {
          merged: {
            ...(line.sect !== undefined ? { sect: line.sect } : {}),
            ...(line.title !== undefined ? { title: line.title } : {}),
            ...(line.city !== undefined ? { city: line.city } : {}),
            ...(line.disciplines ? { disciplines: { ...line.disciplines } } : {}),
          },
        }
      : {}),
    permanent: {
      where: "bearer",
      statics: {
        ...(conditional.length > 0 ? { conditional } : {}),
        // Blood cursed (p. 41) and Infernal (p. 40): the statics a built
        // card uses, so every reader of them sees a hand vampire too.
        ...(def.bloodCursed ? { cannotDiablerize: true } : {}),
        ...(def.infernal ? { bearerDoesNotUnlock: true } : {}),
        // §9.7 group 4: each loosening through the static a built card uses.
        ...(def.noLockForBlocking ? { noLockForBlocking: { ...def.noLockForBlocking } } : {}),
        ...(def.playsAs?.clans
          ? { playsAsClan: { clans: [...def.playsAs.clans], ...(def.playsAs.controllerToo ? { controllerToo: true } : {}) } }
          : {}),
        ...(def.playsAs?.titles ? { playsAsTitle: [...def.playsAs.titles] } : {}),
        ...(handSizeAura ? { handSizeAura: { ...handSizeAura } } : {}),
        // §12.5 path 2 (Máddji's and Kuyén's shape) and §12.10.1 (each
        // cost sentence's built shape), so the engine charges the change
        // and its gate. One modifier, or a list when the vampire prints two.
        ...(() => {
          const mods: PlayCostMod[] = (def.playCostMods ?? []).map((m) => ({
            ...m,
            ...(m.cardTypes ? { cardTypes: [...m.cardTypes] } : {}),
            ...(m.requiresDiscipline ? { requiresDiscipline: [...m.requiresDiscipline] } : {}),
            ...(m.requiresClan ? { requiresClan: [...m.requiresClan] } : {}),
            ...(m.tags ? { tags: [...m.tags] } : {}),
            ...(m.opposingBearer ? { opposingBearer: { ...m.opposingBearer } } : {}),
          }));
          if (def.costCut) {
            mods.unshift({
              amount: -def.costCut.amount,
              pays: "bloodOrPool",
              minions: "bearer",
              ...(def.costCut.on === "allyRetainer"
                ? { cardTypes: ["ally", "retainer"] as PlayCostCardType[] }
                : { cardTypes: ["action"] as PlayCostCardType[], tags: ["putsVampireInPlay"] }),
            });
          }
          return mods.length === 0 ? {} : { playCostMod: mods.length === 1 ? mods[0]! : mods };
        })(),
        ...(def.rescueDiscount ? { rescueDiscount: { amount: def.rescueDiscount.amount } } : {}),
        // §12.5 path 3a: the requirement waiver and the success unlock, read
        // by `requirementRefusal` and `enterPermanentFromAction`.
        ...(def.recruitsAsThoughRequired ? { recruitsAsThoughRequired: [...def.recruitsAsThoughRequired] } : {}),
        ...(def.unlockAfterSuccessfulPlay ? { unlockAfterSuccessfulPlay: [...def.unlockAfterSuccessfulPlay] } : {}),
        // §12.3: a bar on who may block it, through the statics the built
        // Libertas and Rexton use, so `mayAttemptBlock` binds every seat.
        ...(def.alliesCannotBlock ? { alliesCannotBlock: true } : {}),
        ...(def.cannotBeBlockedBy
          ? {
              cannotBeBlockedBy: {
                ...def.cannotBeBlockedBy,
                ...(def.cannotBeBlockedBy.kinds ? { kinds: [...def.cannotBeBlockedBy.kinds] } : {}),
                ...(def.cannotBeBlockedBy.clans ? { clans: [...def.cannotBeBlockedBy.clans] } : {}),
              },
            }
          : {}),
        // §12.10.4: Reginald Moore's bars on blocking and rushing those clans.
        ...(def.clanFoes ? { cannotBlockClans: [...def.clanFoes.clans], cannotRushClans: [...def.clanFoes.clans] } : {}),
        // §14.17.4: Carolina Vález's immunity, asked by `immuneToDamage`
        // wherever the engine makes damage.
        ...(def.immuneToDamageFrom ? { immuneToDamageFrom: [...def.immuneToDamageFrom] } : {}),
        // §14.17.20: the votes its text gives in a blood hunt referendum.
        // Karsh's are his own (Jason Newberry's static, with no direction).
        ...(def.bloodHuntVotes?.inFavor ? { ownBloodHuntVotesFor: def.bloodHuntVotes.inFavor } : {}),
        ...(def.bloodHuntVotes?.controller ? { ownBloodHuntControllerVotes: def.bloodHuntVotes.controller } : {}),
        ...(def.bloodHuntVotes?.own
          ? { voteBonus: { amount: def.bloodHuntVotes.own, variant: "bloodHunt" as const } }
          : {}),
      },
      tags: [
        ...(def.blackHand ? [BLACK_HAND_TAG] : []),
        ...(def.seraph ? ["seraph"] : []),
        ...(def.infernal ? ["infernal"] : []),
        ...(def.redList ? [RED_LIST_TAG] : []),
        // §14.16: "Flight [FLIGHT]." — the tag Earthshock, High Ground and
        // Nest of Eagles read off the minion's attached entries.
        ...(def.flight ? ["flight"] : []),
        ...(def.slaveOf ? [`${SLAVE_TAG_PREFIX}${def.slaveOf}`] : []),
      ],
      // "During its controller's unlock phase, they may burn 1 pool to
      // unlock that Infernal minion" (p. 40): no "ready", so in torpor too.
      ...(def.infernal
        ? { payToUnlock: { blood: 0, pool: 1, window: "unlock" as const, who: "bearer" as const, evenInTorpor: true } }
        : {}),
    },
    usable: [],
    modes: [],
  });
  /** The vampire whose own card this is: a merged one is two cards, under
   *  the ID of the one that was in play first (p. 37). */
  const selfCard = (entry: PermanentInPlay, owner: { minion: string | null }, state: GameState): MinionState | null => {
    const m = owner.minion === null ? null : findMinion(state, owner.minion);
    return m && isOwnCard(m, entry.card.id) ? m : null;
  };
  const vampireOf = (entry: PermanentInPlay, owner: { minion: string | null }, state: GameState): Holder | null =>
    holding(selfCard(entry, owner, state));
  // "[MERGED] … Appolonius can enter combat with a minion as a Ⓓ action":
  // the built rush, offered only while the vampire is merged. It is the one
  // action on the card here: the hand-play ability is added below.
  if (!def.rush && line?.rush) {
    const actions = h.actionOptions;
    h.actionOptions = (entry, owner, ctx) => {
      const m = selfCard(entry, owner, ctx.state);
      return m && isMergedCard(m, entry.card.id) ? (actions?.(entry, owner, ctx) ?? []) : [];
    };
  }
  // The [MERGED] text is part of the advanced card's window, and only while
  // the vampire is merged.
  const hasAbility = (entry: PermanentInPlay, m: MinionState | null): boolean =>
    def.ability !== undefined || (line?.ability !== undefined && m !== null && isMergedCard(m, entry.card.id));
  addHandUse(h, def.name, hasAbility, def.action, vampireOf, false, false, def);
  // §12.10.2 question 11: "Bindusara can take an action to allow you to
  // search your library for an Arcane Library, Elder Library or Fragment of
  // the Book of Nod and put that card in play". On success the built search
  // is asked of its player (p. 48) in place of the hand window: the named
  // masters, priced on the acting vampire as normal, or nothing; shuffled
  // whatever is found.
  if (def.actionSearch) {
    const eff: Extract<EffectPrimitive, { kind: "searchEquip" }> = {
      kind: "searchEquip",
      cardTypes: ["master"],
      names: [...def.actionSearch.names],
    };
    const search = searchChoice(def.name, () => eff);
    const priorOptions = h.choiceOptions;
    const priorApply = h.applyChoice;
    h.choiceOptions = (frame, state, registry) =>
      frame.key === "searchEquip" ? search.options(frame, state, registry) : (priorOptions?.(frame, state, registry) ?? []);
    h.applyChoice = (frame, choice, ops) => {
      if (frame.key !== "searchEquip") {
        priorApply?.(frame, choice, ops);
        return;
      }
      search.apply(frame, choice, ops);
    };
    h.resolveGrantedAction = (entry, af, ops) => {
      ops.raiseChoice({
        seat: af.actingSeat,
        cardName: def.name,
        cardId: entry.card.id,
        key: "searchEquip",
        params: { minion: af.acting },
        // "Find nothing" is the decline: a pass would skip the shuffle.
        optional: false,
      });
    };
  }
  // §12.5 path 1: "If Venere is in torpor during your unlock phase, he may
  // burn 1 blood to move to your ready region". An ability, not the
  // leave-torpor action (p. 34), so nothing can block it. Offered only in
  // its controller's own unlock phase, only from that seat's torpor, and
  // only with the blood to pay. `LeftTorpor` returns it to its own
  // controller's ready region, as the built rescues use it.
  if (def.torporToReady) {
    const priorOptions = h.abilityOptions;
    const priorUse = h.useAbility;
    /** The vampire that may move now, or null. */
    const mover = (entry: PermanentInPlay, owner: { minion: string | null }, seat: SeatId, state: GameState): MinionState | null => {
      const tf = state.frames[0];
      if (tf?.kind !== "turn" || tf.phase !== "unlock" || tf.seat !== seat) return null;
      const m = selfCard(entry, owner, state);
      const controller = state.seats.find((s) => s.minions.some((x) => x.id === m?.id));
      return m && controller?.id === seat && m.inTorpor === true && m.blood >= 1 ? m : null;
    };
    h.abilityOptions = (entry, owner, ctx) => {
      const out = priorOptions?.(entry, owner, ctx) ?? [];
      if (ctx.window !== "turn.unlock" || !mover(entry, owner, ctx.seat, ctx.state)) return out;
      return [
        ...out,
        {
          id: `ability:${def.name}:${entry.card.id}:ready`,
          kind: "useAbility",
          label: `${def.name}: burn 1 blood to move from torpor to your ready region`,
          source: entry.card.id,
          params: { ready: "1" },
        },
      ];
    };
    h.useAbility = (entry, owner, choice, ops) => {
      if (choice.params["ready"] !== "1") {
        priorUse?.(entry, owner, choice, ops);
        return;
      }
      const m = mover(entry, owner, owner.seat, ops.state);
      if (!m) return;
      ops.emit({ type: "BloodBurned", minion: m.id, amount: 1 });
      ops.emit({ type: "LeftTorpor", minion: m.id });
    };
  }
  // §12.5 path 3b: "Once each combat, before range is determined, Fatima
  // can equip with a weapon from your hand (requirements and cost apply as
  // normal)". The built `playFromHand`, one option per weapon and version,
  // in `combat.beforeRange` (Angel's Gift's timing), for its own controller
  // while it is a combatant. `once` latches it in the combat frame's
  // `usedThisCombat`; Castiel's `unlessHolding` hides it while he carries a
  // melee weapon, so each round's step offers it again until he does.
  // The one helper White Lily's crypt card uses too (malkavian-design.md
  // §14.4).
  if (def.combatEquip) addCombatEquip(h, def.name, def.combatEquip);
  // §12.4: "When Michael enters combat, you may draw 1 card". Its window
  // opens for its controller as each combat it is in begins, above the
  // combat frame; Done lets the combat go on. Its own entry only, and not
  // while it is uncontrolled (no owner minion).
  if (def.entersCombat) {
    h.onCombatBegan = (entry, owner, info, ops) => {
      const self = selfCard(entry, owner, ops.state);
      if (!self || (info.acting !== self.id && info.opposing !== self.id)) return;
      raiseHandWindow(ops, {
        seat: owner.seat,
        cardName: def.name,
        cardId: entry.card.id,
        actor: self.id,
        ...(def.damage ? { damage: def.damage } : {}),
        ...(def.skipUnlock ? { skipUnlock: true } : {}),
      });
    };
  }
  return withHandWindow(h);
}

// ---------------------------------------------------------------------------
// A clause in the named Methuselah's own unlock phase (§13.2, 0.13.44)
// ---------------------------------------------------------------------------

/**
 * The options a clause in `seat`'s own unlock phase gives that seat: apply
 * it by hand (`:hand`), or let `player`, the card's player, apply it for
 * them (`:handover`). The card's text makes the named Methuselah the one
 * who acts, so the window is theirs (§13.9 question 1); a bot can't apply
 * an effect by hand, so `botOptions` keeps only the handover (owner,
 * December 18, 2026). Both share the latch, so the clause is applied once
 * a phase.
 */
function seatPhaseUses(
  state: GameState,
  card: string,
  source: string,
  idBase: string,
  seat: SeatId,
  player: SeatId,
  latch: string,
  clause: string,
  extra: Record<string, string>,
): LegalOption[] {
  const params = { hand: "1", latch, named: seat, ...extra };
  const out: LegalOption[] = [
    {
      id: `${idBase}:hand`,
      kind: "useAbility",
      label: `${card} by hand, in your unlock phase: "${clause}"`,
      source,
      params: { ...params, to: seat },
    },
  ];
  const by = state.seats.find((s) => s.id === player);
  if (player !== seat && by && !by.ousted) {
    out.push({
      id: `${idBase}:handover`,
      kind: "useAbility",
      label: `${card}: let ${player} apply "${clause}" for you`,
      source,
      params: { ...params, to: player, handover: "1" },
    });
  }
  return out;
}

/** Open the window a `seatPhaseUses` option names, for the seat it goes
 *  to, and log who applies it for whom. */
function openSeatPhase(
  choice: Extract<LegalOption, { kind: "useAbility" }>,
  ops: EngineOps,
  card: string,
  cardId: string,
  damage?: HandDamage,
): void {
  const to = choice.params["to"] ?? "";
  const named = choice.params["named"] ?? "";
  ops.emit({
    type: "HandToolUsed",
    seat: to,
    card,
    tool: "use",
    target: choice.source,
    latch: choice.params["latch"] ?? "",
    ...(to !== named ? { onBehalfOf: named } : {}),
  });
  raiseHandWindow(ops, { seat: to, cardName: card, cardId, actionId: null, actor: null, ...(damage ? { damage } : {}) });
}

/**
 * A counter a hand card gives a Methuselah ("a Methuselah with a target
 * counter chooses …", Deploy the Hand): asked by the engine in that
 * Methuselah's own unlock phase, by the counter's card name, as the card
 * itself has left play. The window deals only the damage the clause prints.
 */
function addSeatCounterUse(h: CardHandler, def: HandCardDef): void {
  const sp = def.seatPhase;
  const name = def.seatCounter?.name;
  if (sp?.whose !== "counter" || name === undefined) return;
  const source = `seatCounter:${name}`;
  h.seatCounterOptions = (seat, counter, ctx) => {
    const c = counter === name ? ctx.state.seats.find((s) => s.id === seat)?.counters?.[counter] : undefined;
    if (!c || c.card !== def.name) return [];
    // Their OWN unlock phase only: the engine asks in every window.
    if (ctx.window !== "turn.unlock" || ctx.turnSeat !== seat) return [];
    const { key, used } = useLatch(ctx);
    if (used.has(`${source}#${key}`)) return [];
    return seatPhaseUses(ctx.state, def.name, source, `ability:${def.name}:${seat}-${name}`, seat, c.by, key, sp.clause, {
      card: def.name,
    });
  };
  h.useSeatCounter = (choice, ops) => {
    openSeatPhase(choice, ops, def.name, `${choice.params["named"] ?? ""}-${name}-counter`, sp.damage);
  };
}

/** Which of a merged vampire's two cards an option comes from, so that the
 *  player can tell the two options apart (p. 37). */
function ownCardWord(m: MinionState, cardId: string): string {
  if (!m.merged) return "";
  return isMergedCard(m, cardId) ? "advanced card's " : "base card's ";
}

/**
 * `hand:use` and a printed action, on whatever a hand card puts in play: a
 * hand vampire's own entry (step 5) or a permanent on its minion (step 6).
 * `holderOf` is the minion whose controller uses it, who takes the printed
 * action, and whose combat the window's tools reach: the vampire itself,
 * or the minion carrying the card. The option is `ability:<Name>:<entry
 * id>:hand`, latched once per window by `useLatch`; a WEAPON carried into a
 * combat also offers `ability:<Name>:<entry id>:strike` while its holder
 * can still choose a strike, whose Done is that strike, made with the
 * weapon (`weaponCard`). Choosing the strike is its own limit.
 */
function addHandUse(
  h: CardHandler,
  name: string,
  /** Does it have text to use? Asked each time where that depends on the
   *  minion, as a [MERGED] line's does. */
  hasAbility: boolean | ((entry: PermanentInPlay, holder: MinionState | null) => boolean),
  act: HandVampireDef["action"],
  holderOf: (entry: PermanentInPlay, owner: { seat: SeatId; minion: string | null }, state: GameState) => Holder | null,
  weapon: boolean,
  notDuringAction = false,
  /** What its ability prints that a gated tool applies: damage outside a
   *  strike (§12.2) and a one-shot "does not unlock as normal" (§12.6). */
  printed?: { damage?: HandDamage; skipUnlock?: true },
  /** "During each Methuselah's unlock phase, that Methuselah …"
   *  (Antediluvian Awakening, §13.2): the clause, whose window goes to
   *  each other Methuselah in their own unlock phase. */
  eachUnlock?: string,
): void {
  const dmg = {
    ...(printed?.damage ? { damage: printed.damage } : {}),
    ...(printed?.skipUnlock ? { skipUnlock: true } : {}),
  };
  const ability = h.abilityOptions;
  const use = h.useAbility;
  // Asked of every seat only for the clause: any other seat still gets
  // exactly what it got before.
  const anySeat = h.abilityAnySeat === true;
  if (eachUnlock !== undefined) h.abilityAnySeat = true;
  h.abilityOptions = (entry, owner, ctx) => {
    const hd = holderOf(entry, owner, ctx.state);
    if (eachUnlock !== undefined && hd && hd.seat !== ctx.seat) {
      const built = anySeat ? (ability?.(entry, owner, ctx) ?? []) : [];
      if (ctx.window !== "turn.unlock" || ctx.seat !== ctx.turnSeat) return built;
      const { key, used } = useLatch(ctx);
      if (used.has(`${entry.card.id}#${key}`)) return built;
      return [
        ...built,
        ...seatPhaseUses(ctx.state, name, entry.card.id, `ability:${name}:${entry.card.id}`, ctx.seat, hd.seat, key, eachUnlock, {}),
      ];
    }
    const built = ability?.(entry, owner, ctx) ?? [];
    if (!hd || hd.seat !== ctx.seat) return built;
    const m = hd.minion;
    const out = [...built];
    const { key, used } = useLatch(ctx);
    // "Cannot be used during an action" (§12.7): not while one is under way.
    const barred = notDuringAction && ctx.action !== null;
    const usable = typeof hasAbility === "function" ? hasAbility(entry, m) : hasAbility;
    if (usable && !barred && !used.has(`${entry.card.id}#${key}`)) {
      out.push({
        id: `ability:${name}:${entry.card.id}:hand`,
        kind: "useAbility",
        label: !m
          ? `${name}: use it by hand`
          : isOwnCard(m, entry.card.id)
            ? `${m.name}: use its ${ownCardWord(m, entry.card.id)}ability by hand`
            : `${m.name}: use ${name} by hand`,
        source: entry.card.id,
        params: { hand: "1", latch: key },
      });
    }
    if (!m) return out;
    // The weapon's strike, while its holder is a combatant who has not
    // chosen one (p. 30).
    const cf = ctx.combat;
    const side = cf ? (cf.acting === m.id ? "acting" : cf.opposing === m.id ? "opposing" : null) : null;
    if (weapon && cf && side && cf.step === "chooseStrike" && cf.strikes[side] === null && !cf.endedPrematurely) {
      out.push({
        id: `ability:${name}:${entry.card.id}:strike`,
        kind: "useAbility",
        label: `${m.name}: strike with ${name} by hand`,
        source: entry.card.id,
        params: { hand: "1", strike: "1" },
      });
    }
    return out;
  };
  h.useAbility = (entry, owner, choice, ops) => {
    if (choice.params["hand"] !== "1") {
      use?.(entry, owner, choice, ops);
      return;
    }
    // §13.2: the clause in another Methuselah's own unlock phase.
    if (choice.params["named"] !== undefined) {
      openSeatPhase(choice, ops, name, entry.card.id);
      return;
    }
    const hd = holderOf(entry, owner, ops.state);
    if (!hd) return;
    const m = hd.minion;
    const strike = choice.params["strike"] === "1";
    ops.emit({
      type: "HandToolUsed",
      seat: hd.seat,
      card: name,
      tool: "use",
      target: entry.card.id,
      latch: strike ? "" : (choice.params["latch"] ?? ""),
    });
    raiseHandWindow(ops, {
      seat: hd.seat,
      cardName: name,
      cardId: entry.card.id,
      actionId: innermostAction(ops.state)?.actionId ?? null,
      // In the polling step its holder is the voter, so "+1 vote" (Agate
      // Talisman) has the votes tool, which asks only that it is ready. A
      // card in the region has no holder, so no votes tool and no combat
      // tools (`readMaster` refuses a card that needs them).
      ...(m && pollingOpen(ops.state) ? { voter: m.id } : {}),
      actor: m?.id ?? null,
      // Not on a strike: the weapon's strike is the engine's damage.
      ...(strike ? {} : dmg),
      combat: {
        ...(m ? combatantParams(ops.state, m.id) : {}),
        ...(strike ? { strike: "1", weapon: entry.card.id } : {}),
      },
    });
  };
  if (!act) return;
  h.actionOptions = (entry, owner, ctx) => {
    const hd = holderOf(entry, owner, ctx.state);
    const m = hd?.minion ?? null;
    if (ctx.window !== "turn.minion" || !hd || !m || hd.seat !== ctx.seat || !canAct(m)) return [];
    // Per minion, per action, per copy (p. 20), as every granted action.
    if ((entry.grantedActionUses ?? []).some((u) => u.minion === m.id && u.key === "hand")) return [];
    // Its printed cost, paid on success, must be payable (p. 27).
    if (m.blood < (act.cost?.blood ?? 0)) return [];
    if ((ctx.state.seats.find((s) => s.id === ctx.seat)?.pool ?? 0) < (act.cost?.pool ?? 0)) return [];
    const base = `act:${name}:${entry.card.id}:hand:${m.id}`;
    const at = (seat: SeatId | null): LegalOption => ({
      id: seat === null ? base : `${base}:${seat}`,
      kind: "useEntryAction",
      label: `${m.name}: take ${isOwnCard(m, entry.card.id) ? `its ${ownCardWord(m, entry.card.id)}` : `${name}'s `}action by hand${seat !== null ? ` at ${seat}` : act.aim === "either" ? ", undirected" : ""}`,
      source: entry.card.id,
      minion: m.id,
      params: { hand: "1", minion: m.id, ...(seat === null ? {} : { seat }) },
    });
    // As a card from the hand (`actionEffects`): the target decides, and
    // `aim` says that the text allows both.
    const others = ctx.state.seats.filter((s) => !s.ousted && s.id !== ctx.seat).map((s) => at(s.id));
    if (act.aim === "either") return [at(null), ...others];
    return act.directed ? others : [at(null)];
  };
  h.useActionOption = (entry, _owner, choice, ops) => {
    const minion = choice.params["minion"];
    if (!minion) throw new Error(`${name}: no acting minion`);
    ops.announceEntryAction(entry, minion, {
      effect: { key: "hand" },
      ...(act.stealth ? { stealth: act.stealth } : {}),
      ...(act.cost ? { cost: act.cost } : {}),
      ...(choice.params["seat"] ? { targetSeat: choice.params["seat"] } : {}),
    });
  };
  h.resolveGrantedAction = (entry, af, ops) => {
    raiseHandWindow(ops, {
      seat: af.actingSeat,
      cardName: name,
      cardId: entry.card.id,
      actionId: af.actionId,
      actor: af.acting,
      ...dmg,
    });
  };
}

/** Filchware's Pawn Shop's equip action (§12.10.4 question 18): any
 *  non-location equipment in any Methuselah's ash heap, requirements kept,
 *  +1 pool from the acting minion's controller's own heap, else 1 pool or
 *  1 blood less. Not a card played, so never a once-a-game card's replay
 *  [LSJ 20040518]. */
const ASH_EQUIP_FILTER: PlayFromHandFilter = {
  types: ["equipment"],
  nonLocationOnly: true,
  ashHeap: {
    seats: "any",
    cost: "normal",
    requirementsApply: true,
    ownSurcharge: 1,
    othersCut: { pool: 1, blood: 1 },
    noOncePerGame: true,
  },
};

/**
 * "Any minion may equip with … as an undirected +1 stealth equip action":
 * offered by the engine to every seat's minions, since the engine asks each
 * seat's permanents for actions (§12.10.4 question 18). One use per minion
 * per copy per turn, as every granted action (p. 20). The equipment's cost
 * is paid as the action succeeds, as an equip card's is (p. 27).
 */
function addAshHeapEquip(h: CardHandler, name: string, stealth: number): void {
  const priorOptions = h.actionOptions;
  const priorUse = h.useActionOption;
  const priorResolve = h.resolveGrantedAction;
  h.actionOptions = (entry, owner, ctx) => {
    const out = priorOptions?.(entry, owner, ctx) ?? [];
    if (ctx.window !== "turn.minion" || owner.minion !== null) return out;
    const seat = ctx.state.seats.find((s) => s.id === ctx.seat);
    if (!seat) return out;
    for (const m of seat.minions) {
      if (!canAct(m)) continue;
      if ((entry.grantedActionUses ?? []).some((u) => u.minion === m.id && u.key === "ashEquip")) continue;
      for (const c of playFromHandChoices(ctx, ASH_EQUIP_FILTER, m)) {
        const p = c.params;
        out.push({
          id: `act:${name}:${entry.card.id}:ashEquip:${m.id}:${p["from"]}:${p["fmode"]}:${p["fheap"]}${p["fcut"] ? `:${p["fcut"]}` : ""}`,
          kind: "useEntryAction",
          label: `${m.name}: equip ${c.label} (${name})`,
          source: entry.card.id,
          minion: m.id,
          params: { act: "ashEquip", minion: m.id, ...p },
        });
      }
    }
    return out;
  };
  h.useActionOption = (entry, owner, choice, ops) => {
    if (choice.params["act"] !== "ashEquip") {
      priorUse?.(entry, owner, choice, ops);
      return;
    }
    const minion = choice.params["minion"];
    if (!minion) throw new Error(`${name}: no acting minion`);
    const { act: _a, minion: _m, ...params } = choice.params;
    ops.announceEntryAction(entry, minion, {
      effect: { key: "ashEquip", params },
      ...(stealth ? { stealth } : {}),
      cardTypes: ["equipment"],
    });
  };
  h.resolveGrantedAction = (entry, af, ops) => {
    if (af.grantedEffect?.key !== "ashEquip") {
      priorResolve?.(entry, af, ops);
      return;
    }
    applyPlayFromHand(ops, ASH_EQUIP_FILTER, af.actingSeat, af.acting, af.grantedEffect.params);
  };
}

/**
 * §14.15: "When a minion you control successfully bleeds, you may look at
 * the top card of the library of the Methuselah being bled …" (Courier).
 * The built `onBleedSuccess`, which the engine fires for every card in play
 * after a bleed of 1 or more succeeds (p. 21: the action succeeds and pool
 * is burned), with `target` the Methuselah who was bled: after a redirect,
 * the new target; under Major Boon, still the target, who is "being bled"
 * though another pays. The window opens for the ally's controller when the
 * acting minion was theirs, the ally among them, above the action frame, so
 * it is asked in their own turn before the action goes on. Each bleed
 * fires the hook once, so each Courier gets one window per bleed
 * [LSJ 20001102-2]; its look is latched inside it (`bledLookOptions`). No
 * window when the bled Methuselah has been ousted or has no library: there
 * is nothing to look at.
 */
function addBledLook(h: CardHandler, name: string): void {
  const prior = h.onBleedSuccess?.bind(h);
  h.onBleedSuccess = (entry, owner, info, ops) => {
    prior?.(entry, owner, info, ops);
    const hd = selfOf(entry, owner, ops.state);
    if (!hd || info.actingSeat !== hd.seat) return;
    const me = ops.state.seats.find((s) => s.id === hd.seat);
    const pile = ops.state.seats.find((s) => s.id === info.target);
    if (!me || me.ousted || !pile || pile.ousted || pile.library.length === 0) return;
    raiseHandWindow(ops, {
      seat: hd.seat,
      cardName: name,
      cardId: entry.card.id,
      actionId: null,
      actor: null,
      bled: { seat: pile.id },
    });
  };
}

/** The minion a permanent played by hand sits on, and whose controller
 *  uses it (step 6). Its holder may change hands with it; the card's own
 *  controller is the minion's. */
function bearerOf(entry: PermanentInPlay, owner: { minion: string | null }, state: GameState): Holder | null {
  if (owner.minion === null) return null;
  const m = findMinion(state, owner.minion);
  if (!m || isOwnCard(m, entry.card.id) || !m.attached.some((p) => p.card.id === entry.card.id)) return null;
  // A master on a vampire is its own player's, not the bearer's (p. 16);
  // an equipment card or a retainer has no controller of its own.
  return { seat: entry.controller ?? m.controller, minion: m };
}

type AllySubtype = NonNullable<NonNullable<CardSpec["ally"]>["subtype"]>;
/** The built ally sub-types (`CardSpec.ally.subtype`). */
const ALLY_SUBTYPES: ReadonlySet<string> = new Set<AllySubtype>(["wraith", "zombie", "ghoul", "mortal", "mage", "demon"]);

/** An ally (§14.2): its card is its own self-attached entry, so the
 *  holder is the ally, answering to its controller. */
function selfOf(entry: PermanentInPlay, owner: { minion: string | null }, state: GameState): Holder | null {
  if (owner.minion === null) return null;
  const m = findMinion(state, owner.minion);
  if (!m || m.id !== entry.card.id) return null;
  return { seat: m.controller, minion: m };
}

/** A master that stays in its controller's region (0.12.56): used by that
 *  Methuselah, with no minion holding it. */
function regionOf(entry: PermanentInPlay, owner: { seat: SeatId; minion: string | null }): Holder | null {
  return owner.minion === null ? { seat: entry.controller ?? owner.seat, minion: null } : null;
}

/** Who uses a hand card in play: the deciding seat, and the minion whose
 *  combat and vote its window reaches, if any. */
interface Holder {
  seat: SeatId;
  minion: MinionState | null;
}
const holding = (m: MinionState | null): Holder | null => (m ? { seat: m.controller, minion: m } : null);

// ---------------------------------------------------------------------------
// The per-game registry
// ---------------------------------------------------------------------------

/** Per shared registry, per game's `handPlay` object: a search agent
 *  builds an engine for every option it weighs, from a state that shares
 *  the game's `handPlay`, so it compiles the defs once, not every time. */
const cache = new WeakMap<HandlerRegistry, WeakMap<object, HandlerRegistry>>();

/** Every handler `registryFor` built from a def, so a reader can tell a
 *  card played by hand from a built one by its handler alone — a def named
 *  like a built card keeps the built handler, so the name can't tell. */
const handHandlers = new WeakSet<CardHandler>();

/**
 * The options a BOT chooses from (docs/hand-play-design.md §4): never a
 * card played by hand, and in a hand window only Done, because only the
 * card's player applies its effect.
 *
 * `buildTable` keeps hand cards out of a bot's deck, but a seat can change
 * hands mid-game — a player leaves and the host's bot takes over, or a seat
 * is handed to the AI from the table — and its hand comes with it. The
 * engine can't know who answers a seat, so the transport asks this before
 * it asks any agent. A Whole cards only table is returned untouched, unless
 * its host has used the "Play cards by hand" switch: a bot plays a built
 * card as built, and never by hand (docs/hand-play-built-cards-design.md §9).
 */
export function botOptions(
  state: GameState,
  registry: HandlerRegistry,
  options: LegalOption[],
): LegalOption[] {
  if (!state.handPlay && !state.handPlayBuilt) return options;
  // §13.2: a bot named by a hand card's own-phase clause lets the card's
  // player apply it, the one thing it can do with it. The clause is
  // mandatory ("burns 1 pool", "takes 2 unpreventable damage"), so it is
  // the only option kept.
  const handover = options.filter((o) => o.kind === "useAbility" && o.params["handover"] === "1");
  if (handover.length > 0) return handover;
  const top = state.frames.at(-1);
  const inWindow = top?.kind === "choice" && top.key === HAND_WINDOW_KEY;
  const kept = options.filter((o) => {
    if (o.kind === "playCard") {
      if (playedByHand(o.params)) return false;
      const h = registry[o.name];
      return !(h !== undefined && handHandlers.has(h));
    }
    if (inWindow && o.kind === "answerChoice") return o.params["tool"] === "done";
    // A hand vampire's ability and action are its player's to apply (step 5).
    if ((o.kind === "useAbility" || o.kind === "useEntryAction") && o.params["hand"] === "1") return false;
    return true;
  });
  // Never empty in practice: a hand window always offers Done, and a play
  // is never a decision's only option (pass or end is beside it). Kept
  // total anyway, so a live game is never handed an empty list.
  return kept.length > 0 ? kept : options;
}

/**
 * The registry an engine for `state` runs on: `base` itself on a Whole
 * cards only table, else a NEW object holding `base`'s handlers plus one
 * per hand card. A def whose name `base` already has (a card built since
 * the game was saved) keeps the built handler.
 *
 * THE SEAM FOR PLAYING BUILT CARDS BY HAND
 * (docs/hand-play-built-cards-design.md §4, §7). `engineOn` (history.ts)
 * gives the engine this function as its `RegistryBuilder`, so it runs again
 * each time the host's switch is used, with `state.handPlayBuilt` already
 * set. Until then no built handler is wrapped. `withBuiltByHand` (byhand.ts)
 * does the wrapping, and three things must stay true:
 * - Wrap when `handPlayBuilt` is PRESENT, not only when it's on: an action
 *   or a window that is open by hand finishes by hand after the switch goes
 *   off (§7). Only the by-hand OPTIONS go by `handPlayBuiltOn`.
 * - The result must not depend on when it was called. A search and a report's
 *   Back button build an engine straight from a state in mid-game.
 * - `withBuiltByHand` caches its registry by `shared` and the setting, and
 *   `cache` below is keyed on what it returns.
 */
export function registryFor(state: GameState, shared: HandlerRegistry): HandlerRegistry {
  const base = state.handPlayBuilt ? withBuiltByHand(shared, handPlayBuiltOn(state)) : shared;
  const hand = state.handPlay;
  if (!hand) return base;
  const defs = Object.values(hand.cards).filter((d) => base[d.name] === undefined);
  const vampires = Object.values(hand.vampires ?? {}).filter((d) => base[d.name] === undefined);
  if (defs.length === 0 && vampires.length === 0) return base;
  let byGame = cache.get(base);
  if (!byGame) {
    byGame = new WeakMap();
    cache.set(base, byGame);
  }
  const hit = byGame.get(hand);
  if (hit) return hit;
  const registry: HandlerRegistry = { ...base };
  for (const def of defs) {
    const h = withHandLimits(def, withHandWindow(compileSpec(handSpecFor(def))));
    // A permanent (step 6): `hand:use`, its printed action and, for a
    // weapon, its strike, from the minion carrying it.
    if (def.types.length === 1 && (def.types[0] === "Equipment" || def.types[0] === "Retainer")) {
      addHandUse(h, def.name, def.ability !== undefined, def.action, bearerOf, def.weapon !== undefined, false, def);
    }
    // §14.2: an ally's own text rides on it as a self-attached entry, so
    // the ally itself uses it, and takes the action it prints.
    if (def.types.length === 1 && (def.types[0] === "Ally" || def.types[0] === "Master") && def.ally) {
      addHandUse(h, def.name, def.ability !== undefined, def.action, selfOf, false, false, def);
      if (def.bledLook) addBledLook(h, def.name);
    }
    // A master that stays in play (0.12.56), or an event (0.12.57, always
    // in the region): from its controller's region,
    // or from the vampire it is on.
    if ((def.types[0] === "Master" || def.types[0] === "Event") && def.staysInPlay) {
      const each = def.seatPhase?.whose === "each" ? def.seatPhase.clause : undefined;
      addHandUse(
        h,
        def.name,
        def.ability !== undefined || each !== undefined,
        def.action,
        def.staysInPlay.attach ? bearerOf : regionOf,
        false,
        def.useNotDuringAction === true,
        def,
        each,
      );
      if (def.ashHeapEquipAction) addAshHeapEquip(h, def.name, def.ashHeapEquipAction.stealth);
    }
    // An action card that put itself in play (0.12.58): from the acting
    // minion it went on, or from its player's region.
    if (def.types.length === 1 && def.types[0] === "Action" && def.staysInPlay) {
      addHandUse(h, def.name, def.ability !== undefined, def.action, def.staysInPlay.onActor ? bearerOf : regionOf, false, false, def);
    }
    // A political action put in play by its referendum (0.12.61): from the
    // vampire it went on, which answers to the caller (p. 16), or from the
    // caller's region.
    if (def.types.length === 1 && def.types[0] === "Political Action" && def.staysInPlay) {
      const onMinion = def.staysInPlay.onActor === true || def.staysInPlay.chosen !== undefined;
      addHandUse(h, def.name, def.ability !== undefined, def.action, onMinion ? bearerOf : regionOf, false, false, def);
    }
    // An action modifier (0.12.64), a reaction (0.12.65) or a combat card
    // (0.12.66) that put itself on the minion that played it: from that
    // minion.
    const placedOnPlayer = ["Action Modifier", "Reaction", "Combat"];
    if (def.types.length === 1 && placedOnPlayer.includes(def.types[0]!) && def.staysInPlay) {
      addHandUse(h, def.name, def.ability !== undefined, def.action, bearerOf, false, false, def);
    }
    // §13.2: a counter it gives a Methuselah, used in their own phase.
    addSeatCounterUse(h, def);
    backfillCentralQueries(h);
    handHandlers.add(h);
    registry[def.name] = h;
  }
  // A vampire whose id the registry lacks (step 5). A def named like a
  // built vampire keeps the built handler, as for cards.
  for (const def of vampires) registry[def.name] = handVampireHandler(def);
  byGame.set(hand, registry);
  return registry;
}
