# Bundle B — Tremere antitribu (waves 127–132)

Status: **PLAN APPROVED (owner, 2026-12-02).** §5 is answered; the split
and order in §1–§2 stand as planned.

## 0. The decks and what is left

Bundle B is four legacy precons (`docs/precon-bundles-plan.md` §2). The
Tremere antitribu crypt groups 2–4 are already open (0.11.88). The commons
waves took 13 cards off the plan's original 42, so **29 distinct cards are
left**: 14 vampires and 15 library cards.

| # | Deck | Set | Now |
| --- | --- | --- | ---: |
| 1 | Tremere antitribu | Black Hand | 78% |
| 2 | Tremere antitribu | Third Edition | 83% |
| 3 | Starter Kit Tremere antitribu | Third Edition | 88% |
| 4 | Pact with Nephandi | Sabbat Preconstructed | 80% |

Re-derive with the scan in `precon-bundles-plan.md` §5. Card text is from
`data/vtes-raw.json`; rulings are from the same file.

### Inert checks (CLAUDE.md, "whole and still inert")

- **Selena** names werewolves. The pool has one: Double Deuce (tag
  `werewolf`). Live.
- **Antonio d'Erlette** fetches "a mage ally he could play". Nephandus
  (Tremere antitribu) and Talaq (no clan) qualify once built. Outcast Mage
  and Thadius Zho need Tremere, so he cannot play them. Live.
- **Talaq** plays basic Quietus or Blood Sorcery cards. No Quietus card is
  in the pool, but Blood Sorcery is, so the card is live.
- **Mosfair** prints only "Sabbat: Black Hand." Nothing in the pool reads
  Black Hand yet (`grep blackHand` returns nothing). The trait is recorded
  as data (§2, wave 130) so Mosfair is whole. [LSJ 20070322]: Black Hand is
  a trait, not a title, and not tied to a sect.

## 1. The 29 cards by mechanic

Decks are shown as `deck#×copies`.

### Wave 127 — mage and demon allies (6)

Most of Pact with Nephandi: 8 Nephandus and 5 Antonio.

| Card | Decks | What is new |
| --- | --- | --- |
| Nephandus | 4×8 | Reduces each strike and damaging effect from the opposing minion by 1. Rulings: this applies to unpreventable damage, not to environmental damage, and once for an aimed strike. Also 1 optional press each combat, and a Ⓓ action to burn a vampire in torpor and gain 1 life. |
| Succubus | 1×1 | Hand strikes do aggravated damage. A +1 stealth Ⓓ action steals 1 blood or life. Once each turn, she can burn 1 life for +1 bleed, during a bleed and before resolution [ANK 20231124]. |
| Talaq, The Immortal | 2×1 | `playsAsVampire` exists (Rafastio Ghoul). Needed: plays as "capacity 3", and an optional maneuver each combat. |
| Carlton Van Wyk | 4×1 | Once each combat, a dodge strike. +1 intercept against vampires. In your discard phase, he can burn himself to burn a vampire that committed diablerie since your last turn. **That needs a diablerie record by turn** (see [LSJ 20020429] for the window). |
| Antonio d'Erlette | 4×5 | Use 4 transfers to search library and/or hand for a mage ally he could play, put in play paying its cost. Cost cuts apply unless they need an action [LSJ 20090920-2]. |
| The Unmasking | 4×1 | Gehenna event: allies get +1 intercept against vampires. |

### Wave 128 — playing a discipline you do not have (5)

| Card | Decks | What is new |
| --- | --- | --- |
| Infernal Pact | 1×1, 2×1 | A unique master on a Tremere antitribu. Choose a discipline; he plays its cards as though superior. |
| Ian Forestal | 1×1 | Plays any discipline's cards at basic. A Master: Discipline on him gives superior. |
| Uta Kovacs | 2×2, 3×1 | Blood Sorcery cards cost her 1 less blood. She can enter combat with another Methuselah's minion as a Ⓓ action. |
| Reverend Blackwood | 1×1 | His damaging Blood Sorcery strikes do +1 damage. |
| Cryptic Mission | 1×5 | +1 stealth action. Basic: burn 1 blood on a vampire, or 1 unpreventable damage to an ally or retainer. Superior: also gain 1 blood. |

**Shared rulings** (from Ian and Talaq; general rulings because the cards
are silent):

- An "as though" effect does not give the discipline [LSJ 19980303].
- It meets only one requirement of a multi-discipline card
  [LSJ 20011217].
- Two such effects cannot be combined to meet a multi-discipline card
  [LSJ 20020218].

This is **one predicate** for every consumer. The existing
`playsAsVampire` must go through it too, or the two will drift.

### Wave 129 — blocks and the hunt (5)

| Card | Decks | What is new |
| --- | --- | --- |
| Lucubratio | 2×2, 3×1 | Once each turn [ANK 20180719-4], he can block by discarding an Auspex card instead of locking. |
| Paul Cordwood | 2×2, 3×1 | Once each action, remove the top card of your crypt from the game for +1 intercept or +1 stealth. |
| Concoction of Vitality | 2×1 | Unique equipment. As an action is announced, burn it so that vampires cannot block. The vampire then cannot play discipline cards until the action ends. A declared discipline action still qualifies [LSJ 20100402]. |
| Fast Reaction | 1×2 | After your other minion's combat with the acting minion, this vampire enters a new combat with it. The acting minion cannot strike in the first round. Not if a combat is already queued [RTR 20020501]. Lost if an effect continues the action as if unblocked [LSJ 19980109]. |
| Strained Vitae Supply | 2×1, 3×1 | Removes the +1 hunt stealth for the default hunt only [PIB 20120204]. Any Methuselah can spend a master phase action to add 1 blood from pool. Burn it at counters ≥ Methuselahs in the game. |

### Wave 130 — before range, and the Black Hand (5)

| Card | Decks | What is new |
| --- | --- | --- |
| Alejandro Aguirre | 2×1 | If ready, lock before range in a combat he is not in to do 1 unpreventable damage to each combatant. An aggravating card applies to it [ANK 20210620]. |
| Aura Reading | 1×2 | Before range. Basic: the opposing controller plays with an open hand for the rest of combat. Superior: +2 hand size this combat, one superior each combat per vampire. |
| Meat Hook | 1×2 | Strength+1 strike, once each round (a second copy gives a second use [ANK 20230316]). An optional press, only to continue, once each combat after an undodged close-range strike. A Potence vampire can destroy it as a first-strike strike costing 1 blood. |
| Selena | 1×1 | Damage from a werewolf is aggravated. Black Hand trait. |
| Mosfair | 4×1 | Black Hand trait only. |

### Wave 131 — torpor, blood and control (5)

| Card | Decks | What is new |
| --- | --- | --- |
| Recure of the Homeland | 1×1, 2×1 | +1 stealth action, only for a vampire in torpor, even if locked. He leaves torpor without paying blood [ANK 20181017]. If blocked: no combat, and a blocking vampire that can diablerize may. If he leaves torpor first, it fizzles [ANK 20220218]. |
| Frondator | 2×1, 3×1, 4×1 | A rescue he performs costs 1 less blood in total, whoever pays [PIB 20110918]. |
| Terrell Harding | 1×1 | A +1 stealth Ⓓ action to steal 1 blood from a younger vampire. "Younger" already exists in the engine. |
| Ayelea, The Manipulator | 1×1 | A Ⓓ action to take control of a Tremere antitribu until the end of your next turn. Uses `controlRevertsTo` (`borrowed-minions-design.md`). |
| Bryan Van Duesen | 1×1 | +1 bleed. |

### Wave 132 — the Edge and the crypt (3)

| Card | Decks | What is new |
| --- | --- | --- |
| Hand Intervention | 2×1, 3×1 | Requires a titled Sabbat vampire. Referendum on a chosen Methuselah: −1 hand size, one per Methuselah. That Methuselah can burn the Edge to burn it. The play gate applies [LSJ 20100129]. |
| Keith Moody | 4×1 | Your prey can burn the Edge during **your** unlock phase to burn 1 blood from Keith. The prey decides in another seat's turn. |
| Recruitment | 2×1 | Search your crypt for a vampire, show it, and put it face down in your uncontrolled region. Shuffle. |

## 2. Order

The waves are in the order above. 127 first, because Nephandus and Antonio
are 13 copies of one deck. After that, each wave lifts at least two decks.

| Deck | Finishes after |
| --- | --- |
| Starter Kit (3) | 132 |
| Pact with Nephandi (4) | 132 |
| Third Edition (2) | 132 |
| Black Hand (1) | 131 |

## 3. Engine work this bundle needs

These are the expected new pieces. Each is checked against the tree before
its wave is designed in detail.

- **127:**
  - damage reduction against the opposing minion;
  - a diablerie-since-last-turn record;
  - an ally playing cards at a stated capacity;
  - a library-and-hand search priced in transfers.
- **128:** one "plays as though" predicate, with the three shared rulings.
- **129:**
  - a block that replaces its lock;
  - a crypt card used as a cost;
  - a block bar by minion type;
  - a combat started by a reaction after another combat;
  - a hunt-stealth table rule.
- **130:**
  - a before-range lock by a non-combatant;
  - a hand-size grant scoped to one combat;
  - a press only to continue;
  - a strike that destroys equipment;
  - aggravated damage by source tag;
  - the Black Hand trait.
- **131:** an action usable only in torpor; a rescue discount.
- **132:**
  - a hand-size referendum card in play;
  - an Edge burn offered to another seat in your unlock phase;
  - a crypt search.

## 4. Wave 127 — design

Checked against the tree on 2026-12-02. Most of each card is an existing
sibling's shape; the **new** column is the only engine work.

