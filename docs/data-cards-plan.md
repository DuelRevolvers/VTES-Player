# Cards the engine can already play — planning the cheap work

> Planning doc, 2026-12-03, after wave 133 (0.12.00). **A REPORT: it admits
> nothing and opens no clan.** Re-derive every number with
> `node scripts/cheap-cards-scan.cjs OUT.json` before acting on it.

Status: **§5 answered by the owner (2026-12-03); §6, the design of
waves D2 and D1, is for owner review.**

## 0. The question and the short answer

The owner asked which cards in the unfinished precons use mechanics the
engine already has, so they can be built together in bigger batches.

- **38 legacy precons** are unfinished. They're missing **639 distinct
  cards**: 340 library cards and 299 vampires.
- **The cheap cards are 14 library cards, 27 vampires that are only data
  and 90 vampires that print no ability** (§1, §2).
- **No deck can be finished with cheap cards alone.** Even with every
  cheap card built and every needed clan open, the closest decks still
  need new work:

| Deck | Missing now | Left after the cheap cards |
| --- | ---: | ---: |
| Starter Kit Brujah antitribu (Third Edition) | 4 | 3 (Bundle C covers them) |
| Starter Kit Malkavian antitribu (Third Edition) | 12 | 5 |
| Malkavian (First Blood) | 12 | 8 |
| Brujah antitribu (Third Edition) | 10 | 9 |
| Starter Kit Tzimisce (Third Edition) | 12 | 9 |

So cheap cards make good **openers** for a bundle; they can't stand in
for the bundle itself.

### How the scan works, and its limits

1. It lists each unfinished deck's missing cards, using the same rules as
   `card-status-by-set.cjs`.
2. It splits every card's text into sentences, and splits again at each
   discipline level (`[pot]`, `[POT]`). Then it replaces the card's own
   name, numbers, clans, sects, titles and other card names with
   placeholders.
3. A missing card is **cheap** when every one of its sentences is also a
   sentence of a card the engine already plays. It's **near** when all
   but one sentence match.

Limits:

- **It undercounts.** The same mechanic in different words doesn't match.
  §3 lists near cards whose one new sentence names a mechanic that
  already exists (a dodge, a press, an extra strike).
- **A match isn't a promise.** Each card still has its text and rulings
  read when its wave is designed, as every wave does now.

## 1. Library cards with every sentence already built (14)

Every card here is playable now: the pool has at least one vampire with
the discipline it needs. Dementation comes from Johannes Castelein,
Vicissitude from Rutor, Obtenebration from Ayelea, Elena Mendoza Vasquez
and Kij Dansky, Chimerstry from Aidan Lyle, Serpentis from Uta Kovacs and
Vasily, and Quietus from Rodrigo (who joined with the Brujah antitribu
opening).

### Wave D1 — discipline masters (7)

Each has the same text as **Animalism** (built): "Put this card on a
vampire. This vampire gets +1 level of X and +1 capacity…".

| Card | Decks |
| --- | --- |
| Dementation | KoT Malkavian, 3E Malkavian antitribu, 3E SK Malkavian antitribu |
| Vicissitude | SW Tzimisce, 3E Tzimisce, 3E SK Tzimisce |
| Obtenebration | SW Lasombra, HttB Kiasyd |
| Serpentis | KMW Baali, LotN Followers of Set |
| Chimerstry | LotN Ravnos |
| Necromancy | LotN Giovanni |
| Quietus | LotN Assamite |

### Wave D2 — bleed, stealth, block and strike in the other disciplines (7)

| Card | Discipline | Built sibling | Decks |
| --- | --- | --- | --- |
| Eyes of Chaos | Dementation | Aire of Elation (+bleed) | KoT Malkavian, 3E Malkavian antitribu, 3E SK Malkavian antitribu, FB Malkavian, BH Malkavian antitribu |
| Changeling | Vicissitude | Old Friends (+bleed) | SP Den of Fiends, SW Tzimisce, 3E Tzimisce, 3E SK Tzimisce |
| Confusion | Dementation | Aire of Elation | 3E Malkavian antitribu, 3E SK Malkavian antitribu, FB Malkavian |
| Shadow Play | Obtenebration | Cloak the Gathering (+stealth) | SW Lasombra, HttB Kiasyd, SP Parliament of Shadows |
| Truth of a Thousand Lies | Serpentis | Old Friends; the unlock after success | LotN Followers of Set |
| Black Sunrise | Quietus | Eluding the Arms of Morpheus (wake and block) | LotN Assamite |
| Taste of Death | Quietus | Backflip and the aggravated ranged strikes | LotN Assamite |

