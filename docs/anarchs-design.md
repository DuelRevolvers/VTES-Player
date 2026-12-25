# Bundle H — Anarchs

Status: **BUILT** (December 24, 2026). All eight waves (§8.1 to §8.8) are built,
and the three decks are whole. Defects 1, 2, 3, 8, 12, 16, 17, 18, and 23 of §7
are fixed, and half of 9. The owner opened the bundle and said to use the recommended answer on
each open question, so §5 records the answers that the waves use.

Line numbers are from the working tree at 0.13.79 plus the uncommitted
wave 138 work. Search for the symbol if a line has moved. "Built" means
that the code was read, not that the card was tried.

## 0. The decks and what is left

Bundle H is three legacy precons from the 2003 Anarchs set. **45 distinct
cards are left**: 32 vampires and 13 library cards. Eight of the vampires
print no ability and come in free with the openings (§0.2), so **37 cards
need building**: 24 vampires and 13 library cards.

| # | Deck | Set | Size | Now | Copies left |
| --- | --- | --- | ---: | ---: | ---: |
| B | Anarch Barons | Anarchs | 12 + 77 | 74% | 23 |
| G | Anarch Gang | Anarchs | 12 + 77 | 72% | 25 |
| R | Gangrel | Anarchs | 12 + 77 | 81% | 17 |

"Now" counts crypt and library copies together. Decks B and G use group 3.
Deck R uses groups 2 and 3. Two V5 decks are also named "Gangrel", so
everything that names deck R uses the set too (§6).

Card text is from `data/vtes-raw.json`, and rulings are from
`src/cards/rulings.json`. Page numbers are the printed page numbers of the
Fifth Edition rulebook.

### 0.1 Why the bundle starts with the openings

Every deck needs vampires from clan groups that are closed today, so no
deck can reach 100% without the openings. The 14 vampires in wave H1 are
data or free, and they raise the decks to 78%, 79%, and 87%.

### 0.2 The clan openings

In `config/crypt-groups.json`, add two entries to `open` and extend five:

| Clan | Now | After |
| --- | --- | --- |
| Caitiff | closed | 3, opened in wave H3 (§8.3) |
| Gangrel | closed | 2, 3 |
| Malkavian | 4, 5 | 3, 4, 5 |
| Nosferatu | 4, 5 | 3, 4, 5 |
| Toreador | 4, 5 | 3, 4, 5 |
| Tremere | 4, 5 | 3, 4, 5 |
| Ventrue | 4, 5 | 3, 4, 5 |

Brujah 2–4 is already open, so Gengis and the advanced Jeremy MacNeil need
only their wave.

**Every place that an opening touches:**

- `config/crypt-groups.json`: the entries, and one sentence in `note`.
- `DISCIPLINES` (`src/engine/state.ts:206`): **`"nec"` is missing**, and
  Valois Sang (Tremere 3) has basic Necromancy and is admitted in H1.
  Bundle E adds `"nec"` in wave E4. If E4 hasn't landed, H1 must add it.
  `tests/cards/burn-the-equipment.test.ts` asserts the list.
- `CLANS` (`src/engine/state.ts:161`): "Caitiff" was missing. H3 added it
  with Eddie Gaines. `tests/cards/clan-vocabulary.test.ts` asserts the list.
- `config/supported.json`: one line for each built card, wave by wave.
- Generated files: `src/cards/registry.json`, `src/cards/catalog.json`,
  `src/cards/deck-norms.json`, `data/registry-report.txt`, and
  `docs/card-status-by-set.md`.
- Docs: `docs/pool-widening-design.md` §6 and `docs/status/cards.md`.

**Tests that this bundle moves:**

- `tests/ui/handprecons.test.ts` uses the real "Anarchs / Anarch Barons" as
  its example of a deck that hand play can deal. That stops being true
  when its cards are built, so change the example to one of the other two
  dealable decks (Black Hand / Nosferatu antitribu, or Parliament of
  Shadows) in H1.
- `tests/cards/hand-play-go-anarch.test.ts` and
  `hand-play-blood-hunt-votes.test.ts` name cards that this bundle builds.
- `brujah-data-wave.test.ts`, `malkavian-data-wave.test.ts`, and
  `pool-widening.test.ts` list open groups or admitted vampires.

**Who comes in.** The `widenedCrypt` gate (`scripts/build-registry.mts`)
admits only whole vampires. The openings admit exactly 33:

- **In these decks (8):** Catherine du Bois and Earl (Ventrue 3), Darva
  Felispa (Nosferatu 3), Eugenio Estevez (Tremere 3), Bobby Lemon and
  Dr. Allan Woodstock (Gangrel 3), Mirembe Kabbada and Panagos Levidis
  (Gangrel 2).
- **Not in these decks (25):**
  - Malkavian 3: Adelaide Davis, Dr. Douglas Netchurch, Evan Klein, Milo,
    Quentin King III (Prince of Boston), Tony.
  - Ventrue 3: Diana Vick, Elena Gutierrez, Lana Butcher.
  - Tremere 3: Almiro Suarez, Cohn Rose, Ehrich Weiss, Masika St. John,
    Valois Sang.
  - Nosferatu 3: Clarissa Steinburgen, Krid, Mouse, Wolfgang.
  - Toreador 3: Antoinette (primogen), Emerson Wilkershire III, Sir Henry
    Johnson, Yvette.
  - Gangrel 3: Bothwell, Gustavo Morales, Sophia Watson.
  - Caitiff 3: none.

H1's test asserts that exact set, as `brujah-data-wave.test.ts` does.
Every other ability vampire in these groups stays out. That includes the
advanced versions of Beckett, Gengis, Ramona, Sundown, and Xaviar, whose
base versions this bundle builds.

### 0.3 Inert checks

- **Faruq:** names "Assamite". The registry calls that clan **Banu Haqim**.
  Use the registry name, or the rush has no target. The clan is in the
  pool.
- **Katarina:** the pool has Ravnos through V5.
- **Iliana:** Contract and Priority Contract are in the pool, so her text
  is live. The Black Throne names contracts but isn't one.
- **Ruth McGinley:** the pool has guns.
- **Lord Ashton:** the Animalism, Fortitude, and Protean masters are built.
- **Jeremy MacNeil (ADV):** his merged line needs the base card, which
  deck B holds twice. His rush is live without it.

## 1. The cards, by mechanic

Each wave's tests go through `runTrace` scenarios, and each card joins the
fuzz decks (`tests/engine/fuzz-game.ts`). Files are in
`src/cards/effects/` unless a path is given.

**A trap for every crypt wave.** `addLocationAbilities`
(`compile.ts:21455`) has a guard that repeats the list of clauses. A new
clause that isn't in the guard compiles, typechecks, and offers nothing.

### Wave H1 — the openings and the data vampires (6, plus the 33 free): BUILT

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Suzanne Kadim (G3) | B×1 | +1 bleed. | Data: `flatCrypt` with `bleed: 1`. |
| Antonino (G3) | B×1 | +1 stealth on undirected actions. | Data: `condCrypt` with `{ stealth: 1, actionDirected: false }`. |
| Chandler Hungerford (G2) | R×1 | +1 intercept against other Gangrel. | Data: `{ intercept: 1, actingMinion: { clan: "Gangrel" } }`. |
| David Morgan (G3) | G×1 | +1 intercept against a vampire of capacity 2 or less. | Data: `actingMinion: { kind: "vampire", maxCapacity: 2 }`. |
| Katarina (G2), prince | R×1 | +1 bleed against a Methuselah with a ready Ravnos. | Data: Constanza's shape (`cards.ts:23574`). |
| Ingrid Rossler (G2), prince | R×1 | +2 transfers if ready at the start of your influence phase. | Data: `ConditionalStatic.transfers` (`state.ts:753`) with `whileReady`. |

All but Suzanne's are `ConditionalStatic` fields (`state.ts:736`).

**Rulings.** Ingrid's transfers don't apply in the influence phase in which
she's influenced out [RTR 20180303].

**Tests.**

- **The openings:** the admitted set is exactly the 33 names in §0.2.
- **Antonino:** +1 stealth on a hunt. **Not** on a bleed or a rush.
- **Chandler:** **not** against a Gangrel antitribu or another clan.
- **David:** **not** against capacity 3, or an ally. A Discipline master
  that raises the acting vampire to capacity 3 removes the bonus.
- **Katarina:** **not** when the Ravnos is in torpor, or when Katarina's
  controller has the Ravnos.
- **Ingrid:** **not** in torpor, and **not** in the phase in which she
  enters play. +2 arrives once, not each time that the phase resumes.

### Wave H2 — becoming Anarch, and the cards that need one (6): BUILT

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Go Anarch | B×4 | +1 stealth action by a ready untitled non-Anarch. Attach; become Anarch and unlock. Burn if the sect changes. | Data. Hand play already builds it (`handplay.ts:376`): `attachSelf` with `becomesSect`, `unlockActor`, and `burnOnSectChange`, plus `requiresUntitled` and `requiresNotSect`. |
| Galaric's Legacy | G×4 | Trifle. The same as a master on your ready untitled non-Anarch vampire. No unlock. | `permanent.attach` with `readyOnly` (`spec.ts:3347`). New: `untitled` and `notSect` filters, and `becomesSect` on a master attach. |
| Skullduggery | B×4 | Needs an anarch. [obf] bleed at +1 stealth, with an optional maneuver if blocked. [pre] bleed at +1. [pro] bleed at +1 stealth. | Data for [pre] and [pro]. The maneuver is `actorCombatRider`, built for modifiers. New: the rider from an action card. |
| Border Skirmish | G×3 | Needs an anarch. +1 stealth. Each other Methuselah discards 1 card at random. The actor unlocks at the end of the turn. | `successUnlocksActor: "endOfTurn"` (`spec.ts:5532`) and Constant Revolution's random discard (`compile.ts:14906`). New: an action directed at every other Methuselah. |
| Smash and Grab | G×3 | Needs an anarch. [ani] +1 stealth, burn 2 life from an ally or retainer. [dem] bleed at +1. [pot] +1 stealth, burn a location of your predator or prey. | Data for [dem]. `actionOnPermanent` burns a location (`spec.ts:2557`). New: a `scope` on it, and a life burn that reaches retainers. |
| The Mole | B×4 | Needs an anarch; a non-anarch minion is acting. [ani] a locked vampire unlocks and attempts to block. [cel] +1 intercept, not against Celerity. [dom] bled by a younger vampire: lock this vampire, and the action fails. | Data: `actingIf` (`spec.ts:2999`) already has `notSects`, `lacksDiscipline`, and `younger`. `unlockAndAttemptBlock`, `failAction`, and `notDuringOrAfterBlock` are built (Mistaken Identity). New: locking the reactor as part of the effect. |

