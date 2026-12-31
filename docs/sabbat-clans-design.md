# Bundle I: four Sabbat clan decks

**Status: design, December 24, 2026. Nothing is built.** The waves can start on the recommended answers in §5.

Written against version 0.14.33. Counts and percentages come from scratch scripts outside the repo that ran the builder's admission rule over `data/vtes-raw.json`. Claims about code come from reading it. No tests were run. Anything that wasn't checked says **not verified**. Line numbers drift, so search for the name beside them.

`cards.ts`, `compile.ts`, `spec.ts`, and `handplay.ts` are in `src/cards/effects/`. `engine.ts`, `derived.ts`, `state.ts`, and `handlers.ts` are in `src/engine/`.

## 0. The decks and what is left

**74 distinct cards are left**: 47 vampires and 27 library cards. 18 of the vampires print no ability and come in free with the openings, so **56 cards need building**: 29 vampires and 27 library cards.

| # | Deck | Set | Size | Now | Copies left | Groups |
| --- | --- | --- | ---: | ---: | ---: | --- |
| V | Ventrue antitribu | Sabbat War | 12 + 77 | 80% | 18 | 2 |
| N | Nosferatu antitribu | Black Hand | 12 + 77 | 78% | 20 | 2, 3 |
| T | Toreador antitribu | Black Hand | 12 + 77 | 78% | 20 | 2, 3 |
| G | Gangrel antitribu | Kindred Most Wanted | 12 + 77 | 72% | 25 | 3, 4 |

"Now" counts crypt and library copies together, rounded. No vampire in the four crypts is built. Page numbers are the printed ones in the Fifth Edition rulebook.

### 0.1 The clan openings

In `config/crypt-groups.json`, change `open`:

| Clan | Now | After | Wave |
| --- | --- | --- | --- |
| Ventrue antitribu | closed | 2 | I1 |
| Nosferatu antitribu | closed | 2, 3 | I1 |
| Toreador antitribu | 4, 5 | 2, 3, 4, 5 | I1 |
| Gangrel antitribu | closed | 3, 4 | I1 |
| Banu Haqim | closed | 4 | I3, with Michael diCarlo |

- **Pander 2 is already open**, so March Halcyon needs only his wave.
- **Banu Haqim 4 admits nobody for free.** Kamau Jafari prints no ability, but he's a Laibon, and the builder leaves that sect out. `pool-widening.test.ts` fails on a group that admits nobody, so open it in the wave that builds Michael.

**What an opening touches:**

- `config/crypt-groups.json`: the entries, and one sentence in `note`.
- `CLANS` (`state.ts:175`): add **"Gangrel antitribu"**, **"Nosferatu antitribu"**, and **"Ventrue antitribu"**. `clan-vocabulary.test.ts` asserts the list. `DISCIPLINES` needs no change.
- `config/supported.json`: one line for each built card.
- Generated files: `src/cards/registry.json`, `src/cards/catalog.json`, `src/cards/deck-norms.json`, `data/registry-report.txt`, and `docs/card-status-by-set.md`.
- `docs/pool-widening-design.md` §6 and `docs/status/cards.md`.

**Who comes in free.** `isWhole` in `scripts/build-registry.mts` admits an unbuilt vampire only if its text is one sect-and-title clause. The script found exactly 37:

- **In these decks (18):**
  - Ventrue antitribu 2: Gerard, Ingrid Russo, Juan Cali, Marlene, Vanessa.
  - Nosferatu antitribu 2: Dani, Josef, Olivia (bishop). Group 3: Tock.
  - Toreador antitribu 2: Ian Wallingford (bishop), Jessica (bishop), Lachlan (Archbishop of Chicago), Lolita. Group 3: Sabrina.
  - Gangrel antitribu 3: Jesús Alcalá, Scarlet Carson O'Toole. Group 4: Denette Stensen, Jeffrey Mullins.
- **Not in these decks (19):**
  - Ventrue antitribu 2: Billy, Samson.
  - Nosferatu antitribu 2: Agatha, Nigel the Shunned, Ox, Shannon Price, Tommy.
  - Toreador antitribu 2: Carter, Mercy, Remilliard, Victor Revell. Group 3: Creamy Jade, Nicholas Chang.
  - Gangrel antitribu 3: Maria Stone. Group 4: Bill Butler, Charlie Tyne, Frère Marc, Lula Burch, Xendil Charmer (priscus).

I1's test asserts that exact set, as `tzimisce-data-wave.test.ts` does.

### 0.2 Black Hand, Seraph, and Red List today

| Trait | How it's read | What's missing |
| --- | --- | --- |
| Black Hand (p. 40) | The `blackHand` tag on any entry on the minion: `isBlackHand` (`derived.ts:133`). Seven built vampires have it, such as Mosfair and Selena. It isn't lost with the sect [ANK 20180807], and the tag already works that way. | Nothing in the engine. But "Sabbat. Black Hand." is two clauses, so `isWhole` refuses it. Ingram Frizer and Skryta Zyleta need a spec that carries only the tag, as Mosfair has (`cards.ts:25415`). |
| Seraph | The `seraph` tag. Trophy: Chosen adds it, and only hand play asks for it. | No built vampire has it. Teresita is the first: give her both tags. |
| Red List (p. 41) | The `redList` tag: `isRedList` (`derived.ts:2181`). Marking, the burn reward, and trophies are built. | **The rush on a marked minion.** Only hand play adds it, as a `rushGrant` beside the tag (`handplay.ts:2471`). No built vampire has the tag, so Enkidu needs both. |

### 0.3 Inert checks

A new inert card stays out (`docs/decisions.md`). **None of the 74 is inert**, so all four decks can reach 100%. If a later finding keeps one card out, its deck stays out of the chooser.

| Card | Why it's live |
| --- | --- |
| Antediluvian Awakening | It taxes every Methuselah and needs no other card. |
| Out of Control | Four Brujah antitribu with capacity below 6 are in the pool. |
| Inquisition | The pool has plenty of bishops before this bundle adds more. |
| Deploy the Hand | It needs an archbishop, cardinal, or regent. Deck T has Lachlan and Donatien. |
| Poker | Four Kiasyd are in the pool, so that clause is live too. |
| Venere, Phillipe, March | Any trip to torpor, any older vampire in torpor, and any diablerie of March turn them on. |
| Jessica ADV | Her base card is in the same deck, so the merge and its title are live. |
| Yong-Sun ADV | His bleed works alone, and he prints no `[MERGED]` line. His base card isn't in the pool, so nobody can merge him yet. |
| Matteus | Deploy the Hand and Investiture ask for an archbishop or cardinal, and not a priscus (§5 question 3). |
| Confusion of the Eye | 18 built political actions ask for a title, such as Parity Shift. |

### 0.4 Tests that name these cards

| Wave | Tests to change |
| --- | --- |
| I1 | `hand-play-costs` (Miller, Mitru), `hand-play-merge:447` (Jessica), `ui/deckbuild:229` (Dylan as a hand-played pair), and the data-wave tests that list open groups |
| I2 | `hand-play-shakar`, `crypt-wave-1:369` (asserts that Nosferatu Kingdom has no handler) |
| I3 | `hand-play-courier:478` and `hand-play-vampire-audit` (Cailean), `hand-play-fetch:51` (Enkidu), `hand-play-rush:137` (Michael) |
| I4 | `hand-play-merge:464` (Yong-Sun) |
| I5 | `hand-play-masters:141` (City Gangrel Connections), `hand-play-timing:765` (Confusion of the Eye) |
| I6 | `hand-play-torpor` (Venere), `hand-play-tools:701` (Bay and Howl), `hand-play-aim` (Patronage) |
| I7 | `hand-play-courier`, `hand-play-library-look:75` and `ui/handprecons:67` (Steam Tunnels), `hand-play-allies:72` and `hand-play-carolina-valez:394` (Marijava) |
| I8 | `hand-play-self-penalties:60` (March), `hand-play-limits:107` (Out of Control), `hand-play-seat-phase` (Awakening), `hand-play-merge:432` (Dominique) |
| I9 | `hand-play-permanents:135` (Poker), `hand-play-seat-phase` and `hand-play-damage:195` (Deploy the Hand), `hand-play-damage:133` (Brick Laying), `ui/handprecons` |
| I10 | `hand-play-allies:184` (Black Spiral Buddy), `hand-play-shakar:220` (Talons of the Dead) |
| I11 | `hand-play-tools:679` (Inquisition) |

