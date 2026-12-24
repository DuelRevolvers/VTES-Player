# Bundle C — Brujah antitribu (waves 133–138)

Status: **PLAN APPROVED (owner, 2026-12-03).** §4 is answered.
Brujah antitribu groups 2–4 opened in 0.11.99 (§0.1).

## 0. The decks and what is left

Bundle C is three legacy precons (`docs/precon-bundles-plan.md` §2). The
commons waves took four cards off the plan's original 40, so **36
distinct cards are left**: 20 vampires and 16 library cards.

| # | Deck | Set | Now | Missing |
| --- | --- | --- | ---: | --- |
| S | Brujah antitribu | Sabbat War | 78% | 20: 12 vampires, 8 library |
| T | Brujah antitribu | Third Edition | 74% | 16: 8 vampires, 8 library |
| K | Starter Kit Brujah antitribu | Third Edition | 84% | 7: 6 vampires, 1 library |

**The two full decks share no missing card.** Every card the Starter Kit
needs is also one Third Edition needs.

Re-derive with the scan in `precon-bundles-plan.md` §5. Card text and
rulings are from `data/vtes-raw.json`.

### The clan opening

Brujah antitribu groups 2–4 are not open. Opening them admits only whole
vampires, as Bundle B's opening did (0.11.88):

- **11 vampires print no ability** and enter at once: Axel Von Anders,
  Dodd, Evangeline, Frederick the Weak, Jacob Bragg, Jeremiah Noble,
  Patrick, Rodrigo, Shawnda Dorrit, Smash and Victor Tolliver. Six of
  them are in these decks.
- **28 vampires print an ability.** This bundle builds 14 of them; the
  builder gate keeps the other 14 out.
- **Three of the 17 kept-inert library cards go live:** Blood Brother
  Ambush, The Bruisers and Spoils of War
  (`plain-allies-design.md` §0).

### 0.1 Opened (0.11.99)

The opening went as predicted: crypt 298 → 309, the 11 whole vampires
and no others. It needed two vocabulary entries in `state.ts`:
`"Brujah antitribu"` in `CLANS` and `"qui"` in `DISCIPLINES`. Quietus
came with Rodrigo (G4), who prints no ability. All gates passed.

### Inert checks (CLAUDE.md, "whole and still inert")

- **Mistaken Identity** is usable "only if a Ventrue antitribu is
  hunting". No vampire in the pool is Ventrue antitribu, and no V5 card
  is. The card is inert. **The owner admitted it as an exception to the
  2026-11-29 ruling** (§4, question 2): it's built in full in wave 137
  and tested with a fixture Ventrue antitribu.
- **Hektor** gives Baali +1 bleed when they bleed his controller. No
  Baali is in the pool, so that clause can't fire yet. His first clause,
  aggravated hand strikes, works, so he's live. Both clauses are built.
- **Alessandro, Hugo and Salinger** name Lasombra and Tzimisce. Both
  clans are in the V5 pool. Live.
- **Marcel de Breau** reads Gehenna cards. The pool has them
  (`isGehenna`). Live.
- **Rigby, Sarah Brando and Sela** read bishops and archbishops. Sela is
  a bishop, and the 14 built Crusade cards make archbishops. Live.
- **Quietus (Hektor) and Obtenebration (Bronwen, Sela, Shawnda Dorrit)**
  aren't used by any library card in the pool. A vampire's disciplines
  are printed data, and the registry already carries Obtenebration on
  three admitted vampires, so no new discipline is needed.

## 1. The 30 cards by mechanic

Decks are shown as `deck×copies`, using the letters in §0.

### Wave 133 — bleed, the Edge and "since your last turn" (4)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Father Juan Carlos (G4) | Vampire | T×2 K×1 | During a bleed, may burn 1 blood for −1 bleed and +1 stealth. |
| Urraca (G4) | Vampire, bishop | T×2 K×1 | +1 bleed while you control the Edge. |
| Marcel de Breau (G3) | Vampire, archbishop of Paris | T×1 | +1 bleed. With the Edge, gain 1 pool when any Methuselah plays a Gehenna card. |
| Toy Chest Test | Master | T×1 | Requires a ready Sabbat vampire above capacity 4. Burn a Sabbat vampire below capacity 4 put into play since your last turn, if it wasn't contested. "Since your last turn" includes this turn [LSJ 20020429]. |

### Wave 134 — entering combat as an action (6)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Amelia (G2) | Vampire, bishop | S×1 | A +1 stealth Ⓓ action to enter combat with another Methuselah's vampire below capacity 4. |
| Salinger (G2) | Vampire, archbishop of Philadelphia | S×1 | A Ⓓ action to enter combat with another Methuselah's ready Lasombra or Tzimisce. +1 bleed. |
| Dogs of War | Political action | T×1 | Passes into play. Any Brujah antitribu may enter combat with a ready minion as a Ⓓ action. Burn it to cancel a blood hunt on a Brujah antitribu. Any vampire may call a referendum to burn it. [LSJ 20100909], [LSJ 20080604]. |
| Vendetta | Reaction | T×1 | When you're bled for more than 2 pool, put it on the acting minion. Brujah antitribu get +1 strength against that minion and may enter combat with it as a Ⓓ action. Burned when the minion goes to torpor. |
| Alessandro Garcia (G4) | Vampire | T×1 K×1 | +1 strength in combat with a Lasombra. |
| Hugo (G2) | Vampire | S×1 | −1 intercept against Lasombra and Tzimisce. |

### Wave 135 — strikes (6)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Stunt Cycle | Combat | T×3 K×2 | Long range only. [pot] 3R damage and prevent 1 from the opposing strike. [POT] 4R and prevent 2. An opposing minion with Celerity may burn 1 blood to prevent all of it. [ANK 20210226], [RTR 20041202]. |
| Decapitate | Combat | S×1 | [pot] A hand or melee strike at +2 damage. [POT] When the opposing vampire is going to torpor, burn them instead. [RTR 20010711]. |
| Starshell Grenade Launcher | Equipment | T×1 | Weapon: 1R aggravated, once each combat, long range only. The bearer may lock to give an acting minion −1 stealth. [LSJ 19971215], [LSJ 20011023-2], [LSJ 20020612], [ANK 20230316]. |
| Bronwen (G2) | Vampire, priscus | S×1 | Once each combat, may dodge as a strike. |
| Hektor (G4) | Vampire, priscus | T×2 K×1 | Hand strikes are aggravated. Baali get +1 bleed when bleeding you. |
| Richter (G2) | Vampire | S×1 | +1 strength. |

### Wave 136 — bishops and archbishops (6)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Crusade: Rome | Political action | T×1 | The built Crusade family, plus a rider: a Brujah antitribu unlocks during your next discard phase. |
| Armin Brenner (G4) | Vampire, archbishop of Washington, D.C. | T×2 K×1 | When a referendum he calls passes, gain 1 pool after its effects [LSJ 20090115-2]. |
| Sela (G2) | Vampire, bishop | S×1 | If she becomes an archbishop, each ready bishop your prey controls burns 1 blood. +1 bleed. |
| Sarah Brando (G2) | Vampire | S×1 | −1 stealth on actions directed at a Methuselah who controls a ready bishop or archbishop. |
| Rigby (G2) | Vampire | S×1 | When he fails to block a Sabbat vampire, move 1 blood from him to one of your predator's bishops below full capacity. |
| Reinforcements | Political action | T×1 | Requires a titled vampire. Each chosen Methuselah shuffles up to three library cards from their ash heap into their library. Removed from the game even if it fails or is canceled. |

### Wave 137 — maneuvers, the round's end and the hunt (4)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Alacrity | Action modifier | T×2 | [cel] +1 stealth. [CEL] And if the action is blocked, an optional maneuver in the first round. |
| Survivalist | Ally | S×1 | 1 life, strikes for 2R. May lock to give a Brujah antitribu you control a maneuver, even the turn he's recruited [ANK 20180517]. |
| Pulled Fangs | Combat | S×1 | At the end of a round at close range, if this minion inflicted more damage: put it on the opposing vampire and inflict 1 damage. That vampire can't hunt, and goes to torpor if it must. Two +1 stealth actions by anyone burn it. One per vampire. [TOM 19950304], [RTR 20030519], [ANK 20170202-2], [LSJ 20100709]. |
| Mistaken Identity | Reaction | S×1 | Only if a Ventrue antitribu is hunting: the action fails and the actor goes to torpor. Not usable while a block is being attempted or after one succeeds [ANK 20260316]. A failed action is not blocked, and the after-action window still opens [LSJ 20070219], [ANK 20221205]. Inert until Ventrue antitribu opens. |

### Wave 138 — equipment that moves (4)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Sword of Judgment | Equipment | S×1 | Unique melee weapon: strength+1, and an optional additional strike each round (limited), even without the weapon's strike [LSJ 20030213-2]. Only Brujah antitribu may use it; another minion may still take it [ANK 20180719-3]. |
| Wooden Stake | Equipment | S×1 | Melee weapon. More than 1 damage from it to a vampire in one combat sends that vampire to torpor, and the Stake moves onto them. They don't unlock as normal while in torpor, even if the Stake is burned or moved [LSJ 19980831]. |
| Pier 13, Port of Baltimore | Equipment (location) | S×1 | A location while in play. In your influence phase, the bearer may equip from your hand. [RTR 19960112], [LSJ 20090324], [LSJ 20080114]. |
| Rave | Action | S×1 | +1 stealth. Move blood (or life) and equipment from the actor to ready vampires you control. |

### Not in a wave

The six ability-less vampires in these decks entered with the clan
opening (§0.1).

## 2. Order

The order finishes the smallest deck first. Every wave from 133 to 136
lifts the Starter Kit.

| Deck | Finishes after |
| --- | --- |
| Starter Kit (K) | 136 |
| Third Edition (T) | 137 |
| Sabbat War (S) | 138 |

