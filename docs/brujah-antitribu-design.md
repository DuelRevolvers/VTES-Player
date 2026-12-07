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
