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
