# Bundle D — Brujah (Camarilla)

Status: **APPROVED** (owner, 2026-12-18; §5.1). D1 is built (0.13.33,
§6), D2 (0.13.34, §7), D3 (0.13.35, §8), D4 (0.13.36, §9) and D5
(0.13.37, §10) and D6 (0.13.38, §11). D7 is built (0.13.81,
§13). D8 is built (0.13.82, §14), which finishes the bundle: both decks
are at 100%.

## 0. The decks and what is left

Bundle D is two legacy precons (`docs/precon-bundles-plan.md` §2). Since
that plan was written, other waves built 3 of its library cards, so **31
distinct cards are left**: 18 vampires and 13 library cards. Five of the
vampires print no ability and come in free with the clan opening (§0.2),
so **26 cards need building**: 13 vampires and 13 library cards.

| # | Deck | Set | Now | Copies left |
| --- | --- | --- | ---: | ---: |
| C | Brujah | Camarilla Edition | 76% | 21 |
| K | Brujah | Keepers of Tradition | 75% | 22 |

"Now" counts crypt and library copies together. **Both crypts are
entirely legacy Brujah**: C uses groups 2–3 and K uses group 4. That is
why every crypt copy is still missing.

Re-derive with the scan in `precon-bundles-plan.md` §5, filtered to these
two decks. Card text is from `data/vtes-raw.json`, and rulings are from
`src/cards/rulings.json`.

### 0.1 Why the bundle starts with the opening

Unlike Bundle F, no library card here needs a vampire that only the
opening admits. Brujah is already a pool clan through V5, so every
Potence, Celerity and Presence card is live today. The opening comes
first because **neither deck has a single vampire in the pool yet**, so
neither deck can reach 100% without it. Building the vampires early
lets each later wave test them in a real crypt.

### 0.2 The clan opening

One entry in `config/crypt-groups.json` (the 2026-11-08 "one clan at a
time" ruling): **Brujah groups 2–4.** Deck C uses groups 2–3 and deck K
uses group 4.

The builder's `widenedCrypt` gate admits only **whole** vampires (text
that is a single sentence with no colon, or a card flipped in
`config/supported.json`). So the opening admits exactly the 12 that print
no ability:

- **In these decks (5):** Allison Maller (G3), Brachah (G2), Pug Jackson
  (G3, primogen), Raziya Samater (G2), Garret (G4).
- **Not in these decks (7):** Arnold Simpson (G3), Clifton Derrik (G4),
  Hezekiah Rutledge (G4), Jeremy MacNeil (G3, base), Mazz (G3), Steve
  Booth (G3), Tayshawn Kearns (G3).

**Crypt goes up by 12.** Every discipline they carry is already in
`DISCIPLINES`, and `"Brujah"` is already in `CLANS`, so this needs no
vocabulary entry.

The other 31 vampires in those groups print an ability (counting
advanced versions separately). The gate keeps them out until a wave
builds them. This bundle builds the 13 that are in the two decks (§1).
The other 18, such as Count Germaine, Jaroslav Pascek, Juggler and Tyler,
stay out (§4, §5 question 7).

### 0.3 Inert checks (CLAUDE.md, "whole and still inert")

Checked against the tree at 0.13.31:

- **Vasilis:** "all Giovanni get +1 bleed when bleeding a Methuselah who
  controls a ready Brujah." The pool now holds **6 Giovanni**, and Brujah
  are pool vampires. Live. (Harold Zettler's F2a note said there were no
  Giovanni then. That note is now stale.)
- **Constanza Vinti** (ready Ventrue), **Reginald Moore** (Tremere and
  Tremere antitribu), **Tomaine** (a ready Sabbat vampire) and **Volker**
  (primogen): every clan, sect and title they read is in the pool. Live.
- **Phased Motion Detector:** reads action modifiers that require
  Chimerstry, Obfuscate or Obtenebration. Obfuscate modifiers are in the
  pool. Live.
