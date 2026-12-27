# Bundle J: the Alastors and Anathema decks

**Status: all eight waves are built (December 26, 2026), and both decks are whole.** The waves use the recommended answers in §5, except where §8 says otherwise.

Written against version 0.14.33, while Bundle I's last waves were landing. Counts and percentages come from scratch scripts outside the repo that read `config/supported.json`, `src/cards/registry.json`, and `data/vtes-raw.json`. Claims about code come from reading it. No tests were run. Anything that wasn't checked says **not verified**. Line numbers drift, so search for the name beside them.

`cards.ts`, `compile.ts`, `spec.ts`, `summary.ts`, and `handplay.ts` are in `src/cards/effects/`. `engine.ts`, `derived.ts`, `state.ts`, and `handlers.ts` are in `src/engine/`. Page numbers are the printed ones in the Fifth Edition rulebook.

## 0. The decks and what is left

**28 distinct cards are left: 18 vampires and 10 library cards.** All 28 need building. None is free with an opening, none is in both decks, and none is inert.

| # | Deck | Set | Size | Now | Copies left | Distinct cards left | Groups |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| A | Alastors | Kindred Most Wanted | 12 + 77 | 72 of 89, 80.9% | 17 | 8 vampires, 5 library | 3, 4 |
| N | Anathema | Kindred Most Wanted | 12 + 77 | 70 of 89, 78.7% | 19 | 10 vampires, 5 library | 3, 4 |

`docs/precon-bundles-plan.md` counts 19 vampires. Maria Stone was the nineteenth, and she came in free with Bundle I.

**Deck A lacks:**

- Vampires: Anastasz di Zagreb, Benedict Giovanni, Echo, Jaroslav Pascek, Juggler, Lucas Halton, Lucinde, and Madame Guil.
- Library: Big Game ×3, Heidelberg Castle, Red List, Sabbat Threat, and Trumped-Up Charges ×3.

**Deck N lacks:**

- Vampires: Alexis Sorokin, Antara, Count Germaine, Count Germaine ADV, Jayne Jonestown, Marcus Vitel, Marcus Vitel ADV, Mata Hari, Rabbat, and Skidmark.
- Library: Forced March ×2, Hidden Lurker ×4, Rebirth, Sleep Unseen, and Society of Leopold.

Two of these cards also move other unfinished decks: Forced March is in two of them, and Heidelberg Castle is in one.

### 0.1 The clan openings

In `config/crypt-groups.json`, change `open`:

| Clan | Now | After | Wave | For |
| --- | --- | --- | --- | --- |
| Giovanni | closed | 4 | J1 | Benedict Giovanni |
| Ravnos | closed | 4 | J1 | Alexis Sorokin, Mata Hari |
| Lasombra | 2, 4, 5 | 2, 3, 4, 5 | J1 | Marcus Vitel ADV, whose card is Lasombra although his base card is Ventrue |
| Nosferatu antitribu | 2, 3 | 2, 3, 4 | J1 | Skidmark |

These groups are already open: Banu Haqim 4, Brujah 3 and 4, Brujah antitribu 4, Nosferatu 4, Toreador 3, Tremere 3, and Ventrue 3.

**Who comes in free.** `isWhole` in `scripts/build-registry.mts` admits an unbuilt vampire only if its text is one sect-and-title clause. The script found 16. None is in either deck.

- **Giovanni 4 (5):** Almodo Giovanni (capacity 3), Cristobal Ghiberti (2), Nunzio Giovanni (3), Primo Giovanni (4), and Raphaela Giovanni (6).
- **Ravnos 4 (4):** Brian Thompson (4), Devyn (4, Sabbat), Marion French (3), and Neel Ramanathan (3). Tsunda prints no ability, but he's a Laibon, and the builder leaves that sect out.
- **Lasombra 3 (1):** Hester Reed (3, Sabbat).
- **Nosferatu antitribu 4 (6):** Aaron Bathurst (4), Blister (3), Frank Litzpar (5), Lukas (8, Archbishop of Toronto), Old Neddacka (2), and Stick (3).

J1's test asserts that exact set.

**What an opening touches:**

- `config/crypt-groups.json`: the entries, and one sentence in `note`.
- `CLANS` (`state.ts:175`): add **"Giovanni"**. The other three are there. The rulebook text doesn't mention Giovanni, and KRCG keeps it apart from Hecata, so it stays its own clan. `clan-vocabulary.test.ts` asserts the list.
- `DISCIPLINES` (`state.ts:233`): no change. Chimerstry, Necromancy, Obtenebration, Quietus, and Serpentis are there.
- `config/supported.json`: one line for each built card.
- Generated files: `src/cards/registry.json`, `src/cards/catalog.json`, `src/cards/deck-norms.json`, `data/registry-report.txt`, and `docs/card-status-by-set.md`.
- `docs/pool-widening-design.md` §6 and `docs/status/cards.md`.

### 0.2 Red List today

| Piece | Where | What this bundle finds |
| --- | --- | --- |
| The trait | The `redList` tag on any entry on the minion: `isRedList` (`derived.ts:2256`). A trait, not a title or a sect [LSJ 20081120-1]. | **A minion can't gain it.** A vampire with no printed ability has no entry to carry a tag. |
| The mark | `redListMarkOptions` (`engine.ts:15504`), `redListMarked` on the turn frame (`state.ts:3438`), and the `RedListMarked` event | Works for any minion that `isRedList` accepts. Only other Methuselahs' minions are offered. |
| The rush on a marked minion | `RED_LIST_RUSH` (`compile.ts:12695`), a `rushGrant` on **the Red List minion's own card**. Its once-per-turn limit is `redListActed` (`state.ts:3441`). | A minion that becomes Red List has no such card. A minion with two sources would offer the same rush twice. See §1, wave J2. |
| The burn reward | `redListBurner` (`engine.ts:7311`), `startTrophyAward` (`engine.ts:7364`), and the diablerie path in `commitDiablerieNow` (`engine.ts:3782`), with trophies before the blood hunt | Nothing missing. |
| Built users | Enkidu (`cards.ts:26702`), and vampires played by hand (`handplay.ts:2475`) | Alexis, Germaine ADV, Jayne, Mata Hari, and Rabbat are the next five. |
| The bots | `markRedList` in `src/ai/heuristic.ts:1260` scores a mark as half a card | Enough for this bundle. |

"Blood cursed" is `cannotDiablerize` (`derived.ts:2214`), as hand play already maps it.

### 0.3 Inert checks

A new inert card stays out (`docs/decisions.md`). These are the ones that look inert and aren't:

| Card | Why it's live |
| --- | --- |
| Echo, Big Game's second sentence | Enkidu is built. Red List and Trumped-Up Charges, in the same deck, make more Red List minions. |
| Benedict's first sentence | The oldest ready Giovanni that you control is at least Benedict, at capacity 6. While he's in torpor, a younger one is the oldest ready Giovanni. A Discipline master also takes Raphaela to 7. |
| Antara's tax | Built Gehenna events are in the pool. |
| Rebirth | Four of deck N's five Red List vampires can diablerize freely. Rabbat can diablerize only a vampire that you control. |
| Jayne's move | It needs Society of Leopold, which is built just before her, in the same wave. |
| Count Germaine ADV and Marcus ADV, `[MERGED]` | Both cards of each pair are in deck N. |
| Trumped-Up Charges' last sentence | The card itself makes its bearer Red List, and no built card takes the trait away. The sentence can't fire today. It's still coded (§1, wave J2). |

### 0.4 Tests that name these cards

These tests assert that a card is unbuilt, or list the open groups. Change each in the wave named. A grep by name found them, so the list can miss a test that reaches a card by its ID.

| Test | Card | Wave |
| --- | --- | --- |
| `tests/cards/sabbat-clans-data-wave.test.ts:48, 106` | Nosferatu antitribu's open groups, `[2, 3]` | J1 |
| `tests/cards/lasombra-data-wave.test.ts:76` | Lasombra's open groups, `[2, 4, 5]` | J1 |
| `tests/cards/clan-vocabulary.test.ts` | `CLANS` gains "Giovanni" | J1 |
| `tests/cards/brujah-data-wave.test.ts:213` | "keeps out … Jaroslav Pascek, G3" | J5. Name another unbuilt vampire. |

These tests read the hand play text reader, which refuses or deals a card by its printed text. Building the card doesn't have to change them, but check each one in its wave: whether the reader still answers for a built card is **not verified**.