The scan was by name and can have missed some. A test that needs any unbuilt card should move to another one. A test of the card reader's wording can keep the text as a fixture.

**`handprecons.test.ts` runs out of real examples in I9.** Decks N and T are the only two that hand play can deal today, and that wave makes both whole. Give the test a synthetic deck.

## 1. The cards, by mechanic

Every wave touches `cards.ts`, `config/supported.json`, the generated files, and a new test file. "Data" means that the field and its reader both exist.

### Wave I1: the openings and data vampires (10 built, 37 free)

| Card | Deck | Needs (all data) | Sibling |
| --- | --- | --- | --- |
| Dylan | V | `flatCrypt {bleed: 1}` | Bryan Van Duesen (`cards.ts:25446`) |
| Lazverinus, Calebos | V, N | `flatCrypt {strength: 2}` and `{strength: 1}` | Richter (`cards.ts:25516`) |
| Jost Werner | T | `flatCrypt {stealth: 1}` | Aristotle de Laurent's static |
| Ingram Frizer, Skryta Zyleta | N, G | `cryptPerm {tags: ["blackHand"]}` | Mosfair |
| Miller Delmardigan, Mitru | T, G | `playCostMod` of −1 blood for `cel`, `minions: "bearer"`. Miller also has `strength: 1`. | Uta Kovacs (`cards.ts:25376`) |
| Christanius | N | `condCrypt [{handSize: 1, whileReady: true}]` | Carmelita Neillson (`cards.ts:24744`) |
| Jessica ADV | T | `condCrypt [{stealth: 1, actionCardTypes: ["politicalAction"]}]`, and `merged` with archbishop of Brussels | Ira Rivers (`cards.ts:25983`), Jeremy MacNeil ADV |

**Engine work:** none. **Risk:** low. **Bots:** nothing new. **Files:** `config/crypt-groups.json` and `state.ts` (`CLANS`).

**Tests that matter:**

- The 37 free vampires come in, and nobody else from those groups does.
- Miller pays 1 less for a card played at [cel]. He pays full price for the same card's other Discipline and for a pool cost, and so does another vampire. A cost never goes below 0.
- Jessica has the stealth on a political action and none on a bleed. Merged, she's Archbishop of Brussels and contests Lucubratio. Unmerged, she's a bishop.
- Lachlan contests Archbishop of Chicago with Antón de Concepción.
- Christanius gives nothing in torpor. Hands adjust at that moment (fixed December 31, 2026: `docs/engine-bugs-stage-1-design.md` §1).

### Wave I2: data library cards (5)

| Card | Deck | Needs (all data) | Sibling |
| --- | --- | --- | --- |
| Shakar ×2 | N | `attach {scope: "any", kind: "vampire", blackHand: true}`, `exclusiveKey`, and `rushGrant` with `who.blackHand`, `target.youngerOnly`, `target.notBlackHand` | Dominion (`cards.ts:23513`) for the attach. The rush terms are read at `compile.ts:12394`, but only hand play uses them today. |
| Nosferatu Kingdom | N | `lockGrant {grant: "uncontrolledBlood", clan, amount: 1}` | Arcane Library (`cards.ts:10639`) |
| Shadow of the Beast | G | `attachSelf` with `maneuverPerCombat`, and `pressPerCombat` at superior | Blooding (`cards.ts:23717`) |
| Quicken Sight ×2 | T | `modifyIntercept` and `blockerCombatRider {maneuver: 1}`, for `{all: ["aus", "cel"]}` | Spirit's Touch (`cards.ts:10205`) |
| The Path of the Feral Heart | G | One more row in the Path list: `pro`, "Gangrel antitribu" | The four Path masters (`cards.ts:2390`) |

**Engine work:** none. **Risk:** low. **Bots:** nothing new.

**Tests that matter:**

- Shakar goes on any Methuselah's Black Hand vampire. Its rush isn't offered on a vampire of the same or a higher capacity, a Black Hand vampire, or an ally, or to a bearer that is no longer Black Hand [LSJ 20080604].
- The Path cuts [pro] cards for every Methuselah's Gangrel antitribu, and never for a plain Gangrel. An ally that burns it takes no damage.
- Quicken Sight's maneuver appears only if this vampire blocks. A vampire without [cel] can't play it.
- No vampire gets a second Shadow of the Beast or Shakar.

### Wave I3: rushes, bars, and the range (4)

| Card | Deck | Needs |
| --- | --- | --- |
| Beast | N | Data: `rushCrypt` with `othersOnly`, `strength: 1`, `cannotBeEquipped {retainers: true}`. New: a bar on action cards. |
| Enkidu | G | Data: `rushCrypt` on any minion, `strength: 2`, `cannotBeEquipped {}`. New: the marked rush (§0.2) and an unlock at the end of the turn. |
| Cailean | N | New: set the range each round, for free |
| Michael diCarlo | G | New: the same clause, for round 1 of his own rush, long only. Open Banu Haqim 4. |

**Engine work:**

1. **"Cannot play action cards."** `cannotPlayCardTypes` is read in two places: the enumerator for allies, retainers, and equipment (`compile.ts:13572`) and the fetch check (`compile.ts:1806`). Plain and political action cards never ask it. Add one check in the engine's hand enumerator (`engine.ts:16219`), on the minion that each option names, for any card with `isActionCard`. The loop for stored cards below it needs the same check.
2. **"Cannot have or use equipment" on a vampire.** `cannotBeEquipped` (`derived.ts:2260`) works for a crypt entry, with two gaps to close:
   - A strike that steals equipment never asks it (`engine.ts:8124`), and neither Beast nor Enkidu can make that strike [LSJ 20010210]. Refuse it where it's offered (`compile.ts:7524`).
   - It bars every equipment card, but an equipment that is a location in play is allowed, by a route such as Vast Wealth [LSJ 20050315].
3. **Enkidu's unlock.** `unlockAfterAction` (`compile.ts:18666`) already filters by `actionCardTypes`. Add `at: "endOfTurn"`, which calls `oweUnlockAtEndOfTurn` (`engine.ts:12918`).
4. **The marked rush.** Put hand play's `rushGrant` in one shared constant, and add it for any built vampire with the tag. Enkidu's own rush is `spec.rush`, a separate field, so the two don't compete. **Not verified:** that both are offered from one entry. Bundle J has more Red List vampires.
5. **Setting the range.** `setCombatRange` (`engine.ts:9117`) sets it, marks the round, and skips Determine Range. Omael Kuman's version (`compile.ts:22328`) is for a retainer's employer, costs 1 blood, and works in round 1 only. Add a crypt clause with `blood`, `rounds`, `ranges`, and `ownRushOnly` (from `cf.rushBy`), and share the enumerator.

**Risk:** medium, for the hand gate. **Files:** `engine.ts`, `derived.ts`, `state.ts`, `spec.ts`, `compile.ts`, `handplay.ts`. **Bots:** a score for the two ranges: long with a ranged strike or against a stronger hand, and close otherwise.

**Tests that matter:**

- Beast is offered no action card of any type. He still bleeds, hunts, rushes, and plays combat cards and reactions. Another minion can play the same card.
- Beast's rush excludes your own minions. Enkidu's includes them, undirected.
- Enkidu unlocks as the turn ends, not as the action ends, and only if it succeeded. The marked rush isn't offered until he's marked.
- Cailean can choose again in round 2. After he does, there's no maneuver, other "before range" cards can still be played, and a second Cailean can't reset it [RTR 19970630].
- Michael: not if his rush was blocked, not when he blocks, and not in round 2.

### Wave I4: bleeds and intercept (5)

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Donatien | T | `flatCrypt`'s bleed, and `bleedGrant` with a choice of target | Codex of the Edenic Groundskeepers |
| Greta Kircher | T | A new "burn 1 blood to reduce a bleed" clause | Dummy Corporation (`cards.ts:33299`, bespoke) |
| Matteus | T | `interceptForBlood` with a filter and no limit, and a paid way to meet a title | Ilyana (`compile.ts:21027`), `meetsTitleAsThough` (`derived.ts:919`) |
| Teresita | N | A `sect` term on `ConditionalStatic.actingMinion` (`state.ts:959`) | Bret Stryker's `titled` term |
| Yong-Sun ADV | N | A bleed counted from the target's ash heap, and `merged: {}` | None |