| Card | Reuses | New |
| --- | --- | --- |
| Nephandus | `ally.strike` 1R; `pressPerCombat: 1` (Aidan Lyle); `grantedAction: burnTorporVampire, gainLife: 1` (Gregory Winter gains 2) | **`opposingDamageReduction: 1`**, a minion static. |
| Succubus | `grantedAction: burnBlood, steal: true, stealth: 1` (Gregory Winter) | Steal from **an ally too**, as life (Gregory steals from vampires only). Aggravated **hand** strikes as a standing static: today `handStrikesAggravated` is only per round or per action. **Burn 1 life for +1 bleed**, once each turn, only during a bleed and before resolution [ANK 20231124]. |
| Talaq | `playsAsVampire: { qui, tha: basic }` (Rafastio Ghoul); `maneuverPerCombat: 1`; `ally.strike` 1R | None. "Capacity 3" equals his starting life, which `capacityOf` already returns (`vozhd-allies-design.md` §3). "Does not actually have the Discipline" [LSJ 19980303] is wave 128's shared predicate, and it will be fixed there for every `playsAsVampire` ally at once. |
| Carlton Van Wyk | `ally.strike` 1R; `grantsStrikePerCombat: dodge` (Tutu); `conditional: [{ intercept: 1, actingMinion: { kind: "vampire" } }]`; `committedDiablerieSinceLastTurn` (already read by an attach filter) | **An optional discard-phase ability**: burn Carlton to burn one vampire that diablerized since your last turn. Today `onDiscardPhase` fires with nothing asked, so this needs an option in the discard phase. Burning him is the cost, so the vampire has to be chosen at the same time. |
| Antonio d'Erlette | `transferAbilities` (Wider View); the ally put-in-play path | **A crypt card with a transfer ability**, live only while he is ready. **Fetch a mage ally from library or hand**, filtered by "he could play" (requirements read on Antonio) and paid at its normal cost, with cost cuts applying [LSJ 20090920-2]. The library is shuffled afterwards. |
| The Unmasking | Gehenna event, `delayedReplace: "discard"` (Becoming of Ennoia) | **A `PermanentAura` that reaches allies** (a `kind` filter) and carries a **conditional intercept** (against vampires). Auras today have neither. |

### How Nephandus's reduction is read

**As built (0.11.93):** there are **two** places damage from the opposing
minion is made, and both call `opposingDamageReductionOf`:
`pushPendingDamage` (every packet in combat) and the after-combat damage
rider (Catatonic Fear). `strikeDamageOf` is **not** one of them: it also
answers Rötschreck's "attempts to inflict", which is asked before any
reduction. The rulings come out as follows:

- **Strikes, including weapons held by the opposing minion**, reach
  `pushPendingDamage`. The reduction is subtracted **after** Aim and the
  other bonuses, once per strike [LSJ 20091123-2].
- **Unpreventable** damage is still reduced [LSJ 20100519]. Reducing
  damage is not preventing it.
- **Damaging effects** played by the opposing minion in combat (combat
  cards whose effect is damage) carry `source` = that minion and are
  reduced too.
- Damage **after combat** that comes from a strike (Catatonic Fear) is
  reduced [LSJ 20080630]. **Environmental** damage, which has no opposing
  minion as source, is not [PIB 20111017].
- **Floor 0.** A strike reduced to 0 inflicts nothing, and is still a strike
  that was made (it is not "dodged").

### Tests (scenario, per card)

Each card gets a positive and a negative case:

- **Nephandus:** 2R → 1, an unpreventable strike reduced, environmental
  not reduced, and a 1-damage strike → 0.
- **Succubus:** steals from an ally (life) and from a vampire (blood). The
  +1 bleed is not offered outside a bleed or after resolution, and once
  per turn.
- **Talaq:** offered a basic Blood Sorcery card, not a superior one.
- **Carlton:** offered only when a vampire diablerized since your last turn
  (including the turn he came in [ANK 20180517]). Not offered for a
  diablerie made in your previous turn [LSJ 20020429].
- **Antonio:** Nephandus offered, Outcast Mage not (Tremere only). Not
  offered while he is in torpor, or with fewer than 4 transfers. **Offered
  while he is locked:** "ready" means out of torpor (p. 34), not unlocked.
  (This line first said "locked"; the test caught it, 0.11.93.)

### Built, 0.11.93

All six as above, in `tests/cards/tremere-antitribu-allies.test.ts` (27
tests). Two choices worth knowing:

- **Succubus's steal stays "ready"**, the `burnBlood` arm's convention for
  every card that uses it. Whether a Ⓓ action may name a minion in torpor
  "from a minion" is a general question, not this card's.
- **Antonio's option is offered without looking at the library.** What it
  holds is hidden until searched, and "find nothing" is an answer (p. 48),
  so the transfers are spent first and the search is a choice — the
  Inconnu Tutelage shape.
- **The Unmasking:** an ally gets +1 intercept against a vampire's action
  but not against an ally's.

## 5. Questions for the owner

**Answered 2026-12-02:** (1) **whenever the Edge can be burned** — the
burn is offered at every point the engine already offers that Methuselah
an Edge burn, so it reuses the Edge's own windows rather than adding new
ones; (2)–(4) as recommended; (5) as planned. **Wave 127's design (§4) was
approved the same day.**

1. **Hand Intervention: when can the chosen Methuselah burn the Edge to
   burn it?** The card says "may", with no timing. Recommended: any
   decision point in that Methuselah's own turn. Option: only in their
   master phase.
2. **Ayelea: can she take a Tremere antitribu in torpor?** The card says
   "a Tremere antitribu", with no "ready". Recommended: yes, because the
   card's word wins.
3. **Meat Hook: which vampire can destroy it?** The card says "a vampire
   with Potence", which includes the bearer. Recommended: either combatant
   vampire, as printed.
4. **Lucubratio: can he block while locked, by discarding instead?**
   Recommended: no. The ability replaces the lock that a block costs; the
   block rules still need an unlocked minion. The page is to be cited when
   wave 129 is designed.
5. **The wave split and order in §1–§2:** approve or reorder.

**Answered 2026-12-02, after wave 127:** a Ⓓ action that takes blood
"from a minion" or "from a vampire" **can name a vampire in torpor** unless
the card prints "ready". This is built in wave 128 (§6.2).

## 6. Wave 128 — design

Checked against the tree on 2026-12-02. Awaiting owner review; no kernel
code is written yet.

### 6.1 The cards

| Card | Printed | Existing shape | New |
| --- | --- | --- | --- |
| Ian Forestal (G2) | Plays any Discipline's cards as though basic. Each Master: Discipline on him gives the superior level. | Discipline masters are a `disciplineBoost` static read by `disciplinesOf` (`discipline-masters-design.md`). | The as-though predicate (§6.3), and a static that turns a Master: Discipline's +1 level into superior on him. |
| Infernal Pact | Unique master. Put on a Tremere antitribu you control; choose a Discipline. He plays its cards as though superior. | Unique masters on a vampire. | The chosen Discipline, stored on the card in play and read by §6.3. |
| Uta Kovacs (G4) | Blood Sorcery cards cost her 1 less blood. Enters combat with another Methuselah's minion as a Ⓓ action. | `playCostMod` with `requiresDiscipline: ["tha"]`, `minions: "bearer"` (Ragnar Nordstrom); `rush: { targets: "minion", othersOnly: true }` (Muddled Vampire Hunter, Gustaphe Brunnelle). | None expected. |
| Reverend Blackwood (G2) | His damaging strikes that require Blood Sorcery do +1 damage. | Increased Strength's identical sentence, read per combat frame in the strike-damage step (`cf.disciplineStrikeBonus`, wave 125). | The same bonus as a standing static on the minion, read in the same loop. |
| Cryptic Mission | +1 stealth Ⓓ action. Basic: burn 1 blood on a vampire, or 1 unpreventable damage to an ally or retainer. Superior: also, the actor gains 1 blood. | Minion-target actions (`minion-target-actions-design.md`); the "burns an ally as a Ⓓ action" event from wave 127 [ANK 20220507]. | A target list that mixes minions and retainers, if one does not exist. To check when building. |

Inert checks pass: groups 2 and 4 of the Tremere antitribu are open, and
the pool has damaging Blood Sorcery strikes (Blood Fury, Blood Rage, Soul
Burn, Soulgrinder) for Blackwood.

### 6.2 Vampires in torpor as targets (your ruling)

Rulebook p. 34 lists what torpor bars: actions other than leave torpor,
blocks, reactions and votes. Nothing there bars being targeted, and the
glossary defines "ready" only as "not in torpor". So a target filter says
"ready" only where the card prints it.

The `burnBlood` granted-action arm requires a ready target today. Four
admitted cards use it, and none prints "ready":

- **Thadius Zho:** "burn 1 blood from a vampire".
- **Young Bloods:** "burn 2 blood from a locked vampire with a capacity
  less than 8". A vampire in torpor can still be locked.
- **Gregory Winter:** "steal 1 blood … from a vampire controlled by
  another Methuselah".
- **Succubus:** "steal 1 blood or life … from a minion".

The change drops the ready check from that arm. **It also fixes a defect
found while checking:** Gregory Winter's ruling says he "can use his
action on a vampire with no blood" [RTR 20010711], but the arm drops any
vampire with 0 blood unless the card uses `anyMinion`. A steal keeps a
0-blood vampire as a target; a plain burn (Thadius Zho, Young Bloods)
still drops it, because the option would do nothing
(`futile-options-design.md`).

Cryptic Mission follows the same ruling from the start.

**Not in this wave:** other target filters may assume "ready" in the same
way. An audit of every target filter against its printed text is a
separate task (question 2).

### 6.3 One "plays as though" predicate

**Today:** an ally's `playsAsVampire` is copied into its
`MinionState.disciplines`, so the ally *has* those Disciplines. Every
`disciplinesOf` reader counts them, which breaks [LSJ 19980303]. One
example is a filter on "the opposing minion with Discipline X".