**One helper for a sect change.** Move the "emit `MinionSectChanged` before
the card lands" step (`engine.ts:11567`) into a helper. Go Anarch, Galaric's
Legacy, the Become Anarch action, and the merge in H8 all call it.

**Become Anarch (p. 24).** This is a basic action in the rulebook, and the
engine doesn't have it. Any ready untitled non-Anarch vampire can take it:
undirected, +1 stealth, and it costs 2 blood, or 1 if you control another
ready Anarch. Build it in this wave (§5 question 3). Fix the cost at
announcement and pay it on success. No card is put into play, and the
vampire doesn't unlock. Go Anarch isn't this action, so it costs no blood
[ANK 20181017]. After it's built, `COST_REFUSED` in `src/ui/handcards.ts`
no longer has a reason to refuse Brunhilde. Record that as a follow-up for
the hand-play session.

**Titles (§7 defect 1).** Fix in this wave: a vampire whose sect doesn't
fit its title loses the benefit of that title until the sect fits again
(p. 39). Read it through one helper, `effectiveTitle`, used by votes,
contests, and title requirements. The printed title stays on the minion.
`votes1` and `votes2` aren't tied to a sect [LSJ 20010714].

**Rulings.**

- Both sect cards change the actual sect. A temporary effect that overrides
  the sect burns them [LSJ 20100811].
- A multi-Discipline card requires the Discipline used when it's played. In
  hand, library, or ash heap it requires any and all of them
  [LSJ 20011204-3] [PIB 20130704].
- Smash and Grab is directed at the controller of the target
  [LSJ 20090324]. An ally that it burns was burned by a Ⓓ action
  [ANK 20220507].
- The Mole [ani] can be used by a vampire that's already attempting to
  block [ANK 20181122-2]. This is the fix that wave E7 makes for Read the
  Winds (`compile.ts:7051`). It respects the normal limits on who can block
  [ANK 20180623] [LSJ 20010714-2], and the block goes ahead if the action
  loses its target [LSJ 20090514].
- The Mole [dom] can't be used during a block or after a successful one
  [ANK 20260316] [LSJ 20041022]. The action reached resolution, so the
  no-repeat rule applies [ANK 20211015], and it wasn't blocked
  [LSJ 20070219].

**Tests.**

- **Go Anarch:** **not** offered to a titled vampire, an Anarch, an ally,
  or a vampire in torpor. After it unlocks, the vampire can act again but
  is **not** offered a second Go Anarch. Blocked: no sect change.
- **Galaric's Legacy:** the same four refusals, and **not** on another
  Methuselah's vampire. The trifle gives another master phase action. A
  locked vampire is a legal target and stays locked.
- **Become Anarch:** costs 2, then 1 with a second ready Anarch. **Not**
  offered at 1 blood without one, or to an ally. An Anarch in torpor
  doesn't lower the cost. Blocked: no blood is paid.
- **Titles:** a prince made Sabbat by Trophy: Chosen has 0 votes, doesn't
  contest, and can't play a card that needs a prince.
- **Skullduggery:** the maneuver is offered in the block combat only. It's
  **not** offered in [pro], or in a later combat this turn.
- **Border Skirmish:** every other Methuselah can block. An empty hand is
  skipped. The ousted seat is skipped. The actor unlocks at the end of the
  turn, and **not** if blocked.
- **Smash and Grab:** [ani] kills a 2-life ally and a 1-life retainer, and
  is **not** offered against your own. [pot] is **not** offered against a
  location across the table.
- **The Mole:** offered when an ally acts. **Not** offered when an anarch
  acts, to a non-anarch reactor, or for [ani] to an unlocked vampire. [cel]
  is **not** offered against basic Celerity. [dom] is **not** offered for
  an equal capacity, for an ally's bleed, for a bleed of someone else, or
  during a block. After [dom], Freak Drive's superior isn't offered.

### Wave H3 — rushes and one-line crypt rules (6): BUILT

Open Caitiff group 3 in this wave, with Eddie Gaines (§8.1).

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Faruq (G2) | R×1 | Rush another Methuselah's Assamite. +1 strength in that combat. | `rushCrypt` (`cards.ts:23645`) with `clans: ["Banu Haqim"]` and `othersOnly`. New: `riders` on the crypt rush; `RushRiders.strength` exists for action cards. |
| Hrothulf (G3) | G×1 | If you control the Edge, burn it to rush a ready minion of another Methuselah. | `rushCrypt` with `othersOnly`. New: `cost.edge`. |
| Iliana (G2) | R×1 | Contracts can't be placed on her. | `noFrenzyCards` (`state.ts:1412`) is the pattern. New: `noContracts`, and a `contract` tag on the two cards. |
| Ruth McGinley (G3), primogen | G×1 | First strike with a gun. | `statics.firstStrike` (`engine.ts:6596`) and `isGunStrike`. New: the gun condition. |
| Stanislava (G2), Inner Circle | R×1 | +2 bleed. Allies can't block her. Retainers of opposing minions lose their abilities in combat. | Data for the first two (`bleed`, `alliesCannotBlock`, `state.ts:1674`). New: silenced retainers. |
| Eddie Gaines (G3) | G×1 | After a successful hunt, he doesn't unlock as normal next time. | `onHuntSuccess` (`engine.ts:8759`) and `skipNextUnlock` (`state.ts:468`). New: the clause that joins them. |

**Hrothulf.** The action is offered only while you hold the Edge, and the
Edge is burned only if the action succeeds [LSJ 20030519]. If you lose the
Edge before resolution, the cost can't be paid and the action does nothing.

**Stanislava.** Many functions read a minion's attached cards, so a check in
each would be easy to miss. Use the contested-cards approach
(`docs/contested-design.md` §2): when combat begins, move the retainer's
`statics` aside and mark the entry `silenced`; when the combat frame is
popped, put them back. Handler hooks skip a silenced entry at the one place
that calls them. The retainer keeps its life and can still be struck at
long range. Combat ends in more than one way, so restore in the pop and not
in the end-of-round code.

**Tests.**

- **Faruq:** **not** offered against another clan, or your own Banu Haqim.
  +1 strength in the rush only, **not** when the rush is blocked.
- **Hrothulf:** **not** offered without the Edge, or against your own
  minion. Blocked: you keep the Edge. An ally is a legal target.
- **Iliana:** **not** offered as a target for either contract; another of
  your minions is. The Black Throne still works.
- **Ruth:** first strike with a gun. **Not** with hands, a melee weapon, or
  a ranged strike that isn't a gun.
- **Stanislava:** a retainer's strength, prevention, and damage stop in her
  combat, on both sides of the action. They return after a normal end,
  after "combat ends", and after torpor. **Her own** retainers work. An
  ally is **not** offered a block.
- **Eddie:** stays locked for one unlock phase and unlocks at the next. A
  blocked hunt doesn't lock him down. Another card can still unlock him.

### Wave H4 — looks, draws, and the unlock phase (5): BUILT

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Ramona (G2) | R×1 | Unlock phase: move 1 blood from a ready Gangrel you control to her. | `unlockBloodToUncontrolled` (`spec.ts:4136`) is the pattern. New: the source filter and the direction. |
| Beckett (G3) | R×1 | +1 stealth action: draw 3, then discard down. | `actionDrawThenDiscard` (`spec.ts:2490`). New: a `draw` arm on `grantedAction.do`. |
| Gerard Rafin (G3) | G×1 | Unlock phase, if ready: look at 1 random card in your prey's hand. | Fortune Teller's `peekPreyRandomCard` (`spec.ts:4064`, `compile.ts:19521`). New: the unlock window, the ready condition, and use on a crypt card. |
| Kurt Densch (G3) | B×1 | +1 intercept. Unlock phase: look at your top library card, and Kurt can burn 1 blood to move it to the bottom. | Data for the intercept. The hand-play look (`handplay.ts:2110`). New: the look as a built ability, and top to bottom. |
| Ira Rivers (G3), prince | B×1 | +1 intercept against political actions. After playing an Auspex card, you can draw 1 more and discard down. | Data: `{ intercept: 1, actionCardTypes: ["politicalAction"] }` (`cards.ts:22459`). The draw is wave E8's asker. New: a "requires Auspex" filter. |

**Overlap.** Ira is the third crypt asker on the list that D8 builds
(Infernal Pursuit) and E8 extends (Count Vladimir, Duality). Add only a
filter. Multi-Discipline cards count only if the Auspex mode was used.
Unlike Learjet's, Ira's sentence isn't limited to an acting minion, so
reactions count. The draw is asked after the normal replacement is drawn,
the ruling on Learjet's identical sentence [LSJ 20050224-4].

**Hidden cards.** Kurt and Gerard use `CardsRevealed` to one seat, chosen
with `ops.randomIndex` for Gerard. The event log and other views must not
hold the name. Kurt's second question can name the card only in his
controller's own view: use a neutral option id (`bury`), not the card name.

**Timing.** Each is once per unlock phase, after unlocking (p. 16). Ramona
and Kurt print no "ready", so both work in torpor [LSJ 20011022]. Ramona's
*source* must be ready.

**Tests.**

- **Ramona:** **not** offered from Ramona herself, from a Gangrel at 0
  blood or in torpor, from another Methuselah's Gangrel, or when she's
  full. Once per phase.