| Test | Card | Wave |
| --- | --- | --- |
| `hand-play-limits.test.ts:104` | Forced March | J1 |
| `hand-play-combat.test.ts:537`, `hand-play-tools.test.ts:672–674` | Big Game | J2 |
| `tests/ui/handplay-setup.test.ts:205` | Rebirth | J2 |
| `hand-play-merge-reader.test.ts:74–75` | Count Germaine ADV | J3 |
| `tests/ui/crypt-sect-title.test.ts:142, 176` | Marcus Vitel | J3 |
| `hand-play-modifier-placing.test.ts:166` | Sleep Unseen | J4 |
| `hand-play-vampire-audit.test.ts:59` | Lucas Halton | J4 |
| `hand-play-damage.test.ts:154–155` | Jaroslav Pascek | J5 |
| `hand-play-masters.test.ts:143`, `hand-play-shakar.test.ts:210–211` | Society of Leopold | J6 |
| `hand-play-self-penalties.test.ts:57, 87–92, 167–179, 247–270` | Jayne Jonestown | J6 |
| `hand-play-masters.test.ts:200–204`, `hand-play-seat-phase.test.ts:80–134` | Sabbat Threat | J6 |
| `hand-play-masters.test.ts:220–221` | Heidelberg Castle | J7 |

## 1. The cards, by mechanic

Eight waves. A wave holds three to six cards that share a mechanic, and the last two hold the riskiest cards. Each card has its exact text, the rulings that matter, its sibling, and what it needs. "Data" means that no engine or compiler code changes.

### Wave J1: the openings and data cards (3 built, 16 free)

**Madame Guil** (Toreador 3, capacity 10, deck A)

> Camarilla Toreador Justicar: +1 bleed.

- **Needs (data):** `flatCrypt(200896, …, {bleed: 1})`.
- **Sibling:** Harry Reese's `flatCrypt` (`cards.ts:26791`).

**Alexis Sorokin** (Ravnos 4, capacity 8, deck N)

> Independent: Once each combat, Alexis can strike: dodge. She can steal an equipment as a Ⓓ action. She gets +1 bleed against a Methuselah who controls a ready Toreador. Red List.

- **Needs (data):** `grantsStrikePerCombat {kind: "dodge"}`, `grantedAction` with `stealEquipment`, `conditional [{bleed: 1, actionKinds: ["bleed"], controller: {targetControlsReadyClan: ["Toreador"]}}]`, `tags: ["redList"]`, and `rushGrant: RED_LIST_RUSH`.
- **Siblings:** Flávio Gonçalves (`cards.ts:25490`), Saankaláxt (`cards.ts:25732`), L'Épuisette (`cards.ts:25175`), and Enkidu (`cards.ts:26702`).

**Forced March** ×2 (action modifier, deck N)

> A vampire can play only one Forced March each turn.
> [cel][for] Only usable after resolution of a successful action. Unlock this vampire.
> [CEL][FOR] +1 stealth. After action resolution, if the action was successful, this vampire can burn 1 blood to unlock.

- **Rulings:** basic is played after resolution, still during the action, in any order with other such cards [LSJ 19981028] [ANK 20190425]. It works when a successful action had no effect [LSJ 20070411] or fizzled [ANK 20220218]. The blood isn't a card cost, so nothing reduces it [ANK 20210226].
- **Needs (data):** `oncePerTurnPerVampire: true` (read at `compile.ts:9463`) and `{all: ["cel", "for"]}`. Basic: `usable: ["afterResolutionByActor", "ifActionSucceeded"]` with `unlockActor`. Superior: `modifyStealth 1` with `unlockAfterResolution {blood: 1, target: "self", ifSuccessful: true}`.
- **Siblings:** Freak Drive (`cards.ts:19712`) and Paths in Two Worlds (`cards.ts:23005`).

**Engine work:** none. **Risk:** low. **Bots:** nothing new. **Files:** `config/crypt-groups.json`, `state.ts` (`CLANS`), and `cards.ts`.

**Tests that matter:**

- The 16 free vampires come in, and nobody else from those groups does. Tsunda doesn't.
- Lukas contests Archbishop of Toronto with a vampire that Crusade: Toronto made archbishop.
- Alexis has no extra bleed when the only Toreador is in torpor. She can be marked, and the rush is offered once.
- Forced March superior unlocks nobody when the action is blocked or the vampire has no blood. A second copy isn't offered to the same vampire that turn, in either mode, and is offered to another vampire.

### Wave J2: becoming Red List (5)

**Red List** (action, deck A)

> Requires a ready, titled, non-Red List vampire.
> Ⓓ Choose a ready ally or a ready younger vampire. The chosen minion becomes Red List. That minion may not attempt to block this action.

- **Rulings:** none on the card. Red List is a trait [LSJ 20081120-1].
- **Needs:** an `actionMakeRedList` primitive, `requiresTitled`, and a new `requiresNotRedList` requirement. The bar on blocking is the `cannotBlock` list that a granted action already has (`engine.ts:9704`).
- **Sibling:** any action that picks a minion as it's announced, such as `actionStun`.

**Trumped-Up Charges** ×3 (political action, deck A)

> Requires a titled non-Red List vampire.
> Choose a ready non-Red List minion. If this referendum succeeds, put this card on that minion. This minion is now Red List. In this referendum, the chosen minion's controller gets 2 additional votes for every Red List minion in play. Any titled vampire may call a referendum to burn this card as a +1 stealth political action. Burn this card if the minion is no longer Red List.

- **Rulings:** the action that the card grants counts as an action that requires a title [LSJ 20080604]. Terms aren't targeting, so Secure Haven doesn't protect a minion from them [ANK 20221019-3].
- **Needs:** `refAttachToChosen` (`spec.ts:2326`) with `ready`, and two new terms: any minion instead of a vampire, and not Red List. The card in play carries `tags: ["redList"]` and `vulnerableTo {who: {titled: true}, stealth: 1, via: "politicalAction"}`. The votes are new (engine work 3).
- **Siblings:** Archon (`cards.ts:17291`) for the terms, and The New Inquisition (`cards.ts:3785`) for the referendum that burns it.

**Big Game** ×3 (action, deck A)

> Do not replace until after this action.
> Ⓓ Enter combat with a ready minion controlled by another Methuselah. If that minion is a Red List minion, this minion gets an optional maneuver or press in that combat and unlocks at the end of the action if he or she is still ready.

- **Rulings:** "that minion" is the target, and "this minion" is the acting minion [ANK 20180518]. A blocked Big Game is replaced only when the action ends, after all combats [LSJ 20001120], and after every "after resolution" effect [LSJ 20101021].
- **Needs:** `actionEnterCombat` with `othersOnly`, and `delayedReplace: "afterAction"`. New: rush riders that depend on `isRedList(target)`, for one credit that is spent as a maneuver or a press (`maneuverOrPress` exists on the combat frame), and an unlock at the end of the action if the actor is still ready.
- **Sibling:** Bum's Rush. `docs/hand-rush-design.md` §5 Q1 put Big Game off until Red List vampires were in the pool. They are now.

**Echo** (Nosferatu 4, capacity 7, deck A)

> Camarilla: Echo gets +1 strength in combat with a Red List minion.

- **Needs:** a `redList: true` term on `inCombatWith` (`state.ts:1004`), read in `conditionHolds` (`derived.ts:1700`) through `isRedList`. Don't use the `tag` term, because it misses a gained trait.
- **Sibling:** Count Vladimir Rustovitch's `inCombatWith.tag`.

**Rebirth** (action modifier, deck N)

> Requires a Red List minion. Only usable when a diablerie action is successful.
> No blood hunt may be called, and this vampire unlocks. A vampire can play only one Rebirth each turn.

- **Rulings:** it can't follow Amaranth or Abactor, which aren't diablerie actions [ANK 20190701]. A diablerie whose burn is replaced is unsuccessful [LSJ 19970224].
- **Needs:** a new `requiresRedList` requirement, `oncePerTurnPerVampire`, a new rule for a diablerie action, and `ifActionWouldSucceed` (`compile.ts:477`). A diablerie action is the built-in one, or a card whose handler has `diablerieAction` (`compile.ts:5884`), such as Cloak of Blood. The effect sets a flag on the action. `commitDiablerieNow` reads it beside `shielded` (`engine.ts:3835`), and unlocks the vampire there.
- **Sibling:** Spying Mission superior for the window, and March Halcyon's `noBloodHuntIfDiablerized` for the bar.

**Engine work:**

1. **A gained trait.** Add `redList?: true` to `MinionState` and a `RedListGained` event in `src/engine/wire.ts`. `isRedList` answers true for the flag or a tag. The flag follows the minion through torpor, a change of control, and a merge, and it goes when the minion leaves play. Check the merge code near `engine.ts:317` and `engine.ts:414`, which already copies `sterile`.
2. **One place for the marked rush.** Offer it once for each marked minion, from the engine, whatever makes the minion Red List. Then remove `rushGrant: RED_LIST_RUSH` from Enkidu, Alexis, and `handplay.ts`, and remove `whileMarked` from the spec. `announceEntryAction` takes an entry to record the use on, so the rush needs its own announcement. The once-per-turn limit is already on the turn frame. Keep the option kind `useEntryAction`, or teach the bots and the UI the new one.
3. **Votes from the terms.** While the referendum runs, the chosen minion's controller has 2 votes for each minion that `isRedList` accepts, in every seat and in torpor. Give them as a `voteGrants` source (`state.ts:5918`) as the terms are set. The number can't change in a referendum today.
4. **"Burn this card if the minion is no longer Red List."** Check it in the same sweep that burns other cards whose condition ends. The card's own tag doesn't count: the check asks whether an effect has taken the trait away. Nothing does today, so the check is one line with a comment, and no test can reach it from a built card.