**D1 and D2 together: 14 cards, 31 deck slots, 17 decks, no clan
opening and no new engine code expected.**

### Held out: cheap but inert (6)

These match too, but nothing in the pool can play them: Call of the
Hungry Dead and Spectral Divination (Necromancy), Compress (Thanatosis),
Conflagration (Daimoinon), Patrol (Flight) and D'habi Revenant (Baali).
Each goes live when a clan that can play it opens.

## 2. Vampires: free, and data only

- **90 vampires print no ability.** They enter the moment their clan's
  groups open, with no work.
- **27 vampires are only data:** every sentence of their ability is
  already built. Most are one line ("+1 bleed", "+1 strength", "Black
  Hand", "+1 strength in combat with a Lasombra").

Both kinds wait on a clan opening, so **each bundle can open with a data
wave**: open the clan, admit the free vampires, and build every data
vampire of that clan in one pass.

The openings that bring the most, as free + data vampires:

| Opening | Free | Data | Decks lifted |
| --- | ---: | ---: | --- |
| Tzimisce 2 | 4 | 3 | SW Tzimisce |
| Ventrue antitribu 2 | 5 | 2 | SW Ventrue antitribu |
| Malkavian antitribu 2–4 | 8 | 5 | BH, 3E and 3E SK Malkavian antitribu |
| Lasombra 2, 4, 5 | 7 | 3 | SW Lasombra, HttB Kiasyd, SP Parliament of Shadows |
| Ventrue antitribu 4 | 4 | 1 | HttB Salubri antitribu |
| Toreador antitribu 2–3 | 5 | 1 | BH Toreador antitribu |
| Brujah 2–3 | 6 | 1 | CE Brujah, Anarch Barons, Anarch Gang, Alastors |
| Ministry 4 | 4 | 0 | LotN Followers of Set, KMW Baali |
| Nosferatu antitribu 2–3 | 4 | 2 | BH Nosferatu antitribu |

The 27 data vampires, by clan:

- **Malkavian antitribu:** Kite, Persephone Tar-Anis, Rodolfo, The
  Colonel, Roger Farnsworth.
- **Tzimisce:** Anton, Corine Marcón, Meshenka.
- **Lasombra:** Aurora Van Brande, Ermenegildo, Charles Delmare.
- **Ventrue antitribu:** Dylan, Lazverinus, Neighbor John.
- **Nosferatu antitribu:** Calebos, Ingram Frizer.
- **Brujah antitribu** (open; already in Bundle C): Alessandro Garcia,
  Richter.
- **Toreador:** Madame Guil, Suzanne Kadim.
- **One each:** Amavi (Akunanse), Gwendolyn (Brujah), Skryta Zyleta
  (Gangrel antitribu), Batsheva (Guruhi), Tatu Sawosa (Osebo), Aredhel
  (Salubri antitribu), Jost Werner (Toreador antitribu).

## 3. One new sentence (likely cheap; checked when designed)

91 library cards and 27 vampires match on every sentence but one. Many of
those new sentences name a mechanic the engine already has, in new
words. The likeliest families:

- **Action modifier / combat cards whose combat half is a dodge or a
  press**, like Rapid Change: Plasmic Form (3 decks), Deny (3), Occlusion.
- **A maneuver or press when blocked or blocking:** Alacrity (Bundle C,
  wave 137), Mind Tricks (3), Eyes of the Night.
- **Combat cards with one more built rider:** Horrid Form (4; prevent
  each round), Body Arsenal (3; strength this combat), Arms of the Abyss
  (an additional strike), Quick Meld (a maneuver), Starvation of Marena
  (a press), Oubliette (3), Chiropteran Marauder (2), Shadow Strike.
- **Smaller ones:** Flak Jacket (3; prevent each combat, as Resplendent
  Protector does), Shroud of Night (2; stealth outside a bleed), Fata
  Morgana.
- **Vampires**, for example: Lady Zara Slatikov (a rush), Lambach
  (aggravated hand strikes for blood), Gratiano (+1 ballot), Teresita
  (+1 intercept against a sect), Titus Camille (steal equipment).

These suit the mechanic waves of their own bundles. They're listed here
so each bundle's plan starts from them.

## 4. Recommended order

1. **Waves D1 and D2 next, before Bundle C's wave 134.** That's 14 cards
   in 17 decks with no clan opening.
2. **Finish Bundle C** (waves 134–138).
3. **Bundle F (Malkavian) after C, ahead of D and E.** It has the most
   cheap content: D1 and D2 give it Dementation, Eyes of Chaos and
   Confusion, and its openings (Malkavian 4–5, Malkavian antitribu 2–4)
   bring 12 free and 5 data vampires. The
   Starter Kit Malkavian antitribu would then need 5 cards.
4. **Every later bundle opens with a data wave** (§2): the clan opening
   plus all of that clan's free and data vampires, built together.

## 5. The owner's answers (2026-12-03)

1. **A wave that needs no new engine code may hold up to 10 cards**,
   still grouped by mechanic, with every card still tested. A wave that
   builds a primitive stays at 3–6.
2. **D1 and D2 come before Bundle C's wave 134.**
3. **Bundle F (Malkavian) comes after Bundle C**, ahead of D and E.

## 6. Waves D2 and D1 — the design

Status: **for owner review.** No engine code; every card is a `CardSpec`
over primitives and usable tags that already exist. The waves keep the
names D1 and D2 so Bundle C's approved numbering (134–138) stands.

### 6.0 What the check found: D1 is inert today, so D2 goes first

`cards.ts` keeps these masters out on purpose (the wave 18 comment above
`disciplineMasters`): a master that grants a discipline **no library card
in the pool requires** is whole and inert, the Tradition Upheld shape.
The registry confirms it: **no admitted library card requires `dem`,
`vic`, `obt`, `ser`, `chi`, `nec` or `qui`.** The vampires that have
those disciplines (Johannes Castelein, Rutor, Ayelea, Uta Kovacs, Rodrigo
and others) have nothing to spend them on yet.

D2 changes that for five of the seven:

| Discipline | Made live by (D2) | Master |
| --- | --- | --- |
| Dementation | Eyes of Chaos, Confusion | admit in D1 |
| Vicissitude | Changeling | admit in D1 |
| Obtenebration | Shadow Play | admit in D1 |
| Serpentis | Truth of a Thousand Lies | admit in D1 |
| Quietus | Black Sunrise, Taste of Death | admit in D1 |
| Chimerstry | nothing | **hold out** (inert) |
| Necromancy | nothing | **hold out** (inert) |

So the order is **D2 (7 cards), then D1 (5 masters).** Chimerstry and
Necromancy join the held-out list in §1 and go live with the first
Chimerstry or Necromancy library card. §1's "every card here is playable"
was half right: a master can be put on any vampire, but its grant does
nothing yet.

### 6.1 Wave D2 — seven library cards

Text from `data/vtes-raw.json`; rulings listed where KRCG has any.

**Eyes of Chaos** (Action Modifier, `dem`): "Only usable during a bleed
action. [dem] +1 bleed (limited). [DEM] +2 bleed (limited)."
Spec: card `onlyDuringBleed`; `modifyBleed` 1 / 2, `limited`. Aire of
Elation without the Toreador bonus.

**Changeling** (Action Modifier, `vic`): "[vic] Only usable during a
bleed action. +1 bleed (limited). [VIC] +1 stealth."
Spec: basic mode `onlyDuringBleed` + `modifyBleed` 1 limited (the Old
Friends shape); superior `modifyStealth` 1 on any action.

**Confusion** (Action Modifier, `dem`): "Only usable during a bleed
action. [dem] +1 bleed (limited). [DEM] +1 stealth and +1 bleed
(limited)." Ruling: [DEM] is bleed-only too [ANK 20171023].
Spec: card `onlyDuringBleed`; superior is `modifyStealth` 1 +
`modifyBleed` 1 limited in one mode, the shape Revelation of the
Serpent's stealth-and-bleed choice already uses. **What follows from
the built rules, not a new reading:** the superior level is offered only
when stealth is needed (p. 26) and only while no limited bleed is on the
action (p. 20), because `effectsLegal` checks every effect in the mode.

**Shadow Play** (Action Modifier, `obt`, 1 blood): "[obt] +1 stealth.
[OBT] +2 stealth." Spec: `modifyStealth` 1 / 2.

**Truth of a Thousand Lies** (Action Modifier, `ser`, 2 blood): "[ser]
Only usable during a bleed action. +2 bleed (limited). [SER] Only usable
after resolution of a successful action. Unlock this vampire." Ruling:
after [SER], only "after resolution" cards may follow [ANK 20190425].
Spec: basic `onlyDuringBleed` + `modifyBleed` 2 limited; superior
`afterResolutionByActor` + `ifActionSucceeded` + `unlockActor` (Freak
Drive's basic level, in Shadow Cast's per-mode layout). The ruling is the
after-resolution window's own rule, which Freak Drive already plays under.

**Black Sunrise** (Reaction, `qui`): "Only usable by a locked vampire.
[qui] Only usable during an action directed at you (or a card you
control). This vampire unlocks and attempts to block. [QUI] This vampire
unlocks and attempts to block." Its four rulings are word for word
Eluding the Arms of Morpheus's [LSJ 20090514, ANK 20181122-2,
LSJ 20010714-2, ANK 20180623].
Spec: card `byLockedMinion`; both modes `unlockAndAttemptBlock` (the
Eluding effect); basic adds `actionDirectedAtYou` (The Warrens, Eyes of
Argus). No blood cost, where Eluding costs 1.