- **Beckett:** draws 3 with a library of 3 or more, and what's left with
  fewer. Offered once each turn, even if he unlocks. **Not** offered with an
  empty library.
- **Gerard:** **not** offered in torpor or against an empty hand. Only his
  controller sees the card.
- **Kurt:** **not** offered the move at 0 blood. Declining leaves the card
  on top. The prey's and the spectator's views don't change. Add both to
  `tests/ai/information-boundary.test.ts`.
- **Ira:** asked after an Auspex reaction and an Auspex combat card.
  **Not** asked for a Celerity card, for another vampire's Auspex card, or
  for the non-Auspex mode of a card. +1 intercept **not** on a bleed.

### Wave H5 — referendums (4): BUILT

What was built is in §8.5.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Sundown (G3) | B×1 | Burn 1 blood for 1 vote in a referendum. | `bloodForVotes` (`spec.ts:287`) and the `blood:` vote source. New: the offer from a vampire's own text. |
| Ilyana Ravidovich (G3) | B×1 | You get 2 more votes when a blood hunt is called on her. Once each action, 1 blood for +1 intercept. | `ownBloodHuntControllerVotes` (`state.ts:1068`) is built. New: `interceptForBlood` on a crypt card, once each action. |
| Michael Luther (G3) | B×1 | Lock him to change a Camarilla vampire's votes and ballots to your choice. When he enters combat, you can draw 1 and discard down. | `changeVotes` (`engine.ts:9695`), Distant Friend's operation. New: the lock-priced offer, and a draw when combat begins. |
| Free States Rant | B×2 | Needs an Independent or Anarch. Allocate X points among ready vampires, at most 3 each; each burns that much blood. Titles −1 vote, the Edge +1. | The vote changes are data: Eat the Rich's `referendumRiders` (`cards.ts:12931`). `enumerateAllocations` (`compile.ts:12412`) takes a cap for each target. New: an allocation of blood among vampires. |

**Free States Rant.** X is half the actor's capacity, rounded up. The terms
are chosen when the referendum starts. If there aren't enough ready vampires
to take all X points, the card can't be played [LSJ 20010810]
[LSJ 20100129] [ANK 20191228]. A vampire with less blood than its points is
still a legal target and burns what it has. The Priscus sub-referendum's
votes don't change [ANK 20180307-1]. The number of allocations grows
quickly: X is 6 for an 11-capacity actor. Build the terms one vampire at a
time through a choice frame, not as one flat list.

**Michael.** The ability works once each referendum, even if he unlocks
[LSJ 20041207], and in torpor [LSJ 20011022]. "Camarilla vampire" includes
your own. The draw comes at `pushCombat` (`engine.ts:6417`), for a combat
that he starts or that he's drawn into.

**Tests.**

- **Sundown:** offered while locked, once per referendum [ANK 20220705].
  **Not** offered at 0 blood, in torpor (p. 34), or while abstaining.
- **Ilyana:** the 2 votes appear only in her own blood hunt, for her
  controller. The intercept is offered only when needed (p. 26), once each
  action, and **not** at 0 blood.
- **Michael:** **not** offered when locked, a second time after unlocking,
  or against a Sabbat, Anarch, or Independent vampire. Votes already cast
  turn. The draw is **not** offered with an empty library, and is asked
  once per combat, not each round.
- **Free States Rant:** **not** offered to a Camarilla or Sabbat vampire,
  or with too few ready vampires. A prince casts 1 vote and burning the
  Edge gives 2. No vampire gets 4 points. Failed: nobody burns blood.

### Wave H6 — combat (4): BUILT

What was built is in §8.6.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Xaviar (G3) | R×1 | 2 votes (titled). Prevent 1 damage each combat. Once each combat, before range, 2 blood for +2 strength. | `votes2` is built. `preventPerCombat` (`spec.ts:4029`) is built for retainers only. Kasim Bayar's `combatStrength` grant (`spec.ts:4574`). New: the prevention on a crypt card, and a blood price for the strength. |
| Ecstatic Agony | G×1 | +1 stealth. Attach. Each round, +X strength, where X is the damage inflicted on this vampire in the previous round. [AUS] once per combat, a press to continue if damaged this round. | `attachSelf` and `damageTakenThisRound` (`state.ts:4702`). New: last round's count, a strength that reads it, and a conditional press. |
| Improvised Tactics | G×2 | Needs an anarch; before range, first round; one per minion per combat. [aus] each press step, draw 1 and discard down. [pot] strike for 2R at long range each round. [pro] once each round, 1 blood for a maneuver. | `onlyFirstRound`, `combatLimit`, `roundDamage` at `pressStep` (`engine.ts:7893`), and `rangedDamageStrike`. New: three effects that last for the combat. |
| Frenzy | R×1 | Master, out of turn, frenzy. Before range, choose a vampire in combat. This round, it can't use equipment or press to end, and the round has a press to continue. | `restrictOpponent`'s bars, `barsFrenzyCards` (`derived.ts`), and Trap's standing press (`enterPressStep`, `engine.ts:7893`). New: all three from a master, for one round, with no card in play. |

**Rulings.**

- Xaviar keeps his title and votes if he changes sect [LSJ 20010714].
- Improvised Tactics: the [aus] draw doesn't happen if combat ends early
  [LSJ 20010312] [LSJ 20001027]. The [pot] strike requires Potence, so
  Increased Strength adds to it [LSJ 20030611]. The [pro] blood is an
  effect, not a cost, so nothing reduces it [ANK 20210226].
- Frenzy doesn't undo equipment that's already used [TOM 19960326]. It can
  be played on a minion that can't press, because the minion isn't the one
  pressing [LSJ 20040521]. Its press comes before any other, and no other
  press to continue can be used while it stands [ANK 20200525-1].

**Overlap.** Xaviar's prevention uses D7's Flak Jacket work if that lands
first. The [pot] strike is close to Laika's (E4). Reuse whichever is built.

**Frenzy.** `cf.traps` holds cards in play, and Frenzy is burned when it
resolves. Generalize the field to a list of press providers, each either a
card with counters or a one-round grant. Both go through
`trapPressesQueued`, so the "one standing press" rule stays in one place.

**Tests.**

- **Xaviar:** +2 strength for the rest of the combat, **not** the next one.
  **Not** offered at 1 blood, after range, or twice. Prevents 1 in total,
  not 1 each round.
- **Ecstatic Agony:** no bonus in round 1. The bonus replaces last round's
  and doesn't add up. Prevented damage doesn't count. The press is **not**
  offered at basic, if undamaged this round, or twice.
- **Improvised Tactics:** **not** offered in round 2, to a non-anarch, or a
  second time by the same minion. The other combatant can still play one.
  [pot] is **not** offered at close range. [pro] is offered each round, and
  **not** at 0 blood. Adana de Sforza still burns 1 blood for it.
- **Frenzy:** **not** offered after range, on an ally, on Gotsdam, or if you
  already played an out-of-turn master. The chosen vampire is **not**
  offered a weapon strike or a press to end; the opponent is. Next round,
  both return. With a Trap in play, only one press stands at a time.

### Wave H7 — how an action ends (3): BUILT

§8.7 says where the build differs from this plan.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Uncontrollable Rage | R×1 | As announced: hand strikes do +1, aggravated, until the end of the action. [PRO] +2. | `onlyAsAnnounced` and `actorCombatRider.handStrikesAggravated` (`cards.ts:6822`). New: a hand-strike bonus on the rider. |
| Force of Will | G×1 R×2 | Only a locked vampire. Bleed at +1 [for] or +2 [FOR]. After resolution, take 2 or 1 unpreventable aggravated damage, even if blocked. | `actionBleed`, and `damageAfterAction` (`engine.ts:10226`, Daring the Dawn). New: an action by a locked vampire. |
| The Kiss of Ra | R×1 | When a vampire without Fortitude attempts to block: cancel the block, the blocker burns 2 blood, and the action ends. [FOR] also send the blocker to torpor. | `blockerIf` with `vampire` and `lacksDiscipline` (`spec.ts:2931`), and `endAction` (`engine.ts:9823`). New: an action that's canceled before resolution. |

**An action by a locked vampire.** `compileActionCard` (`compile.ts:3403`)
asks `canAct`, with one exception, `canActFromTorpor`. Add the second
exception behind the existing `byLockedMinion` rule: ready, locked, and
nothing else that bars acting. The vampire is already locked, so the
announcement's lock (`announceCardAction`, `engine.ts:4701`) must not fire
"when this minion locks" effects. The one-bleed limit still applies (p. 20).

**A canceled action.** `endAction` sets the step to `"blocked"`, and
`resolveAction(false)` then runs the after-resolution damage and window.
The Kiss of Ra must not do either, so add `cancelAction`, which does this:

1. Cancels the block attempt. The blocker doesn't lock.
2. Drops `afterResolutionDamage`. The damage isn't applied if the action is
   canceled before resolution [ANK 20220401] [ANK 20211015].
3. Skips the after-resolution window. No reaction or modifier can be played
   afterward [RTR 20180719].
4. Removes the action from `playedSinceUnlock` and clears `bledThisTurn` or
   `calledPoliticalThisTurn`, unless the action was blocked earlier and then
   continued [LSJ 20090220] [LSJ 20070709].
5. Leaves every count of actions taken this turn [ANK 20210124].
6. Gives no diablerie to the blocker if the actor was leaving torpor
   [LSJ 19970325].

Change of Target, Mirror Walk, and Red Herring keep `endAction`. Their
rulings say that the action reached resolution, so Force of Will's damage
does apply after them [ANK 20210124] [LSJ 20020927].

**Rulings.** Mask of a Thousand Faces can't take over Force of Will
[LSJ 20020927]. Freak Drive can be played before or after the damage
[LSJ 20010715]. Uncontrollable Rage's damage is all aggravated
[LSJ 20011204]. It comes before other modifiers [ANK 20190425], and the
action card is replaced before it's played [ANK 20181208].

**Tests.**

