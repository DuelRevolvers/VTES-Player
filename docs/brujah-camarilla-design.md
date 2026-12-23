# Bundle D — Brujah (Camarilla)

Status: **APPROVED** (owner, 2026-12-18; §5.1). D1 is built (0.13.33,
§6), D2 (0.13.34, §7), D3 (0.13.35, §8), D4 (0.13.36, §9) and D5
(0.13.37, §10) and D6 (0.13.38, §11). D7 and D8 wait for Bundle C wave
138.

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

### Wave D7 — armor and weapons (2 left of 3)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Flak Jacket | C×1 | The bearer may prevent 1 damage each combat. | Likely: the "prevent 1 damage each combat" sentence is built. |
| Bundi | K×2 | Melee weapon. Strike: hand strike at +1 damage, which is both a hand strike and a melee weapon strike. The bearer may prevent 1 damage from each melee weapon strike against them. | New: a strike of two kinds at once, and prevention per strike. Rulings: it "inherits all of the properties of the base hand strike", and preventing with it doesn't force the bearer to strike with it. |
| Wooden Stake (built, wave 138) | C×1 | Melee weapon. Strike: strength damage. If it inflicts more than 1 damage on an opposing vampire in one combat, that vampire goes to torpor, the Stake moves to them, and they don't unlock as normal while they stay in torpor. | Yes (`brujah-antitribu-design.md` §10.9). Rulings: the no-unlock effect stays if the Stake is later burned or moved, and if the vampire can't have equipment, the Stake is burned but the effect still applies [LSJ 19980831]. |

### Wave D8 — strikes and the combat loop (3)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Akram (G2), primogen | C×1 | Once each turn, after combat, if he and the opposing minion are both still ready, he may burn 1 blood to begin another combat with that minion. | New. Ruling: a new combat drops any "after combat" effects except unlocks [LSJ 19980109] [RTR 20020501]. |
| Stutter-Step | C×1 K×4 | [cel] Strike: dodge. [CEL] Strike: hand strike and dodge, at close range only; not as an additional strike, and no additional strikes this round. | Dodge is built; a strike of two kinds is new (shared with Bundi). Ruling: it can't be used if only hand strikes or only dodges are allowed [LSJ 20010919]. |
| Infernal Pursuit | C×1 | [cel] Press. [CEL] For the rest of combat, each time you replace a card (this one included), draw 1 more and discard down to hand size. | Press is built; the draw rider is new. Rulings: the discard need not be a card just drawn [TOM 19950924]; if cancelled as played, only one card is drawn [LSJ 20021022]. |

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
