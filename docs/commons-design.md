# Commons waves — the cards most unfinished decks share

> Design doc, 2026-11-25. **Owner answers recorded 2026-11-29 (§5.1).**
> Wave 123 is BUILT (0.11.84, §2.1).
> Source: `docs/precon-bundles-plan.md` §3. Card text and rulings are read
> from `data/vtes-raw.json`; deck membership is re-derived from the same
> loop as `scripts/card-status-by-set.cjs` (42 unfinished legacy decks
> after 0.11.74).

## 0. What changed since the plan

The plan listed ten cards. **Psyche! is already in the pool** (it is a V5
card; wave 120 built its superior `queueRematch`), so nine are left. All
nine are tranche T1 or T2: no clan opening, no new discipline.

| Card | Type | Discipline | Unfinished decks |
| --- | --- | --- | ---: |
| Trap | Combat | none | 5 |
| Mighty Grapple | Combat | Potence | 5 |
| Drawing Out the Beast | Combat | Animalism | 5 |
| Rötschreck | Master | none | 5 |
| Increased Strength | Combat | Potence | 4 |
| Superior Mettle | Combat | Fortitude | 4 |
| Wolf Companion | Retainer | Animalism | 4 |
| Amaranth | Combat | none | 4 |
| Secret Horde | Master | none | 4 |

**Inert check (§0 of the pool doc):** Increased Strength filters on
"strikes that require Potence". The pool has 16 supported cards that print
a Potence strike (Brute Force, Thrown Gate, Undead Strength and others), so
it is not inert. No other card filters on a clan, title, sect or
discipline the pool lacks.

## 1. The wave split

Grouped by mechanic, not by deck:

1. **Wave 123 — the press step:** Trap, Drawing Out the Beast, Mighty
   Grapple.
> **Renumbered 2026-12-01.** Secret Horde moved forward as wave 124
> (`docs/x-cost-investments-design.md`), so the damage wave is now **125**
> and the torpor wave **126**. §5 keeps the old numbers, because the owner's answers used them.

2. **Wave 125 — damage in and out:** Increased Strength, Superior Mettle,
   Wolf Companion.
3. **Wave 126 — going to torpor in combat:** Rötschreck, Amaranth, and
   **Undead Persistence** (not on the commons list, but it shares the
   "should go to torpor… instead" window with Amaranth and is in two
   unfinished decks).

**Secret Horde fits none of them** — it is the only investment master left
in any unfinished deck (§5, question 5).

## 2. Wave 123 — the press step

### Trap
> "Only usable before range is determined during the first round of
> combat. Put this card in play with 3 counters. Each time a card is played
> this combat, reset the number of counters on this card to 3. During the
> press step of each round this combat, this Trap automatically burns 1
> counter from itself to provide 1 press to continue combat (either
> combatant can press to end combat). Burn this card at the end of combat."

Rulings:
- A minion that cannot use presses can still play it; the Trap, not the
  minion, provides the press [LSJ 20040521].
- The provided press is applied **before** any other press, and another
  press to continue cannot be used while one stands [ANK 20200525-1].

**New:** a combat-scoped entry with counters that acts in the press step
on its own. Its press is a standing continue that either side may cancel
with a press to end (p. 32), so the existing press-to-end path does the
rest. At 0 counters it provides nothing but stays until combat ends.
"A card is played this combat" counts **any card played by the controller
of either combatant**, and nothing played by a seat outside the combat
(owner ruling, §5.1).

### Drawing Out the Beast
> "Only usable before range is determined on the first round. Frenzy.
> [ani] During this combat, opposing vampire gets +1 strength, but he or
> she cannot use maneuvers to maneuver to long range, cannot use presses to
> end combat and cannot use equipment. A vampire may play only one Drawing
> Out the Beast each combat. [ANI] As above, and the opposing vampire takes
> 1 unpreventable damage during the press step each round."

Rulings: the superior damage is environmental [RTR 19970630], and it does
not happen if combat ends early [LSJ 20010312].

