# Bundle E — Tzimisce

Status: **built** (December 23, 2026; §8). All nine waves are in, and all four
decks are at 100%. The owner opened the bundle and said to use the recommended
answer on each open question, so §5 records the answers that the waves use.

Line numbers are from the working tree at 0.13.79 plus the uncommitted
wave 138 work. Search for the symbol if a line has moved.

## 0. The decks and what is left

Bundle E is four legacy precons. **50 distinct cards are left**: 26
vampires and 24 library cards. Eight of the vampires print no ability and
come in free with the clan opening (§0.2), so **42 cards need building**:
18 vampires and 24 library cards.

| # | Deck | Set | Size | Now | Copies left |
| --- | --- | --- | ---: | ---: | ---: |
| D | Den of Fiends | Sabbat Preconstructed | 12 + 77 | 63% | 33 |
| W | Tzimisce | Sabbat War | 12 + 77 | 62% | 34 |
| S | Starter Kit Tzimisce | Third Edition | 6 + 44 | 68% | 16 |
| T | Tzimisce | Third Edition | 12 + 77 | 61% | 35 |

"Now" counts crypt and library copies together. Decks W and T share the
name "Tzimisce", so everything that names a deck uses the set too (§6).
Deck S is a starter kit, not a legal deck on its own.

Card text is from `data/vtes-raw.json`, and rulings are from
`src/cards/rulings.json`. Page numbers are the printed page numbers of the
Fifth Edition rulebook.

### 0.1 Why the bundle starts with the opening

No library card here needs a clan. "Tzimisce" is already a pool clan
through V5, so the Animalism, Auspex and Vicissitude cards are live today.
The opening comes first because **all four crypts are entirely legacy**:
no deck can reach 100% without it. It also gives every later wave a real
crypt to test in.

### 0.2 The clan opening

Add one entry to `open` in `config/crypt-groups.json`, and one sentence to
its `note`:

```json
{ "clan": "Tzimisce", "groups": [2, 3, 4, 5] }
```

Deck W uses group 2, decks S and T use groups 3 and 4, and deck D uses
groups 4 and 5.

The builder's `widenedCrypt` gate (`scripts/build-registry.mts:177`)
admits only whole vampires, so the opening admits exactly the 13 that
print no ability:

- **In these decks (8):** America Johnson (G5), Devin Bisley (G2),
  Elizabeth Westcott (G3), Horatio (G2), Ilias cel Frumos (G4), Lolita
  Houston (G2), Terrence (G2), Yuri Kerezenski (G4, bishop).
- **Not in these decks (5):** Ana Rita Montaña (G3), Caliban (G2),
  Droescher One-Eye (G4), The Rose (G3), Wendy Wade (G2).

This is how the earlier openings worked. Brujah admitted 12, of which 7
were outside its decks; Malkavian and Malkavian antitribu admitted 17, of
which 5 were outside. In each case the wave's test asserts the exact set.

These stay out:

- **Guedado (G4)** prints no ability, but his sect is Laibon, which
  `excludeSects` bars.
- **20 ability vampires outside the decks:** Lambach (ADV), Little Tailor
  of Prague, and Sascha Vykos (ADV) in group 2; John Paleologus, Kazimir
  Savostin, Piotr Andreikov, Szechenyi Jolán, Velya, and Vlad Tepes in
  group 3; Adhiambo, Cyscek, Daliah, Darvag, Demdemeh, Sha-Ennu, and
  Terrifisto in group 4; Righteous Endeavor, Stephen Bateson, The Dracon,
  and Xipe Totec in group 5. Piotr Andreikov prints only "Sabbat: Black
  Hand.", but the colon keeps him out until a wave flips him.

No other config changes with the opening. One vocabulary entry comes
later: **`"nec"` isn't in `DISCIPLINES`** (`src/engine/state.ts:206`), and
Lady Vadislava has basic Necromancy. `tests/cards/burn-the-equipment.test.ts`
asserts that the list equals what the pool's vampires carry, so add
`"nec"` in wave E4, when she's admitted, and not before.

### 0.3 Inert checks

- **Lady Zara Slatikov:** no Baali is in the pool, so her rush has no
  target on a Whole cards only table. Her optional press is live, and Any
  card tables can deal a Baali. Build both.
- **Count Vladimir Rustovitch:** the +1 strength needs a werewolf. The
  pool has a werewolf-tagged card (Double Deuce, `cards.ts:11780`), so
  it's live.
- **Radu Bistri:** needs Purchase Pact, which only this bundle builds.
  They're in the same wave.
- **Rurik Rakoczy:** names Ludmijla Rakoczy, who enters one wave earlier.
- **Graft counters:** only Dr. Morrow names them, and he both places and
  reads them. The pool has allies, so he's live.
- **Chiropteran Marauder, Dragos, Meshenka:** the burn on the superior is
  an effect cost, so no cost card in this bundle changes it. That isn't
  inert, but a test must assert it.

## 1. The cards, by mechanic

"Built?" says what exists. Each wave's tests go through `runTrace`
scenarios, and each card joins the fuzz decks
(`tests/engine/fuzz-game.ts`).

### Wave E1 — the opening and the data vampires (5, plus the 13 free): built, §8.1

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Anton (G2) | W×1 | +1 intercept. | Data: `flatCrypt` (`cards.ts:23631`) with `intercept: 1`. |
| Corine Marcón (G2) | W×1 | +1 strength. | Data: `strength: 1`. |
| Ludmijla Rakoczy (G5), bishop | D×2 | Cards requiring Animalism cost her 1 less blood. | Data: Jann Berger's line (`cards.ts:23566`) with `requiresDiscipline: ["ani"]`. |
| Meshenka (G2), priscus | W×1 | Cards requiring Vicissitude cost her 1 less blood. | Data: the same line with `["vic"]`. |
| Lady Zara Slatikov (G4), bishop | S×1 T×2 | One optional press each combat. Rush a Baali as a Ⓓ action. | Data: `pressPerCombat: 1`, and the crypt rush (`rushCrypt`, `cards.ts:23645`) with a clan filter. |

**Tests.**

- **The opening:** the admitted set is exactly the 13 names in §0.2.
  Guedado and Piotr Andreikov are absent.
- **Anton and Corine:** the bonus applies and nothing else does.
- **Ludmijla:** an Animalism card that costs 1 is offered to her at 0
  blood, and she pays 0. A Vicissitude card costs full price. A
  two-discipline card that needs Animalism in the chosen mode is reduced;
  the other mode isn't. A cost never drops below 0.
- **Meshenka:** the same with Vicissitude. The blood burned by an *effect*
  isn't reduced (assert it with Chiropteran Marauder in E4).
- **Zara:** the press is offered once per combat, and again in the next
  combat. The rush is offered against a Baali (fixture) and **not**
  against a vampire of any other clan or an ally.

### Wave E2 — conditions and prices (6): built, §8.2

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Rurik Rakoczy (G5) | D×2 | One optional press each combat. +1 bleed while Ludmijla Rakoczy is ready. | The press is built. New: "while the card named X is ready". |
| Stravinsky (G2), Archbishop of Mexico City | W×1 | +1 bleed. An additional +1 against a Methuselah who controls a younger ready Tzimisce. | `targetControlsReadyClan` is built (`state.ts:859`, `derived.ts:1384`). New: "younger". |
| Jane Sims (G4) | T×1 | Non-combat cards cost her 1 more blood. | `PlayCostMod` (`state.ts:647`) is built. New: "not these types". |
| Dragos (G2) | W×1 | He doesn't burn blood to pay for combat cards. | New: a modifier that waives the blood cost. |
| Radu Bistri (G4), cardinal | S×1 T×2 | In his unlock phase, if Purchase Pact is in play, he can gain 1 blood. | The unlock hook is built. New: "if the card named X is in play". |
| Purchase Pact | T×1 | A unique master that needs a ready archbishop, priscus, cardinal, or regent. Lock it before range to end a combat between your Sabbat vampire and another. Any titled Sabbat vampire can call a referendum to burn it. | Data: `combatEndGrant {sect}` (Garibaldi, `cards.ts:7495`) and `vulnerableTo` with `via: "politicalAction"` (Elysium: The Arboretum, `cards.ts:15193`). Check that the title requirement takes a list. |

**Prices: the design.** Two clauses go on `PlayCostMod`, both read in the
one place that prices a card (`playCostModApplies` `derived.ts:2439`,
`playCostFor` `derived.ts:2477`):

- `exceptCardTypes: ["combat"]` for Jane. A card with no blood cost costs
  her 1. A card with a pool cost costs her that pool and 1 blood.
- `waivesBlood: true` with `cardTypes: ["combat"]` for Dragos, applied
  after every other modifier, so a surcharge such as Terror Frenzy's is
  waived too. The pool part of a cost isn't waived.

**Fix first: dual cards are priced as both types.** "Card with multiple
types … are considered of the type they are played as, not both"
[PIB 20150924-2], a ruling printed on Jane Sims and on Adana de Sforza.
`handler.costTypes` (`compile.ts:14035`) returns both printed types
whatever the mode. A probe confirms it: a "combat cards cost 1 less"
modifier applies to Rapid Change played as an action modifier. So Adana de
Sforza, who has the Disciplines for both, is wrong today for Rapid Change
and Resist Earth's Grasp.
Return only the type of the chosen mode when a mode is given:
`combatWindowFor(mode)` already tells the two halves apart. Keep both types
when the mode is `null`, because the callers that pass `null` ask what the
printed card is. `Lay Low` is bespoke (`cards.ts:24338`) and answers for
itself, so fix it there.

**Rulings.** Dragos: a "burn blood" effect on a combat card is an effect
cost and he still pays it [LSJ 20090107] [LSJ 20070829-3]. Purchase Pact:
the political action that burns it needs a Sabbat vampire, and that's a
requirement of the action [LSJ 20080604].

