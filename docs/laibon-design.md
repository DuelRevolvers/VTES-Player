# Bundle K: the four Laibon decks

**Status: being built.** §8 says which waves are done. The waves use the recommended answers in §5, except where §8 says otherwise.

Written on December 26, 2026, against version 0.14.33 with Bundle J's finished, uncommitted work in the tree. Counts and percentages come from scratch scripts outside the repo that read `config/supported.json`, `src/cards/registry.json`, `src/cards/catalog.json`, and `data/vtes-raw.json`. Claims about code come from reading it. No tests were run. Anything that wasn't checked says **not verified**. Line numbers drift, so search for the name.

`cards.ts`, `compile.ts`, `spec.ts`, and `summary.ts` are in `src/cards/effects/`. `engine.ts`, `derived.ts`, `state.ts`, `handlers.ts`, and `titles.ts` are in `src/engine/`. Page numbers are the printed ones in the Fifth Edition rulebook.

## 0. The decks and the openings

**59 distinct cards are missing: 24 vampires and 35 library cards.** The openings bring in 11 of the vampires for free, so 48 cards need building: 13 vampires and 35 library cards. No missing card is in two decks. `docs/precon-bundles-plan.md` §6 counts 40 library cards, but Forced March, Heidelberg Castle, Poker, Brick Laying, and Quicken Sight are built now.

| Deck (Legacies of Blood) | Size | Now | Copies left | Distinct cards left | Groups |
| --- | --- | ---: | ---: | --- | --- |
| Guruhi | 12 + 77 | 62 of 89, 69.7% | 27 | 6 vampires, 11 library | 3, 4 |
| Ishtarri | 12 + 77 | 69 of 89, 77.5% | 20 | 6 vampires, 6 library | 4 |
| Osebo | 12 + 77 | 63 of 89, 70.8% | 26 | 6 vampires, 8 library | 3, 4 |
| Akunanse | 12 + 77 | 55 of 89, 61.8% | 34 | 6 vampires, 10 library | 3, 4 |

Each crypt is six vampires, two copies each. Every one of them is a missing vampire today.

### 0.1 What to open

Open seven clan-group pairs in `config/crypt-groups.json`: **Guruhi 3 and 4, Ishtarri 4, Osebo 3 and 4, and Akunanse 3 and 4.** Then delete `"excludeSects": ["Laibon"]` and rewrite the `note`. The test for a free vampire is `isWhole` in `scripts/build-registry.mts`: it accepts "Laibon." and "Laibon magaji." and nothing with an ability.

**26 vampires come in with no code.** Capacity is in parentheses, and names in bold are in the decks.

| Opening | Free vampires |
| --- | --- |
| Guruhi 3 | **Sobayifa** (8, magaji) |
| Guruhi 4 | **Lumumba** (4), Fish (5), Fode Kourouma (5), Urenna Bunu (4) |
| Ishtarri 4 | **Honorine Ateba** (6), **Kenyatta** (4), **Ubende** (7, magaji), Abu Nuwasi (3), Elizabeth Conde (5), Panya, The Wicked (3) |
| Osebo 3 | None until Khalu is built |
| Osebo 4 | **Ismitta** (4), **Misrak** (2), **Uzoma** (5), Homa (6), Idrissa (4), Kamaria (3) |
| Akunanse 3 | **Sanjo** (6) |
| Akunanse 4 | **Dolie** (3), **Meno Ngari** (2), Hasani (4), Nestor Kaba (4), Socrate Cidibe (5) |
| Laibon in groups that are already open | Guedado (Tzimisce 4, 4), Kamau Jafari (Banu Haqim 4, 4), Tsunda (Ravnos 4, 6, magaji) |

- **Osebo 3 needs Khalu.** `tests/cards/pool-widening.test.ts` asserts that every open pair admits somebody. Build Khalu in the wave that opens Osebo 3.
- **Laibon with abilities stay out** of the open groups: Adhiambo, Demdemeh, Olugbenga, Onaedo, Otieno, and Wamukota. The reason changes from the sect to the unbuilt ability.

### 0.2 What the engine already has