**Engine work:**

1. **Donatien.** `permanentBleedGrant` (`compile.ts:12298`) bleeds only the prey. Add a target filter, with one option for each other Methuselah who qualifies. As an unsuccessful bleed ends, record the turn on its seat. Compare it with `lastTurnEnded`, as `committedDiablerieSinceLastTurn` does (`derived.ts:401`). `ActionResolved.success` isn't enough, because a bleed for 0 succeeds as an action but isn't a successful bleed (p. 20).
2. **Greta.** Offer the clause in `action.effects` during a bleed that targets her controller, by an ally or a vampire younger than she is, once each action, while she's ready.
3. **Matteus's title.** If his own title doesn't meet the card, and the card lists archbishop or cardinal, offer the play for 1 more blood. He's a priscus, so cards that also list "priscus", such as War Party, cost him nothing extra.
4. **Matteus's intercept.** Filter by the acting vampire's title and a political action, and drop the once-per-action latch [ANK 20180307-2].
5. **Teresita** reads the actor's sect each time, so a change during the action counts [ANK 20190416].
6. **Yong-Sun.** Add the term in `bleedOf` (`derived.ts:625`), which already takes the target. A redirected bleed counts the new target's ash heap.

**Risk:** medium for Donatien and Matteus. **Files:** `engine.ts`, `derived.ts`, `state.ts`, `spec.ts`, `compile.ts`. **Bots:** `interceptForBlood` has a score (`heuristic.ts:1005`). Greta's clause and Donatien's choice of target need one.

**Tests that matter:**

- Donatien: a blocked bleed counts, and so does one reduced to 0. A successful bleed, a blocked hunt, and a bleed before your last turn don't. Never himself. The action is his one bleed of the turn.
- Greta: not against a vampire of the same or a higher capacity, not in torpor, not twice, and not when someone else is bled.
- Matteus: twice in one action if needed, and nothing against a bishop or a bleed. With 0 blood, he isn't offered Deploy the Hand.
- Yong-Sun: library cards in the ash heap don't count.

### Wave I5: votes (6)

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Quentin | V | Kateline's ability, with the acting vampire as a target too | Kateline Nadasdy (`cards.ts:34317`, bespoke) |
| Demonstration | V | Lock to cancel any vampire's votes, in political actions only | Saulot's Guiding Wisdom (`cards.ts:31979`, bespoke) |
| Kindred Manipulation | V | Change one younger vampire's votes | Kindred Coercion (`cards.ts:34140`) |
| Vincent Day | V | +1 to the Edge's vote | `edgeVoteBonus` (`derived.ts:4063`) |
| City Gangrel Connections | G | One vote for its controller | Vox Senis's `votePerSeat` (`derived.ts:4085`) |
| Confusion of the Eye ×3 | G | [obf] `modifyBleed` −1 with `actingIf: {allyOrYounger: true}`, which is data. [OBF] is below. | Irregular Protocol (`cards.ts:2075`), Under the Skin (`cards.ts:2127`) |

**Engine work:**

1. **Quentin and Demonstration.** Turn Kateline's bespoke handler into a `permanent` clause with a price (blood or lock) and a target filter. Keep her option ids, because saved games hold them.
2. **Kindred Manipulation.** `changeInstead` also offers "abstain", which this card doesn't, so it needs its own effect that asks only for or against. Reuse `changeVotes` (`engine.ts:11335`). It can target a vampire that hasn't voted, and then only limits the choice [RTR 19991001]. `changeVotes` does nothing for a vampire that a card made abstain, so don't offer that one.
3. **Vincent.** Add a static that the Edge line reads from the seat's minions, in torpor too [LSJ 20011022].
4. **City Gangrel Connections.** Add a static like `votePerSeat`, for the card's controller and only when `rf.variant` is `"political"`. It needs no vampire.
5. **Confusion [OBF].** Use `forceAbstain` with `callingMinionOnly`, `beforeVotesCast`, and `notWhenAutoPassing`. The caller must be a target even with no votes yet, because a card can give it some later. If the calling card requires a title, also set `forcedFail` (`engine.ts:11436`). No handler query says that a card requires a title, so add one beside `requiresSects` (`compile.ts:15814`).

**Risk:** medium. Run `simulate:politics` and `bench`. **Files:** `derived.ts`, `state.ts`, `handlers.ts`, `spec.ts`, `compile.ts`. **Bots:** give the new `act` names the scores that abstaining and turned votes have (near `heuristic.ts:1022`).

**Tests that matter:**

- Only Kindred Manipulation works in a blood hunt. None works in a referendum that passes automatically [PIB 20150105].
- Quentin acts once in each political action, even if he unlocks, and not with 0 blood.
- Vincent's 2 votes go one way. Another Methuselah's Edge gives them nothing extra.
- After Confusion [OBF], the caller's controller still has the calling card's vote and the Edge. Parity Shift fails. A political action that asks for no title doesn't. It can't be played after a vote is cast.

### Wave I6: blood, pool, and unlocking (6)

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Kyle Strathcona | V | Move 1 blood from him in your unlock phase | Ramona's `unlockBloodFrom` (`compile.ts:25104`), reversed |
| Ventrue Investment | V | `bloodStore` with a new `start: {perClan}`, `burnWhenEmpty`, and a `cardToPool` offer with `usesMasterAction` | Slave Auction's `perMethuselah` (`compile.ts:11363`) |
| Venere Carboni | T | In torpor in your unlock phase, burn 1 blood to be ready | Warsaw Station's `LeftTorpor` (`cards.ts:30686`) |
| Patronage | T | `actionUnlockMinion` with a new scope (one clan, younger), `unlockActor`, and a new limit | `cards.ts:14413` |
| Zillah's Tears ×2 | T | Blooding's shape without the tag, and a new "burn this card to unlock" | Underbridge Stray's `burnToUnlock` (`compile.ts:22995`) |
| Bay and Howl | G | A new one-shot master effect | Grooming the Protégé (`compile.ts:11690`) |

**Engine work:**

1. **Patronage's limit.** `oncePerTurnByName` is read only by the master compiler (`compile.ts:10928`, `11291`), and it bars the whole table. Patronage says "**You** may play only one". Add a limit for each Methuselah, asked of the log in the engine's hand enumerator, beside `oncePerGameName`. The target can be anyone's locked, younger Toreador antitribu, and the action is directed if it's another Methuselah's (p. 25).
2. **Zillah's Tears.** Record the turn that the card arrived. Offer the burn in the windows of `noTimingWindow` (`derived.ts:2104`) once that turn is over. The bearer must still be Sabbat ("This Sabbat vampire").
3. **Ventrue Investment** burns on arrival if you control no Ventrue antitribu, as Ravnos Carnival does (`cards.ts:35530`). Give it the investment tag.
4. **Venere** leaves torpor without an action, so nobody can block it and no action tax applies.
5. **Bay and Howl.** Each ready donor with blood gives exactly 1. There's no "younger" rule, and the only choice is who receives it.