**Exists:** `opposingStrength` (scope `combat`), the `frenzy` flag and
`frenzyShield` (Tranquility Shield cancels it), `combatLimit`.
**New:** three combat-long bars on the opposing side (no maneuver to long,
no press to end, no equipment), and a `roundDamage` timing of
`pressStep`. The "cannot use equipment" bar must reach the same strike
filter that `actorCombatRider.noEquipment` already feeds, rather than a
second copy of it. Gated on the opposing minion being a **vampire**,
because the card says "opposing vampire" (question 2).

### Mighty Grapple
> "Grapple. [pot] Press, only usable to continue combat. [POT] Strike:
> hand strike or use a melee weapon strike. This strike is at +1 damage,
> with an optional press only usable to continue combat."

Rulings: the press is usable this round only [TOM 19960521]; +1 on a
strike that deals no damage does nothing [RTR 19960221].

**Exists:** the `grapple` keyword, `press { continueOnly }`,
`strikeHandBonus { bonus: 1, orMeleeWeapon }`. **New, small:** the strike
rider's press has to be continue-only. Today `riders.press` is a plain
press credit.

### 2.1 As built (0.11.84)

- **Trap:** `trapPress` puts a seat permanent in play with 3 counters,
  records it in `CombatFrame.traps`, and queues a `burnCard` after-combat
  rider. `enterPressStep` runs as the press step begins: press-step damage
  first, then each Trap with a counter burns one, and the press stands
  (`willContinue`) before anyone is asked. A second Trap's press waits in
  `trapPressesQueued` and stands when the first is cancelled
  [ANK 20200525-1]. `noteCardPlayedInCombat` is called at both
  `CardPlayed` sites.
- **Directional bars:** `CombatRestrict` adds `noManeuverToClose`,
  `noManeuverToLong`, `noPressToContinue` and `noPressToEnd`. Every reader
  asks `maneuverBarred` or `pressBarred`: the press credits, the mandatory
  press, maneuver and press cards, and both weapon maneuver sites.
  `restrictOpponent` takes a direction (`"toClose"`, `"toLong"`,
  `"toContinue"`, `"toEnd"`) or `true`.
- **Terror Frenzy fixed:** it prints "cannot maneuver to close range, press
  to continue combat", and was built as full bars. It now uses
  `maneuver: "toClose", press: "toContinue"`. Its superior names "the opposing
  vampire", so since 0.13.73 it is `onlyVsVampire` too, as are Disarm and Taste
  of Vitae. The gate reads a burned foe's kind off `CombatFrame.kinds`.
- **Drawing Out the Beast:** `onlyVsVampire`; `opposingStrength` from a
  frenzy card goes through `addFrenzyStrengthTo`, and round damage from a
  frenzy card carries `fromFrenzy`, so Tranquility Shield takes back the
  strength, the bars and the press-step damage. Its "only one each combat"
  uses `combatLimit: "combat"`, which is per combat frame rather than per
  vampire, as every other `combatLimit` card is.
- **Mighty Grapple:** `riders.pressContinueOnly` feeds
  `pressesContinueOnlyRound`, which is cleared at the round boundary and
  spent before any other continue credit. Its `grapple` keyword makes it
  cancellable by Sword of the Archangel and Disengage.
- **Tests:** `tests/cards/commons-press.test.ts`, 17 cases.

## 3. Wave 125 — damage in and out

### Increased Strength
> "Only usable before range is determined. [pot] For the remainder of
> combat, all damaging strikes that require Potence made by this vampire
> inflict +1 damage. [POT] As above, but those strikes inflict +2 damage."

Ruling: the extra damage has the strike's own type [RTR 19970630].

**New:** a combat-long bonus on one side that applies only to a strike
whose **source card's mode required Potence**. The strike has to carry
which discipline its card used; a hand strike or a weapon strike does not
qualify unless a Potence card made it (Mighty Grapple superior does).
Two plays stack.

### Superior Mettle
> "[for] Prevent all damage from the opposing minion's strike. [FOR] As
> above, and each round of this combat, this vampire may burn 1 blood to
> prevent all damage from the opposing minion's initial strike for that
> round."