**Taste of Death** (Combat, `qui`, 1 blood): "Only usable at long range.
[qui] Strike: 1R aggravated damage. [QUI] Strike: 2R aggravated damage."
Spec: both modes `onlyAtLongRange` + `strikeDamage` 1 / 2, ranged,
aggravated (Walk of Flame's strike, with the long-range gate per mode as
the built long-range cards place it).

No card prints a clan icon, so none has a clan requirement (p. 10).

### 6.2 Wave D1 — five discipline masters

Dementation (100521), Vicissitude (102116), Obtenebration (101312),
Serpentis (101728) and Quietus (101534): five rows in the
`disciplineMasters` table, which compiles Animalism's exact text.
The wave 18 comment above the table is rewritten to say which two stay
out and why.

### 6.3 Tests

One file per wave, by the CLAUDE.md workflow:

- **D2:** each card's levels, with the negative space: Eyes of Chaos and
  Confusion not offered off a bleed; Changeling's basic not offered off a
  bleed while its superior is; Confusion's superior not offered when
  stealth isn't needed or a limited bleed is already on the action;
  Truth's superior offered only after a successful action and not after
  a failed one; Black Sunrise's basic only on an action directed at its
  Methuselah, never by a ready vampire; Taste of Death not offered at
  close range, and the damage aggravated.