**Risk:** medium. Item 2 changes built behavior. **Files:** `state.ts`, `derived.ts`, `engine.ts`, `wire.ts`, `spec.ts`, `compile.ts`, `cards.ts`, `handplay.ts`, `summary.ts`, and `src/ai/heuristic.ts`.

**Bots:**

- Red List and Trumped-Up Charges are worth playing on a minion that the bot can beat in combat, and on a rival's. A bot doesn't choose its own minion.
- Big Game scores as Bum's Rush does, and higher on a Red List target.
- Rebirth is worth playing whenever a blood hunt could pass.
- A titled bot whose minion has Trumped-Up Charges can call the referendum to burn it.

**Tests that matter:**

- A vampire with no printed ability becomes Red List. The mark, the rush, the trophy, and Echo's bonus all see it. It's still Red List in torpor and after Enkidu's controller or anyone else takes it.
- A minion with two sources of the trait offers one marked rush for each vampire, and each vampire still gets one a turn across all marked minions.
- Red List isn't offered to an untitled vampire, a Red List vampire, or a vampire whose title is dormant. It doesn't offer a vampire of the same capacity or a minion that is already Red List. The chosen minion can't block, and others can.
- Trumped-Up Charges gives the votes to the chosen minion's controller, not to the caller. The chosen minion isn't counted. With no Red List minion in play, there are no votes.
- Big Game's credit is one maneuver or one press, never both. There's no credit and no unlock against a minion that isn't Red List, or in the combat that a block starts. An actor in torpor doesn't unlock.
- Rebirth isn't offered on any other action or to a vampire that isn't Red List. Trophies are still awarded. When the victim's burn is replaced, the vampire doesn't unlock.
- The trophy questions use the pseudo card name "Red List" (`engine.ts:7364`). A real card now has that name. Test that a trophy award and the action card don't answer for each other.

### Wave J3: bleeds, rushes, and merged vampires (6)

**Lucinde, Alastor** (Ventrue 3, capacity 10, deck A)

> Camarilla Ventrue Justicar: Lucinde can enter combat with any ready non-Camarilla vampire controlled by another Methuselah as a Ⓓ action. During your unlock phase, you can burn the Edge to give Lucinde 1 blood from the blood bank.

- **Needs:** `rushCrypt` with `targets: "vampire"`, `othersOnly`, and a new `notSect` term on `RushTargetFilter` (`state.ts:4324`), read in `rushTargetOk` (`derived.ts:153`). New: burning the Edge for 1 blood in the unlock phase.
- **Siblings:** Enkidu for the rush. `unlockForEdge` (`spec.ts:5493`) and Keith Moody's `preyBurnsEdgeToBurnBlood` for the Edge.
- **Reading:** the second sentence works while she's in torpor [LSJ 20011022]. Don't offer it at full blood.

**Antara** (Banu Haqim 4, capacity 8, deck N)

> Independent: Antara gets +1 intercept against Sabbat vampires. He burns 1 blood after any Methuselah plays a Gehenna event. Blood cursed.

- **Needs:** `conditional [{intercept: 1, actingMinion: {sect: "sabbat", kind: "vampire"}}]` and `cannotDiablerize` are data. New: a static that burns the bearer's blood as `onGehennaPlayed` runs (`engine.ts:19755`).
- **Siblings:** Teresita (`cards.ts:26748`) for the intercept, and Fueled by Heart's Blood's `burnCounterOnGehennaEvent` for the trigger.
- **Reading:** "after … plays" means that a canceled event doesn't count. Check that the hook runs after the as-played window (**not verified**).

**Count Germaine** (Brujah 4, capacity 8, deck N)

> Camarilla: Minions opposing Germaine in combat cannot use weapons. Germaine can enter combat with any Toreador controlled by another Methuselah as a Ⓓ action.

- **Needs:** `rushCrypt {targets: "vampire", clans: ["Toreador"], othersOnly: true}` is data. New: a bar on weapons (engine work 2).
- **Sibling:** Salinger for the rush. `equipmentUseBarred` (`state.ts:7674`) for the bar.

**Count Germaine ADV** (Brujah 4, capacity 8, deck N)

> Independent: Germaine gets +2 bleed against a Methuselah who controls a titled non-Independent, non-Anarch vampire. Red List.
> [MERGED] Anarch: Germaine gets 1 optional press each combat.

- **Needs:** `redList` and `merged: {sect: "anarch"}` are data. New: a `targetControlsTitled {notSects: ["independent", "anarch"]}` condition, and a press for the merged vampire only (engine work 3).
- **Sibling:** Sarah Brando's `targetControlsReadyTitle` (`cards.ts:26138`), without "ready".

**Marcus Vitel** (Ventrue 3, capacity 10, deck N)

> Camarilla Prince of Washington, D.C.: Marcus can burn a retainer as a +1 stealth Ⓓ action. While Marcus is ready and a prince, Sabbat vampires you control get +1 bleed when bleeding a Methuselah who controls a ready Camarilla vampire.

- **Needs:** `grantedAction {do: "burnPermanent", what: "retainer", stealth: 1}`, where `what` has only `"location"` and `"equipment"` today (`spec.ts:5233`). New: his aura (engine work 1).
- **Siblings:** the destroyer allies for the action, and Vasilis (`cards.ts:26268`) for an aura that needs its bearer ready.
- **City:** decisions.md makes "Washington, DC" and "Washington, D.C." the same city, so he contests Praxis Seizure: Washington, D.C.

**Marcus Vitel ADV** (Lasombra 3, capacity 10, deck N)

> Sabbat: Any Brujah can enter combat with Marcus as a Ⓓ action.
> [MERGED] While he is ready and Sabbat, Sabbat vampires you control get +1 bleed against a Methuselah who controls a ready Camarilla vampire.

- **Rulings:** merged, he's Sabbat, and an anarch counter on him is burned [ANK 20180524]. The granted action requires a Brujah [LSJ 20080604].
- **Needs:** `rushGrant {who: {scope: "any", clan: "Brujah"}, target: {scope: "bearer"}}` is data. The merged aura is the base card's, with "Sabbat" in place of "a prince".
- **Siblings:** Haven Uncovered (`cards.ts:8419`) and Regent (`cards.ts:8470`).
- **Reading:** merged, he's Sabbat, so his Camarilla title is dormant (p. 39). The base aura is off, and the merged one is on. They never add up.

**Engine work:**

1. **An aura with conditions on its holder and on the target seat.** `PermanentAura` (`state.ts:2109`) has `scope`, `sect`, `whileHolderReady`, and `conditional`. Add `whileHolderTitle` and `whileHolderSect` to `auraHolderConditionsHold` (`derived.ts:1240`). Add `targetControlsReadySect` to `ConditionalStatic.controller`. The holder isn't left out: Marcus ADV merged is a Sabbat vampire that you control.
2. **A bar on weapons only.** Add one read, such as `weaponUseBarred(state, cf, side)`, that is true while the other combatant has the static. Ask it wherever `equipmentUseBarred` is asked for a weapon: strikes (`compile.ts:13500, 13680`), weapon statics (`engine.ts:685`), the round's end (`engine.ts:4550`), and the credits in `usableCredits`, which counts all equipment together. A maneuver or press from a weapon is using it [RTR 20010710]. A card that says "use a weapon strike" is barred too. The weapon isn't lost, and other equipment still works.
3. **Merged-only statics.** `merged` has a sect, a title, a city, and Disciplines (`spec.ts:5914`). Add `statics` and `aura`, both live only when `isMergedCard` (`derived.ts:1555`) is true for the advanced card. `handSizeAura.whileMerged` is the pattern. `pressPerCombat` exists (`state.ts:1477`).

**Risk:** medium, for item 2. **Bots:** `bleedOf` already reads conditional statics, so the bleeds need nothing. Marcus's bot burns the retainer of the strongest opposing minion. Lucinde's burns the Edge only when she's low.

**Tests that matter:**

- Germaine's opponent can't take a weapon's strike, maneuver, or press, and can still use a Bulletproof Vest. Hands still work. The bar holds when Germaine is the blocker, and it's gone in the next combat.
- Germaine ADV has +2 bleed against a justicar, an archbishop, and a titled vampire in torpor. He has none against a baron, a vampire with independent votes, or a vampire whose title is dormant. The press is there only when he's merged. The base card's weapon bar stays after the merge.
- Marcus's aura needs him ready and a prince. It reaches a Sabbat vampire that you control, and never a Camarilla one or a rival's. It's off when the only Camarilla vampire is in torpor or when his title is contested. Merged, exactly one of the two auras counts.
- Lucinde can't rush a Camarilla vampire, an ally, or your own vampire. A target that becomes Camarilla before resolution makes the action fizzle.
- Antara burns nothing at 0 blood, and each copy of a Gehenna event counts. He's never offered a diablerie.