- **Uncontrollable Rage:** use D7's `isHandStrike`, so Bundi's strike gets
  the bonus and a sword doesn't. It lasts for every round and for a second
  combat in the same action, and **not** the next action. **Not** offered
  after a block attempt starts, or after Conditioning.
- **Force of Will:** **not** offered to an unlocked vampire, one in torpor,
  or one that bled this turn. The damage lands after a success, a block, a
  Change of Target, and The Mole [dom]. It does **not** land after The Kiss
  of Ra. A block costs no blood but still deals the damage.
- **The Kiss of Ra:** **not** offered against an ally, a blocker with basic
  Fortitude, or with no block attempt. It costs 3 blood. After it, Freak
  Drive is **not** offered, and the same vampire can bleed again. After
  Form of Mist continued the action first, it can't. At superior, a blocker
  with 0 blood still goes to torpor.

### Wave H8 — other Methuselahs' minions, and the merge (3)

**BUILT.** §8.8 says how, and where it differs from this plan.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Gengis (G3) | G×1 | Another Methuselah's Brujah can take a Ⓓ action to unlock Gengis and control him until the end of the turn. He can't block it. | `vulnerableTo.who` (`clan`, `othersOnly`, `spec.ts:4909`) and `borrowMinion` (`engine.ts:659`). New: that outcome, on a minion, and the block bar. |
| Lord Ashton (G3) | R×1 | Any other Gangrel can search its controller's library for an Animalism, Fortitude, or Protean Discipline master and put it on itself, at +1 stealth. | `searchDisciplineMaster` (`spec.ts:665`). New: any Methuselah's actors, and a master moved from a library onto the actor. |
| Jeremy MacNeil (G3 ADV) | B×1 | Rush a younger vampire of your predator or prey. [MERGED] Anarch Baron of Los Angeles. | The rush is data: `youngerOnly` with `controlledBy: "predatorOrPrey"` (`spec.ts:5261`). New: the merge. |

**Gengis and Lord Ashton.** Both actions require the clan that the card
names [LSJ 20080604]; `grantRequirement` (`compile.ts:10760`) does this.
Once per minion each turn (p. 20). Neither prints "ready", so both work
while the card is in torpor [LSJ 20011022]. Gengis's own controller can
still block with other minions.

Lord Ashton's search is hidden. Offer the *action* without saying whether
the library has a match, reveal nothing on a miss, and shuffle either way.
The master is moved, not played: no cost, no master phase action, and Lord
Ashton's controller sees only the card that lands. The master's own limit
still holds, so a vampire with superior Animalism can't take Animalism.

**The merge (p. 37).** If you control one version and the other is in your
uncontrolled region, 4 transfers and 1 pool merge them:

- A new option, `inf:merge:<id>`, in `influenceOptions`
  (`engine.ts:13557`), and a `VampireMerged` event.
- The vampire in play keeps its id, blood, lock state, and attached cards.
  Counters on the incoming card are burned.
- The advanced card's capacity, Disciplines, sect, and title apply. The base
  card's *text* still applies; Jeremy's base has none.
- `MinionState.mergedWith` holds the other card. When the vampire is burned,
  both cards go to the ash heap. It stays one vampire anywhere else.
- Merging isn't entering play [PIB 20150728]: no `enteredPlayTurn`.
- The `[MERGED]` line gives a sect and a title. Emit the sect change first,
  through the H2 helper, and then `TitleGranted` with the city. A Fee Stake
  that he already holds is yielded, because a new title replaces the old one
  (p. 39). Another Baron of Los Angeles contests him (p. 18).

**Vampire identity.** The merge needs a name without its group: "Jeremy
MacNeil (G3)" and "(G3 ADV)" are the same vampire. Add `vampireNameOf`, and
use it in `settleContests` and `influenceOptions`. This also fixes §7
defects 2 and 3.

**Tests.**

- **Gengis:** **not** offered to his controller's Brujah, to another clan,
  or to a Brujah antitribu. He's **not** offered the block. Unlocked, he can
  act this turn for his new controller, then goes back. If that Methuselah
  is ousted meanwhile, he follows the built rule for a loan.
- **Lord Ashton:** offered to every Methuselah's Gangrel on their own turn.
  **Not** offered to Lord Ashton, to a Gangrel antitribu, or in torpor. A
  miss reveals nothing. No other seat's view names the library's cards.
- **Jeremy's rush:** **not** offered against an equal capacity, an ally, or
  a vampire across the table.
- **The merge:** works in both directions, and with the vampire in torpor.
  **Not** offered with 3 transfers or 0 pool, for two unrelated vampires,
  for two base copies, or while the vampire is contested. After it: Anarch,
  2 votes, capacity 8. An unmerged Jeremy (ADV) is Independent with no
  title. The snapshot survives a save and a reload.

## 2. Order and progress

| After wave | B | G | R |
| --- | ---: | ---: | ---: |
| Now | 74% | 72% | 81% |
| H1 (built) | 78% | 79% | 87% |
| H2 (built) | 91% | 90% | 87% |
| H3 (built) | 91% | 93% | 90% |
| H4 (built) | 93% | 94% | 92% |
| H5 (built) | 99% | 94% | 92% |
| H6 (built) | 99% | 98% | 94% |
| H7 (built) | 99% | 99% | 99% |
| H8 (built) | **100%** | **100%** | **100%** |

- Each deck waited for one vampire in H8, the riskiest wave.
- **Dependencies on earlier bundles:** H1 needs `"nec"` (E4). H2 needs E7's
  already-blocking fix. H4's Ira needs D8 and E8. H7 needs D7's
  `isHandStrike`.
- **Inside the bundle:** H3 to H7 can move. H8 needs H2's sect helper and
  title fix. H7's Force of Will tests need H2's Mole.

## 3. Engine work, in order of risk

1. **The merge** (H8): a new influence option, a new event, two cards behind
   one minion, and a new identity rule for every vampire.
2. **An action canceled before resolution** (H7). Nothing today undoes the
   record of an action.
3. **A search of a library by another Methuselah's minion** (H8). A mistake
   leaks hidden cards.
4. **A sect that no longer fits the title** (H2). Votes, contests, and title
   requirements all change source.
5. **Silenced retainers** (H3): set aside at the start of combat and put
   back however it ends.
6. **An action by a locked vampire** (H7).
7. **Another Methuselah's minion takes control and unlocks** (H8).
8. **A one-round press that nobody holds** (H6), shared with Trap.
9. **A blood allocation among vampires** (H5): the number of terms.
10. **A private look at the top card** (H4), and **the Become Anarch
    action** (H2).

New event types (`VampireMerged`, and any that H7 adds) must declare who
sees them in `src/engine/wire.ts`.

## 4. What this bundle doesn't do

- It builds no vampire outside the three decks. The other ability vampires
  in the open groups stay out.
- It builds the merge rule for any pair, but only Jeremy MacNeil's
  `[MERGED]` line. Other advanced vampires stay out until a wave reads
  theirs.
- It doesn't build Writ of Acceptance, Anarch Secession, or any temporary
  sect change.

## 5. Open questions and the answers in use

1. **Open the seven clans, with 25 vampires from outside the decks?**
   RECOMMENDED: yes. Every earlier opening did the same, and the gate admits
   only whole cards.
2. **Sect changes are out of scope in `docs/decisions.md`.** That entry
   allows only Trophy: Chosen, and Go Anarch by hand. Both sect cards are in
   these decks and say that the vampire becomes Anarch. RECOMMENDED: extend
   the entry to these cards, the Become Anarch action, and the merge. Clan
   changes stay out.
3. **Build the rulebook's Become Anarch action?** RECOMMENDED: yes. It's a
   printed rule (p. 24), the sect change already exists, and leaving it out
   is a deviation. `docs/hand-play-design.md` §14.17.15 left this open for
   the owner. It gives every deck a new action, so it needs its own review
   and a look at how often bots take it.
4. **Build the merge, or deal Jeremy (ADV) unmerged?** RECOMMENDED: build
   it. No partial cards, and he prints a `[MERGED]` line. Until H8, he stays
   out. If the merge must wait, deck B stops at 99%.
5. **If Go Anarch leaves play some other way, is the vampire still Anarch?**
   RECOMMENDED: yes. The card says "they become Anarch", with no "while",
   and the ruling says that it's "a change of the actual sect"
   [LSJ 20100811].
6. **Can the same vampire bleed again after The Kiss of Ra?** A conflict.
   The rulebook: "A minion cannot perform more than one bleed action each
   turn" (p. 20). The ruling: "The same vampire can undertake the same
   action again" [ANK 20211015]. RECOMMENDED: yes. A card's own ruling
   beats the general rule, and p. 20 already excepts canceled cards.
7. **Can Sundown buy a vote, and Michael change votes, in torpor?** The
   rulebook: a vampire in torpor "cannot cast any votes or ballots" (p. 34).
   The ruling on Michael: "can be used when in torpor" [LSJ 20011022].
   RECOMMENDED: Michael yes, because he changes another vampire's votes.
   Sundown no, because the vote is his own.
8. **Can Michael choose your own Camarilla vampire?** RECOMMENDED: yes. The
   card says "a Camarilla vampire", with no other limit.
9. **Free States Rant: can a vampire get more points than it has blood?**
   RECOMMENDED: yes, up to 3. The card limits points, not blood, and the
   rulings limit only the number of targets.
10. **Smash and Grab: can it target your own ally or retainer?**
    RECOMMENDED: no. The mode prints Ⓓ, and the engine already reads that
    as another Methuselah's card.
11. **Stanislava: which abilities do retainers lose?** RECOMMENDED: all of
    their text, on the opposing minion only, while that combat lasts.
    They keep their life. The card says "lose their abilities", with no
    list.
12. **Iliana: what happens to a contract that's already on her?**
    RECOMMENDED: nothing. "Cannot be placed" is about placing.
13. **Is Force of Will's damage environmental?** Daring the Dawn prints
    "environmental" and Force of Will doesn't. RECOMMENDED: treat it as
    damage with no source minion, which gives the same result for every
    built card, and note the difference in the spec comment.