| Piece | State | Work |
| --- | --- | --- |
| Sect | `Sect` includes `laibon` | Fix its comment, which says that only hand play reaches it |
| Titles | `VampireTitle` has `magaji` and `kholo`. `TITLE_SECT` ties both to Laibon, and `TITLE_VOTES` gives each 2 (p. 40) | None |
| Contests | `titleContestKey` keys a kholo by clan and gives magaji no key, as p. 40 says | None |
| Clans | `CLANS` lacks all four. `ALL_CLANS` has them | Add four |
| Disciplines | `DISCIPLINES` lacks **`abo`** (Abombwe) and **`spi`** (Spiritus, Sobayifa's) | Add both. `docs/precon-bundles-plan.md` names only Abombwe |
| Names | `DISCIPLINE_NAMES` in `catalog.ts` has both | None |
| Crypt text and labels | `readCryptClause` in `src/ui/cardinfo.ts` reads both titles, and `choices.ts` and `narrate.ts` in `src/ui/` have words for the sect | Check one table by eye |
| Aye and Orun | No card in the four decks uses either | None |

**Inert cards that go live:** Uncontrolled Impulse (Ishtarri), Base Hunting Ground (Osebo), and the Discipline master Abombwe (100009) are built already. Test one option of each in K1.

### 0.3 Tests and files that change

- `pool-widening.test.ts` asserts that no Laibon is in the pool, and `clan-vocabulary.test.ts` and `burn-the-equipment.test.ts` fix the lists of clans and Disciplines.
- `tzimisce-data-wave.test.ts` (Guedado), `sabbat-clans-data-wave.test.ts` (Kamau Jafari), and `red-list-openings-wave.test.ts` (Tsunda) keep a vampire out who now comes in. `lasombra-data-wave.test.ts` gives the wrong reason for Onaedo and Otieno.
- `hand-play-modifier-placing.test.ts` refuses the four kholos for hand play ("the family is stopped"), and `src/ui/handcards.ts` has the matching reader. Building them doesn't change how a dealt, unbuilt card is read, but these tests must use another source of the sentence or go.
- These hand-play tests also name cards of this bundle, so check each one in the wave that builds the card: `hand-play-damage` (Elephant Guardian), `-party` (The Guruhi Are the Land), `-shakar` (Legendary Vampire), `-library-look` (Biague), `-permanents` (Rowan Ring, Marijava Ghoul), `-masters` (Secret Passage, Jungle Hunting Ground), `-merge` and `-merge-reader` (Batsheva, Jibade, Cesewayo, Kamiri), `-vampires` (Uchenna), `-vampire-audit` (Khalu), and `puts-vampire-in-play` (Jibade).
- Regenerate the files that `docs/red-list-design.md` §0.1 lists: the registry, catalog, report, deck norms, and status documents.

## 1. Waves

Each percentage counts copies out of 89.

| After | Cards built | Guruhi | Ishtarri | Osebo | Akunanse |
| --- | ---: | ---: | ---: | ---: | ---: |
| Now | 0 | 69.7% | 77.5% | 70.8% | 61.8% |
| The openings | 0 | 74.2% | 84.3% | 77.5% | 68.5% |
| K1: openings and data | 10 | 80.9% | 84.3% | 92.1% | 71.9% |
| K2: action conditions | 18 | 86.5% | 92.1% | 94.4% | 71.9% |
| K3: frenzy reflexes and failed actions | 24 | 86.5% | 94.4% | 94.4% | 91.0% |
| K4: blood and the unlock phase | 31 | 89.9% | 95.5% | 94.4% | 97.8% |
| K5: combat | 38 | 93.3% | 98.9% | 98.9% | 97.8% |
| K6: referendums | 43 | 97.8% | 98.9% | 98.9% | 98.9% |
| K7: the kholos | 47 | 98.9% | **100%** | **100%** | **100%** |
| K8: Charming Lobby | 48 | **100%** | 100% | 100% | 100% |

- **K1 comes first,** because it opens the groups and fixes the fuzz check.
- **K2 to K5 can change places.** K5's Improvised Flamethrower and K3 both touch the as-played and damage windows, so don't build them at the same time.
- **K6 comes before K7,** because Overseer brings the first title card that replaces another title. K7 needs that to be right.
- **K7 and K8 stand alone,** because they hold the riskiest engine work (§3).

The cards of each wave:

| Wave | Cards |
| --- | --- |
| K1 (10) | Tatu Sawosa 201349, Amavi 200066, Batsheva 200176, Cesewayo 200262, Aren 200130, Nangila Were 201036, Khalu 200779, The Parthenon 101355, Enforcer 100642, Ancestor's Insight 100062 |
| K2 (8) | Shasa Abu Badr 201277, Marijava Ghoul 101164, Jibade el-Bahrawi 200703, Ganhuru 200493, The Guruhi Are the Land 100873, Psychic Projection 101509, New in Town 101278, Legendary Vampire 101091 |
| K3 (6) | Devil-Channel: Hands 100539, Devil-Channel: Throat 100540, Invoking the Beast 101006, Predator's Mastery 101478, Unseen Hibernation 102081, Secret Passage 101710 |
| K4 (7) | Palace Hunting Ground 101344, Jungle Hunting Ground 101030, Ugadja 201402, Uchenna 201401, Kamiri wa Itherero 200749, Reliquary: Biague 101597, Reliquary: Akunanse Remains 101596 |
| K5 (7) | Elephant Guardian 100626, Kerrie 101039, Disguised Weapon 100555, Improvised Flamethrower 100964, Riposte 101637, The Death of My Conscience 100507, Rowan Ring 101655 |
| K6 (5) | Awe 100119, Overseer 101339, King's Favor 101058, Political Flux 101414, Rumors of Gehenna 101663 |
| K7 (4) | Akunanse Kholo 100034, Guruhi Kholo 100874, Ishtarri Kholo 101011, Osebo Kholo 101332 |
| K8 (1) | Charming Lobby 100334 |

## 2. The cards

"Reuses" names code that exists. "New" is what this bundle adds.

### K1: openings and data

| Card | Reuses | New |
| --- | --- | --- |
| Tatu, Amavi | `flatCrypt` with `strength` or `bleed` | None |
| Batsheva | `condCrypt` with `strength` and `inCombatWith: { clan }` | None |
| Cesewayo | `interceptForBlood`, as Ilyana Ravidovich has it. The sect and title come from the crypt line | None |
| Aren | `tallyTaxAgainst` (Hartmut Stover), and `stealth` with `actionCardTypes: ["politicalAction"]` (Jessica ADV), which also covers a political action that a card in play grants | None |
| Nangila | `rushCrypt`, and `condCrypt` with `handSize: 1, whileReady: true` (Carmelita Neillson) | None. Her controller discards down when she goes to torpor or burns (fixed December 31, 2026: `docs/engine-bugs-stage-1-design.md` §1) |
| Khalu | `card.asPlayed` through `abilityOptionsFor`, and `cancelPendingCard(true)`, as Direct Intervention does | A crypt clause: burn 5 blood to cancel a minion card that your predator or prey plays |
| The Parthenon | `permanent.lockForMasterAction` (Isanwayen). It's a unique location for 2 pool | None |
| Enforcer | `attachSelf` with `strength`, `exclusiveKey`, and `actionStealth` | None |
| Ancestor's Insight | `modifierOrReaction` with a `role` on each mode, `modifyBleed`, and a required sect | None |

- **Khalu works from torpor too,** because his text doesn't say "ready" [LSJ 20011022]. The canceled card was still played, no replacement comes until the window closes, and a limited effect doesn't use its limit [LSJ 20061207] [ANK 20190104] [LSJ 20030224].
- **Fix the capacity check in `tests/engine/fuzz-game.ts` in this wave** (§6).

### K2: action conditions

| Card | Reuses | New |
| --- | --- | --- |
| Shasa, Marijava Ghoul | `ConditionalStatic` with `bleed` or `stealth` | A term for the Discipline that the announcing card requires |
| Jibade | Conditional `stealth` with `actionCardTypes` (ally, retainer) and `actionCardTags: ["putsVampireInPlay"]` (João Bilé), and `playCostMod` with `pays: "bloodOrPool"` and `cardTypes` | None |
| Ganhuru | `whileReadyNamed` (Rurik Rakoczy), which reads any controller, as the text does | The retainer clause `preventPerCombat` with `preventNonAggOnly`, on a vampire. A pool gain when a bleed of your prey succeeds |
| The Guruhi Are the Land | `CardMode.actionIf`, `modifyBleed` (limited), `addHuntBonusBlood`, `unlockAfterResolution` | None |
| Psychic Projection | `attachSelf` with `target: "ownMinion"` and a `conditional` intercept, `putInPlayOnSuccess`, and `burnAtControllerUnlock` | None |
| New in Town | A master that attaches to any Methuselah's vampire, `vulnerableTo` with `bearerOnly`, and `stealth: -1` | A maximum capacity on the attach, if it has none (**not verified**), and when a vampire came to the ready region in an influence phase |
| Legendary Vampire | An attach with `minCapacity: 7`, `bleed: 2`, `votes: 2`, and `vulnerableTo` with a political action | The same record |

- **The Discipline term reads the mode that's played.** A card with several Disciplines requires those being used [LSJ 20011204-3] [PIB 20130704]. `ActionAnnounced` carries the card's types and tags but not its Disciplines, so add `cardDisciplines`, filled from `requiresDisciplines`. An action that a card in play grants doesn't require Presence unless the text says so [LSJ 20080604].
- **The Summoning at superior gives Jibade +1 stealth** [LSJ 20091207]. The tag covers it.
- **Aggravated damage stays out of Ganhuru's reach,** even when he treats it as normal [LSJ 20040812-2] [PIB 20130327].
- **The entry record is new.** `enteredPlayTurn` covers every way into play, and both cards name the influence phase. Record the turn and whose influence phase it was as `VampireEnteredPlay` is reduced. A merge isn't an entry [LSJ 20030519-2].

### K3: frenzy reflexes and failed actions

Five cards share the line "[REFLEX] Cancel a frenzy card played on this vampire as it is played".

- **Reuses:** the reflex mode of Fae Contortion (`cancelCombatCard` with `keywords`) shows how a hand card answers in `card.asPlayed`. The target logic is in `permanent.frenzyCancel` (`compile.ts`), which already sorts frenzy actions, masters, and combat cards by the minion that each is played on.
- **New:** move that logic into one function, `frenzyPlayedOn(state, play)`, that both callers use. Add a primitive, `cancelFrenzyOnSelf`. It works in and out of combat, because Rötschreck is a master and Deep Song is an action.
- **The canceled card's cost is still paid** unless it's an action card [RBK cancel-a-card] [ANK 20260216]. So this calls `cancelPendingCard(false)`, unlike Khalu.
- **Any frenzy card that targets, selects, chooses, or affects the vampire counts** [LSJ 20051113].
- **`frenzy: true` is on the whole card today.** For Hands and Throat, only the second line is a frenzy. Add the flag to `CardMode`, or their reflex would count as a frenzy card.

| Card | Its other line reuses | New |
| --- | --- | --- |
| Devil-Channel: Hands | `handStrikesAggravatedCombat`, `grantPress` | None |
| Invoking the Beast | A combat-long `strength`, `combatLimit: "combat"`, `grantPress` | None |
| Predator's Mastery | `modifyBleed` (limited), `blockRestriction` | Two filters: non-mortal allies, and vampires with capacity below 5. `blockRestriction` takes only all allies, all vampires, titled, chosen, or all |
| Devil-Channel: Throat | `failBlockAttempt` with `blockerAllyOrYounger` | "Non-werewolf", and a lock of the blocker at superior |
| Unseen Hibernation | `failAction`, `actingIf` with `notOlder`, `notDuringOrAfterBlock`, `alsoByLockedMinion` for the superior mode only | "An action directed at this vampire", if no rule asks for the vampire itself: **not verified** |
| Secret Passage | A master on your ready minion with `exclusiveKey`, and `burnToFailAction` | The clause on a master instead of a retainer, for any minion, and only while the bearer is ready |

- **Neither card that fails an action works during or after a block** [ANK 20260316] [LSJ 20041022]. The failed action reached resolution, so it can't be repeated (NRA), and it wasn't blocked [ANK 20211015] [LSJ 20070219].

### K4: blood and the unlock phase

| Card | Reuses | New |
| --- | --- | --- |
| Palace Hunting Ground | `permanent.huntingGround` with `clan`. Its cost is 1 pool, so the `huntingGround` factory doesn't fit | A term that skips a vampire with no blood |
| Jungle Hunting Ground | `bloodStore`, and `usedHuntingGroundThisTurn` | Two unlock-phase uses: lock to add 1 (below 3), or lock to move all to a ready Laibon |
| Ugadja | The `grantedAction` list and `UncontrolledBloodAdded` | An arm: move up to 2 of his blood to a younger Laibon in your uncontrolled region |
| Uchenna | `discardFromHand(seat, card, false)`, then `drawUpToHandSize` | A master-phase use for 1 blood |
| Kamiri | `blockToll` with `kinds: ["vampire"]` (Dominion) | A `younger` term in `blockTollFor`, and a burn at the end of the action |
| Reliquary: Biague | The looks behind `lockToLookAtPreyLibrary` and `peekPreyHand` | Any Methuselah, a reveal when the card needs no Discipline, and 1 blood to see the hand |
| Reliquary: Akunanse Remains | `capacityBonusIfClan`, `bleed` with `bearerClan`, `entry.chosenDiscipline` | A choice in each of your unlock phases, and a static that adds one level of the chosen Discipline |

- **Kamiri's burn needs a combat,** and it happens at the end of the action whoever won. It doesn't count as Kamiri burning the ally [LSJ 20090922] [ANK 20181022]. A vampire that isn't younger blocks for free.
- **Biague's bearer must be a ready Laibon.** The card has no clan requirement, so anybody can equip it.
- **Akunanse Remains works only for an Akunanse.** Another minion can take it [ANK 20180719-3]. `capacityBonusIfClan` without `whileTitle` already says that, and it's why K1 fixes the fuzz check.

### K5: combat

| Card | Reuses | New |
| --- | --- | --- |
| Elephant Guardian | `combatRoundDamage: { amount: 2, ranged: false }`, `exclusiveKey`, and 3 life with the animal tag | A term: only against the acting minion |
| Riposte | `strikeCombatEnds` with `afterCombatEnds.damage` (close range only), and `onlyAfterFirstRound` | `ofStrike` on `afterCombatEnds.damage`. Its damage is a strike's, so an aim such as Target Vitals adds to it, though it's done after combat [ANK 20170111] [PIB 20130319]. Catatonic Fear's is only an effect, so an aim doesn't |
| The Death of My Conscience | The step before strikes, a combat-long `strength`, and the hold until after combat | A choice of up to four hand cards, each worth 1 or 2 strength |
| Disguised Weapon | `playFromHand` with `tags: ["weapon"]` (Concealed Weapon, without its caps) | At superior, the same play in `combat.chooseStrike`, after which the vampire still chooses a strike |
| Improvised Flamethrower | `weapon` with `usableOnce: "combat"` | A trigger on damage that the opposing minion inflicts at long range |
| Kerrie | `weapon.handBonus`, and `superiorStrike` for the second strike | Out of play until the end of the action |
| Rowan Ring | `strikeIncapacitate` with `vampireOnly`, `moveAttachment`, and `mayTakeEquipment` | A mark on the victim: no normal unlock until the vampire leaves torpor |

- **Read the acting minion from the action frame for Elephant Guardian,** not from the combat's acting side. The damage is environmental, comes from the retainer, and lands through a dodge but not through combat ends [ANK 20180612] [RTR 19941109] [TOM 19951216].
- **The Flamethrower burns even when the damage is prevented or ignored** [LSJ 20040802]. A second copy gives a second use [ANK 20230316].
- **Kerrie's ranged strike is weapon damage** [LSJ 20051220], and the weapon counts as a ranged weapon [LSJ 20060825]. A weapon that's out of play can't burn, and the acting Methuselah orders the effects at the end of the action [LSJ 20100211-2].
- **Rowan Ring:** no prevention, close range only, and extra damage does nothing [LSJ 19980219] [RTR 19960221]. The victim counts as wounded [LSJ 20090622-2]. If the victim can't have equipment, the ring burns and the unlock effect still applies. It also applies if the ring later burns or moves [LSJ 19980831], so the mark goes on the vampire and not on the ring.
- **Disguised Weapon doesn't play the weapon** and isn't an equip action, so reductions for actions don't count [ANK 20201229] [LSJ 20090115-1]. If the weapon contests one in play, neither can be used, and a strike already chosen with it does nothing [LSJ 19980319].

### K6: referendums

| Card | Reuses | New |
| --- | --- | --- |
| Awe | The vote grant to the playing vampire, and one option for each X, as `bankStealth` does | A grant of X + 1 or 2X + 1. X can be 0 [LSJ 20030502] |
| Overseer | `refPutInPlay` with `onActor` and `grantsTitle: "magaji"`, `voteBonusClan: "Guruhi"`, and a required sect and capacity | A rider: votes and ballots in favor by a magaji don't count |
| King's Favor | The vote grant, and `keywords: ["boon"]` (`barsBoons` reads the tag) | A check of the margin at the tally, and a card in play that names two vampires |
| Political Flux | The terms step | `GameState.nextOustPool`, read where `oustBatch` pays 6 pool |
| Rumors of Gehenna | `refPutInPlayOnSeats` with `choose: "oneOrMore"`, and `vulnerableTo` with a political action | A base of 2 master phase actions for the chosen Methuselahs |

- **None of these is playable while a referendum passes automatically** [PIB 20150105] [LSJ 19980107]. `referendumOpenToPlay` answers that. `notInBloodHunt` keeps modifiers and reactions out of a blood hunt (p. 35).
- **King's Favor's card says two things in play:** the acting vampire can't block that Guruhi, and its controller can burn it in any Methuselah's unlock phase to move up to 3 blood. `nextUnlockAbilitySeat` already asks other Methuselahs in the unlock phase.
- **`refPutInPlayOnSeats` skips a Methuselah that a card of the same name already names,** because the two built cards print that. Rumors doesn't, so make the exclusion a flag.
- **Rumors changes the base, not the count.** The line in `engine.ts` that sets `masterActionsLeft` to 1 sets 2 instead. The out-of-turn debt and The Parthenon's extra action still apply.

### K7: the kholos

"Only usable during a referendum. Usable by a locked vampire. Title. Put this card on this Laibon \<clan\> to represent the unique Laibon title of \<clan\> Kholo (worth 2 votes). Not usable if there are any older ready untitled Laibon \<clan\>. Whenever this vampire is not a ready Laibon \<clan\> or there is an older ready untitled Laibon \<clan\>, move this card to (one of) the oldest ready untitled Laibon \<clan\> (if any)."

One factory, `clanKholo(id, name, clan)`, builds all four.

- **The play:** a polling-step mode for a `modifierOrReaction` card. It needs a new primitive that attaches the played card and emits `TitleGranted`. The polling branch in `compile.ts` offers reactions only to minions that pass `canReact`, so it must read `alsoByLockedMinion`.
- **The gate:** no older ready untitled Laibon of the clan, under any controller. "Untitled" means that `effectiveTitle` is null, so a contested or dormant title counts as none (p. 18) [ANK 20190211]. "Older" means a strictly larger derived capacity (p. 5).
- **The move:** a new declarative field, `permanent.titleSeeks: { clan, sect }`, and one step in the settle loop beside `settleContests`. No code names a card. The step moves the card and emits `TitleLost` and `TitleGranted`. A tie raises a choice.
- **Leaving the ready region:** `notifyLeaveReady` fires before the burn or the move to torpor, while the card is still on the vampire. The move happens there, and it leaves out the vampire that's going.
- **It settles.** The card moves only to a strictly older vampire or away from one that doesn't qualify, so it can't go back and forth.
- **The title card and its title stay together.** Today a title card keeps its `title` tag after another title replaces it (§7, defect 1). K6 fixes that, because Overseer on a kholo reaches it.

### K8: Charming Lobby

"+1 stealth political action. [pre] This vampire calls a referendum listed on a political action card in your hand (play that card) or allowed by an effect in play. If the referendum passes, then the next referendum called by any vampire thereafter passes automatically. [PRE] As above, and this vampire gains 2 votes in that first referendum."

- **Reuses:** `ActionFrame.referendumSource`, which `callReferendum` reads before the action's own card, and the flag `ReferendumFrame.autoPass`.
- **Choosing:** the card or effect is chosen as the action is announced, before Lobby is replaced [RTR 19991001] [LSJ 20101210]. The log says that a card was set aside, and doesn't name it [ANK 20220704].
- **If the action is canceled, blocked, or fails,** the chosen card stays in the hand [ANK 20180925-2]. After Delaying Tactics it goes back to the hand, and Lobby is the action that's barred [ANK 20201029-2].
- **At resolution** the chosen card counts as played, can't be canceled as it's played, gives its own vote, and costs what it costs, with X chosen then [ANK 20220704] [LSJ 20090113-3] [LSJ 20100819]. Its cost isn't the action's cost [LSJ 20091021]. Its requirements apply but aren't the action's [LSJ 20100725].
- **Not offered:** cards that are playable "as if from hand" [ANK 20201029].
- **Lobby isn't a political action card,** so it can't be burned for a vote [ANK 20220704].
- **The next referendum:** a new `GameState.nextReferendumAutoPasses`. `SeatState.autoPassReferendum` belongs to one Methuselah and waits for that Methuselah's vampire. Any vampire's referendum uses this one up [PIB 20110719]. A blood hunt doesn't [TOM 19950921].

## 3. Engine work, in order of risk

1. **A title card that moves by itself** (K7). It runs in the settle loop, between any two events, and in the middle of a combat or referendum. It can raise a choice there. It must cost nothing when no such card is in play: test for the field first, and scan the vampires only then.
2. **Titles by card, without a pool contest** (K6 and K7). The built title cards use `unique: true`, which makes the *card* contested for 1 pool. A kholo's *title* is contested, for 1 blood (§5, question 5). Losing a title must also take the card that stands for it.
3. **Charming Lobby** (K8). A second card leaves the hand at resolution, with its own cost and requirements. Every reader of "the card that called this referendum" must get the chosen card, and every reader of "the action's card" must get Lobby.
4. **One function for a frenzy card's target** (K3). It changes a built card's code (`frenzyCancel`). That card's tests guard it.
5. **Equipping while choosing a strike** (K5). The strike window has no play that isn't a strike today, apart from the maneuver case. The window must open again with the new weapon.
6. **Out of play until the end of the action** (K5). Everything that reads attached equipment must skip Kerrie. Follow `silenced`, which `activeEntries` already leaves out. Whether each weapon reader uses `activeEntries` is **not verified**.
7. **The damage trigger at long range** (K5). It fires on damage that was prevented, so it belongs where damage is inflicted, before prevention removes it.
8. **The base of master phase actions** (K6). It's one line, and every turn reads it.
9. **Everything else** is a new term on a filter or a new arm beside a built one.

## 4. Bots, the screen, and tests

### Bots

A bot reads effects, never names. Each new primitive needs an entry in `EFFECT_TAGS` (`summary.ts`), or the code doesn't compile.

| Effect | How a bot values it |
| --- | --- |
| Title cards | 2 votes, less the votes of the title that it replaces. Use `idleOn` for a kholo on a vampire that has a title worth as much |
| Frenzy reflex, Khalu's cancel | `deny`. Khalu pays 5 blood, so weigh the canceled card's own summary against that blood, and never cancel a card that helps him |
| Failed actions | `deny`, by the worth of the action that fails |
| Awe | The smallest X that changes the result, as the bot already does for blood votes: **not verified** |
| King's Favor | 3 votes when it wants the referendum to pass, and the blood when it doesn't care |
| Political Flux | A high number if its own prey is the weakest, a low number if its predator is about to oust it. Its vote follows from the same number |
| Rumors | Choose itself. An opponent gains as much as the bot does, so choose nobody else |
| Charming Lobby | The value of the best referendum in hand, plus 2 votes at superior. The automatic pass is a small plus only if the bot can call the next referendum this turn |
| The Death of My Conscience | Burn the cards that it would discard, and only if the strength changes the damage result |
| Rowan Ring, Flamethrower | `damage`. The Flamethrower's risk counts against it when the opponent has a ranged strike |

### The screen

- **Votes and titles:** a kholo or magaji shows as the other titles do. When a kholo moves, the log says from whom, to whom, and why.
- **Title contests:** the existing questions, "burns 1 blood to keep contesting" and "yields the title", cover a kholo.
- **Badges:** "Out of play until the end of the action" on Kerrie, "Doesn't unlock in torpor" on Rowan Ring's victim, the chosen Discipline on Akunanse Remains, and the chosen Methuselahs on Rumors.
- **Table notes:** "The next oust pays N pool" and "The next referendum passes automatically". Both change what any player wants to do, so everybody sees them.
- **Prompts:** the kholo tie, Lobby's referendum, King's Favor's 0 to 3 blood, Flux's number, and Biague's library and blood.
- **Hidden information:** a card that Lobby sets aside and cards that Biague shows only to its controller must not reach other seats. Test this with the wire view.

### Tests that prove each card

Each wave gets one test file. It tests each line of each card, at each level, and what must not be offered. The negatives that matter most:

| Card | Must not be offered or must not happen |
| --- | --- |
| Shasa, Marijava Ghoul | A plain bleed, a card at a mode that needs another Discipline, an action from a card in play |
| Ganhuru | Aggravated damage, a second use in the combat, the pool when Ubende is in torpor or the bleed isn't of your prey |
| New in Town | Capacity 8 or more, a vampire that The Embrace or another card brought in, one that moved during your last turn |
| Legendary Vampire | Capacity 6, a merged vampire, a vampire that entered by an action |
| The five reflexes | A frenzy played on another vampire, a card that isn't a frenzy, and the reflex itself treated as a frenzy |
| Throat | A werewolf, a vampire that isn't younger |
| Predator's Mastery | At superior, a mortal ally can still block |
| Unseen Hibernation | An older acting vampire, a bleed (it's directed at the Methuselah), a block under way, and a locked vampire with basic Abombwe |
| Secret Passage | A bearer in torpor, a second one on the same minion |
| Palace | A Guruhi with no blood |
| Akunanse Remains | A bearer of another clan gets no bleed, capacity, or Discipline |
| Elephant Guardian | Long range, the bearer as the acting minion, combat ends |
| Flamethrower | Damage at close range, damage from a retainer, a second use of one copy |
| Rowan Ring | An ally, long range. The victim still can't unlock after the ring moves, and unlocks normally after leaving torpor |
| Overseer | A magaji's vote for doesn't count, and a magaji's vote against does |
| King's Favor | Not put in play when the margin is larger than the votes that this Guruhi cast |
| Political Flux | A predator who goes out in the same oust gets nothing (p. 44) and doesn't use it up |
| Kholos | An older ready untitled Laibon of the clan anywhere at the table, a blood hunt, an automatic pass. No move to a vampire of equal capacity, a titled one, one in torpor, or one that isn't Laibon |
| Charming Lobby | A referendum whose requirements the vampire doesn't meet, a card burned for a vote after Lobby supplied one, a blood hunt that uses up the automatic pass |

## 5. Open questions and the recommended answers

The source is in brackets. "Unsettled" means that no ruling in `rulings.json` and no rulebook page answers it.

1. **Open the seven pairs, and drop the Laibon exclusion?** RECOMMENDED: yes. Guedado, Kamau Jafari, and Tsunda come in too. [The owner opens each group.]
2. **Can a kholo move to another Methuselah's vampire?** RECOMMENDED: yes. The text names "the oldest ready untitled Laibon", with no controller, and the title is unique to the clan at the whole table (p. 40). The card then answers to the new bearer's controller: "A minion card in play is controlled by the controller of the minion it is on" (p. 10), and the kholos print no exception. So it leaves the game when its bearer's Methuselah is ousted, and it stays when only its owner is (p. 37). It burns to its owner's ash heap (p. 16). [Card text; pp. 10, 16, 37]
3. **A tie for the oldest: who chooses?** "(One of)" gives no answer. RECOMMENDED: the bearer's controller, who controls the card (p. 10). If the bearer is leaving play, it's their last controller. **Unsettled.**
4. **Does a kholo burn with its bearer, or move first?** RECOMMENDED: it moves, if somebody qualifies. "Whenever this vampire is not a ready Laibon" is true of a vampire that burns. If nobody qualifies, it burns with the vampire, and in torpor it stays on the vampire. Regent prints a move only for diablerie, but Regent has no "whenever" sentence. **Unsettled.**
5. **What does contesting a kholo cost?** RECOMMENDED: 1 blood from each vampire, as for any title (p. 18). The cards don't say "unique card". They represent a unique title. While the contest lasts, the card is face down and out of play, so it doesn't move [LSJ 20070808-2, on Regent and the Fee Stakes]. A yielded title burns its card.
6. **What happens to a title card when its vampire gains another title?** RECOMMENDED: it burns. The vampire loses the first title (p. 39), and the card is nothing but that title. Overseer on a kholo and a kholo on a magaji both reach this. A kholo doesn't move instead, because its bearer is still a ready Laibon of the clan. **Unsettled** for the card itself. The loss of the title is settled.
7. **Do a kholo's 2 votes count in the referendum where it's played?** RECOMMENDED: yes, at once. Votes come from the titles during the polling step (p. 40), and a gained vote can be cast later (p. 27). A vote already cast stays if the card then moves (p. 27).
8. **Overseer: may a magaji still vote for it?** RECOMMENDED: yes, and the votes don't count at the tally. "Ignored" isn't "cannot cast", so Bribes still pays its Methuselah. The caller becomes a magaji only after the tally, so the caller's own votes count, unless the caller was one already. [Card text]
9. **King's Favor: which votes are "the number of votes this Guruhi cast"?** RECOMMENDED: all of the vampire's votes in favor, title and other cards included. The margin is votes for minus votes against. [Card text; p. 27]
10. **King's Favor: what if either vampire leaves play or goes to torpor?** RECOMMENDED: torpor changes nothing, because the text doesn't say "ready". If either leaves play, the card stays and does nothing. **Unsettled.**
11. **Political Flux: who uses it up?** RECOMMENDED: the next predator who's paid for an oust, whenever that is. A second Flux replaces the number. If two are paid at once, the first in turn order from the active Methuselah gets it. The last point is **unsettled**. [Card text; p. 44]
12. **Rumors of Gehenna: do two copies, or Rumors and The Parthenon, add up?** RECOMMENDED: two copies still give two, because each says "two … (instead of one)". The Parthenon's "+1" gives a third. An out-of-turn master takes one away (p. 9). [Card texts]
13. **Legendary Vampire: which influence phase?** RECOMMENDED: the one on your previous turn, because the card is played in your master phase, before this turn's. The vampire must have moved to the ready region in that phase. [Card text; LSJ 20030519-2]
14. **New in Town: which turns count?** RECOMMENDED: influence phases after the end of your last turn. Your own last influence phase doesn't count. [LSJ 20020429]
15. **Kamiri: does the ally burn if combat ends at once, or if somebody else's effect stops it?** RECOMMENDED: it burns if combat began, and not if there was none. [Card text; pp. 27–28]
16. **Improvised Flamethrower: whose damage counts?** RECOMMENDED: only damage from the opposing minion, weapons and strikes included. A retainer's damage comes from the retainer, and Carrion Crows' is environmental. [Card text; LSJ 20040802; ANK 20180612, on Elephant Guardian, for the retainer as the source]
17. **Kerrie: what if the bearer burns or the weapon is stolen while it's out of play?** RECOMMENDED: it can't be stolen or burned by itself. If the bearer burns, it burns too, as the cards on a yielded card do (p. 17). **Unsettled** for the bearer.
18. **Jungle Hunting Ground: does adding blood to the card use the vampire's hunting ground for the turn?** RECOMMENDED: no. Only the move to a Laibon does, and blood over the Laibon's capacity goes to the bank (p. 5). [Card text]
19. **Akunanse Remains: what does it give in the turn when it's equipped?** RECOMMENDED: bleed and capacity at once, and a Discipline only from your next unlock phase. If another minion takes it, the choice stays until its controller's next unlock phase. [Card text; ANK 20180719-3]
20. **Charming Lobby: what if the chosen card can't be paid for or is no longer allowed at resolution?** RECOMMENDED: no referendum is called, the card stays in the hand, and nothing passes automatically. [ANK 20220704 on requirements and cost; the outcome itself is **unsettled**]
21. **Can a vampire play a frenzy reflex while it's locked, or on its own Methuselah's turn?** In use: yes. Page 12 limits a reaction card to a ready unlocked minion, during another Methuselah's action. Page 13 sets no such limits for a reflex. It matters most for Unseen Hibernation, which is a reaction card. **Unsettled.**

## 6. Fuzz and playstyles

**The table.** Add `LAIBON` to `tests/engine/fuzz-decks.ts` with one seat for each deck. The four crypts share no vampire, so no seat starts without one. K1 adds the table with its cards, and each wave adds its own cards. In K8, scan seeds 1 to 40 and keep four or five that play every listed card between them.

```ts
export const LAIBON: FuzzTable = {
  decks: [
    ["Legacies of Blood", "Guruhi"],
    ["Legacies of Blood", "Ishtarri"],
    ["Legacies of Blood", "Osebo"],
    ["Legacies of Blood", "Akunanse"],
  ],
  cards: [/* each wave adds what its options name */],
};
```

**The capacity check (K1).** `fuzz-game.ts` adds up `capacityBonus` from the event log and doesn't know `capacityBonusIfClan`. Seeds 26, 30, and 33 of `RED_LIST` fail for that reason alone. The bonus depends on the bearer's clan and, for a Praxis Seizure, on the title, so the fold must follow both. Two events matter: the card moving, and the bearer's title or clan changing. If that fold grows too large, compare the fold's plain part with `capacityOf` less the conditional part, and test the conditional part on its own. Then try the three seeds again.

**A known gap that this table meets:** Storage Annex is in the Guruhi deck and draws no replacement (`docs/status/cards.md`). The hand check allows one missing card for each Storage Annex. Nangila Were's hand size gap is fixed (December 31, 2026).

**Playstyles.** Add each to `config/deck-playstyles.json` and to `PRECON_STYLE` in `src/ui/deckimport.ts`, in the wave that finishes the deck. Neither file has an entry with these names.

| Deck | Style | Why | Wave |
| --- | --- | --- | --- |
| Guruhi | politician | 21 political action cards, 4 Bewitching Oration, 3 Voter Captivation | K8 |
| Ishtarri | stalker | 13 bleed actions, 5 Uncontrolled Impulse, 4 Forced March | K7 |
| Osebo | bruiser | 5 Thrown Sewer Lid, 4 Thrown Gate, 3 Projectile, 4 Pursuit, 3 .44 Magnum, 3 Enforcer | K7 |
| Akunanse | bruiser | 4 Bum's Rush, 3 Harass, 4 Devil-Channel: Hands, 4 Invoking the Beast | K7 |

- **Guruhi:** "Elders who own the vote. Conservative Agitation and Kine Resources Contested drain pool, and Bewitching Oration carries them."
- **Ishtarri:** "Charm and speed. Enchant Kindred and Social Charm bleed, and Forced March does it again."
- **Osebo:** "They see you coming. Quicken Sight blocks, and thrown gates and sewer lids do the rest."
- **Akunanse:** "The Beast on a leash. Bum's Rush starts the fight, and Devil-Channel makes every punch aggravated."

## 7. Existing defects found while planning

All are from reading the code. None was confirmed by running it.

1. **A title card outlives its title.** This is item 25 in `docs/anarchs-design.md` §7: when a vampire gains a new title, the old title card stays on with its `title` tag, and burning it later takes away the *new* title. Overseer and the kholos make it reachable in ordinary play. **Fixed in K6** (§8).
2. **Contesting a built title card costs pool, not blood.** Regent, the Praxis Seizures, and the other title cards carry `unique: true`, so `settleContests` contests the card, at 1 pool (p. 17). Regent says "the unique Sabbat title", and p. 18 charges the vampire 1 blood for a title. It also means that two of your own vampires can't contest such a title, which p. 18 allows. The comment on the `praxisSeizure` factory says that a contest needs the flag. The title sweep in `settleContests` looks as if it finds one without it, but check that before you change anything. Decide with §5, question 5.
3. **`frenzy` marks a whole card.** Deep Song prints "Frenzy" only on its superior line, and its basic bleed gets the flag too. Whether that changes a game is **not verified**. K3's mode flag fixes it.
4. **Stale comments:** `Sect` in `state.ts` says that only hand play reaches Laibon, and `docs/contested-design.md` says that kholo and magaji aren't `VampireTitle` values. The second is **fixed in K7** (§8).

## 8. What was built

### Wave K1: the openings and the data cards (December 26, 2026)

Opened the seven clan-group pairs and let the Laibon in (§0.1). Built Tatu Sawosa, Amavi, Batsheva, Cesewayo, Aren, Nangila Were, Khalu, The Parthenon, Enforcer, and Ancestor's Insight. The tests are in `tests/cards/laibon-data-wave.test.ts`.

**Decisions:**

- **Khalu's cancel** is `cancelMinionCardForBlood`. It works in torpor and while he's locked, because the card prints no "ready" [LSJ 20011022]. A minion card is any library card that isn't a master or an event (p. 43).
- **When a bot pays Khalu's 5 blood:** for a card that would oust it, or for one that adds more than 2.5 to a bleed against it while he keeps some blood. No other card counts.
- **Enforcer gives nothing to a bearer who isn't an Osebo.** It prints "this Osebo", so it carries `onlyForBearer`, as Abbot does.

**Differences from the plan:**

- **The Parthenon needed code.** `lockForMasterAction` locked a vampire, and now locks the card itself when it sits on no minion.
- **The capacity check follows no events for the conditional part.** `fuzz-game.ts` reads that part from the bearer at each blood gain and at the end, and adds it to its own count of the plain part. `RED_LIST` seeds 26, 30, and 33 pass, and each still has a Tremere prince with the bonus.
- **The `LAIBON` table can't run from the repo yet.** `preconDeck` finds a deck only when it's whole, so the seeds' test files wait for the wave that finishes the last deck. A scratch script plays the built part of each deck until then.
- **Base Hunting Ground was never inert.** Its clan symbol restricts nobody, as on every hunting ground.

**Counts:** 1,175 library cards, 641 crypt cards, and 1,816 in all. Guruhi is at 81%, Ishtarri at 84%, Osebo at 92%, and Akunanse at 72%.

### Wave K2: what an action requires, and how a vampire came in (December 26, 2026)

Built Shasa Abu Badr, Marijava Ghoul, Jibade el-Bahrawi, Ganhuru, The Guruhi Are the Land, Psychic Projection, New in Town, and Legendary Vampire. The tests are in `tests/cards/laibon-conditions-wave.test.ts`.

**The two records:**

- **The Disciplines of an action card** ride on `ActionAnnounced` as `cardDisciplines`, and `ConditionalStatic.actionCardDisciplines` reads them. An action from a card in play has none [LSJ 20080604].
- **`MinionState.enteredInInfluence`** says the turn, whose influence phase it was, and whose region the vampire came from. `VampireEnteredPlay` writes it only in an influence phase and clears an older one. A merge writes nothing [LSJ 20030519-2].

A game saved without them loads, and reads each as absent.

**Decisions:**

- **A card with "[a] or [b]" requires only the ones that the vampire has** at that level [LSJ 20011204-3]. With both, it counts as requiring both. This also changes which minions a built "[a] or [b]" card can choose when it resolves.
- **Taking equipment from another minion is an equip action** for The Guruhi Are the Land (p. 20).
- **Bots:** a card that takes stealth goes on a rival's vampire, the predator's first. A bot plays the hunt line only when the vampire has room for the blood.

**Differences from the plan:**

- **The Guruhi Are the Land needed two effects.** `huntBonus` raises the hunt's own gain, so on a hunt that steals, the blood comes from the target [RTR 20030519]. `unlockIfSuccessful` unlocks the vampire without asking.
- **New in Town and Legendary Vampire needed two attach filters,** `maxCapacity` and `enteredInInfluence`.
- **Psychic Projection's superior intercept is a conditional static,** because an aura has no plain intercept.

**Fuzz:** of `LAIBON` seeds 1 to 40, played with the built part of each deck, only seed 33 fails. Nangila Were goes to torpor there and is then burned, and her controller keeps 8 cards with a hand size of 7. That's the gap in `docs/held-hand-size-design.md` §9: with her hand size bonus taken out, the seed passes. The check allows for the gap only while she's in play.

**Defect found, not fixed:** Break the Bonds loses its [ani] +1 bleed when it's also played with [obf] or [pre], because each line sets the bleed again. It also can't be played with [pre] and another Discipline while your uncontrolled region is empty.

**Counts:** 1,180 library cards, 644 crypt cards, and 1,824 in all. Guruhi is at 87%, Ishtarri at 92%, Osebo at 94%, and Akunanse at 72%.

### Wave K3: Abombwe and frenzy (December 26, 2026)

Built Devil-Channel: Hands, Devil-Channel: Throat, Invoking the Beast, Predator's Mastery, Unseen Hibernation, and Secret Passage. The tests are in `tests/cards/laibon-frenzy-wave.test.ts`.

**One question, one place:**

- **`frenzyPlayedOn`** in `derived.ts` says which minions a frenzy card is played on [LSJ 20051113]. The reflex lines and Meditative Grove ask it.
- **`isFrenzyMode`** says whether a line is a frenzy. "Frenzy." can head the whole card or one line, so `CardMode.frenzy` stands beside `CardSpec.frenzy`. Deep Song's bleed is no longer a frenzy.
- **`addFrenzyReflex`** adds the reflex line around whatever the card's type compiles to.
- **`blockTriedOrMade`** says when a card can't make an action fail [ANK 20260316]. Mistaken Identity, Unseen Hibernation, and Secret Passage ask it.

**Decisions:**

- **A vampire can play a reflex line in or out of combat, and while it's locked,** because the reflex rule (p. 13) says who and when. What bars the card's type still applies, so a vampire in torpor can't play Unseen Hibernation's reflex line, which is on a reaction card (p. 34), but can play the others.
- **Invoking the Beast's limit counts its reflex line** in a combat, because the limit names the card.
- **"A non-werewolf ally or younger vampire"** asks for the werewolf only of an ally.
- **Bots** cancel a rival's frenzy and never their own card. They try to block before they burn Secret Passage.

**Differences from the plan:**

- **Tranquility Shield needed a record.** The aggravated hand damage and the press from Devil-Channel: Hands are kept apart from the same effects of other cards, so the Shield takes back only those.
- **`modeOf` finds the line with no variant first,** because a card with a reflex line has two lines at basic.

**Fuzz:** of `LAIBON` seeds 1 to 40, played with the built part of each deck, only seed 30 fails. It's the hand size gap of wave K2: with Nangila Were's bonus taken out, the seed passes. The new cards moved the games, so it isn't seed 33 any more. All six cards were played.

**Older defects confirmed, not fixed:**

- Szlachta Bodyguard's burn is offered during a block attempt, which [ANK 20260316] forbids.
- Tranquility Shield doesn't take back the strength from Rage of Apedemak. By reading, it doesn't take back the hand size either.

**Counts:** 1,186 library cards, 644 crypt cards, and 1,830 in all. Guruhi is at 87%, Ishtarri at 94%, Osebo at 94%, and Akunanse at 91%.

### Wave K4: blood and the unlock phase (December 26, 2026)

Built Palace Hunting Ground, Jungle Hunting Ground, Ugadja, Uchenna, Kamiri wa Itherero, Reliquary: Biague, and Reliquary: Akunanse Remains. The tests are in `tests/cards/laibon-unlock-wave.test.ts`, and the badge's is in `tests/ui/sect-badges.test.ts`.

**New terms on built clauses:** `notEmpty` on `huntingGround`, `below`, `amount: "all"`, and `sect` on the `bloodStore` offers, `younger` on `blockToll`, and the `bloodToUncontrolled` arm of `grantedAction`.

**New clauses:** `masterBurnFromHand`, `unlockLibraryLook`, `unlockChooseDiscipline`, and the statics `chosenDisciplineBoost` and `burnsAllyBlocker`.

**Decisions:**

- **Kamiri's burn is noted as the combat begins** and paid in `finishAction`, so it happens after the window that follows resolution. A canceled combat takes back its note, because Ghoul Escort unlocks its vampire "instead of entering combat".
- **Ugadja's action names the vampire, and the amount is asked at resolution,** 0 to 2, as Hannibal's is. The question never offers more than he has or than the vampire has room for.
- **Uchenna works in torpor** [LSJ 20011022], and may burn his last blood.
- **Biague shows the card at once,** because "show it" isn't a choice. A card that isn't shown is named only in the question's `card` field, which only its controller gets, as for Kurt Densch.
- **"Does not require a Discipline" asks for every Discipline that the card lists** [LSJ 20011204-3] [PIB 20130704]. That's `disciplinesListed`, because `requiresDisciplines` answers for one line, and Make the Misere's lines all have a variant.
- **Akunanse Remains asks a bearer of any clan,** because an Akunanse can take the equipment later in the turn. The last choice ends as the question is asked.
- **A bar on using equipment takes away its Discipline level, and not its capacity.** [RTR 20010710] names a Discipline and a maneuver, and the capacity is the vampire's generation.
- **Bots** save up Jungle's blood until it's 3 or a vampire would have to hunt, keep 3 blood on Ugadja, burn only a hand card that none of their minions can play, look at their prey's library without paying for the hand, and choose the Discipline that the most cards in their hand can use.

**Differences from the plan:** none in the rules. The chosen Discipline shows as a badge on the equipment, as §4 asks.

**Fuzz:** of `LAIBON` seeds 1 to 40, only seed 16 fails, with the hand size gap of wave K2: with Nangila Were's bonus taken out, it passes. Every new card that the table lists was played.

**Counts:** 1,190 library cards, 647 crypt cards, and 1,837 in all. Guruhi is at 90%, Ishtarri at 96%, Osebo at 94%, and Akunanse at 98%.

### Review fixes for waves K3 and K4 (December 26, 2026)

**What changed:**

- **"Cannot block this action" now ends a block attempt that's under way** [LSJ 20080326]. Before, Predator's Mastery stopped only later attempts. The fix is in shared code, so four built cards change with it: Daring the Dawn, Invigorate [dom], Visions of Gehenna, and Walk through Arcadia. See `docs/block-restrictions-design.md`.
- **"No more action modifiers can be played on this action"** (Approximation of Loyalty superior) now holds in combat too. It bars the reflex lines of Devil-Channel: Throat and Predator's Mastery there, and any other action modifier that's playable in combat. Combat cards aren't affected.
- **Reliquary: Biague** didn't see that Hide the Mind and The Platinum Protocol list Disciplines. A test now compares every built library card with the catalog.
- **Unseen Hibernation's reflex ignored Blind Spot** when the frenzy card was an action card, because an action card is answered before its action has a frame. A new test found it.

**Tests:** each clause that the review broke unnoticed has a test, and each of those tests was seen to fail with its clause broken.

**Fuzz:** the first change moves `SABBAT_CLANS` seed 40, where Daring the Dawn now stops an attempt. That game no longer plays Bay and Howl, so seed 47 covers it.

**Found, not fixed:** `requiresDisciplines` is empty for Hide the Mind and The Platinum Protocol. Filling it in would change what costs and bars apply to them.

### Wave K5: combat (December 28, 2026)

Built Elephant Guardian, Kerrie, Disguised Weapon, Improvised Flamethrower, Riposte, The Death of My Conscience, and Rowan Ring. The tests are in `tests/cards/laibon-combat-wave.test.ts`, and the badges' are in `tests/ui/laibon-combat-badges.test.ts`.

**New terms on built clauses:** `alternateStrike` and `sendsToTorpor` on `weapon`, `onlyVsActing` on `combatRoundDamage`, `alsoChoosingStrike` on `playFromHand`, and `ofStrike` on `afterCombatEnds.damage`.

**New clauses:** the `burnHandForStrength` effect and the static `backfiresAtLongRange`.

**Decisions:**

- **Kerrie's ranged strike is strength damage, without the +1.** The +1 belongs to the first sentence, and no ruling adds it to the second.
- **A weapon that's out of play leaves `attached` for `MinionState.turnedDown`.** So nothing that reads what a minion has can find it, and no reader needed a check. It goes face down once the strike's damage is handled, dodged or not, and not if combat ends before the strike resolves. It comes back in `finishAction` wherever the bearer is. In a combat after the action, it comes back when that combat ends.
- **"Use a melee weapon strike" offers both of Kerrie's strikes,** and "use a ranged weapon strike" only the ranged one [LSJ 20060825].
- **The Flamethrower's trigger is in `pushPendingDamage`,** before any prevention, and also where damage is ignored [LSJ 20040802].
- **Rowan Ring uses Wooden Stake's road** (`stakeArrives`): the move or the burn, and the mark that ends when the vampire leaves torpor. It isn't offered at long range or against an ally, by its own strike or by a card's.
- **Riposte's damage is a strike's damage** [ANK 20170111] [PIB 20130319]. What adds to a strike's damage is read as Riposte resolves, and its aims go with it: Target Vitals and Target Head add 2, and Target Hand can destroy a weapon. At long range or against a dodge, there's no damage and no bonus. Dam the Heart's River, which the same ruling names, isn't built.
- **Disguised Weapon at superior isn't a strike,** so "only hand strikes" doesn't stop it.
- **A card that brings in a card from the hand names it as it's played** [LSJ 20100130] [ANK 20180925-2], in `CardPlayed.playsCard` and on the `cardPlay` frame. The log, the question, and **Cards played** show the name to every seat. The rest of the hand stays hidden. It's in the shared `playFromHand` path, so Concealed Weapon and the other cards with that effect do it too.
- **The Death of My Conscience asks for one card at a time,** and none is allowed. The cards are burned and not discarded, so nothing that waits for a discard hears them.
- **Bots** play The Death of My Conscience only to finish the opposing minion, and burn only as many cards as that takes. They keep the Flamethrower out of long range against a minion with a usable ranged strike (`opposingRangedStrikeAvailable` on the option), and throw Kerrie only at long range.

**Differences from the plan:** `superiorStrike` didn't fit Kerrie, because only a superior version has that strike.

**Fixed on the way:** a retainer's `exclusiveKey` did nothing. Now it stops a minion from employing, being moved, or stealing a second copy.

**Fuzz:** of `LAIBON` seeds 1 to 40, only seed 40 fails, with the hand size gap of wave K2: Nangila Were goes to torpor there, and with her bonus taken out, the seed passes. All seven cards were played.

**Counts:** 1,197 library cards, 647 crypt cards, and 1,844 in all. Guruhi is at 93%, Ishtarri at 99%, Osebo at 99%, and Akunanse at 98%.

### Wave K6: referendums (December 29, 2026)

Built Awe, Overseer, King's Favor, Political Flux, and Rumors of Gehenna, and fixed §7 item 1. The tests are in `tests/cards/laibon-referendum-wave.test.ts`, the bots' are in `tests/ai/laibon-referendum-scoring.test.ts`, and the badges' are in `tests/ui/laibon-referendum-badges.test.ts`.

**New terms on built clauses:** `perBlood` on `modifyVotes`, `alsoIfChosen` and `favorsChosen` on `refPutInPlayOnSeats`, and `ignoresVotesForBy` on `referendumRiders`.

**New clauses:** the effects `putInPlayOnNarrowPass` and `refNextOustPool`, the statics `chosenSeatMasterActions` and `favorBarsBlock`, and `GameState.nextOustPool`. King's Favor's burn is a bespoke handler.

**Decisions:**

- **A title card burns when its title is lost, yielded, or replaced** (p. 43, "Title"). That page settles §5, question 6. `burnTitleCards` runs wherever a title is gained, lost, or yielded, so the rule covers the merge and every card with the `title` tag. Saulot's Guiding Wisdom doesn't have that tag, so it stays (`docs/anarchs-design.md` §7, item 10).
- **If either of King's Favor's vampires leaves play, the card stays and does nothing,** even if that vampire comes back. A contested vampire is out of play too (p. 17).
- **King's Favor's "up to 3" includes 0.** No burn is offered when either vampire is out of play.
- **Political Flux is used up by the first predator that's paid,** even if The Rising bars the gain.
- **A second Rumors can name a Methuselah that one names already.** It gives nothing more: the base is still two (§5, question 12).
- **An ignored vote is still cast,** so it's shown and logged as ignored. A magaji's vote against Overseer counts.
- **Bots** buy the smallest X for Awe that carries the referendum, and never pay their last blood. They don't call Overseer with a vampire whose title is worth as much. They name only themselves for Rumors.

**Review fixes:** bots count one vote from political action cards when they choose Awe's X (p. 28), and a favor ends when either vampire is contested or burned, not only when they're sent to the uncontrolled region.

**Differences from the plan:** the exclusion in `refPutInPlayOnSeats` is the flag `alsoIfChosen`, which lifts it.

**Fixed later (December 31, 2026):** a title card that wins its contest now keeps its city (`docs/engine-bugs-stage-1-design.md` §3).

**Fuzz:** of `LAIBON` seeds 1 to 40, seeds 4, 14, 17, 24, and 36 fail, and seed 40 passes now, because the new cards change the games. All five are the hand size gap in `docs/status/cards.md`: Nangila Were goes to torpor and is then diablerized in 14, 17, and 24, and burns in a blood hunt in 4 and 36. With one card of slack in the hand check, all five finish. All five new cards were played.

**Counts:** 1,202 library cards, 647 crypt cards, and 1,849 in all. Guruhi is at 98%, and Ishtarri, Osebo, and Akunanse are at 99%.

### Wave K7: the kholos (December 29, 2026)

Built Akunanse Kholo, Guruhi Kholo, Ishtarri Kholo, and Osebo Kholo from one factory, `clanKholo`. The tests are in `tests/cards/laibon-kholo-wave.test.ts`, the bots' are in `tests/ai/laibon-kholo-scoring.test.ts`, and the screen's are in `tests/ui/laibon-kholo-badges.test.ts`.

**New clauses:** the effect `takeSoughtTitle` and the static `titleSeeks`. `settleTitleCards` runs right after `settleContests`, and `oldestForTitle` answers for the play, the move, and the question on a tie.

**Decisions:**

- **The answers in §5, questions 2 to 7, are in use as recommended.** The review corrected question 2 from the rulebook: the card answers to its bearer's controller (p. 10), and follows a bearer who's stolen, borrowed, or returned.
- **A bearer who leaves play counts as "not a ready Laibon"** when they're burned, removed from the game, banished, or contested as a card, so the card moves first. On a tie it's set aside with the bearer's last controller until they answer, and nobody is the kholo until then.
- **When copies of a vampire are contested,** they all go face down at one moment, so none of them can take the card from the bearer. `settleContests` lifts it off before the first copy goes.
- **When a Methuselah is ousted or withdraws,** the kholos on their vampires leave the game with them, face down or not, and don't move. A kholo that they own on another Methuselah's vampire stays (p. 37).
- **A kholo in a contest is face down on its vampire,** in `turnedDown`. The winner's card turns up and the title comes back with it. Then the card moves as usual, if somebody older qualifies.
- **Bots** price a kholo at 2 votes. They don't play one on a vampire whose title is worth as much, or when one of their own vampires already claims the title. On a tie they prefer their own vampire.

**Differences from the plan:** `titleSeeks` also names the title, and the move isn't in `notifyLeaveReady`. In torpor, the settle step moves the card. For the ways to leave play, the move runs before the vampire goes.

**Fixed on the way:** when a contested vampire was yielded, the cards face down on them went to no zone. They burn now. A vampire that can't play reaction cards (Unleashing the Bestial Soul, Blind Spot) was still offered them during a referendum, King's Favor included. Now they aren't.

**Not fixed:**

- Master cards that an ousted Methuselah controls on other Methuselahs' minions stayed in play, though they should leave the game (pp. 9 and 37). Fixed December 31, 2026 (`docs/engine-bugs-stage-1-design.md` §4). Minion cards rightly stay, because the minion's controller controls them (p. 10).
- If a kholo's clan changed while nobody else qualified, the title would have to become dormant (pp. 39 and 42). `effectiveTitle` asks only about the sect. No built card reaches this.

**Fuzz:** of `LAIBON` seeds 1 to 40, seeds 13, 21, 23, and 25 fail, and seeds 4, 14, 17, 24, and 36 pass now, because the new cards change the games. All four are the hand size gap in `docs/status/cards.md`: the hand is first one card over at the moment that Nangila Were goes to torpor. With one card of slack in the hand check, all four finish. All four kholos were played.

**Counts:** 1,206 library cards, 647 crypt cards, and 1,853 in all. Ishtarri, Osebo, and Akunanse are whole, with their playstyles from §6. Guruhi is at 99%.

### Wave K8: Charming Lobby (December 29, 2026)

Built Charming Lobby at both levels. The tests are in `tests/cards/laibon-lobby-wave.test.ts`, the bots' are in `tests/ai/laibon-lobby-scoring.test.ts`, and the screen's are in `tests/ui/laibon-lobby-screen.test.ts`.

**New clauses:** the effect `callChosenReferendum`, and the hooks `callsReferendum`, `referendumOptions` (a card in play whose referendum any action can call), and `noteReferendumCalled`. `ReferendumFrame.calledThrough` names the card that called another card's referendum.

**Decisions:**

- **The card that's set aside leaves `hand` for `SeatState.setAside`,** so nothing can discard, play, or pick it. It still counts toward the hand size, and it goes back to its place. Other seats see a full hand and a log line that says a card was set aside. Read the hand's size with `handCount`, and the whole hand with `handCards`.
- **Only the card is chosen at announcement.** Its version and its X are chosen at resolution, and the question comes up only when there's more than one way to play it.
- **The chosen card is played before the window "before the referendum"** (Yawp Court), and it's replaced at once. It isn't played normally, so an "as if" ability doesn't meet its requirements [LSJ 20050119].
- **Both costs must be payable at announcement.** An effect that taxes political actions (Bureaucratic Overload) taxes Lobby once, and never the chosen card.
- **§5, question 20 is in use as recommended:** if the card can't be paid for or isn't allowed any more, no referendum is called.
- **One pass waits, not several.** A second Lobby's referendum uses it up, and sets it again if it passes. A Methuselah's own automatic pass names the same "next" referendum, so one referendum uses up both.
- **By hand,** Lobby calls the referendum itself. The votes tool gives the 2 votes, and the window says that the automatic pass is something the tools can't do.
- **Bots** price Lobby as the referendum that it calls, less a second card, plus 0.5 if another of their vampires can call another referendum this turn.
- **A search bot can't see a card that a rival set aside,** so its simulation calls no referendum. Letting that action succeed costs the bot what any rival's referendum that it can't price does, `voteAgainstOthers`. The cost never depends on the card, so it's the same at any pool, even when the hidden card would oust the bot.

**Differences from the plan:** a card in play can be chosen too, and that choice is public. The cost of an effect in play and its once-a-turn limit (War of Ages, Black Forest Base) are spent at resolution.

**Fixed on the way:** when a referendum that a card in play called was canceled, that card also went to the caller's hand. Epikasta Rigatos couldn't take back any card during a political action. Now only a political action card is barred [LSJ 20090430] [ANK 20180628].

**Fixed later (December 31, 2026):** after Yawp Court's combat, the action now ends with no referendum if the acting vampire isn't ready [LSJ 20060902] (`docs/engine-bugs-stage-1-design.md` §2).

**Not tested:** X chosen at resolution [LSJ 20100819]. The only political action cards that cost X are My Kin Against the World (101260) and The Eldest Command Undeath (100623), and neither is in the pool. Test it when one of them is built.

**Fuzz:** `LAIBON` seeds 1 to 40 all finish. Seed 4 used to fail from Nangila Were's hand size gap, and it runs since the December 31, 2026 fix. No set of seeds up to 40 plays every listed card, because New in Town never comes up, so the scan went on to 310. Seeds 2, 16, 32, 36, 247, and 310 play the whole list between them. Seed 32 plays King's Favor, and seed 36 plays Marijava Ghoul, Rumors of Gehenna, and Osebo Kholo. They replace seed 155, which no longer plays Rumors of Gehenna. Legendary Vampire isn't on the list: no seed from 1 to 400 plays it, because almost every vampire is dealt ready, and very few enter play in an influence phase. `tests/cards/laibon-conditions-wave.test.ts` covers it.

**Counts:** 1,207 library cards, 647 crypt cards, and 1,854 in all. All four decks are whole, with their playstyles from §6.