- **D1:** a master raises the level and the capacity, is refused on a
  vampire with the superior level, and makes a card of that discipline
  playable that wasn't before (the "live, not inert" claim, tested).
- Fuzz decks gain the D2 cards and a vampire of each discipline.

### 6.4 Decks lifted

D2: KoT Malkavian, FB Malkavian, BH, 3E and 3E SK Malkavian antitribu,
SP Den of Fiends, SW, 3E and 3E SK Tzimisce, SW Lasombra, HttB Kiasyd,
SP Parliament of Shadows, LotN Followers of Set and LotN Assamite.
D1 adds KMW Baali. No deck reaches 100%; §0 explains why.

### 6.5 Built: D2 (0.12.01), and what it found

D2 was approved and built on 2026-12-03 as designed. One engine gap
surfaced: **Martinelli's Ring** ("cannot have or be the target of cards
requiring … Dementation or Serpentis") barred its bearer's own retainers
and equipment, but not its bearer's own action modifiers, because no
Dementation or Serpentis modifier had been in the pool. Eyes of Chaos,
Confusion and Truth of a Thousand Lies are the first. The owner's ruling
of 2026-11-25 (`keepers-of-tradition-design.md` §0 item 5) already
covers it: a card the bearer plays on themselves isn't offered. An action
modifier lands on the acting minion's own action whoever plays it, so the
action-modifier enumerator now checks the acting minion's bar. A bearer
can still play such a card for someone else's action (the
`byOtherVampire` case), and a reaction is read card by card as it
arrives; the pinned list in `keepers-titles.test.ts` forces that.