### Wave J4: after the block, and cards held back (4)

**Hidden Lurker** ×4 (action modifier, deck N)

> Only usable by a ready unlocked vampire other than the acting minion. Only usable after a combat between the acting minion you control and a blocking minion.
> [obf] Lock this vampire. This vampire enters combat with the blocking minion. The first round of this new combat, the blocking minion cannot strike.
> [OBF] As above, with an optional press.

- **Rulings:** effects that do something else after combat are lost, except unlocks [LSJ 19980109] [RTR 20020501]. Not with a combat already queued [RTR 20020501]. Only the acting minion's controller plays it [LSJ 19990425]. Not against a vampire on its way to torpor [LSJ 20100604-1]. A minion that can't strike gets no maneuver from a strike [LSJ 20001126], and may gain useless additional strikes [LSJ 19970814-2].
- **Needs:** `byOtherUnlockedVampire` (`compile.ts:9161`) exists. New: an `afterBlockCombatByActor` rule beside `afterBlockCombat` (`compile.ts:398`), and the new combat's opponent as a parameter of `reactAfterBlockCombat` (`engine.ts:14635`).
- **Sibling:** Fast Reaction (`cards.ts:14607`), its exact mirror.

**Sleep Unseen** (action modifier, 1 blood, deck N)

> [obf] Only usable at the end of a successful action (after resolving the action). Put this card on this acting vampire. Minions without Auspex [aus] cannot perform actions directed at the vampire with this card. Burn this card during your next unlock phase.
> [OBF] As above, but minions without superior Auspex [AUS] cannot perform actions directed at this vampire.

- **Rulings:** it's played after all combats and still during the action [PIB 20150915] [LSJ 19981028] [ANK 20190425].
- **Needs:** Shadow Cloak's `afterResolutionAttach`, `untargetableExceptDiscipline`, and `burnInUnlockPhase`. New: a level. The static is one Discipline name today (`state.ts:1985`), and `untargetableBy` (`derived.ts:3236`) asks only whether the actor has it. Make it `{discipline, level}`.
- **Sibling:** Shadow Cloak (`cards.ts:19765`).

**Skidmark** (Nosferatu antitribu 4, capacity 5, deck N)

> Sabbat: When Skidmark is acting, you do not replace any cards you play until the end of the action.

- **Needs:** a static that the replacement code reads beside `af.delayReplaceTypes` (`engine.ts:19813`): while the acting minion has it, every card that his controller plays waits as `{kind: "afterAction"}` (`state.ts:735`).
- **Sibling:** the `delayReplaceFor` primitive (`engine.ts:10924`), which holds back named card types.
- **Reading:** cards of every type wait, whoever of your minions plays them. A card with its own later wait keeps it. The wait lowers the hand size as other waits do (`heldReplacements`, `derived.ts`).

**Lucas Halton** (Tremere 3, capacity 10, deck A)

> Camarilla Prince of Houston: Once each turn, when Lucas blocks an action, he may burn a blood instead of locking for the successful block (before combat occurs).

- **Ruling:** "once each turn" is once in each player's turn [ANK 20180719-4].
- **Needs:** `blockLockDiscard` (`state.ts:1818`) becomes a price of either kind: a card that requires a Discipline, or N blood.
- **Sibling:** Lucubratio (`cards.ts:26000`), asked in `lockBlockerForBlocking` (`engine.ts:6028`).

**Engine work:**

1. **The mirrored window.** `openAfterBlockCombat` (`engine.ts:14591`) already asks every seat for a play. The new rule passes for the acting seat when the blocker is in play and ready and no combat is queued. The window's cards must be partitioned so that no other modifier or reaction is offered there.
2. **Both cards in one window.** After a Hidden Lurker, the window doesn't open again, because the new combat isn't between the acting minion and the blocker. After a Fast Reaction, the same holds for the acting seat.
3. **Unlocks that survive.** `dropLostToNewCombat` (`engine.ts:565`) sorts the riders. Confirm that every unlock rider is on the kept side.
4. **The bar on the strike.** `cf.strikeBarred` (`engine.ts:14654`) names the acting minion. Name the opponent instead.

**Risk:** medium. **Bots:** Hidden Lurker is worth playing when the new vampire beats the blocker or when a kill is close. Lucas pays while he has blood to spare. Sleep Unseen scores as Shadow Cloak does.

**Tests that matter:**

- Hidden Lurker isn't offered to the blocker's seat, the acting minion, a locked vampire, or an ally. It isn't offered when the blocker went to torpor or burned, or after an action that nobody blocked. The blocker can't strike in round 1 only.
- The blocked action still fails afterward.
- With Sleep Unseen superior, a minion with basic Auspex can't target the vampire. With basic, it can. A bleed at the controller is still legal, and so is your own minion's action.
- While Skidmark acts, a modifier, a combat card, and a card from another of your minions all wait. A rival's reaction doesn't. When he blocks, nothing waits.
- Lucas is asked once in each player's turn, isn't asked at 0 blood, and is locked if he declines. He burns the blood before the combat.

### Wave J5: strikes and damage (3)

**Anastasz di Zagreb** (Tremere 3, capacity 8, deck A)

> Camarilla Tremere Justicar: If there are any other justicars ready, Anastasz gets 1 fewer vote from his justicar title. Anastasz may steal 1 blood as a ranged strike.

- **Needs:** `ownStrike {steal: 1}` is data. New: a title worth 1 vote less while another ready justicar is in play.
- **Siblings:** Leopold's steal strike. `TITLE_VOTES` (`state.ts:284`) for the votes.

**Juggler** (Brujah 3, capacity 7, deck A)

> Camarilla: Once each combat, if the range is long, Juggler may burn 1 blood to strike: dodge and gain an additional strike (limited). Once each combat, Juggler can burn 1 blood to get a maneuver.

- **Needs:** `grantsStrikePerCombat` (`spec.ts:4481`) has the dodge and the price. New: long range only, an additional strike (limited), and a maneuver for sale from a vampire's own card.
- **Siblings:** Agnieszka for the priced strike. Improvised Tactics (`cards.ts:13806`) and Quick Meld (`cards.ts:25031`) for `maneuverForBlood`.

**Jaroslav Pascek** (Brujah 3, capacity 10, deck A)

> Camarilla Brujah Justicar: Jaroslav inflicts +2 damage with melee weapons. He can inflict 1 damage on each of your prey's Sabbat vampires as a Ⓓ action. +1 intercept.

- **Rulings:** a vampire that can't be targeted is skipped, and the others are hit [RTR 20080808]. Extra damage adds nothing to a strike that deals none [RTR 19960221]. It has the properties of the strike's damage [RTR 19970630] [TOM 19960225].
- **Needs:** `intercept: 1` is data. New: a melee weapon bonus, and a granted action that hits several vampires.
- **Siblings:** Harry Reese's `strikeBonusVsNonMortalAllies` (`engine.ts:7949`) for the bonus. Marijava's `damageVampire` (`compile.ts:20469`) for the action.

**Engine work:**

1. **One read for title votes.** `vampireVotes` (`derived.ts:3612`) and `standingVotes` (`derived.ts:3749`) both look up `TITLE_VOTES`. Move the lookup to one helper that takes the state, and put the −1 there. It needs his live justicar title. The other justicar must be ready, under any controller, with a live title.
2. **The melee bonus** goes inside the `amount > 0` block, for a strike that `meleeWeaponOf` (`engine.ts:9093`) calls a melee weapon's. It joins the strike's own packet, so a cap and prevention treat it as one amount.
3. **Damage to each vampire.** The action names every eligible vampire of the prey as it's announced, so it's directed at the prey. At resolution, each one still there takes 1 through `applyDamageOutsideCombat` (`engine.ts:12180`), with Jaroslav as the source.
4. **Juggler's maneuver** joins `cf.paidManeuvers` as combat begins, with a limit of one a combat. The list's limit is one a round today (`usedIn`, `engine.ts:13055`).
5. **Juggler's strike** is offered only at long range. The additional strike uses the limited slot, so it isn't added when he has one already.

**Risk:** low to medium. **Bots:** score Jaroslav's action by the number of vampires that it hits, and more for one with no blood.

**Tests that matter:**

- Anastasz has 2 votes with another ready justicar and 3 without. One in torpor, one whose title is dormant, or one whose title is contested doesn't count. His votes never go below 0.
- Jaroslav adds 2 to Bang Nakh's strike, and nothing to a gun, hands, or a thrown object that isn't a weapon. A dodged strike deals nothing.
- His action skips a vampire in Secure Haven and hits the rest. It isn't offered with no Sabbat vampire to hit. It never touches a Camarilla vampire or the predator's.
- Juggler isn't offered the dodge at close range. He pays for each use separately, and each use is once a combat, not once a round.

