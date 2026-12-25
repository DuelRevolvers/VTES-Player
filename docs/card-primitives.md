# Card Effect Primitives — Design (Phase 3)

**Status: v1, in use.** Companion to `docs/impulse-design.md` (which governs
*when* effects may be played; this document governs *what cards are made
of*). Architecture principle 6: most cards are **data** referencing a small
vocabulary of parameterized primitives; a bespoke tail gets real code
behind the same interface.

## 1. The shape

A card implementation is a `CardSpec` — plain data:

```ts
interface CardSpec {
  krcgId: number;          // stable KRCG id, matches registry.json
  name: string;            // handler key; must match registry name
  cardType: "actionModifier" | "reaction";
  bloodCost: number;
  usable: UsabilityRule[]; // card-text timing clauses, as data
  modes: CardMode[];       // one per discipline level printed on the card
}

interface CardMode {
  level: "basic" | "superior";
  discipline: string | null;   // KRCG abbrev ("dom"); null = no requirement
  effects: EffectPrimitive[];  // applied in order on resolution
}
```

The **compiler** (`compileSpec`) turns a spec into the engine's
`CardHandler` — the `options()` legality function and the `resolve()`
event emitter. Cards never touch the engine loop (impulse-design §6); the
compiler is the single place where card-type rules live:

- Action modifiers: played only by the acting minion, which need not be
  unlocked; once per action per minion.
- Reactions: played by another Methuselah's ready minions, unlocked or
  woken (or *locked-only* for wake cards); once per action per minion;
  reactions never lock the minion.
- Cost is payable or the option is not offered; non-action cards pay on
  play regardless of outcome.
- A vampire with the superior level is offered **both** modes (rulebook
  p. 6: "may opt to use either").

## 2. The primitive vocabulary (v1)