**Tests.**

- **Rurik:** +1 bleed with Ludmijla ready under any controller; none with
  her in torpor, uncontrolled, contested, or burned.
- **Stravinsky:** bleed 2 against most Methuselahs; 3 against one who
  controls a ready Tzimisce of capacity 8 or less. **Not** 3 for a
  Tzimisce of capacity 9 or more, a torpid one, or a younger Tzimisce of
  someone who isn't the target. A Discipline master that makes the other
  vampire as old as Stravinsky turns it off.
- **Jane:** a reaction, an action, equipment, and a political action each
  cost 1 more. A combat card doesn't. Plasmic Form (E3) costs 2 as an
  action modifier and 1 as a combat card. A card that she can't afford
  with the surcharge **isn't offered**.
- **Dragos:** with 0 blood he's offered a combat card that costs 2, and he
  burns nothing. A non-combat card at 0 blood **isn't** offered. A dual
  card is free only as a combat card. Superior Chiropteran Marauder still
  burns 1 and **isn't offered** at 0 blood (E4).
- **Adana (regression):** Rapid Change costs 1 as an action modifier and 0
  as a combat card.
- **Purchase Pact:** offered before range in the first round and later
  rounds. **Not** offered against a non-Sabbat vampire or an ally, between
  two vampires who aren't yours, while it's locked, or after range. A
  vampire with no title, and a titled Camarilla vampire, **aren't**
  offered the referendum.
- **Radu:** offered only in his controller's unlock phase, with a Pact
  under any controller. Not offered at full capacity, and declining is
  legal.

### Wave E3 — the data combat cards (6): built, §8.4

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Horrid Form | D×4 W×1 S×2 T×2 | Before range: +1 strength this combat. Superior: also prevent 1 damage each round. | Data: `addStrength` and `preventEachRound` (`compile.ts:5022`). |
| Starvation of Marena | T×4 | Strike: 2R (3R) with one optional press. | Data: `strikeDamage`, ranged, with `riders.press`. |
| Plasmic Form | W×2 S×2 T×2 | [vic] action modifier: +1 stealth. [VIC] combat: dodge. | Data: `modifierOrCombat` (Rapid Change, `cards.ts:6902`). |
| Breath of the Dragon | D×3 W×1 T×1 | Strike: 1R (2R) aggravated. At close range the striker also takes 1 (2) environmental aggravated damage. | `riders.selfDamage` is built (Burst of Sunlight) but applies at any range. New: a close-range flag on the rider; weapons have the same idea as `selfDamageAtCloseRange` (`spec.ts:5199`). |
| Meld with the Land | W×2 | [vic] combat ends, and unlock the opposing minion first. [VIC] combat ends. | `strikeCombatEnds` with `unlockSelf` is built (`engine.ts:6786`, the combat-ends branch). New: `unlockOpponent`. |
| Inner Essence | D×4 W×1 T×2 | Before range, one per vampire each combat: once this combat, a combat card may cost 1 less. Superior: also gain 1 blood. | `addCombatPlayCostMod` (`engine.ts:9116`) with `once` is built. New: "can". |

**Inner Essence is optional.** `consumeOncePlayCostMods`
(`engine.ts:9214`) spends a `once` modifier on the first card it fits. The
card says the vampire "can reduce", and p. 8 says "optional cost reducers
can be used when the card is played". Offer both prices while the credit is
live: the plain option, and a second option id with the credit. Offer the
second only when it changes the price, so a free card never spends it.
Dragos never needs it.

**Rulings.**

- Breath of the Dragon: the self damage is environmental
  [LSJ 19970801], so it has no source and a dodge doesn't stop it (p. 31).
- Meld with the Land: the unlock happens as the strike resolves, before
  combat ends [RTR 19970630] [RTR 20020501], and still happens if combat
  continues or a new one begins [RTR 20020501] [LSJ 20030717].
- Starvation of Marena: the press is for the current round only
  [TOM 19960521].

**Tests.**

- **Horrid Form:** +1 strength in round 2 as well. The prevention comes
  back each round. **Not** offered after range, and the basic mode gives
  no prevention.
- **Starvation of Marena:** hits at long range. The press isn't available
  in a later round.
- **Plasmic Form:** the stealth is offered only when needed (p. 26). The
  dodge isn't offered to a basic [vic] vampire, and the stealth isn't
  offered in combat. Two tests are left over from E1 and E2: Jane Sims pays
  2 for the action modifier and 1 for the combat card (E2 tests that shape
  with Rapid Change), and Meshenka pays 0 for either.
- **Meshenka with real cards:** E1 tests her discount on a made-up card,
  because Changeling was the only Vicissitude card in the pool, and it's
  free. Test her with the first paid Vicissitude cards here.
- **Breath of the Dragon:** at long range, no self damage. At close range,
  self damage lands even if the target dodges, and `opposingDamageReduction`
  and "from the opposing minion" prevention don't touch it. Two points at
  superior on an unwounded vampire: torpor and 1 blood burned (p. 32).
- **Meld with the Land:** at long range the opponent unlocks. The superior
  unlocks nobody. If both sides end combat, the unlock still happens. If a
  card continues combat, the opponent stays unlocked.
- **Inner Essence:** a second one in the same combat **isn't** offered to
  the same vampire, but it is to the opponent. The credit survives a card
  bought at full price, is gone after one use, doesn't fit an effect cost,
  and ends with combat.

### Wave E4 — aggravated hands for a round, and a strike for blood (5): built, §8.5

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Body Arsenal | W×2 S×3 T×4 | Hand strikes aggravated this round. Superior: also +1 strength this combat. | `handStrikesAggravated` is built (`spec.ts:1539`). New: the second window. |
| Chiropteran Marauder | D×6 W×3 | [vic] maneuver. [VIC] burn 1 blood: hand strikes aggravated this round. | Built apart from the blood price on the effect and the second window. |
| Lambach (G2), cardinal | W×1 | Once each combat, burn 1 blood: hand strikes aggravated this round. +1 strength. | `aggravatedForBlood` is built (Crossbreaker, `cards.ts:22853`, `compile.ts:17892`). New: once each combat (`markUsedThisCombat`, `engine.ts:7630`) and the second window. |
| Lady Vadislava (G5), priscus | D×2 | The same, once each round. | As Lambach, with `markUsedThisRound` (`engine.ts:7637`). Add `"nec"` to `DISCIPLINES`. |
| Laika (G4) | S×1 T×2 | Burn 1 blood to strike: 2R damage. | `grantsStrikePerCombat` takes a blood cost but only dodge or combat ends, once per combat; `rangedDamageStrike` (`compile.ts:21244`) has the damage but no price. New: a paid damage strike with no limit. |

**The second window.** Rulings on Body Arsenal, Chiropteran Marauder,
Lambach, and Lady Vadislava say that the effect "must be used before strike
resolution and damage prevention in order to affect the current strike" and
"can be played after both strikes have been chosen" [RTR 19960112]. Today
`combatWindowFor` gives `handStrikesAggravated` one window,
`combat.beforeStrikes` (`compile.ts:5042`), and the crypt ability checks
the same one.

`combat.beforeResolution` already exists for ammunition
(`openBeforeResolution`, `engine.ts:7513`). Let a mode answer for two
windows, and open the step when a holder has an option. The option ids stay
the same; the step tells them apart. Offer the late window only when the
holder's own chosen strike is a hand strike, because otherwise the effect
can only matter for a later additional strike, and the early window covers
that.

**The same defect in built cards.** Claws of the Dead, Wolf Claws
(`cards.ts:9216`, `9229`), and Bone Spur (`cards.ts:14670`) carry the same
ruling and get the same one window. The shared fix covers them, so add one
test each. Crossbreaker has no such ruling; it prints no timing either, so
the shared fix reaches it too.

**Hidden information.** A step that opens only when somebody holds the card
shows that they hold it. Use the `deckGatedWindows` list
(`compile.ts:23605`), which opens on what the deck could hold, and add
`combat.beforeResolution` to it.

**Laika** has no printed limit, so the strike is offered on every strike
she makes, additional strikes included, while she has blood. She pays as
she chooses it. It works at any range.

**Tests.**

- **All four aggravated cards:** used after both strikes are chosen, the
  hand strike is aggravated. **Not** offered after resolution starts, not
  late when her own strike is a dodge or a weapon, and the effect is gone
  next round. A weapon strike is never aggravated by it. Bundi's strike is
  a hand strike (wave D7), so it is.
- **Body Arsenal superior:** the strength lasts the combat and the
  aggravation doesn't. Played late, the +1 strength counts for the current
  strike.
- **Chiropteran Marauder:** the superior **isn't** offered at 0 blood
  [ANK 20210226]. Neither Meshenka, Inner Essence, nor Dragos changes the
  burn. The Meshenka and Dragos halves are left over from E1 and E2; E2
  tests Dragos on Lightning Reflexes, which has the same shape.
- **Lambach:** used in round 1, not offered in round 2; offered in a new
  combat. **Vadislava:** offered in each round, once.
- **Laika:** not offered at 0 blood. Two strikes cost 2 blood. The blood is
  spent even when the target dodges.