### Wave J6: the unlock phase (4)

**Society of Leopold** (master, deck N). Build it before Jayne.

> Unique master.
> Put this card on a vampire. During his or her controller's unlock phase, the vampire with this card either burns 1 blood or is burned (the controller's choice). The vampire with this card can move it to any other vampire as a +1 stealth Ⓓ action.

- **Needs:** `attach {scope: "any", kind: "vampire"}` and `unique` are data. The upkeep is `unlockSelfBurn` (`compile.ts:18370`), which burns the bearer or takes pool instead. Add `payBloodInstead`. New: a granted action that moves its own card.
- **Siblings:** the allies that use `unlockSelfBurn`, and `moveAttachment` (`engine.ts:10452`).
- **Reading:** the bearer's controller chooses and acts, but the Methuselah who played the card still controls it (p. 16). So the action keeps the controller as it moves the card.

**Jayne Jonestown** (Brujah antitribu 4, capacity 2, deck N)

> Sabbat. Red List: Jayne gets an additional +1 stealth when hunting, but -1 stealth on any other actions. If Jayne is ready during your unlock phase and the Society of Leopold is in play, you may move the Society to any ready vampire.

- **Needs:** two conditional statics, as hand play reads her (`tests/cards/hand-play-self-penalties.test.ts`), and `redList`. New: an unlock-phase ability that moves a named card in play, whoever controls it.
- **Sibling:** Society of Leopold's own move. Its name goes in Jayne's spec, not in the engine.

**Sabbat Threat** (political action, deck A)

> Requires a prince or justicar.
> Choose one or more Methuselahs. Successful referendum means each chosen Methuselah gets a threat counter. Each Methuselah burns 1 pool for each threat counter he or she has during his or her unlock phase. A Methuselah may never have more than two threat counters, and he or she may burn the Edge to burn all the threat counters he or she has.

- **Rulings:** you can gain pool from the Edge, then burn it to remove the counters, and lose no pool [TOM 19951214-1]. It can't be played with no legal terms [LSJ 20100129] [ANK 20191228].
- **Needs:** `requiresTitle: ["prince", "justicar"]` is data. `refSeatCounters` (`spec.ts:2486`) needs a maximum of 2 for a seat, 1 pool for each counter instead of damage, and an Edge burn that takes all the counters.
- **Sibling:** Deploy the Hand (`cards.ts:24959`).

**Benedict Giovanni, Agent** (Giovanni 4, capacity 6, deck A)

> Independent: During your unlock phase, any Giovanni older than the oldest ready Giovanni you control can burn 1 blood to steal Benedict. He cannot block undirected actions.

- **Needs:** `cannotBlockUndirected` (`derived.ts:3457`) is data. New: an unlock-phase ability that belongs to other Methuselahs.
- **Siblings:** Keith Moody's `preyBurnsEdgeToBurnBlood` for another seat's option in your unlock phase, and `changeMinionControl` (`engine.ts:940`) for the steal, which burns a second copy.
- **Reading:** "older" compares derived capacities. The change of control is permanent. His blood, cards, and lock state stay as they are.

**Engine work:**

1. **Seat counters with a pool toll.** `unaskedSeatCounters` (`engine.ts:15568`) already leaves a counter's effect for the end of the unlock phase, unless its owner takes it earlier. So the Edge's pool and the Edge burn both come first, as the ruling says.
2. **A move action.** Its target is chosen as it's announced. It's directed when the new bearer is another Methuselah's (p. 25). The target must still be in play at resolution.
3. **Where the upkeep falls.** A vampire that gets the card in its controller's unlock phase, through Jayne, can still owe the upkeep that turn. See question 8.

**Risk:** medium, for the order of effects in the unlock phase. **Bots:** put Society of Leopold on a rival's vampire with little blood, never on your own. A bearer moves it as soon as it can. Take Benedict whenever you may. Burn the Edge at two threat counters.

**Tests that matter:**

- With no blood, the bearer is burned, and nobody is asked. The burn isn't a Red List burn by anyone, so there's no trophy.
- The card moves to another Methuselah's vampire by a directed action and to your own by an undirected one. The copy in play keeps its controller.
- Jayne hunts at +2 stealth and bleeds at −1. Her move needs her ready and her controller's unlock phase, and only the Society moves. A vampire in torpor isn't a legal new bearer for her move.
- A seat with two threat counters isn't offered in the terms. With every seat at two, the card can't be played. A seat with 1 pool and one counter is ousted unless it burns the Edge.
- Benedict's thief must be older than your oldest ready Giovanni, with 1 blood. A Giovanni of the same capacity isn't enough. Your own Giovanni isn't offered.

### Wave J7: gear on the move, and Rabbat (2). **Deck A is done.**

**Heidelberg Castle, Germany** (master, 2 pool, deck A)

> Unique location.
> Lock to move blood, equipment and/or retainers between any two ready vampires you control. Cannot be used during an action.

- **Rulings:**
  - It isn't used "in response" to an effect [LSJ 20010110] [LSJ 20050111].
  - It can't put a card on a vampire that can't have it, such as Enkidu [LSJ 19980831].
  - Damage after resolution [ANK 20171124] and the blood hunt [LSJ 20090722-2] [LSJ 20030618] are still during the action.
  - It can move more blood than the target can hold, and the rest goes to the blood bank [ANK 20170804].
  - It can be used between two actions in another Methuselah's turn [ANK 20210608].
- **Needs:** engine work 1 and 2.
- **Siblings:** Communal Haven: Cathedral's `carryTransfer` (`cards.ts:16071`, `compile.ts:25381`), and Nod's `rearrangeEquipment` for several moves in one use.

**Rabbat, The Sewer Goddess** (Nosferatu 4, capacity 7, deck N)

> Independent. Red List: Rabbat may send a vampire to torpor or burn an ally as a strike. If she hunts, you may move 1 of the blood she gains to your pool. She cannot take directed actions or block actions that aren't directed at her or at a card on her.

- **Rulings:** the hunt ability works at full capacity, and the blood goes to your pool directly [LSJ 20050331]. A vampire that she strikes to torpor is wounded, so Undying Tenacity applies [LSJ 20090622-2].
- **Needs:** engine work 3 to 5.
- **Siblings:** Touch of Oblivion's `strikeIncapacitate` (`cards.ts:5593`), and the trait Slave (p. 41) for the bar on directed actions.

**Engine work:**

1. **One lock, several moves.** Locking the castle asks for the pair of vampires, then asks for one move at a time until its controller says "done". A move is some blood in one direction, one equipment, or one retainer. Offer a pair only when something can move.
   - Equipment asks `mayTakeEquipment` (`derived.ts:2314`). Retainers need the same question: `cannotBeEquipped(to, "retainer")` and no second "only one" card.
   - A moved card keeps its counters, its life, and its lock state. `PermanentMoved` does that.
   - Offer blood that the target can't hold, because the ruling allows it.
   - Each card and each direction of blood moves at most once, so the questions end.
2. **A window between actions.** `noTimingWindow` (`derived.ts:2156`) covers your own phases, and an action's windows in another Methuselah's turn. This card can't use those. Open a new window after an action has completely ended and before the turn's Methuselah takes another. Open it only when some seat has an ability to use there, as `openAfterResolution` does. The castle is face up, so the window tells nobody anything new. Ask in clockwise order from the acting Methuselah.
3. **No directed actions.** `withoutBarredSlaveActions` (`engine.ts:15269`) already tries each option on a copy of the engine and drops the ones that announce a directed action. Let its test for a barred minion also accept a static. Rename it, and don't write a second list of directed actions.
4. **Blocks only for herself.** One clause in `mayAttemptBlock` (`derived.ts:3434`): the action's target minions include her, or its target card is on her. An action at her controller isn't enough.
5. **Her strike and her hunt.** `ownStrike` (`state.ts:4917`) is always ranged. Add a kind that sends to torpor or burns, at close range only. Two places read any `ownStrike` as a reach at long range (`engine.ts:5384, 17118`), so change both. The hunt asks in `payHunt` (`engine.ts:10375`): of the blood gained, 1 goes to the pool and the rest to her.

**Risk:** high for the castle, medium for Rabbat. **Files:** `engine.ts`, `derived.ts`, `state.ts`, `spec.ts`, `compile.ts`, `cards.ts`, `src/ui/choices.ts`, and `src/ai/heuristic.ts`.

**Bots:** a bot uses the castle to give blood to a vampire at 0 or 1, or to arm a vampire that is about to fight. Otherwise it passes. Give the "done" answer a score, so that a bot never loops. Rabbat's bot takes the pool unless she needs the blood.

**Tests that matter:**