**The change:**

- `disciplinesOf(m)` keeps meaning "really has". Ally grants move out of
  `m.disciplines`.
- A new `asThoughGrants(m)` lists every "plays as though" source on the
  minion: the ally's `playsAsVampire` (with Spectral Servitor's
  non-action scope folded in), Ian's "any Discipline at basic", and
  Infernal Pact's chosen Discipline at superior.
- `disciplineOk`, the single gate behind `canPlayMode`, is the only
  reader of `asThoughGrants`. It applies the three rulings:
  - A single or "or" requirement: met by a real level or by any one
    grant at the needed level.
  - An "all" requirement such as [pot][pre]: if the minion is missing
    two or more of the listed Disciplines, the card is refused, because
    one effect meets only one requirement [LSJ 20011217] and two effects
    cannot be combined [LSJ 20020218]. If it is missing exactly one, one
    grant may cover it.
- [LSJ 20080205-2] says that meeting a requirement this way also meets it
  for cards the first card brings in (Raven Spy employed by Muricia's
  Call). To check when building: whether any effect in the pool
  re-checks a second card's Discipline requirement. If none does, the
  ruling already holds, and a test pins it.

**Also checked:** Talaq's "as a vampire with a capacity of 3" is already
`capacityOf` (wave 127), and costs that name "cards requiring X" (Uta,
The Slow Withering) read the card, not the minion, so they are unaffected.

### 6.4 Tests

- **Ian:** plays a basic card of a Discipline he lacks, and is refused its
  superior mode. With a Master: Animalism on him, plays superior
  Animalism. A two-Discipline card missing two is refused; missing one is
  allowed. A "vampire with Discipline X" filter does not see him as having
  the as-though Discipline.
- **Infernal Pact:** only on a Tremere antitribu you control. The chosen
  Discipline plays at superior. Ian plus Infernal Pact cannot combine to
  meet a card missing two Disciplines [LSJ 20020218].
- **Allies:** Rafastio Ghoul still plays basic Blood Sorcery. An ally
  with `playsAsVampire` no longer passes a "has Discipline" filter.
  Spectral Servitor's action cards are still refused.
- **Uta:** a Blood Sorcery card costs 1 less, a card without it does not.
  Her rush names another Methuselah's minion, never her own.
- **Blackwood:** +1 on a damaging Blood Sorcery strike; nothing on a
  Potence strike or a hand strike.
- **Cryptic Mission:** each target kind, basic and superior. A vampire in
  torpor is a target. An ally burned by it raises the Ⓓ burn event.
- **Torpor targets:** each of the four `burnBlood` cards can name a
  vampire in torpor. Gregory can name a vampire with 0 blood; Thadius Zho
  cannot.

### 6.5 Questions for the owner

**Answered 2026-12-02:** §6 approved. (1) **every Discipline in the
game**, not only the pool's; (2) **inside wave 128**; (3) **fix the Deck
Builder in wave 128**. Built as 0.11.94 (§6.6).

1. **Infernal Pact: which Disciplines are offered?** The card says "choose
   a Discipline". Recommended: every Discipline that some library card in
   the pool requires, minus any he already has at superior, because a
   choice that changes nothing is a futile option.
2. **The wider "ready" audit:** run it as its own task after this wave, or
   fold it into this wave? Recommended: its own task, so this wave stays
   about one mechanic.
3. **The Deck Builder:** its "Only cards my crypt can play" filter and its
   "no vampire can play this" warning read printed Disciplines, so an Ian
   Forestal deck shows false warnings. Recommended: leave it for now and
   note it; it is advice, not legality.

### 6.6 Built (0.11.94)

Ian Forestal (G2), Infernal Pact, Uta Kovacs (G4), Reverend Blackwood
(G2) and Cryptic Mission. No clan opening. Library 963, crypt 288,
total 1,251. Tremere antitribu (Black Hand) goes from 79% to 88%, the
Third Edition deck from 84% to 88%, and its starter kit from 88% to 90%.

- **One "plays as though" predicate.** `asThoughGrants(m)` in
  `derived.ts` lists every source: Ian's `playsAnyDisciplineAsThough`,
  Infernal Pact's `playsChosenDisciplineAsThough` with the entry's
  `chosenDiscipline`, and an ally's `MinionState.playsAsVampire` (one
  grant for the whole record). `disciplineOk` in `compile.ts` is its only
  reader. It applies [LSJ 19980303] (the effect does not give the
  Discipline: `disciplinesOf` never sees it), [LSJ 20011217] (an "all"
  requirement may have ONE missing Discipline covered), [LSJ 20020218]
  (two effects do not combine) and [ANK 20180111] (each effect is checked
  at its own level; they never stack to superior).
- **An ally's Disciplines moved.** `AllyEnteredPlay` used to write them into
  `m.disciplines`, so a "plays as a vampire" ally HAD the Discipline as far
  as every reader knew. They now go to `playsAsVampire`; `disciplines` is
  `{}`. Three test helpers set `m.disciplines` directly and so would have
  hidden the regression; they were changed to set `playsAsVampire`.
- **Infernal Pact** offers all 32 Disciplines in the game (`ALL_DISCIPLINES`,
  §6.5 answer 1), as a choice frame raised as the card enters play.
- **Ian's second clause** (`masterDisciplinesSuperior`) turns each
  Master: Discipline boost to superior inside `disciplinesOf`, from a copy
  taken before the Vial's boost is added.
- **Reverend Blackwood** is a standing `strikeBonusForDiscipline`, read in
  `strikeDamageOf` beside the one-shot `disciplineStrikeBonus`.
- **Uta Kovacs** is a crypt rush plus a bearer `playCostMod` on [tha] cards.
- **Cryptic Mission** is a new effect kind, `actionBurnBloodOrDamage`,
  taught to all four places (`targetRider`, the enumerator, the params
  switch and resolution): a vampire burns blood, an ally takes damage, a
  retainer loses life.
- **The Deck Builder** (§6.5 answer 3): the catalogue carries `asThough`
  (built from the specs), `asThoughCover` finds Ian in the crypt or Infernal
  Pact with a Tremere antitribu, and `scopeOf` then opens every Discipline.
  The CRYPT/LIBRARY discipline line names who covers the cards.

**Defects found:**

1. **Retainers carried no "retainer" tag.** Every compiled retainer now
   gets one (`retainerTags`). The Coven's [dom] retainer steal and Can't
   Take It With You's count read that tag, so both were broken in play.
2. **`burnerOf` compared a seat id with a minion id** (`af.target` for
   `af.targetMinion`), so Young Bloods' bounty never paid a burner.
3. **The ally-Discipline test fixtures** above.
4. **The "ready" filters** in §6.7.

### 6.7 The "ready" audit (0.11.94)

Owner ruling 2026-12-02: a filter asks for "ready" only where the card
prints it. P. 34 bars a vampire in torpor from actions, blocks, reactions,
votes and title contests, and nothing else; a vampire's abilities work in
torpor [LSJ 20011022]. A steal may name a vampire with 0 blood
[RTR 20010711]; a plain burn from an empty vampire is futile and is
dropped.

`tests/cards/tremere-antitribu-pact.test.ts` checks every attached card
against its printed "put this card on …" sentence, so a new attach spec
cannot drift. Sites changed:

| Where | Card(s) | Change |
|---|---|---|
| `attach.readyOnly` | 14 cards that print "ready" (Charisma, Fame, Bounty, …) | the default is now any vampire; `readyOnly: true` only where printed |
| `refAttachToChosen.who.ready` | Warrant, Alastor | ready only where printed |
| `carryTransfer.who.ready` | Sabbat Priest, Communal Haven: Cathedral, The Spawning Pool | as above; Blood Trade's cross-seat transfer takes any vampire |
| `burnBlood` granted actions | Gregory Winter and kin | torpid vampires are targets; a steal may name an empty one |
| action targets | Precognizant Mobility, Distraction, Mind Numb, Tier of Souls | the filter is the card's own condition (locked, unlocked, has blood) |
| bleed riders | Break the Bonds, Misdirection | lock any unlocked vampire |
| `refSectPayout` | Anarch Salon | blood to each READY Anarch; pool for controlling ANY Anarch |
| location and title abilities | Praxis Seizure: Istanbul, Smiling Jack's toll, Luciano Carvalho, The Louvre, Cappadocian Crypt, Wasserschloss Anif, The Rack | no "ready" printed |
| unlocks | Feral Hound, Crusade: Berlin/Istanbul, Fiendish Tongue | an unlock is not an action |
| locks | Anarch Troublemaker, Brujah Debate, Under the Skin, Dogged Pursuit | no "ready" printed |
| `titleGrant` | Investiture, Cardinal Benediction | the title lands if the vampire still meets the CARD's clause (`eligible`); the Justicars keep "ready" because they print it |
| Priority Contract | its target | any minion of the prey; the Assamite stays "ready" |
| Elen Kamjian | "a locked minion" | torpid locked minions count |
| hand size | Khin Aye, Carmelita Neillson | `ConditionalStatic.whileReady` for Carmelita, who prints it; Khin Aye works in torpor |

Not changed, because the card prints "ready" or the rule is p. 34's:
Banishment, the Justicars, the actor of any action, voters, blockers.
The Louvre's lock of a torpid vampire is no longer a futile option: a
lock now denies that vampire's lock-to-use abilities, which work in torpor.

## 7. Wave 129 — design (blocks and the hunt)

Status: **BUILT, 0.11.95** (approved and §7.5 answered by the owner,
2026-12-02; what changed in the building is §7.6). The card text and rulings
below are from `data/vtes-raw.json`. Each mechanic was checked against
the tree on 2026-12-02; §7.2 says what already exists.

### 7.1 The cards