Rulings: not playable with no damage to prevent [LSJ 20001114]; the burn
is not reduced by cost reducers, and the card cannot be played if the
vampire cannot afford it [ANK 20210226].

**Exists:** `preventAll`. **New:** a per-round, buy-once offer against the
**initial** strike only (not additional strikes), refreshing each round —
the `preventEachRound` shape with a blood price and a strike filter.

### Wolf Companion
> "Animal with 2 life. [ani] When the minion with this retainer is in
> combat, the opposing minion takes 1 damage during strike resolution (if
> the range is close). [ANI] As above, but Wolf Companion has 3 life."

**Data only:** `combatRoundDamage { amount: 1, ranged: false }`, the
`animal` tag, and `retainerLife` 2 or 3 by mode — the Zombie and Vengeful
Spirit shape. Its rulings (environmental, retainer is the source, lands
through a dodge) are what that static already does; the wave's test
asserts each one rather than assuming it.

### 3.1 Design, checked against the tree (2026-12-01)

**Increased Strength (100971) — new: the strike records its discipline.**
A `Strike` today records `source` ("hand" / "card" / "weapon") and a name,
but not which discipline the card that made it used. So:

- `Strike.disciplines?: string[]` is stamped at the two places a CARD makes
  a strike (`engine.ts`, the `source: "card"` branch and the card-made
  weapon strike above it), from the played mode's discipline. A plain hand
  strike, a plain weapon strike and an in-play ability's strike carry none.
- `cf.disciplineStrikeBonus[side]: { discipline, amount }[]`, a combat-long
  list. Increased Strength appends `{ "pot", 1 }` or `{ "pot", 2 }`, so two
  plays stack.
- At the one place a strike becomes damage (beside the ammo and Target
  Head bonuses), each matching entry adds to `amount`. Because it rides on
  `amount`, it inherits the strike's aggravated flag, which is
  [RTR 19970630]. A steal-blood, dodge or combat-ends strike never reaches
  that line, so "damaging strikes" needs no extra gate.
- Spec: `{ kind: "disciplineStrikeBonus", discipline: "pot", amount }`,
  window `combat.beforeRange` ("only usable before range is determined").
  Added to `summary.ts` so the AI prices it as a combat card.

**Superior Mettle (101905) — new: a per-round buy against the initial
strike.**
- Basic and the superior's first clause are the existing `preventAll`.
- `PendingDamage.fromInitialStrike` is stamped at the push chokepoint
  from `cf.strikeRound === "normal"`, beside `fromGun` and
  `fromHandStrike`. A fact about an item belongs on the item.
- The superior installs `cf.mettleBuy[side] = true` for the combat. In the
  damage-resolution window, while a pending item on that vampire has
  `fromInitialStrike` and a source that is the opposing minion, and this
  round's buy is unused, the vampire is offered
  `ability:Superior Mettle:<card>:burn` for 1 blood. Taking it prevents
  all of that strike's damage and marks the round used. The mark lives in
  `cf.usedThisRound`, the latch the round-reset already clears.
- The superior is not offered when the vampire has no blood beyond the
  card's own cost [ANK 20210226]. The 1 blood is not a card cost, so cost
  reducers never touch it.
- Neither mode is offered with nothing to prevent [LSJ 20001114]; this is
  the window's existing rule.

**Wolf Companion (102191) — data only, as above.** The test asserts the
five rulings: the retainer is the damage source (retainer immunity stops
it), it lands through a dodge, a "strike: combat ends" stops it, the
recruiting level fixes its life, and it gains no additional strikes from
its bearer.

**Tests:** one file, `tests/cards/damage-in-and-out.test.ts`. The negative
space: Increased Strength adds nothing to a hand strike, a non-Potence
card strike or a plain weapon strike; Superior Mettle's burn is not
offered against an additional strike, twice in one round, or with 0
blood.

### 3.3 As built (0.11.91)