| Primitive | Parameters | Emits | Extra legality the compiler enforces |
|---|---|---|---|
| `modifyBleed` | amount, limited | `BleedAmountModified` | bleed actions only; "(limited)": not if another modifier already increased the bleed (p. 20) |
| `modifyStealth` | amount | `StealthModified` | only "when needed": an ongoing block attempt with intercept ≥ stealth (p. 26) |
| `modifyIntercept` | amount | `InterceptModified` | only "when needed": played by the current blocking minion while stealth > intercept (p. 26) |
| `wake` | — | `MinionWoke` | playing minion is locked; also legal inside the as-played window (p. 44) |
| `redirectBleed` | lockSelf | `TargetChanged` (+ `MinionLocked`) | never while a block attempt is ongoing (p. 27 B.2); target may not be the acting minion's controller or an ousted seat |
| `actionBleed` | bonus | (announces a bleed action) | action cards only; the acting minion must not have bled this turn; the bonus is not "(limited)" |
| `actionStealth` | amount | `StealthModified` at announce | action cards only — "+1 stealth action" |
| `addUncontrolledBlood` | amount, youngerOnly, minCapacity | `UncontrolledBloodAdded` on success | action cards, and masters (Zillah's Valley); target (an uncontrolled vampire, younger than the actor if required) fixed at announcement |
| `strikeHandBonus` | bonus | strike set | combat, choose-strike window, own strike unchosen |
| `strikeCombatEnds` | unlockSelf | strike set (+`MinionUnlocked`) | combat, choose-strike window; resolves before all other strikes |
| `setStrength` | value | `StrengthSet` | combat, before-range window; lasts the whole combat (frame-scoped) |
| `maneuver` | — | `RangeSet` | combat, range step, own maneuver moment (alternation) |
| `pressToContinue` | — | `PressUsed` | combat, press step, own press moment; not once a press-to-continue stands |
| `prevent` | base, perBloodX | `DamagePrevented` (+`BloodBurned` X) | combat, damage resolution, only by the minion taking the damage |
| `grantPress` | — | `PressGranted` | rider: a press credit spendable in this round's press step (continue or cancel) |
| `press` | continueOnly | `PressUsed` | combat, press step, own press moment |
| `lockMinion` / `addBloodToReadyVampire` / `moveOwnVampireBloodToPool` | (various) | `MinionLocked` / `BloodGained` / `BloodBurned`+`PoolGained` | one-shot masters, master phase window, gated on a remaining master phase action |
| `burnIfNotBlocking` | amount | deferred `BloodBurned` | rider registered on the action; applies at resolution unless the minion was the successful blocker |
| `poolGainOnBleedSuccess` / `bloodOnBleedSuccess` | amount, scope, youngerOnly | `PoolGained` / `BloodGained` / `UncontrolledBloodAdded` | action-card riders, contingent on a successful bleed of 1+ |

Mode features: `discipline` may be a list ("any one of"); multiple modes may
share a level (`variant` distinguishes "Maneuver or press"); `usable` rules
attach per-mode (Telepathic Misdirection's superior is a Deflection).
`delayedReplace` defers the replacement draw ("until your next unlock
phase" / "until after this action"). Master specs carry `poolCost` and
`trifle` (one refunded master phase action per phase); out-of-turn masters
(Sudden Reversal, hand-rolled) consume the next master phase's action.

**Permanents** (cards in play): a spec may declare `permanent` (seat-level
location or bearer-attached equipment) with `statics` — hand size,
transfers, intercept, stealth, `combatRoundDamage` (retainer combat
output), `pressPerCombat`, `opposingCannotCombatEnds` (Dog Pack) — that
derived values and the combat engine fold continuously, and `tags`
("vehicle": one per minion; "weapon"). Equipment compiles to an equip
action (undirected, +1 stealth, cost at resolution, attaches on success,
burned if blocked). `unique` blocks a second own copy (cross-player
uniqueness contests are NOT yet modeled — see CLAUDE.md gaps). Beyond
statics, in-play cards act through handler hooks: `abilityOptions` /
`useAbility` (lock-to-use, phase-limited "During X do Y" latches, weapon
maneuvers/strikes with the .44 commitment ruling) and
`onControllerUnlock` (automatic unlock-phase card text, Double Deuce).
The bespoke tail grew accordingly: The Barrens, Blood Doll, Vessel,
.44 Magnum, and the spec-plus-overlay allies/retainers (Double Deuce,
47th Street Royals, Homunculus).

**Retainers and allies** (allies/retainers gate,
docs/allies-retainers-design.md): `cardType: "retainer"` compiles to an
employ action (undirected, +1 stealth, attaches with `retainerLife` from
the mode chosen at announcement); `cardType: "ally"` compiles to a
recruit action — on success the ally becomes a minion (`kind: "ally"`,
life in the `blood` field, no disciplines, cannot act the turn it is
recruited) whose own card text rides as a self-attached permanent entry.

## 3. Usability rules (card-text timing clauses, as data)

`onlyDuringBleed` · `bleedTargetsYou` · `afterBlocksDeclined` ·
`byLockedMinion` · `oncePerUnlockPhase` · `byVampire` ("only usable by a
… vampire" — excludes allies, who may otherwise play requirement-free
minion cards). Each maps to one predicate in the compiler; card text like
Deflection's "after blocks are declined" becomes
`["bleedTargetsYou", "afterBlocksDeclined"]` and nothing else.

## 4. The bespoke tail

When a card's behavior exceeds the vocabulary (Forced Awakening's
"burn 1 blood if they do not block", Faceless Night's superior rider), the
choice is: **extend the vocabulary** if the pattern recurs, or write a
hand-rolled `CardHandler` beside the compiled ones — same interface, same
registration, same tests. Never special-case the engine.

## 5. Support flow (CLAUDE.md registry rules)

A card is flipped in `config/supported.json` only when it has (a) an
implementation in `src/cards/effects/cards.ts` and (b) a passing
deterministic scenario test. `tests/cards/supported.test.ts` enforces the
metadata side mechanically: every supported id has an implementation whose
name/cost/discipline match the generated registry, and every
implementation is flagged supported.

## 6. Current supported set

**174 cards** — the authoritative list is `config/supported.json`, enforced
against the implementations and the generated registry by
`tests/cards/supported.test.ts`; every card has a scenario test under
`tests/cards/`. Highlights of what each wave proved out:

| KRCG id | Card | Exercises |
|---|---|---|
| 100401 | Conditioning | bleed modifier, "(limited)" |
| 100518 | Deflection | redirect, basic-locks/superior-doesn't, decline timing |
| 101321 | On the Qui Vive | wake, locked-only, once per unlock phase |
| 100644 | Enhanced Senses | intercept "when needed", block-attempt scope |
| 101125 | Lost in Crowds | stealth "when needed" |
| 100845 | Govern the Unaligned | action card: enhanced bleed, deferred cost, superior uncontrolled-blood |
| 100999 | Intimidation | action card: modal basic/superior bleed |
| 100640 | Enchant Kindred | action card: younger-target enumeration |

Action cards additionally exercise: announcement as a card play (cancel
window applies; a canceled action card never locks its minion and is
replayable), cost paid only at resolution, card burned on success or
block, once-per-turn named-card limit, and enhanced bleeds counting as
real bleed actions (Deflection works on them; bleed-once-per-turn holds).

Combat cards (the combat gate):

| KRCG id | Card | Exercises |
|---|---|---|
| 102215 | Roundhouse | strike cards, hand-based damage bonus |
| 101144 | Majesty | combat-ends first-resolution, unlock rider, combat-card cost |
| 101993 | Torn Signpost | before-range window, combat-scoped strength override |
| 100918 | Hidden Strength | prevention, X-blood variable amounts, press-credit rider |
| 100077 | Apportation | maneuvers (range alternation), presses (continue) |

Allies and retainers (allies/retainers gate):

| KRCG id | Card | Exercises |
|---|---|---|
| 101411 | Political Ally | recruit action, cannot-act-this-turn, ally bleed (printed 3), unique |
| 102220 | Double Deuce | ally stealth static, automatic unlock-phase regen (`onControllerUnlock`) |
| 102217 | 47th Street Royals | in-play ally ability mid-action, burn-self, bleed reduction, impulse rewind on effect use |
| 101628 | Revenant | employ action, blood cost at resolution, retainer life, intercept static |
| 101249 | Mr. Winthrop | free employ, unique retainer |
| 101550 | Raven Spy | discipline-moded employ ([ani]/[ANI] life) |
| 101254 | Murder of Crows | `combatRoundDamage` ranged (environmental, source-less) |
| 102317 | Dread Mastiff | `combatRoundDamage` close-only; superior `pressPerCombat` |
| 100568 | Dog Pack | `opposingCannotCombatEnds` gating strike enumeration |
| 100932 | Homunculus | any-Methuselah unlock-phase ability window |

Rush actions (docs/rush-actions-design.md):

| KRCG id | Card | Exercises |
|---|---|---|
| 102306 | Umbrous Clutch | `actionEnterCombat` hand card; superior maneuver rider (`maneuver:credit`) |
| 100747 | Fleetness | modal bleed/rush; locked-only targets; +1 stealth action |
| 102344 | Twisted Bloodhound | employer rush via entry `actionOptions`; p. 20 per-copy per-turn limit |
| 102286 | Aggressive Corpse | ally self-rush; recruit blood cost |
| 102324 | Freakish Conglomeration | per-mode ally life; mandatory unlock life burn |
| 102144 | War Ghoul | rush (vampires only); enter-play burn chosen at announcement; each-round prevention; lock+burn-self to burn a location |

Politics (docs/politics-design.md): a `politicalAction` card compiles to
an undirected +1 stealth action (one per vampire per turn, vampires only)
whose success pushes a **referendum frame** — terms chosen only now
(`referendumTerms` hook), then polling on an impulse cycle (casting a
vote rewinds the impulse; quiescence closes it), then tally (more for
than against passes, ties fail) applying the card's `applyReferendum`
effects. Vote sources: titled ready vampires (`MinionState.title` ×
`TITLE_VOTES`), the Edge (burned for 1), the calling card, and one burned
political card per Methuselah. Referendum-effect primitives:
`refBurnPerMinion` (optionally locked-only), `refAllocateBurn`
(fixed or `"numSeats"` points), `refChooseSeatsBurn` (base + capacity
rider). Allocation/choice enumeration is shared helper code
(`enumerateAllocations`).

| KRCG id | Card | Exercises |
|---|---|---|
| 101056 | Kine Resources Contested | allocation terms (4 among ≥2); the full vote-source suite |
| 100059 | Anarchist Uprising | terms-less `refBurnPerMinion` |
| 100065 | Ancilla Empowerment | same primitive, second id |
| 100570 | Domain Challenge | `refBurnPerMinion` locked-only |
| 100414 | Conservative Agitation | `refAllocateBurn` with points = number of Methuselahs |
| 101271 | Neonate Breach | `refChooseSeatsBurn` chosen-seats + capacity rider |
| 101353 | Parity Shift | `requiresTitle`; bespoke take-from-richer allocation |
| 100131 | Banishment | bespoke minion-choice terms; ready younger vampire → uncontrolled |

Diablerie, rescue, and the blood hunt (docs/diablerie-design.md) are
**built-in actions**, not cards — no card specs, so the supported count is
unchanged. Diablerise and rescue-from-torpor are enumerated in the minion
phase against any vampire in torpor (directed/undirected by the torpor
vampire's controller; rescue's 2-blood cost split fixed at announcement).
A successful diablerise runs `commitDiablerie` (an indivisible unit:
victim's blood → diablerist, victim burned) then the automatic blood-hunt
referendum (`ReferendumFrame` variant "bloodHunt" — no terms, no
calling-card vote, burns the diablerist on a pass). A leave-torpor action
blocked by a vampire offers that blocker the diablerie via a
`DiablerieOfferFrame`. Deferred with TODOs: equipment-take (needs
equipment-move), older-victim Discipline gain (needs ash heap +
master-Discipline cards), Red List trophies. The V5 library has no
dedicated diablerie/rescue cards; the master modifiers (Depravity,
Carver's Meat Packing, Chantry, Saulot's Healing Touch) are a later sweep.

Second vocabulary sweep (tests/cards/sweep2.test.ts) — defensive/utility
cards fitting the existing primitives plus three small additions
(`actionGainBlood`; the combat `combatLimit: "round" | "combat"` "only
one X each round/combat" limit, recorded on the combat frame via
`isCombatCard`; and `requiresTitle` honored on action cards):

| KRCG id | Card | Exercises |
|---|---|---|
| 100834 | Glancing Blow | `prevent` 1, delayedReplace on a combat card |
| 101817 | Soak | `prevent` 2/4, `combatLimit: "round"` |
| 101588 | Rego Motum | `prevent` 2/4 at a blood cost, once per round |
| 101948 | Telepathic Counter | reaction bleed-reduction (`modifyBleed` negative) |
| 101613 | Restoration | `actionStealth` + `actionGainBlood` |
| 100782 | Fourth Tradition: The Accounting | `requiresTitle` + `addUncontrolledBlood` |

Weapons gate (docs/weapons-design.md, tests/cards/weapons.test.ts): a
data-driven `weapon` field on equipment specs (fixed `damage` gun or
`damage: null, handBonus` melee; `ranged`, `aggravated`,
`maneuverPerCombat`) drives a generic weapon handler mirroring the
`.44 Magnum` bespoke pattern. Cards: Assault Rifle, Flamethrower, Ivory
Bow, Femur of Toomler, Kali's Fang.

Strike-effects gate (docs/strike-effects-design.md,
tests/cards/strike-effects.test.ts): aggravated damage (no mend →
torpor; burns a wounded/torpor vampire that can't pay 1 blood/point),
`strikeDamage {amount, ranged, aggravated, riders}`, `strikeStealBlood`,
and the `onlyAfterFirstRound` combat usability. Cards: Body Flare (pro),
Walk of Flame (tha), Theft of Vitae (tha), Aid from Bats (ani).

A strike that a vampire's own card gives is `permanent.ownStrike` (Laika,
Aurora, Luca, Leopold), and a weapon's second strike is
`weapon.superiorStrike` (Tinglestripe). See docs/lasombra-design.md §8.6. For
what a strike or a card takes from the opponent, see §8.7: `stealMaster`,
`strikeBurnAllyOrRetainer`, `endsCombatAfter`, and `combatBloodDrain`.

Shapes from docs/lasombra-design.md §8.8 (tests/cards/lasombra-allies.test.ts)
and §8.9 (tests/cards/lasombra-ballots.test.ts):

| Field | What it does | Card |
|---|---|---|
| `grantedAction.do: "unlockVampire"` | an action to unlock any ready vampire, with `notSect` and `minCapacity` | Mylan Horseed |
| `allyAbilities.unlockBurnForBlood` | burn the ally in your unlock phase to add up to N blood to an empty ready vampire | Jake Washington |
| `playsAsVampireExcept` (static) | card types that an ally can't play "as a vampire" | Nocturn |
| `recruitAgain` (static) | after a successful recruit, the vampire can repeat it this turn for more blood | Nocturn |
| `ballots` (static) | ballots in the prisci block, beside the title's | Gratiano (G2) |
| `gainIfAbstained` | blood after a political action in which this vampire cast nothing | Alvaro (G2) |
| `freeDiscardUnlockOnPass` | a free unlock in the discard phase after its referendum passes | Antonio Delgado (G2) |
| `votesFromLostBearer` | the acting vampire gains the bearer's votes when the bearer is burned or goes to torpor | Political Struggle |
| `attachSelf.targetFilter.othersOnly` | another Methuselah's minion, asked again as the card lands | Political Struggle |

The hook `onPoliticalActionResolved` says which vampires cast in a political
action's referendum, once that referendum is over. `onActionResolved` fires
before it's called.

Shapes from docs/lasombra-design.md §8.10 (tests/cards/lasombra-naming.test.ts)
and §8.11 (tests/cards/lasombra-kernel-masters.test.ts):

| Field | What it does | Card |
|---|---|---|
| `barPreyMinionThisTurn` | while one vampire of yours acts this turn, a chosen minion of your prey's can't block or play reactions | Blind Spot |
| `actionDamageMinion.any` | any minion or retainer, ready or in torpor | Shadow Twin |
| `attachSelf.onActionTarget` | the card goes on the minion that its other clause named | Shadow Twin |
| `putInPlayOnSuccess.unlockActor` | unlock the acting minion as the card enters play | Song of Pan |
| `aura.tag` | an aura for minions with one tag, such as `changeling` | Song of Pan |
| `discardPhaseToll` | burn the card as your discard phase begins, and damage your minions that didn't bleed successfully | Song of Pan |
| `equipmentAbilities.lockToFailAction`, `lockForStealth` | lock the equipment to make an action directed at the bearer fail, or for stealth in the bearer's action | Zaire River Ferry |
| `attach.scope: "others"` | a master on another Methuselah's minion only | Legacy of Caine |
| `cannotHuntAsNormal` (static) | bars the basic hunt, and no other hunt | Legacy of Caine |
| `bearerStealHunt` | the bearer can hunt by stealing 1 blood from another vampire | Legacy of Caine |
| `bearerPoison` | 1 counter for each card of a Discipline that the bearer plays, and a burn when they pass its capacity | Vicissitude Poisoning |
| `contestLocation` | contest another Methuselah's location as if this were the same card | Political Seizure |

Shapes from docs/anarchs-design.md §8.2 (tests/cards/becoming-anarch.test.ts):

| Field | What it does | Card |
|---|---|---|
| `permanent.attach.becomesSect` | the vampire that this card goes on changes sect, before the card lands | Galaric's Legacy |
| `permanent.attach.untitled`, `notSect` | only a non-titled vampire, or one of no listed sect | Galaric's Legacy |
| `actionOthersDiscardRandom` | an action directed at each other Methuselah, who each discard 1 card at random | Border Skirmish |
| `actionBurnLife` | a directed action that burns life from another Methuselah's ally or retainer | Smash and Grab |
| `actionOnPermanent.seats: "predatorOrPrey"` | only your predator's or prey's cards | Smash and Grab |
| `failAction.lockSelf` | lock the reacting minion to make the action fail | The Mole |

Shapes from docs/anarchs-design.md §8.3 (tests/cards/anarchs-rushes.test.ts) and
§8.4 (tests/cards/anarchs-looks.test.ts):

| Field | What it does | Card |
|---|---|---|
| `rush.cost.edge` | a crypt rush that burns the Edge if it succeeds | Hrothulf |
| `rush.riders.strength` | strength for the actor in the rush's combat | Faruq |
| `statics.noContracts` | contracts can't be placed on the vampire | Iliana |
| `statics.firstStrikeWithGun` | first strike with a gun only | Ruth McGinley |
| `statics.silencesOpposingRetainers` | the opposing minion's retainers lose their abilities for the combat | Stanislava |
| `huntSkipsNextUnlock` | after a successful hunt, no normal unlock in the next unlock phase | Eddie Gaines |
| `unlockBloodFrom` | in your unlock phase, move blood from your ready vampire of a clan to this one | Ramona |
| `peekPreyHand` | in your unlock or master phase, if ready, look at a random card in your prey's hand, and with `discards` your prey discards it if it's of that type | Gerard Rafin, Kendrick |
| `unlockTopToBottom` | in your unlock phase, look at your top library card, and burn blood to move it to the bottom | Kurt Densch |
| `grantedAction.do: "drawThenDiscard"` | an action that draws cards, then discards down | Beckett |
| `replaceBonusDraw.onPlay` | the additional draw is asked when the card's as-played window closes, even if its replacement comes later | Ira Rivers |

Shapes from docs/anarchs-design.md §8.5 (tests/cards/anarchs-referendums.test.ts)
and §8.6 (tests/cards/anarchs-combat.test.ts):

| Field | What it does | Card |
|---|---|---|
| `statics.ownBloodVote` | once each referendum, burn blood for the vampire's own votes | Sundown |
| `interceptForBlood` (crypt) | once each action, burn blood for intercept | Ilyana Ravidovich |
| `lockToChangeVotes` | lock to change the votes and ballots of a vampire of one sect | Michael Luther |
| `combatBeginsDraw` | you can draw as the vampire enters combat, then discard down | Michael Luther |
| `refAllocateBloodBurn` | allocate points among ready vampires, who each burn that much blood | Free States Rant |
| `strengthForBlood` | once each combat, before range, burn blood for strength | Xaviar |
| `statics.strengthFromLastRound` | strength equal to the damage taken in the previous round | Ecstatic Agony |
| `statics.continuePressIfDamaged` | once each combat, a press to continue in a round that did damage | Ecstatic Agony |
| `pressStepDraw` | each press step, draw 1 card and discard down | Improvised Tactics |
| `longRangeStrike` | strike for ranged damage at long range, for the rest of the combat | Improvised Tactics |
| `maneuverForBlood` | once each round, burn blood for a maneuver | Improvised Tactics |

Shapes from docs/anarchs-design.md §8.7 (tests/cards/anarchs-actions.test.ts):

| Field | What it does | Card |
|---|---|---|
| `cancelAction` | cancel the block attempt and the action before it resolves; put it last in the mode | The Kiss of Ra |
| `blockerBurnsBlood` | the minion attempting to block burns blood | The Kiss of Ra |
| `blockerToTorpor` | the minion attempting to block goes to torpor | The Kiss of Ra |
| `handStrikesThisAction` | the vampire's hand strikes do more, aggravated damage in every combat of the action | Uncontrollable Rage |
| `selfDamageAfterAction.evenIfBlocked` | on an action card, the damage comes whether or not the action succeeds | Force of Will |
| `usable: ["byLockedMinion"]` on an action card | only a locked vampire can take the action, and it doesn't lock again | Force of Will |

Shapes from docs/anarchs-design.md §8.8 (tests/cards/anarchs-other-minions.test.ts
and tests/cards/anarchs-merge.test.ts):

| Field | What it does | Card |
|---|---|---|
| `permanent.vulnerableTo.outcome: "borrowBearer"` | an action on the vampire with this text: unlock it, and control it until the end of the turn | Gengis |
| `permanent.vulnerableTo.bearerCannotBlock` | that vampire can't block the action | Gengis |
| `permanent.masterSearchGrant` | any other vampire of a clan can search its controller's library for a Discipline master and put it on itself | Lord Ashton |
| `merged` (crypt) | the `[MERGED]` line: a sect, a title and its city, and `disciplines` (1 for one more level, `"superior"` for superior; only Gengis, Louis Fortier, and Maria Stone, all played by hand, use it). Every advanced vampire needs the field, `{}` if it prints no line, because without it the vampire can't merge | Jeremy MacNeil (ADV) |

Shapes from docs/sabbat-clans-design.md §8, waves I2 to I5
(tests/cards/sabbat-clans-library-wave.test.ts and the tests for the rush, bleed, and
votes waves):

| Field | What it does | Card |
|---|---|---|
| `statics.playCostMod.payerClan` | the discount goes by the clan of the vampire that pays, not by the card's icon | The Path of the Feral Heart |
| `statics.cannotPlayActionCards` | no card is played as an action; the combat half of an Action/Combat card is allowed | Beast |
| `setRange` | set the range before it's determined, each round or in the first round of the vampire's own rush | Cailean, Michael diCarlo |
| `grantedAction.target: "bledUnsuccessfully"` | bleed any Methuselah who attempted an unsuccessful bleed since your last turn | Donatien |
| `reduceBleedForBlood` | once each action, burn blood to reduce a bleed against you by an ally or a younger vampire | Greta Kircher |
| `interceptForBlood.repeatable`, `political`, `actingTitles` | no limit for each action, only in a political action, and only against those titles | Matteus |
| `statics.paysToMeetTitle` | burn blood to meet a requirement for a title that the vampire doesn't have | Matteus |
| `statics.bleedPerTargetAshVampire` | more bleed for each vampire in the target's ash heap | Yong-Sun (ADV) |
| `forcesAbstention` | burn blood, or lock the card, to make a vampire abstain | Kateline Nadasdy, Quentin, Demonstration |
| `statics.edgeVoteBonus` | burning the Edge gives its owner more votes | Vincent Day |
| `changeVotes` | change a younger vampire's votes and ballots to votes and ballots of your choice | Kindred Manipulation |
| `statics.controllerPoliticalVotes` | votes for the card's controller in a political action | City Gangrel Connections |
| `failsTitledCall`, `evenWithoutVotes` | the referendum fails if it requires a titled vampire; the bar covers votes gained later | Confusion of the Eye |

Waves I6 to I8 (tests/cards/sabbat-clans-blood-wave.test.ts, and the tests for the looks
and Ventrue waves):

| Field | What it does | Card |
|---|---|---|
| `oncePerTurnByName` | one card with that name each turn, for the table or for each Methuselah | Instability, Patronage |
| `eachKinBloodToUncontrolled` | each of your ready vampires of a clan gives blood to one in your uncontrolled region | Bay and Howl |
| `bloodStore` with `perClan` | enters play with 1 blood for each vampire of a clan that you control | Ventrue Investment |
| `unlockBloodTo` | in your unlock phase, move blood to any other controlled vampire of a sect | Kyle Strathcona |
| `unlockLeaveTorpor` | in your unlock phase, burn blood to leave torpor; it isn't an action | Venere |
| `burnToUnlockBearer` | the bearer burns the card to unlock, after the turn it was put in play | Zillah's Tears |
| `actionUnlockMinion.scope.youngerOfClan`, `unlockActor` | unlock a younger vampire of a clan, and the acting vampire | Patronage |
| `lockToLookAtPreyLibrary` | lock in your master phase to look at the top of your prey's library | Steam Tunnels |
| `bleedLibraryLook` | after your minion's successful bleed, look at the target's top library card, and lock to discard it | Courier |
| `unlockLockIfOutnumber` | in your unlock phase, lock every copy if you control more of them than Black Hand vampires | Marijava Thuggee |
| `grantedAction.do: "damageVampire"` | a directed action that damages a ready vampire | Marijava Thuggee |
| `burnVampire` | burn a vampire by sect, clan, and capacity, with `sinceLastTurn` for new ones only | Out of Control, Toy Chest Test |
| `unlockDrainOrBurnVampire` | in each unlock phase, that Methuselah burns pool, or burns a vampire to burn the card | Antediluvian Awakening |
| `statics.noBloodHuntIfDiablerized` | no blood hunt is called for the diablerie of this vampire | March Halcyon |
| `grantedAction.do: "addCounterToLocation"` | a directed action that puts a named counter on a location, and burns it at its cost | Dominique |
| `strikeCards`, `thisRoundOnly` | the opposing minion can't play strike cards; the effect covers one round | Thoughts Betrayed |

Waves I9 to I11 (tests/cards/sabbat-clans-counters-wave.test.ts,
tests/cards/sabbat-clans-claws-wave.test.ts, and
tests/cards/sabbat-clans-bishops-wave.test.ts):

| Field | What it does | Card |
|---|---|---|
| `weapon.aggravatedVsClan` | the weapon's damage is aggravated against one clan | Poker |
| `weapon.burnsIfPreventedBy` | burn the weapon if cards that require a Discipline prevent all of its damage | Poker |
| `actionBurnHavenOrLock` | a directed action that burns a haven, or locks an ally or a younger vampire, with optional damage | Brick Laying |
| `refSeatCounters` | the referendum gives counters to the chosen Methuselahs, and the counter has clauses of its own | Deploy the Hand |
| `firstStrikeThisRound`, `strikesUndodgeableRound` | first strike, or strikes that can't be dodged, for one round | Shadow Feint |
| `maneuverForBlood.thisRound` | the maneuver for blood is for this round only | Quick Meld |
| `statics.strikeBonusVsNonMortalAllies` | more strike damage against an ally that isn't mortal | Harry Reese |
| `statics.additionalStrikePerCombat` | one additional strike each combat, which the minion must use | Black Spiral Buddy |
| `masterPhaseBurn.by: "bearerController"` | only the bearer's controller can use a master phase action to burn the card | Talons of the Dead |
| `statics.tallyTaxAgainst` | a vampire that voted against the bearer's referendum burns blood at the tally | Hartmut Stover |
| `poolForEdge` | burn the Edge in your discard phase to gain pool | Hartmut Stover |
| `statics.mustDiablerizeOlder` | the vampire must attempt a diablerie of an older vampire in torpor, if it can | Phillipe Rigaud |
| `actionStripTitle` | choose one or more vampires with a title, who lose it and take unpreventable damage | Inquisition |

To move equipment from one minion to another, ask `mayTakeEquipment`. Diablerie does too.

Ask whether an entry is the minion itself with `isOwnCard`, and read a minion's own
text with `ownEntries`. A merged vampire has two cards, so `card.id === m.id`
misses one.

Use `cancelAction` only when a ruling says that the action never reached
resolution. Otherwise, use `endAction`.

Ask whether a minion can use equipment with `equipmentUseBarred`, not with
`cf.restrict`: Frenzy bars it for one round only.

Read a title with `effectiveTitle`, not with `m.title`: a title that doesn't fit
its vampire's sect gives nothing (p. 39). Read who an action is directed at with
`actionTargets` or `actionDirectedAt`, not with `af.target`, unless the action
is a bleed.

The hook `onActionEnded` fires as an action leaves the stack, successful or
not, before any combat that it queued.

Votes-during-polling gate (docs/polling-votes-design.md,
tests/cards/polling-votes.test.ts): the `referendum.polling` window
accepts card plays; `modifyVotes` grants the playing seat votes (an
action modifier by the caller, a reaction by others, dual via
`cardType: "modifierOrReaction"`); `lockGrant: "votes"` (+ `perPoolX`)
covers vote locations; and `{ all: [...] }` gives "requires all listed
disciplines" ([pot][pre]).

| KRCG id | Card | Exercises |
|---|---|---|
| 100157 | Bewitching Oration | action-modifier votes (+2/+4), caller-only |
| 101008 | Iron Glare | `{ all: [pot,pre] }`; vote mode / bleed mode |
| 101318 | Old Friends | bleed mode / vote mode; delayed replace |
| 102278 | Ominous Chorus | dual `modifierOrReaction`, Lasombra |
| 102231 | Party Out Of Bounds | Anarch reaction: reduce-bleed / votes / intercept |
| 102214 | Protected District | primogen reaction: reduce-bleed / +3 votes (flexible) |
| 102109 | Ventrue Headquarters | `lockGrant: "votes"` +3 |
| 101341 | Oxford University | `lockGrant: "votes"` `perPoolX` (burn X → +2X) |

Fourth sweep (tests/cards/sweep4.test.ts) reuses the clan tagging: the
`lockGrant` shape gained an `"uncontrolledBlood"` grant (lock in the
influence phase to add blood to an uncontrolled vampire of the clan —
Arcane Library / Art Museum / Ecoterrorists, for Tremere / Toreador /
Gangrel); `permanent.attachClan` attaches a static master to an own
clan vampire (Sight Beyond Sight → Salubri +1 intercept); and an
`onlyAtLongRange` combat usability (No Trace basic combat-ends).

Clan/sect gate (docs/clan-sect-design.md, tests/cards/clan-sect.test.ts)
— `MinionState.clan`/`sect`, a shared `meetsRequirements` (`requiresSect`
/ `requiresClan` / `requiresCapacity`, joining the existing
`requiresTitle`), and a generic clan/sect-locked location
(`permanent.lockGrant`: `grant` stealth/intercept, `clan`/`sect`,
`ownOnly`). Referendum tweaks: `refChooseSeatsBurn.capBonus` gained
`atLeast` (Empires Fall), `refAllocateBurn` gained `excludeSelf`
(Reckless Agitation).

| KRCG id | Card | Exercises |
|---|---|---|
| 100126/100629/101070/101326 | Backways / Elysian Fields / The Labyrinth / Opium Den | clan-lock stealth (Gangrel/Lasombra/Nosferatu/Ministry), ownOnly |
| 100777 | Fortune Teller Shop | clan-lock stealth (Ravnos), any actor |
| 101171 | Market Square | clan-lock intercept (Banu Haqim) |
| 100054 | Anarch Railroad | sect-lock stealth (Anarch) |
| 102318 | Empires Fall | `requiresSect` Sabbat; `refChooseSeatsBurn` atLeast-8 |
| 101567 | Reckless Agitation | `requiresSect` + `requiresCapacity`; `refAllocateBurn` excludeSelf |

Combat gate — dodge & additional strikes
(docs/dodge-additional-strikes-design.md, tests/cards/combat-strikes.test.ts)
— adds `strikeDodge` (a dodge strike) and `additionalStrike` (count,
`limited`, optional `perBloodX`), both in the `combat.chooseStrike`
window. The combat frame gained `strikeRound`, `additionalStrikes`, and
`usedLimitedAddl`; additional strikes run extra choose/resolve sub-rounds
after the normal pair.

| KRCG id | Card | Exercises |
|---|---|---|
| 100227 | Blur | 1 / 2 additional strikes (limited) |
| 101107 | Lightning Reflexes | additional strike / burn X for X (`perBloodX`) |
| 101523 | Pursuit | maneuver / additional strike |
| 101532 | Quickness | limited vs non-limited additional strike; one/round |
| 101778 | Side Strike | dodge / additional strike |
| 102185 | Wind Dance | dodge / dodge + additional strike |
| 102305 | Shadow Shift | additional strike / maneuver |
| 102275 | Arms of Ahriman | additional strike / dodge + additional strike |

Third sweep (tests/cards/sweep3.test.ts) adds `addStrength` (additive
"+N strength this combat", before-range), a combat-scoped `grantPress`
(`combat: true` → a `pressesCombat` credit), and `actionAddBloodToVampire`
(blood to a chosen in-play vampire):

| KRCG id | Card | Exercises |
|---|---|---|
| 102225 | Form of the Wolf | `addStrength`, combat-scoped press, `combatLimit: "combat"` |
| 100727 | Fifth Tradition: Hospitality | `requiresTitle` + `actionAddBloodToVampire` |
| 100594 | Dummy Corporation | bespoke reactive location: burn to reduce a bleed against you by 2 |

Known scope notes: On the Qui Vive's ally clause ("do not unlock as
normal next unlock phase") is a marked TODO — allies can play it, the
rider is not yet modeled; Lost in Crowds' Into Thin Air clause is moot
(card not in the V5 pool); contested titles (p. 19) are out of scope,
consistent with the cross-player-uniqueness non-invariant; a referendum
whose terms have no legal choice passes with no effect; Soak's
"non-aggravated" qualifier is a no-op (aggravated damage unmodeled);
Wind Dance superior's additional strike is modeled as free-choice rather
than a forced dodge (owner-approved deviation).