| Card | Text (short) | Rulings |
| --- | --- | --- |
| Lucubratio (G4, cap 10) | Once each turn, when he blocks, he may discard a card that requires Auspex from your hand instead of locking for the block. | "Once each turn" is once during each player's turn [ANK 20180719-4]. |
| Paul Cordwood (G4, cap 8) | Once each action, Paul can remove the top card of your crypt from the game to get +1 intercept or +1 stealth. | None. |
| Concoction of Vitality | Unique equipment. When the vampire with this card announces an action, he may burn it to stop vampires from blocking that action. He then cannot play cards requiring Disciplines until the action is complete. | Usable after declaring an action that uses a Discipline [LSJ 20100402]. |
| Fast Reaction | `[aus]` Only after a combat between a blocking minion you control (not this vampire) and the acting minion. Lock this vampire; it enters combat with the acting minion, which cannot strike in the first round. `[AUS]` Adds an optional press. | Not playable if a combat is already queued [RTR 20020501]. An effect that ends combat and then continues the action is lost [LSJ 19980109]. A minion that cannot strike cannot use a strike's maneuver [LSJ 20001126]. |
| Strained Vitae Supply | Master, in play. Vampires do not get the normal +1 stealth when hunting. Any Methuselah may use a master phase action to put 1 blood from their pool on it. Burn it when its counters equal or exceed the number of Methuselahs in the game. | Applies to the default hunt only [PIB 20120204]. |

**Inert check:** all five are live. The pool has Auspex cards (Lucubratio's
cost), crypts (Paul's cost), vampire blockers (Concoction) and hunts.

### 7.2 What already exists, and what is new

| Card | Reuses | New |
| --- | --- | --- |
| Lucubratio | `lockBlockerForBlocking` in `engine.ts`, the ONE place a blocker locks (block resolution AND `endAction({ lockBlocker })`, Mirror Walk). | An optional, paid replacement for that lock: a choice frame, a once-per-turn latch. |
| Paul Cordwood | The action-scoped `modifyStealth` / intercept, offered only when needed (p. 26); `lockGrant`'s one-ability-two-answers shape (`grants: ["stealth","intercept"]`, Saatet-ta). | A crypt card as a COST: `removeCryptTopFromGame`, beside `drawFromCrypt`. |
| Concoction | The as-announced window (`asAnnouncedOpen`, [ANK 20190425]); `restrictBlocking("vampires")`, which sets `blockRestrictions.noVampires`, already read by `mayAttemptBlock`. | An action-scoped bar: this vampire cannot play cards requiring Disciplines until the action ends. |
| Fast Reaction | `queueCombat(a, b, rider)`; the `noStrikeFirstRound` rider (One With the Land), which sets `cf.suppressStrikesRound`; `press`. | A reaction window AFTER a block combat, before the action ends. |
| Strained Vitae Supply | The default hunt's `inherentStealth = 1` in `engine.ts` (p. 21), which card hunts never reach. | A master-phase ability any seat can use on a card another seat controls; a burn at a count of Methuselahs. |

### 7.3 How each is built

**Lucubratio.** `lockBlockerForBlocking` gains one step before it emits
the lock. If the blocker has the ability, has not used it this turn, and
his controller holds a card that requires Auspex, raise a choice frame:
discard one of those cards, or lock. Using it sets a latch keyed to the
turn number. One helper, so Mirror Walk's "lock the blocker anyway" honours
it too. He must still be unlocked to block (§5, answer 4): the block rules
need an unlocked minion (p. 26), and the card replaces only the lock the
block costs.

**Paul Cordwood.** An in-play ability on Paul with two answers, +1 stealth
and +1 intercept, once each action. Each is offered only where p. 26
offers stealth or intercept: stealth while Paul acts, intercept while
he could block. The cost is the top card of his controller's crypt,
removed from the game; an empty crypt means no option.

**Concoction of Vitality.** An option in the as-announced window, for a
VAMPIRE bearer only (the card says "the vampire with this card"; an ally
holding it cannot use it). Using it burns the card, calls
`restrictBlocking("vampires")` (allies can still block), and sets a bar on
the action frame. The bar is read by the one play gate for discipline
cards, so it covers action modifiers, combat cards (if an ally blocks) and
the after-resolution window, and it ends with the frame. Per [LSJ
20100402], the action card itself was already played, so it is not
affected.

**Fast Reaction.** When a block combat ends and the action is still
blocked (no "continue as if unblocked" effect), open a reaction window
before the action ends. Fast Reaction is offered there to the blocker's
controller, for one of their other unlocked vampires, when the acting
minion is still in play and ready, and no combat is queued [RTR
20020501]. It locks the vampire and queues combat with the acting minion,
with the `noStrikeFirstRound` rider on the ACTING minion. At `[AUS]`, the
reacting vampire gets one optional press.

The window opens only when some seat can use it, like
`action.afterResolution` (Known deviations).

**Strained Vitae Supply.** Two parts:

- **The hunt.** The default hunt's `inherentStealth = 1` becomes 0 while
  the card is in play. Only that line changes, so a card hunt (any hunt
  announced from a card) keeps whatever stealth it prints [PIB 20120204].
- **The counters.** In each Methuselah's master phase, any Methuselah can
  spend a master phase action and 1 pool to add a blood counter. Built on
  the `anySeat` pattern (Blood Trade), which offers an in-play card to
  every Methuselah in their own phase. When the counters equal or exceed
  the number of Methuselahs in the game, the card burns (see question 2).

### 7.4 Tests (scenario, per card)

- **Lucubratio:** discards instead of locking; locks when you decline; locks
  when no Auspex card is in hand (no choice is raised); the second block in
  the same turn locks; a new turn resets it; Mirror Walk's end-and-lock path
  offers the discard too; a locked Lucubratio is not offered a block.
- **Paul:** +1 stealth on his own bleed and the crypt shrinks by one card,
  removed from the game; +1 intercept on a block; not offered twice in one
  action; not offered with an empty crypt; not offered when stealth is not
  needed (p. 26).
- **Concoction:** a vampire cannot block, an ally can; the acting vampire
  is not offered a discipline action modifier; the bar is gone on the next
  action; an ally bearer is not offered it; it works after a Discipline
  action card [LSJ 20100402].
- **Fast Reaction:** a new combat after the block combat; the acting minion
  has no strike in round 1 and does in round 2; `[AUS]` press; not offered
  when the blocker is the reacting vampire, when a combat is queued, when
  the acting minion went to torpor, or when the action continued as if
  unblocked.
- **Strained Vitae Supply:** a default hunt has 0 stealth; a card hunt
  keeps its printed stealth; another seat adds a counter in its master
  phase and pays 1 pool; it burns at the count; the master phase action is
  spent.

### 7.5 Questions for the owner

**Answered 2026-12-02: both as recommended.**

1. **Lucubratio: which cards "require Auspex"?** Some cards have an Auspex
   mode and a mode in another Discipline. Recommended: a card counts if
   any of its modes requires Auspex, because playing it that way needs
   Auspex. The other reading: count only cards whose every mode needs
   Auspex.
2. **Strained Vitae Supply: when is the burn checked?** The card says "if
   the number of counters equals or exceeds the number of Methuselahs in
   the game", with no timing. Recommended: check it whenever either number
   changes, so an oust that drops the count to the counters burns the card.
   The other reading: check only when a counter is added.

Concoction's "the vampire with this card" is not a question: the card's
own word wins, so an ally holding it cannot use it.

### 7.6 Built (0.11.95)

Tests: `tests/cards/tremere-antitribu-blocks.test.ts` (24). Library 966,
crypt 290, total 1,256. Tremere antitribu (Black Hand) 88% → 90%, (Third
Edition) 88% → 94%, Starter Kit 90% → 96%; Pact with Nephandi stays 97%.

**What the tree already had, found before building (§7.2 was short):**

- `cardRequiresDiscipline` in `derived.ts` already reads "requires X" as
  ANY mode (Store-plays, `store-plays-design.md` §4) — the owner's answer
  to question 1 matched an existing reading, so Lucubratio calls it.
- `removeTopOfCryptFromGame` already existed (the `removeTopOfTargetCrypt`
  bleed payoff); a second
  op and event were written and then removed.
- Flaming Candle's `announceUnblockable` IS Concoction's sentence; it took
  a `blood: 0` and a `barsDisciplineCards` flag. Both cards print "THIS
  VAMPIRE", so an ally bearer now gets neither (Flaming Candle's tests are
  unchanged and green).

**Corrections to §7.3, from the rulings:**

- **Fast Reaction does not yield to "continue as if unblocked".** §7.3
  said the window opens only when no such effect has fired. The card's
  ruling says the opposite: such effects "will be lost" [LSJ 19980109]
  [RTR 20020501]. So the block combat's after-combat riders are HELD while
  the window is open (`af.deferredAfterCombat`) and run when it closes;
  playing Fast Reaction drops the ones that "do something else after
  combat" (`damage`, `attachSelf`, `continueAction`, `gainBlood`, `stun`)
  and keeps the bookkeeping (`burnCard`, `returnStoredBlood`) and a rush's
  `outcome`. Tested with Form of Mist, both ways.