14. **Leave the other ability vampires in these groups for later?**
    RECOMMENDED: yes, as with Brujah and Tzimisce.

## 6. Playstyles and play-style lines

**Built** with wave H8. The Anarch Barons line starts with "Anarch votes",
because the test wants the word "vote" or another plan. In
`config/deck-playstyles.json`:

| Key | Style | Why |
| --- | --- | --- |
| `Anarchs\|Anarch Barons` | `politician` | 17 political actions, led by Kine Resources Contested ×3 and Anarchist Uprising ×3, behind Bewitching Oration ×4 and three Fee Stakes. |
| `Anarchs\|Anarch Gang` | `bruiser` | Ambush ×2 and Harass start fights; 38 combat cards, led by Diversion ×4 and Undead Strength ×3, finish them. |
| `Anarchs\|Gangrel` | `bruiser` | Bum's Rush ×4, Claws of the Dead ×3, and Bone Spur ×3. |

In `PRECON_STYLE` (`src/ui/deckimport.ts:657`), which already accepts a
`<set>|<name>` key. The bare `Gangrel` line belongs to the V5 decks, so deck
R needs the set key; without one, it silently shows the V5 line:

- `"Anarch Barons"`: "Anarch votes — Go Anarch turns the crypt, Fee
  Stakes crown its barons, and Bewitching Oration carries Kine Resources
  Contested."
- `"Anarch Gang"`: "A street gang that picks fights — Ambush and Harass
  start them, Undead Strength ends them, and Smash and Grab breaks what's
  left."
- `"Anarchs|Gangrel"`: "Gangrel hunters — Bum's Rush finds the fight, Claws
  of the Dead and Bone Spur win it, and Earth Control slips the bleed past
  blockers."

`tests/ui/newgame.test.ts` checks that each line names a plan, that deck R and
the V5 Gangrel decks show different lines, and that a bot dealt one of the
three decks plays its style.

## 7. Existing defects found while planning

"Confirmed" means that a script outside the repo ran the engine and showed
the result. The test suite wasn't run.

1. **Fixed (§8.2).** **A vampire keeps its title's votes and city claim after
   its sect changes.** Confirmed: a Camarilla prince changed to Sabbat by
   `MinionSectChanged` still has 2 votes and a city claim. The rulebook says
   that they "lose the benefit of the title" (p. 39). Trophy: Chosen can
   cause it.
2. **Fixed (§8.1).** **You can control two copies of the same vampire.** Confirmed: with
   Jeremy MacNeil in play and a second, full copy uncontrolled, `inf:out` is
   offered, and both end up ready. The rulebook says "You cannot control
   more than one of the same unique card at a time" (p. 17). Any deck with
   two copies of a vampire can do it. Fix this one on its own, before the
   bundle.
3. **Fixed (§8.1).** **Two printings of one vampire don't contest.** Confirmed with Theo Bell
   (G2) and Theo Bell (G6), which are both in the pool: the sweep compares
   names that include the group.
4. **Fixed (Bundle E, wave E7).** **A locked vampire that's already attempting
   to block can't use an unlock-and-block card** [ANK 20181122-2]. The Mole's
   tests cover it.
5. **`docs/hand-play-design.md` §14.17.15 cites p. 23 for Become Anarch.**
   Read only. It's on p. 24.
6. **You can play a second copy of a unique library card while your first copy
   is in a contest.** Read only. `seatControlsCopy` (`compile.ts`) doesn't
   look at the cards that you hold face down in a contest, and page 17 bars
   contesting with yourself.
7. **An effect that returns an ally to play doesn't check for a copy that you
   already control.** Read only. `ashReviveChoices` checks vampires, since
   §8.1. It matters only for a unique ally, by hand play (Daemonic
   Possession).
8. **Fixed for a base and an advanced card (§8.8).** **The deck builder doesn't
   warn about two printings of one vampire.** The caution in
   `src/ui/deckbuild.ts` counts copies of one card. A base and an advanced card
   now get a caution of their own. No other two printings in the pool can share
   a deck, because their groups aren't consecutive (p. 4).
9. **The first half is fixed (§8.8).** **A vampire that wins a title contest
   loses its city.** Read only.
   `settleUnlockContests` emits `TitleGranted` without the claim's `city`, and
   the reducer then deletes `titleCity`. A prince who wins the contest for
   Paris is no longer the Prince of Paris, so a later claim to that city
   doesn't contest them. The grant that puts back a title when a contest for the
   card that gave it ends (`ContestWon`) has the same gap, and still does.
10. **Saulot's Guiding Wisdom gives votes, but no title.** Read only. The card
    says that the bearer "represents a unique Independent title worth
    2 votes". The engine adds 2 votes, so the bearer counts as untitled: it
    can take the Become Anarch action, and Go Anarch accepts it.
11. **The Fee Stakes' extra vote doesn't check the sect.** Read only. The cards
    say "While this Anarch is Toreador", and `votesWhenCalling` checks only
    the clan.
12. **Fixed (§8.8): bots no longer swap.** The card sets no limit, so a person
    still can. **A bot can swap cards on Storage Annex without end.** Confirmed, and older
    than this wave: in one simulated game in 30 with five preconstructed
    decks, a bot repeated `ability:Storage Annex:…:swap:…` until the
    simulator's limit of 20,000 decisions. The swap has no limit per phase.
13. **`COST_REFUSED` in `src/ui/handcards.ts` says that the Become Anarch action
    isn't built.** It is now (§8.2), so the reason to refuse Brunhilde (G3 ADV)
    is out of date. It's for the hand-play session, with
    `tests/cards/hand-play-brunhilde.test.ts`.
14. **A vote bought through Mob Rule or Rant! ignores the toll of Alexander
    Silverson.** Read only. `pollingOptionsFor` sets the offer's `toll` to 1,
    the price of the vote, and adds nothing for him.
15. **Mob Rule and Rant! share one count of bought votes.** Read only.
    `bloodVotesBought` counts by vampire and not by card, so a vote bought
    through one card uses up the other card's limit.
16. **Fixed (§8.7).** **A maneuver or press from equipment survives a "cannot
    use equipment" bar.** Older than this bundle. The same was true of a
    Discipline, strength, or a cost reduction from equipment, of the
    equipment that's burned to use it (Leather Jacket), and of Treasured
    Samadji's dodge.
17. **Fixed (§8.7).** **A bar played after Sniper Rifle set the range left its
    bearer with no legal strike.** Confirmed: the strike was committed to a
    weapon that couldn't be used, so the list of options was empty.
18. **Fixed (§8.7).** **A retainer stayed silenced after a canceled combat.**
    Read, and tested since: `cancelCombat` takes the combat frame off the stack without
    `pop`, so nothing gave the retainer its abilities back.
19. **A maneuver or press credit stays with a minion whose equipment leaves in
    the middle of combat.** Read only. The credits are numbers in the combat
    frame, so stealing or destroying IR Goggles doesn't take the unspent
    maneuver away.
20. **After Change of Target, more modifiers and reactions can still be
    played.** Confirmed: the attempt's window opens again for every seat, and a
    second Change of Target could be played in it. A ruling says that "no other
    modifier or reaction can be played afterwards" [RTR 20180719]. Every card
    that uses `endAction` has the same gap. The Kiss of Ra doesn't (§8.7).
21. **A combat that Hedonism queued still happens after Change of Target.**
    Confirmed. "Combat does not occur if the action ends prematurely"
    [LSJ 20090826].
22. **Invigorate's "this action" effects reach only the block's combat, and its
    aggravated hand strikes only the first round.** Read only.
    `startBlockCombat` copies `actorCombatRider` into the combat, so a rush's
    combat and a second combat don't get it. `handStrikesThisAction` (§8.7) is a
    pattern that would fix it.
23. **Fixed (§8.8).** **A vampire back from the ash heap kept the Discipline
    levels that it had gained in play.** Read, and tested since. Its sect and
    title were already restored to the printed ones.
24. **A vampire that's yielded in a contest is filed as a plain card.** Read
    only. `CardBurned` files it with neither the `crypt` mark nor the printed
    card that `MinionBurned` keeps, so "a library card in the ash heap" can pick
    it, and a card that returns a vampire can't. If it was stolen, it goes to its
    controller's ash heap, not its owner's (p. 16). A merged vampire's two cards
    do go to their owners.
25. **Burning an old title card takes away a newer title.** Read only. The title
    card's `title` tag isn't cleared when another title replaces its title. The
    merge clears it.
26. **In a hidden library search, a bot can't tell a find from "Find nothing".**
    Read only. The choices that `searchDiscipline` and `searchToHand` raise score
    the same, so the bot picks one at random. Lord Ashton's search says which
    choices find a card.
27. **A loan of a borrowed minion overwrites the first loan.** Read only.
    `controlRevertsTo` holds one seat, so the minion goes back to the second
    owner and not to the first.
28. **Bots seldom take any action but a bleed.** Confirmed, and older than this
    bundle: in 20 games with this bundle's decks and 15 with older ones, about 9
    of 10 actions were bleeds. Kine Resources Contested was offered in 200
    decisions and called 4 times. Bum's Rush was offered in 246 and Harass in 157,
    and no bot played either. Each bot had its deck's style. The causes and the
    three fixes are in `docs/ai-action-prices-design.md`. All three are built:
    bots play their bleed cards, call referendums that move pool, and, in the
    Bruiser style, rush.

## 8. What was built

### 8.1 Wave H1, and the same unique vampire (December 24, 2026)

**The rule.** These sentences decide which cards are the same vampire:

- "All crypt cards represent unique minions", and unique cards "with the same
  name" are contested (p. 17). The group isn't part of the name, so two
  printings contest.
- An advanced vampire "will contest other copies of the same vampire (advanced
  or not) in play" (p. 37). So the advanced marker isn't part of the name
  either.
- "You cannot control more than one of the same unique card at a time, and you
  cannot voluntarily contest cards with yourself". When an effect forces it,
  "you simply burn the incoming copy" (p. 17).