### Wave E5 — marks left on the opponent (5): built, §8.6

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Bonecraft | W×1 S×3 T×3 | Strike: 1 damage and put this card on the opposing minion: −1 (−2) strength after this strike resolution step. The minion burns it as a +1 stealth action for 2 blood. | `strikeAttachToVictim` (`spec.ts:1317`) is built. New: a fixed damage, a delayed effect, and a bearer-only burn action with a price. |
| Fleshcraft | W×1 | The same with −1 (−2) stealth, and a free burn action. | As above; `currentStealth` already sums stealth from attached cards (`derived.ts:1534`). |
| Dr. Morrow, The Skindoctor (G5) | D×1 | Ⓓ: put 1 graft counter on an ally. An ally with any graft counters gets −1 stealth. Black Hand. | Named counters (`addMinionCounters`, `handlers.ts:583`) and the `blackHand` tag (`derived.ts:71`) are built. New: the action, and the stealth read. |
| Violet Tremain (G2), bishop | W×1 | If she successfully inflicts 2 or more damage with a hand strike on an opposing vampire, that vampire gets −1 capacity at the end of combat. | New: capacity loss. `PendingDamage.fromHandStrike` marks the damage. |
| Sascha Vykos, The Angel of Caine (G2), priscus | W×1 | Once each turn, after a vampire in combat with Sascha goes to torpor, you can get +2 hand size until the end of the turn. | `addHandSizeBonus` (`engine.ts:16901`) and `notifyCombatLeave` (`engine.ts:5838`) are built. New: the trigger that asks. |

**Bonecraft's delay.** `resolveStrikes` puts the card down inside
`inflict`, with the opposing side first (`engine.ts:6860`). If the opposing
minion plays Bonecraft, −1 strength would weaken the acting minion's
simultaneous hand strike, which the card forbids: "after the current strike
resolution step". Two rules together:

1. Put the card in play at once, so the rest of the strike and a dodge
   behave as they do for Sculpt the Flesh.
2. Mark its strength static as pending, and have `combatStrength`
   (`engine.ts:6608`) ignore a pending card. Clear the mark when the
   strike resolution step ends: after both halves of a first-strike pair,
   and before any additional strike.

Fleshcraft needs no delay, because stealth isn't read in combat.

**The burn action** is `vulnerableTo` with a bearer-only actor, +1 stealth,
and a blood cost for Bonecraft. An ally can't pay Bonecraft's cost, so it's
never offered to one. Fleshcraft's costs nothing, so an ally can take it.
Fleshcraft's action suffers its own penalty: 0 stealth at basic and −1 at
superior [LSJ 19970224].

**Damage and the card are separate.** If the damage is prevented, the card
still goes on; if the strike is dodged, nothing does [LSJ 19990106-2].

**Violet: capacity loss.** Add `capacityLoss` to `MinionState`, a
`CapacityReduced` event (public in `wire.ts`), and a term in `capacityOf`
(`derived.ts:49`) with a floor of 1. Record the loss where damage lands
(`resolveCombatDamage`, `engine.ts:15654`) and apply it when combat ends.
Every reader of capacity already goes through `capacityOf`, and
`drainOverCapacity` (`engine.ts:2354`) then burns the excess blood (p. 5).
See §5 question 4 for the floor and the duration.

**Rulings.**

- Dr. Morrow: several counters give −1, not −X [LSJ 20070306]. Black Hand
  is a trait and stays through a sect change [LSJ 20070322]
  [ANK 20180807].
- Violet: the loss happens at the end of combat even if Psyche! continues
  it [LSJ 20090215]. A Bundi strike for 2 or more counts [LSJ 20090902],
  which is the overlap with wave D7.

**Tests.**

- **Bonecraft:** both minions strike with hands; the victim's blow in the
  same step has full strength, whichever side played the card. An
  additional strike in the same round has the penalty, and so does the
  next combat. With first strike, the answering strike has full strength.
  Damage prevented: the card is still there. Dodged: it isn't, and it goes
  to the ash heap. Strength never goes below 0. The burn action is offered
  to the bearer with 2 blood, **not** at 1 blood, not to an ally, and not
  to another minion.
- **Fleshcraft:** the same with stealth, and the burn action's own stealth
  is 0 or −1. Two copies add up.
- **Dr. Morrow:** the action targets any ally, is directed when the ally
  is another Methuselah's, and **isn't** offered against a vampire or a
  retainer. Two counters still give −1. The counter works after he's
  burned (§5 question 6).
- **Violet:** 2 damage with 1 prevented does nothing. Two strikes of 1 do
  nothing. A weapon strike does nothing, and an ally isn't affected. The
  capacity drops after combat, not during, and the excess blood drains. A
  capacity 1 vampire stays at 1. Older and younger checks read the new
  capacity.
- **Sascha:** asked once each turn, even with two torpors. **Not** asked
  when Sascha goes to torpor, when an ally is burned, or when a vampire
  goes to torpor in someone else's combat. After the turn, the hand
  discards down.

### Wave E6 — cards that feed your minions (4): built, §8.7

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Pentex™ Loves You! | W×1 | Lock to choose a Sabbat vampire. Once this action, that vampire may burn 1 blood for +1 bleed. | `lockGrant` with `recipientCost` is close (The Rumor Mill, `cards.ts:8844`). New: the vampire's controller decides the burn. |
| Local 1111 | T×1 | Equipment that's a location. The Sabbat bearer moves 2 blood from the bank to any other ready Sabbat vampire as a +1 stealth action. | `notEquipment` (Living Manse, `cards.ts:1414`) and `addBlood` (Procurer, `cards.ts:4775`) are built. New: a sect filter, "other", and any Methuselah's vampire. |
| Root of Vitality | T×1 | +1 stealth. [vic] rescue a vampire. [VIC] add 1 life to an ally below its starting life. | The rescue and a capped life gain are built. New: a rescue as a card action with no default cost. |
| Jack of Both Sides | T×1 | +2 stealth. Equip or employ a card from your hand, for 1 pool less or up to 2 blood less. | `searchEquip` (Magic of the Smith, `cards.ts:18680`) and playing a card from hand by an effect are built. New: retainers, from the hand, with a discount. |

**Pentex™ Loves You!** Two decisions: you lock the card and name a Sabbat
vampire, then *that vampire's controller* may burn the blood, once, later in
the same action. Store the grant on the action frame, next to the one that
Eyes of the Wild uses, and offer the burn as an ability to the controller.
It's usable only during a bleed and before the action resolves
[ANK 20231124] [LSJ 19970718], so offer the lock only for the acting
vampire of a bleed.

**The Rumor Mill has the same clause and gets it wrong.** It offers any
Methuselah's ready vampire and burns that vampire's blood as the *holder*
answers (`compile.ts:9411`, `9589`), although
`docs/action-time-locations-design.md` says that the recipient may decline. The card says "the chosen vampire can
burn 1 blood", so the vampire's controller decides. Move it to the new
grant in this wave.

**Local 1111 rulings.** If its controller changes, the new controller puts
it on any minion, or it's burned if they have none [RTR 19960112]; that
code is already shared. An action that targets it is directed at its
controller [LSJ 20090324]. It's an equipment card in the hand, the library,
and the ash heap, and only a location in play [LSJ 20080114]. Its action
needs a Sabbat vampire [LSJ 20080604]. An action on another Methuselah's
vampire is directed at them.

**Root of Vitality rulings.** It isn't the default rescue, and nobody pays
2 blood [ANK 20181017]. If the target has left torpor by resolution, the
action fizzles: it counts as successful and does nothing [ANK 20210124]
[LSJ 20070411] [LSJ 20090514].

**Jack of Both Sides rulings.** The card is announced by name and must be
in hand, but isn't shown until the action resolves [LSJ 20100130]
[ANK 20180925-2] [LSJ 19991207]. It's an equip or employ action
[TOM 19960130]. A card that's only playable "as if in hand" can't be used
[LSJ 20050913]. The card's requirements apply, but they aren't requirements
of the action [ANK 20180817] [LSJ 20100303] [LSJ 20100725], and the
vampire's own Discipline levels decide the level [LSJ 20080803]. It doesn't
stop a normal equip later in the turn [ANK 20180817].

The name is public at announcement, but other seats don't see the card
itself. The option's params name the card, and `wire.ts` keeps the id
masked until it's played.

**Tests.**

- **Pentex:** the burn is offered to the chosen vampire's controller only.
  Not chosen, **not** offered. Not offered at 0 blood, on a non-bleed
  action, to a non-Sabbat vampire, twice in the action, or after
  resolution. The lock isn't refunded.
- **The Rumor Mill (regression):** a chosen vampire of another Methuselah
  isn't charged unless that Methuselah agrees.
- **Local 1111:** needs a ready Sabbat vampire to equip. The bearer isn't
  a target. A vampire in torpor, an ally, and a Camarilla vampire **aren't**
  targets. "Burn equipment" effects **don't** reach it in play.
- **Root of Vitality:** the target can be anyone's torpid vampire. Nobody
  burns blood. The rescued vampire doesn't lock or unlock (p. 23). The
  superior isn't offered for an ally at starting life.
- **Jack of Both Sides:** one option per card and price. A card whose
  requirements fail **isn't** offered. The discount never goes below 0 and
  fits only one currency. If blocked, nothing is paid and the named card
  stays in hand. A retainer with a Discipline uses the vampire's level.

### Wave E7 — blocks and their aftermath (3)

Built: §8.8.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Read the Winds | D×4 | [ani][aus] +1 intercept, and this vampire doesn't lock for the block. [ANI][AUS] a locked vampire unlocks and attempts to block with +1 intercept. Not replaced until after the action. | `unlockAndAttemptBlock` with `interceptBonus` (`spec.ts:233`) and `delayedReplace: "afterAction"` are built. New: `noLockForBlocking` promised in advance, with no age limit. |
| Cardinal Sin: Failure of Mission | W×1 | Needs a ready archbishop, cardinal, or regent. After blocking an untitled Sabbat vampire, before combat, put it on that vampire. Other Methuselahs' Sabbat vampires can rush the bearer. Any Sabbat vampire can burn it as a Ⓓ action. | Melange's attach (`attachToActorOnBlock`, `engine.ts:9911`), `rushGrant` (`spec.ts:4276`), and `vulnerableTo` are built. New: the window after the block. |
| Neighborhood Watch Commander | T×1 | An ally. After an unsuccessful action, lock it to inflict 1 damage on the acting vampire. Only one each action. | The after-resolution window and damage from outside combat are built. New: an ability in that window, with a table-wide limit. |