- **Illegal Search and Seizure:** needs a weapon that costs more than 2
  pool, inflicts aggravated damage, or inflicts more than 3 damage. The
  pool has them (AK-47, Assault Rifle, Combat Shotgun, Flamethrower,
  Submachine Gun, Talbot's Chainsaw and others). Live.
- **Anathema:** requires a prince or justicar. The pool has both. Live.

## 1. The cards by mechanic

Decks are shown as `deck×copies`, using the letters in §0. The "Needs"
column is the printed text in short. "Built?" is what a grep of the tree
at 0.13.31 suggests. Each wave's own design section checks it against
the code and quotes the full text and the rulings before it is built.

### Wave D1 — the opening and the data vampires (4 vampires, plus the 12 free)

A wave with no new engine code, if each "Built?" holds.

| Card | Clan | Decks | Needs | Built? |
| --- | --- | --- | --- | --- |
| Gwendolyn (G2) | Brujah, Inner Circle | C×1 | +2 bleed. | Yes: flat statics, and the `innerCircle` title exists. |
| Reginald Moore (G4) | Brujah, primogen | K×2 | +1 strength against Tremere and Tremere antitribu; can't block or rush them. | Yes: built for hand play (`hand-play-design.md` §12.10.4). |
| Adana de Sforza (G4) | Brujah, Inner Circle | K×2 | Combat cards cost her 1 fewer blood. +2 bleed. | Likely: Eye of Hazimel, Morbidity and Terror Frenzy have the combat-card cost shape. |
| Jann Berger (G4) | Brujah, prince | K×2 | Cards requiring Potence cost him 1 fewer blood. +1 bleed. | Likely: the Path cards have the "cards requiring X cost fewer" shape. |

If Adana or Jann turns out to need new code, it moves to D2.

### Wave D2 — "while a Methuselah controls a ready X" (3)

One new condition serves all three: **a Methuselah controls a ready
vampire of a given clan or sect.**

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Constanza Vinti (G2), prince | C×1 | +2 bleed when bleeding a Methuselah who controls a ready Ventrue. | Bleed bonus yes; the condition is new. |
| Vasilis (G2) | C×1 | While ready, all Giovanni get +1 bleed when bleeding a Methuselah who controls a ready Brujah. | Harold Zettler's Giovanni aura, plus the new condition. |
| Tomaine (G4), primogen | K×2 | While ready, and your prey controls a ready Sabbat vampire, your prey gets +1 hand size. | Aristotle's `handSizeEachSeatWhileReady` is close; "your prey" and the condition are new. |

### Wave D3 — who may block, and what blocking costs (3)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Speed of Thought | C×1 | [cel] Bleed. Ignore any bleed past 1. Minions without Celerity can't block. [CEL] Minions without superior Celerity can't block. | The cap is built (Quick Jab, Contingency Planning). A block gate by discipline is new. |
| Volker (G2), prince | C×1 | Can't attempt to block primogen. | Reginald's block bar filters by clan; a filter by title is new. |
| Dónal O'Connor (G2), prince | C×1 | Any vampire blocking him burns 1 blood, before combat begins, if any. | **New.** See below. |

**Dónal is not Dominion's `blockToll`.** A toll is a cost to *attempt* a
block, so a vampire with no blood can't pay it. The rulings say
otherwise for Dónal: "An empty blocking vampire may still block" [TOM
19951215-1], and the blood is burned "immediately upon successfully
blocking … regardless of whether combat begins" [RTR 19960530]. So it is
an effect of a successful block, not a cost. This is the lesson "READ
THE RULINGS BEFORE CHOOSING THE TYPE" (`cancel-in-combat-design.md`).

### Wave D4 — referendums and blood hunts (3)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Anathema | C×1 | Requires a prince or justicar. Passing puts it on a chosen ready vampire. If that vampire's blood is reduced to 0 in combat, burn it, and the opposing minion's controller gains pool equal to its capacity. | The political attach is built; the trigger is new. |
| Finding the Path | K×2 | Choose at least half of the Methuselahs. Passing means each chosen one burns 1 pool, and each other one gains 1. | A seat set chosen with a minimum size is new (§5 question 3). |
| Theo Bell (G2) | C×1 | May enter combat with any ready minion controlled by another Methuselah as a Ⓓ action. If you control a ready prince or justicar, blood hunts can't be called on him. | The rush is built (`rushCrypt`, Theo Bell G6). `noBloodHunt` is built (Archon); its condition is new. |

Anathema's rulings: the vampire burns when its blood reaches 0 "regardless
of the source of the loss", but not for entering combat with 0 blood:
"there must be an actual blood loss" [RTR 19980623].

### Wave D5 — handling equipment (4)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Herbert Westin (G4) | K×2 | You may draw 1 card after he performs a successful equip action, then discard down. | New hook. |
| Nod | K×1 | Master: trifle. Going clockwise from you, each Methuselah may rearrange the equipment on their ready minions. | New. Ruling: choose a destination for each equipment, then move it all [ANK 20190717-1]. |
| Phased Motion Detector | K×1 | When a vampire plays an action modifier requiring Chimerstry, Obfuscate or Obtenebration, the bearer gets +1 intercept, even if intercept is not needed yet. One per minion. | `evenIfNotNeeded` is built; the trigger is new. Ruling: once per action [ANK 20230116]. |
| Illegal Search and Seizure | C×1 | Master. Burn a weapon that costs more than 2 pool, or that inflicts aggravated damage or more than 3 damage with a regular strike. Its bearer takes 1 unpreventable damage. | The weapon filter is new. A weapon's damage is what it would do "against a generic opponent" [RTR 19980623]. |

### Wave D6 — uncontrolled regions and locations (3)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Menele (G3) | C×1 | During your unlock phase, you may move 2 blood from him to a younger vampire in your uncontrolled region. +1 bleed. | Unlock-phase moves are built (the hunting grounds), and so is moving blood to an uncontrolled vampire (Wasserschloss Anif). The pairing may be new. |
| Cairo International Airport | C×1 | Master: unique location. Any minion you control may burn 1 blood on an uncontrolled minion in your prey's uncontrolled region as a Ⓓ action. | New target zone. |
| Rampage | C×1 | [pot] Ⓓ Burn any location. If you control it, this is a +1 stealth action. | Burning a location is built (Arson); the stealth condition is new. |

### Wave D7 — armor and weapons (built, §13)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Flak Jacket | C×1 | The bearer may prevent 1 damage each combat. | Built in 0.13.81 (§13.2). |
| Bundi | K×2 | Melee weapon. Strike: hand strike at +1 damage, which is both a hand strike and a melee weapon strike. The bearer may prevent 1 damage from each melee weapon strike against them. | Built in 0.13.81 (§13.4). |
| Wooden Stake (built, wave 138) | C×1 | Melee weapon. Strike: strength damage. If it inflicts more than 1 damage on an opposing vampire in one combat, that vampire goes to torpor, the Stake moves to them, and they don't unlock as normal while they stay in torpor. | Yes (`brujah-antitribu-design.md` §10.9). Rulings: the no-unlock effect stays if the Stake is later burned or moved, and if the vampire can't have equipment, the Stake is burned but the effect still applies [LSJ 19980831]. |

### Wave D8 — strikes and the combat loop (built, §14)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Akram (G2), primogen | C×1 | Once each turn, after combat, if he and the opposing minion are both still ready, he may burn 1 blood to begin another combat with that minion. | Built (§14.2). Ruling: a new combat drops any "after combat" effects except unlocks [LSJ 19980109] [RTR 20020501]. |
| Stutter-Step | C×1 K×4 | [cel] Strike: dodge. [CEL] Strike: hand strike and dodge, at close range only; not as an additional strike, and no additional strikes this round. | Built (§14.3). Ruling: it can't be used if only hand strikes or only dodges are allowed [LSJ 20010919]. |
| Infernal Pursuit | C×1 | [cel] Press. [CEL] For the rest of combat, each time you replace a card (this one included), draw 1 more and discard down to hand size. | Built (§14.4). Rulings: the discard need not be a card just drawn [TOM 19950924]; if cancelled as played, only one card is drawn [LSJ 20021022]. |

## 2. Order

1. **D1** opens the clan and admits 16 vampires (12 free and 4 built).
2. **D2, D3, D4, D5, D6** in that order, each with one or two small new
   sentences.
3. **D7 and D8** last. Both need new combat kernel work (a two-kind
   strike, the Stake, a repeated combat), and both touch the same combat
   code as Bundle C wave 138, which a separate session builds. They wait
   until that wave is merged, as F9 waited for wave 137.

Both decks reach 100% only when D8 is built, because Stutter-Step is in
both.

## 3. Engine work this bundle needs

Expected, before each wave's own check of the tree:

- **A "controls a ready X" condition** for bleed, aura and hand-size
  statics (D2).
- **A block gate by discipline level** (D3, Speed of Thought) and **a
  block bar by title** (D3, Volker).
- **An effect on a successful block** that burns the blocker's blood,
  with no gate on the attempt (D3, Dónal).
- **A trigger when an attached vampire's blood is reduced to 0 in
  combat** (D4, Anathema).
- **A chosen set of seats with a minimum size** (D4, Finding the Path).
- **A condition on `noBloodHunt`** (D4, Theo Bell).
- **A draw after a successful equip action** (D5, Herbert), **moving
  equipment between your ready minions** (D5, Nod), **an intercept
  trigger on discipline-requiring modifiers** (D5, Phased Motion
  Detector), and **a weapon filter by cost and damage** (D5).
- **A Ⓓ action that targets the prey's uncontrolled region** (D6, Cairo).
- **A strike that is two kinds at once** (D7 Bundi and D8 Stutter-Step),
  **prevention per melee weapon strike** (D7), and **the Stake's torpor,
  transfer and no-unlock flag** (D7).
- **A repeated combat after combat** (D8, Akram) and **a replacement-draw
  rider for the rest of combat** (D8, Infernal Pursuit).

## 4. What this bundle doesn't do

- It builds no vampire outside the two decks. The other 18 ability
  vampires in Brujah groups 2–4 stay out until a later wave builds them.
- It opens no other clan.
- It changes nothing in Bundle C's Sabbat War wave.

## 5. Questions for the owner

1. **May I open Brujah groups 2–4?** This admits the 12 vampires listed in
   §0.2 right away, 5 of them in these decks. Everything else waits for
   its wave.
2. **Is the wave order in §2 right**, including D7 and D8 waiting for
   Bundle C wave 138?
3. **Finding the Path, "at least half of the Methuselahs in the game".**
   My reading: with an odd count, round up, so 5 Methuselahs means at
   least 3, because 2 is less than half. Ousted Methuselahs aren't "in the
   game". Is that right?
4. **Speed of Thought, "minions without Celerity cannot block".** My
   reading: this bars allies and retainers too, since they have no
   disciplines. At superior, a vampire with basic Celerity is barred as
   well. Is that right?
5. **Dónal O'Connor.** My reading, from the two rulings in D3: any vampire
   may block him, even one with no blood. On a successful block, it burns
   1 blood (or burns nothing if it has none), and combat goes ahead as
   usual. Is that right?
6. **Wooden Stake.** My reading: "more than 1 damage … in a given combat"
   adds up the Stake's own damage over the whole combat, after
   prevention, and counts only damage the Stake inflicts. Is that right?
7. **The other 18 vampires** in Brujah groups 2–4 (Count Germaine,
   Jaroslav Pascek, Juggler, Tyler and others). Leave them for a later
   wave?
8. **Playstyle.** When both decks reach 100%, which bot playstyle should
   they get in `config/deck-playstyles.json`? I can propose one after D8,
   as Bundle F did.

### 5.1 The owner's answers (2026-12-18)

The owner approved all eight readings as written:

1. Open Brujah groups 2–4. Done in D1.
2. The wave order stands. D7 and D8 wait for Bundle C wave 138.
3. Finding the Path rounds up, and ousted Methuselahs don't count.
4. Speed of Thought bars allies and retainers. At superior, it also bars
   a vampire with basic Celerity.
5. Any vampire may block Dónal, even one with no blood. A vampire that
   blocks him burns 1 blood, or nothing if it has none, and combat goes
   ahead as usual.
6. Wooden Stake counts only the Stake's own damage over the whole combat,
   after prevention.
7. The other 18 Brujah vampires wait for a later wave.
8. A playstyle is proposed after D8.

## 6. Wave D1: built (0.13.33)

Every "Built?" claim in §1 held. No new engine code was needed:

| Card | Spec |
| --- | --- |
| Gwendolyn (G2) | `flatCrypt`, `bleed: 2`. |
| Reginald Moore (G4) | `condCrypt`: `strength: 1` with `inCombatWith` once for each clan, plus `cannotBlockClans` and `cannotRushClans`. It is the hand-play reader's `clanFoes`, written as a spec. |
| Adana de Sforza (G4) | `flatCrypt`, `bleed: 2` and a bearer `playCostMod` of −1 blood on `combat` cards. |
| Jann Berger (G4) | `flatCrypt`, `bleed: 1` and Uta Kovacs's bearer `playCostMod` with `requiresDiscipline: ["pot"]`. |

The opening admits the 12 vampires listed in §0.2, and the 4 built ones.
No other legacy Brujah is admitted. `tests/cards/brujah-data-wave.test.ts`
asserts that set exactly. It also checks each effect against a vampire
with no ability, and the negative space: a non-combat card still costs
Adana its full price, a Celerity card still costs Jann its full price, and
Reginald still blocks and rushes a Ventrue. All four vampires are in the
fuzz crypt decks (`w51`–`w54`).

**Engine defects found:** none. One test lied about its fixture. In
`tests/cards/hand-play-vampires.test.ts`, the test that checks "read from
the registry, never from a def" picks the first crypt entry and gives the
fake def capacity 11. Adana is now that first entry, and her real
capacity is 11, so the check couldn't tell the two apart. The fake now
always takes a capacity the real card doesn't have.

## 7. Wave D2: built (0.13.34)

The cards' text:

- **Constanza Vinti (G2):** "Camarilla Prince of Rome: Constanza gets +2
  bleed when bleeding a Methuselah who controls a ready Ventrue."
- **Vasilis, The Traitor of Don Cruez (G2):** "Camarilla: If Vasilis is
  ready, all Giovanni get +1 bleed when bleeding a Methuselah who controls
  a ready Brujah."
- **Tomaine (G4):** "Camarilla primogen: While Tomaine is ready and your
  prey controls a ready Sabbat vampire, your prey gets +1 hand size."

KRCG has no rulings for any of the three.

### 7.1 What was already there

§3 expected a new "controls a ready X" condition. The tree already had one:
`controller.targetControlsReadyClan`, built for L'Épuisette (wave 115).
It reads the bleed's target seat on every read, and "ready" means not in
torpor (`isReady`). `PermanentAura` already carries `conditional`.

| Card | Spec |
| --- | --- |
| Constanza Vinti | `condCrypt`, L'Épuisette's shape: `bleed: 2` on bleeds, `targetControlsReadyClan: ["Ventrue"]`. Ventrue antitribu is a different clan. |
| Vasilis | A global aura on Giovanni, `whileHolderReady`, with that same conditional bleed against `["Brujah"]`. Vasilis is a ready Brujah himself, so a Giovanni bleeding Vasilis's own controller gets the bonus: the card's "Traitor". |
| Tomaine | The new static `preyHandSizeWhileReady: { amount: 1, preyControlsReadySect: "sabbat" }`, read in `handSizeOf` beside Aristotle's `handSizeEachSeatWhileReady`. It pays only the prey of Tomaine's controller, and only while that seat controls a ready Sabbat vampire. It is derived on each read, so an oust moves it to the new prey. |

### 7.2 Engine defect found

**`auraConditionals` skipped the aura's holder conditions.** `auraBonus`
and `bleedSurchargeFor` asked `whileHolderReady` (and `auraBonus` also
asked `whilePreyHasTorporVampire`), but the reader for an aura's
`conditional` list asked neither. No conditional aura had needed it until
Vasilis, so without the fix he would have given Giovanni +1 bleed from
torpor. All three readers now go through one helper,
`auraHolderConditionsHold` ("One question asked in two places will
drift"). The test "Vasilis in torpor gives nothing" pins it.

### 7.3 Tests

`tests/cards/brujah-ready-wave.test.ts` has 18 tests. For each card it
checks the effect against a vampire with no ability, and the negative
space:

- The vampire it counts must be ready, not in torpor.
- It must be the named clan (not the antitribu) or sect.
- For Tomaine, it must be a vampire, not an ally.
- It must be on the right seat: the bled Methuselah, or Tomaine's
  controller's prey.

An oust test moves Tomaine's bonus to the new prey. All three vampires
are in the fuzz crypt decks (`w55`–`w57`).

## 8. Wave D3: built (0.13.35)

The cards' text:

- **Speed of Thought:** "[cel] Ⓓ Bleed. If more than 1 pool is bled with
  this action, ignore the excess. Minions without Celerity [cel] cannot
  block this action. [CEL] As above, but minions without superior
  Celerity [CEL] cannot block this action."
- **Volker, The Puppet Prince (G2):** "Camarilla Prince of Frankfurt:
  Volker cannot attempt to block primogen."
- **Dónal O'Connor (G2):** "Camarilla Prince of Dublin: Any vampire
  blocking Dónal burns 1 blood (before combat begins, if any)."
  "An empty blocking vampire may still block and will try and fail to
  burn a blood if the block is successful" [TOM 19951215-1]. "The
  blocking vampire burns 1 blood immediately upon successfully blocking
  Donal, regardless of whether combat begins" [RTR 19960530].

KRCG has no rulings for Speed of Thought or Volker.

### 8.1 What each card uses

| Card | Spec |
| --- | --- |
| Speed of Thought | `actionBleed` with the new `poolCap: 1`, which sets Contingency Planning's `bleedPoolCap` at announcement, and the new effect `blockersNeedDiscipline` (`cel`, basic or superior), through `EngineOps.requireBlockDiscipline` onto `blockRestrictions.requiredDiscipline`. `mayAttemptBlock` reads it from `disciplinesOf`, so a granted level counts. A minion with no Disciplines, such as an ally or a retainer, is barred (§5.1 question 4). |
| Volker | The new static `cannotBlockTitles: ["primogen"]`, Tyler McGill's `cannotBlockClans` keyed on the acting vampire's title, read in `mayAttemptBlock`. |
| Dónal O'Connor | The new static `blockerBurnsBlood: 1`, the third sibling of `blockedToll` and `blockedPoolToll`. It is paid by the blocking vampire, in blood, at `BlockSucceeded`, before combat. It is not a toll, so an empty vampire is still offered the block and burns nothing. An ally isn't a vampire and loses no life (§5.1 question 5). |

`mayAttemptBlock` is the only reader of `blockRestrictions` and of the
block bars, so the UI, the bots and the multiplayer host all see the new
bars through it.

### 8.2 Engine defects found

None.

### 8.3 Tests

`tests/cards/brujah-block-wave.test.ts` has 15 tests:

- **Speed of Thought:** at basic, only a minion with Celerity is offered
  a block, and superior Celerity counts. At superior, basic Celerity
  isn't enough. With no Celerity on the table, no one is offered a block,
  allies included, while a plain bleed at the same table offers all
  three blockers. The bleed burns 1 pool where a plain bleed by the same
  vampire burns 3.
- **Volker:** no block against a primogen. He still blocks a prince or an
  untitled vampire, and a plain vampire still blocks a primogen.
- **Dónal:** the blocker has 1 blood less when combat begins. An empty
  vampire is offered the block and burns nothing. An ally loses no life,
  and the blocker of a plain vampire burns nothing.

Speed of Thought is in the fuzz library, and Volker and Dónal are in the
fuzz crypt decks (`w58`, `w59`).

## 9. Wave D4: built (0.13.36)

The cards' text:

- **Anathema:** "Requires a prince or justicar. Choose a ready vampire.
  Successful referendum means this card is put on the chosen vampire. If
  the attached vampire's blood is reduced to 0 in combat, the attached
  vampire is burned and the Methuselah controlling the opposing minion
  gains pool equal to the attached vampire's capacity."
- **Finding the Path:** "Choose at least half of the Methuselahs in the
  game. Successful referendum means each chosen Methuselah burns 1 pool
  and each of the other Methuselahs gains 1 pool."
- **Theo Bell (G2):** "Camarilla: Theo may enter combat with any ready
  minion controlled by another Methuselah as a Ⓓ action. If you control a
  ready prince or justicar, blood hunts cannot be called on Theo."

Anathema's rulings:

- It burns the vampire "regardless of the source of the loss", but there
  must be an actual loss: entering combat with 0 blood doesn't trigger it
  [RTR 19980623].
- Diablerie doesn't trigger it [LSJ 20021122-2] [ANK 20211112].
- It doesn't trigger if the vampire is burned by aggravated damage during
  damage resolution [LSJ 20021120], or by combat effects after combat ends
  [LSJ 19980225].
- Several Anathemas pay once [LSJ 20021117].
- The card is controlled by the controller of the minion it's on
  [PIB 20121028].

KRCG has no rulings for Finding the Path or Theo Bell (G2).

### 9.1 What each card uses

| Card | Spec |
| --- | --- |
| Anathema | Archon's shape: `requiresTitle: ["prince", "justicar"]` and `refAttachToChosen` on a ready vampire. The trigger is the new static `burnWhenEmptiedInCombat`. |
| Finding the Path | `refChooseSeatsBurn` with two new fields. `chooseAtLeastHalf` keeps only the term sets of at least half the standing seats, rounded up (§5.1 question 3). `othersGain: 1` pays every standing seat that wasn't chosen, re-read at resolution. The terms also name `others`, so the bots' seat map shows the gainers. |
| Theo Bell (G2) | `rushCrypt` with `othersOnly`. Rush targets are ready by default. The new static `noBloodHuntWhileControllerHasReadyTitle: ["prince", "justicar"]` is read in `pushBloodHunt`, which every blood hunt goes through. Theo himself counts if he holds the title. |

### 9.2 Anathema's trigger, and the reading it builds

The engine has three new pieces for the trigger:

1. **Detection, in `emit`.** Before each event, the engine notes the
   combatants of every live combat that carry the static and still have
   blood. After the event, any of them at 0 blood is marked
   `emptiedInCombatFor`, with the seat that controls the opposing minion.
   Detection is at the one point every event passes through, so any source
   of loss counts: damage, a cost paid, a steal. A vampire that starts at
   0 blood is never watched.
2. **Payment, in a `settle` sweep, `burnEmptiedInCombat`.** It runs once
   the effect that emptied the vampire has finished, before the combat
   steps on. It reads the capacity, burns the vampire, and pays that pool
   to the marked seat.
3. **The consequences of that timing:**
   - A vampire burned by aggravated damage during damage resolution is
     already gone, so it pays nothing [LSJ 20021120].
   - Several Anathemas pay once, because the mark is on the vampire
     [LSJ 20021117].
   - Blood lost outside combat is never watched.

**Confirmed reading (owner, 2026-12-18):** a vampire emptied by damage
that also sends it to torpor (blood 1, 3 damage) is still burned, and the
opposing controller gains its capacity. The card's condition, "reduced to 0 in
combat", has been met. The only ruling against a payout is for a vampire
that damage resolution has already burned.

### 9.3 Engine defects found

None. One hand-play test used Anathema as its example of an unbuilt card
that the hand-play reader refuses for "blood is reduced to 0".
Anathema is the only card that prints that sentence. The test now asks
the same question of Anathema's own text, given an unbuilt card's status,
so the reader's rule stays covered.

### 9.4 Tests

`tests/cards/brujah-politics-wave.test.ts` has 18 tests:

- **Anathema, the referendum:** the terms are every ready vampire,
  including the caller's own, and never one in torpor. A pass attaches the
  card. A primogen can't call it, and a justicar can.
- **Anathema, the trigger:**
  - Damage to 0 blood burns the bearer, and the opposing controller gains
    its capacity of 6.
  - Torpor from the same damage still burns it.
  - Two copies pay once.
  - Entering combat at 0 blood, blood reduced but not to 0, and blood lost
    outside combat do nothing.
  - Without the card, the emptied vampire stays in play.
- **Finding the Path:**
  - With 3 seats, the terms are every set of 2 or 3, never 1.
  - With 1 ousted, 1 seat is enough.
  - The payout is −1 to each chosen seat and +1 to each other seat.
  - Choosing everyone pays nobody.
- **Theo Bell (G2):**
  - He can rush only other seats' ready minions.
  - No blood hunt while his controller has a ready prince or justicar.
  - A primogen, or a prince in torpor, doesn't shield him.
  - A plain vampire beside a prince is still hunted.

Anathema and Finding the Path are in the fuzz library, and Theo is in the
fuzz crypt decks (`w60`).

## 10. Wave D5: built (0.13.37)

The cards' text:

- **Herbert Westin (G4):** "Camarilla: You can draw 1 card after Herbert
  performs a successful equip action (discard down afterward)."
- **Nod:** "Master: trifle. Beginning with you and going clockwise once
  around the table, each Methuselah can rearrange the equipment on his or
  her ready minions."
- **Phased Motion Detector:** "Electronic. During an action, if a vampire
  plays an action modifier card requiring Chimerstry, Obfuscate or
  Obtenebration, the bearer gets +1 intercept, even if intercept is not
  yet needed. A minion can have only one Phased Motion Detector."
- **Illegal Search and Seizure:** "Master. Burn a weapon that costs more
  than 2 pool or inflicts (with a regular strike) aggravated damage or
  more than 3 damage. The bearer of the weapon takes 1 damage. This damage
  cannot be prevented."

The rulings:

- **Nod:** choose a destination for each equipment, then move it all
  [ANK 20190717-1].
- **Phased Motion Detector:** it gives intercept once each action
  [ANK 20230116], and the bearer needn't be blocking yet [LSJ 20100329].
- **Illegal Search and Seizure:** a weapon's damage is what its strike
  would do "against a generic opponent" [RTR 19980623]. Cost changes not
  limited to cards "played" count toward its cost [ANK 20181216]
  [LSJ 20080125] [LSJ 20040701].

KRCG has no rulings for Herbert Westin (G4).

### 10.1 What each card uses

| Card | Spec |
| --- | --- |
| Herbert Westin (G4) | The new permanent clause `drawAfterAction: { count: 1, actionCardTypes: ["equipment"] }`. It hooks `onActionResolved`, where choices are deferred until the action is over. It asks an optional question, then draws and calls `discardDownToHandSize`. An equip action is told by `actionCardTypes`, so a granted "as an equip action" counts too. |
| Nod | The new effect `rearrangeEquipment` on a trifle master (§10.2). |
| Phased Motion Detector | `exclusiveKey` and the new permanent clause `interceptOnModifier`. It hooks `onCardPlayed`, and checks the played card's `costTypes` and `requiresDisciplines` for its chosen mode. It emits `InterceptModified` for the bearer, so the bearer carries it into a later block attempt. Once each action is derived from the event log, keyed to the card. |
| Illegal Search and Seizure | The new effect `burnCostlyWeapon`, with the predicate `costlyWeaponOk` used for both the offer and the resolution. Damage is the weapon's `weaponProfile`, the figure Concealed Weapon reads. Cost is `playCostFor` with no paying minion and no frame. The bearer's 1 damage is environmental, through `applyEnvironmentalDamage`. |

Supporting changes:

- `onCardPlayed`'s info now carries the play's `mode`, `variant` and
  `minion`.
- `CardHandler.exclusiveKey` is set for equipment, so a reader that moves
  a card already in play can tell the key from its other tags.

### 10.2 Nod, and the readings it builds

Each Methuselah is asked one question per equipment on their ready
minions, in board order: which ready minion gets it. Keeping it on its
bearer is one of the answers. "Leave the rest where they are" ends that
Methuselah's turn at any point, so declining is always possible. When every
destination is chosen, all the equipment moves at once [ANK 20190717-1],
and then the next Methuselah clockwise is asked. A Methuselah with no
equipment to move, or with only one ready minion, is passed over.

The readings:

- **Ready means not in torpor.** Equipment on a vampire in torpor stays
  where it is, and a vampire in torpor isn't a destination. A locked
  minion is still ready.
- **"A minion can have only one" holds on the finished board.** An answer
  is offered only if the plan can still end legally
  (`rearrangeFeasible`). So two Laptop Computers can swap bearers, but
  can't end up on one minion. Equipment that can't move (Eye of Hazimel on
  a ready bearer) still counts against its bearer.
- **Requirements aren't checked.** Like every other equipment move in the
  engine (a strike's steal, Cathedral), Nod doesn't re-check what the
  equipment requires.
- **"Equipment" is the printed tag**, so Living Manse, which "does not
  count as equipment while in play", stays where it is.

### 10.3 Engine gaps found (both fixed in 0.13.41, §12)

These were outside D5's cards, so they were recorded rather than fixed:

- **The basic "equip from another minion you control" action (p. 20)
  isn't modeled.** The rulebook lets a minion take equipment from another
  minion its Methuselah controls, as an equip action at no cost. The
  engine offers only equipping from the hand and the granted equip
  actions. Herbert's draw would follow that action too, through the same
  `actionCardTypes` question, once the action exists.
- **Cathedral's equipment transfer** checks neither "a minion can have
  only one" nor Living Manse's "does not count as equipment". It accepts
  any card whose handler is equipment.

One reading for the record: Swallowed by the Night and Swift Cover are
printed Action Modifier/Combat. Played as combat cards during an action,
they still trigger the Phased Motion Detector, because the printed type is
what the card names. This matches how a dual-typed card counts for
Consign to Oblivion.

### 10.4 Tests

`tests/cards/brujah-equipment-wave.test.ts` has 15 tests:

- **Herbert Westin (G4):**
  - The draw is offered after his equip action succeeds, and comes from
    the library.
  - Declining keeps the library unchanged.
  - No offer after a bleed, for a vampire without his card, or from an
    empty library.
- **Phased Motion Detector:**
  - An Obfuscate modifier gives the bearer +1 intercept before any block.
  - Only once each action.
  - A Dominate modifier, or no Detector, gives nothing.
  - It carries its "only one per minion" key.
- **Illegal Search and Seizure:**
  - Only weapons over 2 pool, aggravated or over 3 damage are offered, on
    any seat. A 2-pool, 2-damage gun, a 2-pool, 3-damage Chainsaw and a
    non-weapon aren't.
  - It burns the weapon, and the bearer takes 1 damage.
  - Centralized Background Check makes the .44 Magnum and the Chainsaw
    cost 3, so both are offered.
  - With no qualifying weapon, the card can't be played.
- **Nod:**
  - One question per equipment, and nothing moves until the last answer.
  - Clockwise from the player, passing over a Methuselah with one ready
    minion.
  - A swap of two Laptop Computers is offered, and a pile-up isn't.
  - Equipment on a vampire in torpor stays, and that vampire isn't a
    destination.

Nod, the Detector and Illegal Search and Seizure are in the fuzz library,
and Herbert is in the fuzz crypt decks (`w61`).

## 11. Wave D6: built (0.13.38)

The cards' text:

- **Menele (G3):** "Camarilla: During your unlock phase, you may move 2
  blood from Menele to a younger vampire in your uncontrolled region. +1
  bleed."
- **Cairo Int'l Airport:** "Master: unique location. Any minion you
  control may burn 1 blood on an uncontrolled minion in your prey's
  uncontrolled region as a Ⓓ action."
- **Rampage:** "[pot] Ⓓ Burn any location. If you control the location,
  this is a +1 stealth action."

None of the three has a ruling in `src/cards/rulings.json`.

### 11.1 What each card uses

- **Menele** uses a new permanent clause, `unlockBloodToUncontrolled`
  (`{ amount: 2, youngerOnly: true }`), in `addLocationAbilities`. It's in
  both the destructure and the negated guard.
  - It's offered in his controller's own unlock phase, once per phase
    (p. 16, `usedThisPhase`).
  - It's offered in torpor too, because the card says nothing about
    "ready" [LSJ 20011022].
  - The move is `BloodBurned` on Menele, then `UncontrolledBloodAdded`.
  - +1 bleed is a static.
- **Cairo Int'l Airport** uses `grantedAction` with two additions:
  - **`actors: "controller"`.** A seat card offers the action to each
    minion its controller controls. Each minion may take it once each
    turn, even if it unlocks (p. 20), read from `grantedActionUses`.
  - **`do: "burnUncontrolledBlood"`.** The targets are the cards in the
    prey's uncontrolled region that have blood on them, face down or not.
    The action is directed at the prey's seat, as Memory's Fading Glimpse
    is. At resolution the card is found again, and a card that has left
    the region or has no blood left is skipped.
  - The burn is a new event, `UncontrolledBloodBurned`, which sends the
    blood to the bank. It's declared in `wire.ts` and narrated.
- **Rampage** uses `actionOnPermanent` with two new fields:
  - **`includeOwn`** makes your own locations targets. Arson and the rest
    still skip them.
  - **`ownStealth: 1`** adds stealth at announcement when the target is
    yours. The engine already makes an action against your own card
    undirected (p. 25), so your prey and predator may block it.

### 11.2 Readings

- **Menele needs 2 blood to move 2.** An optional "move N blood" is
  offered only with N blood, which is the convention `carryTransfer`
  already follows. With 1 blood, he isn't offered the move. Confirmed by
  the owner (2026-12-18).
- **Cairo's "uncontrolled minion"** is any card in the prey's uncontrolled
  region with at least 1 blood. A card with no blood has nothing to burn,
  so it isn't a target (`docs/futile-options-design.md`).

### 11.3 Engine defects found

- **A test fixture, not the engine:** two copies of a unique location
  (Threestar Cab Company) on two seats are contested, and Arson isn't
  offered against them. The test uses a second, different location.
- **Fixed in 0.13.39:** a minion's OWN granted action (`grantedAction`
  without `actors`) had no once-each-turn check, so a minion that
  unlocked could use it again, against p. 20. `announceEntryAction` now
  records the grant's index (`grant`) on each use, and one check,
  `spent`, filters the actors of both kinds of grant by minion, copy and
  grant. A card's other grants stay offered. The test is the Gregory
  Winter block in `tests/cards/plain-allies-3.test.ts`.

### 11.4 Tests

`tests/cards/brujah-uncontrolled-wave.test.ts` (13 tests):

- **Menele:**
  - Only a younger vampire in his own region is offered, and 2 blood
    moves, with no pool change.
  - Once each unlock phase.
  - Offered in torpor.
  - Not with 1 blood, and not in another Methuselah's unlock phase.
  - +1 bleed.
- **Cairo Int'l Airport:**
  - Each minion you control is offered only the prey's uncontrolled cards
    that have blood. Your own region and Carol's aren't offered.
  - The action is directed at the prey, burns 1 blood to the bank, and
    leaves both pools alone.
  - Once each turn per minion, even after it unlocks.
  - No Cairo, no action.
- **Rampage:**
  - Against your own location the action is undirected with +1 stealth.
  - Against Bob's location it's directed at Bob, with no extra stealth.
  - It requires Potence.
  - Arson still never targets your own location.

Cairo and Rampage are in the fuzz library, and Menele is in the fuzz crypt
decks (`w62`).

## 12. Before D7: moving equipment (built 0.13.41)

D7's Flak Jacket, Bundi and Wooden Stake are all equipment, so the two
§10.3 gaps are closed first. The owner answered §12.4 on 2026-12-18
(§12.5).

### 12.1 What the rulebook says (p. 20, "Equip")

- Any ready minion can equip. The cost is none when equipping from
  another minion you control.
- The action is undirected, with +1 stealth by default.
- "More than one equipment card can be taken from a minion in a single
  action, but the equipment you wish to take must be announced as the
  action is announced."
- "If the action is unsuccessful, the equipment remains where it is."
- Unlike a bleed, equip has no once-each-turn limit.

### 12.2 The built-in action

- **Option id:** `equip:<actor>:<source>:<card1,card2,…>`, one option for
  each non-empty set of cards the actor may take from one source. The
  set is fixed at announcement, as the rulebook requires. A minion
  usually carries one to three items, so this is at most seven options
  for each source.
- **What can be taken:** a card tagged `equipment` that
  `equipmentMovable` allows. Living Manse and Sacré-Cœur Cathedral
  aren't tagged `equipment` ("does not count as equipment while in
  play"), so they're never offered.
- **"Only one":** a set isn't offered if it would give the actor two
  cards with one `exclusiveKey`, counting what the actor already has.
- **Resolution:** each card is found again. A card that has left the
  source, or would now break an `exclusiveKey`, stays where it is. Each
  card that moves emits `EquipmentMoved`, which has a reducer already.
- **Herbert Westin:** the action declares `cardTypes: ["equipment"]`, so
  his draw follows it through `actionCardTypes`, as §10.3 expected.
- **AI:** the bot is offered the action as it is offered any other. No
  policy change.

### 12.3 Cathedral

Communal Haven: Cathedral's `carryGear` uses the same two checks:
the card is tagged `equipment` and `equipmentMovable` allows it, and the
receiving vampire doesn't already have that card's `exclusiveKey`.

### 12.4 Open questions

1. **The source minion.** The rulebook says only "one of your other
   minions". Nod's `rearrangeItems` skips minions that aren't ready, but
   that's Nod's own text. The recommended reading: any other minion you
   control, a vampire in torpor included.
2. **Choosing several cards.** The recommended reading is one option for
   each set (§12.2). The alternative is a picker that comes before the
   action is announced.
3. **Requirements on the receiver.** A clan or Discipline requirement is
   checked when a card is PLAYED (p. 10), and moving equipment doesn't
   play it. The recommended reading: the only checks are "only one" and
   being equipment.

### 12.5 Owner answers (2026-12-18)

1. **Source:** any other minion you control, a vampire in torpor
   included.
2. **Choosing several cards:** one option for each set.
3. **Requirements: NOT checked** (owner, 2026-12-22, wave 138; this
   reverses the 2026-12-18 answer). [ANK 20180719-3]: requirements are
   for playing a card, and moving it isn't playing it. A card that names
   its bearer is used only by that type of bearer (p. 41), which each
   card's own clauses ask (`brujah-antitribu-design.md` §10.6). The
   equip action, Cathedral and Rave share one helper.

### 12.6 Built (0.13.41)

- `mayTakeEquipment` in `src/engine/derived.ts` is the one question. The
  basic action asks it at enumeration and again at resolution, and
  Cathedral's `carryGear` asks it for each receiver.
- `ActionKind` gained `"equip"`. The action frame carries `equipFrom`
  and `grantedCardTypes: ["equipment"]`, which Herbert Westin's draw
  reads.
- The AI scores blocking it as `blockOther`. It has no new policy for
  taking it.

### 12.7 Tests

`tests/cards/equip-from-minion.test.ts` (11 tests):

- **The basic action:**
  - Offered from your other minions, a torpid one included. Never from
    another seat's minion or from itself, and never by a vampire in
    torpor.
  - Every set of cards, but never two vehicles together.
  - What the actor already has counts toward "only one".
  - Shilmulo Tarot needs a Ravnos receiver, with a positive control.
  - Living Manse is never offered.
  - Undirected, +1 stealth, no cost, and the cards move on success.
  - A card that left the source before resolution stays where it is.
  - Herbert Westin's draw follows it.
- **Cathedral:** Living Manse, a second Laptop Computer and an unmet
  requirement are refused, with a positive control.

## 13. Wave D7: built (0.13.81)

The owner's standing answer is to go with the recommended readings
(§13.5).

### 13.1 The cards' text and rulings

- **Flak Jacket (100739)**, equipment, 1 pool: "Equipment. The minion with
  this equipment may prevent 1 damage each combat."
- **Bundi (100267)**, equipment, 2 pool: "Melee weapon. Strike: hand strike
  at +1 damage. (This strike is both a hand strike and a melee weapon
  strike). Bearer may prevent 1 damage from each melee weapon strike made
  against him or her."

KRCG has no rulings for Flak Jacket. The rulings for Bundi:

- Preventing with it doesn't force the bearer to strike with it
  [LSJ 19971215].
- Its strike inherits every property of the base hand strike
  [TOM 19960225] [LSJ 20071020], and effects that improve hand strikes
  apply to it [LSJ 20071020].
- You can't use it with a card that says "Strike: make a hand strike". You
  can use it with "make a weapon strike" (Brute Force). That strike is
  still a hand strike, so you can choose it under Immortal Grapple
  [LSJ 20080702-1] [LSJ 20090114].

### 13.2 Flak Jacket

It's data only. It uses Kevlar Vest's clause,
`preventByStrikeSource: { fromGun: 1, otherwise: 1 }`, with no
`exclusiveKey`, because the card prints no "only one". The latch is
`cf.usedThisCombat`, by card instance, and a new combat starts a new one.

### 13.3 A strike that is two kinds at once

`Strike.source` says where the damage formula comes from, so it can't say
what kind a strike is. A card's hand strike has `source: "card"`, Bundi's
has `"weapon"`, and the granted dodge and combat-ends strikes are built
from `HAND_STRIKE`. The optional field `Strike.handStrike` marks a hand
strike whatever its source, and `isHandStrike` in `src/engine/state.ts` is
the one question. The other kinds already have a reader: `meleeWeaponOf`
for a melee weapon strike, and `strike.dodge` for a dodge.

These places set the field:

| Strike | Set in |
| --- | --- |
| Bundi's own strike | `chooseWeaponStrike`, from the spec's `weapon.handStrike` |
| "Use a melee weapon strike" with Bundi | The `useWeapon` branch of `chooseCardStrike`, copied from the weapon |
| A card's "Strike: hand strike at +N" | `chooseCardStrike`, when `makesHandStrike` in `compile.ts` says so |
| An ally's printed hand strike (Escaped Mental Patient) | `chooseWeaponStrike`, with its `hand` parameter |
| "A hand strike" declared for a card played by hand | `submitStrike` in `handplay.ts`, unless a weapon is played |

`makesHandStrike` covers `strikeHandBonus` unless it's `ranged`, and
Sculpt the Flesh superior. Every `strikeHandBonus` card prints "Strike:
hand strike" except Earthshock ("strength ranged damage"). A test pins
that list.

These places ask about a hand strike:

| Place | Bundi's strike |
| --- | --- |
| Wolf Claws, Bone Spur, and Hektor's aggravated damage | Aggravated |
| `fromHandStrike` on the damage (Forearm Block) | Prevented as a hand strike |
| Card strikes under Immortal Grapple | Needs `makesHandStrike` |
| A card's melee weapon choice under Immortal Grapple | Offered. Other weapons aren't |
| A weapon's own strike under Immortal Grapple | Offered. Other weapons' strikes aren't |
| Haymaker's bonus | Keeps asking `source`, because the card fixes a plain hand strike |

Bundi's strike is still a melee weapon strike for Armor of Vitality, Blood
Fury, and another Bundi.

### 13.4 Bundi

- `weapon.handStrike: true` marks its strike (§13.3).
- The permanent clause `preventEachMeleeStrike: 1` is its prevention. It's
  offered when the damage is from the opposing minion's melee weapon
  strike, and this Bundi hasn't prevented any of that damage yet.
- `preventDamageAbility` has a new `"strike"` scope. It records the card on
  the damage item, in `PendingDamage.preventedBy`, instead of on a round or
  combat latch. One melee weapon strike makes one damage item, because
  only ammunition splits a strike's damage in two.
- Preventing doesn't set `committedStrike` [LSJ 19971215].

### 13.5 Readings

1. **Two Bundis each prevent 1 from one strike.** The card has no "only
   one" clause, and each copy has its own ability.
2. **Blood Fury stops a Bundi strike.** It's a strike with a weapon, and
   being a hand strike too doesn't remove that.
3. **"Cannot use equipment" stops both preventions.** Preventing with
   equipment is using it.

### 13.6 Tests

- `tests/cards/hand-strike-kinds.test.ts` covers the defects in §13.8 and
  the forced strikes.
- `tests/cards/brujah-camarilla-d7.test.ts` covers the two cards, including
  when each strike and prevention isn't offered.

Both cards are in the fuzz library.

### 13.7 Existing tests changed

- `bigger-strikes.test.ts` expected Brute Force to offer an ordinary melee
  weapon under Immortal Grapple, citing [LSJ 20090114]. That ruling is
  about Bundi, whose strike is a hand strike. The test now expects only the
  hand strike.
- `hand-play-permanents.test.ts` used Flak Jacket as its unbuilt
  equipment. It now uses The Ancestor's Talisman.

### 13.8 Engine defects found

All but row 9 are fixed:

| # | Defect | Fix |
| --- | --- | --- |
| 1 | A card's "use a melee weapon strike" didn't name its weapon | Fixed in 0.13.80 |
| 2 | Under Immortal Grapple, Brute Force offered a sword, and Earthshock was offered | §13.3 |
| 3 | Wolf Claws made a sword's damage aggravated | `isHandStrike` |
| 4 | A card's hand strike (Undead Strength) wasn't a hand strike for Forearm Block or Hektor | `Strike.handStrike` |
| 5 | Kevlar Vest was offered to a minion that can't use equipment | `equipmentBarred` in `compile.ts`. Lodin's ability shares the clause but isn't equipment, so it's still offered |
| 6 | A weapon destroyed in the same strike step lost its marks | Fixed in 0.13.80 |
| 7 | Haymaker's bonus also applied to an additional hand strike | The initial strike only |
| 8 | The game stopped. A minion committed to a gun by its maneuver had no options after Immortal Grapple | The minion gets no strike [TOM 19951217]. The commitment ends there, so an additional strike is free |
| 9 | The engine drew a replacement before the as-played period (page 7 puts it after), and `handSizeOf` ignored held replacements | Both are fixed for every card (`docs/replacement-timing-design.md`, `docs/held-hand-size-design.md`) |
| 10 | After Haymaker fixed a hand strike, or Wind Dance fixed a dodge, weapons and granted strikes were still offered | `strikeForced` in `state.ts`, asked by each strike source in play |
| 11 | A card's "use a weapon strike" (Undead Strength, Brute Force) doesn't ask whether the minion can use equipment | Fixed in wave D8, for every card that strikes with a weapon in play: `orMeleeWeapon` (Undead Strength, Brute Force) and `orRangedWeapon` (Projectile) both ask `equipmentBarred` |

## 14. Wave D8: built (0.13.82)

The wave is Akram (G2), Stutter-Step, and Infernal Pursuit. §14.1 to §14.7
are the design as it was approved, and §14.8 says what was built and where
it differs.

### 14.1 The cards' text and rulings

- **Akram (G2) (200033)**, Brujah, capacity 8, `pot pre CEL QUI`: "Camarilla
  primogen: Once each turn after completing combat, if Akram and the
  opposing minion are still ready, Akram may burn 1 blood to begin another
  combat with the opposing minion."
- **Stutter-Step (101889)**, combat, no cost: "[cel] Strike: dodge. [CEL]
  Strike: hand strike and dodge. Only usable if both strike: hand strike and
  strike: dodges could be chosen (individually). Only usable at close range.
  Not usable as an additional strike, and this vampire cannot use any
  additional strikes this round."
- **Infernal Pursuit (100980)**, combat, no cost: "[cel] Press. [CEL] For the
  remainder of the combat, each time you replace a card (including when you
  draw to replace this card), draw an additional card and discard down to
  your hand size."

**Akram**

- The new combat loses "effects that end combat and then do something else
  after combat (include continuing the action as if unblocked)… except for
  unlock effects" [LSJ 19980109] [RTR 20020501].
- He can't use it if a combat is already queued [RTR 20020501].
- "Once each turn" is once during each player's turn [ANK 20180719-4].

**Stutter-Step**

- The strike is both a hand strike and a dodge. It can't be used if only
  hand strikes, or only dodges, are allowed [LSJ 20010919].
- The dodge protects from the opponent's strike, even one with first strike.
  The hand strike inflicts damage in normal strike resolution
  [ANK 20180913-1].
- The minion can't play a card that provides an additional strike, even for
  another effect of that card (Acrobatics) [LSJ 20011214-5].

**Infernal Pursuit**

- The discard needn't be a card just drawn [TOM 19950924].
- If it's canceled as it's played, it has no effect and only one card is
  drawn [LSJ 20021022].
- After it's successfully played, a later card that's canceled as it's
  played still gets the additional card [ANK 20191211].
- If an effect would replace more than one card, replace and draw the
  additional cards one replacement at a time, "discarding each time X cards
  (where X is the number of extra cards you drew)" [ANK 20180925-1]
  [LSJ 20100506]. Effects that make you discard are subject to it
  [ANK 20180925-1].
- With several copies, draw all the additional cards at once each time, then
  discard down [TOM 19950921-2].

### 14.2 Akram

**What exists.**

Psyche! queues a rematch through `cf.rematch`
(`queueRematch`). The end branch of `settleCombat` then runs in this order:

1. `burnOneFightAllies`.
2. If `cf.rematch`, `dropLostToNewCombat`.
3. `CombatEnded`, then the pop.
4. `openAfterBlockCombat` (Fast Reaction; refuses when `cf.rematch`), or the
   surviving after-combat riders.
5. `notifyCombatEnded`, damage after combat, and held replacements.
6. `expireHandSizeBonus`.
7. If `cf.rematch` and both are ready, `pushCombat` with the same sides and
   the same `fromBlock`.
8. Undead Persistence's torpor, then Rötschreck's lock and torpor.

**What is new.**

A permanent clause, `rematchAfterCombat: { bloodCost: 1 }`, asked at the top
of that branch, before step 1. The branch is reached after the end of round
step has closed and the combat isn't continuing.

- Raise an optional choice for Akram's controller, set
  `cf.rematchAsked = true`, and return to `settle`.
- On yes: emit `BloodBurned` 1, set the entry's `usedThisTurn`, and set
  `cf.rematch = true`. `settle` re-enters the branch and the existing path
  does the rest.
- On no: nothing. The combat ends as it does now.

The question is asked only when all of these hold:

- Akram is a combatant, has at least 1 blood, and hasn't used it this turn.
  `TurnBegan` resets `usedThisTurn` for every seat, which
  is [ANK 20180719-4].
- Both combatants are ready, and `burnOneFightAllies` isn't about to burn
  either one.
- `!cf.rematch`, and the action has no `queuedCombats`. Move that test out of
  Psyche!'s gate into one helper, `combatQueued`, that
  both use.

"Camarilla primogen:" states his sect and title. It isn't a condition, and
the engine reads other such prefixes the same way (Eugene, Gotsdam).

The clause is a choice, not an end of round ability. Psyche! and Telepathic
Tracking are played when combat "would end", so they come first. After a
Psyche!, Akram's question isn't asked for that combat, but it's asked after
the new one.

**The trace.**

**The action.** The new combat is part of the current action. `af.step`
doesn't change. After a blocked action, it stays `"blocked"`, `fromBlock`
carries over, and the action fails after the last combat.
After a rush, the rush's own `outcome` stays with the first combat.

**The combat.** `pushCombat` makes a new frame, so these start again: round
1, range, once-each-combat latches (Flak Jacket), ammunition, credits,
strength and hand size grants, `handStrikesAggravatedCombat`, and Infernal
Pursuit. Locked state, blood, and damage already mended stay.

**After combat.** `NEW_COMBAT_FATE` already decides:

| Effect | Result |
| --- | --- |
| `continueAction`, `damage`, `gainBlood`, `stun`, `attachSelf`, `burnWindow` | Lost |
| `burnCard`, `returnStoredBlood`, `outcome` | Kept |
| "Combat ends, and unlock" (`unlockSelf`) | Kept: it's emitted as the strike resolves, so nothing is left to drop |
| Rötschreck's lock and torpor | Lost when the rematch starts |
| Held "after combat" replacements | Drawn before the new combat [LSJ 20001122] |
| Fast Reaction | Not open after the first combat; open after the last one |

**If one combatant leaves in between.** Damage after combat (FBI Special
Affairs Division) can remove a combatant at step 5. Step 7 then starts no
combat, and the blood stays burned.

**Tests.**

- He burns 1 blood, and a second combat begins at round 1 with the same
  sides.
- It's offered when he blocks, when he's blocked, and after a rush, and
  against an ally.
- It isn't offered with 0 blood, if either combatant is in torpor or burned,
  after a combat he wasn't in, or a second time in the same turn.
- It's offered again in the next player's turn.
- It isn't offered after Psyche! `[CEL]` queues a combat, nor while Hedonism
  has one queued. It's offered after Psyche!'s own combat.
- After it's used, Psyche! can still be played at the end of the second
  combat.
- An opponent's "combat ends, continue the action as if unblocked"
  (Torrent) is lost, and the action ends blocked.
- Majesty's unlock survives.
- Declining keeps Torrent's rider.
- Flak Jacket is usable again in the second combat.
- A held replacement is drawn before the second combat.
- The action resolves once, after the second combat.

### 14.3 Stutter-Step

**What exists.** `strikeDodge`, `onlyAtCloseRange`, and
`cf.noAdditionalStrikes` with its gates in `compile.ts`,
`handplay.ts`, and `engine.ts`.

**What is new**

1. `strikeDodge` takes `withHandStrike: true`, which builds the strike in
   §13.3.
2. A usable rule, `notAsAdditionalStrike`: refuse when
   `cf.strikeRound !== "normal"`. Today only the `additionalStrike` branch
   has that check.
3. The effect `noAdditionalStrikesSelf`: set
   `cf.noAdditionalStrikes[side] = true` and `cf.additionalStrikes[side] = 0`,
   as `fireAimRiders` does for Target Head.

"Both could be chosen individually" is met by gates that exist: Immortal
Grapple refuses it, a forced dodge or forced hand strike
returns early, and a committed weapon offers no
card strikes. No playable card bars only dodges.

The basic mode is a plain `strikeDodge`, usable at any range and as an
additional strike.

**Tests**

- `[CEL]`: the opponent's hand strike does nothing, and the opponent takes
  strength damage.
- `[CEL]` against a first strike: it dodges, and still inflicts damage.
- `[CEL]` against "combat ends": no damage.
- `[CEL]` against an undodgeable strike: both take damage.
- `[CEL]` against a plain dodge, and against another Stutter-Step: no damage.
- With Wolf Claws its damage is aggravated. Forearm Block prevents 2 of it.
- Under Blood Fury it still inflicts damage.
- `[CEL]` isn't offered at long range, as an additional strike, under
  Immortal Grapple, after Haymaker, or after a weapon's maneuver.
- After `[CEL]`, Blur and Acrobatics aren't offered that round. They're
  offered in the next round.
- `[cel]` is offered at long range and as an additional strike, isn't offered
  under Immortal Grapple, and leaves later additional strikes alone.

### 14.4 Infernal Pursuit

**The replacement path when this was built.** Since then, every replacement
waits for the as-played period to end (`docs/replacement-timing-design.md`).

1. `scheduleReplacement` runs as the card is played. It
   holds the draw if the card says so, or calls `drawToReplace` at once.
2. `drawToReplace` checks the counter sink, then a store
   redirect (Black Market Cache), then draws, then offers Learjet.
3. `resolveCardPlay` releases an `afterResolve`,
   `ownAction`, or canceled hold.
4. The end of combat flushes `cf.drawAfterCombat` after the pop.

The engine draws before the as-played period, but page 7 puts the draw after
it. For this card the difference matters: if it draws first, the draw for
Infernal Pursuit itself comes before the effect exists.

**What is new.**

1. **Its own replacement waits.** A per-mode flag, `replaceOnResolve: true`,
   makes `scheduleReplacement` return a new `HeldReplacement` kind,
   `"resolve"`. `resolveCardPlay` draws it after the card resolves. The
   canceled and player-gone branches release it and draw as usual
   [LSJ 20021022]. Only this card changes; moving every draw after the
   as-played period is a separate piece of work (defect 9).
2. **The grant.** `CombatFrame.replaceExtra?: SeatId[]`, one entry per
   resolved copy. It dies with the frame.
3. **The hook.** `drawToReplace` with kind `"replace"`, when the frame has N
   entries for the seat, records `{ seat, n }` on
   `cf.replaceExtraOwed`. The hook is skipped if the counter sink took the
   replacement, because then no card was replaced.
4. **The settlement.** `settle` handles `replaceExtraOwed` when the top frame
   isn't a choice: draw up to N, count the X that arrived, and ask for X
   discards, one at a time, from the whole hand. The discards aren't
   replaced.
5. **One replacement at a time.** A second replacement for the same seat
   waits in the same queue until the first one's discards are done
   [ANK 20180925-1].

The effect is mandatory: the card doesn't say "may".

**Which draws it reaches.**

| Draw | Reached? |
| --- | --- |
| Any card that Methuselah plays and replaces during the combat, by any of their minions | Yes |
| Infernal Pursuit's own replacement | Yes, the copy being resolved included |
| A canceled card's replacement | Yes [ANK 20191211] |
| A discard that's replaced during the combat | Yes [ANK 20180925-1] |
| A held replacement released during the combat | Yes, one at a time |
| "Do not replace until after combat" | No: the combat is over |
| Held for the action, turn, or unlock phase | No, unless released during the combat |
| Extra draws (kind `"extra"`), including its own and Learjet's | No: they aren't replacements |
| The opponent's replacements | No |
| A rematch or a later combat | No |

**Store redirect.** The `drawFrom` choice supplies the replacement, and the
extras are settled after the answer. Each extra can also be redirected.

**Learjet.** Learjet's question [LSJ 20050224-4] is a choice frame, so it's
answered before `settle` reaches the extras. Learjet's extra isn't a
replacement, so it doesn't feed the grant.

**Hand size.** Page 7 says that cards replaced later reduce your hand size
(`docs/held-hand-size-design.md`). The grant counts X instead of comparing with
the hand size, which gives the ruling's result either way.

**Tests.**

- `[cel]`: a press, to continue or to end.
- `[CEL]`: its own replacement brings two cards, and then one discard.
- The discard can be a card that was already in hand.
- The next combat card brings two cards and one discard, and so does the
  first card in round 2.
- Two copies: three cards and two discards, asked after all three are drawn.
- Canceled as played: one card, no discard, and the next card replaces
  normally.
- After it's in effect, a canceled card still brings the additional card.
- Brute Force (after combat): one card, no additional card.
- With a card held until after combat, the hand ends at its reduced size: no
  extra discard and no missing one.
- An empty library: no additional card and no discard. One card left: the
  replacement only.
- The opponent's cards replace normally.
- After the combat, and in a rematch, cards replace normally.
- Visit from the Capuchin takes the replacement: no additional card.
- Black Market Cache and Learjet, each with it, in the preceding order.
- `[CEL]` isn't offered before range is determined, or during damage
  resolution.

### 14.5 Dodge readers to change

- `inflict` returns early on `strike.dodge`. Stutter-Step's hand strike must
  still inflict damage, so return only when the strike isn't a hand strike
  too.
- `aggravatedStrikeDamage` (Rötschreck's gate) needs the same condition.
- The other readers ask whether the opponent dodged (`strikeDodged`), and
  need no change.

If both minions play Stutter-Step, each dodges the other, and neither is
damaged. The strike card gate under Immortal Grapple also needs no change:
`strikeDodge` isn't in `makesHandStrike`, so Stutter-Step stays refused
[LSJ 20010919].

### 14.6 Readings

The owner's standing answer is to go with these:

1. **Akram is asked before every other after-combat effect.** The new combat
   makes the others lost [LSJ 19980109], so a later question would leave
   nothing to lose.
2. **A vampire held up by Undead Persistence is "still ready",** as it is
   for Psyche! [LSJ 20030214].
3. **Infernal Pursuit `[CEL]` is played in the determine range, before
   strikes, and press steps.** `combatWindowFor` returns one window, so this
   needs `combatWindowsFor`. If that's too costly, use before strikes only,
   as for Bone Spur.
4. **Learjet comes before Infernal Pursuit's additional card.** No ruling
   gives an order.
5. **Stutter-Step `[CEL]` loses additional strikes gained earlier in the
   round:** "this vampire cannot use any additional strikes this round".

### 14.7 Build order

Build Stutter-Step first, because it reuses §13.3, then Akram, and then
Infernal Pursuit. The AI needs a score for Akram's question, Stutter-Step
`[CEL]`, and Infernal Pursuit's discard. After the wave, confirm both decks
in `docs/card-status-by-set.md`, and propose a playstyle (§5.1, answer 8).
`"bruiser"` is the starting suggestion.

### 14.8 What was built

The readings in §14.6 are built as written, reading 3 included.

**Where it is**

- **Stutter-Step:** `strikeDodge` with `withHandStrike`, the usable rule
  `notAsAdditionalStrike`, and the effect `noAdditionalStrikesSelf`.
  `dodgesOnly` in `state.ts` is the question `inflict` and
  `aggravatedStrikeDamage` now ask.
- **Akram:** `permanent.rematchAfterCombat`. `combatQueued` and
  `burnedAtCombatEnd` in `state.ts` are shared with Psyche! and
  `burnOneFightAllies`.
- **Infernal Pursuit:** the effect `extraOnReplace`. `drawToReplace` queues
  the replacement on `cf.replaceExtraOwed`, and `settleReplaceExtra` works
  through the queue one step at a time.

**What differs from the design**

1. **Akram is asked through a handler hook, `onCombatEnding`,** and the
   latch is `cf.endingAsked`, not `cf.rematchAsked`. The engine asks every
   card in play once, so the loop doesn't know about his clause.
2. **`cf.replaceExtra` holds the card's name and id as well as the seat,** so
   that the discard question can name the card that asks it.
3. **The flag for a late replacement is on the effect** (`ownReplacement`),
   not on the mode. The handler answers `replacesOnResolve` per mode.
4. **An action's own hold comes first.** Under Consign to Oblivion, Infernal
   Pursuit's replacement waits for the end of the action like the others.
5. **Each additional card is counted by watching the hand grow,** because a
   store's question means the draw isn't finished when it's asked for.
6. **Defect 11 was real, and wider than reported.** Projectile had it too
   (§13.8).

**The AI**

- Akram's question is scored as a press, after the blood it costs. The AI
  declines if its own strike ended the combat, or if he'd have no blood left.
- Stutter-Step `[CEL]` carries the tag `strikeAndDodge`. It's worth the hand
  strike, plus the dodge when the minion is losing.
- Infernal Pursuit's discard uses the score that every forced discard has:
  lose the card there are most of.

**The decks.** Both are complete, and both play `"bruiser"`. Each has a style
line of its own, because "Brujah" alone names the Anarch deck.

**Tests.** `stutter-step.test.ts` (with defect 11), `akram.test.ts`, and
`infernal-pursuit.test.ts` in `tests/cards/`, on the fixture
`block-combat.ts`, and `tests/ai/brujah-camarilla-scoring.test.ts`. The
three cards are in the fuzz game. The test for two replacements at once calls
the engine's discard twice, rather than playing a card that does it.

**Existing tests changed.** No rule expectation changed. Two tests list what
the pool holds:

- `brujah-data-wave.test.ts` lists the legacy Brujah that each wave built.
  Akram joins the list.
- `handprecons.test.ts` expected Camarilla Edition's Brujah among the
  half-built decks. It's whole now, so the test expects it among the whole
  ones.
