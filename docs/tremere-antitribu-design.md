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