- One lock moves blood, two equipment, and a retainer, some each way. It isn't offered during an action, between a diablerie and its blood hunt, or to a seat whose vampires have nothing to move.
- Enkidu never receives equipment or a retainer. Blood over the capacity goes to the blood bank, and the fuzz test's blood count still balances.
- Between two actions of another Methuselah, the castle's controller is asked once, and nobody is asked when no castle is in play.
- Rabbat isn't offered a bleed, a rush, a Ⓓ card, a diablerie of a rival's vampire, or the marked rush. She's offered a hunt, a political action, equipping, and a rescue of your own vampire.
- She can block a rush at her and a theft of her equipment. She can't block a bleed at you.
- Her strike burns an ally. A dodge stops it. It isn't offered at long range.
- At full blood, a hunt still gives you 1 pool. A hunt that gains nothing gives none.

### Wave J8: Mata Hari (1). **Deck N is done.**

**Mata Hari** (Ravnos 4, capacity 7, deck N)

> Independent. 2 votes (titled): You and Mata Hari can play cards requiring a sect and/or clan as if she were of that required sect and/or clan. Red List.

- **Rulings:**
  - She counts as meeting the requirement for all the effects of the card, durations included, but not for effects that the card has while in play [LSJ 20101013] [ANK 20190228] [ANK 20200703-3] [LSJ 20070708] [RTR 20070707].
  - Playing a card that requires a sect, she's a titled vampire of that sect, so she can play Hand Intervention [LSJ 20050526].
  - The ability doesn't help a card that isn't played normally, as with Concealed Weapon, Piper, or The Summoning [LSJ 20050119].
  - It can't match a target's clan on a card that requires no clan (Sacrifice) [LSJ 20100526].
  - You can still use the burn option of a card whose requirement she could meet [LSJ 20050225].
  - A contract that chooses her as it's played has chosen her. One that chooses while in play hasn't [LSJ 20070708] [LSJ 20071109].
  - She keeps her title and votes if she changes sect [LSJ 20010714]. Orun and Aye can't be put on her unless she's a Laibon [LSJ 20110611].
- **Needs:** `title: "votes2"` and `redList` are data. The rest is engine work.
- **Sibling:** Gem Ghastly's `playsAsClan {clans, controllerToo}` (`cards.ts:25754`), read by `meetsClanAsThough` (`derived.ts:933`). Gem names one clan. Mata Hari names every clan and every sect.

**Engine work:**

1. **The requirement.** Add a static such as `playsAsAny {sect, clan, controllerToo}`. `requirementRefusal` (`compile.ts:591`) and `controllerRefusal` (`compile.ts:717`) read `m.sect` directly, so give the sect the helper that the clan has. `requiresTitled` with `requiresSect` passes, because she's titled. `requiresTitle` doesn't: she isn't a prince or a baron. A "non-Camarilla" requirement is met as she is.
2. **The card's own effects.** This is the hard part. When she meets a requirement only through the ability, stamp what she counts as on the card's play frame, and carry it to its action, referendum, or combat frame. Inside that card's effects, a question about the sect or clan of the vampire that plays it asks the stamp first.
3. **Where to look.** 265 built library cards require a clan or a sect. 119 of them that aren't masters name the same clan or sect again after the requirement. Most of those mean other vampires, as Crusade does. Sort them in the wave, and write the list in this document. Scourge's `sameSectAsCaller` (`compile.ts:14673`) and Fee Stake's lines are two that ask about the caller.
4. **Cards in play ask who she is.** A card such as an equipment with "this Ravnos gets" (p. 41) reads her real clan. Being Ravnos and Independent stays true all the time.
5. **Plays that aren't normal.** `modesPlayableBy` (`compile.ts:15931`) answers for Concealed Weapon, Piper, and other cards that put a card into play. It must not use the ability. The normal play path must. Gem has the same rulings, so this fixes her too (§7).
6. **Burn options.** `burnOptionDiscardable` (`compile.ts:16168`) asks `meetsRequirements`, so a card that she could play isn't discardable. The ruling talks about burn options of cards in play that are used later. Check that both readings hold.

**Risk:** the highest in the bundle. **Files:** `derived.ts`, `state.ts`, `engine.ts`, `spec.ts`, `compile.ts`, and `cards.ts`.

**Bots:** none for the ability itself. More cards become playable, and each has a score.

**Tests that matter:**

- She plays a card for each sect in the pool and for a clan that isn't hers. An ordinary Independent Ravnos can't.
- You play a master that requires a ready Sabbat vampire with only Mata Hari ready. You can't when she's in torpor.
- She calls a referendum that requires a titled Sabbat vampire. She can't call one that requires a prince.
- Concealed Weapon and Piper don't use the ability, for her or for Gem.
- Between plays, she's Independent and Ravnos for every bleed bonus, aura, and rush.
- For each card on the sorted list, one test of the effect that asks what she is.

## 2. Order

| After | Cards built | Deck A | Deck N |
| --- | ---: | ---: | ---: |
| Now | 0 | 80.9% | 78.7% |
| J1 | 3 | 82.0% | 82.0% |
| J2 | 8 | 91.0% | 83.1% |
| J3 | 14 | 92.1% | 88.8% |
| J4 | 18 | 93.3% | 95.5% |
| J5 | 21 | 96.6% | 95.5% |
| J6 | 25 | 98.9% | 97.8% |
| J7 | 27 | **100%** | 98.9% |
| J8 | 28 | 100% | **100%** |

- J1 comes first, because it opens the groups.
- J2 comes before the waves that add Red List vampires (J3, J6, J7, and J8), so that each of them carries only the tag.
- In J6, build Society of Leopold before Jayne.
- J3, J4, and J5 can move. If deck A should finish sooner, build J5, J6, and the castle right after J2.
- The wave that finishes a deck also adds its playstyle (§6) and its table and seeds in `tests/engine/fuzz-decks.ts`.

## 3. Engine work, in order of risk

1. **Mata Hari's "as if she were"** (J8). It reaches every card that requires a clan or a sect, and an effect that forgets her looks correct. Sort the cards before writing code.
2. **Heidelberg Castle's window and picker** (J7). It adds the first decision between two actions in another Methuselah's turn. It must cost nothing at a table with no castle.
3. **The marked rush, moved to one place** (J2). It changes Enkidu and hand play, which work today. The tests in `tests/cards/red-list.test.ts` guard it.
4. **The weapon bar** (J3). `equipmentCredits` doesn't say which credit came from a weapon.
5. **Hidden Lurker's side of the window** (J4). The window is shared with Fast Reaction and with the cards that Malkavian wave F10 added there.
6. **Rabbat's two bars and her strike** (J7). The trial on a copy of the engine runs in each of her controller's minion phases, so check the time for each decision.
7. **Rebirth's timing** (J2). The bar must reach the hunt that the trophy award pushes later.
8. **Unlock-phase order** (J6). Three cards add to it.
9. **Everything else** is a new term on a filter or a new arm beside a built one.

## 4. What this bundle doesn't do

- **Other Red List cards.** Priority Shift, Public Enemy, Infamous Insurgent, Samuel Haight, and the other Red List vampires, such as Angelo, stay unbuilt.
- **Karl Schrekt and Abraham Mellon.** Mata Hari's work makes both cheap, but their groups aren't part of this bundle.
- **Hand play readers.** Dealt cards keep their current readings, except for the marked rush, which hand play shares.
- **Bots that plan a hunt.** A bot marks a Red List minion as it does today. It doesn't save blood or cards for the rush.

## 5. Open questions and the recommended answers

The waves can start on these answers. The source is in brackets.

