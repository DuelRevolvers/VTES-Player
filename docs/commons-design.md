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
  `maneuver: "toClose", press: "toContinue"`.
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