## 3. Engine work this bundle needs

These are the expected new pieces. Each is checked against the tree
before its wave is designed in detail. Some names already exist and are
the likely base: `rush`, `cannotHunt`, `noUnlock`,
`aggravatedHandStrikes`, `hasEdge`, `onCardPlayed`, `BlockFailed`,
`AshHeapCardToLibrary`, the Crusade family and the `goingToTorpor` step.

- **133:**
  - a blood burn during a bleed that trades bleed for stealth;
  - a record of when a vampire entered play, and whether it was
    contested.
- **134:**
  - a rush ability with a target filter (capacity, clan);
  - a rush granted to a clan by a card in play;
  - a rush granted against the minion a card is on;
  - strength and intercept that read the other minion's clan.
- **135:**
  - a strike that prevents damage from the opposing strike, with a blood
    burn the opponent may pay;
  - "burn instead of torpor" at `goingToTorpor`;
  - a dodge as a strike, once each combat;
  - a bleed bonus for one clan bleeding a seat.
- **136:**
  - a hook for gaining a title;
  - a payout after a referendum's effects;
  - a failed-block hook that reads the acting minion's sect;
  - stealth that reads the target Methuselah's titled vampires;
  - an ash-heap shuffle for chosen seats, and removal from the game on
    any outcome.
- **137:**
  - a maneuver granted when blocked, for the first round only;
  - a maneuver given by an ally's lock;
  - an end-of-round damage comparison;
  - a forced hunt turned into torpor;
  - a card burned after a count of actions;
  - a reaction that makes a hunt fail and sends the actor to torpor.
- **138:**
  - a weapon that sends to torpor and moves itself onto the victim;
  - "doesn't unlock while in torpor" that outlives its card;
  - a location-equipment with an influence-phase equip;
  - moving blood and equipment to several vampires.

## 4. Questions for the owner

**Answered 2026-12-03, all as recommended:** (1) open now — done in
0.11.99; (2) admit Mistaken Identity as an exception — it joins wave
137, beside Pulled Fangs, the other card that turns a hunt into torpor;
(3) the split and order stand.

1. **Open Brujah antitribu groups 2–4 now?** It admits the 11 vampires
   that print no ability and makes three kept-inert cards live (§0).
   Recommended: yes, now, as Bundle B did.
2. **Mistaken Identity: admit it while it's inert?** No Ventrue
   antitribu is in the pool, so the card can't be played. The
   2026-11-29 ruling keeps a new inert card out.
   - **Keep it out:** Sabbat War ends at 99% and stays out of the
     chooser until Ventrue antitribu opens.
   - **Admit it as an exception:** build it in full and test it with a
     fixture Ventrue antitribu. Sabbat War can reach 100%, and the card
     goes live the day Ventrue antitribu opens.

   Recommended: admit it. The printed deck carries the card, so a whole
   deck waits on one card nobody can build any better later.
3. **The wave split and order in §1–§2:** approve or reorder.

## 5. Wave 133 — design (bleed, the Edge and "since your last turn")

### 5.1 The cards

| Card | Text |
| --- | --- |
| Father Juan Carlos (G4) | Sabbat: During a bleed action, Father Juan may burn a blood to get −1 bleed and +1 stealth. |
| Urraca (G4) | Sabbat bishop: While you control the Edge, Urraca gets +1 bleed. |
| Marcel de Breau (G3) | Sabbat Archbishop of Paris: If you have the Edge, you gain a pool when any Methuselah plays a Gehenna card. +1 bleed. |
| Toy Chest Test | Master. Requires a ready Sabbat vampire with a capacity above 4. Burn a Sabbat vampire with a capacity below 4 that has been put into play since your last turn (not usable on a vampire that has been contested). |

### 5.2 What already exists, and what is new

- **Urraca** is data: the conditional static `controller.hasEdge` with
  `bleed: 1`, the shape "while you have the Edge" already uses.
- **Marcel** uses the `onCardPlayed` hook (wave 124), which fires at
  `CardPlayed` for every card in play, crypt abilities included. A
  cancelled card still counts as played, so the hook fires for it too.
  "A Gehenna card" is the `gehenna` tag that `isGehennaCard` reads; the
  hook gets the same tags in `info.tags`. New: a small `isGehennaTags`
  helper that `isGehennaCard` calls, so both read one spelling.
- **Father Juan** is the `discardFor` shape with blood as the price. New:
  a crypt field, `burnBloodFor: { when: "ownBleed", bleed: -1, stealth: 1 }`.
  It's offered only while he's the actor of a bleed action and stealth is
  needed (p. 26, `stealthIsNeeded`), as Abraham DuSable's stealth is. The
  card prints no limit, so he may use it again each time stealth is
  needed and he has blood. The blood burn self-limits it, so it needs no
  latch. A bleed can't go below 0.
- **Toy Chest Test** needs three new pieces:
  1. `MinionState.enteredPlayTurn`, stamped in the reducers for
     `VampireEnteredPlay` (influence and Gather) and
     `VampireTokenEnteredPlay`, as `lastDiablerieTurn` is stamped.
     A vampire that changes control isn't put into play, so it keeps its
     stamp.
  2. `MinionState.contested`, set in the `ContestBegan` reducer when a
     minion is contested. It stays set after the contest ends.
  3. `enteredPlaySinceLastTurn(state, m, since)` in `derived.ts`, the
     third sibling of `committedDiablerieSinceLastTurn`, on the same
     [LSJ 20020429] window: your current turn counts, your last turn
     doesn't.

  The requirement joins the one `.some()` in
  `controllerMeetsRequirements` as `requiresControlledCapacityAbove: 4`
  beside `requiresControlledSect`, so one vampire must be both Sabbat
  and above capacity 4. Two separate checks would let a Sabbat
  capacity-3 vampire and an independent capacity-8 vampire pass
  together.

  The target is any Methuselah's vampire, your own included, ready or in
  torpor, because the card says neither "another" nor "ready". It must
  be Sabbat, below capacity 4 (derived capacity), stamped since your
  last turn, and never contested. The master card is played in your
  master phase like any master.

### 5.3 Tests (scenario, per card)

- **Father Juan Carlos:** offered on his own bleed when a blocker
  attempts and stealth is needed; each use burns 1 blood, adds 1
  stealth and takes 1 bleed off. Negative space: not offered on a hunt,
  on a stablemate's bleed, when stealth isn't needed, or with no blood.
  A bleed of 1 drops to 0, not below.
- **Urraca:** bleeds for 2 with the Edge and 1 without it; the bonus
  moves when the Edge does.
- **Marcel de Breau:** his controller gains 1 pool when any seat plays a
  Gehenna card while that controller has the Edge. Negative space: no
  gain without the Edge or when another seat holds it, and none for a
  non-Gehenna card. A cancelled card is not re-tested here: the
  `onCardPlayed` hook fires before any cancel, which Swiss Cut's tests
  already pin.
- **Toy Chest Test:** burns a Sabbat capacity-3 vampire influenced out
  during the target seat's last turn. Negative space: not offered for
  a vampire put into play before your last turn ended, a vampire put
  into play during your last turn, a capacity-4 vampire, a non-Sabbat
  vampire, or one that was contested; not playable when your only
  vampire above capacity 4 is in torpor or isn't Sabbat, or when the
  Sabbat one and the big one are two different vampires.

### 5.4 Questions for the owner

**Answered 2026-12-03.** (1) The owner first chose once per action, then
reversed it the same day: **Father Juan may use it again and again while
he has blood**, each use still offered only when stealth is needed
(p. 26), the reading [TOM 19960109] gives Corpse Minion. (2) Both, as
recommended. The design was approved.

1. **Father Juan: can he use it more than once in one bleed?**
   Recommended: yes, once each time stealth is needed, because the card
   prints no limit.
2. **Toy Chest Test: can it burn your own vampire, or one in torpor?**
   Recommended: yes to both, because the card says neither "another"
   nor "ready".

### 5.5 Built (0.12.00)