- You "cannot bring more than one copy of a unique vampire out"
  [LSJ 20040722].

**What the engine does.** `vampireNameOf` (`derived.ts`) removes the group and
the advanced marker from a registry name. `isSecondCopyFor` says whether a
vampire is a second copy for a Methuselah. The rules apply in these places:

- **Contests:** the sweep, the contested pile, and its claimants compare
  printed names. Each card keeps its own name in the log.
- **Influence:** a second copy isn't offered `inf:out`. Transfers onto it stay
  legal, because page 36 lets you move them to any vampire in your uncontrolled
  region. It stays there in case the first copy burns, which page 17 suggests.
- **Gather and Tomb of Rameses III:** neither one offers to move a second copy
  to the ready region.
- **Control changes:** a stolen or borrowed vampire burns if its new controller
  has any printing of it.
- **Hand play:** an effect that returns a vampire from an ash heap to the ready
  region skips a second copy.
- **Bots:** an option to add a transfer to a second copy says so
  (`secondCopy`), and a bot scores it as a waste. Only the deciding seat sees
  the option.

**The merge isn't blocked.** Page 37 moves the other version from your
uncontrolled region onto the one in play. That version stays uncontrolled, and
transfers onto it stay legal. H8 builds the merge as its own option.

**A reading to confirm.** A vampire that you're contesting is out of play, face
down. The engine still bars you from influencing out another copy, because the
new copy would contest your own card.

**The vampires.** All six are data, with no new engine code. The gate admits the
33 free vampires that §0.2 lists, and no others. The registry calls David
Morgan "David Morgan, The Scourge (G3)".

**A difference from the plan.** Caitiff group 3 opens in H3, not in H1. It has
no vampire to admit before Eddie Gaines, and
`tests/cards/pool-widening.test.ts` requires each open group to admit one.

Evan Klein now has two printings in the pool (G3 and G6), as Theo Bell does.
They contest.

**Tests:** `tests/engine/unique-vampires.test.ts` and
`tests/cards/anarchs-data-wave.test.ts`.

### 8.2 Wave H2: becoming Anarch, and dormant titles (December 24, 2026)

**One helper for a sect change.** `EngineOps.changeSect` emits
`MinionSectChanged`, which does nothing if the sect is already that one. Go
Anarch, Galaric's Legacy, the Become Anarch action, and Trophy: Chosen call it,
and H8's merge will. The first change records the printed sect
(`MinionState.printedSect`), so a vampire that burns goes to the ash heap with
the sect on its card, and the table can show that the sect changed.

**Titles that don't fit the sect.** "If a vampire with a title changes clans or
sects to a clan or sect inappropriate for their title, they lose the benefit of
the title until their clan or sect changes appropriately. If they receive a new
title, or if their title is contested, they immediately yield the old title"
(p. 39). So the title is suspended, not lost. It's called dormant, and a vampire
with a dormant title "counts as untitled" [ANK 20190211].

`src/engine/titles.ts` holds the rule. `titleFitsSect` has the table (pp. 39
and 40), and `effectiveTitle` returns the title that the vampire has the benefit
of. The stored `title` doesn't change.

| Titles | Sect |
| --- | --- |
| Primogen, prince, justicar, Inner Circle | Camarilla |
| Bishop, archbishop, priscus, cardinal, regent | Sabbat |
| Baron | Anarch |
| Magaji, kholo | Laibon |
| `votes1`, `votes2` (a printed number of votes) | Any [LSJ 20010714] |

What each reader asks:

- **The benefit** (`effectiveTitle`): votes, ballots, city claims and contests,
  title requirements, "titled" and "non-titled" in card text, blocks that a
  title bars, auras, the extra capacity from a Praxis Seizure
  [TOM 19960210], and bots.
- **The stored title:** the reducers, the return from an ash heap, and the
  badge on the table, which adds "(dormant)".
- **Receiving a title:** "A vampire must belong to the appropriate sect to
  receive a title" (p. 39), so the Justicar cards offer only Camarilla vampires.

A dormant title claims nothing. When another vampire claims it, the dormant one
is yielded for good, with no contest. A vampire whose sect changes in the middle
of a contest yields its claim. Gratiano keeps his 1 ballot, because the ballot
is his card's and not the title's [LSJ 20040519].

**The Become Anarch action** (p. 24). The option is `anarch:<minion>`.

- **Who:** any ready vampire that is unlocked, untitled, and not Anarch. A
  dormant title counts as untitled.
- **Terms:** undirected, at +1 stealth.
- **Cost:** 2 blood, or 1 if you control another ready Anarch. The cost is set
  when the action is announced (p. 25) and paid only if it succeeds (p. 27).
  The option isn't offered to a vampire that can't pay it (p. 9).
- **Result:** the vampire becomes Anarch. It stays locked, and no card enters
  play.

The page doesn't limit the action to once each turn. A vampire that succeeds is
Anarch, so it can't take the action again.

**Bots.** The option carries `sectGain`: the cards in hand and in play that need
an Anarch, less the cards that need the sect that the vampire leaves. A sect that
another ready minion already has counts for neither. Bots take the action only
when the number is above 0. In 30 simulated games with one Anarchs deck (its
built cards) and four other preconstructed decks, bots took it 13 times, in 13
games. In 30 games with the other preconstructed decks, they never took it.

**An action directed at several Methuselahs.** Border Skirmish is one action
directed at each other Methuselah, so each of them may block, clockwise (p. 25).
`ActionFrame.targetSeats` lists them and `target` is null. `actionTargets` in
`derived.ts` returns them for any action. The block order, "directed at you", the
conditions about the target's vampires, and the table's bars use it. A new reader
of `af.target` must decide which of the two it needs.

**The cards.** All six are specs.

- **Skullduggery:** [obf]'s maneuver uses the existing `actorCombatRider`.
- **Smash and Grab:** [ani] can't target your own ally or retainer (§5,
  question 10). [pot] reaches your predator and prey only.
- **The Mole:** [dom] locks the vampire as part of the effect
  (`failAction.lockSelf`). If something locks it first, the action doesn't fail.

**Behavior that changed on built cards.** Every built card that reads a title
follows the rule above. Tremere Justicar no longer offers a Sabbat Tremere, and
Zane's title needs the right sect.

**Readings to confirm.**

- "Another ready Anarch" counts any ready minion of the Anarch sect, so an
  Anarch ally lowers the cost.
- A vampire that became Anarch and then moves to the uncontrolled region keeps
  the new sect.

**Tests:** `tests/cards/becoming-anarch.test.ts`,
`tests/engine/become-anarch.test.ts`, `tests/engine/dormant-titles.test.ts`, and
`tests/ui/sect-badges.test.ts`. The six cards are in the fuzz decks, whose random
games almost never play them. So a script outside the repo also played 60 random
games with the bundle's decks and extra copies of the six cards: it played every
card, and no invariant broke. A Bundle H table belongs in
`tests/engine/fuzz-decks.ts` when the decks are whole.

### 8.3 Wave H3: rushes and one-line crypt rules (December 24, 2026)

**The opening.** Caitiff group 3 admits Eddie Gaines and no other vampire. Hanna
Redmonds, Lisa Noble, both cards of Maldavis, Nedal, and Sandra White print
abilities that aren't built, so they stay out.

**Costs in the Edge.** `rush.cost.edge` prices an action in the Edge.

- The action is offered only while its Methuselah holds the Edge.
- The Edge burns when the action succeeds [LSJ 20030519]. A blocked action keeps
  it.
- If the Edge is gone before resolution, the action succeeds with no effect, so
  no combat starts [ANK 20220218]. `ActionFrame.costUnpaid` records it.

**Silenced retainers.** `silencesOpposingRetainers` is Stanislava's clause.
`syncSilencedRetainers` works out from the combat frames which retainers are
silenced, and makes the entries match. For each one, it moves `statics`, `aura`,
and `auras` into `PermanentInPlay.silenced`, and puts them back afterward.

- **When it runs:** as combat begins, at each step of a combat, and when a combat
  frame leaves the stack. So the abilities come back however combat ends, and a
  retainer that changes minion in the middle is right too.
- **A burned retainer, or one whose minion leaves play,** takes its record with
  it, because the record is on the entry. Nothing else lists silenced retainers.
- **Hooks:** every loop that calls a card's hooks uses `activeEntries()`, which
  leaves out silenced entries. A search for a card by its ID uses
  `allEntries()`.
- **What stays:** the retainer keeps its life, and can still be struck.
- **The table** shows a "no abilities" badge on the retainer.

**The other cards.**

- **Faruq:** `rush.riders.strength` gives the actor strength in that combat only.
- **Iliana:** `noContracts` removes her from the targets of the two cards that
  are contracts. It also counts in torpor [LSJ 20011022].
- **Ruth McGinley:** `firstStrikeWithGun` asks the strike that she makes.
- **Eddie Gaines:** `huntSkipsNextUnlock` sets `skipNextUnlock`, so another card
  can still unlock him.

**Bots** burn the Edge for a rush only when the strike can empty the target, and
the target can't empty the actor.

**Tests:** `tests/cards/anarchs-rushes.test.ts`, and the badge in
`tests/ui/sect-badges.test.ts`.

### 8.4 Wave H4: looks, draws, and the unlock phase (December 24, 2026)

**The unlock phase.** Ramona, Gerard Rafin, and Kurt Densch each have an ability
in their controller's unlock phase, once each phase. "Ready" is asked only where
it's printed: for Gerard, and for the Gangrel that Ramona takes blood from.
Ramona and Kurt work in torpor [LSJ 20011022].

- **Ramona** (`unlockBloodFrom`) isn't offered blood that she can't hold.
- **Kurt** (`unlockTopToBottom`) can look with no blood, because only the move
  costs any. The move isn't offered when the library has one card, because the
  card is already at the bottom.

**Hidden cards.** Each look emits `CardsRevealed` to one seat.

- **Gerard** (`unlockPeekPreyHand`): the seeded generator chooses the card. After
  that, his controller sees it face up in the prey's hand, as with Fortune
  Teller. The prey sees that a card was looked at, and not which one.