**Risk:** low, except for the limit in the hand enumerator. **Files:** `engine.ts`, `handlers.ts`, `spec.ts`, `compile.ts`. **Bots:** a score for each unlock (Zillah's Tears as a blocker too), for Kyle, and for Venere, which is nearly always right.

**Tests that matter:**

- Kyle can't feed himself, a full vampire, an uncontrolled vampire, or one that isn't Sabbat.
- Three Ventrue antitribu give 3 blood, each move spends a master phase action, and the last one burns the card. A plain Ventrue doesn't count.
- You can't play a second Patronage this turn. Another Methuselah can on their turn.
- Zillah's Tears can't be burned on the turn that it's played. In the next Methuselah's turn, it unlocks the vampire in time to block.
- Bay and Howl takes nothing from a vampire in torpor.

### Wave I7: hidden cards and Marijava (4)

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Kendrick | N | Look at a random card of the prey's hand in the master phase, and discard a political action | Gerard Rafin's `unlockPeekPreyHand` (`compile.ts:25121`) |
| Steam Tunnels | N | Lock in the master phase to look at the top 3 cards of the prey's library | `lookAtTargetLibrary` (`compile.ts:10129`) |
| Courier | N | Data: `intercept: -1` with `actingMinion: {kind: "vampire"}`. New: a look after your bleeds. | Hand play's `addBledLook` (`handplay.ts:3001`) |
| Marijava Thuggee ×2 | N | Data: `playsAsVampire` for basic [obf], `requiresAttachedTag: ["blackHand"]`. New: a granted action and a count in the unlock phase. | Circumspect Revelation (`cards.ts:23493`) |

**Engine work:**

1. **Private looks.** All three reveal cards to one seat (`CardsRevealed`), then ask only that seat a question. The question's frame carries the pile and the count, never names, as `LIBRARY_LOOK` does (`compile.ts:8092`). Make that helper usable by a card in play.
2. **Kendrick.** Add the master-phase window and `discardIf` to the peek. Pick the card as the option is taken, never as it's offered. The discard isn't optional, and the prey draws to replace it.
3. **Courier.** Use `onBleedSuccess`, which every entry gets (`engine.ts:14032`). He can look while locked, once for each bleed, and must be unlocked to lock for the discard [LSJ 20001102]. Each Courier in turn sees the new top card. He can do it on the turn that he arrives [ANK 20180517].
4. **Marijava.** Add a `grantedAction` arm that calls `applyDamageOutsideCombat` (`handlers.ts:870`) with him as the source. No built card prevents damage outside combat, so there's no window to open. In your unlock phase, if thuggees outnumber your Black Hand vampires, lock them all, after the normal unlock. Tag him `ghoul`: a ghoul isn't mortal [ANK 20200203-2].

**Risk:** medium, for information leaks. **Files:** `handlers.ts`, `spec.ts`, `compile.ts`, and the redaction tests. **Bots:** when to lock Courier. A bot knows only what the look showed it.

**Tests that matter:**

- No other seat sees a name in an event, an option label, or a frame. Extend `information-boundary.test.ts`.
- Kendrick does nothing in torpor. An empty hand or library offers nothing.
- With two Couriers, the second sees the next card after the first one's discard.
- Two thuggees and one Black Hand vampire: both lock. Two and two: neither does. A vampire that isn't Black Hand can't recruit one.

### Wave I8: the rest of deck V (5). **Deck V is done.**

These five share no mechanic. They're one wave because they finish the deck.

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Out of Control | V | `burnRecentVampire` with a clan and without "recent", and `oncePerGameByName`, which works for masters | Toy Chest Test (`cards.ts:2487`) |
| March Halcyon | V | A static that's read on the victim | The `shielded` test (`engine.ts:3807`) |
| Antediluvian Awakening | V | A new choice in each Methuselah's unlock phase | Judgment: Camarilla Segregation (`cards.ts:20297`) |
| Thoughts Betrayed | V | [dom] `roundDamage` for one round. [DOM] a new bar on strike cards. | `restrictOpponent` (`engine.ts:12651`) |
| Dominique | V | A granted action and a counter on a location | Dr. Morrow's `addCounterToAlly` |

**Engine work:**

1. **March.** Read the static before the burn, beside `victimCapacity`, and add it to `shielded`. The hunt is then never called, and trophies still work.
2. **Antediluvian Awakening.** `unlockDrain` offers no choice, and Judgment's sacrifice is in the master phase. Here, one mandatory question covers both: burn 1 pool, or burn a vampire of capacity 4 or more, which also burns this card. With no such vampire, take the pool without asking. A vampire in torpor is controlled (p. 33), so it counts. Paying the last pool ousts.
3. **Thoughts Betrayed [dom].** `CombatRoundDamageRider` lasts for the whole combat, so add a last round. The rest is data: ranged, on the opponent, at strike resolution. A dodge doesn't stop it, and a "combat ends" strike does [RTR 19941109].
4. **Thoughts Betrayed [DOM].** Add `strikeCards` to `cf.restrict`, and refuse a play whose `isStrikeCard` is true (`compile.ts:15718`) in every combat window. That includes a strike card played for its maneuver. A weapon's strike is fine [ANK 20210928-2].
5. **Dominique.** A location can have `counters` of its own, so vandal counters need a separate tally on `PermanentInPlay`, a new event, and a mark in the UI. When the tally reaches the printed pool or blood cost, or 1 with no cost, burn the location. The tally stays if she leaves play or the location is stolen. Don't offer your own locations, because that's futile. No location in the pool costs X.

**Risk:** medium for Dominique and the strike-card bar. **Files:** `engine.ts`, `state.ts`, `wire.ts`, `spec.ts`, `compile.ts`, and the UI's card marks. **Bots:** a price for the Awakening question and one for the vandal action, near `burnPermanent`'s.

**Tests that matter:**

- Awakening: a Methuselah whose largest vampire has capacity 3 isn't asked. Burning a vampire burns the card and costs no pool.
- March as the victim: no referendum. March as the diablerist: a normal one.
- Thoughts Betrayed: damage in round 1 at long range, and none in round 2. The bar lasts for the combat.
- Out of Control: any Methuselah's vampire, in torpor too. Not at capacity 6, and not a plain Brujah. A second copy is refused to everyone for the rest of the game.
- Dominique: a location that costs 2 takes two successful actions. A Powerbase's own counters don't count and don't change.

### Wave I9: Poker, Brick Laying, and Deploy the Hand (3). **Decks N and T are done.**

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Poker ×2 | T | Data: a melee weapon with `handBonus: 1`. New: aggravated against one clan, and the burn. | Baseball Bat (`cards.ts:22403`) |
| Brick Laying | N | A new action with two kinds of target | `actionLockMinion` |
| Deploy the Hand | T | A referendum that gives counters to Methuselahs | Year of Fortune's terms (`cards.ts:20423`), hand play's seat counters (`state.ts:2680`) |

**Engine work:**

1. **Poker's aggravated damage.** `allDamageAggravatedVsClan` (`engine.ts:7798`) is on the striker and covers any strike. Put the clan on the weapon, and ask only for its own strike.
2. **Poker's burn. This is the wave's risk.** On each pending damage item, note whether every prevention so far came from a card that requires [for]. `preventDamage` has the play. Six places in `engine.ts` lower a pending amount, and each one that isn't a Fortitude card must clear the note. If the strike did damage and all of it was prevented that way, burn Poker after strike resolution.
3. **Brick Laying.** The target is a haven on an ally or younger vampire, or an ally or younger vampire to lock. The pool has Body Bag, Secure Haven, and Zaire River Ferry, all tagged `haven`. At [POT], use `applyDamageOutsideCombat` for 1 damage on that minion, and credit an ally that it burns to the action [ANK 20220507].
4. **Deploy the Hand.** The terms are one or more Methuselahs with no target counter, you included. With none, it can't be called [LSJ 20100129]. The card is in the ash heap when the counter works, so `onAnyUnlock` never reaches it. Hand play's `seatCounterOptions` (`handlers.ts:2331`) is found by the counter's card name, but it's an offer. This is mandatory, so raise a choice in that Methuselah's unlock phase: which ready minion takes 2 unpreventable damage. Hand Intervention has the Edge burn (`chosenSeatBurnsForEdge`).

**Risk:** high for Poker, and medium for the rest. **Files:** `engine.ts`, `state.ts`, `handlers.ts`, `spec.ts`, `compile.ts`. **Bots:** which minion takes the damage, when the Edge is worth burning, and a price for Brick Laying.

**Tests that matter:**

- Poker burns if Fortitude prevents all of it. It stays after partial prevention, a mix of Fortitude and something else, or a dodge. Its strike on a Kiasyd is aggravated, and the bearer's hand strike isn't.
- Brick Laying can't reach an older vampire's haven.
- Deploy the Hand: a Methuselah with no ready minion keeps the counter and chooses nobody. A priscus can't call it, and Matteus can for 1 blood. A second copy can't choose a Methuselah who has a counter.

### Wave I10: combat cards for deck G (5)

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Shadow Feint ×2 | G | A new effect for first strike, and `strikesUndodgeableRound` in a new `beforeRange` window | `grantFirstStrike` (`engine.ts:12690`), Sanguinary Wind |
| Quick Meld | G | `maneuver`, and a paid maneuver for this round only | Improvised Tactics (`engine.ts:12889`) |
| Harry Reese | G | +1 damage from his strikes on a non-mortal ally | None |
| Black Spiral Buddy | G | Data: `aggravatedHandStrikes`. New: a mandatory additional strike. Bespoke: 1 life in the unlock phase. | Succubus (`cards.ts:4953`), Double Deuce (`cards.ts:30692`) |
| Talons of the Dead | G | Data: `attach` to your own Gangrel antitribu, `aggravatedHandStrikes`, `directedActionBloodTax`. New: `masterPhaseBurn` for one Methuselah. | Kaymakli Barrier (`cards.ts:16764`) |

**Engine work:**

1. **Shadow Feint.** `hasFirstStrike` (`engine.ts:7690`) reads the round's flag for every strike in the round, which is what the card says. Only hand play sets the flag today. The other minion can still dodge, with no effect [LSJ 20030902-2], and `strikeDodged` works that way.
2. **Quick Meld [PRO].** `sellManeuverEachRound` sells one in every round. Add a round to `paidManeuver`, so that this one ends with the round.
3. **Harry.** Add the bonus where the engine works out strike damage (`engine.ts:7785`), for hand and weapon strikes that deal more than 0. Ask `minionHasTag(target, "mortal")`. The compiler adds an ally's printed sub-type to its tags (`compile.ts:13824`).
4. **Black Spiral Buddy.** The strike is mandatory [PIB 20121028], so grant it without asking (`grantAdditionalStrikeTo`), and latch it for the combat.
5. **Talons' burn.** `masterPhaseBurn` is offered to every Methuselah (`compile.ts:18131`). Limit it to the bearer's controller, because the card says "this vampire's controller" and not "you".
6. **Talons' surcharge.** Nothing checks it before the action. Fix the Kaymakli Barrier bug here (§7 defect 1).

**Risk:** medium. **Files:** `engine.ts`, `state.ts`, `spec.ts`, `compile.ts`. **Bots:** the surcharge in the price of a directed action. A bot shouldn't burn its own Talons without a reason.

**Tests that matter:**

- Shadow Feint covers the normal and additional strikes this round, and nothing next round. Two first strikes land together.
- Quick Meld sells one maneuver this round for 1 blood, and none at [pro].
- Harry gets +1 against a wraith, and nothing against a mortal, a vampire, or with a strike that deals no damage.
- The Buddy strikes twice in one round and once in the next. He gains no life at 3.
- With 1 blood, a Talons bearer can take a directed action that costs nothing, and not one that costs 1. With 0 blood, they can take none. Undirected actions cost nothing extra.

### Wave I11: Hartmut, Phillipe, and Inquisition (3). **Deck G is done.**

| Card | Deck | Needs | Sibling |
| --- | --- | --- | --- |
| Hartmut Stover | G | A new `postTally` arm, and the Edge for 1 pool in the discard phase | `burnPoolVotedAgainst` (`engine.ts:5003`), Emily Carson's `unlockForEdge` (`cards.ts:24631`) |
| Phillipe Rigaud | G | Data: the `blackHand` tag and `cannotBlockUndirected`. New: a mandatory diablerie. | Elen Kamjian's `mustBleed` (`engine.ts:15729`) |
| Inquisition | G | An action on one or more bishops | Bloodlust's `chooseMinions` (`cards.ts:17522`), Excommunication's `TitleLost` (`compile.ts:15267`) |

**Engine work:**

1. **Hartmut's price** comes after the tally, whether the referendum passes or not. Each vampire with a vote or ballot against burns 1 blood, once, and a vampire with none burns nothing. It isn't a toll to cast, so it must never bar a vote, unlike `voteTollAgainst`.
2. **Phillipe.** Build it beside `mustBleed`, below the mandatory hunt. While he can take a diablerie on an older vampire, that's his only action, even after an earlier one this turn [ANK 20211010]. If he can't, he's free to act, and not stuck [LSJ 20050514]. Your other minions wait, as they do for a mandatory hunt (p. 21). Ask the real option list, never a copy of its rules.
3. **Inquisition.** The engine already has actions with several targets (`targetMinions`, `targetSeats`). Each chosen bishop loses the title and takes 2 unpreventable damage. Choose bishops one at a time, as Bloodlust does, because the number of sets grows fast. Check each one again at resolution. **Not verified:** a bishop whose title is contested.

**Risk:** high for Phillipe, because a wrong gate leaves a player with no legal move. **Files:** `engine.ts`, `state.ts`, `spec.ts`, `compile.ts`. **Bots:** the Edge against 1 pool, and Inquisition by the titles that it removes.

**Tests that matter:**

- Hartmut: your own vampire pays too. The votes still count. The Edge gives 1 pool in your discard phase only.
- Phillipe: a vampire behind Secure Haven doesn't compel him, and he compels nobody while he's locked. After he unlocks, he owes it again.
- Inquisition: not an archbishop. Your own bishop, yes. Two controllers can each try to block, clockwise.

## 2. Order

| After | V | N | T | G |
| --- | ---: | ---: | ---: | ---: |
| Now | 80% | 78% | 78% | 72% |
| I1 | 88% | 85% | 87% | 80% |
| I2 | 88% | 89% | 89% | 82% |
| I3 | 88% | 91% | 89% | 84% |
| I4 | 88% | 93% | 92% | 84% |
| I5 | 92% | 93% | 92% | 89% |
| I6 | 94% | 93% | 97% | 90% |
| I7 | 94% | 99% | 97% | 90% |
| I8 | **100%** | 99% | 97% | 90% |
| I9 | 100% | **100%** | **100%** | 90% |
| I10 | 100% | 100% | 100% | 97% |
| I11 | 100% | 100% | 100% | **100%** |

I1 comes first, and I4 comes before I9, whose tests use Matteus. The other waves can move. If deck V should finish sooner, I8 can follow I6.

## 3. Engine work, in order of risk

1. **Phillipe's mandatory diablerie (I11).** A wrong gate stops the game.
2. **Poker's burn (I9).** Every prevention route has to say what it came from.
3. **Private looks (I7).** A leak breaks the information boundary.
4. **The hand enumerator, for Beast and Patronage (I3, I6).** A wrong line hides cards from everyone.
5. **Vandal counters (I8).** New state, a new event, and a UI mark.
6. **The strike-card bar (I8) and the surcharge check (I10).**
7. **Donatien's record of failed bleeds (I4).**

Everything else is a new field on an existing shape. A new event type goes in `src/engine/wire.ts`. A new `permanent` clause in `addLocationAbilities` is added twice, in the list of clauses and in the guard below it (`compile.ts:24243`). A clause that's missing from the guard does nothing, with no error.

## 4. What this bundle doesn't do

- It doesn't build the other ability vampires of the opened groups, or open any more groups of these clans.
- It doesn't build the base Yong-Sun, Dominique ADV, or Dylan ADV.
- It doesn't fix the hand-size gap (Christanius).

## 5. Open questions and the answers in use

1. **Open these groups, with 19 vampires from outside the decks?** RECOMMENDED: yes, as in every earlier bundle. Clans open only with the owner's approval, so confirm that the bundle's approval covers the five entries in §0.1.
2. **Kyle: "any other controlled Sabbat vampire." Whose?** The card doesn't say "you control", and Ramona's does. Against: few players would feed a rival. RECOMMENDED: any Methuselah's, ready or in torpor. "Controlled" rules out the uncontrolled region.
3. **Are political actions "action cards"?** This decides Beast ("cannot play action cards") and Matteus ("play an action card that requires an archbishop or cardinal"). For: the glossary's action card is one "that a minion can play to perform a special action" (p. 41), and the rulebook calls allies, retainers, and equipment action cards (pp. 21–22). Against: political action cards have their own heading in the list of minion cards. RECOMMENDED: yes, for both.
4. **Donatien: what is "an unsuccessful bleeding action"?** RECOMMENDED: a bleed that was blocked or that ended with no successful bleed, so a bleed for 0 counts (p. 20). A canceled action card doesn't count, because the minion doesn't lock and can play it again (p. 15). That last part is my reading.
5. **Confusion of the Eye: "If the referendum requires a titled vampire."** Does "requires a prince or justicar" count? For: only a titled vampire can call it. Against: some cards print the word "titled", and the engine keeps the two apart. RECOMMENDED: yes, both kinds.
6. **Brick Laying: "Burn a haven on an ally or younger vampire." Can it burn Secure Haven?** Secure Haven protects its vampire from other Methuselahs' actions, but not the cards on the vampire [TOM 19951208-1]. RECOMMENDED: at [pot], yes, because the target is the haven. At [POT], no, because "that minion" takes the damage and so is a target too.
7. **Inquisition: "The controllers of the chosen bishops may attempt to block in addition to the normally eligible blockers." Who else is there?** For nobody: a directed action is blocked by the Methuselahs that it's directed at (p. 25), and those are the controllers. Against: "in addition" then adds nothing, so it could mean your prey and predator too. RECOMMENDED: only the controllers. If every chosen bishop is yours, the action is undirected. This is the answer that I'm least sure of.
8. **Phillipe: "any older vampires in torpor that Phillipe may diablerize." Do your own count?** RECOMMENDED: yes. The rules let you diablerize your own (p. 23), and the card doesn't exclude them.
9. **Black Spiral Buddy: "Once each combat … gets an additional strike." In which round?** RECOMMENDED: the first round in which he can use it. The strike is mandatory, so he can't save it.
10. **Deploy the Hand: "A Methuselah may burn the Edge to burn his or her target counter." When?** RECOMMENDED: in the windows that Hand Intervention's Edge burn uses, and also in their own unlock phase before they choose a minion.

## 6. Playstyles and play-style lines

Add each to `config/deck-playstyles.json` and to `PRECON_STYLE` in `src/ui/deckimport.ts`, in the wave that finishes the deck.

| Deck | Key | Style | Why |
| --- | --- | --- | --- |
| V | `Sabbat War\|Ventrue antitribu` | politician | 15 political actions, 2 Bribes, and Dominate behind them |
| N | `Black Hand\|Nosferatu antitribu` | bruiser | 25 combat cards and 5 Ambush |
| T | `Black Hand\|Toreador antitribu` | politician | 8 of 12 vampires are titled, with 13 political actions and 3 Bewitching Oration |
| G | `Kindred Most Wanted\|Gangrel antitribu` | bruiser | 36 combat cards, 4 Bum's Rush, and 3 Ambush |

- **V:** "Sabbat votes. Bribes helps Conservative Agitation and Consanguineous Boon pass, and Dominate turns bleeds away."
- **N:** "Sabbat ambushers. Ambush picks the fight, thrown gates and sewer lids win it from range, and Guard Dogs block."
- **T:** "Titles and blades. Templar and Bewitching Oration win the votes, and Blur with a Meat Cleaver wins the fights."
- **G:** "Claws and speed. Bum's Rush and Ambush start fights, Claws of the Dead finish them, and Superior Mettle takes the hits."

**Name clashes:** none with a V5 deck, whose names are "Ventrue", "Nosferatu", "Toreador", and "Gangrel". `PRECON_STYLE` and the styles file have no entry with these four names. The bare name is enough in `PRECON_STYLE`.

## 7. Existing defects found while planning

All are from reading the code. None was confirmed by running it.

1. **The directed surcharge isn't checked before the action.** This is the known Kaymakli Barrier bug, but wider than `docs/status/cards.md` says. `affordsActionToll` (`engine.ts:15990`) asks only about Enrage's toll, and `chargeActionTolls` takes what blood there is. So a vampire with 0 blood takes any free directed action without paying. **Fix in I10.**
2. **`oncePerTurnByName` does nothing on an action card.** Its one user is a master, so no built card is wrong. **I6 adds the limit that Patronage needs.**
3. **`cannotPlayCardTypes` doesn't stop plain or political action cards.** Its one user names only allies and retainers. **Fix in I3.**
4. **A strike can steal equipment for a minion that can't have any** (`engine.ts:8124`). **Fix in I3.** `cannotBeEquipped` also misses the base half of a merged vampire, because it compares one card id. No built vampire is affected.
5. **A granted bleed doesn't ask whether the action can be repeated.** `permanentBleedGrant` checks `bledThisTurn` but not `canRepeatAction`, and the basic bleed checks both (`engine.ts:15738`). After Delaying Tactics, the grant can still be offered. **Fix in I4**, which changes that function.
6. **`preventDamageAbility` can log more damage than there was** (`engine.ts:9775`), because it doesn't limit the event to the pending amount. Only the log is wrong. **Fix in I9.**

## 8. What was built

### Wave I1: the openings and data vampires, December 24, 2026

- **Built:** the ten vampires in §1, wave I1. The openings in §0.1 are done, except Banu Haqim 4.
- **Counts:** 37 free vampires, as listed in §0.1. Decks V, N, T, and G are at 88%, 85%, 87%, and 80%, as §2 predicted.
- **Engine:** none, apart from three names in `CLANS`.
- **Decision:** Jessica's `[MERGED]` line names no sect, so it sets only the title and the city.
- **Tests:** `tests/cards/sabbat-clans-data-wave.test.ts`.
- **Found, not fixed:** a political action card that a canceled referendum returns to hand (Delaying Tactics, Telepathic Vote Counting) stays in the ash heap too. The new fuzz decks deal it in, so fuzz seed 1 fails. The fix is for the `CardReturnedToHand` reducer in `engine.ts` to take the card out of the ash heap.

### Wave I2: data library cards, December 24, 2026

- **Built:** Shakar, Nosferatu Kingdom, Shadow of the Beast, Quicken Sight, and The Path of the Feral Heart.
- **Counts:** decks V, N, T, and G are at 88%, 89%, 89%, and 82%.
- **Engine, which §1 didn't plan:** `PlayCostMod.payerClan`. The four Paths already built cut the cost of cards that print the clan's icon, but their text cuts the cost for the clan's vampires. So they never cut one. All five now ask the clan of the vampire that pays, whoever controls it.
- **Fixed:** a referendum that burns a card already gone. Osric Vladislav burned Elysium: The Arboretum for stealth on the very action that called its referendum, and the game stopped (fuzz seed 4).
- **Tests:** `tests/cards/sabbat-clans-library-wave.test.ts`, with cases added to `legacy-cost-masters` and `malkavian-f8`.

### Wave I3: rushes, bars, and the range, December 24, 2026

- **Built:** Beast, Enkidu, Cailean, and Michael diCarlo, who opens Banu Haqim group 4. He's the only vampire that the opening admits.
- **Counts:** decks V, N, T, and G are at 88%, 91%, 89%, and 84%.
- **Action cards:** `cannotPlayActionCards` (Beast) and `cannotPlayCardTypes` are both read by `playBar`, for cards from hand and stored cards. The combat half of an Action/Combat card counts as a combat card, so Beast plays it [PIB 20150924-2].
- **"Cannot have equipment"** now has these answers:
  - An equipment that is a location in play is allowed [LSJ 20050315]. Enkidu can play one himself. Beast needs a route such as Vast Wealth, because equipping is an action card.
  - A strike that steals equipment isn't offered [LSJ 20010210], and it takes nothing if the bar arrives later. No built strike steals a retainer.
  - A combat card that becomes a weapon (Zip Gun, Molotov Cocktail) isn't offered either.
  - Luciano Carvalho and Malkavian Time Auction skip a minion that can't have the card.
  - Both cards of a merged vampire are read (p. 37).
- **Vast Wealth** takes the first equipment in the library. If it can't be placed, it's burned without cost [TOM 19950407]. Before, the search skipped to the next one.
- **Enkidu's unlock** needed no engine work: hand play's `unlockAfterSuccessfulPlay` already does it. The `at: "endOfTurn"` in §1 wasn't built.
- **Red List** works from the tag on a built vampire: the mark, the trophy in combat, and the trophy before the blood hunt. `RED_LIST_RUSH` (`compile.ts`) is the shared grant, which each Red List vampire's spec names beside the tag. Enkidu's own rush and the marked rush are both offered, and neither uses up the other.
- **The range:** `permanent.setRange` gives the rounds, the ranges, and whether it needs the vampire's own rush. Omael Kuman uses the same code. His employer must now be in the combat, which nothing checked before.
- **Bots:** long with a strike that reaches, or when their hands would lose to a minion without a gun. Otherwise close.
- **Tests:** `tests/cards/sabbat-clans-rush-wave.test.ts`, with cases added to `auctions`, `crypt-wave-5`, and `tests/ai/combat-range`.
- **Fuzz check fixed:** seed 5 reported a lost crypt card. The merge of Jeremy MacNeil cost his controller the last pool, and the check didn't know yet who controlled his second card.
- **Found, not fixed:** Vast Wealth leaves an equipment that its finder can't afford in the library, although paying isn't optional [RTR 19941109].

### Wave I4: bleeds, a title to pay for, and intercept, December 25, 2026

- **Built:** Donatien, Greta Kircher, Matteus, Teresita, and Yong-Sun ADV.
- **Counts:** decks V, N, T, and G are at 88%, 93%, 92%, and 84%, as §2 predicted.
- **Defect fixed (§7):** granted bleeds ask `canRepeatAction`. Only the Codex of the Edenic Groundskeepers and Donatien have one. The action was also recorded as "enterCombat", so a bar from it wouldn't have matched a bleed.
- **Donatien:** `SeatState.lastUnsuccessfulBleedTurn` is written as a bleed action ends for less than 1. An action that The Kiss of Ra ended counts. A canceled action card doesn't.
- **Matteus:** `titleSurcharge` answers both the requirement and the price. Investiture is the only card in the pool that charges it. The others list priscus too, or are reactions. He can buy intercept as often as he needs it, and never more than he needs (p. 26).
- **Yong-Sun:** library cards that became vampires don't count [LSJ 20020115].
- **Bots:** `declareBlock.interceptPrice` says what it costs a vampire to make up the intercept that it lacks. Without it, a bot never tried a block that Matteus or Ilyana could pay to win. Granted bleeds are priced as bleeds.
- **Tests:** `tests/cards/sabbat-clans-bleed-wave.test.ts`.
- **Found, not fixed:** a library card that became a vampire (The Embrace) is a crypt card to Redeem the Lost Soul and to a hand-played Possession when it's in an ash heap, against the same ruling.

### Wave I5: votes, December 25, 2026

- **Built:** Quentin, Vincent Day, Kindred Manipulation, Demonstration, City Gangrel Connections, and Confusion of the Eye.
- **Counts:** decks V, N, T, and G are at 92%, 93%, 92%, and 89%, as §2 predicted.
- **Different from §1:** Kindred Manipulation isn't usable in a blood hunt. A blood hunt isn't an action, so "action modifiers and reaction cards cannot be played" (p. 35).
- **`permanent.forcesAbstention`** is Kateline's ability, with a price of blood or a lock. She uses it now, with the same option ids.
- **Kindred Manipulation** has its own effect, `changeVotes`. The vampire and the direction are both chosen as it's played. Michael Luther uses the same test of whose votes can change.
- **Confusion [OBF]:** `ReferendumFrame.requiresTitledCaller` is set as a referendum opens. It covers a named title, "a titled vampire", and a referendum that only titled vampires can call on a card in play (The New Inquisition). The card can still fail such a referendum when its caller already abstains. Polling goes on.
- **Votes and ballots:** each card is tested with both.
- **Bots:** a new effect tag, `silence`. Before, a bot never played an abstention card (Pulling Strings) on a rival, because it looked like a gift. Now it prices the votes, and it counts on the calling vampire to vote for its own referendum.
- **Tests:** `tests/cards/sabbat-clans-votes-wave.test.ts`.

### Wave I6: blood, pool, and unlocking, December 25, 2026

- **Built:** Kyle Strathcona, Venere, Ventrue Investment, Bay and Howl, Patronage, and Zillah's Tears.
- **Counts:** decks V, N, T, and G are at 94%, 93%, 97%, and 90%, as §2 predicted.
- **Defect fixed (§7):** `oncePerTurnByName` is now `"table"` or `"seat"`, and the engine asks it of every card type, from hand and from storage. It reads the log, so `TurnFrame.oncePerTurnCards` is gone. Instability was its only user. A canceled Instability didn't count before, and now it does: a canceled card has still been played [ANK 20190104].
- **A canceled Patronage** uses the turn's one too, by the same ruling. `src/engine/CLAUDE.md` says that a canceled action card doesn't "use its limit". That's read as the limit on one minion repeating an action, not a limit that the card prints.
- **Kyle:** a vampire in torpor can receive, and he can give from torpor [LSJ 20011022].
- **Bay and Howl:** a full vampire isn't offered, and the card isn't offered with nobody to give.
- **Zillah's Tears:** burned in the windows of `noTimingWindow`. The bearer's controller is the one asked.
- **Bots:** a new effect tag, `unlocksActor`. Patronage comes before its actor's bleed, which is still there afterward. Without the tag, its 1 pool made a bot never play it.
- **Tests:** `tests/cards/sabbat-clans-blood-wave.test.ts`, which also has Instability's limit.
- **Found here, fixed in wave I8:** an investment was cashed once a phase at most, although "you may use a master phase action to…" allows it once for each action. The latch is `phaseUses` in the blood store, and the investments built earlier shared it.

### Wave I7: hidden cards and Marijava, December 25, 2026

- **Built:** Kendrick, Courier, Steam Tunnels, and Marijava Thuggee.
- **Counts:** decks V, N, T, and G are at 94%, 99%, 97%, and 90%, as §2 predicted. Deck N lacks only Brick Laying.
- **Kendrick:** Gerard Rafin's field is now `peekPreyHand`, with a phase and an optional `discards`. The option says the same thing whatever the hand holds. The discard is face up, and the prey draws.
- **Steam Tunnels** asks `LIBRARY_LOOK`, the question that Scrying of Secrets asks. A library of fewer than 3 cards shows what it has.
- **Courier** asks two questions. The first offers the look and says nothing about the card. The second names the card to his controller, in the option's `card` field alone. Each Courier looks after the one before him has finished, so he sees the next card.
- **Private looks:** no view, frame, event, command, narration, or multiplayer message names a card that was seen. The one exception is Kendrick's or Gerard's controller, whose own view shows the card in the prey's hand.
- **Marijava:** `damageVampire` is a new granted action. He can target only another Methuselah's vampire, as every built Ⓓ action does. The vampire must still be ready when the action resolves. In the count, a Black Hand vampire in torpor is still one that you control (p. 33).
- **Bots:** Courier is locked only for a reaction that the prey could play. Otherwise he keeps his own bleed. Marijava's damage comes before a bleed only when it sends a vampire to torpor.
- **Tests:** `tests/cards/sabbat-clans-looks-wave.test.ts`, with cases added to `tests/ai/information-boundary`.

### Wave I8: the rest of deck V, December 25, 2026

- **Built:** March Halcyon, Out of Control, Antediluvian Awakening, Thoughts Betrayed, and Dominique.
- **Counts:** decks V, N, T, and G are at 100%, 99%, 97%, and 90%, as §2 predicted. Deck V has its playstyle and its line (§6).
- **Defect fixed (wave I6's note):** a blood store's offer with `usesMasterAction` neither reads nor spends `phaseUses`, so it can be used once for each master phase action [LSJ 20020814]. The other offers keep the latch (p. 16). Bots buy blood on Powerbase: New York only when it's empty and the pool is spare, and then cash it.
- **Thoughts Betrayed [DOM] differs from §1:** the bar asks `setsStrike`, not `isStrikeCard`. The second one is also true for additional strikes and aims, which share the step and aren't strike cards. The bar goes by minion, so it covers a strike card played for its maneuver, one in storage, one played by hand, and an ally that plays as a vampire. Groundfighting can cancel it [LSJ 20050224-2]. Tranquility Shield can't, because it isn't a frenzy.
- **Hand play:** a hand-played line with an additional strike counted as one that sets the strike. It no longer does.
- **Thoughts Betrayed [dom]** lands at long range too. The card names a round, not a range.
- **Out of Control:** `burnRecentVampire` is now `burnVampire`, with an optional sect, clan, and `sinceLastTurn`.
- **Antediluvian Awakening** is `unlockDrainOrBurnVampire`. The question is mandatory, and its controller pays too.
- **Dominique:** `namedCounters` on `PermanentInPlay`, the event `PermanentCountersChanged`, and a badge under the card. A location on a minion counts, and another Methuselah's locations only.
- **Bots:** a new effect tag, `burnsVampire`, which is never worth playing on their own vampire. Toy Chest Test and Vulnerability needed it too. For Awakening, a bot gives up a vampire only when the pool would be its last.
- **Tests:** `tests/cards/sabbat-clans-ventrue-wave.test.ts`, with cases added to `narrate-complete`, `counters-on-cards`, `stacks`, and `newgame`.
- **Fuzz table:** none yet. `tests/CLAUDE.md` asks for one when the bundle completes its decks, which is wave I11.
- **Found, not fixed:** Open War's fund and Maabara's move back to the library neither need nor spend a master phase action, although both cards say "use a master phase action".
- **Found, not fixed:** Storage Annex takes a card from the hand as it enters play, and its player doesn't draw back up to their hand size (p. 7). It's in Sabbat War's Brujah antitribu deck, so a fuzz table with that deck fails until it's fixed.
- **Found, not fixed:** The Anarch Free Press, Kumpania, Gather, and Pit of Contemplation have the `location` tag, but their text doesn't call them locations. Dominique can target them, as every card that names a location already can.

### Wave I9: Poker, Brick Laying, and Deploy the Hand, December 25, 2026

- **Built:** the three cards. Decks V, N, T, and G are at 100%, 100%, 100%, and 90%, as §2 predicted. Decks N and T have their playstyles and lines (§6).
- **Defect fixed (§7):** `lowerDamage` in the engine is now the only place that lowers damage. It never logs more than there was. Of the nine cards that use `preventDamageAbility`, only Kevlar Vest and The Vozhd of Szczecin prevent more than 1, so only they could log too much.
- **Poker:** each way of preventing damage passes the Disciplines that its card required, credits and standing prevention included. The weapon burns after strike resolution, before any additional strike. A dodge isn't prevention.
- **Brick Laying** is a Ⓓ action, so it targets other Methuselahs' cards only. At [pot], a locked minion isn't offered, because nothing would happen. At [POT] it is, for the damage. A haven's minion is a target at [POT] too, so Secure Haven is safe there (§5).
- **Deploy the Hand:** the question comes when the Methuselah has nothing else left to do in their unlock phase. An option asks it sooner, because they choose the order (p. 17). With no ready minion, nothing is asked and the counter stays. The Edge burns the counter in their unlock phase and in Hand Intervention's windows.
- **Table:** a Methuselah's counters show as badges beside the Edge.
- **Bots:** they vote on Deploy the Hand by who gets counters, take the damage on the minion with the most blood to spare, and burn the Edge only for their own counter.
- **Tests:** `tests/cards/sabbat-clans-counters-wave.test.ts`, with a case added to `newgame`. `tests/ui/handprecons` now makes its half-built decks by giving three cards of decks N and T names that aren't in the pool.
- **Found, not fixed:** `noPreventBy` (Blood Fury) doesn't reach prevention that recurs each round, such as Tranquility Shield's.

### Wave I10: combat cards for deck G, December 25, 2026

- **Built:** Shadow Feint, Quick Meld, Harry Reese, Black Spiral Buddy, and Talons of the Dead.
- **Counts:** decks V, N, T, and G are at 100%, 100%, 100%, and 97%, as §2 predicted. Deck G lacks Hartmut Stover and Inquisition.
- **Defect fixed (§7):** each minion phase option that would announce a directed action now carries its `surcharge`. The toll gate, the button, and the bots all read it. The gate asks for the surcharge and the action's own blood cost together, for basic actions, granted actions, and action cards. To learn whether a card's action is directed, the engine asks the card itself on a copy that stops as the target is named, so there's no second list of targets.
- **Mandatory actions:** a vampire that must hunt and can't pay for a Ⓓ hunt still has its usual hunt. A vampire that must bleed and can't pay doesn't have to.
- **Quick Meld:** `paidManeuver` is now the list `paidManeuvers`, with an optional round on each. So Quick Meld and Improvised Tactics work side by side.
- **Harry:** the bonus is part of the strike's damage, so it applies before a cap on it and never to a strike for 0. The check found two wrong types: Survivalist is a mortal, and Amam the Devourer is a mummy. Both are corrected.
- **Black Spiral Buddy:** his additional strike is given after the first pair of strikes (p. 30), and nobody is asked. A round in which he can't use it doesn't spend it: his strike is barred, additional strikes are, or another limited source has given him one.
- **Talons of the Dead:** `masterPhaseBurn.by: "bearerController"`, so whoever controls the vampire burns it, even when another Methuselah played it.
- **Bots:** the surcharge counts as blood in every directed action's price, and more when it's the vampire's last. They never burn their own Talons.
- **Tests:** `tests/cards/sabbat-clans-claws-wave.test.ts`.

### Wave I11: Hartmut, Phillipe, and Inquisition, December 25, 2026

- **Built:** the three cards. Decks V, N, T, and G are all at 100%, as §2 predicted. Deck G has its playstyle and its line (§6).
- **Hartmut differs from §1:** he needs no `postTally` arm. The tally already charged voters for Cheval de Bataille, so `tallyTaxAgainst` now adds both. A vote's option says what it will cost, and the bots count it.
- **Phillipe:** `mandatoryDiableries` asks the option list's own question (`diablerizeOption`), and then the surcharge and the bar on slaves. If nothing is left, he's free.
  - Only an older victim meets the obligation, although the text says "a diablerie action". `owesDiablerie` is the one place that decides this.
  - An action card that diablerizes an older vampire (Cloak of Blood) meets it too.
  - It stands beside a mandatory bleed (Elen Kamjian), and doesn't count as a non-mandatory action.
- **Inquisition:** the player picks bishops one at a time, and then says that's all. The answer to §5 question 7 is in one function, `inquisitionBlockers` (`compile.ts`). A bishop's title isn't unique, so it can't be contested (p. 40). That settles §1's "Not verified".
- **Defects fixed:**
  - Diablerie never asked whether the diablerist can have the equipment. Beast and Enkidu took it, and a vampire could end up with two vehicles. It now asks `mayTakeEquipment`, as every other move does, and what's refused burns with the victim, as in [LSJ 19980831]. An equipment that's a location in play doesn't count as equipment there, so no diablerist takes it, as before.
  - Change of Target didn't stop a second basic diablerie in the same turn.
- **Bots:** Inquisition is worth the bishops of the bot's prey and predator, and more for one that the damage sends to torpor. A bot doesn't choose its own bishop or one across the table.
- **Tests:** `tests/cards/sabbat-clans-bishops-wave.test.ts`, with cases added to `diablerie` and `newgame`. `hand-play-tools` uses Framing an Ancient Grudge as its unbuilt title card now.
- **Fuzz table:** `SABBAT_CLANS`, with seeds 13, 15, 20, 40, and 47. Two changes to the harness came with it:
  - It deals an extra card to a Methuselah whose vampire starts ready with a hand size bonus (Christanius).
  - Its hand check allowed for the "while ready" gap. Since December 31, 2026, it allows only for Storage Annex (`docs/held-hand-size-design.md` §9).
- **Found, not fixed:**
  - A ready vampire with a hand size bonus burned, and its controller didn't discard down (Christanius, Carmelita Neillson). Fixed December 31, 2026 (`docs/engine-bugs-stage-1-design.md` §1), and seed 28 runs.
  - A slave with no ready member of its clan is still offered directed action cards. `announcesBarredDirected` stops at the card's as-played window, before the action is announced. This happens whatever the opponents hold.
  - AK-47's additional strike ignores the limit (p. 30). It's added after Blur's, and each strike with the gun gives another one, so a round can go on without end.
  - `TurnFrame.nonMandatoryActions` counts Elen Kamjian's mandatory bleed, and doesn't count action cards or granted actions. Uncontrolled Impulse reads it.