Built as §3.1 with two changes of shape. The buy is the built-in option
`prevent:initialStrike` (kind `initialStrikeBuy`, beside `prevent:credit`)
rather than an `ability:` option, because nothing of the card is in play;
and its once-a-round latch is `cf.initialStrikeBuy.usedRound`, a round
number, not `usedThisRound`. Taking it prevents every pending item on the
vampire from the opponent's initial strike, not only the head one.
Tests: `tests/cards/damage-in-and-out.test.ts` (13). Wolf Companion's
dodge, combat-ends and retainer-immunity rulings are those of the shared
`combatRoundDamage` static and are not re-asserted there.

### 3.2 Questions for the owner (wave 125)

Both answered **yes** on 2026-12-01.

1. **A Potence card that strikes WITH A WEAPON.** Some cards make the
   strike a weapon strike with a bonus. If such a card required Potence,
   does Increased Strength add to it? The card says "strikes that require
   Potence", and that strike needed a Potence card. **Recommendation: yes.**
2. **Superior Mettle in the round it is played.** "Each round of this
   combat" includes the current one. That matters only when the card was
   played against an ADDITIONAL strike, because the initial strike can then
   still be bought. **Recommendation: yes, the current round counts.**

## 4. Wave 126 — going to torpor in combat

### Rötschreck
> "Master: out-of-turn. Frenzy. Put this card on a vampire when an
> opposing minion attempts to inflict aggravated damage on him or her,
> whether the damage would be successfully inflicted or not. Combat ends.
> This vampire is locked and sent to torpor. This vampire does not unlock
> as normal. During this vampire's next unlock phase, burn this card."

Rulings that decide the design:
- Played on the vampire that would **receive** the damage [RTR 19980623].
- Only after a strike is declared and before resolution [LSJ 19990217];
  only for a **strike's** aggravated damage, not a non-strike effect
  [ANK 20220114]; not if the damage cannot land at the current range
  [RTR 19980928].
- Playable even against a dodge or a strike: combat ends
  [LSJ 20011005], and even if the victim treats aggravated as normal
  [ANK 20200130-1].
- Combat ends at once: no strikes resolve, no prevention, no second
  Rötschreck [LSJ 19990217]. Both minions are still ready when it ends,
  so "going to torpor" effects (Amaranth) cannot answer it
  [LSJ 20070709-2].

**New:** an out-of-turn master offered in the window between strike
declaration and resolution, gated on a declared aggravated strike that
reaches. The attached card holds the vampire locked through one unlock
phase and burns itself there — the `noUnlock` plus burn-in-unlock shape
some cards already use. Who may play it is question 3.

### Amaranth
> "Only usable by a vampire who can commit diablerie. Only usable when the
> opposing vampire should go to torpor. Diablerize the opposing vampire
> instead. Not usable by a vampire being burned or going to torpor."

**Exists:** the `torpor` window (`docs/boons-design.md`) and
`commitDiablerie`. **New:** a combat card in that window that replaces the
torpor with diablerie. Sequencing rules apply: if another card stops the
torpor first, Amaranth has nothing to answer [RTR 20010711].

### Undead Persistence
> "[for] Only usable when this vampire should go into torpor. Instead,
> this vampire gets an optional press, will not go to torpor until combat
> ends but is still considered wounded and can be burned as normal. If
> three rounds of combat pass with no cards played, combat ends. This
> vampire is sent into torpor after combat. [FOR] Prevent 2 damage."

The same window, answered by the vampire going down rather than by its
opponent. It is the reason the window should be built once, as a
replacement, rather than as an Amaranth special case. The "three rounds
with no cards played" clock needs the same "a card was played this
combat" signal as Trap's reset, so the two waves share it.

### 4.1 Design, checked against the tree (2026-12-01)

**What already exists, and is reused:**