**Read the Winds.** `noLockForBlocking` is an undo played after the block,
and it checks that the blocked minion is an ally or a younger vampire
(`compile.ts:7000`, for Minor Irritation). Read the Winds is played before
the block and has no such limit, so it needs a flag on the action for that
blocker. The engine reads the flag when it would lock the blocker (p. 27).

Rulings: the block still happens if the action loses its target through the
unlock [LSJ 20090514]; the normal limits on who may block apply
[ANK 20180623] [LSJ 20010714-2]; a vampire already attempting to block can
use it [ANK 20181122-2]. That last ruling isn't built for the other
unlock-and-block cards: an already blocking vampire that is still locked
(a "wake" card) is refused (`compile.ts:7051`). Here it matters, because the
+1 intercept is worth having. For a vampire that's the current blocker,
unlock it and add the intercept to the attempt in progress.

**Cardinal Sin.** The window is after the block succeeds and before combat,
which `afterBlockResolution` already opens (Minor Irritation). The attached
card keeps the reactor's controller, as the card says. "Another Methuselah"
means anyone but the bearer's controller, the reading already built for
Blood Hunt's identical clause (`othersOnly`, `spec.ts:4286`), so the player
of the card can rush the bearer too. "Any Sabbat
vampire" in the last sentence includes the bearer and the blocker's own
side [LSJ 20080604].

**Neighborhood Watch Commander.** The ally inflicts the damage, so its
source is the ally, not the environment (p. 31). The limit is on the
action, so it holds across every Methuselah's copy.

**Tests.**

- **Read the Winds:** needs both Disciplines at the level. The basic: the
  blocker ends unlocked against an older vampire, and a *second* blocker
  without the card locks as normal. The superior: **not** offered to an
  unlocked vampire, to a vampire who can't block the action, or while
  minions can't unlock. With Forced Awakening, a locked blocker can use it
  mid-attempt. The card is replaced after the action, not at once.
- **Cardinal Sin:** **not** offered to a bishop or a priscus, against a
  titled vampire, an ally, or a non-Sabbat vampire, or without a block. The
  rush is offered to every other Methuselah's Sabbat vampires, the card's
  player included, and **not** to the bearer's controller's. After the blocker is burned, the card stays.
- **Neighborhood Watch Commander:** offered after a block, on any
  Methuselah's action. **Not** after a success, a fizzle, or when the actor
  is an ally or has left play. With two in play, one locks and the other
  isn't offered for the same action.

### Wave E8 — draws and hidden cards (4)

Built: §8.9.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Count Vladimir Rustovitch (G4) | S×1 T×1 | After you replace a combat card he played, you can draw 1 more and discard down. +1 strength in combat with a werewolf. Flight. | Learjet's draw (`offerReplaceBonus`, `engine.ts:16401`) and flight are built. New: plays outside an action, and a card filter. |
| Duality (G4) | D×1 S×1 T×1 | The same for cards that require Vicissitude. | As above. |
| Pulse of the Canaille | W×1 | +1 stealth. [aus] look at all hands for the rest of this turn. [AUS] put this card on the acting vampire for +2 bleed; only one each. | The attach, the static, and `exclusiveKey` are built. New: an open look for one seat. |
| Scrying of Secrets | W×1 | After a successful bleed: look at the next 7 cards of that library. Superior: also make them discard one card that can be used to bleed. | The after-bleed window (`cards.ts:13749`), the look (`handplay.ts:2110`), and a choice from someone else's cards (`compile.ts:14735`) are built. New: "can be used to bleed", and a discard from a library. |

**Overlap with wave D8.** Infernal Pursuit's superior is also an extra draw
after replacing a card. Build the general form there: a list of askers at
the replacement moment, each with its own filter. This wave then adds two
crypt askers. It needs the `by` minion recorded on every play, because
today only an acting minion's plays carry it (`engine.ts:16270`). Keep
Learjet's "as an acting minion" as *its* filter, or Learjet starts to fire
in blocks.

The draw is asked after the replacement is drawn, because "you get to see
the normal replacement before you decide" [LSJ 20050224-4]. That's a ruling
on Learjet's identical sentence. A combat card with "do not replace until
after combat" is asked at that later draw.

**Pulse of the Canaille: who sees what.** "You" is the acting vampire's
controller. Three rules:

1. Add `handsOpenTo` (a seat id) to the turn frame. `openHandsFor`
   (`derived.ts:861`) returns every other seat's hand for that viewer and
   for nobody else. Both `redactFor` and `viewFor` (`agent.ts:340`, `557`)
   already go through it, so bots, the UI, and the network copy agree.
   This differs from Owl Companion and Aura Reading, whose open hand is
   open to the whole table (owner ruling 2026-11-10): those cards say
   "plays with an open hand", and this one says "*you* may look".
2. The turn frame is replaced at the end of the turn, and that ends the
   look with nothing to clear.
3. Record what was seen: emit `CardsRevealed` to that seat when the action
   resolves and again as the turn ends, so the viewer keeps the cards that
   they saw (`docs/knowledge-design.md`). `wire.ts:204` already shows that
   event to its viewer only.

A spectator, and every other seat, sees no change except a public log line
that names the player and the card.

**Scrying of Secrets.** Emit `CardsRevealed` to the actor's seat for the
top 7, or fewer if the library is shorter, then raise a choice addressed to
that seat only. The frame carries the seat and the count and never the
names, as the hand-play look does. At basic, the only answer is **Done**.
At superior, there's one answer for each card that qualifies; if any
qualifies the discard is mandatory, and if none does, **Done** is the only
answer. The discarded card goes face up to its owner's ash heap and isn't
replaced, because it didn't leave a hand (p. 7). The other cards keep their
order, and nothing is shuffled.

Which cards qualify: §5 question 3. Ask it of the handler, as
`redirectsBleed` is asked, with a new `canBleed` query derived from
`actionBleed` (41 specs use it), and override it on bespoke cards.

Only "after resolution" effects can be played after it [ANK 20190425]
[ANK 20190113], which that window already enforces.

**Tests.**

- **Vladimir:** asked after a combat card he played, while blocking too.
  **Not** asked for a card that his opponent or another of your minions
  played, for a non-combat card, for the action modifier half of a dual
  card, or with an empty library. +1 strength against a werewolf ally only.
- **Duality:** asked for a Vicissitude mode only.
- **Learjet (regression):** still silent for a blocker's plays.
- **Pulse basic:** the actor's `redactFor` shows every hand. A third
  seat's, the target's, and a spectator's views are byte-identical to the
  views without it. A card drawn later in the turn is visible; next turn,
  the hands are masked again, apart from known cards.
  `tests/ai/information-boundary.test.ts` gets a case for each.
- **Pulse superior:** a second copy **isn't** offered to the same vampire.
- **Scrying:** **not** offered after a blocked bleed, a bleed for 0, or
  another vampire's bleed. The prey's view and the spectator's view hold
  none of the seven names. A non-bleed action, and a bleed *modifier*,
  aren't choices. A library of 3 shows 3.

### Wave E9 — the combat kernel (4): built, §8.10

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Primal Instincts | W×1 | [aus] dodge. [AUS] after the opponent chooses a strike, the acting vampire cancels their own and chooses again. | The dodge is built. New: the cancel. |
| Kraken's Kiss | W×1 | Strike: strength + 1, ranged. If the striker takes 4 or more damage this combat, they go to torpor. Superior: a press to continue, and once each round strike: steal 2 blood, ranged. | `strikeHandBonus`, the press rider, and `grantStealBloodStrike` (`cards.ts:756`) are built. New: the damage threshold, and "once each round this combat". |
| Reform Body | W×1 | If this vampire would be burned, they go to torpor instead. Superior: and gain 2 blood. Usable in torpor and while locked. | New: a "would be burned" window. |
| Blood of Acid | W×1 | At close range before strikes, one each round: during each strike resolution this round, the opposing minion takes environmental damage equal to what they inflict. Superior: aggravated. | New: damage dealt back. |

**Primal Instincts.** Offer the superior in `combat.beforeResolution`, only
to the acting vampire and only after both strikes are chosen. Clear their
strike, which spends its card and its cost, and return to the choose-strike
step for that side alone. "If a strike card is cancelled, the minion who
played it must choose a strike, which might come from another strike card"
(p. 31). If the canceled strike came from a card, the rest of that card is
canceled too [RTR 20040501]. The opponent's strike stands.

**Kraken's Kiss.** Keep a tally on the combat frame of damage that lands on
the striker, starting when the strike resolves: damage before it doesn't
count [LSJ 20010610], and damage from the same pair of strikes does. At 4,
send the striker to torpor through the same path as the Wooden Stake
(`sendStakedToTorpor`, `engine.ts:10446`), so Minor Boon and Undead
Persistence see it. The steal takes what's there from a minion with 1
[RTR 20010711]. The press is for the current round only [TOM 19960521].

**Reform Body.** `burnMinion` (`engine.ts:2664`) is called deep inside the
damage, diablerie, and effect code, so it can't stop to ask. Follow
`openGoingToTorpor` (`engine.ts:10524`): mark the vampire as about to burn,
settle, open a window for that vampire's controller, then burn or send to
torpor. Three callers need the mark:

- **Aggravated damage on a wounded vampire** (`applyResolvedDamage`,
  `engine.ts:15704`), as a combat card in combat and as a reaction outside
  it.