1. **Open Giovanni 4, Ravnos 4, Lasombra 3, and Nosferatu antitribu 4?** RECOMMENDED: yes. 16 more vampires come in, and none of them needs code. [The owner opens each group.]
2. **How long does the Red List card's effect last?** RECOMMENDED: as long as the minion is in play, through torpor and a change of control. The card prints no end, and a trait belongs to the minion. [Card text; LSJ 20081120-1]
3. **Can the Red List card choose your own minion?** RECOMMENDED: yes, and then the action is undirected. The text says "a ready ally or a ready younger vampire", not another Methuselah's. A minion that is already Red List isn't offered, because nothing would happen. [Card text; p. 25; the owner's ruling of December 24, 2026, that the target makes an action directed]
4. **Does Trumped-Up Charges count its chosen minion for the 2 votes?** RECOMMENDED: no. It isn't Red List until the referendum passes. A Red List minion in torpor counts, because it's in play. [Card text]
5. **When is Rebirth played?** After the diablerie and before the blood hunt is called. The first answer here, before the action resolves, was wrong: the card's own ruling names this moment. It can't follow a diablerie that isn't an action, such as Amaranth's. If the burn is replaced, the diablerie wasn't successful and Rebirth can't be played. [ANK 20201228; ANK 20190701; LSJ 20090724; ANK 20180129-1; p. 34; LSJ 19970224]
6. **Hidden Lurker: what if the acting minion burned or went to torpor in the first combat?** RECOMMENDED: still playable. The card asks only that the combat happened and that this vampire is ready and unlocked. The blocker must be ready. Check that the action frame survives an actor that was burned (**not verified**). [Card text; LSJ 20100604-1 bars only the opponent on its way to torpor]
7. **Skidmark: does the action card that he plays wait too?** RECOMMENDED: yes. He's acting from the moment that the action is announced, and the card says "any cards you play". [Card text; p. 7]
8. **Society of Leopold: if Jayne moves it in the unlock phase, does the new bearer pay in that same phase?** RECOMMENDED: only when the new bearer has the same controller and that upkeep hasn't been taken yet. The card's effect is once in each of the bearer's controller's unlock phases, and that controller chooses the order. [Card text; pp. 16–17]
9. **Can Society of Leopold's action move it to your own vampire, or to one in torpor?** RECOMMENDED: yes to both. The text says "any other vampire" with no "ready", while Jayne's says "any ready vampire". [Card text]
10. **Benedict: can a Giovanni in torpor steal him, and what if you have no ready Giovanni?** RECOMMENDED: yes, and then any Giovanni that another Methuselah controls qualifies. The card says "ready" only for yours, and abilities work in torpor. [Card text; LSJ 20011022]
11. **Jaroslav: does his action hit Sabbat vampires in torpor?** RECOMMENDED: yes. The card says "each of your prey's Sabbat vampires", with no "ready", and vampires in torpor are controlled. [Card text; p. 33]
12. **Count Germaine ADV: does a titled vampire in torpor count?** RECOMMENDED: yes. The card doesn't say "ready", unlike Alexis and Marcus. [Card text]
13. **Rabbat: what may she still do?** RECOMMENDED: everything that isn't directed, which includes hunts, political actions, and actions on your own cards. A Ⓓ on a card is only a reminder. [pp. 18, 25; the ruling of December 24, 2026]
14. **Rabbat: is her strike ranged?** RECOMMENDED: no. A strike works at close range unless it says "ranged". [The combat rules; Touch of Oblivion as built]
15. **Mata Hari: what happens when she calls Praxis Seizure and wins?** RECOMMENDED: she gets the title, loses her 2 votes, and the new title is dormant until she's Camarilla. She counts as Camarilla for the card's effect, but not while the card is in play. [p. 39; LSJ 20101013; RTR 20070707]
16. **Heidelberg Castle: open a window between another Methuselah's actions?** RECOMMENDED: yes. The ruling speaks, so leaving it out would be a house rule. Its controller sees one more question after each action while the castle is unlocked and has something to move. [ANK 20210608]

## 6. Playstyles and play-style lines

Add each to `config/deck-playstyles.json` and to `PRECON_STYLE` in `src/ui/deckimport.ts`, in the wave that finishes the deck.

| Deck | Key | Style | Why | Wave |
| --- | --- | --- | --- | --- |
| A | `Kindred Most Wanted\|Alastors` | bruiser | 6 rush actions, 5 Blur, 5 Bang Nakh, 4 Undead Strength, and 3 Archon | J7 |
| N | `Kindred Most Wanted\|Anathema` | politician | 11 political actions, 3 Bribes, 3 Voter Captivation, and 2 Approximation of Loyalty | J8 |

- **A:** "Justicars on the hunt. Trumped-Up Charges and Archon name the target, Big Game starts the fight, and Blur with Bang Nakh wins it."
- **N:** "Outlaws who win votes. Free States Rant and Bribes carry the referendums, and Hidden Lurker punishes whoever blocks."

**Name clashes:** neither file has an entry with these names. "Anathema" is also a library card, but these files are keyed by deck name, so the bare name is enough in `PRECON_STYLE`.

## 7. Existing defects found while planning

All are from reading the code. None was confirmed by running it.

1. **Fixed in wave I11: diablerie gave equipment to a vampire that can't have any.** `takeDiablerieEquipment` asks `mayTakeEquipment` now, so equipment that the diablerist can't have burns with the victim [LSJ 19980831]. J2 tests it with Enkidu and Rebirth.
2. **Communal Haven: Cathedral moves too little.** Its text is "transfer equipment and/or move blood between any two ready Sabbat vampires you control". The code moves 1 blood or one equipment for each lock (`cards.ts:16079`, `compile.ts:25381`), and "and/or" can't be both. `docs/blood-and-gear-design.md` §3 chose that reading, and the card has no rulings. Heidelberg's text has the same shape, and its rulings allow more. **Fix in J7** with the shared picker, if the owner agrees.
3. **"As if she were" applies to cards that aren't played normally.** `modesPlayableBy` (`compile.ts:15931`) asks `meetsRequirements`, which accepts Gem Ghastly's `playsAsClan`. So Concealed Weapon and Piper can use her ability, against [LSJ 20050119]. **Fix in J8.**
4. **Prevented in J2: a Red List minion with two sources would have offered the marked rush twice.** The engine offers it now, not the minion's cards.
5. **`auraHolderConditionsHold` treats a burned holder as ready.** It tests `bearer?.inTorpor` (`derived.ts:1240`), so an aura with no bearer passes. A seat card has none, which is right. Check that no aura outlives its vampire when J3 adds conditions there. This one is a caution, not a known bug.

## 8. What was built

### Wave J1: openings and the data cards (December 25, 2026)

Built as planned: the four openings, Madame Guil (G3), Alexis Sorokin (G4), and Forced March. The openings admit the 16 free vampires of §0.1 and nobody else, and `tests/cards/red-list-openings-wave.test.ts` lists them. A later wave that builds a vampire of these groups adds it to `BUILT` in that test.

**Differences from the plan:**

- **A granted steal asks `mayTakeEquipment`** (`compile.ts`, `stealEquipment`). It used to offer the actor's own equipment, and equipment that the actor can't have [LSJ 19980206]. This also changes Saankaláxt and Tutu.
- **Your other minions' equipment is still offered.** "Steal" doesn't say whose, and no ruling does. A bot scores it below passing.

**Counts:** 1,163 library cards, 592 crypt cards, and 1,755 in all. Alastors is at 82%, and Anathema is at 82%.

### Wave J2: becoming Red List (December 25, 2026)

Built Red List, Trumped-Up Charges, Big Game, Rebirth, and Echo (G4). The tests are in `tests/cards/red-list-becoming-wave.test.ts`.

**Decisions:**

- **`isRedList` (`src/engine/redlist.ts`) is the one question.** It accepts the trait that the Red List card gives (`MinionState.redList`) or an attached card with the `redList` tag.
- **The marked rush is the engine's own action,** `redlist:rush:<actor>:<target>`. No card grants it, so sources can't add up. Games saved with the old option IDs still replay (`loggedOption`).
- **The table shows a "Red List" badge** on a minion that gained the trait, because no card on it says so.

**Differences from the plan:**

- **Rebirth has its own window, `action.afterDiablerie`** (§5, answer 5). The blood hunt waits until the window closes. The window opens only when the acting Methuselah's deck holds a card for it, so it says nothing about a hand.
- **With no blood hunt due, Rebirth can still be played** to unlock the vampire.
- **No built card takes the Red List trait away.** Trumped-Up Charges' last sentence is built, and its test removes the tag by hand. Priority Shift would be the first card to reach it.

**Counts:** 1,167 library cards, 593 crypt cards, and 1,760 in all. Alastors is at 91%, and Anathema is at 83%.

### Wave J3: bleeds, rushes, and merged vampires (December 26, 2026)

Built Lucinde (G3), Antara (G4), Count Germaine (G4 and G4 ADV), and Marcus Vitel (G3 and G3 ADV). The tests are in `tests/cards/red-list-bleeds-wave.test.ts`.

**Decisions:**

- **A canceled Gehenna event costs Antara 1 blood.** The plan read "plays" as an event that takes effect. The rulebook says that "a cancelled card has no effect, but it is still considered played". The blood burns as the event is played.
- **Marcus burns only other Methuselahs' retainers.** The other actions that burn equipment or locations work the same way. The retainer is the target, so Secure Haven on its employer doesn't bar the action.
- **Destroying Meat Hook isn't using it,** so that strike stays under Germaine's bar.

**Differences from the plan:**

- **§7, defect 5, is settled.** An aura's holder conditions need a holder that's in play and ready, so an aura with no bearer can't pass them. Conditions on the holder's title, sect, and merge are new.
- **The weapon bar and the equipment bar are one check,** `cardUseBarred` in `state.ts`. The combat frame counts the credits that come from weapons apart, so Germaine takes Righteous Blade's press and leaves Hawg's.
- **Marcus's two auras can't both be on.** The base card needs a prince, and he can't be one while he's Sabbat.

**Counts:** 1,167 library cards, 599 crypt cards, and 1,766 in all. Alastors is at 92%, and Anathema is at 89%.

### Wave J4: after the block, and cards held back (December 26, 2026)

Built Hidden Lurker, Sleep Unseen, Skidmark (G4), and Lucas Halton (G3). The tests are in `tests/cards/red-list-after-block-wave.test.ts`.

**Decisions:**

- **Hidden Lurker is playable after the acting minion burned** (§5, question 6). The action frame does survive the burn, and the blocked action still fails.
- **The acting side is asked first,** so its Hidden Lurker can take away Fast Reaction and Cardinal Sin: Insubordination. A test asserts that those two are offered as before when it isn't played.
- **Skidmark's own action card waits** (§5, question 7), and so do cards played in his referendum, which is part of the action (p. 43). A canceled card was still played, so it waits. A canceled action card doesn't, because no action was announced.
- **A longer wait wins.** "Until after combat" becomes the end of the action. A wait for a phase, the end of the turn, a condition, or a card in play stays as it is.

**Differences from the plan:**

- **The replacement wait is asked in `scheduleReplacement`,** not beside `delayReplaceTypes`, so it covers every way of playing a card from the hand.
- **`untargetableExceptDiscipline` is now a Discipline and a level,** and `blockLockDiscard` is now `blockLockPrice`: a discard or blood. The question's option IDs didn't change.
- **Options name the foe of the new combat** (`fights`), because the ID doesn't. Bots price Hidden Lurker and Fast Reaction from it.

**Counts:** 1,169 library cards, 601 crypt cards, and 1,770 in all. Alastors is at 93%, and Anathema is at 96%.

### Wave J5: strikes and damage (December 26, 2026)

Built Anastasz di Zagreb (G3), Juggler (G3), and Jaroslav Pascek (G3). The tests are in `tests/cards/red-list-strikes-wave.test.ts`.

**Decisions:**

- **Any other ready justicar costs Anastasz the vote,** whoever controls it, but not one whose title is dormant. He loses only 1 vote, however many there are.
- **Anastasz takes life from an ally,** as any strike that steals blood does (p. 33).
- **Jaroslav's action takes in vampires in torpor** (§5, answer 11). It skips a vampire that can't be targeted and hits the others [RTR 20080808]. With nobody to hit, it isn't offered.

**Differences from the plan:**

- **Juggler's dodge isn't offered when he can't gain the additional strike.** The plan kept the dodge without it. A limited additional strike isn't optional [ANK 20220204], and a barred minion can't use a card that gives one [LSJ 20011214-5].
- **His maneuver is read from his card,** and its use is recorded for the combat. The plan put a credit on the combat frame at the start.
- **The melee bonus uses the weapon as the strike began.** A weapon that the opposing strike destroys at the same moment still gets the +2.

**Counts:** 1,169 library cards, 604 crypt cards, and 1,773 in all. Alastors is at 97%, and Anathema is at 96%.

### Wave J6: the unlock phase (December 26, 2026)

Built Society of Leopold, Jayne Jonestown (G4), Sabbat Threat, and Benedict Giovanni, Agent (G4). The tests are in `tests/cards/red-list-unlock-wave.test.ts`.

**Decisions:**

- **The bearer's controller picks when the Society takes its blood** (p. 17). The offer comes when something else is there to do first, and otherwise at the end of their part of the phase. So Jayne can move the card away before it takes anything, and a vampire with no blood can gain some first.
- **Each unlock phase takes the Society's blood once** (§5, question 8). If it moves between your vampires after that, the new bearer owes nothing until your next unlock phase.
- **Jayne moves the Society once each phase,** whoever controls it or its bearer. It keeps its controller.
- **Benedict's thieves are other Methuselahs' Giovanni,** in torpor too (§5, question 10). Benedict counts as one of yours while he's ready.

**Differences from the plan:**

- **The Society doesn't use `unlockSelfBurn`,** which acts as the phase opens. It has its own clause, `bearerBurnsBloodOrIsBurned`, and an engine hook beside the one for counters on a Methuselah.
- **`unlockBloodForEdge` isn't shared.** Sabbat Threat's Edge burn is the one that Deploy the Hand already had, and it now takes every counter.
- **Bots burn the Edge at one threat counter** if that counter would take their last pool.

**Counts:** 1,171 library cards, 606 crypt cards, and 1,777 in all. Alastors is at 99%, and Anathema is at 98%.

### Wave J7: gear on the move, and Rabbat (December 26, 2026)

Built Heidelberg Castle, Germany, and Rabbat, The Sewer Goddess (G4). The tests are in `tests/cards/red-list-castle-wave.test.ts` and `tests/net/between-actions.test.ts`.

**Decisions:**

- **The new window is `turn.betweenActions`.** It opens after an action has completely ended, its queued combats and blood hunt included. It asks each other Methuselah who can use a card there, clockwise and once. Only a card with `abilityBetweenActions` counts, and only the castle has it, so no other table sees the window. Six fuzz games of 114,879 decisions were the same, option for option, before and after the wave.
- **The castle's controller has it in their own master, minion, and discard phases,** beside a hunt or bleed that a vampire still owes too, because using a location isn't an action (p. 19). Like other cards without a printed timing, it isn't offered in the unlock and influence phases.
- **The moves are planned one at a time and made together,** as Nod's are. So two cards that a minion can have only one of can change places. "Done" comes after the first move, and the questions stop by themselves when nothing is left.
- **Rabbat's strike isn't a hand strike and works only at close range** (§5, question 14).

**Differences from the plan:**

- **Rabbat's hunt asks before the hunt pays,** not in `payHunt`, so all the blood has moved before anything reads it.
- **The bar on directed actions had to learn about action cards.** A card is announced after its as-played period, so the trial never saw the action. This was a known bug for slaves (`docs/status/cards.md`), and it's fixed for them too.
- **Communal Haven: Cathedral wasn't changed.** `pairmoves.ts` would make that fix small.

**Counts:** 1,172 library cards, 607 crypt cards, and 1,779 in all. Alastors is at 100%, and Anathema is at 99%.

### Wave J8: Mata Hari (December 26, 2026)

Built Mata Hari (G4). The tests are in `tests/cards/red-list-mata-hari-wave.test.ts`.

**The three questions:**

1. **Can she play it?** The static `playsAsAny` answers in `meetsSectAsThough` and `meetsClanAsThough`. "You and Mata Hari" covers masters too, while she's ready.
2. **What does the card that she's playing take her for?** Its own effects ask `isOfSect` and `isOfClan`, and pass who's playing it and what it requires (`CardRequires`). Only she counts, only for a sect or clan that the card requires, and only for her Methuselah's plays. A referendum or blood hunt keeps her in `alsoCounts`.
3. **What is she once the card is in play?** An Independent Ravnos [LSJ 20101013] [RTR 20070707]. A card whose text works only for "this Sabbat vampire" or "this Salubri" carries `onlyForBearer` and is silent on anybody else. One with other clauses uses `bearerSect` or `bearerClan` on the clause.

**The sorted cards** that ask about the vampire who plays them, or whom that vampire chooses:

| She counts as the play asks | Nothing in play for her until she really is one |
| --- | --- |
| Camarilla Exemplary, Sabbat Priest, Templar, Cardinal Benediction, Anarch Salon, Rant!, Stealing Years, Amici Noctis, Lay Low, Tainted Vitae, The Platinum Protocol | Abbot, Blooding, Firebrand, Libertas, Khabar: Glory, Childling Muse, Stolen Police Cruiser, Crypt's Sons, Gift of Proteus, Under Siege |
| Masters with a clan symbol: Ventrue Investment, Bay and Howl, Infernal Pact, Talons of the Dead, Artistically Inept | Masters: Sight Beyond Sight, Saulot's three, Aching Beauty, the rush of Priority Contract, and both effects of Toreador Grand Ball. She can be chosen for each. |

The other cards name a sect or clan only for other vampires, or for something that the card does in play. Esbat and Patshiv ask about vampires other than the one that plays them.

**Decisions:**

- **A title that she gains replaces her 2 votes** and is dormant until her sect fits (§5, question 15). This covers Praxis Seizure, Crusade, Fee Stake, and Cardinal Benediction.
- **Cards that aren't played normally don't use the ability,** hers or Gem Ghastly's (§7, defect 3). `modesPlayableBy` answers for those cards unless the caller says that it's a normal play. Gem's normal plays didn't change.
- **Burn options** ask who she really is, so a card that she could play can still be discarded for its burn option [LSJ 20050225].

**Differences from the plan:**

- **Nothing is stamped on the play frame.** The card's requirement and its player are known wherever its effects run, so only the referendum and the hunt, which outlive the play, store anything.
- **Built cards changed.** The cards in the second column of the table used to work for any bearer. Under Siege listed titles, and now requires a titled Sabbat vampire, as it prints.
- **Bots get a mark, `idle`,** on a play that would do nothing for its bearer. They don't make it.

**Fuzz decks:** `RED_LIST` in `tests/engine/fuzz-decks.ts` plays seeds 1, 4, 5, and 7. Five of the seeds from 1 to 40 fail, none because of a card in this bundle. `tests/engine/fuzz/red-list-1.test.ts` gives the causes.

**Counts:** 1,172 library cards, 608 crypt cards, and 1,780 in all. Both decks are at 100%.