- **Father Juan Carlos** extends `stealthGrant` (Abderrahim's clause)
  rather than adding a sibling: `who.self`, `actionKinds` and a paired
  `bleed`. No latch, by the owner's final ruling; the blood and p. 26
  limit it. A bleed driven below 0 burns nothing and takes no Edge.
- **Urraca** is `condCrypt` with `controller.hasEdge`.
- **Marcel de Breau** is `flatCrypt` (+1 bleed) plus the bespoke
  `marcelDeBreau` on `onCardPlayed`, reading `isGehennaTags`, which
  `isGehennaCard` now calls. **Trap found:** `specByName` searches
  `cardSpecs` only, so a bespoke wrapper over a CRYPT spec must look in
  `cryptSpecs`; the first build threw at load.
- **Toy Chest Test:** `MinionState.enteredPlayTurn` (stamped in the
  `VampireEnteredPlay` and `VampireTokenEnteredPlay` reducers),
  `MinionState.contested` (set in `ContestBegan`),
  `enteredPlaySinceLastTurn`, the `burnRecentVampire` master effect with
  one predicate `recentVampireOk` for the offer and the resolution, and
  `requiresControlledCapacityAbove` inside the one `.some()` of
  `controllerMeetsRequirements`.
- The fuzz roster adds the three vampires and Toy Chest Test.
- No engine defect surfaced. One test-only trap: the fixture hand already
  holds a card with id `c1`, and a test card reusing it resolved the
  fixture's Conditioning instead.

Tests: `tests/cards/brujah-antitribu-bleed.test.ts` (17).

## 6. Wave 134 — design (entering combat as an action)

### 6.1 The cards (printed text from `data/vtes-raw.json`)

| Card | Text |
| --- | --- |
| Amelia (G2) | "Sabbat bishop: Amelia can enter combat with any vampire of capacity below 4 controlled by another Methuselah as a +1 stealth Ⓓ action." |
| Salinger (G2) | "Sabbat Archbishop of Philadelphia: As a Ⓓ action, Salinger may enter combat with any ready Lasombra or Tzimisce controlled by another Methuselah. +1 bleed." |
| Dogs of War | "If this referendum passes, put this card in play. Any Brujah antitribu may enter combat with a ready minion as a Ⓓ action. You may burn this card to cancel a blood hunt called on a Brujah antitribu. Any vampire may call a referendum to burn this card as a +1 stealth political action." [LSJ 20100909], [LSJ 20080604] |
| Vendetta | "Only usable when you are successfully bled for more than 2 pool. Put this card on the acting minion. Brujah antitribu get +1 strength in combat with the minion with this card. Any ready Brujah antitribu may enter combat with this vampire as a Ⓓ action. Burn this card if this minion goes to torpor." [LSJ 20080604] |
| Alessandro Garcia (G4) | "Sabbat: Alessandro gets +1 strength in combat with a Lasombra." |
| Hugo (G2) | "Sabbat: Hugo gets -1 intercept against Lasombra and Tzimisce." |

### 6.2 What already exists

- **`rushGrant`** (`permanentRushGrant`) covers every rush in the wave:
  bearer scope (Amelia, Salinger, as Templar), clan-filtered "any"
  actors (Dogs of War, Vendetta, as Open War and Veneficorum Artum
  Sanguis), a bearer target (Vendetta, as Hunting the Quarry),
  `vampireMaxCapacity` (Amelia: 3), `othersOnly` and `stealth`. Targets
  are ready by default. `grantRequirement` already marks a clan-filtered
  grant as an action requiring that clan [LSJ 20080604].
- **`inCombatWith: { clan }`** (Kevin Jackson) is Alessandro whole.
- **`refPutInPlay`** puts Dogs of War in play; **`vulnerableTo`** with
  `via: "politicalAction"` and `stealth: 1` is its burn referendum
  (Templar's clause, with no sect filter). The two actions are separate
  grants, so one minion may take each once a turn [LSJ 20100909].
- **`ops.cancelBloodHunt()`** (Absolution) cancels a blood hunt's burn.
- **`afterResolutionByTarget`** and **`currentBleed`** (Burnt Offerings,
  Fever Pitch) give Vendetta its window and the bleed amount.
- **`burnWhenBearerLeavesReady`** (Heroic Might) is "burn this card if
  this minion goes to torpor".

### 6.3 What is new

1. **A target clan UNION on `rushGrant`** — Salinger's "Lasombra or
   Tzimisce". `matches` already reads a list; only the spec type lacks
   `target.clan`.
2. **An acting-minion clan UNION on `ConditionalStatic`** — Hugo's
   "against Lasombra and Tzimisce" is one condition, not two.
   `actingMinion.clan` becomes `string | string[]`.
3. **Dogs of War's blood hunt cancel** — a seat card that offers "burn
   this card" in the blood hunt's `referendum.afterResolution` step when
   the hunted vampire is Brujah antitribu, calling `cancelBloodHunt()`.
   Absolution's handler is the model (`blood-hunt-answers-design.md` §1).
4. **Vendetta's three pieces:**
   - a usable condition `ifBledForMoreThan: 2`, read off `currentBleed`
     beside `ifBleedSucceeded`;
   - an effect that puts the reaction ON the acting minion, controlled
     by the player who played it (Melange's `attachToActorOnBlock`, at
     resolution instead of on a block);
   - a bearer static `foeStrength: { clan, amount }` — "Brujah antitribu
     get +1 strength in combat with the minion with this card" — read
     where the OPPOSING combatant's strength is derived, so it lasts
     exactly as long as the combat.

### 6.4 Tests (scenario, per card)

- **Amelia:** offered against another seat's vampire of capacity 3, with
  +1 stealth; not against capacity 4, not against her own side's.
- **Salinger:** offered against a ready Lasombra and a ready Tzimisce of
  another seat; not against a Brujah antitribu, not against one in
  torpor; +1 bleed.
- **Dogs of War:** passes into play; a Brujah antitribu is offered the
  rush, another clan isn't; the burn referendum is offered to any
  vampire; the cancel is offered on a blood hunt against a Brujah
  antitribu and not on one against another clan, and the vampire isn't
  burned.
- **Vendetta:** offered after a successful bleed for 3; not for 2, not
  after a failed bleed; lands on the acting minion; a Brujah antitribu
  gets +1 strength in combat with that minion and another clan doesn't;
  the rush is offered to a ready Brujah antitribu of any seat; the card
  burns when its minion goes to torpor.
- **Alessandro:** +1 strength against a Lasombra only.
- **Hugo:** −1 intercept against a Lasombra and a Tzimisce acting, none
  against a Brujah acting.

The fuzz roster gains the four vampires and both library cards.

### 6.5 Questions for the owner

1. **Dogs of War: when can you cancel the blood hunt?** The card says
   "cancel a blood hunt called on a Brujah antitribu" and names no
   moment. Recommended: after the votes, when it has passed and before
   the vampire burns, as Absolution does. That's when the card matters,
   and you don't burn it on a hunt that would have failed. The other
   reading lets you cancel it as soon as it's called, before anyone
   votes.
2. **Vendetta: what counts as "bled for more than 2 pool"?**
   Recommended: the bleed's amount when it resolves, after every
   modifier, the reading Fever Pitch uses ("for 1 or more"). The other
   reading is the pool you actually lose, which differs only when you
   have less pool than the bleed.

**Answered December 6, 2026, both as recommended:** (1) Dogs of War
cancels after the votes, when the blood hunt has passed and before the
vampire burns; (2) Vendetta reads the bleed's amount when it resolves,
after every modifier.

### 6.6 Built (0.12.34)

**What was built:**

- **Amelia and Salinger** are `rushCrypt`, the crypt rush Uta Kovacs and
  Gustaphe use, not `permanent.rushGrant` with bearer scope. `spec.rush`
  gains `stealth`, `vampireMaxCapacity` and `clans` (a union). All three
  go through `RushTargetFilter`, so `rushTargetOk` asks them as the
  option is offered and again at resolution: a target that has grown to
  capacity 4 by then fizzles Amelia's action [LSJ 20070411].
  `RushTargetFilter` gains `clans`, `notClan` and `vampireMaxCapacity`.
- **Alessandro Garcia** is `condCrypt` with `inCombatWith: { clan:
  "Lasombra" }`, Kevin Jackson's condition.
- **Hugo** is `condCrypt` with `actingMinion: { clan: ["Lasombra",
  "Tzimisce"] }`. `ConditionalStatic.actingMinion.clan` is now `string |
  string[]`, read as a union.
- **Dogs of War** is a spec: `refPutInPlay`, a seat permanent whose
  `rushGrant` lets any Brujah antitribu rush any ready minion, and
  `vulnerableTo` for the +1 stealth burn referendum. The rush and the
  referendum are separate actions [LSJ 20100909], and the rush requires
  Brujah antitribu [LSJ 20080604]. The bespoke `dogsOfWar` wraps the spec
  to add the blood hunt cancel. Its controller is offered it in the
  blood hunt's `referendum.afterResolution` step, when the hunted
  vampire is Brujah antitribu. Taking it burns the card and calls
  Absolution's `ops.cancelBloodHunt()`. "You" is the card's controller,
  whoever controls the hunted vampire.
- **Vendetta** is a reaction with two usability rules,
  `afterResolutionByTarget` and `ifBleedSucceeded`. It also has a new
  `ifBledForMoreThan: 2` gate, read off the bleed's amount as it
  resolved. `afterResolutionAttach` gains `onActor`: the card goes on
  the acting minion and is controlled by the player who played it
  (p. 16). Two more pieces:
  - The strength is Kevin Jackson's `opposingStrengthBonus` with a clan
    filter. §6.3's "new `foeStrength`" already existed under that name.
  - The new permanent clause `burnWhenBearerToTorpor` burns the card on
    `onLeaveReady` with `how: "torpor"` only. A burn or a removal takes
    the card with the minion anyway.

**Where §6.2 and §6.3 were wrong.** Each item was checked against the tree.

- **The rush primitive.** Amelia and Salinger are crypt rushes
  (`spec.rush`), not `permanent.rushGrant` with bearer scope "as
  Templar".
- **The rush's target clan.** `rushGrant` didn't need a `target.clan`,
  because Salinger's union lives on `RushTargetFilter.clans`.
- **The strength static.** `foeStrength` already existed as
  `opposingStrengthBonus`.
- **The burn clause.** `burnWhenBearerLeavesReady` is an `attachSelf`
  clause that fires on any leave-ready, not only torpor. Vendetta says
  torpor, so it needed its own clause.
- **The bleed amount.** `currentBleed` isn't safe for Vendetta's window
  (defect 2 below).

**Three engine defects:**

1. **A rush granted by a card in play was never re-asked at
   resolution.** `permanentRushGrant` built its own target test and
   passed no `rushTargetFilter` to its action, so `startRushCombat` had
   nothing to re-check. Wave 116 fixed the crypt and ally rush
   (`rushGrant`) and not this one. As a result, Scourge's capacity bound
   and Templar's "controlled by another Methuselah" were asked only when
   the option was offered. Now one `targetFilter` goes through
   `rushTargetOk` for the offer and the resolution. `rushGrant` also
   built its filter twice, a spread at the offer and a hand list at the
   re-ask; it now builds one object.
2. **After-resolution bleed readers re-derived the bleed from the board
   as it is now.** A successful bleed takes the Edge, so Urraca, who has
   "+1 bleed while you control the Edge", bleeds for 2 and then reads 3
   in the window after. If Vendetta had used `currentBleed`, it would
   have been offered for a 2-pool bleed. `ActionFrame.resolvedBleed`
   stamps the amount as the bleed resolves: after every modifier, before
   `bleedPoolCap`, as ruled. `ifBleedSucceeded` now reads it too. Its
   other readers are Fever Pitch, Burnt Offerings and Innocent
   Bystander. The test pins the drift: the stamp is 2 while
   `currentBleed` reads 3.
3. **The end of an action could hang the game.** This one predates the
   wave; the new deck dealt it in. A 120-seed fuzz sweep (the standing
   ten seeds are a guard, not a search) hung on seed 57.
   - **The sequence:** Arson's "do not replace until after the action"
     draws in `finishAction`. The seat held a Black Market Cache with
     cards on it, so the draw raised "draw from the Cache instead?".
     `finishAction` then called `pop()`, which took that question off
     the stack instead of the action.
   - **The loop:** the action stayed at `afterResolution`, and `settle`
     finished it again, forever, emitting nothing.
   - **The fix:** `finishAction` now removes its own frame by identity.
     The question stays on the stack and is answered after the action
     has ended, which is when the delayed replacement draws.
   - **Why the fuzz never saw it:** it needs the after-resolution
     window to have opened (a seat holding a card for it). With the
     window closed, the action ends inside resolution, where choices are
     deferred until after the pop.
   - **The test:** "ending an action whose replacement draw asks a
     question" fails on the old code and passes now.

**A reading taken, for the owner to confirm.** On an ALLY, Vendetta
still lands, and its strength clause, which names "the minion with this
card", still applies. It offers no rush, because the card says "enter combat with this vampire"
and an ally is not one (the card's own word, p. 16). A bleed of 3 by an
ally, such as Political Ally, makes this reachable. If you'd rather let
Brujah antitribu rush an ally that has Vendetta, the change is one line:
the rush's target `kind`.

**Found here, all fixed in 0.12.38** (owner answers 12–14 in
`hand-play-design.md` §9.5). Vendetta's rush now takes any bearer, an
ally included (the one-line `kind` change). Secure Haven guards the
bearer branch. A prey-scope rush carries `preyOfSeat`, which is asked
again at resolution. Tolls are charged just after `ActionAnnounced` on all
three paths, so an `onActionAnnounced` hook sees the actor's blood before
the toll; seeds 17 and 88 joined the standing fuzz seeds. The entries that
follow are the record of what was found:

- **Secure Haven on a bearer.** The bearer-scope branch of
  `permanentRushGrant` doesn't ask `untargetableBy`, while the any and
  prey branches do. Blood Hunt, Haven Uncovered and Vendetta all grant a
  rush on the bearer. Whether a bearer in a Secure Haven can still be
  rushed through such a card is a rules question, not a typo, so it's
  left for its own look.
- **The prey seat.** A prey-scope rush's target seat isn't re-asked at
  resolution.
- **An action toll sits between the lock and the announcement.** Seed 88
  of the sweep fails the fuzz invariant "every `ActionAnnounced` is
  immediately preceded by its actor's `MinionLocked`".
  - **What happened:** Salinger put Enrage superior on a Tremere, which
    must burn 2 blood to attempt any action except hunts and actions to
    enter combat. That Tremere then stole a location.
  - **Why it trips:** all three announcement paths (built-in, from a
    card, granted by a card in play) call `chargeActionTolls` between the
    lock and the announcement. The rule is kept, because the toll is
    paid as the action is attempted. Only the invariant's "immediately"
    breaks. Kaymakli Barrier's surcharge does the same.
  - **Two ways to settle it:**
    - Move the tolls after `ActionAnnounced` on all three paths, as
      `chargeBleedAnnounceTax` already is. This changes what an
      `onActionAnnounced` hook sees of the actor's blood.
    - Teach the invariant to allow the actor's own toll between the two
      events.

    It's a sequencing choice for the owner, so it's left as it is. The
    standing ten seeds never deal it.

**The wider sweep:** seeds 11 to 120. All pass except seed 88 above,
once the hang is fixed. Across seeds 58 to 120:

- Amelia's and Salinger's rushes were offered thousands of times.
- Dogs of War was offered as a play 29 times, and its burn referendum
  30 times.
- Its rush, its blood hunt cancel and Vendetta never came up, so the
  scenario tests are their coverage.

**Tests:** `tests/cards/brujah-antitribu-combat.test.ts` (35 tests: 33
for the six cards, 2 for the end-of-action hang). The
fuzz roster adds the four vampires as Brujah antitribu, with Amelia's
and Salinger's titles. Its `q` minion becomes a Lasombra on two seats
and a Tzimisce on the other two. Dogs of War and Vendetta join the
library.

### 6.7 Two builds, merged (0.12.58)

Wave 134 was built twice, in two sessions: 0.12.04 on `main` and 0.12.34
on the hand play branch. The merge in 0.12.58 keeps the 0.12.34 build
(§6.6), whose readings carry the December 6 answers above and the
December 7 ruling that an ally carrying Vendetta can be rushed
(`hand-play-design.md` §9.5 answer 13).

- **Removed:** 0.12.04's `attachSelfToActor`, `ifBledForMoreThanTwo` and
  `permanent.cancelBloodHuntOn`. No card used them after the merge, and
  each was a second model of a rule the 0.12.34 build already has
  (`afterResolutionAttach` with `onActor`, `ifBledForMoreThan`, the
  bespoke `dogsOfWar`).
- **Kept from 0.12.04:** `rushGrant.target.clan` and the union
  `actingMinion.clan`, which other cards share.
- **Tests:** both files run against the one build.
  `brujah-antitribu-rush.test.ts` now asks for the 0.12.34 option ids:
  `act:Amelia (G2):V1:<target>` and `cancelBloodHunt`.
- **Fuzz:** the four vampires carry their printed Disciplines (neither
  build had them all).

## 7. Wave 135 — design (strikes)

### 7.1 The cards (printed text from `data/vtes-raw.json`)

| Card | Text |
| --- | --- |
| Stunt Cycle | "Only usable at long range. [pot] Strike: 3R damage, and prevent 1 damage from the opposing minion's strike during this strike resolution. If the opposing minion has Celerity [cel], he or she can burn 1 blood to prevent all damage from this strike. [POT] As above, but for 4R damage and prevent 2 damage from the opposing minion's strike." [ANK 20210226], [RTR 20041202], [ANK 20200318] |
| Decapitate | "[pot] Strike: hand strike or use a melee weapon strike. This strike is at +2 damage. [POT] Only usable when the opposing vampire is going into torpor; not usable by a vampire being burned or going into torpor. Burn the opposing vampire instead of sending that vampire to torpor." [RTR 19960221], [RTR 19970630], [RTR 20010711] |
| Starshell Grenade Launcher | "Weapon. 1R aggravated damage each strike, only usable once per combat, and only usable at long range. The minion with this equipment may lock to give an acting minion -1 stealth for the current action." [LSJ 19971215], [LSJ 20011023-2], [ANK 20230316], [LSJ 20020612] |
| Bronwen (G2) | "Sabbat priscus: Once each combat, Bronwen may dodge as a strike." |
| Hektor (G4) | "Sabbat priscus: Damage from Hektor's hand strikes is aggravated. Baali get +1 bleed when bleeding you." |
| Richter, The Templar of Du Mont (G2) | "Sabbat: +1 strength." |

All six are live in today's pool except one clause. Stunt Cycle and
Decapitate need Potence, which the pool has. **Hektor's Baali clause
can't fire yet** because no Baali vampire is open. It is still built
and tested with a fixture Baali ("we can't half-ass any card"), the
same way wave 133 handled unreachable clauses.

### 7.2 What already exists

- **Bronwen** is Eugene (G4) whole: `grantsStrikePerCombat: { kind:
  "dodge" }`.
- **Richter** is `statics: { strength: 1 }`.
- **Hektor's first sentence** is the `aggravatedHandStrikes` static
  (already on a crypt card). **His second** is an aura with `clan:
  "Baali"` and `bleedAgainstController: 1`, the shape Aranthebes uses
  with the opposite sign.
- **Starshell's weapon** is all existing fields: `damage: 1`, `ranged`,
  `aggravated`, `onlyAtLongRange`, and `usableOnce: "combat"`. That last
  field is already keyed on the card instance, so a second copy gives a
  second use [ANK 20230316]. Like RPG Launcher, it isn't tagged `gun`,
  because its text doesn't say gun.
- **Starshell's lock** copies the Aranthebes handler, which already
  offers "lock to give an acting minion −1 stealth" in `action.effects`
  and emits `StealthModified` with delta −1.
- **Decapitate basic** is `strikeHandBonus` with `bonus: 2` and
  `orMeleeWeapon` (the Anticipation shape). Extra damage inherits the
  strike's properties [RTR 19970630], and a strike that deals no damage
  still deals none [RTR 19960221]. Both are already true of the
  primitive.
- **Decapitate superior** is Amaranth's shape: played into
  `combat.goingToTorpor`, the torpor replaced rather than prevented
  (`TorporPrevented`, so no Minor Boon or Bravo hook fires).
- **Stunt Cycle's gate and damage** are `onlyAtLongRange` and
  `strikeDamage` (3R, or 4R at superior).

### 7.3 What is new

1. **Bug: `bleedAuraAgainst` reads only seat permanents.** It walks
   `getSeat(state, target).permanents` (`derived.ts:517`), and a
   vampire's own card is ATTACHED to the vampire. So Hektor's clause
   would compile, pass a test that puts the aura on a seat card, and
   never fire in a game. The fix walks every entry the target seat
   controls (its seat cards and the cards on its minions), with the
   existing `controller` check unchanged. Aranthebes keeps working,
   because it is a seat card.
2. **Stunt Cycle's prevention.** A rider on `strikeDamage`:
   `preventOpposing: n`. It records on the opposing strike's damage
   item, at the push chokepoint (beside `fromGun` and
   `fromInitialStrike`), an automatic prevention of n, applied before
   the damage window opens. If fewer points are left, it prevents them
   all [RTR 20041202]. Unused points are lost and don't carry over
   [ANK 20200318]. It applies to aggravated damage too, since the card
   doesn't exclude it.
3. **Stunt Cycle's Celerity escape.** The rider `celerityEscape` stamps
   the item with `escape: { discipline: "cel", blood: 1 }`. The damage
   window then offers the victim's seat a sibling of
   `initialStrikeBuyOption`: `prevent:escape`, "Burn 1 blood: prevent
   all damage from this strike". It's offered only when the victim has
   Celerity at any level and at least 1 blood. Card cost reducers don't
   reduce this blood [ANK 20210226], because it isn't the card's cost.
4. **Decapitate superior.** A bespoke handler beside Amaranth's. It's
   offered in `combat.goingToTorpor` to a combatant who:
   - is a vampire with superior Potence;
   - is not going to torpor or being burned;
   - faces an opposing vampire with `torporPending`.

   It re-checks the requirements through `meetsRequirements`. On
   resolution it re-checks both vampires, emits `TorporPrevented`, and
   burns the opposing vampire. Sequencing follows [RTR 20010711]: a card
   played first that stops the torpor (Undead Persistence basic) clears
   `torporPending`, so Decapitate isn't offered.
5. **Starshell's lock.** An `abilityOptions` handler on the equipment
   entry. It's offered to the bearer's controller in `action.effects`
   while the bearer is unlocked and some minion is acting, and it locks
   the BEARER, not the card. The rulings each map to something:
   - No block attempt is needed [LSJ 20020612], so the option doesn't
     read `blockAttempt`.
   - It can be used again if the bearer unlocks [LSJ 20011023-2], so
     there's no latch, because the lock is the limit.
   - Using it doesn't commit the bearer to striking with the Launcher
     [LSJ 19971215]. Nothing is built for this; a test asserts it.

### 7.4 Tests (scenario, per card)

- **Stunt Cycle:**
  - not offered at close range;
  - at long range, 3R damage lands, and the opposing hand strike of 2
    deals 1;
  - superior deals 4R and prevents 2, and a strike of 1 is fully
    prevented with nothing carried over;
  - an opposing vampire with Celerity is offered the escape, and taking
    it burns 1 blood and stops all of the strike's damage;
  - one without Celerity isn't offered it, nor is one with 0 blood.
- **Decapitate:**
  - basic offers a hand strike and one option per melee weapon at +2,
    with no gun option;
  - superior burns an opposing vampire going to torpor;
  - it isn't offered when the player is also going to torpor, against
    an ally, or with only basic Potence;
  - after Undead Persistence basic, it isn't offered.
- **Starshell Grenade Launcher:**
  - 1R aggravated at long range, once each combat; a second copy strikes
    again;
  - not offered at close range;
  - the bearer locks to give −1 stealth during another seat's action,
    with no block attempt, and isn't offered while locked;
  - unlocked again, it's offered again;
  - a blocking bearer may still hand strike.
- **Bronwen:** a dodge strike once each combat, and not twice.
- **Hektor:**
  - his hand strikes are aggravated, and a weapon strike isn't;
  - a fixture Baali bleeding his controller gets +1 bleed;
  - a Brujah bleeding his controller doesn't;
  - a Baali bleeding another seat doesn't;
  - the bonus still applies while Hektor is in torpor [LSJ 20011022].
- **Richter:** strength 2 in combat.
- **Aranthebes** keeps passing unchanged, which is the regression check
  for item 1.

The fuzz roster gains the three vampires, with their printed clan, and
the three library cards.

### 7.5 Questions for the owner

1. **Stunt Cycle against a first strike.** "Prevent 1 damage from the
   opposing minion's strike during this strike resolution." When the
   opposing strike has first strike, it resolves before Stunt Cycle's
   strike in the same strike resolution (p. 33). Recommended: the
   prevention still applies to it. The card names the strike resolution,
   not the order inside it, and Forearm Block already works this way
   ("including any currently-resolving hand strike"). The other reading
   applies it only when the two strikes resolve together.
2. **Stunt Cycle's escape for an ally.** "If the opposing minion has
   Celerity, he or she can burn 1 blood." An ally has life, not blood.
   Recommended: vampires only, with Celerity read from the vampire's
   own Disciplines, not from a card that lets it play cards as though
   it had them. The other reading lets an ally with Celerity burn 1
   life.

**Answers (owner, 2026-12-06):** 1. Yes, the prevention works against a
first strike. 2. **Any minion with Celerity** can escape: a vampire's own
Disciplines, or an ally's "as a vampire" levels, burning 1 life.

**Agent of Power** (owner, 2026-12-06): keep all 32 Disciplines, as
built (`data-cards-plan.md` §7.2).

### 7.6 Built (0.12.07)

All six cards, 21 scenario tests in
`tests/cards/brujah-antitribu-strikes.test.ts`.

- **A second defect beside item 1:** `cryptEntry` returned only statics
  and tags, so a crypt card's `aura` never reached its vampire. It now
  carries `aura`, and `src/ui/decks.ts`, the fuzz roster and the test
  helper copy it.
- **Decapitate's "not going into torpor" asks `isReady`.** A vampire whose
  aggravated damage sends it to torpor is `inTorpor` at once, not
  `torporPending`, so the narrower check offered the card to it. The
  player is anyone who can play superior Potence; the card doesn't say
  vampire.
- **Baali** joins `OWNER_ADMITTED` in `clan-vocabulary.test.ts`, with
  §7.1 as the record, beside Swiss Cut's Giovanni.
- `canPlayMode` is exported from `compile.ts` for the superior check.
- The Brujah antitribu deck (Sabbat War) went from 85% to 89%.

## 8. Wave 136 — design (bishops and archbishops)

Six cards. After this wave the Starter Kit is at 100% (§2).

### 8.1 The cards (printed text from `data/vtes-raw.json`)

| Card | Id | Text |
| --- | --- | --- |
| Crusade: Rome | 100471 | Requires a Sabbat vampire. Title. If this referendum is successful, put this card on the acting vampire to represent the unique Sabbat title of Archbishop of Rome. This could lead to a contested title. If this vampire is Brujah antitribu, he or she unlocks during your next discard phase. |
| Armin Brenner (G4) | 200138 | Sabbat Archbishop of Washington, D.C.: When a referendum Armin calls passes, you gain 1 pool after resolving the referendum. Ruling: after the referendum effects, including any oust and pool gained from it [LSJ 20090115-2]. |
| Sela (G2) | 201259 | Sabbat bishop: If Sela becomes an archbishop, each ready bishop controlled by your prey burns 1 blood. +1 bleed. |
| Sarah Brando (G2) | 201237 | Sabbat: Sarah gets -1 stealth during actions directed at a Methuselah who controls a ready bishop or archbishop. |
| Rigby, Crusade Vanguard (G2) | 201190 | Sabbat: If Rigby attempts to block a Sabbat vampire and fails, and any of your predator's bishops are not at full capacity, move 1 blood from Rigby to one of those bishops. |
| Reinforcements | 101590 | Requires a titled vampire. Choose one or more Methuselahs. Successful referendum means each chosen Methuselah chooses up to three library cards in their ash heap and shuffles them into their library. Remove this card from the game, even if the action or the referendum fails or is canceled. |

Sela's advanced card (201260) isn't in any of these decks or the pool, so
no merge can make her an archbishop here.

### 8.2 What already exists

- **Crusade: Rome** is one row of the `crusade` factory in `cards.ts`:
  `[100471, "Rome", "Brujah antitribu"]`. The factory already carries the
  "unlocks during your next discard phase if this clan" rider
  (`unlockBearerAtNextDiscardIfClan`, Berlin and Istanbul). No new code.
- **Armin Brenner** uses `onReferendumPassed`, which already fires at the
  point [LSJ 20090115-2] names: in `closeReferendumAftermath`, after any
  oust. Guru is the model. It walks `allEntries`, so a crypt card's entry
  is reached. The handler wraps a crypt spec, so it reads `cryptSpecs`,
  not `specByName` (wave 133's lesson).
- **Sela's +1 bleed** is an existing static.
- **Sarah Brando's stealth** is a conditional static. `controller.
  targetControlsReadyClan` is the sibling it copies.
- **Rigby's trigger point** exists: every failed block passes through the
  `BlockFailed` branch of `applyToFrames` (Faceless Night uses it).
- **Reinforcements:** `chosenSeats` (wave 132) for "choose one or more
  Methuselahs", `ashToLibrary` and `shuffleLibrary` for the move, and the
  `CardRemovedFromGame` event for the removal.

### 8.3 What is new

1. **A title-gained hook, `onTitleGained`, for Sela.** `TitleGranted` is
   emitted at four sites in `engine.ts`. The hook fires once, from the
   one point every `TitleGranted` passes through, and it hands the
   handler the title the minion held **before** the grant. Sela's
   handler acts only when the new title is archbishop and the old one
   wasn't (question 1). Her controller's prey at that moment is the one
   whose ready bishops each burn 1 blood. A bishop with no blood burns
   nothing.
2. **`targetControlsReadyTitle`, for Sarah Brando.** A new condition
   beside `targetControlsReadyClan`: the action is directed (p. 25) and
   its target seat controls a ready minion whose title is in the list
   (`["bishop", "archbishop"]`). It's read every time stealth is
   computed, so a bishop going to torpor mid-action changes it. "Ready"
   means not in torpor, as everywhere in this bundle (§6.7).
3. **A failed-block hook, `onBlockFailed`, for Rigby.** It fires from the
   `BlockFailed` branch of `applyToFrames`, so all three failure sites
   reach it. Rigby's handler checks that he's the blocker, the acting
   minion is a Sabbat vampire, Rigby has blood, and his controller's
   predator has at least one bishop below capacity. With one such
   bishop, 1 blood moves. With two or more, Rigby's controller picks
   one in a choice frame. Torpid bishops count; the card doesn't say
   ready.
4. **A played card removed from the game on any outcome, for
   Reinforcements.** A new spec flag, `removedFromGameAfterPlay`. A
   played card reaches the ash heap through eight `CardBurned` emit sites
   (resolved, blocked, referendum failed, canceled, and others). Rather
   than teach all eight, they're routed through one helper that emits
   `CardRemovedFromGame` instead when the flag is set. The other cards
   that go through these sites are unchanged; a test pins that.
5. **A new referendum effect, `refAshHeapToLibrary`, for
   Reinforcements.** For each chosen seat, starting with the caller and
   going to the left (question 2), that seat picks up to three library
   cards from its own ash heap, one at a time, with `pass` to stop early
   (the sequential-picker pattern, `cheap-tail-design.md` §1). Crypt
   cards in the ash heap aren't offered. The library is shuffled once
   after the moves, and only if at least one card moved. It moves no
   pool, so `referendumPolarity` records it as neutral.

### 8.4 Tests (scenario, per card)

- **Crusade: Rome:** a Brujah antitribu bearer unlocks in the next discard
  phase; a Sabbat vampire of another clan doesn't; a second Archbishop of
  Rome contests it.
- **Armin Brenner:** a passing referendum he called gives 1 pool after its
  effects; one he called that fails gives nothing; one another vampire
  called gives nothing.
- **Sela:** Crusade: Rome on Sela burns 1 blood from each ready prey
  bishop; a torpid prey bishop and a bishop of a seat other than the prey
  keep their blood; a Crusade on another vampire triggers nothing.
- **Sarah Brando:** -1 stealth on a bleed at a seat with a ready bishop or
  archbishop; no change when the bishop is in torpor; no change on an
  undirected action.
- **Rigby:** a failed block of a Sabbat vampire moves 1 blood to the
  predator's bishop below capacity; a bishop at full capacity gets
  nothing; a failed block of a non-Sabbat vampire moves nothing; a
  successful block moves nothing; two eligible bishops raise a choice.
- **Reinforcements:** each chosen seat moves up to three library cards and
  shuffles; a crypt card isn't offered; the card is removed from the
  game after success, after a block, after a failed referendum and
  after a cancel; it needs a titled vampire to play.

### 8.5 Questions for the owner

1. **Sela: what counts as "becomes an archbishop"?** I recommend that it
   fires each time she gains an archbishop title she didn't hold before,
   and that it fires even if the new title is contested at once. The
   grant happens first and the contest follows it (p. 39), and the card
   asks only whether she became one. The other reading is that a title
   she can't use (contested) doesn't count.
2. **Reinforcements: in what order do the chosen seats choose?** The card
   doesn't say. I recommend the caller first, then to the left, because
   the choices are private to each seat and the order can't change
   anyone's options. Any fixed order is equally legal.
3. **Reinforcements: does a seat that moves no cards still shuffle?** I
   recommend no shuffle, because "shuffles them into their library" has
   nothing to shuffle in. A shuffle with nothing added changes only the
   order of a face-down library.

**Owner, 2026-12-06: all three as recommended.**

### 8.6 Built (0.12.09)

All six cards, 24 scenario tests in
`tests/cards/brujah-antitribu-bishops.test.ts`.

- **Sela's trigger ignores a RESTORED title.** A contested card's title
  comes back as its contest ends (p. 17) through a second `TitleGranted`;
  that event now carries `restored`, so one Crusade burns once.
- **Removal is one check, not nine.** `emit` turns a `CardBurned` of a
  `removedFromGameAfterPlay` card into `CardRemovedFromGame`, and the
  cancel branch does the same. A discard still files the card; a test
  pins it.
- **Reinforcements' "done" answer** makes the choice mandatory: the
  shuffle follows the last pick, and a declined optional choice never
  reaches its handler.
- **Rigby moves blood as a burn and a gain**, the same two events every
  other blood move uses.
- **The Starter Kit is at 100%** and joins the chooser as a bruiser, with
  its own play-style line in `src/ui/deckimport.ts`.

## 9. Wave 137 — design (maneuvers, the round's end and the hunt)

Four cards. After this wave Third Edition is at 100% (§2).

### 9.1 The cards (printed text from `data/vtes-raw.json`)

| Card | Id | Text |
| --- | --- | --- |
| Alacrity | 100036 | Action modifier, 2 blood. [cel] +1 stealth. [CEL] As above, and if this action is blocked, this acting vampire gets an optional maneuver during the first round of the resulting combat. |
| Survivalist | 101910 | Ally, Brujah antitribu, 2 pool. Mortal with 1 life. 0 strength, 0 bleed. Survivalist may strike for 2R damage. He may lock to give a Brujah antitribu you control a maneuver. Ruling: he can lock the turn he's recruited [ANK 20180517]. |
| Pulled Fangs | 101515 | Combat. Only usable at close range at the end of a round during which this minion successfully inflicted more damage than the opposing vampire. Not usable by a minion being burned or going to torpor. Put this card on the opposing vampire; this minion inflicts 1 damage on them. The attached vampire cannot hunt; if they must hunt, they go to torpor instead. Any vampire(s) can burn this card with two +1 stealth actions. A vampire can have only one Pulled Fangs. |
| Mistaken Identity | 101227 | Reaction, 1 blood. Only usable if a Ventrue antitribu is hunting. The action fails and the acting vampire goes to torpor. |

Rulings that shape the build: Pulled Fangs counts only the damage the two
minions inflicted, not retainers' or environmental damage [TOM 19950304];
it is played after presses, and also when the round ended early
[RTR 20030519]; two actions in total burn it, by any vampires
[ANK 20170202-2]; a round that ended before range was set counts as close
range [LSJ 20100709]. Mistaken Identity can't be used while a block is
being attempted or after one succeeded [ANK 20260316]; the failed action
was not blocked [LSJ 20070219], and the after-action window still opens
[ANK 20221205].

### 9.2 What already exists

- **Alacrity's stealth** is `modifyStealth`, and "if this action is
  blocked" is `actorCombatRider`, applied as the block becomes combat.
- **Survivalist's body** is the plain ally: 1 life, a 2R strike. The
  ally-ability block (`allyAbilities`) and the `combat.beforeRange` window
  are where Dance of the Dead already gives a combatant a maneuver.
- **Pulled Fangs** is Disarm's shape: `attachInCombat` to the opposing
  vampire at `endOfRound`, with `onlyAtCloseRange`,
  `onlyIfInflictedMoreThisRound` (read off `damageTakenThisRound`, which
  counts only damage that landed on a combatant, so retainers' damage is
  already out) and `byStillReadyCombatant`. "Only one per vampire" is the
  tag check Disarm uses. `cannotHunt` on an attached card exists (Talbot's
  Chainsaw). The burn action is `vulnerableTo`.
- **Mistaken Identity** is a reaction with `actingIf: { clans: ["Ventrue
  antitribu"] }`, `actionIf: { kinds: ["hunt"] }` and `failAction`. A hunt
  action card (Psychophagia) and a granted hunt are hunts there too.

### 9.3 What is new

1. **A round-scoped maneuver credit, `roundManeuvers`.** The combat frame
   has a combat-long credit (`maneuverCredits`) and a close-only round
   credit (`closeManeuvers`). Alacrity's is "during the first round", and
   p. 29 says a maneuver a card gives is used in the round it's given. So
   a third bucket: unrestricted, cleared at the round boundary beside
   `closeManeuvers`. It's spent after a legal close-only credit and before
   a combat-long one, the use-it-or-lose-it order.
   `actorCombatRider.maneuverFirstRound` fills it at combat start.
2. **`allyAbilities.lockForManeuver: { clan }`, for Survivalist.** Offered
   in `combat.beforeRange` while he's unlocked and a vampire of the clan
   that you control is in the combat, and not where that combatant can't
   maneuver. Locking him puts 1 credit in `roundManeuvers` for that
   combatant (question 3).
3. **Pulled Fangs' damage.** A new `attachInCombat.damageTarget: 1`: after
   the card is on the vampire, the playing minion inflicts 1 damage on
   them (question 2).
4. **"If they must hunt, they go to torpor instead":** a new static,
   `torporIfMustHunt`. It's checked in `settleTurn`, the point the turn
   frame surfaces in the minion phase (the phase's start, and after each
   action): any vampire of the turn's Methuselah that can act and owes a
   hunt (`mustHunt`) goes to torpor. It isn't a decision, so it isn't an
   option.
5. **"Cannot hunt" bars every hunt** (question 1). Today
   `auraBlocksHunt` bars only the basic hunt. A new question,
   `bearerCannotHunt`, also bars hunt action cards (Psychophagia), granted
   hunts (Week of Nightmares' steal) and Restricted Vitae's steal for a
   minion carrying a `cannotHunt` card. Week of Nightmares' aura ("do not
   hunt as normal") keeps barring only the basic hunt [LSJ 20090606].
6. **`vulnerableTo.actionsToBurn: 2`.** Each successful action adds a
   counter; the second burns the card. The action has +1 stealth and is
   open to any vampire, the bearer included. It's directed at the
   Methuselah who controls the bearer, and undirected on your own minion
   (question 4). The per-minion use check also starts reading the right
   key: it compared against `burnCard` for every outcome, so it never
   matched Heartblood of the Clan's `addCounterToCard` (a latent defect).
7. **Mistaken Identity's timing gate, `notDuringOrAfterBlock`**: no block
   attempt underway on this action and none has succeeded. And a new
   effect, `actorToTorpor`, run after `failAction`.
8. **`onlyVsVampire` is read in the end-of-round window**, where it wasn't:
   Pulled Fangs goes on the opposing VAMPIRE, so it isn't offered against
   an ally.

### 9.4 Tests (scenario, per card)

- **Alacrity:** basic gives +1 stealth and no maneuver when blocked;
  superior gives a maneuver in round 1; the credit is gone in round 2; an
  unblocked superior play grants nothing.
- **Survivalist:** lock in before-range gives a Brujah antitribu combatant
  you control a maneuver; not offered for a non-Brujah-antitribu
  combatant, another Methuselah's, or while he's locked; works the turn
  he's recruited.
- **Pulled Fangs:** after a round at close range where the player
  inflicted more: attached, 1 damage, the vampire can't hunt (no basic
  hunt, no hunt card); with 0 blood in their minion phase they go to
  torpor; not offered at long range, on equal damage, against an ally, on
  a vampire already carrying one, or by a minion going to torpor; two
  actions burn it, one doesn't.
- **Mistaken Identity** (fixture Ventrue antitribu): a hunt fails and the
  actor goes to torpor, and the after-action window opens; not offered
  for another clan's hunt, a Ventrue antitribu's bleed, during a block
  attempt, or after a successful block.

### 9.5 Questions for the owner

1. **"Cannot hunt": every hunt, or only the basic hunt?** I recommend
   every hunt action (a hunt card, a granted hunt), and reading Talbot's
   Chainsaw's "the bearer cannot hunt" the same way, since it's the same
   flag and the same words. Week of Nightmares stays basic-only: it says
   "do not hunt as normal" and [LSJ 20090606] keeps other hunts.
2. **Pulled Fangs' 1 damage: can it be prevented?** The end of a round has
   no damage-resolution step (p. 30 puts prevention in step 5). I
   recommend it lands like other damage that isn't a strike (owner,
   hand-play §12.10 answer 2): no prevention window, then mended or sent
   to torpor as usual.
3. **Survivalist's maneuver: this round, or the rest of the combat?** I
   recommend this round: he locks before range and the maneuver is used
   in that round's range step, the same p. 29 rule as a combat card's
   maneuver. The other reading keeps an unused one for later rounds.
4. **Pulled Fangs' burn action: directed?** It's directed at the Methuselah
   who controls the vampire it's on, and undirected if that's you. The owner
   decided this on December 24, 2026, and it replaces the first answer
   (`docs/tzimisce-design.md` §8.7).

**Owner, 2026-12-13: questions 1 to 3 as recommended.**

### 9.6 Built (0.13.14)

All four cards, 30 scenario tests in
`tests/cards/brujah-antitribu-maneuvers.test.ts`. **Third Edition Brujah
antitribu is at 100%** and joins the chooser with its own play-style line
in `src/ui/deckimport.ts`; Sabbat War is at 96%, waiting on wave 138.

- **`roundManeuvers`** is the third maneuver bucket, cleared at the round
  boundary and spent between the close-only and the combat-long credits.
  Alacrity fills it through `actorCombatRider.maneuverFirstRound`, and
  Survivalist through `grantRoundManeuverTo`. It is OPTIONAL on the combat
  frame and read as zero when missing: the full suite caught two tests
  that build a combat frame by hand, and a game saved mid-combat before
  0.13.14 has the same shape.
- **The deck joins the AI config too:** `config/deck-playstyles.json`
  gives Third Edition Brujah antitribu "bruiser", as the Starter Kit has.
- **"Cannot hunt" is one question, `bearerCannotHunt`**, asked by the basic
  hunt (through `auraBlocksHunt`), by both branches of the minion phase
  for hunt action cards and granted hunts (`huntBarredByCard`), and by
  Restricted Vitae's steal. Talbot's Chainsaw changed with it (owner,
  question 1).
- **Pulled Fangs' torpor is a settle step**, not an option: `settleTurn`
  sends a vampire of the turn's Methuselah that can act, owes a hunt and
  carries `torporIfMustHunt` to torpor whenever the turn frame surfaces in
  the minion phase.
- **Found:** `vulnerableTo`'s per-minion use check compared against
  `burnCard` for every outcome, so it never matched Heartblood of the
  Clan's `addCounterToCard` uses. One `effectKey` now feeds the option
  check and the announcement.
- **Found:** the end-of-round window never read `onlyVsVampire`, which
  until now only the before-range window asked.
- **Hand-play tests moved:** `tests/ui/handprecons.test.ts` lost its only
  real dealable deck (this one). Its positive control is now a built
  fixture (Anarch Barons with its two refused cards swapped out), and the
  fixture exposed that the import report counts hand-played LIBRARY cards
  only, while the precon count includes hand-played vampires. The test
  now checks each kind against its own total.

## 10. Wave 138 — design (equipment that moves)

Status: **APPROVED (owner, 2026-12-22).** All five answers in §10.6 are
as recommended.

Four cards. After this wave Sabbat War is at 100%, and Bundle C is
finished (§2).

### 10.1 The cards (printed text from `data/vtes-raw.json`)

| Card | Id | Text |
| --- | --- | --- |
| Sword of Judgment | 101919 | Equipment, Brujah antitribu, 2 pool. Unique melee weapon. Strength+1 damage each strike, with an optional additional strike (limited) each round. Only usable by Brujah antitribu. |
| Wooden Stake | 102192 | Equipment, no cost. Melee weapon. Strike: strength damage. If more than 1 damage is inflicted on an opposing vampire by this weapon in a given combat, that vampire is sent to torpor. In that case, this card is transferred to that vampire, and he or she doesn't unlock as normal during the unlock phase as long as he or she remains in torpor. |
| Pier 13, Port of Baltimore | 101400 | Equipment, **2 blood**. This equipment card represents a location and does not count as equipment while in play. Unique. During your influence phase, this minion may equip with a non-location, non-unique equipment card from your hand (requirements and cost apply as normal). This is not an action and cannot be blocked. |
| Rave | 101549 | Action, no cost. +1 stealth action. Move as much blood (or life) and/or equipment from the acting minion to any ready vampires you control. |

The rulings that shape the build:

- **Sword of Judgment:** the additional strike is there even if the
  bearer doesn't use the Sword's strike [LSJ 20030213-2]. In the same
  thread, LSJ gives the reason: a weapon's maneuver is tied to striking
  with it, and its other effects aren't.
- **Clan equipment, 25 cards including the Sword:** once in play, another
  minion that doesn't meet the requirements can take it with the equip
  action [ANK 20180719-3]. The reason given is that requirements are for
  playing the card, and moving it isn't playing it.
- **Wooden Stake:** the "doesn't unlock" effect goes on if the Stake is
  burned or moved, and if the victim can't have equipment, the Stake is
  burned and the effect still applies [LSJ 19980831]. An infernal
  vampire's controller can still pay to unlock them [LSJ 20050114].
- **Pier 13:** when its controller changes, the new controller puts it on
  any minion of theirs, or it's burned if they have none [RTR 19960112].
  An action that targets it is directed at its controller
  [LSJ 20090324]. It's equipment in hand, library and ash heap, both
  equipment and a location as it's played, and only a location in play
  [LSJ 20080114].
- **Rave** has no rulings.

### 10.2 What the rules already settle

These need no answer from the owner:

- **Pier 13 works once each influence phase.** "During X, do Y" means one
  Y for each X (p. 16).
- **Pier 13's equip isn't an action.** So it needs no unlocked minion, it
  can't be blocked, and "after a successful equip action" (Herbert
  Westin, Baseball Bat) doesn't follow it.
- **Rave's details are fixed when it's announced.** "All details of the
  action are defined when the action is announced, including the
  target(s), the cost, the effects" (p. 25). The equip action says the
  same about the cards it takes (p. 21). This answers the handoff's
  question about when the player chooses.
- **Rave can take an ally's last life.** "As much … as" sets no floor, and
  an ally with no life is burned (p. 32). The equipment and the life move
  together, so the planned equipment still arrives.
- **Wooden Stake counts its own damage only,** over the whole combat,
  after prevention (owner, 2026-12-18, `brujah-camarilla-design.md` §5.1).

### 10.3 What already exists

- **Sword of Judgment:** the strike is `weapon: { damage: null,
  handBonus: 1 }`. `grantAdditionalStrikeTo(minion, 1, true)` grants a
  limited additional strike, and `usedLimitedAddl` holds the one limited
  source each round.
- **Wooden Stake:** the strike is `handBonus: 0`. `PendingDamage` already
  carries `fromMeleeWeapon`, the card the damage came from, and
  `resolveCombatDamage` is the one place combat damage lands after
  prevention. `vampireToTorpor` is the one way into torpor, and
  `EquipmentMoved` moves a card with its counters.
- **Pier 13:** `notEquipment` with the tags `location` and
  `notEquipment` is the pattern of Palatial Estate and three others.
  `playFromHandChoices` and `applyPlayFromHand` already equip from the
  hand at normal cost, with `nonUniqueOnly` and `nonLocationOnly`.
  `abilityOptionsFor` already asks for abilities in `turn.influence`.
- **Rave:** `mayTakeEquipment` is the question every equipment move
  should ask, and Cathedral's `carryBlood` moves blood as `BloodBurned`
  plus `BloodGained`.

### 10.4 What is new

1. **`weapon.usableByClan`, for the Sword.** The weapon's options aren't
   offered to a bearer of another clan. The strike cards that let a
   minion "use a melee weapon strike" (`orMeleeWeapon`, Anticipation and
   others) list weapons themselves, so that list asks the same question.
2. **`weapon.additionalStrikeEachRound`, for the Sword.** An option in
   `combat.chooseStrike`, in the normal pair of strikes, where the
   additional-strike cards are offered. It's once each round, and only if
   no other limited source was used. It commits nothing, so any strike
   may follow. It isn't offered when additional strikes are barred
   (Target Head) or when the bearer can't use equipment.
   `additionalStrikeSelf` (AK-47) stays separate, because it commits the
   strike to the weapon.
3. **`weapon.torporOverDamage: 1`, for the Stake.** It rides on the
   strike and then on the damage, so it works even if the Stake has left
   play by then. The combat frame adds up the damage for each weapon and
   victim. When the total passes 1, the vampire is sent to torpor through
   `vampireToTorpor`, after all the damage of that strike resolution is
   handled (p. 31). An ally isn't affected.
4. **`MinionState.noUnlockWhileInTorpor`, for the Stake.** It's set on the
   vampire, not on the card, so it outlives the Stake. The unlock sweep
   reads it, and `LeftTorpor` clears it. The Stake's move is an
   `EquipmentMoved`, or a burn if the vampire can't have equipment. The
   Stake then belongs to the vampire like any equipment, so another
   minion can take it.
5. **`permanent.phaseEquip`, for Pier 13.** One option for each card and
   payment, in `turn.influence`, once each phase.
6. **`moveToVampires`, for Rave.** An action effect with a plan that's
   chosen at announcement, through choice frames raised before the table
   answers the action:
   - One question for each piece of equipment: which ready vampire gets
     it, or leave it.
   - Then one question for each ready vampire: how much blood, from 0 to
     what the actor has left, capped at the room that vampire has.
   - The plan must move at least one thing, and Rave isn't offered when
     nothing could move.
   - At resolution, everything moves at once. A vampire that's no longer
     ready gets nothing, and their share stays with the actor.

   Choice frames, because one option for each full plan would run to
   thousands for a vampire with 10 blood and five receivers.
7. **One helper for a location on a minion,** if question 4 is a yes.

### 10.5 Gaps found while reading the code

I found these by reading; no test has shown them yet. Each gets a failing
test before its fix.

- **`mayTakeEquipment` doesn't ask `cannotBeEquipped`.** So Bone Shambler
  and Gravebound Drone ("cannot have or use equipment") can take a weapon
  with the basic equip action. Nod's `rearrangeFeasible` has the same gap.
- **`bearerRefuses` doesn't ask `cannotBeEquipped` or `exclusiveKey`.** So
  an equip from the hand outside an action (Contraband, White Lily) can
  give a minion a second "only one" card. Pier 13 uses this path.
- **Ravnos Cache can't pay on that path.** "Minions you control can lock
  this location to use those counters to pay some or all of the … cost of
  equipment they equip", but `playFromHandChoices` never offers
  `paymentSplits`. Pier 13 needs it.
- **A location on a minion can't be stolen or voted on.** The target lists
  for Dominate Kine, New Management and Disputed Territory read only
  `seat.permanents` (question 4).

### 10.6 Questions for the owner

1. **Moving equipment to a minion that doesn't meet its requirement.** On
   2026-12-18 you chose to check it (`brujah-camarilla-design.md` §12.5).
   I hadn't shown you [ANK 20180719-3], which says the opposite, and not
   only for the Sword. It covers seven cards already built: Blade of
   Bellona, Enchanted Marionette, Femur of Toomler, Kali's Fang, Mummy's
   Tongue, Shilmulo Tarot and Treasured Samadji. The rulebook agrees: "If
   the equipment refers to a type of bearer … then the equipment can be
   used only by that type of bearer" (p. 41). So a minion may hold what
   it can't use.

   **Recommended: remove the check for every move** (the equip action,
   Cathedral and Rave), not only for the Sword. Then a card that names
   its bearer works only for that bearer. That adds a clan condition to
   Enchanted Marionette ("This Malkavian antitribu"), Treasured Samadji's
   bleed and Shilmulo Tarot ("This Ravnos"), and Sword of the Archangel's
   cancel ("this Salubri"). The alternative is an exception for the Sword
   alone, which leaves the other seven against their own ruling.
2. **Rave, when the actor has less blood at resolution than planned**
   (they paid for a stealth card, for example). The card and the rules
   don't say who goes short. **Recommended:** fill the vampires in the
   order you named them until the blood runs out.
3. **Wooden Stake, when the trip to torpor is stopped or delayed.** "That
   vampire is sent to torpor. In that case, this card is transferred to
   that vampire". In the [LSJ 19980831] thread, LSJ says the transfer
   happens when the victim goes to torpor. **Recommended:** the Stake
   moves when the vampire arrives. So it stays with its bearer if a Minor
   Boon stops the trip or Amaranth replaces it, and with Undead
   Persistence it moves when combat ends.
4. **Stealing a location that's on a minion.** [RTR 19960112] covers Pier
   13 and names Palatial Estate and Disputed Territory, but today only
   Malkavian Time Auction can change who controls such a card.
   **Recommended:** fix it in this wave with one helper that every
   "location" question uses. The new controller chooses the minion. This
   also changes four built cards: Palatial Estate, Catacombs, Living
   Manse and Sacré-Cœur Cathedral. The alternative is to leave it for a
   wave of its own, and then Pier 13 would join the pool with a ruling
   that rarely applies.
5. **Pier 13 on a vampire in torpor.** "During your influence phase, this
   minion may equip". The rulebook's "any ready minion" (p. 21) is about
   the equip action, and this isn't one. **Recommended:** it works in
   torpor, like other abilities [LSJ 20011022].

### 10.7 Tests (scenario, per card)

- **Sword of Judgment:** strength+1; the additional strike follows a hand
  strike as well as the Sword's; once each round, and again in round 2;
  not with another limited source, and not under Target Head; another
  clan's bearer can take it but gets neither the strike nor the
  additional strike, not even through a "melee weapon strike" card; only
  a Brujah antitribu can play it from the hand.
- **Wooden Stake:** 2 damage in one strike, and 1 plus 1 over two rounds,
  send the vampire to torpor with the Stake on them; 1 damage, prevented
  damage, damage from another source, and an ally don't; the count
  starts again in the next combat; the vampire stays locked through their
  unlock phase, also after the Stake is burned or taken; they unlock
  normally after a rescue; a fixture vampire that can't have equipment
  burns the Stake and still doesn't unlock; the cases in question 3.
- **Pier 13:** costs 2 blood; offered once each influence phase, for a
  locked minion too; not for a unique card, a location, a card whose
  requirement or cost isn't met, or a second "only one" card; Ravnos
  Cache can pay; never offered to the equip action or to "burn an
  equipment"; a contested copy; the cases in questions 4 and 5.
- **Rave:** blood and equipment to two vampires; from an ally, its last
  life included; undirected, +1 stealth; the plan is known before blocks;
  a blocked Rave moves nothing; a receiver sent to torpor before
  resolution; no more than a vampire's room; not offered with no other
  ready vampire or nothing to move; Living Manse stays; question 2.
- **The four gaps in §10.5,** each with a positive control.
- **Existing tests that change:** `tests/ui/handprecons.test.ts` (a new
  negative control in place of this deck; Black Hand Toreador antitribu
  becomes dealable at Any card tables),
  `tests/cards/hand-play-unlock.test.ts` (a new refused card in place of
  the Stake), and `tests/cards/equip-from-minion.test.ts` (the
  requirement tests, if question 1 is a yes).

### 10.8 When the deck is whole

- **Playstyle:** "bruiser" in `config/deck-playstyles.json`, like the
  other two Brujah antitribu decks.
- **Play-style line:** `src/ui/deckimport.ts` keys lines by deck name, so
  Sabbat War would show Third Edition's line about Kine Resources
  Contested and Crusades, which it doesn't have. I'd key the line by set
  and name, with the name alone as the fallback. That also solves the two
  Camarilla "Brujah" decks after D8.

### 10.9 Built (0.13.80)

All four cards, with scenario tests in
`tests/cards/brujah-antitribu-equipment.test.ts`. **Sabbat War Brujah
antitribu is at 100%**, and Bundle C is finished. Black Hand's Toreador
antitribu, which waited on Wooden Stake alone, is dealable at an Any card
table.

- **Rave's plan uses the pre-announcement picker** that Bloodlust uses,
  through the new hook `prePlayPlan`. So the plan is complete while Rave
  is still in hand, before anyone can cancel or block it. For the blood,
  each question offers every vampire and amount, instead of one question
  for each vampire as §10.4 planned. The player then names the order, and
  question 2's answer depends on that order.
- **The Stake moves on arrival** (`stakeArrives`), called wherever a
  vampire goes to torpor. `MinionState.stakedBy` marks the trip.
  `TorporPrevented` clears it, and `deferTorpor` (Undead Persistence)
  puts it back.
- **`locationsOf` is the one list of a Methuselah's locations,** on a
  minion or not. `changePermanentControl` asks the new controller for a
  bearer, so every steal gets it. Malkavian Time Auction gave up its own
  copy for these locations.
- **The four gaps in §10.5 were real, and are fixed.**
- **Found:** `EquipmentMoved` left an old `controller` on a card whose
  control had changed before. It follows the bearer now.
- **Found:** General Perfidio Díos, War Ghoul, Open War, hand-size
  effects that count locations, and Savannah's lock price also missed a
  location on a minion.
- **Found:** a card that says "use a melee weapon strike" (Brute Force)
  made the weapon's strike without naming the weapon, so the Stake's
  clause and Armor of Vitality missed it. The strike names it now.
- **Found in review:** a weapon destroyed by the opposing strike in the
  same step lost its marks, because they were read as each blow landed.
  `marksAtStart` reads them before either blow. A stolen location also
  stayed with its old controller when its bearer was stolen later, and
  an equip-from-hand payment (`handPay`) has its own param, so that an
  action card doesn't spend Ravnos Cache on itself.
- **Play-style lines** can be keyed `<set>|<name>`, with the name alone
  as the fallback. Sabbat War's deck has its own line.