- **Diablerie**, before `commitDiablerie` (`engine.ts:2975`) starts, on all
  three paths: the action, a blocker's diablerie, and card effects. A saved
  victim means that the diablerie is unsuccessful: the diablerist gets
  nothing, and no blood hunt is called [LSJ 19970224].
- **An effect that burns the vampire** during another Methuselah's action.

It's **not** usable for a blood hunt [LSJ 20010814-4] [LSJ 20070417] or by
an uncontrolled vampire [LSJ 19970224]. See §5 question 9 for timing.

A vampire already in torpor stays there. Going to torpor from combat ends
the combat as usual.

**Blood of Acid.** The riskiest card in the bundle. Rulings:

- The damage is environmental [RTR 19970630] [LSJ 20020708], and
  environmental damage isn't counted by it [RTR 19970630].
- It applies even if the wielder goes to torpor [PIB 20150426].
- Prevention goes first to the strike damage, acting player first; then
  the opponent may prevent the acid; and "all damage is applied at once
  after all preventions" [ANK 20170427] [LSJ 20040805].
- The acid is "done after the strike damage is done", so one instantaneous
  prevention card can't cover both, though lingering prevention can
  [ANK 20200517-2].

The engine settles one packet at a time: prevention, then mending, then the
next packet (`resolveCombatDamage`, `engine.ts:15654`). So the ruling's
order has to be built:

1. Set a round flag on the wielder's side, with the aggravated bit.
2. When a strike resolution starts, open a batch. While the flag is on,
   packets in the batch finish prevention and then *wait*, unmended.
3. When the last strike packet has been through prevention, add up what's
   left on the wielder with the opposing minion as its source. If it's
   above 0, push one environmental packet of that size at the opponent
   (`source: null`), with its own prevention window.
4. Apply the whole batch: normal damage before aggravated for each minion
   (p. 32), then torpor for both.

Hold packets only when the flag is on, so every other combat keeps its
present behavior. Two acids don't loop, because step 3 counts only damage
with a source. Damage outside a strike, such as Carrion Crows, never opens
a batch. Additional strikes are new strike resolutions, so each gets its
own batch.

**Tests.**

- **Primal Instincts:** **not** offered to the opposing vampire, before the
  opponent chooses, or to a basic [aus] vampire. The canceled card is in
  the ash heap, its cost is spent, and its riders don't happen. The new
  strike can be any legal strike, a second Primal Instincts included if a
  copy is held.
- **Kraken's Kiss:** 3 damage: no torpor. 2 before and 3 after: no torpor.
  2 and 2 in later rounds: torpor. Prevented damage doesn't count. The
  steal is offered in later rounds, once each, and **not** at basic.
- **Reform Body:** burned by aggravated damage in combat: torpor, and 2
  blood at superior. As a diablerie victim: the diablerist gets no blood,
  no equipment, and no blood hunt. **Not** offered on a blood hunt, during
  the owner's own action outside combat, or for an ally. Without the card,
  the traces of a burn are unchanged.
- **Blood of Acid:** 3 inflicted with 1 prevented deals 2 back. The
  opponent can't dodge it. The wielder goes to torpor and the acid still
  lands. Both can go to torpor from one pair. A steal-blood strike deals
  nothing back. Crows damage deals nothing back. Two wielders: each deals
  back only strike damage, once. At superior, an opponent with 0 blood is
  wounded and not burned by 1 point. **Not** offered at long range, twice
  in a round, or after strikes are chosen. A one-shot prevention card used
  on the strike doesn't cover the acid.

## 2. Order and progress

| After wave | D | W | S | T |
| --- | ---: | ---: | ---: | ---: |
| Now | 63% | 62% | 68% | 61% |
| E1 | 70% | 70% | 72% | 66% |
| E2 | 72% | 72% | 74% | 71% |
| E3 | 84% | 80% | 82% | 83% |
| E4 | 93% | 87% | 90% | 90% |
| E5 | 94% | 91% | 96% | 93% |
| E6 | 94% | 92% | 96% | 97% |
| E7 | 99% | 93% | 96% | 98% |
| E8 | **100%** | 96% | **100%** | **100%** |
| E9 | 100% | **100%** | 100% | 100% |

- **Three decks are whole after E8**, before the riskiest wave.
- **Dependencies:** E2 needs E1 (Rurik names Ludmijla). E4 needs E2 for
  the Dragos test and the dual-card fix. E8 needs D8, and E5's Violet test
  needs D7's Bundi. Everything else can move.

## 3. Engine work, in order of risk

1. **A batched strike resolution** for Blood of Acid (E9). It changes the
   order in which damage is prevented and applied.
2. **A "would be burned" window** (E9), which turns three immediate burns
   into settled ones.
3. **An open look at every hand for one seat** (E8). A mistake here leaks
   hidden cards to bots or over the network.
4. **A strike put back to the choose step** (E9).
5. **Two windows for one combat mode** (E4), which also changes four
   built cards.
6. **`by` on every play** for the extra draws (E8), shared with D8.
7. **Capacity loss** (E5) and **a card effect that waits for the end of the
   strike resolution step** (E5).
8. **Prices:** the played type of a dual card, "not these types", and a
   waived cost (E2); an optional one-time discount (E3).
9. **A grant whose recipient decides** (E6), and **a promised "doesn't
   lock for the block"** (E7).

New event types (`CapacityReduced`, and any that E9 adds) must declare who
saw them in `src/engine/wire.ts`. A new combat step must be listed in
`settleCombat`, `combatDecision`, and `applyCombatPass`.

## 4. What this bundle doesn't do

- It builds no vampire outside the four decks. The 20 in §0.2 stay out.
- It opens no other clan.
- It doesn't build Bundi's two-kind strike or Infernal Pursuit. Those
  belong to D7 and D8.

## 5. Open questions and the answers in use

1. **Open Tzimisce groups 2–5, with the 5 vampires from outside the
   decks?** RECOMMENDED: yes. Both earlier openings did the same, and the
   gate admits only whole cards.
2. **Leave the other 20 ability vampires?** RECOMMENDED: yes, for a later
   wave, as with Brujah.
3. **Scrying of Secrets: what are "action cards that can be used to
   bleed"?** RECOMMENDED: cards of type Action with at least one mode that
   announces a bleed, at any level and whoever could play it. The card
   describes the card, not the vampire. Modifiers, equipment, and actions
   that only add bleed (such as superior Pulse) don't qualify.
4. **Violet Tremain: how long, and how low?** The card gives no duration
   and no floor. RECOMMENDED: permanent, never below 1, and at most −1 for
   each combat. Rulings on another capacity loss, Dual Form, say that it's
   "permanent" and still applies if the vampire returns to the uncontrolled
   region [LSJ 20051103], and that "a vampire's capacity can never be
   reduced below one" [RTR 19990712]. One per combat, because the sentence
   is a single condition checked at the end of combat. This last part is my
   reading; no ruling covers two big strikes in one combat.
5. **Bonecraft with first strike: when does the penalty start?**
   RECOMMENDED: after both strikes of the pair. The card says "after the
   current strike resolution step", and first strike only changes the order
   inside that step (p. 34).
6. **Do graft counters work after Dr. Morrow leaves play?** RECOMMENDED:
   yes. The sentence is about "an ally with any graft counters", and the
   rulings on two similar cards agree: Tegyrius's counters "continue to
   function even if Tegyrius leaves play" [LSJ 20010616], and Shatter the
   Gate's stay active after an ousting [LSJ 20100206-2].
7. **Can Dragos play a combat card that costs more than his blood?** There
   is a conflict. The rulebook: "Only a vampire with enough blood on them
   can play a card with a blood cost" (p. 8). The card: "Dragos does not
   burn blood to pay the cost of combat cards he plays." RECOMMENDED: yes.
   Card text beats the rulebook, and a ruling on Rayzeel's Song lists
   Dragos among the "effects that reduce the cost of the card"
   [ANK 20210226], so his cost to pay is 0.
8. **Is Blood of Acid's damage one packet for each strike resolution?**
   RECOMMENDED: yes. The card says "during each strike resolution", and
   [ANK 20170427] applies it once after all preventions.
9. **When can Reform Body be played?** Two conflicts:
   - Diablerie: "No effects can be used to interrupt the diablerie"
     (p. 35), against the card's own ruling that saving yourself makes the
     diablerie unsuccessful [LSJ 19970224]. RECOMMENDED: the ruling wins.
     Ask before step 1, so nothing is interrupted.
   - Outside combat it's a reaction card, played "in response to an action
     taken by a minion controlled by another Methuselah" (p. 12). The card
     lifts only "ready" and "unlocked". RECOMMENDED: don't offer it when
     the vampire would burn in its own controller's action, or outside any
     action or combat, such as by a master card.
10. **Neighborhood Watch Commander: what is "an unsuccessful action"?**
    RECOMMENDED: any action that ended without succeeding, blocked or
    ended by an effect, on anyone's turn, its own controller's included. An
    action that fizzles counts as successful [ANK 20210124], so it doesn't
    qualify.
11. **Pulse of the Canaille: a single look, or open for the turn?**
    RECOMMENDED: open for the turn, for the acting player only, including
    cards drawn later that turn. The card says "for the remainder of this
    turn, you may look".
12. **Who decides the burn on Pentex™ Loves You!?** RECOMMENDED: the chosen
    vampire's controller, because "the chosen vampire may burn". Fix The
    Rumor Mill the same way.
13. **Build Zara's Baali rush, with no Baali in the pool?** RECOMMENDED:
    yes. A vampire enters whole, and her press is live.

## 6. Playstyles and play-style lines

Add these when each deck reaches 100%, not before. In
`config/deck-playstyles.json`:

| Key | Style | Why |
| --- | --- | --- |
| `Sabbat Preconstructed\|Den of Fiends` | `turtle` | 26 reactions block with Auspex and Animalism, and 25 combat cards punish what's blocked. Deep Song ×4 is the only card that bleeds or rushes. |
| `Sabbat War\|Tzimisce` | `balanced` | Mostly singletons, with no plan that repeats: fights, votes, and a few bleeds. |
| `Third Edition\|Starter Kit Tzimisce` | `bruiser` | Body Arsenal ×3, Bonecraft ×3, and Rumble ×2 to start fights. |
| `Third Edition\|Tzimisce` | `bruiser` | Body Arsenal ×4, Starvation of Marena ×4, and Rumble ×3, with War Ghoul behind them. |

In `PRECON_STYLE` (`src/ui/deckimport.ts`). The bare `Tzimisce` line
already belongs to the V5 decks, so both legacy decks named "Tzimisce" need
a set key; without one, they would silently show the V5 line:

- `"Den of Fiends"`: "Sabbat wall — Eyes of Argus and Read the Winds block
  everything, and Chiropteran Marauder tears up whatever was blocked."
- `"Sabbat War|Tzimisce"`: "Sabbat elders with a trick for every fight —
  Body Arsenal and Chiropteran Marauder claw, Changeling slips past
  blockers, and old titles carry the vote."
- `"Starter Kit Tzimisce"`: "Rumble picks the fight, Body Arsenal wins it,
  and Bonecraft leaves the survivor too weak for the next one."
- `"Third Edition|Tzimisce"`: "Rumble and War Ghoul start fights that Body
  Arsenal and Starvation of Marena finish, while Raven Spies block."

Each line names a plan, which `tests/ui/newgame.test.ts` checks. Add a test
that the two "Tzimisce" decks and the V5 deck show three different lines.

## 7. Existing defects found while planning

1. **Dual cards are priced as both types.** Fixed in E2 (§8.2). Adana de
   Sforza paid 1 less for Rapid Change and Resist Earth's Grasp played as
   action modifiers.
2. **Aggravated-hands cards missed the window after strikes are chosen.**
   Fixed in E4 (§8.5): Claws of the Dead, Wolf Claws, Bone Spur, and
   Crossbreaker.
3. **The Rumor Mill's holder spends another Methuselah's vampire's blood**
   without asking them. Fixed in E6 (§8.7).
4. **A locked vampire that's already attempting to block couldn't use an
   unlock-and-block card** [ANK 20181122-2]. Fixed in E7 for all of them
   (§8.8).
5. **A card put on the victim by a strike lands before the other side's
   simultaneous strike is worked out.** Harmless until Bonecraft, whose
   strength loss now waits (E5, §8.6).

§8.3 lists the defects that building the waves turned up.

## 8. What was built

### 8.1 Wave E1 (December 23, 2026)

The opening admits exactly the 13 vampires in §0.2. All five built cards
are data, as designed.

- **Zara may rush any Baali, her controller's own included.** Her text
  doesn't say "controlled by another Methuselah".
- **Meshenka votes with a ballot,** like every priscus
  (`docs/ballots-design.md` §2).
- **Her discount had nothing to cut until E3.** Changeling was the only
  Vicissitude card in the pool, and it's free. She's tested with E3's paid
  cards in `tzimisce-combat.test.ts`.

### 8.2 Wave E2 (December 23, 2026)

**Where it is**

- **Types as played:** `costTypesOf` in `compile.ts` answers for a compiled
  card. `typesAsPlayed` in `derived.ts` answers for a card whose player
  decides: a Modifier/Reaction card such as Absolute Tyranny is a modifier
  for the acting minion and a reaction for any other (p. 12).
- **Prices:** `exceptCardTypes` and `waivesBlood` on `PlayCostMod`, read in
  `playCostModApplies` and `playCostFor`.
- **Conditions:** `whileReadyNamed` and `targetClanYounger` on
  `ConditionalStatic`, read in `conditionHolds`.
- **Radu Bistri:** `permanent.unlockGainIfInPlay`, an ability in the unlock
  phase. It works in torpor [LSJ 20011022].
- **Purchase Pact** is data, as designed. `requiresControlledTitle` already
  took a list.

**What differs from the design**

1. **The played type reaches further than the price.** The ruling says what
   the card is, so every question about its type now gets one answer: the
   window for cards played "as announced", the bars on modifiers, a delayed
   replacement, the card's frame, and Phased Motion Detector.
2. **Lay Low is a combat card when a combat is under way, and an action
   modifier otherwise** (p. 28). Its option and its offer now use the live
   price.
3. **Hide the Mind is bespoke too,** so it answers for itself: a combat card
   at basic, and an action modifier at superior.
4. **Hidden Strength's X is its cost** [LSJ 19970224]. It was charged as an
   effect when the card resolved, so no price change reached it. It's now
   priced and paid as the card is played, which lets Dragos play it free.
5. **"Younger" compares current capacity,** so a Discipline master counts.

**The bots** need no new score. Radu's gain, Zara's rush, the Pact's lock,
and the vote to burn it are kinds of options that they already score.

**Tests.** `tzimisce-data-wave.test.ts` (E1), `tzimisce-prices.test.ts`, and
`tzimisce-conditions.test.ts` in `tests/cards/`. All 11 cards are in the
fuzz game. No Baali is dealt there, so it never offers Zara's rush.

### 8.3 Existing defects found while building