| Need | Already in the tree |
|---|---|
| One door to torpor | `vampireToTorpor` (`engine.ts`), which marks `torporPending` when a window wants it |
| "Wounded" while going | `resolveCombatDamage` treats `torporPending` as wounded (p. 32) |
| A window after strikes are declared | the `beforeResolution` step and its all-seat cycle, `openBeforeResolution` |
| An out-of-turn master in combat | Warning Sirens' dodge mode, gated by `outOfTurnOpen` |
| Locked through one unlock, then burned | Masquerade Endangered: `bearerDoesNotUnlock`, burned in the next unlock phase |
| Frenzy bars | `barsFrenzyCards`, `frenzyImmune` |
| Diablerie | `commitDiablerie`, `cannotDiablerize` |
| "A card was played this combat" | `noteCardPlayedInCombat`, at both `CardPlayed` sites |
| Per-round press credit | `cf.presses`, cleared at the round boundary |
| A combat that continues or restarts | `startNewRound` (`willContinue`), `queueRematch` |

**What is new:**

1. **A going-to-torpor step inside combat.** The rulebook settles when it
   opens: "If a vampire is wounded, they go to torpor after all the damage
   is handled" (p. 32). So the step opens where damage resolution's queue
   runs empty, before the first-strike second half and before the press
   step. That is also what makes Amaranth's last sentence work. If both
   combatants are going, both are marked by then, so neither can play
   Amaranth.
   - **New step:** `CombatFrame.step` gains `"goingToTorpor"` and a window
     `combat.goingToTorpor`. Its cycle is every seat with an option,
     the `openBeforeResolution` pattern.
   - **The door:** `vampireToTorpor` marks the vampire `torporPending` if
     either the existing `torpor` window or the new combat window wants
     it. Both are asked with the vampire provisionally marked, the way
     `torporWindowWanted` already asks.
   - **Nobody plays:** the step closes and the vampire is still pending,
     so the existing flow runs unchanged. Combat ends (p. 30), then the
     Minor Boon window opens or the vampire is sent.
   - **No card can answer:** the step is skipped entirely, so an ordinary
     torpor asks nobody anything.