- **The window offers CARDS only.** An in-play ability that does not read
  its window (Gathii's reveal) would otherwise have leaked into it and
  opened it on its own.
- **Lucubratio's question comes before the combat.** It is raised inside
  `lockBlockerForBlocking`, the one lock helper, just before the block
  combat is pushed, and the block path lifts it back above the combat
  frame. (`CombatBegan` is emitted at that push, so "before the combat"
  means before any combat step.) Mirror Walk's end-and-lock path asks it
  too, with no combat.

**New pieces:** `PermanentStatics.blockLockDiscard`,
`noDefaultHuntStealth`, `burnAtCountersPerSeat`; spec clauses
`cryptForStealthOrIntercept`, `masterPhaseCounter`; effect
`reactAfterBlockCombat`; usable rule `afterBlockCombat`; action step and
window `afterBlockCombat`; `CombatFrame.strikeBarred` (ONE side's strike
fixed to the no-op, by minion); `ActionFrame.disciplineCardsBarred`, read
by `canPlayMode`, which now takes the state (`null` only for
`modesPlayableBy` and `combinedMode`, where no live action can bar the
card — the latter is the announced action card itself, [LSJ 20100402]);
`burnCountedOutCards`, called after a counter is added, after an oust
batch and after a withdrawal; `defaultHuntStealthRemoved`,
`methuselahsInGame`.

**Not tested directly:** that a card hunt keeps its stealth under
Strained Vitae Supply (the change is one line in the default hunt's
branch, which card hunts never reach), and that the acting minion strikes
in round 2 of a pressed Fast Reaction combat (the press is tested as
offered). The fuzz decks carry all five cards and stay green; no tally of
what the fuzz actually OFFERS was taken.

## 8. Wave 130 — design (before range, and the Black Hand)

Status: **BUILT, 0.11.96 (§8.6).** Approved 2026-12-02 (both §8.5 questions answered as
recommended: per-vampire limit, and Alejandro in every combat he is not
in). The card text and
rulings are from `data/vtes-raw.json`. Each mechanic was checked against
the tree on 2026-12-02; §8.2 says what already exists.

### 8.1 The cards

| Card | Text (short) | Rulings |
| --- | --- | --- |
| Alejandro Aguirre (G3, cap 5) | If ready, he may lock before range is determined in any combat that does not involve him, to inflict 1 unpreventable damage on each combatant. | A card that makes the damage he inflicts aggravated applies to this damage too [ANK 20210620]. |
| Aura Reading | Combat. Only usable before range is chosen. `[aus]` The opposing minion's controller plays with an open hand for the rest of combat. `[AUS]` +2 hand size for the rest of this combat; a vampire can play only one at superior each combat. | None. |
| Meat Hook | Melee weapon. Strike: strength+1, once each round. Once each combat, after a close-range strike with it that is not dodged, the bearer gets an optional press this round, only to continue. At close range, a vampire with Potence may destroy it as a first-strike strike that costs 1 blood. | A second copy gives a second use in the same round [ANK 20230316]. |
| Selena (G3, cap 6) | Black Hand. Damage inflicted on Selena by a werewolf is aggravated. | Black Hand is a trait, not a title, and is not lost on a sect change [LSJ 20070322] [ANK 20180807]. |
| Mosfair (G4, cap 4) | Black Hand. Nothing else. | As Selena. |

**Inert check:** all five are live.

- The pool has a werewolf: **Double Deuce**, an ally tagged `werewolf`.
- The pool has Potence vampires and Auspex vampires.
- No card in the pool READS Black Hand today. That doesn't make Selena or
  Mosfair inert: the trait does nothing by itself (it is not a title, so it
  gives no votes), and both vampires play correctly with it recorded.
- No card in the pool makes the damage a VAMPIRE inflicts aggravated
  (Akhenaten does it for his own damage only). The [ANK 20210620] ruling is
  honoured by making Alejandro the damage's `source`, so a later card that
  reads "damage he inflicts" finds it.

All three vampires are in groups 3–4, already open for the Tremere
antitribu. **No widening is needed.**

### 8.2 What already exists, and what is new

| Card | Reuses | New |
| --- | --- | --- |
| Alejandro | The `beforeRange` cycle already asks EVERY seat (`docs/outside-combat-design.md` §1); Saulot's Guiding Wisdom is an ability used there from outside the combat. Weather Control's unpreventable before-range damage: a `PendingDamage` with `unpreventable`, pushed and drained by `drainAutoPrevented`. | A crypt ability offered to a ready, unlocked vampire not in the combat. Its damage carries `source: Alejandro`, where Weather Control's carries `null`. |
| Aura Reading | Rage of Apedemak's `handSizeBonus` on the combat frame, which expires with the frame. `openHandsFor`, the one read of whose hands are open, already used by the agent masking and the table. | An open hand held on the COMBAT FRAME, so the frame ending is the expiry. |
| Meat Hook | `weapon.usableOnce: "round"`, per copy (Combat Shotgun). Righteous Blade's continue-only press pool; Mighty Grapple's round-scoped one (`pressesContinueOnlyRound`). The burn-equipment strike (`chooseBurnEquipmentStrike`, Heroic Might). `Strike.firstStrike`. | A press granted after the weapon's strike resolves undodged at close range. A destroy strike that the EQUIPMENT offers, to either combatant vampire with Potence, that costs 1 blood. |
| Selena | Nephandus's pattern: one helper read at both places damage from a minion is made (the combat chokepoint and the after-combat damage rider). `minionHasTag(m, "werewolf")`. | A static on the victim: damage from a source with tag T is aggravated. |
| Selena, Mosfair | Double Deuce's `tags: ["werewolf"]` on the crypt entry, read by `minionHasTag`. | Tag `blackHand`. No reader yet. |

### 8.3 How each is built

**Alejandro Aguirre.** A crypt ability in the `combat.beforeRange` window.
It is offered when all of these hold:

- he is not a combatant;
- he is ready (not in torpor), as printed;
- he is unlocked, because the ability locks him.

Using it locks him, then pushes 1 damage on each combatant with
`source: Alejandro` and `unpreventable: true`, then drains, as Weather
Control does. It is offered in a combat between any seats, his own
controller's included. Locking is what limits him to one use; the card
prints no other limit. The damage is not reduced by Nephandus, which
reduces damage only from the OPPOSING minion.

**Aura Reading.**

- **Basic:** add the opposing minion's controller to a new
  `CombatFrame.openHands` list. `openHandsFor` reads every live combat
  frame's list, so the hand closes when the frame goes, with nothing to
  clear (CLAUDE.md, "Anything scoped to a live frame is DERIVED").
- **Superior:** the existing `handSizeBonus` effect, amount 2, held on the
  combat frame.
- **"Only one at superior each combat"** is a per-VAMPIRE limit. The
  existing per-mode limit (`oncePerCombatAtSuperior`, Terror Frenzy) is
  per FRAME. That is the last part of a deviation CLAUDE.md still records
  (`docs/one-each-round-design.md` §1). Aura Reading makes it visible: two
  Auspex vampires in one combat could each play a superior Aura Reading,
  and the second would be wrongly refused. **Fix it:** record `mode` in
  `cf.playedHistory`, and gate the per-mode limits on `{name, minion,
  mode}` there. Terror Frenzy and Sideslip move with it. Then delete the
  deviation from CLAUDE.md.

**Meat Hook.**

- **The strike:** a weapon spec with `handBonus: 1`, `melee`, and
  `usableOnce: "round"`. Two copies give two uses [ANK 20230316].
- **The press:** at strike resolution, if this weapon made the strike,
  the range is close, the opposing minion did not dodge, and this copy has
  not granted its press this combat, add 1 to `pressesContinueOnlyRound`
  for the bearer's side. The limit is per copy, because the "once each
  combat" is this card's own.
- **The destroy strike:** offered to EITHER combatant, if that combatant
  is a vampire with Potence, the range is close, and they have 1 blood.
  "A vampire with Potence" includes the bearer (owner answer, §5 item 3).
  The strike has first strike, costs 1 blood when it is chosen, and burns
  this Meat Hook when it resolves. `chooseBurnEquipmentStrike` today looks
  for the card on the VICTIM only and sets `ranged: true`. It gains a total
  read of the card wherever it is (`findEntry`), a `firstStrike` flag and a
  cost.
- **A dodge** stops the strike only when the hook is on the dodging
  minion. A dodge protects "the dodging minion and their possessions from
  the effects of the opposing strike", and "only cancels effects that are
  directed at the dodging minion" (p. 33). So the opposing minion's dodge
  does not stop a bearer from destroying their own hook.

**Selena.** A static on her crypt entry, `aggravatedFrom: ["werewolf"]`.
One helper, `damageAggravatedAgainst(victim, source)`, is read where
`opposingDamageReductionOf` is read: the combat chokepoint and the
after-combat damage rider. During the build, every other place that makes
damage with a non-null `source` is checked, and each one calls the same
helper. Any damage from a werewolf counts, in combat or out, because the
card does not say "in combat".

**Black Hand (Selena, Mosfair).** `tags: ["blackHand"]` on each crypt
entry. Mosfair needs a spec only to carry the tag; without one, the
registry's `isWhole` reads "Sabbat: Black Hand." as an ability and refuses
him.

### 8.4 Tests (scenario, per card)

- **Alejandro:**
  - He locks, and each combatant takes 1 damage that no prevention card is
    offered for.
  - He's offered in a combat between two OTHER seats.
  - He's not offered: in his own combat, while locked, while in torpor, or
    after range is chosen.
  - Nephandus does not reduce his damage.
- **Aura Reading:**
  - Basic: the opposing seat's hand is in every other seat's view during
    the combat, and not after it.
  - Superior: hand size is +2 during the combat, and back after it.
  - Two vampires in one combat each play one superior Aura Reading. The
    same vampire is not offered a second.
  - Not offered after range is chosen.
  - Terror Frenzy and Sideslip keep their limits under the new key.
- **Meat Hook:**
  - Strength+1 damage. With two additional strikes, one copy is offered
    once a round and two copies twice.
  - The press is granted after an undodged close-range strike. It is not
    granted at long range, after a dodge, or a second time in the combat.
    It can only continue.
  - The destroy strike: offered to the opposing Potence vampire and to a
    Potence bearer. Not offered without Potence, to an ally, at long range
    or with no blood. It costs 1 blood, has first strike and burns the
    hook. The opposing minion's dodge stops it when the hook is the
    dodger's, and not when the bearer destroys their own.
- **Selena:**
  - A strike from Double Deuce is aggravated against her.
  - The same strike against another vampire is not.
  - A non-werewolf strike against her is not.
- **Black Hand:** Selena and Mosfair carry the tag. Both are admitted, and
  `no-partial-cards` stays green.

### 8.5 Questions for the owner

1. **Approve the per-vampire fix** to the "only one at superior each
   combat" limit (§8.3, Aura Reading), which also changes Terror Frenzy
   and Sideslip and removes the last known deviation about combat-card
   limits? Recommended: yes. The printed limit is per vampire, and leaving
   it per frame is a house rule where the card speaks.
2. **Alejandro in a combat between two other seats' minions:** the card
   says "any combat that does not involve him". Recommended: offer it in
   every such combat, whoever the combatants are, as printed.

Both answered **yes** by the owner, 2026-12-02.

### 8.6 Built (0.11.96)

All five cards are admitted; tests are in
`tests/cards/tremere-antitribu-before-range.test.ts` (21 cases). What
changed in the building:

- **A damage source can be on neither side.** `pushPendingDamage` took any
  non-null source for a combatant, and anything not the acting minion for
  the opposing one. Alejandro's damage would have tripped the opposing
  side's `preventAllFrom`, its Aim riders and its ranged bonus. The side
  is now worked out once (`srcSide`) and can be null.
- **p. 34, a weapon destroyed with first strike loses its strike.** The
  engine resolved a weapon strike whatever happened to the weapon. Now
  `resolveStrikes` checks each side's weapon once, before anything in
  that call resolves: a simultaneous burn does not stop the other strike,
  and the second phase of a first-strike round sees the first blow.
- **The destroy strike runs above the dodge check when the hook is the
  striker's own,** since the dodge protects only the dodger's
  possessions (p. 33). On the opposing minion's hook it runs below it,
  as Heroic Might's always did.
- **Meat Hook's abilities reach every seat** (`abilityAnySeat`), so the
  weapon's own strike and maneuver now check that the deciding seat
  controls the bearer. That check applies to every weapon, and it holds
  for the others because they were only ever asked of that seat.
- **`damageAggravatedAgainst` has two readers:** the combat chokepoint
  and the after-combat damage rider. Every other damage path in the tree
  uses `source: null`, so it has nothing to check.
- **`modeCombatLimit` is deleted**, along with the `name:mode` entries in
  `playedThisRound` and `playedThisCombat`. The Sideslip test pinned the
  old key and now asserts the new record.

## 9. Wave 131 — design (torpor, blood and control)

Status: **APPROVED 2026-12-02** (answers in §9.5). Built as 0.11.97.

### 9.1 The cards

Card text is from `data/vtes-raw.json`.

| Card | Text (short) | Rulings |
| --- | --- | --- |
| Recure of the Homeland (Tremere antitribu action) | +1 stealth action. Only usable by a vampire in torpor. Usable by a locked vampire. The acting vampire leaves torpor. If blocked, no combat; a blocking vampire who can commit diablerie may diablerize the actor. | Not the default action, so no blood is paid [ANK 20181017]. Fizzles if the actor leaves torpor first [ANK 20220218]. |
| Frondator (G4, bishop) | Rescuing a vampire from torpor costs Frondator 1 fewer blood. | The discount applies to the action, whoever pays [PIB 20110918] [LSJ 20020304-2]. |
| Terrell Harding (G3) | Can steal 1 blood from a younger vampire as a +1 stealth Ⓓ action. | None. |
| Ayelea, The Manipulator (G2, cardinal) | May give you control of a Tremere antitribu until the end of your next turn as a Ⓓ action. | None. |
| Bryan Van Duesen (G2) | +1 bleed. | None. |

**Inert check.** All five are live. Recure needs a Tremere antitribu in
torpor, Terrell needs a younger vampire, and Ayelea needs another
Methuselah's Tremere antitribu (groups 2–5 are open). Ayelea prints
Obtenebration, which no library card in the pool requires. That is data
on a crypt card and doesn't make her ability inert.

**Two cards outside the bundle share Recure's mechanic** (question 1 in
§9.5). Both are Fortitude cards, and Fortitude is in the V5 crypt:

- **Rapid Healing:** "Only usable by a vampire in torpor. [for] The
  acting vampire leaves torpor", with the same blocked clause. [FOR] adds
  1 blood. Rulings: no blood paid [ANK 20181017], "Is a 'leave torpor'
  action" [LSJ 19980126], and the same fizzle [ANK 20220218].
- **Regeneration:** "Only usable by a vampire in torpor. [for] The acting
  vampire gains 4 blood (Remove excess blood.)", with the same blocked
  clause. [FOR] gains 5. It does not leave torpor. Same fizzle ruling.

Resume the Coil has the same shape but needs Necromancy, which nothing in
the pool has. It stays out.

### 9.2 What already exists, and what is new

Checked against the tree by grepping for the verbs.

| Need | In the tree | New |
| --- | --- | --- |
| A rescue discount | `statics.rescueDiscount`, read by `rescueDiscountFor` (Doc Martina, Saulot's Healing Touch) | A fix to how the discount is applied (§9.3) |
| A blocked torpor action: no combat, a diablerie offer | The `leaveTorpor` branch of block resolution pushes a `diablerieOffer` frame if the blocker is a vampire that `cannotDiablerize` does not bar | A frame flag so card actions use the same branch |
| An action card played by a vampire in torpor | Nothing. Every action-card enumerator filters on `canAct`, which requires a ready vampire | A usability rule and one predicate |
| Torpid Blood's tax on a torpor action | Charged at announcement in the built-in action path. Unreachable today | A fix to when it's charged (§9.3) |
| Steal blood as a granted Ⓓ action | `grantedAction: { do: "burnBlood", steal: true }` (Gregory Winter) | A `youngerOnly` target filter |
| Borrowed control | `borrowMinion`, `controlRevertsTo`, `controlRevertsAt` (`borrowed-minions-design.md` §2) | A third moment: the end of the borrower's NEXT turn |
| +1 bleed | `flatCrypt(..., { bleed: 1 })` | Nothing |

### 9.3 How each is built

**Frondator, and a defect in the rescue discount.** The payment site
computes `max(0, fromActor - discount)`, so the discount comes off the
rescuer's share only. The enumerator still offers splits where the
rescued vampire pays more than the discounted total. With Doc Martina
(discount 1), it offers "rescued vampire pays 2", which overpays a cost
of 1. All three cards carry [PIB 20110918], "regardless of who pays", so
the cost of the action is `2 - discount`, split as the players choose.
The fix is to offer only the splits whose two payments add up to the
discounted total (`fromActor >= discount`). The option ids keep their
meaning (the rescuer's share of the printed 2), so the Saulot tests keep
their ids. Torpid Blood's `olderRescueTax` stays on the rescuer, where
it is today. Frondator is then `flatCrypt(..., { rescueDiscount: {
amount: 1 } })`.

**Recure (and Rapid Healing and Regeneration, if you add them).**

- **Who can play it.** A new usability rule, `byTorporVampire`, with
  `alsoByLockedMinion` for Recure. One predicate, `canActFromTorpor`, in
  `state.ts` beside `canAct`: the vampire is in torpor, not barred from
  acting this turn, unlocked unless the card allows locked, and not
  `heldHostage` (Carver's Meat Packing bars moving to the ready region,
  and Recure and Rapid Healing do that).
- **The effect.** A new effect kind, `leaveTorpor`, that emits
  `LeftTorpor` for the actor with no blood paid [ANK 20181017].
  Regeneration uses the existing gain-blood op, capped at capacity
  (p. 8: the excess goes to the bank).
- **Blocked.** The spec field `blockedAsTorpor: true` becomes a flag on
  the `ActionFrame`. The existing branch changes from
  `af.actionKind === "leaveTorpor"` to that kind **or** the flag, so the
  default action and the cards share one path: no combat, then a
  diablerie offer if the blocker is a vampire that can diablerize.
- **Fizzle.** At resolution, if the actor is no longer in torpor, the
  action fizzles: the cost is paid, it counts as successful, and nothing
  else happens [ANK 20220218].
- **A defect in the Torpid Blood tax.** "Actions performed by vampires
  in torpor cost +1 blood." The built-in action path charges this at
  announcement for every torpor action except the default leave-torpor.
  The rulebook says an action's cost "is only paid if the action
  succeeds" (p. 27). The branch is unreachable today, and these cards
  would make it live. The fix: the tax joins the action's cost, is
  checked for affordability at enumeration, and is paid only on success
  (and on a fizzle, which counts as success). One helper serves the
  built-in path and the card path.

**Terrell Harding.** A `cryptPerm` with `grantedAction: { do:
"burnBlood", amount: 1, steal: true, stealth: 1, directed: true,
youngerOnly: true }`. "Younger" uses `capacityOf`, strictly less, as the
other younger filters do. Per your ruling (§5), a vampire in torpor is a
legal target because the card doesn't print "ready". The stolen blood is
capped at his capacity, and the excess goes to the bank (p. 8). A target
that is no longer younger at resolution fizzles, like the other granted
actions.

**Ayelea.** A new granted action, `do: "takeControl"`, with a clan filter
(Tremere antitribu), calling `borrowMinion` with a new duration,
`borrowerNextTurnEnd`. It needs no turn counter: at the borrower's next
unlock phase, `returnBorrowedMinions` turns `borrowerNextTurnEnd` into
`endOfTurn`, and the existing end-of-turn sweep then returns the vampire
at the end of that turn. Per your ruling (§5), a vampire in torpor is a
legal target. The target must be controlled by another Methuselah (Ⓓ,
and `borrowed-minions-design.md` §3). Two behaviours come from the tree:

- If the owner is ousted during the loan, the vampire leaves the game when
  the loan ends [ANK 20181110].
- If the borrower is ousted, the vampire is removed from the game with
  the rest of the borrower's cards (p. 43).

**Bryan Van Duesen.** `flatCrypt(..., { bleed: 1 })`.

### 9.4 Tests (scenario, per card)

- **Recure:**
  - Offered to a locked Tremere antitribu in torpor and to an unlocked
    one. Not offered to a ready vampire, to a vampire of another clan, or
    to a vampire with a hostage counter.
  - Success: he leaves torpor, pays no blood, and keeps his lock state.
  - Blocked by a vampire: no combat, and the diablerie offer appears.
    Blocked by an ally: no offer, and the action fails.
  - Fizzle: he leaves torpor before resolution, and nothing else happens.
  - With Torpid Blood: 1 blood paid on success, none when blocked, and
    not offered to a vampire with 0 blood.
- **Rapid Healing and Regeneration** (if added): not offered to a locked
  vampire. Superior gains 1 blood (Rapid Healing) or 5 (Regeneration).
  Regeneration stays in torpor and is capped at capacity.
- **Frondator:** with 0 blood, he can rescue if the rescued vampire pays
  1. No split charges more than 1 in total. Doc Martina gets the same
  negative.
- **Terrell:** steals 1 from a younger vampire, including one in torpor.
  Not offered against an equal-capacity or older vampire, or his own
  controller's. At capacity, the stolen blood goes to the bank.
- **Ayelea:** takes control of another Methuselah's Tremere antitribu,
  including one in torpor. Not offered for another clan or her own
  controller's vampire. The vampire returns at the end of the borrower's
  next turn, not at the end of this turn or at the next unlock phase.
- **Bryan:** bleeds for 2.

### 9.5 Questions for the owner

1. **Should Rapid Healing and Regeneration join this wave?** They share
   every clause of Recure's new mechanic and Fortitude is live, so the
   primitive pays for them and the negative tests can compare them. That
   makes 7 cards, one over the 3–6 guideline. Recommended: add them.
   Option: leave them for a later wave.
2. **Is Recure a "leave torpor" action?** Rapid Healing has a ruling
   that it is [LSJ 19980126]. Recure has no such ruling, and today
   nothing in the pool reads "a leave torpor action" except the engine's
   own default path. Recommended: no for Recure and yes for Rapid
   Healing, each as its rulings say, recorded as a card tag so a future
   card that asks has an answer. The choice changes no behaviour today.

**Owner's answers (2026-12-02).** (1) Add both: the wave is 7 cards.
(2) Recure is not a "leave torpor" action; Rapid Healing is, as its
ruling says. Each is recorded as a card tag.

### 9.6 As built (0.11.97)

Built as designed, with these readings taken in the build:

- **`canActFromTorpor` lives in `derived.ts`, not `state.ts`,** beside
  `heldHostage`, so the hostage bar is one read. The hostage bar applies
  only to a card with a `leaveTorpor` effect: Regeneration moves nobody.
- **The fizzle is one check for the family** at the top of the card's
  resolution (`byTorporVampire` and the actor not in torpor), ahead of
  every effect. It runs after the cost, so Torpid Blood's tax is paid on
  a fizzle, as a success should be.
- **The tax on the frame (`ActionFrame.torporTax`)** is stamped by one
  engine helper, `torporTaxFor`, at the built-in and card announcement
  sites, and paid at the top of `applySuccessEffects`. The default
  leave-torpor now pays its printed 2 there and the tax separately — two
  `BloodBurned` events where there was one.
- **The blocked branch's diablerie offer** now also requires the actor to
  be in torpor (p. 23).
- **The rescue fix** skips splits with `fromActor < min(discount, 2)`.
- **`leaveTorpor` is summarised as `board`**, the `torporRescue` tag: a
  vampire back on the board.
- **Ayelea's targets** also skip a vampire `untargetableBy` her (Secure
  Haven), as every action that names a minion does.
- Black Hand reached 100% and joined the chooser: playstyle `bruiser`
  (`config/deck-playstyles.json`) and a play-style line in `deckimport.ts`.

Tests: `tests/cards/tremere-antitribu-torpor.test.ts` (25).

## 10. Wave 132 — design (the Edge, hand size and the crypt)

Status: **APPROVED 2026-12-03** (answers in §10.5). Checked against the
tree on December 3, 2026.

### 10.1 The cards

Card text and rulings are from `data/vtes-raw.json`.

| Card | Text (short) | Rulings |
| --- | --- | --- |
| Hand Intervention (political action) | Requires a titled Sabbat vampire. Choose a Methuselah. If the referendum passes, put this card in play. The chosen Methuselah has −1 hand size, and may burn this card by burning the Edge. A Methuselah may be chosen for only one Hand Intervention at a time. | The play gate [LSJ 20100129] [ANK 20191228]. |
| Keith Moody (G4) | Sabbat: Your prey can burn the Edge during your unlock phase to burn 1 blood from Keith. | None. |
| Recruitment (master) | Search your crypt for a vampire. Show it to all players and put it face down in your uncontrolled region. Shuffle afterward. | None. |

Hand Intervention is also in Black Hand Malkavian antitribu (51%), and
Recruitment in Sabbat War Ventrue antitribu (76%).

**Inert check.** All three are live:

- Hand Intervention needs a titled Sabbat vampire. Frondator (bishop) and
  Ayelea (cardinal) are in the pool.
- Keith needs only a prey who holds the Edge.
- Recruitment needs only a crypt.

**Two cards outside the bundle share the wave's mechanics** (question 1
in §10.5):