| # | Defect | State |
| --- | --- | --- |
| 1 | The opposing minion's combat card used up a one-use discount (Focus the Blood) that belonged to another minion | Fixed: a play spends only a discount that priced it. A test failed without the fix |
| 2 | Decapitate superior and Emissary were offered on the printed price, not the live one | Fixed, with a test each in `brujah-antitribu-strikes.test.ts` and `vampire-votes.test.ts` |
| 3 | Monkey Wrench prints a blood cost of X, and the engine charges nothing | Not fixed. Read only |
| 4 | `costOf` doesn't tell `playCostFor` that a play redirects a bleed or needs superior, so the offer for a card under Narrow Minds or The Slow Withering may leave out a surcharge that the payment charges | Not fixed. Read only |
| 5 | Discounts don't reach the X on Kindred Coercion and Bloodlust | Not fixed. Read only |
| 6 | After a step that asked only some seats (ammunition, Rötschreck), every later step of that combat asked only those seats, because each step copied its order from the one before | Fixed in E4: `combatOrder` answers for every step that asks the whole table. Tested in `tzimisce-aggravated.test.ts` |
| 7 | An ability used after strikes are chosen didn't put the impulse back to the first seat (p. 8) | Fixed in E4, with the same rewind as the steps around it. A test failed without it |
| 8 | Kindred Coercion listed every set of up to X vampires as its own option. With 88 titled vampires in the fuzz game and 3 blood, that was over 100,000 options for each reactor, and seed 9 never finished. On a table with 12 voters and 8 blood, it was 3,796 for each reactor and level | Fixed after E4: it asks for X, then for the vampires one at a time, so the options grow with the number of vampires (`docs/vote-changing-design.md` §2). The card is back in the fuzz game, and seed 9 finishes, but none of the 12 seeds offers the card now. The proof is the option-count test in `tests/cards/vote-changing.test.ts` |
| 9 | "Its cost is not paid" (Direct Intervention) crashed the game when an ally had paid that cost with its last life and left play | Fixed in E6. Fuzz seed 17 found it. The ally stays burned: no rule says how to bring it back. Tested in `tests/engine/ally-dies-paying.test.ts` |
| 10 | Six cards read a vampire's printed capacity, not its current one | Fixed in E5 (§8.6) |
| 11 | A rescue moved its target even when the target had already left torpor | Fixed in E6 (§8.7) |
| 12 | Biothaumaturgic Experiment was offered when the vampire couldn't also pay for the retainer, didn't count as an employ action, and crashed if the retainer left the hand | Fixed in E6 (§8.7) |
| 13 | Touch of Valeren and Fifth Tradition: Hospitality could name a minion that "cannot be the target of other Methuselahs' actions" | Fixed in E6 (§8.7) |
| 14 | Unlicensed Taxicab's extra stealth was missing from an equip action that takes it from another minion [LSJ 20060222] | Fixed in E6, with a test |
| 15 | A cancel that says "its cost is not paid" (Direct Intervention) didn't give back the X blood of Kindred Coercion | Fixed: the X blood is part of what the play records as paid, as X pool already was. Tested in `tests/cards/vote-changing.test.ts` |
| 16 | Revolutionary Council listed every set of terms as its own option: 42,911 at a table of five with six Anarchs and four locations | Fixed with E7: it asks one question at a time (`docs/last-buildable-design.md` §4.1) |
| 17 | Second Tradition: Domain's block is offered to a prince with 0 blood, though it "cannot be played if the minion cannot afford to burn the blood" [ANK 20210226] | Not fixed. Confirmed by a run |
| 18 | A card played after a block resolves, before combat (Cats' Guidance; by reading, Forced Vigilance, Minor Irritation, and hand cards), is offered again before range in later rounds. Cardinal Sin isn't | Not fixed. Confirmed by a run for Cats' Guidance |
| 19 | A locked but awake vampire that plays Eagle's Sight's superior is unlocked by it, though the card doesn't say so | Not fixed. Read only |
| 20 | An action on another Methuselah's minion is undirected on some cards and directed on others (§8.7, "Which actions are directed") | Fixed on December 24, 2026: the target decides (§8.7). Tested in `tests/cards/directed-by-target.test.ts` |
| 21 | A card that prevents "damage from the opposing minion's strike" is also offered against environmental damage, such as a retainer's or Blood of Acid's. Seen on Skin of Steel, Leathery Hide, and Superior Mettle; at least 10 other built cards print the words | Not fixed. Confirmed by a run. It was there before E9 |
| 22 | A gun strike that Primal Instincts cancels still counts as a use of the gun, which only Glaser Rounds reads. No ruling found | Not fixed. Read only |

### 8.4 Wave E3 (December 23, 2026)

**Where it is**

- **Horrid Form, Starvation of Marena, and Plasmic Form** are data, as
  designed.
- **Breath of the Dragon:** `closeRangeOnly` on the `selfDamage` rider.
- **Meld with the Land:** `unlockOpponent` on `strikeCombatEnds`, read where
  a "combat ends" strike resolves.
- **Inner Essence:** the primitive `combatCostCredit` adds a `PlayCostMod`
  with `optional`, the name of the card that gave it. Prices leave such a
  modifier out unless the play uses it (`withCostCredit` in `derived.ts`).

**How Inner Essence's choice works.** `playsOf` in the engine lists each
play. When the discount makes a play cheaper, or possible, it lists it again
with `:credit` at the end of its id and "(using Inner Essence)" in its label.
A free card gets no second option.

**A canceled card gives the discount back.** An optional cost reducer's
"effect is not used" if the card is canceled (p. 8). The card's own price,
with the discount, stays paid (p. 16).

**The bots** need no new score. The cheaper option already scores higher.

**Tests.** `tests/cards/tzimisce-combat.test.ts` has the wave, and
Meshenka's and Jane Sims's prices on its cards.
`tests/ai/tzimisce-scoring.test.ts` has the bots' use of the discount.

### 8.5 Wave E4 (December 23, 2026)

**Where it is**

- **Two windows:** `combatWindowsFor` in `compile.ts` gives every mode with
  aggravated hands both steps. `handStrikeChosen` is the one test for the
  later step, for cards and abilities alike. Bundi's strike counts as a hand
  strike.
- **Chiropteran Marauder:** `bloodCost` on `handStrikesAggravated`. It's an
  effect, so no reducer touches it, and the card isn't offered to a vampire
  who can't burn the blood [ANK 20210226].
- **Lambach, Lady Vadislava, and Crossbreaker:** `aggravatedForBlood` says
  whether it's once each `round` or `combat`.
- **Laika:** `permanent.strikeForBlood`. Her strike has the gates of a weapon
  strike and isn't one, so a bar on weapons or equipment doesn't reach it.

**What differs from the design**

1. **The step asks fewer seats than "every seat".** It asks each one whose
   deck could hold a card for it, or who has an ability to use (shape B in
   `meialua-ideas-design.md` §2.2). It no longer opens on what a hand can
   play now. Rötschreck and ammunition follow the same rule.
2. **Bone Spur's superior gets both windows too.** It lasts the combat, and
   its ruling is the same.
3. **Two engine defects** came up: §8.3, rows 6 and 7.

**The bots.** They don't make hands aggravated at long range, against an
ally, against a chosen dodge or "combat ends", or with their last blood. To
see the third, the combat view has `myStrikeStopped`. Laika buys her strike
at long range, or when it does more than her hands, and never with her last
blood.

**The table.** The row of playable cards is now drawn after strikes are
chosen.

**Tests.** `tests/cards/tzimisce-aggravated.test.ts` runs the same checks on
each of the cards, old and new. `tests/engine/deck-gated-windows.test.ts`
has the step, and `tests/ai/tzimisce-scoring.test.ts` has the bots. Scripted
traces skip the step when nobody can do anything but pass
(`tests/engine/fixtures.ts`). `tzimisce-prices.test.ts` gained a test that
E2 left out: another Methuselah's War Ghoul doesn't use up Szlachta
Assistant's discount. It fails without E2's fix.

### 8.6 Wave E5 (December 23, 2026)

**Where it is**

- **Bonecraft and Fleshcraft** are `strikeAttachToVictim` with a fixed
  damage. `strengthAfterStep` marks Bonecraft's strength loss as pending on
  the combat, and the mark goes when the strike resolution step ends. The
  burn action is `vulnerableTo` with `bearerOnly` and a price.
- **Dr. Morrow:** `grantedAction` with `do: "addCounterToAlly"`. What the
  counter does is `COUNTER_STEALTH` in `derived.ts`, read off the ally, so
  it outlasts him (§5, question 6).
- **Violet Tremain:** the static `handStrikeCapacityLoss` notes the vampire
  as the damage lands, and the `CapacityReduced` event applies the loss as
  the combat ends. `capacityOf` subtracts it, never below 1.
- **Sascha Vykos:** `permanent.combatTorporHandSize` asks after a vampire in
  combat with Sascha goes to torpor.

**What differs from the design**

1. **Not every reader of capacity went through `capacityOf`.** Six cards
   read the printed number: Banishment, Cardinal Benediction, Brujah Debate,
   Cave of Apples (twice), Pit of Contemplation, and Carver's Meat Packing
   and Storage. They now read the current one (p. 11), so a Discipline
   master that adds capacity counts there too. The table also shows the
   current number.
2. **Strength never goes below 0** for any minion, because it's "the amount
   of damage a minion inflicts" (p. 44). A strike at +1 damage by a minion
   whose strength would be −1 does 1. No ruling covers this case.
3. **Sascha's use for the turn is spent by saying yes,** not by being asked.

**Tests.** `tests/cards/tzimisce-marks.test.ts`.

### 8.7 Wave E6 (December 23, 2026)

**Where it is**

- **Pentex™ Loves You! and The Rumor Mill:** `recipientDecides` on
  `lockGrant`. The lock writes a grant on the action
  (`grantBurnForBleed`, `grantBurnForIntercept`), and the chosen vampire's
  controller gets the option `burn:bleed:<minion>` or
  `burn:intercept:<minion>`, once for each lock.
- **Local 1111:** `others` and `actorSect` on the `addBlood` granted action.
- **Root of Vitality:** the effect `actionRescue` announces an action of the
  kind `rescue` with no default cost, so cards that read "a rescue"
  (Catacombs, Minor Boon) see one. The superior is
  `actionAddBloodToVampire` with `alliesOnly`.
- **Jack of Both Sides:** `playFromHand` with `costCut`, which hand play
  already had.

**What differs from the design**

1. **Pentex's burn comes up during a block attempt too,** and is gone once
   the action resolves.
2. **A new kind of option, not an ability.** The burn belongs to the vampire,
   and it has to be there after the location leaves play.
3. **Jack's option carries the rest of the price** (`more`), because the
   equipped card is paid for as the action resolves. The button, the toll
   gate, and the bots all add it.
4. **It's an equip or employ action** [TOM 19960130], so what rewards one
   works: Herbert Westin draws, NRA PAC and Leather Jacket unlock the
   vampire, and Unlicensed Taxicab adds its stealth. Biothaumaturgic
   Experiment gets the same reading.
5. **The announcement names the hand card** (`playsCard`), and the log says
   it. The card's id isn't shown.
6. **A target is checked again at resolution.** A vampire that has left torpor
   isn't rescued [ANK 20210124], and Local 1111 gives nothing to one that has
   gone to torpor or left the Sabbat.
7. **Torpid Blood's +1 blood still applies to Root of Vitality.** It isn't
   part of the default cost that [ANK 20181017] removes.

**Which actions are directed** (owner, December 24, 2026). An action is
directed because of its target, not because of a printed Ⓓ, which is only a
reminder. It's directed if it targets another Methuselah, or a minion or card
that they control (p. 25, and the glossary). If the acting minion's controller
controls the target, it's undirected. Rulings agree: "undirected if you control
the target, directed at the controller of the target otherwise" (Renewed Vigor
[PIB 20121210], Mylan Horseed [PIB 20121028]).

- **One helper decides.** `aimOf` in `engine.ts` takes what the action targets,
  for action cards and for actions that a card in play grants. No spec says
  "directed" or "undirected". A card has to pass its target: `targetMinion`,
  `targetMinions` for several, `targetPermanent`, or `targetSeat`.
- **Who controls a card on a minion.** The minion's controller does (p. 16), so
  the action to burn it is directed at them, whoever played it, and undirected
  on your own minion (Lunatic Eruption [LSJ 20010328]). A master is its
  player's (p. 9, Haven Uncovered). So is a location on a minion
  [LSJ 20090324], and a card that says "you still control this card"
  (`playerKeepsControl`). `seatTargetedThrough` answers this. The entry's own
  `controller` is still the player, because ash heaps and payoffs read it.
- **Several Methuselahs.** An action that targets the minions of several is
  directed at all of them, and they may block clockwise: Esbat, Patshiv, and
  Taunt the Caged Beast [ANI].
- **"An action directed at a minion you control"** is `minionsDirectedAt`.
- **Still undirected:** an action that targets an ash heap (glossary,
  [LSJ 20010627]), such as Psychophagia, and every political action (p. 26).
  Shroud of Decay [OBL] is directed at the prey, because it also burns their
  pool (`docs/ash-heap-design.md` §5).

These changed: Touch of Valeren, Fifth Tradition: Hospitality, Precognizant
Mobility, Saulot's Healing Touch, Esbat, Patshiv, Taunt the Caged Beast, and the
actions on Pulled Fangs, Bonecraft, Fleshcraft, Heartblood of the Clan,
Darksight, The Haunting, Shattered Mirror, and Sculpt the Flesh. Six cards print
Ⓓ and were announced as undirected by mistake: Entrancement, Far Mastery,
Graverobbing, Puppet Master, Slaughtering the Herd, and Revelations.

Tested in `tests/cards/directed-by-target.test.ts`.

**The bots.** They feed and rescue only their own minions, and put a graft
counter only on a rival's ally that has none. They lock Pentex™ Loves You!
for their own bleed, and The Rumor Mill for their own unlocked vampire that
can't reach a rival's action. They never burn the last blood for +1 bleed or
to remove Bonecraft. To see whom an action helps, an option carries
`onTarget`.