2. **Amaranth** (a bespoke handler).
   - **Offered:** in `combat.goingToTorpor`, to the controller of the
     other combatant, when that combatant is a ready vampire that is not
     pending and not `cannotDiablerize` ("only ready vampires can commit
     diablerie", p. 34). The target must be a vampire going to torpor.
   - **Resolves:** it clears the victim's `torporPending` and calls
     `commitDiablerie`. The victim is burned, so combat ends (p. 30).
   - **The blood hunt** is "automatically and immediately conducted"
     (p. 35). `commitDiablerie` already pushes it, so it sits on top of
     the combat and resolves before the combat's End of Round. This is a
     recorded reading, not a question: the rulebook says "immediately".
3. **Undead Persistence**, basic mode (a bespoke handler).
   - **Offered:** in `combat.goingToTorpor`, to the going vampire's own
     controller. That vampire is pending, so this card is exempt from the
     usual "the player must be ready" gate.
   - **Resolves:** it clears `torporPending` and sets a new
     `MinionState.torporDeferred`. `isReady` ignores it, so the vampire
     fights on. `resolveCombatDamage` counts it as wounded, the same as
     `torporPending`: aggravated damage burns blood or destroys (p. 32),
     and normal damage it cannot mend does nothing more.
   - **The optional press:** +1 to `cf.presses`, which is this round only
     [TOM 19960521].
   - **Further torpor:** `vampireToTorpor` returns early for a deferred
     vampire, as it does for a pending one. That is why a second Undead
     Persistence is not playable [LSJ 20030214].
   - **The clock:** `cf.quietRounds` counts rounds that end with no card
     played. `noteCardPlayedInCombat` resets it. At 3 the combat ends
     (question 2).
   - **When combat ends:** the vampire goes through `vampireToTorpor`, so a
     Minor Boon can still answer it.
   - **A rematch** (Psyche! superior): the torpor waits for the new
     combat [LSJ 20030214], [ANK 20190624], but the deferral does not
     carry over. The new combat opens with the vampire going to torpor,
     so the step offers a fresh Undead Persistence. If none is played,
     that combat ends at once.
   - **Superior mode:** prevent 2, the existing `prevent` effect. It is
     usable only when there is damage to prevent [LSJ 20001114].
4. **Rötschreck** (a bespoke handler beside Warning Sirens).
   - **Offered:** to any Methuselah [owner, 2026-11-29], through
     `outOfTurnOpen`. The target is the vampire facing a declared strike
     from an opposing minion that meets all of these:
     - it is aggravated, either printed or made so by
       `allDamageAggravated` (Dawn Operation);
     - it has damage greater than 0;
     - it reaches at the current range [RTR 19980928].
     The victim's own strike and any "treat aggravated as normal" effect
     are ignored [LSJ 20011005], [ANK 20200130-1]. Frenzy bars apply.
     One helper, `strikeAttemptsAggravated`, answers this for the gate
     and for the tests.
   - **When:** "after declaration of a strike, before resolution, before
     or after the opponent's strike is announced" [LSJ 19990217]. So it
     is offered in two places:
     - in `chooseStrike`, to the victim's controller, beside their own
       strike choices. This is the "before" half, and it lets them avoid
       spending a strike card;
     - in `beforeResolution`, to every seat. This is the "after" half.
   - **Resolves:** the card goes on the vampire with
     `bearerDoesNotUnlock` and burns in that vampire's next unlock phase
     (the Masquerade Endangered shape). The engine then:
     1. clears every declared strike and all pending damage;
     2. ends combat (no strike, no prevention, no second Rötschreck
        [LSJ 19990217]);
     3. records `cf.rotschreck = victim`.
   - **At the one `CombatEnded` site:** the vampire is locked and sent
     through `vampireToTorpor`, unless the combat went on
     (`willContinue`) or a rematch started with that vampire. Then the card
     stays and nothing else happens [RTR 20020501].
   - **Burning the card** ends the "does not unlock" effect
     [ANK 20191025]. That falls out of the static living on the card.
   - **In-combat torpor cards** cannot answer it, because combat is over
     before the torpor [LSJ 20070709-2]. Whether a Minor Boon can is
     question 1.

**AI.** Amaranth and Undead Persistence are always worth playing when
offered. Rötschreck is played on the bot's own vampire when the incoming
aggravated damage would burn that vampire, and otherwise passed. Like
every playstyle so far, this makes no strength claim.

**Tests** go in `tests/cards/torpor-in-combat.test.ts`. Each card gets a
positive case and its negative space:
- **Amaranth:** not offered when both combatants are going, nor to an
  ally or a `cannotDiablerize` vampire. Its blood hunt is called.
- **Undead Persistence:**
  - a second copy is not offered;
  - the press is lost at the round boundary;
  - the clock ends combat after three quiet rounds;
  - a card played resets it;
  - torpor comes at combat end, and Minor Boon can still answer it.
- **Rötschreck:**
  - not offered for a normal-damage strike, a strike that cannot reach,
    or a 0-damage strike;
  - offered against a dodge;
  - no strike resolves;
  - the vampire stays locked through one unlock, then the card burns;
  - no torpor after a rematch.

### 4.2 Questions for the owner (wave 126)

1. **Rötschreck and Minor Boon.** Rötschreck ends combat with both minions
   ready, so cards usable "when the opposing vampire is going to torpor /
   should go into torpor / is not ready" cannot be used [LSJ 20070709-2].
   Minor Boon is not one of those: it is played *after* combat, on "a
   vampire controlled by another Methuselah [that] is going into torpor".
   **Recommendation:** Rötschreck's torpor goes through the one torpor
   door, so a Minor Boon can still save the vampire.
2. **Undead Persistence's clock.** "If three rounds of combat pass with no
   cards played, combat ends." You ruled that Trap counts only cards
   played by the combatants' controllers. **Recommendation:** use the same
   rule here, through the same `noteCardPlayedInCombat`, so a bystander's
   card does not reset it.
3. **Undead Persistence and a first strike.** A vampire knocked down by a
   first strike has not yet struck. p. 33 says a minion "burned or sent to
   torpor" loses its strike, but Undead Persistence says this vampire
   "will not go to torpor until combat ends". **Recommendation:** his
   strike still resolves, because the step opens before the second half
   of a first-strike round.

**Owner answers, 2026-12-01:** all three as recommended.
1. Rötschreck's torpor goes through the one torpor door, so a Minor Boon
   can save the vampire.
2. Only cards played by the combatants' controllers reset Undead
   Persistence's three-round clock, as with Trap.
3. A vampire that plays Undead Persistence after a first strike still
   makes its own strike that round.

### 4.3 As built (0.11.92)

Built as §4.1, with these changes of shape:
- **The step opens from any combat step**, not only damage resolution:
  `settleCombat` asks first, except in End of Round and while damage is
  still queued. `cf.torporReturn` keeps the step and cycle order it left,
  and closing the step restores them. `cf.torporAsked` makes each vampire
  asked once per combat.
- **One strike-damage computation.** The amount, aggravation, reach and
  ammo of a strike were computed inside `resolveStrikes` only. They are
  now `strikeDamageOf`, which resolution calls, and Rötschreck's gate
  calls through `aggravatedStrikeDamage`. Card handlers reach it through
  the optional `PlayContext.aggravatedStrikeDamage`.
- **The Rötschreck option carries the aggravated amount** (`params.aggravated`).
  The bot plays it only on its own vampire, and only when that amount
  would burn it (amount − 1 > blood).
- **Amaranth emits `TorporPrevented`** before `commitDiablerie`, so the
  victim is no longer marked as going. No `onTorporPrevented` hook fires:
  the torpor is replaced, not prevented.

**Defects the wave found:**
1. **A new combat cycle step must be added in three switches**:
   `settleCombat`, `combatDecision` and `applyCombatPass`. The first test
   run looped forever because `applyCombatPass` did not record a pass in
   the new step. The fourth list, the rewind after an ability at about
   line 12315, also omits `beforeResolution`. That was left as it is.
2. **Meditative Grove's frenzy cancel picked the wrong vampire for a
   frenzy master.** It worked out the target from the PLAYING minion. A
   master has none, so it fell back to the opposing combatant. Rötschreck
   is the first frenzy master in the pool. The cancel now reads
   `params.target` when the play has no minion.

Tests: `tests/cards/torpor-in-combat.test.ts` (16). Not tested: Undead
Persistence followed by a Psyche! rematch.

## 5. Questions for the owner

1. **Trap's reset.** "Each time a card is played this combat" — any card
   by anyone, including a seat outside the combat? The text says "a card",
   so the recommendation is yes.
2. **Drawing Out the Beast against an ally.** The card says "opposing
   vampire". The recommendation is that it is not playable when the
   opposing minion is an ally or retainer.
3. **Who plays Rötschreck.** It says "put this card on **a** vampire",
   with no "you control". The recommendation is that any Methuselah may
   play it as an out-of-turn master on any vampire about to receive
   aggravated strike damage, paying the usual out-of-turn master cost.
4. **Undead Persistence joining wave 125.** It is not on the commons list.
   Adding it makes wave 125 three cards that share a window; without it,
   the wave is two.
5. **Secret Horde.** "Master: investment. Put this card in play and move
   2X blood from the blood bank to this card…" It needs a chosen X at play
   (X may be 0, and then it burns at once [LSJ 20070308]). It shares no
   mechanic with any wave here, and it is the only investment left in an
   unfinished deck. Options: build it as a one-card fix with no wave
   number, or hold it for a later wave of X-cost cards.
6. **Build order.** The recommendation is 123, 124, 125: the press-step
   and "a card was played" pieces that 123 builds are reused by 125.

### 5.1 Owner answers, 2026-11-29

1. Trap counts any card played by anyone **involved in the combat**, and
   not by anyone outside it.
2. Yes: Drawing Out the Beast is not playable against an ally.
3. Yes: any Methuselah may play Rötschreck on any vampire about to take
   aggravated strike damage.
4. Yes: Undead Persistence joins wave 125.
5. Build Secret Horde now, and any other cards like it, if that is a
   reasonable number.
6. Build in the recommended order: 123, 124, 125.