### 6.6 Built: D1 (0.12.02)

D1 was built on 2026-12-03 as designed: five table rows, no engine code,
and no defect found. The tests in `discipline-cards.test.ts` cover each
master's level and capacity, its refusal on a superior vampire, and Eyes
of Chaos becoming playable on a vampire with no Dementation of its own.
The §0 test's gap pin is empty again. Both data waves are done; next is
Bundle C wave 134.

## 7. Every Discipline master (owner ruling, 2026-12-03)

> "Stop leaving disciplines out. They will all eventually get added so
> they might as well get added when you can."

Discipline masters are exempt from the inert-card rule (§0). The §0 test
in `discipline-cards.test.ts` now pins the masters that grant a
Discipline nothing requires yet (`chi`, `nec`) instead of forbidding
them.

### 7.1 Built: Chimerstry and Necromancy (0.12.03)

Two more rows in the table; their text is Animalism's. Counts: library
988 → 990, total 1,300 → 1,302, supported 1,130 → 1,132.

### 7.2 Abombwe and Agent of Power (built 0.12.05, wave D3)

Neither prints the table's shape, and each needed engine work. The owner
approved this design, `laibon` in the `Sect` union included, on
2026-12-03.

**As built:** Abombwe is a spec with `attach.anyOf` (the union filter,
read in `attachTargets`). Agent of Power is a spec plus a bespoke
handler beside Infernal Pact's: it raises the Discipline choice on
entering play, offers ALL 32 Disciplines (Infernal Pact's reading of
"choose a Discipline", owner ruling 2026-12-02, rather than the pool-only
`DISCIPLINES` named below), writes the answer as a NEW `statics` object
with `disciplineBoost`, and burns in its controller's discard phase.
The owner confirmed all 32 for Agent of Power on 2026-12-06.
Tests: the last two `describe` blocks of
`tests/cards/discipline-cards.test.ts`. The §0 test's regex now reads
"one level of" too, and pins `["abo", "chi", "nec"]`.

- **Abombwe** (100009): "Trifle. Put this card on a Laibon or on a
  vampire with Protean [pro]. This vampire gains one level of Abombwe
  [abo]. Capacity increases by 1 …" New: an attach filter that is a
  UNION ("a Laibon OR a vampire with Protean"), and a `laibon` value in
  the engine's `Sect` union. The registry excludes Laibon vampires by
  name until that decision is taken (`build-registry.mts`, "we do not
  relabel a Laibon as Independent"), so today only the Protean half can
  match — correctly, since no Laibon is in the pool. Requirements are
  ignored when it isn't played normally [LSJ 20051116-2]; nothing in the
  pool puts a master in play another way.
- **Agent of Power** (100025): "Trifle. Unique. Put this card on a
  vampire you control and choose a Discipline. This vampire gains 1 level
  of that Discipline. Burn this card during your discard phase." Reuses
  Vial of Elder Vitae's any-Discipline picker (`DISCIPLINES`); new: the
  chosen Discipline stored on the entry, read by `disciplinesOf`, and a
  burn in its controller's discard phase. No capacity. Dual Form's ruling
  [LSJ 20071005-1] waits on Dual Form, which isn't in the pool.