**Tests.** `tests/cards/tzimisce-feeders.test.ts`,
`tests/cards/action-time-locations.test.ts` (The Rumor Mill), and
`tests/ai/tzimisce-scoring.test.ts`. All nine cards of E5 and E6 are in the
fuzz game, but its 12 seeds rarely reach them. A tally on December 23, 2026
found that Dr. Morrow was offered in 10 seeds and used once, Sascha Vykos was
offered and used in 3, and Pentex™ Loves You! was offered once and not used.
The other six were never offered, so the scenario tests are what cover them.

### 8.8 Wave E7 (December 23, 2026)

**Where it is**

- **Read the Winds:** the basic is the effect `waiveBlockLock`, which puts
  the vampire on the action's `noBlockLock` list. `lockBlockerForBlocking`
  reads it when the block succeeds. The superior is
  `unlockAndAttemptBlock`, as designed.
- **Cardinal Sin: Failure of Mission:** the effect `attachToBlockedActor`,
  in the first round's window after the block. The blocked vampire's
  conditions are `party` terms, with a new `untitled`.
- **Neighborhood Watch Commander** is bespoke (`neighborhoodWatchCommander`
  in `cards.ts`). A use writes the card's name on the action, so the limit
  holds for every copy at the table.
- **One question for every "unlock and attempt to block":**
  `unlockAndBlockUse` in `derived.ts`. It answers "start" for a vampire that
  may attempt, "underWay" for a locked vampire whose attempt is in progress
  [ANK 20181122-2], or no. An attempt in progress gets the unlock and the
  intercept, and no second attempt.

**What differs from the design**

1. **The shared question changed other built cards.** Second Tradition:
   Domain, Eluding the Arms of Morpheus, Sense the Savage Way, Sentry Signal
   basic, One With the Land superior, Eyes of the Wild, Dogged Pursuit, Black
   Sunrise, Organized Resistance, and Under Siege can now be used during the
   vampire's own attempt. They're refused to a seat that decided not to block
   (p. 25), and to a vampire that can't attempt [LSJ 20010714-2]. Eternal
   Vigilance, Trophy: Domain, and Guard Duty gained only the first part.
   Special Report unlocks a locked vampire that's already attempting, and
   isn't offered to a locked one while minions can't unlock. Eagle's Sight's
   superior is refused after a decision not to block, or when the vampire
   can't block [RTR 19950413] [RTR 20020501].
2. **Under Siege works on an unlocked vampire too,** during an attempt or
   before one: it "can be used for intercept even if the vampire is already
   unlocked" [PIB 20150216].
3. **Cardinal Sin asks for the first round.** The window after the block is
   offered again in later rounds (§8.3, row 18), and "before combat begins"
   is over by then.

**The bots** use the Commander on a rival's vampire and never on their own.

**Tests.** `tests/cards/tzimisce-blocks.test.ts` has the wave and the older
cards on both sides of the question.

### 8.9 Wave E8 (December 23, 2026)

**Where it is**

- **The extra draw:** every minion's play is recorded beside its replacement
  as a `PlayedBy`: who played it, whether as the acting minion, its types as
  played, and the Disciplines that its mode requires. `replaceBonusDraw` is
  now a filter over those, and `offerReplaceBonus` asks each card on the
  minion whose filter matches. Learjet's is `acting`, Count Vladimir
  Rustovitch's is the combat type, and Duality's is Vicissitude.
- **The werewolf bonus:** `inCombatWith.tag` on `ConditionalStatic`.
- **Pulse of the Canaille:** `handsOpenTo` on the turn frame, read by
  `openHandsFor`. `openAllHandsTo` in the engine records what was seen when
  the action resolves, and again as the turn ends.
- **Scrying of Secrets:** the effect `lookAtTargetLibrary`. The question is
  the choice `libraryLook`, asked of the looking seat only. `canBleed` on a
  handler says which action cards can be used to bleed.

**What differs from the design**

1. **"Discard down" isn't Learjet's "discard afterward".** The two vampires
   discard only if the hand is over its size. A held replacement lowers that
   size (`docs/held-hand-size-design.md`), so a hand that's waiting for one
   still discards.
2. **Learjet and a vampire's own ability can both ask** about one card. Each
   gives its own draw.
3. **Scrying of Secrets isn't offered against an empty library.** No ruling
   says so for a library. Cards that use a crypt "cannot be played when the
   target crypt is empty" [RTR 20000501] [LSJ 20070411-2], and this follows
   them.
4. **The Hard bot's search doesn't use the seven names.** `redactFor` blanks
   every library for every seat, so the search sees blanks and leaves the
   question to the policy. A card that the seat saw is named to it once the
   card is drawn.

**Who sees what** is tested in `tests/cards/tzimisce-hidden.test.ts` (each
seat, a spectator, and what goes over the network),
`tests/ai/information-boundary.test.ts`, and `tests/ai/tzimisce-hidden.test.ts`
(the bots, and the copy that the Hard bot searches).

**The bots** answer the new questions with the scores that they had. They
prefer Pulse's superior to its basic, because they hardly use what they see
in a hand.

**Other tests.** `tests/cards/tzimisce-draws.test.ts` has the extra draws.
Every card of both waves is in the fuzz game, but its normal deal rarely
reaches them: in seeds 1, 5, and 8, only Vladimir's draw was offered, once. On
December 23, 2026, eight of the seeds were also run once with the five library
cards on top of each library. All five were played, along with the
Commander's damage, Cardinal Sin's granted actions, and Scrying of Secrets'
question, and no invariant failed.

**Three decks are whole:** Den of Fiends, and Third Edition's Tzimisce and
Starter Kit Tzimisce. Their playstyles and play-style lines are in (§6).
Sabbat War's Tzimisce waits for E9.

### 8.10 Wave E9 (December 23, 2026)

**Where it is**

- **Primal Instincts:** the effect `cancelOwnStrike`. A strike records what it
  gave as it was chosen (`Strike.gifts`), and `takeBackStrike` returns all of
  it: presses, maneuvers, additional strikes and their limit, and the Aim.
- **Kraken's Kiss:** `torporAfterDamage` on the strike, which becomes a
  `damageWatch` entry on the combat when the strike resolves. Its torpor goes
  through `sendStakedToTorpor`, as the Wooden Stake's does. The steal is a
  granted strike with `eachRound`.
- **Reform Body:** the window `burning`. `wouldBurn` in the engine marks the
  vampire (`burnPending`), `openBurning` asks, and `finishBurn` or
  `replaceBurn` settles it. `burnNow` skips the question.
- **Blood of Acid:** the effect `returnStrikeDamage`, `damageReturned` for the
  round, and `strikeBatch` for one strike resolution (`settleStrikeBatch`).
  A combat without the card never has a batch, and applies each item as its
  prevention ends, as before.

**When the burning window opens.** Only for the vampire's controller, only when
their hand, library, or a card that stores cards for them holds a card that
could replace the burn, and only when the vampire has its Discipline. All of
that is public or is the same for a card in the hand and in the library, so the
pause doesn't show who holds the card.

- In a combat it's a combat card, for the two combatants only (p. 28).
- Outside a combat it's a reaction, in another Methuselah's action (p. 12).
- An action whose success burns somebody waits at the step `burning`, then
  goes on in its usual order.

**What differs from the design**

1. **A blocker's diablerie never opens the window.** It happens in the action
   of the victim's own controller (leaving torpor), and §5 question 9 rules
   that out. The other two paths, the action and card effects, do.
2. **Damage that a vampire can pay for burns its blood first** (p. 32), then
   the window opens for the point that would burn him. So he goes to torpor
   with 0 blood, or 2 at superior.
3. **A vampire who fights on under Undead Persistence** stays in the combat
   after he's saved, and goes to torpor when it ends, as that card says.
4. **The action succeeds even when its diablerie is stopped.** Stealing Years
   still attaches.
5. **"Burn a vampire in torpor to gain 1 life"** (Nephandus) and the like give
   nothing when the vampire is saved: no burn, no gain.
6. **Anathema's pool isn't held back.** Its text joins the two with "and". A
   saved vampire with no blood left is then burned by Anathema's own effect,
   and can be asked again.
7. **Flesh of Marble counts damage that's waiting** as already inflicted, so
   it also stops the acid. That's the "lingering" prevention of
   [ANK 20200517-2].

**Built cards whose path changed,** with the same result when no window opens:
Cloak of Blood, Stealing Years, Amaranth, Decapitate, Amam the Devourer,
Gregory Winter, Nephandus, and every effect that burns a vampire. Two equal
granted strikes are now one option, where they had the same id twice.

**The bots.** Both take Reform Body, at superior when they can. They play Blood
of Acid against a minion with a strength of 2 or more, and never with their
last blood. The policy never cancels its own strike: that pays only with a
better strike in hand, and it doesn't plan two plays ahead.

**Fuzz games with real decks.** `tests/engine/fuzz-decks.ts` plays the
bundle's four decks at one table, with every vampire ready, under the
invariants and limits of the other seeds. Seeds 25, 138, and 252 each played all
four E9 cards, and print a tally. Since Bundle H's wave H2 the three files play
seeds 700, 821, and 980 instead. Before the first three were chosen, seeds 1 to
540 ran once:

- 22 of the first 360 failed on Violet Tremain's capacity loss. The engine was
  right, and the check's own count didn't know the event `CapacityReduced`.
  With that fixed, all 540 pass.
- 8 seeds were reloaded from a save in the middle of both new steps, and
  replayed from their commands. Each ended the same.
- Vampires whose ability is only a number or a permission, such as Anton, are
  in play and never offered.

**Tests.** `tests/cards/tzimisce-kernel.test.ts` and
`tests/ai/tzimisce-kernel.test.ts`.

**All four decks are whole.** Sabbat War's Tzimisce has its playstyle and its
play-style line (§6). The chooser lists the Starter Kit as a half deck.