- **Kurt:** every library stays face down in every view, his controller's
  included. Only the question's `card` field names the card, and only the
  deciding seat gets the question. The option IDs (`bury` and `keep`), the
  labels, the parameters, the frame, and both logs name nothing.

**Beckett** uses a new arm of `grantedAction`, `drawThenDiscard`. A granted
action is offered once each turn, even if he unlocks. It isn't offered with an
empty library.

**Ira Rivers: a difference from the plan.** The plan was to ask after the
replacement, as for Duality. But Duality prints "after you replace", and Ira
prints "when Ira plays". So `replaceBonusDraw.onPlay` asks once the as-played
window closes, canceled or not (`docs/replacement-timing-design.md`):

- If the replacement is drawn then, it comes first [LSJ 20050224-4].
- Read the Winds isn't replaced until after the action. The question still comes
  when its window closes, and doesn't come again with the late replacement.
- A mode that doesn't require Auspex doesn't count.

**Bots.**

- **Ramona:** only from a Gangrel that has at least 2 more blood than she has.
- **Beckett:** worth less than playing a card, and not with 6 or fewer cards in
  the library.
- **Kurt:** moves a minion card that none of the seat's minions could play, and
  only with more than 2 blood. The option carries that answer as `dead`, for the
  seat that saw the card.

**Reading to confirm.** Ira's question comes when the card's as-played window
closes, even when its replacement comes later.

**Tests:** `tests/cards/anarchs-looks.test.ts` and
`tests/ai/information-boundary.test.ts`.

### 8.5 Wave H5: referendums (December 24, 2026)

**Sundown** has the static `ownBloodVote`. The vote is a source of his own,
`ownblood:<minion>`, with the option ID `vote:ownblood:<minion>:for|against`.

- He uses it once each referendum [ANK 20220705], locked or not. He has to be
  ready and have the blood.
- The vote is his, so it goes the same way as his other votes (p. 28), and
  every bar and toll on them applies. An abstention doesn't give the vote back
  to buy again.

**Ilyana** uses `ownBloodHuntControllerVotes`, and `interceptForBlood`, a new
clause for a crypt card. It's offered while she attempts to block and needs the
intercept (p. 26), once each action.

**Michael** has `lockToChangeVotes` and `combatBeginsDraw`.

- One option names each Camarilla vampire whose votes can change, your own
  included (§5, question 8). If both ways would change something, a second
  question asks which way.
- `votesMayTurn` is the one check for whether a vampire's votes can go a given
  way. The offer and `changeVotes` both ask it.
- The draw is asked as combat begins, once each combat, and not with an empty
  library.

**The impulse after an ability that asks a question.** Using an effect gives the
impulse back to the acting Methuselah (p. 8). The engine gave it back only when
the ability left nothing on the stack, so an ability that raised a choice kept
the cycle where it was. `useAbility` now looks under the choice. This applies to
every ability in a cycle window that asks a question, not only to Michael's.

**Free States Rant** is `refAllocateBloodBurn`, with Eat the Rich's
`referendumRiders`. `bloodPointTerms` asks one question at a time:

1. `terms:burns:<vampire>`: which ready vampire gets points.
2. `terms:points:<n>`: how many, from 1 to 3. If only one number is possible,
   this isn't asked.

The questions repeat until no points are left. A vampire is asked about once.
Each offer leaves room for the points that remain, so no answer is a dead end.
The card isn't offered when the ready vampires can't take every point
[LSJ 20010810]. A vampire with less blood than its points is a legal choice and
burns what it has (§5, question 9).

**Bots.**

- They never burn a vampire's last blood for one vote. This also covers the
  votes that Mob Rule and Rant! sell.
- Ilyana's intercept is used only when it reaches the action, and not with her
  last blood.
- Michael turns a rival's votes only when they go the wrong way or aren't cast.
- Free States Rant's points go to rival vampires that have blood to lose. The
  bot's own vampires come last. It votes on the allocation by the same worth.

**Tests:** `tests/cards/anarchs-referendums.test.ts`.

### 8.6 Wave H6: combat (December 24, 2026)

**Frenzy** is the overlay `frenzyMaster`. Any Methuselah can play it out of turn,
before range in any round, on either combatant that's a ready vampire.

- `CombatFrame.roundFrenzies` holds one entry for each copy: the side of the
  chosen vampire, and who played the card. The next round clears it.
- `pressBarred` and the new `equipmentUseBarred` read the entries. Everything
  that asks "can this minion use equipment?" now calls `equipmentUseBarred`.
- **The press.** `standProvidedPresses` counts each entry and each Trap with a
  counter as one press. The first stands before anyone is asked. The rest wait in
  `trapPressesQueued`, and one takes its place each time that a press to end
  cancels the one that stands [ANK 20200525-1]. `cf.traps` and its cards work as
  before.
- The bar covers everything that equipment gives its bearer, a maneuver or press
  counted as combat began included (§8.7).

**Xaviar** uses `preventByStrikeSource`, as Kevlar Vest does, for his 1
prevention. `strengthForBlood` is the new clause for his strength. It has its own
key in `usedThisCombat`, so one ability doesn't use up the other.

**Ecstatic Agony** puts two statics on its entry.

- `strengthFromLastRound`: `combatStrength` adds `damageTakenLastRound`, which
  the round change copies from `damageTakenThisRound`. Prevented damage isn't in
  that count. The bonus is added after an effect that sets strength, as the other
  one-round bonuses are. Two copies each add it.
- `continuePressIfDamaged` (superior): `damagedPresses` finds the presses, for
  the offer and for the use.

**Improvised Tactics** has three effects that last for the combat.

- `pressStepDraw`: the card is drawn as the press step begins, before the first
  press is asked for, so it can be that press. The discard down comes next.
- `longRangeStrike`: a `ranged` granted strike that isn't spent. It's offered
  only at long range, for each strike, additional strikes included. It carries
  the Discipline, so Increased Strength adds to it [LSJ 20030611].
- `maneuverForBlood`: the option `maneuver:blood`, beside `maneuver:credit`. Every
  bar on maneuver credits applies to it.

**Bots.**

- **Frenzy:** only on the minion that the bot's own minion is fighting, only when
  the bot isn't losing, and only to disarm it or to get a second round that
  finishes it.
- **Xaviar:** burns the blood when his hands don't already finish the fight and
  he keeps more than 1 blood.
- **Improvised Tactics:** takes the 2R strike at long range, and never burns the
  last blood for a maneuver.

**Readings to confirm.**

- Tranquility Shield, played later in the same round, cancels Frenzy's press as
  well as its bars, because the press is an effect of a card used on that vampire.
- The Improvised Tactics draw comes before the first press, not after the presses.

**Tests:** `tests/cards/anarchs-combat.test.ts`.

### 8.7 "Cannot use equipment", and wave H7 (December 24, 2026)

**The rule.** "The minion cannot use the discipline nor the maneuver provided if
some effect prevents him to use the equipment" [RTR 20010710]. So a bar takes
away everything that equipment gives its bearer, for as long as the bar lasts.
What was used before the bar stays used [TOM 19960326], and what comes from
anything else stays. The cards that set a bar are Frenzy, for one round, and Form
of the Bat, Drawing Out the Beast, and Terror Frenzy, for the combat.
`equipmentUseBarred` is still the one question.

- **Credits.** The pools count every maneuver and press, as before.
  `CombatFrame.equipmentCredits` says how many of the unspent ones came from
  equipment. `usableCredits` leaves those out while the bar lasts, and
  `spendCredit` spends the equipment's first when there's no bar, because it's
  the one that a later bar would take away.
- **Statics.** `syncBarredEquipment` works out from the combat frames which
  equipment can't be used, as `syncSilencedRetainers` does. It moves
  `EQUIPMENT_USE_STATICS` (granted Disciplines, strength, the cost of cards, and
  the mandatory press) from `statics` to `PermanentInPlay.withheld`, and puts them
  back afterward. The rest of the entry stays, so Eye of Hazimel still can't be
  stolen, and still burns its bearer when it burns.
- **Abilities.** `addEquipmentAbilities` and Treasured Samadji's strike now ask
  the same question that weapons, Kevlar Vest, and Bundi asked already. Living
  Manse isn't equipment while it's in play, so it's still offered.
- **Talbot's Chainsaw.** Its mandatory press isn't owed by a barred bearer. A
  ruling lists that press among the presses that a minion "uses"
  [ANK 20200525-1], and a benefit that isn't optional is still one that the
  equipment provides [LSJ 19980722] [RTR 20010710].
- **A strike that's already committed to the weapon** (Sniper Rifle set the
  range, and then Frenzy came) is no strike, by the ruling that Immortal Grapple
  already uses [TOM 19951217]. The range stays set.
- **When a combat frame leaves the stack,** call `syncCombatEntries`.
  `cancelCombat` didn't, which also left a retainer silenced (§7, row 18).

**Readings to confirm.**

- Learjet's draw and Shilmulo Tarot's draw still work, because the cards say
  "you", the Methuselah, and the bar is on the minion.
- Martinelli's Ring still keeps its cards off the bearer. It's a limit on other
  cards, and nobody uses it.

`tests/cards/equipment-bar.test.ts` sorts every static that built equipment has
into withheld, credit, or kept, so a new one has to be placed.

**Tests:** `tests/cards/equipment-bar.test.ts`.

**Wave H7: a canceled action.** The Kiss of Ra uses `cancelAction`, and Change of
Target, Mirror Walk, and Red Herring keep `endAction`. The rulings set the two
apart: an action that ends early "has reached resolution" [LSJ 20070709], and one
that The Kiss of Ra stops "has not reached resolution, it is effectively canceled"
[ANK 20211015].