- **Year of Fortune** (political action): "Choose one or more
  Methuselahs who are not chosen for any other Year of Fortune in play. If
  this referendum is successful, put this card into play. Each chosen
  Methuselah gets +1 hand size. Any vampire can call a referendum to burn
  this card as a +1 stealth political action." It's Hand Intervention
  with the sign flipped and more than one seat. It's in two unfinished
  precons: Keepers of Tradition Brujah (×2, 73%) and Legacies of Blood
  Akunanse (60%). Rulings: the same play gate, and the bonus disappears
  if the card is burned by a referendum or its controller is ousted
  [PIB 20121028].
- **Soul Scan** (action, Auspex): "[aus] Search your crypt for a younger
  vampire without Obfuscate, reveal them, and move them to your
  uncontrolled region (shuffle afterward). [AUS] As above, but … up to one
  level of Obfuscate." Recruitment's search with a filter. No precon
  holds it; its only listing is the Keepers of Tradition Reprint bundle,
  which the status doc doesn't count as a deck.

Considered and left out:

- **Aggressive Tactics** (master) also gives a chosen Methuselah −1 hand
  size, but a Ⓓ action burns it, which is a different second half. No
  precon holds it.
- **Eric Kressida** (Tremere antitribu G4) burns the Edge in another
  Methuselah's discard phase. Only the unlock phase asks other seats
  today, so he needs a new out-of-turn round. No precon holds him.
- **Coroner's Contact** (a Samedi) and **Summon the Serpent** (a vampire
  with Serpentis) would find nothing in the pool.

### 10.2 What already exists, and what is new

Checked against the tree by grepping for the verbs.

| Need | In the tree | New |
| --- | --- | --- |
| A referendum that chooses Methuselahs | `refChooseSeatsBurn` enumerates seat subsets, with `chooseExactly` | Nothing for the terms |
| A political action put in play on a pass | `refPutInPlay`, and its later burn by referendum (`vulnerableTo`, `fromCardInPlay`) | A record of the chosen seats on the entry |
| The play gate [LSJ 20100129] | The political enumerator's gate (Lextalionis, `refAttachToChosen`) | One arm: no seat is free to be chosen |
| Hand size from a card in play | `handSizeOf` counts the seat's own permanents, plus The Bitter and Sweet Story's loop over every seat | A term for a card that names other seats |
| p. 7: "immediately discard down to or draw up to match your hand size" | Draw up when a hand-size card enters play (`reconcileHandSize`). Discard down when a temporary grant lapses (`reconcileHandSizeDown`) | Discard down on entry, and both directions on leaving play. See the defect in §10.3 |
| An ability with no printed timing | Dreams of the Sphinx, Ennoia's Theater and The Louvre each spell out the same window list | One helper for the three and Hand Intervention |
| Another seat acting in your unlock phase | `nextUnlockAbilitySeat` asks other seats (Life Boon, Homunculus). `abilityAnySeat` lets a seat use a card it doesn't control | Nothing |
| Burning the Edge as a cost | `burnEdge` | Nothing |
| A crypt search | Nothing. `CryptCardDrawn` moves only the top card, and nothing shuffles a crypt | A search event, a crypt shuffle, and the library search's choice frame |

### 10.3 How each is built

**Hand Intervention and Year of Fortune share one primitive,**
`refPutInPlayOnSeats`:

- **Terms.** `choose: "one"` (Hand Intervention) or `"oneOrMore"` (Year
  of Fortune). The subset enumeration moves out of `refChooseSeatsBurn`
  into one helper that both kinds call.
- **The exclusion.** A seat already named by a card of the same name in
  play isn't offered. "Not chosen for any other Year of Fortune in play"
  and "only one Hand Intervention at a time" read the same way. The
  caller is a legal choice, because the card says "a Methuselah".
- **The play gate.** If no standing seat is free, the card can't be
  played [LSJ 20100129]. The gate asks the same helper as the terms.
- **On a pass.** The card enters play at the caller's seat level, under
  the caller's control, with a new entry field `chosenSeats`.
- **Hand size.** `permanent.statics.chosenSeatHandSize` is −1 or +1.
  `handSizeOf` gains one term: every entry in play, at any seat, adds it
  to each seat in its `chosenSeats`.
- **Polarity.** The new kind declares itself in `referendumPolarity`,
  which is a compile error until it does. One kind carries both signs, so
  the AI reads the sign from the card's static, not from the kind.

**Hand Intervention's burn:**

- It's offered to the chosen seat, not the controller, so the handler sets
  `abilityAnySeat`. The chosen seat must hold the Edge.