| | `endAction` | `cancelAction` |
| --- | --- | --- |
| Resolution | resolves as unsuccessful (`ActionResolved`) | none (`ActionCanceled`) |
| Damage after resolution | applied | dropped |
| After-resolution window | opens | doesn't open |
| Cards that react to an action performed | told | told [ANK 20210124] |
| The block attempt's window | opens again (§7, row 20) | closes at once |
| Penalties "before action resolution" | due | not due [LSJ 19990421] |
| A combat queued by Hedonism | happens (§7, row 21) | doesn't happen [LSJ 20090826] |
| The same action again this turn | no | yes, unless a block succeeded earlier |

"The same action again" covers the card's name, the bleed, the political action,
the hunt that steals blood, and the use of an action that a card in play grants
(`ActionFrame.entryUse`). An action that was blocked and then continued counts
[LSJ 20090220] (`ActionFrame.wasBlocked`). That answers §5, question 6, for this
card: the ruling is more specific than page 20.

**A canceled action was still performed** (owner, December 24, 2026): "the action
was still taken" [ANK 20210124]. Two hooks keep the difference:

- **`onActionPerformed`** fires whatever the result, canceled actions included.
  Only Forward Momentum uses it: "after a vampire … bleeds" and "after a vampire
  … performs an action". A canceled bleed isn't successful, so it burns 1
  counter. There's no after-resolution window, so the unlock comes as a question
  once the action is over.
- **`onActionResolved`** fires only when the action resolves. Its users print
  "successful" (Perfectionist, Aaradhya, Keegan, Aline Gädeke, "Mother" Anja
  Giovanni, Sakura, and Herbert Westin) or "resolved" and "resolution" (Dabbler
  and Věnceslava).

Enrage, "after resolving this vampire's action", stays in play too.

**Uncontrollable Rage** is `handStrikesThisAction`. The bonus is on the action
frame, and `strikeDamageOf` reads it from there. The plan was a field on
`actorCombatRider`, which reaches only the block's combat, and the card says
"until the end of the action".

**Force of Will** uses `byLockedMinion` on an action card, which asks
`canActLocked`. A vampire who is locked already doesn't lock again, so there's no
`MinionLocked`. `selfDamageAfterAction.evenIfBlocked` queues the damage at the
announcement. The rest waits for a success, as before.

**The window before the damage.** Cards such as Freak Drive "can be played before
or after the damage is taken" [LSJ 20010715]. `damageThenWindow` opens the
after-resolution window before the damage too, when somebody could play in it.
[PIB 20150915] says the same of every such card, so Daring the Dawn and the other
`selfDamageAfterAction` cards changed with it. An action that `endAction` ended
keeps its old order.

**Bots.**

- **Force of Will:** to take the prey's last pool, or for a bleed of 4 or more
  that doesn't burn the vampire. Never for less, because either version sends the
  vampire to torpor.
- **The Kiss of Ra:** only when the block would succeed. The view now says so, in
  `action.attempt`. The superior is worth more against a bigger blocker, and the
  basic is for a fight that the vampire would lose.
- **Uncontrollable Rage:** only for an action that enters combat, which the view
  gives as `action.entersCombat`. It's played before anyone can block, so a bleed
  might never use it.

**Readings to confirm.**

- Force of Will's damage isn't printed as "environmental", and Daring the Dawn's
  is. Both land as damage with no source minion (§5, question 13).

**Tests:** `tests/cards/anarchs-actions.test.ts`. The fuzz check that a lock comes
right before each announcement now asks, for a card in `BY_LOCKED_VAMPIRE`, that
the vampire was locked already.

### 8.8 Wave H8: other Methuselahs' minions, and the merge (December 24, 2026)

**Gengis** is `vulnerableTo` with the outcome `borrowBearer`. The action is directed
at Gengis, so whatever keeps other Methuselahs' actions off a vampire applies. It
unlocks him, and his controller changes until the end of the turn, as with any
loan. `bearerCannotBlock` keeps him, and only him, from blocking. He can be taken
while he's unlocked, and while he's in torpor, where he stays.

**Lord Ashton** is `masterSearchGrant`. Any other Gangrel has the action on its own
Methuselah's turn. It isn't directed. The search is hidden, in these ways:

- The option, its ID, and its label are the same whatever the library holds. It's
  offered even when the library is empty.
- The choice is always raised, with "Find nothing" in it, for the searcher only.
  So the table sees that a search happened, and not what it found.
- The library is shuffled either way. A miss logs the shuffle and nothing else.
- The master that's found is moved, not played, and it's public once it lands.
- A master whose limit the Gangrel fails ("Cannot be put on a vampire with superior
  Animalism") isn't a choice.
- Bots count the cards of their own deck list that they haven't seen, as a player
  can. The view gives them nothing else.

`tests/ai/information-boundary.test.ts` compares a hit with a miss in the options,
the views, and the network events.

**The merge** (p. 37) is a rule for any pair, not a card. The parts:

- `mergePartner` (`derived.ts`) is the one question "can these two merge?", and
  `mergeResult` is what the vampire becomes. The option `inf:merge:<id>`, the
  event, the bots, and the table all read those two.
- `MinionState.merged` holds both cards as printed, `{ base, advanced }`. The plan
  had one field for the other card, but both are needed to make two cards again.
- Each card's text is an entry in `attached` under that card's own ID.
  `isOwnCard` says whether an entry is the minion itself. Never compare a card's
  ID with the minion's: a merged vampire has a second card.
- `CardSpec.merged` is the `[MERGED]` line. An advanced vampire that's built
  declares it, even if it's empty, and that's how the rule knows that its merge
  is built. An advanced vampire played by hand declares it too, if its line can
  be played, and is a plain one otherwise (`docs/hand-play-merge-design.md`).

| Question | As built |
| --- | --- |
| Who | A vampire that you control, ready or in torpor, borrowed or stolen included, and the other version in your uncontrolled region. Not a vampire in a contest, two cards of the same version, or a vampire that's merged already. The base can be of any group [ANK 20220805-2]. |
| Price | 4 transfers and 1 pool. The last pool can pay it, and that ousts you (p. 9). |
| Bars | It isn't influencing a vampire out, so cards about that don't apply [LSJ 20030527]. |
| Stays | The ID, blood, lock, counters, cards, and effects of the vampire in play. |
| Burns | The counters and cards on the card that joins. |
| Entering play | No [LSJ 20030519-2]. |
| Capacity, clan, Disciplines | The advanced card's, with the levels gained in play on top. Blood above the capacity drains. |
| Text | Both cards'. |
| Sect | The `[MERGED]` line's. If it has none, the advanced card's when that card joins, even if the base had changed sects [ANK 20180524]. An advanced card in play keeps its sect. |
| Title | The `[MERGED]` line's. If it has none, the advanced card's printed one. If that has none either, the base card's printed one still applies (owner, December 24, 2026; `docs/hand-play-merge-design.md` §7), unless the vampire already has another title. A title gained in play stays, unless the merge brings one, which replaces it (p. 39). A title in a contest is yielded then. A merge doesn't give back a printed title that was lost in play (p. 18, p. 39). |
| Burned | Two cards again, each in its owner's ash heap. Each can come back alone, as printed. |
| Removed from the game | Both cards. |
| Contested | One card. It contests other copies (p. 37), comes back whole, and yields both cards. |
| Stolen or borrowed | It moves whole, and goes back whole. A thief who has a copy burns both cards of the stolen one (p. 17). |
| Uncontrolled region | One card, face down to other seats, which comes out merged. |

**Sect, then title.** A vampire that's already Anarch doesn't change sects, so it
keeps Go Anarch. The old title's card stays on the vampire but gives nothing.
Another Baron of Los Angeles contests the title (p. 18), which is how defect 9
matters here, so the unlock phase now gives the winner the city too.

**The network.** `VampireMerged` is public: both cards are face up. Its IDs are
declared in `wire.ts`, so other seats get stand-ins for both, on a host that has
just started again too. A face-down vampire is built from its public fields, so it
doesn't say that it's merged. Before the merge, no other seat learns that the two
could merge.

**The table.** The option is on both cards. The uncontrolled card says "merges: 4
transfers + 1 pool", or "already in play" for a second copy of the same version.
The transfer plan warns that counters on that card burn. A merged vampire has a
badge, and its base card is under it to read. The rules page and the phase tip
explain the rule.

**Bots** merge when the vampire gains capacity or a title. They wait when the
transfers would finish another vampire, or when they have fewer than two ready
vampires and one to build. They don't go down to the pool that they keep. In 20
games with the three decks, they took all 5 merges that they were offered. They
borrow Gengis from their prey while he's unlocked, and search with Lord Ashton
only when their deck still has a master to find. Both compete with a bleed, so
they're rare (§7, row 28).

**Behavior changed on built cards.**

- A vampire back from the ash heap has its printed Disciplines, without the levels
  it gained in play (§7, row 23). A merged vampire's two cards need it.
- The winner of a title contest in the unlock phase keeps the city (§7, row 9).
- Bots don't swap the card on Storage Annex (§7, row 12). With three more decks in
  the pool, a game in `tests/ai/bot-reasons.test.ts` was dealt the card and never
  ended.

**Readings to confirm.**

- **A merged vampire that's moved to the crypt stays one card.** Page 37 says
  "even if sent to the uncontrolled region somehow, until the vampire is burned",
  and nothing about the crypt.
- **If the two cards have different owners,** a merged vampire sent to the
  uncontrolled region goes to the owner of the card that was in play.
- **Discipline levels gained in play stay** on top of the advanced card's. Page 37
  says that "any effects in play that targeted the vampire now target the merged
  version", and a Discipline master is one.
- **An advanced vampire played by hand can merge** (confirmed and built December
  24, 2026; `docs/hand-play-merge-design.md`). This replaces the earlier answer
  (`docs/hand-play-design.md` §9.5, question 6), which rested on a rulebook with
  no merge rule.

**Tests:** `tests/cards/anarchs-other-minions.test.ts`,
`tests/engine/merge.test.ts` (the rule), `tests/cards/anarchs-merge.test.ts`
(Jeremy and the bots), and `tests/ui/merge.test.ts` (the table). The fuzz games
check at every decision that no crypt card is lost or in two places, and
`tests/engine/fuzz-decks.ts` has a table with the three decks, whose seeds each
play a merge.