- **When.** Your §5 answer was "whenever the Edge can be burned". The
  card prints no timing, so the recommended reading is the project's
  standing one for that case (`temporary-hand-size-design.md` §5): the
  chosen seat's own master, minion and discard phases, plus any action's
  announce and effects windows. Three cards spell that list out
  separately today. It becomes one helper, `noTimingWindow(ctx, seat)`,
  and the three move onto it with no change in behaviour. Question 2
  confirms the reading.
- **Use.** `burnEdge` for the chosen seat, then the card burns. It goes to
  its owner's ash heap (the caller's, p. 16). The chosen seat then draws
  up (p. 7).

**Year of Fortune's burn** is the existing `vulnerableTo` referendum (a
+1 stealth political action by any vampire), as War of Ages has.

**Ousting:**

- If the chosen seat is ousted, the card stays in play and does nothing.
  The card is silent, and the nearest ruling, on The Meddling of Semsith,
  says the same [LSJ 20021008].
- If the controller is ousted, the card leaves with the rest of their
  cards (p. 43), and each chosen seat's hand size changes back.
  [PIB 20121028] says this for Year of Fortune.

**A defect: hand size that changes when a card leaves play.** p. 7 says
to discard down or draw up immediately whenever an effect changes your
hand size. Today the engine draws up when a hand-size card enters play,
and discards down only when a temporary grant lapses. Nothing happens
when a card that gives hand size leaves play, so burning Elder Library or
Monastery of Shadows leaves its controller over hand size, and nothing
asks them to discard. Hand Intervention's −1 also enters play with no
discard-down, because the entry path only draws up, and only for the
controller's seat.

The fix is one engine helper around every permanent that enters play,
leaves play or changes control. It reads each seat's hand size before and
after, then draws up or raises the existing discard-down choice for each
seat whose size changed. Today's draw-up at entry moves into it. The
build greps every route by which a permanent leaves play (burn, removal
from the game, ousting, a steal) — the "machinery documented as general"
lesson.

Hand size from a vampire's own text ("while Carmelita is ready, +1 hand
size") has the same gap when she leaves the ready region. That's a
different route, so it's a follow-up, not part of this wave.

**Keith Moody.** A `cryptPerm` with a new clause, offered in `turn.unlock`
when the turn seat is Keith's controller, to that seat's prey
(`preyOf` in `derived.ts`):

- The handler sets `abilityAnySeat`, and `nextUnlockAbilitySeat` already
  asks the prey after the controller is done.
- **Needs.** The prey holds the Edge, and Keith has at least 1 blood. With
  0 blood the burn does nothing, so it isn't offered (futile-options).
- **In torpor.** Offered. The card doesn't say "ready", and his ability
  works in torpor [LSJ 20011022].
- **Use.** The prey burns the Edge, and Keith burns 1 blood. In
  `useAbility`, `owner.seat` is the deciding seat (the prey), so the
  blood comes off the bearer, never off `owner`
  (`hunting-ground-variants-design.md` §1).
- **"Your" is Keith's current controller,** so a borrowed Keith answers
  to the borrower's prey.
- Burning the Edge already limits the burn to once. A `usedThisPhase`
  latch is added anyway, because the unlock window re-offers until it's
  empty.

**Recruitment and Soul Scan share one crypt search,** on the library
search's rules (`library-search-design.md` §2):

- The vampire is chosen at resolution, in a non-optional choice frame.
  "Find nothing" is always an answer, and the crypt is shuffled either
  way (p. 14).
- The answers are the searcher's own crypt, one per distinct vampire name,
  filtered by the card. Only the searcher is asked, so only the searcher
  sees the list.
- `CryptCardSearched { seat, minion, name }` (new) moves that vampire from
  the crypt to the uncontrolled region, face down. Its log line names the
  vampire to every seat: "show it to all players" and "reveal them".
- `CryptShuffled { seat }` (new) shuffles through the seeded RNG, as
  `LibraryShuffled` does.
- **Recruitment** is a master card. The filter is any vampire. It isn't
  offered with an empty crypt, where it could only find nothing.
- **Soul Scan** is a +1 stealth action. At basic, the filter is a
  capacity below the acting vampire's (`capacityOf`, strictly less, as
  the other "younger" filters read) and no Obfuscate. At superior, it's
  younger, with at most basic Obfuscate. Both are read at resolution,
  against the actor's capacity then.

### 10.4 Tests (scenario, per card)

- **Hand Intervention:**
  - Offered with a titled Sabbat vampire. Not offered with an untitled
    Sabbat vampire, or with a titled vampire of another sect.
  - The terms offer each standing seat, the caller included, except a
    seat already chosen for a Hand Intervention in play. With every seat
    taken, the card isn't offered.
  - On a pass, the chosen seat's hand size is 6 and they discard one card
    at once. The caller's hand size doesn't change.
  - The burn is offered to the chosen seat while they hold the Edge, in
    the agreed windows. It's never offered to the caller or a third seat,
    or to the chosen seat without the Edge. Using it burns the Edge and
    the card, and the chosen seat draws back up to 7.
  - If the caller is ousted, the card leaves play and the chosen seat
    draws up.
- **Year of Fortune** (if added): two chosen seats each draw 1 card. A
  seat named by one Year of Fortune isn't offered by a second. Burned by
  referendum, each chosen seat discards down.
- **The defect:** burning Elder Library makes its controller discard down
  to 7. This test fails today.
- **Keith Moody:**
  - In his controller's unlock phase, the prey who holds the Edge is
    offered the burn. Using it costs Keith 1 blood, and the Edge is gone.
  - Not offered to a prey without the Edge, to another seat that holds
    the Edge, in any other seat's unlock phase, or when Keith has 0
    blood.
  - Offered when Keith is in torpor.
- **Recruitment:**
  - The search lists the crypt by name, plus "find nothing". The chosen
    vampire goes to the uncontrolled region, and the log names it to every
    seat. The crypt is shuffled after either answer.
  - Not offered with an empty crypt.
- **Soul Scan** (if added): an older or equal-capacity vampire isn't
  listed. At basic, a vampire with basic Obfuscate isn't listed. At
  superior, basic Obfuscate is listed and superior Obfuscate isn't.

### 10.5 Questions for the owner

1. **Should Year of Fortune and Soul Scan join this wave?** Year of
   Fortune is the same primitive as Hand Intervention, and it moves two
   unfinished precons. Soul Scan is the same search as Recruitment, and
   its filter gives the search a negative test that Recruitment's "any
   vampire" can't. Recommended: add both, for a wave of 5. Option: add
   only Year of Fortune, which is the one in unfinished decks.
2. **When can the chosen Methuselah burn Hand Intervention?** Your §5
   answer was "whenever the Edge can be burned". Recommended: the
   project's standing reading for an ability with no printed timing: the
   chosen seat's own master, minion and discard phases, and any action's
   announce and effects windows. Option: only where the engine already
   offers some other Edge burn. For most decks, that's only a vote during
   a referendum.

**Owner's answers (2026-12-03).** (1) Add both: the wave is 5 cards.
(2) The no-timing standard, through one helper. Black Hand's `bruiser`
playstyle and its description (§9.6) stand as built.

### 10.6 As built (0.11.98)

Built as designed, with these readings taken in the build:

- **The hand-size check lives in `emit`**, the one channel every change
  passes through (the `burnBarredCards` precedent). `HAND_SIZE_EVENTS`
  lists the 11 events that add, remove or move a card in play, including
  `Ousted`, `ContestBegan` and `ControlChanged`. Around each, every
  standing seat's hand size is read before and after; a seat whose size
  grew draws up, and one whose size fell gets the existing discard-down
  choice. The old draw-up inside the `PermanentEnteredPlay` reducer is
  gone, so there is one copy.
- **The discard-down question is asked once per seat at a time.** It
  re-asks after each answer while the hand is over, so a second frame
  raised before the first is answered would ask for a discard the hand
  no longer owes.
- **Polarity is `"other"`.** `REFERENDUM_POLARITY` measures pool, and the
  new kind moves none. §10.3's sentence about the AI reading the sign
  from the static was wrong about the table: no scorer weighs hand size.
- **The burn referendum chooses nobody.** The terms step runs for Year of
  Fortune's later "burn this card" referendum too, so the kind offers no
  terms when `fromCardInPlay` is set.
- **`noTimingWindow` moved two cards, not three.** Dreams of the Sphinx
  and The Louvre spelled out the list. Ennoia's Theater has no window
  check of its own (it's offered wherever its controller is asked), so
  moving it would have changed its behaviour. It stays as it is.
- **Both new clauses are small grafts** (`addChosenSeatEdgeBurn`,
  `addPreyEdgeBurn`), not entries in `addLocationAbilities`. Each sets
  `abilityAnySeat` and keeps the card's other abilities for its
  controller only.
- **Keith's burn finds the prey from his controller,** not from `owner`:
  on an attached entry, `owner.seat` is the bearer's seat.
- **Soul Scan costs 1 blood and Recruitment 2 pool.** The first build had
  both at 0; `supported.test.ts` caught Recruitment.
- **Soul Scan is gated like Recruitment:** not offered with no vampire in
  the crypt.
- **Three precons reached 100% and joined the chooser** (43 in all):
  Tremere antitribu (Third Edition), Starter Kit Tremere antitribu and
  Pact with Nephandi. All three lead with combat in the effect-family
  tally, so all three are `bruiser`. Third Edition shares Black Hand's
  description by name; the Starter Kit and Pact have their own lines in
  `deckimport.ts`. **Bundle B is finished:** all four decks are at 100%.
  The owner confirmed the three styles and both lines on 2026-12-03.
- The fuzz roster gives Ayelea her printed cardinal title, so Hand
  Intervention has a caller, and adds Keith.

Tests: `tests/cards/tremere-antitribu-edge.test.ts` (20).
