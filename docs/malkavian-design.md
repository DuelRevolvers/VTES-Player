# Bundle F — Malkavian and Malkavian antitribu

Status: **FOR OWNER REVIEW** (2026-12-13, written at 0.13.14). No code yet.
§5 holds the questions. Nothing here opens a clan until the owner answers
§5 question 1.

## 0. The decks and what is left

Bundle F is five legacy precons (`docs/precon-bundles-plan.md` §2). The
data-card waves D1 and D2 (`docs/data-cards-plan.md` §6) already built
Dementation, Eyes of Chaos and Confusion, so **62 distinct cards are
left**: 31 vampires and 31 library cards.

| # | Deck | Set | Now | Copies left |
| --- | --- | --- | ---: | ---: |
| K | Starter Kit Malkavian antitribu | Third Edition | 75% | 12 |
| T | Malkavian antitribu | Third Edition | 67% | 29 |
| F | Malkavian | First Blood | 65% | 19 |
| B | Malkavian antitribu | Black Hand | 56% | 39 |
| P | Malkavian | Keepers of Tradition | 56% | 39 |

"Now" counts crypt and library copies together, so it is a little off the
library-only figures in `docs/card-status-by-set.md`.

Re-derive with the scan in `precon-bundles-plan.md` §5, filtered to these
five decks. Card text is from `data/vtes-raw.json`.

### 0.1 Why the bundle has to start with the opening

**Only one vampire in the pool has Dementation:** Johannes Castelein
(Ventrue, G4). V5's Malkavians have Auspex, Dominate and Obfuscate. So a
Dementation card built before the opening is whole but playable by one
vampire. Three library cards go further and need a **Malkavian
antitribu** (Escaped Mental Patient, Enchanted Marionette, Malkavian
Game). With no Malkavian antitribu in the pool, those three are inert,
and the 2026-11-29 ruling keeps a new inert card out.

That is why `data-cards-plan.md` §4 says every later bundle **opens with
a data wave**: open the clan, admit the vampires that print no ability,
and build the vampires whose ability is already a built sentence.

### 0.2 The clan opening

Two entries in `config/crypt-groups.json`, one clan each (the 2026-11-08
"one clan at a time" ruling):

- **Malkavian antitribu groups 2–4.** Decks K, T and B use groups 2–4.
- **Malkavian groups 4–5.** Decks F and P use groups 4–5. Malkavian is
  already a pool clan through V5, so this entry only adds legacy
  vampires.

The builder's `widenedCrypt` gate admits only **whole** vampires, so the
opening admits exactly the ones that print no ability:

- **Malkavian antitribu (12):** Apache Jones, Artemis, Beauregard
  Krueller, Bloodfeud, Boy Toy, Claven, Dolphin Black, Jackie, Korah,
  Stavros, Uncle George, Yorik.
- **Malkavian (5):** Antoine the Lost, Arthur Denholm, Cassandra Langely,
  Florentina Lengauer, Morel.

**Crypt goes up by 17**, 12 of them in these decks. Every discipline they
carry (ani, aus, cel, dem, dom, for, obf, pre) is already in
`DISCIPLINES`. One vocabulary entry is needed: **`"Malkavian antitribu"`
in `CLANS`** (`src/engine/state.ts`), as Bundles B and C added theirs.

The other 47 vampires in those groups print an ability (counting
advanced Hannibal separately). The gate keeps them out until a wave
builds them. This bundle builds 23 of them: the 9 in wave F1 and the 14
in waves F2 to F10.

### 0.3 Inert checks (CLAUDE.md, "whole and still inert")

Checked against the tree at 0.13.13:

- **Harold Zettler:** "Giovanni get +1 bleed against you" can't fire,
  because no Giovanni is in the pool. His "+1 stealth" works, so he is
  live. Both clauses get built, as Hektor's were in Bundle C.
- **Aleister Crowley:** "Frenzy cards cannot be played on Aleister." The
  pool has frenzy cards (Deep Song, Drawing Out the Beast, Rötschreck,
  Terror Frenzy and others). Live.
- **Gem Ghastly:** "play cards requiring a Ventrue as if she were a
  Ventrue". The pool has Ventrue cards, and `playsAsClan` already exists
  (hand play, `hand-play-design.md` §9.7). Live.
- **The Call:** needs a younger vampire with Dementation in your
  uncontrolled region. Live once the opening admits the Dementation
  vampires; close to inert before it.
- **Blooding, Dominion, Circumspect Revelation, The Colonel, Roger
  Farnsworth:** these read Black Hand. The `blackHand` tag exists, and
  Mosfair and Selena carry it. Live.
- **Escaped Mental Patient, Enchanted Marionette, Malkavian Game:** need
  a Malkavian antitribu. **Live only after the opening.**
- **Game of Malkav:** needs a Malkavian. V5 has them. Live.

## 1. The cards by mechanic

Decks are shown as `deck×copies`, using the letters in §0. The "Needs"
column is the printed text in short. Each wave's own design section
quotes the full text and the rulings before it is built.

### Wave F1 — the opening and the data vampires (9 vampires, plus the 17 free)

**Built 0.13.15** (`tests/cards/malkavian-data-wave.test.ts`; record in
`pool-widening-design.md` §6).

Every ability below is a sentence the engine already has: a flat
statics spec (`flatCrypt`), a title, or the `blackHand` tag (Mosfair's
shape). This is a wave with no new engine code, so it may hold up to 10
cards (owner, 2026-12-03).

| Card | Clan | Decks | Needs |
| --- | --- | --- | --- |
| Kite (G2) | Malk. antitribu, bishop | B×1 | +1 intercept. |
| Persephone Tar-Anis (G4) | Malk. antitribu | T×2 K×1 | +1 bleed. |
| Rodolfo (G3) | Malk. antitribu, bishop | T×1 | +1 bleed. |
| The Colonel (G3) | Malk. antitribu | B×1 | Black Hand. |
| Roger Farnsworth (G3) | Malk. antitribu | B×1 | Black Hand. |
| Muriel Foucade (G2) | Malk. antitribu | — | +1 strength. |
| Quira, The Bitch Queen (G2) | Malk. antitribu | — | +1 bleed. |
| Bloody Mary (G5) | Malkavian, primogen | — | +1 bleed. |
| Lazarus James (G4) | Malkavian | — | +1 bleed. |

The last four aren't in these decks. They're built here because a data
wave builds every data vampire the opening reaches (`data-cards-plan.md`
§2), and they cost a line each.

### Wave F2 — bleed and stealth (8)

**Built: split into F2a (0.13.16) and F2b (0.13.17); see §6.** Expected to need no
new engine code. "Bleed any Methuselah" was built
for hand play (`hand-play-design.md` gap 3), and `poolGainOnBleedSuccess`
exists. If any card turns out to need a new sentence, the wave splits.

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Kindred Spirits | Action [dem] | B×5 T×5 K×3 P×6 F×8 | Ⓓ Bleed any Methuselah; gain 1 pool if successful. [DEM] +1 bleed. |
| Deny | Action modifier / combat [dem] | B×1 T×1 P×2 | [dem] combat: press. [DEM] action modifier: +1 stealth. |
| Into Thin Air | Action modifier [obf] | P×6 | Don't replace until your unlock phase. +1 stealth (+2 at OBF); once, burn 1 blood to give an ally or younger vampire −1 intercept. Not with Lost in Crowds on the same action. |
| Enchanted Marionette | Equipment | T×1 | Unique. Malkavian antitribu only. +1 bleed, and +1 stealth during bleeds. |
| Harold Zettler (G4) | Vampire | T×1 K×1 | +1 stealth. Giovanni get +1 bleed against you. |
| Aristotle de Laurent (G3) | Vampire | B×1 | +1 stealth. While ready, each Methuselah gets +1 hand size. |
| Bela (G5) | Vampire | F×1 | −1 stealth. Can't perform political actions. |
| Tryphosa (G4) | Vampire, prince | P×2 | While ready, any Malkavian's bleeds cost 1 more blood and get +1 stealth. |

### Wave F3 — the block attempt: failed, taxed, or ending the action (4)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Voice of Madness | Reaction [dem] | T×1 P×2 | After blocking an ally or younger vampire, before block resolution: lock and end the action. [DEM] the actor also burns 1 blood or life. |
| Shattered Mirror | Reaction [dem] | P×2 | The same trigger against a bleed at you: put it on the actor (−1 bleed), lock and end the action ([DEM] don't lock). The bearer may burn it as an action that costs 1 blood. |
| Circumspect Revelation | Action modifier | B×1 | Black Hand. When a Sabbat vampire attempts to block, the attempt fails and it can't try again this action. |
| Dominion | Master | B×2 | On a Black Hand vampire: blocking it costs 1 blood. One per vampire. |

### Wave F4 — intercept and unlocking to block (4)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Babble | Reaction [dem] | B×1 | [dem] give another ready minion +1 intercept. [DEM] not by a blocking minion: lock to unlock another ready minion. |
| Random Patterns | Reaction / action modifier [aus][dem] | B×1 | Reaction: +1 intercept. Action modifier (superior): a minion attempting to block gets −1 intercept. |
| General Perfidio Díos (G3) | Vampire, bishop | B×1 T×1 | May burn 1 blood to unlock and attempt to block an action directed at a location you control. |
| Communal Haven: Temple | Master (location) | B×1 | Your Sabbat vampires get +1 intercept blocking actions aimed at your Sabbat vampires. One per Methuselah. |

### Wave F5 — torpor (3)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Coma | Combat [dem] | B×3 F×1 | Strike: send the opposing vampire to torpor. [DEM] and it doesn't unlock as normal next unlock phase. |
| Sleep of Reason | Action [dem] | P×2 | Ⓓ Send a younger vampire with 0 or 1 blood to torpor. [DEM] any age. |
| Cardinal Sin: Insubordination | Reaction | B×1 | A titled Sabbat vampire, after combat with a ready non-titled Sabbat vampire: that vampire goes to torpor. Usable while locked. |

### Wave F6 — moving blood and minions (6)

**Built 0.13.24. See §11.**

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Hannibal (G2) | Vampire, cardinal | B×1 | Ⓓ steal up to 2 blood from a Sabbat vampire. |
| Apolonia Czarnecki (G5) | Vampire | F×1 | Ⓓ steal 1 blood from a younger vampire. |
| Virgil (G2) | Vampire, bishop | B×1 | Ⓓ steal a retainer. +1 stealth action: steal all the life from a retainer on him. |
| The Call | Action [aus][dem] | T×1 | +1 stealth. Add 2 (3) blood to a younger Dementation vampire in your uncontrolled region. |
| Blooding | Action | B×2 | +1 stealth, a Sabbat vampire. Put it on the actor, add 1 blood; the actor is Black Hand. One per vampire. |
| Memory's Fading Glimpse | Action [obf] | B×1 | Ⓓ Move a minion from your prey's uncontrolled region to the bottom of their crypt; its blood goes to their pool ([OBF] 1 of it to the actor). |

### Wave F7 — cards that tick (5)

**Split: F7a (four cards) built 0.13.19; F7b (Learjet) built 0.13.20.
See §7.**

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| The Haunting | Action [dem] | B×3 | Ⓓ Put it on a minion: it burns 1 blood or life each unlock phase. Any minion may burn it as an action. One per minion. [DEM] +1 stealth. |
| Cooler | Equipment | P×3 | 4 blood counters. Each unlock phase, if the bearer is ready, move 1 to it. Burned when empty. |
| Palatial Estate | Equipment (location) | T×1 K×1 | Unique. Not equipment while in play. The bearer gains 1 blood each master phase. |
| Catacombs | Equipment (location) | T×1 | Unique. Not equipment while in play. Rescuing from torpor: +1 stealth, 1 less blood. |
| Learjet | Equipment (vehicle) | P×2 | When you replace a card this minion played as the actor, you may draw 1 more (discard afterward). One vehicle per minion. |

Palatial Estate and Catacombs share Pier 13's "location that is
equipment in hand" shape, which Bundle C's wave 138 builds. If that is
merged by then, they reuse it.

### Wave F8 — locations, masters and votes (5)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| High Museum of Art, Atlanta | Master (unique location) | P×1 | Gain 4 pool on gaining control; burn 4 on losing it (including burned or contested). Any vampire may steal it as a Ⓓ action. |
| Bleeding the Vine | Master | P×1 | Unique. Lock it or burn 1 pool each unlock phase. Lock to cancel another Methuselah's non-out-of-turn master as played; no cost is paid, and they get another master phase action. |
| Vox Senis | Master | T×1 | Unique. In play: each Methuselah gets +1 vote in each referendum. Or play it out of turn from hand for 3 votes. |
| Osric Vladislav (G5) | Vampire | F×1 | May burn a location you control for +1 stealth on the current action. |
| Lutz von Hohenzollern (G4) | Vampire, Inner Circle | P×2 | +2 bleed. While ready, your prey burns 1 pool after a political action's referendum passes. |

### Wave F9 — combat (4), after Bundle C wave 137 is merged

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Mind Tricks | Action modifier [dem] | T×2 K×2 F×3 | +1 stealth. [DEM] if blocked, 1 optional maneuver or press in the resulting combat. |
| Blessing of Chaos | Action [dem] | T×1 | +1 stealth. On this vampire: opposing vampires can't play dem/chi/dom/pre cards in combat with it, and while it blocks the actor can't play action modifiers needing them. [DEM] no actions needing them may target it. |
| Escaped Mental Patient | Ally | B×2 T×1 K×1 | Mortal, 1 life. Hand strike +1 aggravated, then burned at end of combat once it resolved. Ⓓ enter combat with a minion. |
| White Lily (G4) | Vampire | T×1 | Black Hand. Once each combat, before range, equip a weapon from hand (requirements and cost apply). |

**This wave depended on Bundle C.** Wave 137 is merged (0.13.18). It
built Alacrity's rider as `actorCombatRider.maneuverFirstRound`: a
maneuver for the FIRST ROUND only. Mind Tricks prints "1 optional
maneuver **or** press during the resulting combat": one credit, either
kind, for the whole combat. The when-blocked rider path is there (it
predates 137: Form of the Bat's `actorCombatRider`), but a single credit
spendable as a maneuver or a press is still new, and F9's design section
must add it. The owner approved building it without a separate review
(§5.2).

### Wave F10 — the odd ones out (3)

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Gem Ghastly (G5) | Vampire, primogen | F×1 | She and you play Ventrue-requiring cards as if she were Ventrue. `playsAsClan` exists. |
| Aleister Crowley (G5) | Vampire | P×2 | Frenzy cards can't be played on him. |
| Imogen (G2) | Vampire, archbishop | B×1 | +1 stealth Ⓓ: swap a random card in your prey's or predator's hand for a library card from their ash heap. |

### Wave F11 — secret choices and changing seats (3): new kernel work

| Card | Type | Decks | Needs |
| --- | --- | --- | --- |
| Malkavian Game | Master | B×2 T×1 | Rock-paper-scissors with another Methuselah; the winner steals 2 pool. Each tie replays for 1 more. |
| Game of Malkav | Master | F×1 | Every other Methuselah secretly picks 1–5, you pick 1–6, revealed at once. Each gains what they picked, unless another picked exactly 1 less, in which case they burn it. |
| Dramatic Upheaval | Political action | B×1 | Choose another Methuselah. If it passes, you switch places with them. |

The engine has neither piece:

- **A secret, simultaneous choice.** The engine asks one seat at a time.
  A secret choice can still be sequential if each answer is hidden from
  the other seats' `playerView` until all are in. That is a new
  hidden-information rule in `redactFor` and `wire.ts`, and the AI needs
  a policy for it.
- **Swapping two seats.** Predator and prey come from seat order, so a
  swap changes who bleeds whom for the rest of the game. Nothing moves
  seats today.

Both are kernel changes, so they get their own design section for owner
review before code (§5 question 3).

### Not in a wave

The 12 vampires that print no ability enter with the opening (§0.2).

## 2. Order

Smallest deck first, then the cards in the most decks.

1. **F1**, with the opening. K 75% → 83%, T 67% → 78%, F 65% → 69%, B
   56% → 64%, P 56% → 63%.
2. **F2.** Kindred Spirits is in all five decks (27 copies). After F2:
   K 92%, T 87%, F 85%, P 81%, B 72%.
3. **F7**, for Palatial Estate (K and T).
4. **F3, F4, F5, F6, F8, F10.**
5. **F9** once Bundle C wave 137 is merged. It finishes the Starter Kit
   (Mind Tricks, Escaped Mental Patient).
6. **F11** last, after its kernel design is approved.

## 3. Engine work this bundle needs

Expected new pieces, each checked against the tree before its wave is
designed in detail. Likely bases already in the tree: `flatCrypt`,
`condCrypt`, `rushCrypt`, `blackHand`, `poolGainOnBleedSuccess`, the hand
play "bleed any Methuselah", `noUnlock`, `playsAsClan`, the
"before block resolution" reactions, `stealBlood`, the existing "does not
count as equipment" location shape in `cards.ts`, and the referendum payout hook from Armin
Brenner (wave 136).

- **F1:** `"Malkavian antitribu"` in `CLANS`. Nothing else expected.
- **F2:** a hand size bonus for every Methuselah while a vampire is
  ready; a vampire barred from political actions; a cost and stealth
  static on a clan's bleeds; a −1 intercept given by burning blood.
- **F3:** a block attempt that fails and can't be retried; a blood cost
  to attempt a block.
- **F4:** an ability that unlocks to block, filtered by what the action
  targets; unlocking another minion as a reaction.
- **F5:** a strike that sends to torpor; an action that sends to torpor
  by blood and age; a reaction after combat.
- **F6:** blood stolen by age or sect; a retainer stolen; blood added to
  an uncontrolled vampire; an uncontrolled minion moved to the crypt.
- **F7:** an attached card that burns blood or life each unlock phase and
  can be burned as an action; equipment with counters; extra draws on
  replace.
- **F8:** pool gained and lost with control of a location; a master
  cancelled as played; an extra vote for every Methuselah.
- **F9:** the wave 137 "maneuver when blocked", plus a press; discipline
  lockouts in combat and against actions; a weapon equipped before range.
- **F10:** a card type barred from targeting a vampire; a random hand
  card swapped for an ash heap card.
- **F11:** see §1 wave F11.

## 4. What this bundle doesn't do

- **It opens no other clan.** Tzimisce (Drusilla Euphemia, Luc, Theron
  and others print Vicissitude) and Giovanni stay closed.
- **The other 24 ability vampires in the opened groups** (Alicia Barrows,
  The Ankou, Louhi, Petaniqua, Unmada and more) stay out until a later
  wave builds them. They're in no bundle deck.

## 5. Questions for the owner

1. **Open Malkavian antitribu 2–4 and Malkavian 4–5 with wave F1?**
   It admits 17 vampires that print no ability, adds
   `"Malkavian antitribu"` to `CLANS`, and makes three library cards
   buildable (§0.3). Recommended: yes, both, as Bundles B and C did.
   The alternative is antitribu first, then Malkavian before wave F2,
   since decks F and P need it.
2. **The wave split and order in §1–§2:** approve or reorder.
3. **Wave F11 (Malkavian Game, Game of Malkav, Dramatic Upheaval)** needs
   two kernel changes: a secret simultaneous choice, and swapping two
   seats. Recommended: build them (the 2026-09-12 rule is to build what
   the engine lacks), with their own design section for review first.
   Without F11, decks B, T and F stop short of 100%.
4. **The AI in the secret choices.** Recommended: a seeded random pick
   for rock-paper-scissors, and a simple expected-value pick for Game of
   Malkav. Both are policy, not rules, and can be refined later.

### 5.1 The owner's answers (2026-12-13)

1. **Open both**, Malkavian antitribu 2–4 and Malkavian 4–5, with wave F1.
2. **The split and order are approved as written.**
3. **F11's kernel changes get their own design section** and owner
   review before any code.
4. **AI policy as recommended:** a seeded random pick for
   rock-paper-scissors, an expected-value pick for Game of Malkav.

### 5.2 The owner's answers (2026-12-18)

"All built readings approved, keep them as they are." Every reading
waves F2 to F6 left open stands as built, and no code changes:

1. **Martinelli's Ring** (§6.1, §8.3, §9.4, §10.2, §11.2): a bearer may
   play a [dem] strike (Coma) and The Call; a bearer is barred from
   Deny's press and from any non-strike combat mode; the reaction
   tables in §8.3 and §9.4 stand.
2. **Archon** (§8.2): an ally still can't attempt to block Archon's
   bearer. Stiff Contempt and Dominion stay as built.
3. **Learjet** (§7.2): combat cards in the acting minion's own combat
   count, and Learjet is checked at the draw.
4. **F4's derived-layer condition** (§9.2) is approved after the fact.
5. **Secure Haven** (§11.3): `stealEquipment` and `burnPermanent` still
   don't ask about the target card's bearer.

**F9, Mind Tricks** (§1, Wave F9): "If you need to build something so
Mind Tricks works the way it's supposed to, then do so." F9 builds the
one-credit maneuver-or-press rider without a separate review step. Its
design section is still written, as the record.

## 6. Wave F2 — bleed and stealth

§1 said F2 splits if any card needs a new sentence. Four do, so it is
two waves: **F2a** (no new engine code) and **F2b** (one small rule each).

### 6.1 F2a — built 0.13.16

`tests/cards/malkavian-bleed-wave.test.ts`.

| Card | Text | Built as |
| --- | --- | --- |
| Kindred Spirits | "[dem] Ⓓ Bleed any Methuselah. Gain 1 pool if the bleed is successful (for 1 or more). [DEM] As above, with +1 bleed." | `actionBleed` + `actionTargetSeat` + `poolGainOnBleedSuccess`, the hand-play gap 3 shape. Only the chosen seat may block (p. 24). |
| Deny | "[dem] [COMBAT] Press. [DEM] [ACTION MODIFIER] +1 stealth." | `modifierOrCombat`, Swift Cover's split. |
| Enchanted Marionette | "Unique. This Malkavian antitribu gets +1 bleed and +1 stealth during bleed actions." | Equipment, `requiresClan`, flat +1 bleed and a conditional +1 stealth on bleeds. Not optional [RTR 19980707]. |
| Harold Zettler, Pentex Director (G4) | "Sabbat: Giovanni get +1 bleed against you. +1 stealth." | Hektor's aura with `clan: "Giovanni"`. Inert until a Giovanni is in the pool. |

Two readings, both following a built sibling:

- **Enchanted Marionette on a bearer who isn't Malkavian antitribu**
  (taken over by the equip action [ANK 20180719-3]) gets no bonus, as with
  Stolen Police Cruiser's "This Anarch" (p. 41). This first said that the
  bearer keeps it. `docs/brujah-antitribu-design.md` changed the Marionette,
  and `docs/red-list-design.md` §8, wave J8, changed the Cruiser.
- **"Giovanni" is the registry's Giovanni**, not Hecata. The registry
  keeps the two clans apart.

**Martinelli's Ring** ("the bearer cannot use [ser] or [dem] cards on
themselves" [LSJ 20080212]; owner ruling 2026-11-25 in
`keepers-of-tradition-design.md` §0 item 5) pins every pool card it can
bar, so F2a's three were read against it:

- **Kindred Spirits:** aimed at another Methuselah, so the bearer may
  play it (the ruling's "a card that targets someone else").
- **Enchanted Marionette:** equipment, so the built retainer and
  equipment gate refuses it.
- **Deny:** its [DEM] action modifier was already refused (the bearer's
  own action). Its [dem] press is the bearer's own combat effect, read
  the same way: a combat mode that is **not a strike** isn't offered to
  a bearer. This gate is new in `compileCombatCard`. A strike aims at
  the opposing minion, which the ruling doesn't settle; the first
  Dementation strike in the pool (Coma, F5) answers that half: a bearer
  may play it (§10.2). Confirmed by the owner (§5.2).

### 6.2 F2b — the four new sentences, built 0.13.17

`tests/cards/malkavian-bleed-rules.test.ts`. Into Thin Air's burn is a new
built-in option, `burnForPenalty` (id `penalty:intercept:<blocker>`),
with its UI label and AI weight beside `burnForIntercept`'s.

| Card | Text | New rule |
| --- | --- | --- |
| Aristotle de Laurent (G3) | "Sabbat: While Aristotle is ready, each Methuselah gets +1 hand size. +1 stealth." | A crypt static read by `handSizeOf` for **every** seat, gated on the vampire being ready (not in torpor). Carmelita's is the controller-only sibling. |
| Bela (G5) | "Independent: Bela cannot perform political actions. -1 stealth." | A self static, `cannotActPolitical`, read in the one political gate (`auraBlocksPolitical`), beside the aura that already bars primogen (Beyond Reproach). |
| Tryphosa (G4) | "Camarilla Prince of Rome: While Tryphosa is ready, any Malkavian's bleed actions cost 1 additional blood and get +1 stealth." | The stealth is an aura (`bleedStealth`, `clan: "Malkavian"`) gated on its holder being ready. The cost is Torpid Blood's shape: read at announcement, stamped on the action, and **paid only if the bleed succeeds** [PIB 20121031] (p. 27). A Malkavian who can't pay isn't offered the bleed (`tollAffordable`'s rule). "Malkavian" is the clan only, not Malkavian antitribu. |
| Into Thin Air | "Do not replace until your unlock phase. [obf] +1 stealth. Once this action, this vampire may burn 1 blood to give an ally or younger vampire -1 intercept. Into Thin Air and Lost in Crowds cannot both be played on the same action. [OBF] As above, but for +2 stealth." | `delayedReplace: "unlock"` (Legwork) and `notWithThisAction` on **both** cards. The burn is a grant on the action frame, the mirror of Eyes of the Wild's burn for intercept: offered to the acting Methuselah during a block attempt by an ally or a younger vampire, only while that blocker's intercept meets the stealth (p. 26: stealth and intercept only when needed), once per action. |

## 7. Wave F7 — cards that tick

The wave splits. Four cards reuse shapes the engine has, with two small
additions; Learjet needed kernel work, approved and built 0.13.20 (§7.2).
Pier 13's shape (Bundle C wave 138) isn't needed: Living Manse already
built "a location that is equipment in hand" (`notEquipment` and the
`location` tag) [LSJ 20080114].

### 7.1 F7a — built 0.13.19

`tests/cards/malkavian-tick-wave.test.ts`, and a Ring test in
`tests/cards/keepers-titles.test.ts`.

| Card | How it's built |
| --- | --- |
| The Haunting | Phantasmagoria's shape: `attachSelf` on any minion, and `unlockBurnLife: 1`, the upkeep Gregory Winter uses. "Their unlock phase" is the bearer's controller's, which is where the attached-card unlock hook already fires. An ally burns life and leaves play at 0. The burn action is directed at the bearer's controller, and undirected on your own minion (`docs/tzimisce-design.md` §8.7, December 24, 2026). [DEM] adds `actionStealth 1`. |
| Cooler | `startsWithCounters: 4` (counted on entry by both put-in-play paths) and a blood store with a new offer kind, **`cardToBearer`**: during the controller's unlock phase, once, only while the bearer is a ready vampire below capacity. `burnWhenEmpty` burns it when the last counter leaves. |
| Palatial Estate | Living Manse's location shape, `unique`. A new static, **`masterPhaseBearerBlood`**, read by an `onMasterPhase` hook: on the controller's master phase only, to the bearer whether ready or in torpor (the card names no state), never past capacity. Mandatory, so it is not an option. |
| Catacombs | Living Manse's location shape, `unique`. `rescueDiscount: { amount: 1 }`, which `rescueDiscountFor` already takes off the action "regardless of who pays" [PIB 20110918], and a conditional +1 stealth on `rescue` actions only. |

**One gate added.** The "put this card on a minion" target list never
asked Martinelli's Ring. It does now: the bearer "cannot … be the target
of cards requiring … Dementation", so The Haunting can't go on them. It
is the first `attachSelf` card the Ring can bar.

**Not modelled, and moot in this pool:** [RTR 19960112] says a location
that is equipment moves to any minion of a new controller, or is burned
if they have none. No card in the pool takes control of a location
attached to a minion, so nothing can reach that sentence.

### 7.2 F7b — Learjet: kernel design (approved and built, 0.13.20)

"Vehicle. Each time you draw to replace a card this minion played as an
acting minion, you may draw an additional card (discard afterward). A
minion may have only one vehicle."

- [PIB 20110718]: with a delayed replacement, the extra card comes when
  the replacement is drawn.
- [LSJ 20050224-4]: it is optional, decided after seeing the normal
  replacement.

**Why it is kernel work.** A replacement is scheduled in one place
(`scheduleReplacement`), but the eight delayed paths (after resolve,
after combat, end of turn, unlock phase, discard phase, after this
action, while in play, until a condition) hold only a **seat** or a
**count**. None remembers which minion played the card. Learjet needs
that minion carried to the moment the card is drawn.

**Proposed shape.**

1. When a card is played by the minion acting in the current action,
   `scheduleReplacement` records that minion beside the replacement it
   schedules, on every path. The per-seat counters become short lists of
   `{ playedBy?: MinionId }`, read by the same draw sites.
2. At each draw to replace, if `playedBy` is set and that minion
   carries Learjet **at that moment**, the engine raises an optional
   choice after the draw: "Learjet: draw an additional card". Yes draws
   one, then raises a second choice: discard any card from hand.
3. No AI change beyond the choice's default weight: a free look is
   always worth taking, so the bot says yes.

**Questions for the owner.**

1. "A card this minion played **as an acting minion**": does that
   include combat cards the acting minion plays in the combat its own
   action started? My reading is yes. The minion is the acting minion
   until the action ends.
2. Learjet is checked **when the card is drawn**, not when it was
   played. So a delayed replacement gets no extra card if Learjet has
   left play by then, and gets one if Learjet arrived in between.
   That is how I read [PIB 20110718]. Is that right?

#### 7.2.1 Built (0.13.20)

The owner approved §7.2 as proposed on 2026-12-15 ("Yes, build
Learjet"). Both questions above were built on the readings they state:
combat cards in the acting minion's own combat count, and Learjet is
checked at the draw. The owner confirmed both on 2026-12-18 (§5.2). Before that, either could be
reversed if the owner rules otherwise.

- **Who counts.** `by` is set in the main play path when the playing
  minion is the current action's `acting` minion, or the card is an
  action card (it announces that minion's action). A reaction, a
  blocker's combat card and a master carry no `by`. `playCardFromHand`
  (Concealed Weapon, Pack Alpha and similar) carries none either: those
  cards are put into play by an effect, not played by the minion.
- **Shape.** Not lists in place of the counters, as point 1 proposed:
  the counters and seat lists stay as they were, and a `…By` list rides
  beside each one (`delayedDrawsBy`, `delayedDrawsDiscardBy`,
  `drawAfterBy`, `drawAfterCombatBy`, `drawAfterTurnBy`), plus `by` on
  `drawWhenCondition`, `drawWhenLeavesPlay` and `HeldReplacement`. No
  existing reader changed, and a cancel drops the matching record.
- **Since December 23, 2026,** `by` is a `PlayedBy` record on every minion's
  play, not only an acting minion's, and Learjet filters on `acting`
  (`docs/tzimisce-design.md` §8.9).
- **One door.** Every release site calls `drawToReplace(seat, "replace",
  by)`, which asks Learjet after the draw, or beneath a store redirect so
  the redirect is answered first [LSJ 20050224-4]. No offer comes when a
  counter sink takes the draw or nothing is left to draw. The
  draw-up hold (`afterResolve`) asks once the draw-up is done. Sonar's end of
  turn draws one card for each hold (`docs/held-hand-size-design.md` §3).
- **Timing fix.** A choice raised while a card is played lands under the
  card's own play frame, so it would wait for the whole action to end.
  The offer comes with the replacement, which is drawn while the play
  frame is still open, once its as-played window has closed
  (`docs/replacement-timing-design.md`).
- **The choice.** `choice:Learjet:<id>:replaceBonus:draw` or `pass`. Yes
  raises `replaceBonusDiscard`, which is mandatory and offers the whole
  hand, then draws one extra card. The discard is not replaced.
- **Tests:** `tests/cards/learjet.test.ts`.

## 8. Wave F3 — the block attempt (built 0.13.21)

All four cards fit shapes the engine has. Nothing in the kernel's logic
changed, so no design review was needed first. Tests:
`tests/cards/malkavian-block-wave.test.ts`.

### 8.1 How each card is built

- **Voice of Madness.** A reaction by the blocking vampire
  (`byBlockingMinion`), against an ally or a younger vampire
  (`opposingIf: { allyOrYounger }`, capacity against the blocker). It's
  played while the block attempt is open, the window Change of Target
  and Obedience use (`end-action-design.md` §3). `endAction` with
  `lockBlocker`: the attempt is cancelled, so the blocker is locked by
  the card's words, not for blocking. Superior adds the new effect
  `actorBurnsBloodOrLife` before `endAction`, while the action frame
  still names the actor. An ally burns life; one at its last life is
  burned.
- **Shattered Mirror.** The same gates, plus `onlyDuringBleed` and
  `actionDirectedAtYou` for "bleeding you". `afterResolutionAttach`
  with `onActor` puts it on the actor at −1 bleed, still controlled by
  the player (p. 16), then `endAction` (basic locks the blocker,
  superior doesn't). "The action ends unsuccessfully immediately, no
  other action modifier or reaction can be played afterwards"
  [RTR 20180719] [ANK 20200207]. The burn is `vulnerableTo` with
  `bearerOnly`, `kind: "vampire"`, and 1 blood, so it's undirected. "A
  minion can have only one": the reaction enumerator's `exclusiveKey`
  gate now asks the acting minion when the card puts itself there.
- **Circumspect Revelation.** "Requires a Black Hand vampire" is
  `requiresAttachedTag: ["blackHand"]`, the tag a Black Hand crypt entry
  carries. `blockerIf: { vampire, sects: ["sabbat"] }` and
  `failBlockAttempt`, Elder Impersonation's shape.
- **Dominion.** A master with `attach: { scope: "any", kind: "vampire",
  blackHand: true }` (new filter, one reader) and Archon's `blockToll`
  with `kinds: ["vampire"]`. An ally attempts for free. In torpor too
  (p. 44, "Target"). `exclusiveKey: "Dominion"`.

### 8.2 Open questions for the owner

1. **Archon and allies.** Archon prints "Vampires attempting to block
   the attached vampire burn 1 blood." As built, an ally can't attempt
   to block Archon's bearer at all: a blood toll is one an ally can't
   pay (p. 22), and `tests/cards/opposing-statics.test.ts` pins that.
   Stiff Contempt's identical "Vampires must burn 1 blood to attempt to
   block", and now Dominion's, leave allies free to block. Should Archon
   match them? **Owner: keep as built** (§5.2).
2. **Martinelli's Ring and the two reactions.** Built as §8.3 reads it.
   **Owner: confirmed** (§5.2).

### 8.3 Martinelli's Ring

The Ring: "The bearer cannot have or be the target of cards requiring
… Dementation [dem] … (any of these are burned)." The rulings on record:
"the bearer cannot use [ser] or [dem] cards on themselves"
[LSJ 20080212], a card the bearer plays on someone else stands (§0
item 5), and an action modifier that lands on a bearing actor isn't
offered (owner, 2026-11-25). Read the same way for these reactions, in
the reaction enumerator:

| Who wears the Ring | Voice of Madness | Shattered Mirror |
| --- | --- | --- |
| The blocker | Not offered: it locks the bearer | Basic not offered (locks the bearer); superior stands (it goes on the actor) |
| The actor | Basic stands (it touches only the blocker); superior not offered (it burns the bearer's blood) | Not offered: it goes on the bearer |

Without the gate, a Mirror put on a bearer would only be burned by the
Ring's sweep, after the action had already ended.

## 9. Wave F4 — intercept and unlocking to block (built 0.13.22)

Three cards are card-layer vocabulary. Communal Haven: Temple adds one
condition to the derived layer (§9.2), which is the "filtered by what
the action targets" piece §3 listed for this wave. Tests:
`tests/cards/malkavian-intercept-wave.test.ts`.

### 9.1 How each card is built

- **Babble.** A reaction with two new effects.
  - Basic, `giveBlockerIntercept`: "Give another ready minion +1
    intercept." Intercept is played only when it's needed (p. 26), and
    only a minion attempting a block needs it. So the card is offered
    during a block attempt whose intercept falls short. The player is
    any ready minion other than the blocker, and the blocker gets the
    +1.
  - Superior, `lockSelfUnlockOther`: "Lock this vampire to unlock
    another ready minion." It's offered in state A with no block attempt
    open, so a blocking minion never has it. The target is any
    Methuselah's locked, ready minion. The lock is paid even if the
    target can't be unlocked when the card resolves. The unlock goes
    through `unlockReactingMinion`, so Burden the Mind's tax applies.
    [ANK 20200607]: the freed minion's Methuselah then blocks, or
    doesn't, in normal sequence.
- **Random Patterns.** `modifierOrReaction`, split by `role`. The
  reaction half (basic) is `modifyIntercept` +1 for the blocker. The
  modifier half (superior) is `modifyBlockerIntercept` −1, played by the
  acting minion. "[aus][dem]" with no "or" between the icons means both
  are required, as with Scalpel Tongue: `{ all: ["aus", "dem"] }`.
- **General Perfidio Díos.** `cryptPerm` with Eternal Vigilance's
  `payToUnlock` (1 blood, window `action`, `andBlock`). It also has a
  new filter, `onlyAtOwnLocation`: the action is directed, its target
  card is a location, and the asking seat controls it now. A stolen
  location answers to whoever holds it, as Guard Duty's does. There's no
  once-per-action latch: he may use it again within one action
  [LSJ 20030605].
- **Communal Haven: Temple.** A seat location with a controller-scoped
  aura for Sabbat vampires. The aura carries a conditional +1 intercept
  with the new `targetMinion` condition (§9.2). "A Methuselah may have
  only one" is the new spec field `onePerMethuselah`. It's the same
  seat gate `unique` has, but the card isn't unique, so two
  Methuselahs' Temples are never contested (p. 17).

### 9.2 The one derived-layer change

`ConditionalStatic.targetMinion` (`src/engine/state.ts`) has three
fields: `kind`, `sect` and `ownedByBearerController`. `conditionHolds`
(`derived.ts`) reads it from `ActionAnnounced.targetMinion`, which every
announcement already carries. It's an action condition, so it never
holds outside an action, and an action aimed at a seat or a card never
meets it. Control is checked on every read, not stored.

### 9.4 Martinelli's Ring

Both cards require Dementation, so the Ring is read as in §8.3: a
bearer can't use them on itself [LSJ 20080212], and a card that lands
on a bearer isn't offered (owner, 2026-11-25). In the reaction
enumerator:

| Card and mode | Who wears the Ring | Result |
| --- | --- | --- |
| Babble basic | The player (gives to another) | Stands |
| Babble basic | The blocker it would help | Not offered |
| Babble superior | The player ("lock this vampire") | Not offered |
| Babble superior | A minion it could unlock | That target isn't offered |
| Random Patterns basic | The blocker (its own intercept) | Not offered |
| Random Patterns superior | The actor (its own action) | Not offered |
| Random Patterns superior | The blocker (it gets −1) | Not offered |

### 9.3 Found while building

- **`unique: true` stands for two different rules.** On Augury of Doom
  ("A Methuselah can have only one") it also makes the card unique, so
  two Methuselahs' copies would be contested (p. 17). Temple uses
  `onePerMethuselah` instead. Augury and any sibling built the same way
  are left as built, as a follow-up.

## 10. Wave F5 — torpor (built 0.13.23)

Three cards, the needs §3 listed for F5: a strike that sends to torpor,
an action that sends to torpor by blood and age, and a reaction after
combat. Tests: `tests/cards/malkavian-torpor-wave.test.ts`.

### 10.1 How each card is built

- **Coma.** "[dem] Strike: send the opposing vampire to torpor. [DEM] As
  above, and the opposing vampire does not unlock as normal during their
  next unlock phase." Touch of Oblivion's `strikeIncapacitate`, with two
  new fields:
  - `vampireOnly`. The card has no ally clause, so it isn't offered
    against an ally, where it would do nothing.
  - `skipNextUnlock`. Sets the one-shot `MinionState.skipNextUnlock`
    that the unlock sweep already spends.
  - Close range only [LSJ 20000110], as Touch of Oblivion already reads.
    It isn't damage, so the victim loses no blood to it.
- **Sleep of Reason.** "[dem] Ⓓ Send a younger vampire with 0 or 1 blood
  to torpor. [DEM] As above, but the vampire can be the same age or
  older." A new action effect, `actionTorporVampire { maxBlood,
  youngerOnly }`, in the Mind Numb shape: the target is named at
  announcement and isn't fought.
  - Any Methuselah's **ready** vampire other than the actor. Naming your
    own vampire makes the action undirected (p. 25).
  - One helper, `torporVampireTargetOk`, asks every term at announcement
    and again at resolution. A target with 2 or more blood by then makes
    the action fizzle: it succeeds and the cost stays paid, with no
    effect [LSJ 20090514].
- **Cardinal Sin: Insubordination.** "Only usable after a combat
  involving this vampire and a non-titled Sabbat vampire; only usable if
  the opposing vampire is ready. Usable by a locked vampire. The opposing
  vampire goes into torpor." `requiresTitle` (archbishop, priscus,
  cardinal, regent), `alsoByLockedMinion`, a new usability rule
  `afterCombatWithThis`, and a new effect `torporCombatOpponent`.
  - A reactor is never the acting minion, so "the opposing vampire" is
    the acting vampire, and the combat is one of two:
    - **the block combat** this vampire fought, offered in
      `action.afterBlockCombat` (Fast Reaction's window, which opens
      only when a card can use it);
    - **a rush's combat** on this vampire, offered in
      `action.afterResolution` once that combat is over. A new
      `ActionFrame.rushFought` records which minion the rush fought, set
      where the combat is pushed.
  - Unlike Fast Reaction's rule, this one doesn't stop for a queued
    combat: the card starts none.

### 10.2 Martinelli's Ring

The Ring: "The bearer cannot have or be the target of cards requiring …
Dementation". Read against both [dem] cards:

| Who wears the Ring | Coma | Sleep of Reason |
| --- | --- | --- |
| The player (bearer plays it) | Stands: it is used on the opposing vampire | Stands, aimed at someone else; the bearer can't name itself anyway |
| The other vampire | Not offered: the bearer would be its target | Never a target, at announcement or resolution |

The first row answers the half of the question §6.1 left open: a strike
is used on the opposing vampire, so it is the ruling's "a card that
targets someone else" [LSJ 20080212], as Kindred Spirits is. Confirmed
by the owner with §6.1's other half (§5.2). The second row is the
card's own word ("be the target of"), as The Haunting already reads it.

### 10.3 Found while building

- **The after-resolution rule list was written three times**: in the
  window partition, in the per-mode gate and in `deckGatedWindowsOf`, which
  decides whether the window opens at all. The new rule worked in the
  block window and silently failed after a rush until it was in all
  three. `AFTER_RESOLUTION_RULES` is now the one list, and all three
  read it.
- **Not modelled, as nothing in the pool needs it:** the ruling that
  Coma's victim is wounded (for Undying Tenacity, which isn't in the
  pool), and a Cardinal Sin after a combat that isn't the action's own,
  such as the second combat Fast Reaction starts.

## 11. Wave F6 — moving blood and minions (built 0.13.24)

Six cards, the needs §3 listed for F6: blood stolen by age or sect, a
retainer stolen, blood added to an uncontrolled vampire, and an
uncontrolled minion moved to the crypt. Tests:
`tests/cards/malkavian-moving-wave.test.ts`.

### 11.1 How each card is built

- **Apolonia Czarnecki.** "Apolonia can steal 1 blood from a younger
  vampire as a Ⓓ action." Terrell Harding's `burnBlood` grant without
  his +1 stealth: another Methuselah's younger vampire, in torpor too,
  re-checked for age at resolution.
- **Hannibal.** "Hannibal can steal up to 2 blood from a Sabbat vampire
  as a Ⓓ action." The same grant with two new fields:
  - `targetSect`: another Methuselah's Sabbat **vampire**, any age, read
    at announcement and again at resolution.
  - `upTo`: the amount is asked at resolution, when the blood there can
    be counted. A `stealUpTo` choice offers 0 up to the smaller of 2 and
    what the target has. Choosing at announcement would commit the
    player before a block, a stealth burn or a capacity change.
- **Virgil.** "Virgil can steal a retainer as a Ⓓ action. He can steal
  all of the life from a retainer attached to him as a +1 stealth
  action." Two grants, each limited once a turn on its own [LSJ
  20100909], which the per-grant key already does.
  - `stealRetainer`: Far Mastery's move as a granted action. Any
    retainer on another Methuselah's minion; Ⓓ at that Methuselah. The
    bearer's Secure Haven doesn't protect it: "actions that target
    retainers, equipment, or other cards on the minion are allowed"
    [TOM 19951208-1] (corrected December 24, 2026, and in Far Mastery,
    Cryptic Mission, and Aniel's card arm).
  - `drainRetainer`: a retainer on Virgil himself, undirected. Its life
    becomes his blood (the excess drains, p. 8) and the retainer, at 0
    life, burns (p. 22). Stealing life is not damage, so nothing
    prevents it.
- **The Call.** "+1 stealth action. [aus][dem] Add 2 blood to a younger
  vampire with Dementation [dem] in your uncontrolled region. [AUS][DEM]
  As above, but add 3 blood." `addUncontrolledBlood` with a new
  `discipline` filter (either level), on a `{ all: ["aus", "dem"] }`
  mode. The master path's enumerator reads the new field too, so the two
  can't drift.
- **Blooding.** "+1 stealth action. Requires a ready Sabbat vampire. Put
  this card on the acting vampire and move one blood from the blood bank
  to this vampire. This Sabbat vampire is Black Hand. A vampire can have
  only one Blooding." `requiresSect`, `attachSelf` with the `blackHand`
  tag (the trait Trophy: Chosen gives, read on any attached card), and
  `actionGainBlood`. `attachSelf`'s duplicate bar is the "only one".
- **Memory's Fading Glimpse.** "[obf] Ⓓ Move an uncontrolled minion from
  your prey's uncontrolled region to the bottom of his or her crypt.
  Move all of the blood on that card to your prey's blood pool. [OBF] As
  above, but move one blood from the card to the acting vampire." A new
  action effect, `actionBuryUncontrolled { bloodToActor }`:
  - Every card in the prey's uncontrolled region is a target, face down
    or not, with blood or without. Option ids and labels carry only the
    card's id, so a face-down card's name never reaches the acting
    player.
  - Ⓓ at the prey through `targetSeat`, the Kindred Spirits shape: a
    card there is nobody's minion yet.
  - At resolution the actor's 1 blood comes off first, the rest goes to
    the prey's pool, and then a new event, `UncontrolledBuried`, moves
    the card to the bottom of the crypt with no counters. Its op,
    `buryUncontrolled`, is a third way out of the region, so it calls
    `notifyUncontrolledLeft` (Tomb of Rameses III's clause). The wire
    rekeys it, as it does `CryptCardBuried`.
  - [SFC 19960919] "Any cards on the target minion are burned": nothing
    in the pool can put a card on an uncontrolled vampire, so there is
    nothing to burn. A crypt card never goes to the library [LSJ
    20041201], which the event's one destination already ensures.

### 11.2 Martinelli's Ring

The Call is the wave's one card requiring Dementation. Its target sits
in an uncontrolled region, where no equipment can be, so the Ring never
bars it; a bearer may play it, as §10.2 reads a card that targets
someone else. Added to the Ring's pinned list. The three vampires are
crypt cards and Memory's Fading Glimpse requires Obfuscate, so the Ring
doesn't read them.

### 11.3 Found while building

- **No crypt granted action asked Secure Haven.** Every action card's
  target list asks `untargetableBy`, but none of the granted-action
  arms did, so Terrell Harding, Thadius Zho, Ayelea, ECTU Operative and
  the rest could name a vampire that "cannot be the target of other
  Methuselahs' actions". It is now asked once, in the option loop, for
  every arm that names a minion. Arms that name a card in play
  (`stealEquipment`, `stealRetainer`, `burnPermanent`) don't ask about
  its bearer (§5.2), because the card is the target [TOM 19951208-1].
- **Two fixture traps, recorded for the next wave:** `minionHasTag`
  reads only a vampire's own crypt entry, so a trait given by an
  attached card (Blooding, Trophy: Chosen) must be asked on every
  attached card, as the Black Hand readers do. And a UNIQUE retainer
  (Mr. Winthrop) on two players' vampires hid every option naming it,
  most likely through the unique contest; the tests use Raven Spy.
- **Fuzz seed 88 overflowed the call stack.** F6's three new crypt entries
  per seat (w42–w44, two with Sabbat overrides) put 212 vampires, 164 of
  them Sabbat, on the fuzz table, and Esbat enumerates every recipient
  pair at announcement: 42 actors × 13,530 pairs = 561,372 options.
  `minionPhaseOptions` spread that list into `push(...)`, which passes
  each element as an argument. That site is now a loop. Esbat's
  quadratic list is still there: its recipients are fixed at
  announcement, so the "sequential pickers" fix doesn't apply without a
  rules answer. Other `push(...)` sites are left as they were.
- **Three test fixtures named F6's cards as unbuilt.** The data-wave test
  pinned Hannibal (G2) as out; he joins the "later waves" list, and his
  Advanced card stays pinned out. Hand play's "back in a crypt" refusal
  now uses Kaymakli Nightmares. No unbuilt card is left that gives its
  bearer "is Black Hand", so that refusal reads Blooding's own text
  with its status set to absent.

## 12. Wave F8 — locations, masters and votes (approved 2026-12-18)

Five cards. Three need engine work (§12.6). Approved by the owner
2026-12-18 and built at 0.13.27 (§12.9). Texts are from
`data/vtes-raw.json`.

### 12.1 High Museum of Art, Atlanta (100926)

"Master: unique location. Gain 4 pool when you put this card into play
or gain control of it. Any vampire can steal this location for his or
her controller as a Ⓓ action. Burn 4 pool when you lose control of the
High Museum (including when it is burned or becomes contested)." No
rulings.

- **The steal** is The Rack's `permanent.vulnerableTo` with
  `outcome: "steal"`, any vampire, other Methuselahs' copies only. It is
  directed at the controller.
- **Gain 4:** on `onEnterPlay`, and in `onControlChanged` for the new
  controller.
- **Burn 4:** in `onControlChanged` for the old controller, in
  `onLeavePlay` when the card is burned face up, and when it becomes
  contested.

How the four control events read against p. 17 ("all of the contested
cards are turned face down and are out of play"; "the card is unlocked
and turned face up during your next unlock phase, ending the contest"):

| Event | Who gains or burns |
| --- | --- |
| Stolen by a Ⓓ action | The thief's controller gains 4; the old controller burns 4 |
| Burned while face up (Osric, a burn-location card) | The controller burns 4 |
| A second copy comes into play | The holder burns 4. The newcomer gains 4 as it puts the card into play, then burns 4 as it becomes contested |
| A contest ends in your favour | You gain 4 (question 1) |
| A contested copy is yielded | Nothing more: control was already lost when the contest began (question 2) |
| Stolen by a seat that already has one face up | p. 17 burns the incoming copy: the old controller burns 4, the thief gains nothing |

### 12.2 Bleeding the Vine (100178)

"Unique master. Put this card into play. During your unlock phase, lock
this card or burn 1 pool. You may lock this card to cancel a
non-out-of-turn master card played by another Methuselah as that card
is played. That card has no effect (no cost is paid), and that
Methuselah gains another master phase action."

Rulings: the cancel must be used in the as-played window, before any
other effect except wakes [LSJ 20061207]; a cancelled card's "do not
replace until" clause is cancelled too [LSJ 20080630]; the cancelled
card has still been played [ANK 20190104]; a cancelled limited effect
doesn't spend its limit [LSJ 20030224].

- **The cancel** is Meditative Grove's `frenzyCancel` shape: offered in
  `card.asPlayed` while the card is unlocked, when the pending card is a
  master, not an out-of-turn one, and played by another seat. Use locks
  it, calls `cancelPendingCard(true)` ("no cost is paid", as Wash), then
  `gainMasterActions(seat, 1, "now")`. The rulings above are already how
  `cancelPendingCard` behaves (Wash and Not to Be use it).
- **The upkeep** is a new shape: the existing `unlockUpkeep` is "pay or
  burn this card". Bleeding the Vine's is "lock this card or burn 1
  pool", raised after the unlock step, so the card is unlocked when
  asked. The bot burns pool while it has 6 or more and locks otherwise
  (policy, not rules).
- **"Non-out-of-turn"** is read from the PLAY, not the handler, so
  Vox Senis's two modes answer differently (§12.3).

### 12.3 Vox Senis (102133)

"Unique master. Put this card in play. Each Methuselah gets an
additional vote during each referendum. Alternatively, during a
referendum, you may play this card from your hand to your ash heap as
an out-of-turn master to gain 3 votes in that referendum." Ruling: the
out-of-turn mode can be cancelled as played [LSJ 20031201].

- **In play:** each Methuselah has 1 more vote, its own (like the Edge:
  no vampire needed), in every referendum, blood hunts included. It is
  DERIVED in `pollingOptionsFor` from the face-up card, one source per
  seat, `table:<cardId>:<seat>`, so a seat spends its vote once and a
  card burned mid-referendum takes the votes with it.
  `rf.voteGrants` can't hold it: it is keyed by card with one seat.
- **From hand:** Vox Domini's shape in `referendum.polling`, never on
  your own turn (p. 9), then `grantVotes({ seat, card, name }, 3)`.
- **The two modes are different kinds of play.** Only the hand mode is
  an out-of-turn master, so only it spends the out-of-turn budget (p. 9)
  and only the in-play mode can be cancelled by Bleeding the Vine. The
  handler's `isOutOfTurnMaster` is per card, so the flag moves onto the
  play (the "handler lookup can't answer a per-mode question" lesson).

### 12.4 Osric Vladislav (G5) (201085)

"Camarilla: Osric can burn a location you control to get +1 stealth for
the current action." Ruling: usable more than once in an action, only
while he is acting and stealth is needed [LSJ 20020814] [ANK 20221229].

A crypt ability with one option per face-up location his controller
controls, offered while he is the acting minion and `stealthIsNeeded`
holds, as Malajit's `lockForStealth` is gated. Burning High Museum this
way costs its 4 pool (§12.1). No engine change.

### 12.5 Lutz von Hohenzollern (G4) (200890)

"Camarilla Malkavian Inner Circle: If Lutz is ready, your prey burns 1
pool after the referendum of a political action passes. +2 bleed."
Rulings: after the referendum's effects, including any oust and pool
gained; not if his controller was ousted by them [ANK 20220808].

`onReferendumPassed` already fires after the effects and only for a
political referendum (Guru, Armin Brenner). Lutz checks that he is
still in play and ready and that his controller isn't ousted, then
burns 1 from that seat's prey as it is NOW. It fires on anyone's
political action, not only his own. +2 bleed is the crypt static. No
engine change.

### 12.6 Engine work

1. **`onControlChanged` gets the seat losing control** as a new
   parameter (`handlers.ts`, the one call in `changePermanentControl`).
   The Rack ignores it.
2. **Two permanent hooks for contests:** one as a card becomes
   contested (beside `ContestBegan`) and one as the contest is won
   (beside `ContestWon`). Only High Museum reads them now.
3. **The "lock or burn 1 pool" upkeep** for Bleeding the Vine, beside
   `unlockUpkeep`. Option ids `choice:Bleeding the Vine:<id>:upkeep:lock`
   and `…:upkeep:pool`.
4. **The out-of-turn flag per play** (§12.3). Every reader of
   `PendingCard.isOutOfTurnMaster` and of the seat's out-of-turn budget
   is checked against it.
5. **A seat vote derived from a card in play** (§12.3), source
   `table:<cardId>:<seat>`, in `pollingOptionsFor` and the tally.

No new event type (pool moves are `PoolGained` and `PoolBurned`).

### 12.7 Tests

One scenario file per card through `runTrace`, asserting the negative
space: the steal not offered on your own Museum; Bleeding the Vine not
offered on your own master, on an out-of-turn master or while locked;
Vox Senis's hand mode not offered on your own turn or outside a
referendum; Osric's burn not offered when stealth isn't needed or when
he isn't acting; Lutz silent in torpor and on a failed referendum. Each
card joins the fuzz decks.

### 12.8 Questions for the owner

1. **"Gain control" when a contest ends.** p. 17 turns the card face up
   in your unlock phase. I read that as gaining control of it again, so
   you gain 4. That makes a contest cost each holder 4 and give the
   winner 4 back. Is that right?
2. **A yielded contested Museum** burns nothing more, because control
   was lost when the contest began. Is that right?
3. **Vox Senis's vote** is each Methuselah's own vote, usable with no
   vampire, in blood hunts too ("each referendum"). Is that right?

**Answered (owner, 2026-12-18):** the design and all three readings are
approved as written ("Approve and build").

### 12.9 Built (0.13.27)

All five, as §12.1–§12.6 say. Tests: `tests/cards/malkavian-f8.test.ts`.

- **`onControlChanged`** now passes the seat losing control as a fourth
  argument; The Rack ignores it. **`onContested`** fires right after each
  `ContestBegan` of a permanent, and **`onContestWon`** right after a
  `ContestWon`. A yield fires neither.
- **The out-of-turn flag per play:** `CardHandler.outOfTurnMasterIn(mode,
  variant)` beside the per-card `isOutOfTurnMaster`. The play site
  computes one answer for the p. 9 budget, the master-action spend and
  the frame's flag, and the out-of-turn trifle's next-phase gain now reads
  the frame. Those were the only readers of the handler's flag. Vox
  Senis's hand mode is the play option with `variant: "hand"`
  (`play:Vox Senis:-:hand:<id>`).
- **The seat vote** is the `votePerSeat` static, read in
  `pollingOptionsFor` from every face-up permanent. `castVoteInto`
  already spent any unknown source once, so the tally needed no change.
- **Bleeding the Vine's upkeep** is the bespoke handler's
  `onControllerUnlock`, which fires after the unlock sweep, not a new
  spec clause: no second card prints it. The lock option is left out
  only when something kept the card locked. The bot has no card-specific
  policy: the generic choice scorer prices `pay: "pool"` by pool urgency,
  so a pressed seat locks and a comfortable one breaks the tie by seed.
- **High Museum's burns stop at the pool left**, so a seat at 2 pool burns
  2 and is ousted, never driven negative.
- **Fixture traps:** two players' copies of a unique location are
  contested, so the first Osric fixture's second Rack took Alice's Rack
  face down with it; and `BloodHuntCalled` is logged only when the hunt
  passes, so a blood hunt nobody votes in is found by its polling window.

## 13. Wave F10 — the odd ones out (built 0.13.28)

Three vampires. Two reuse statics already in the tree; the third adds one
granted-action arm. No kernel change, so no review section before code
(the F3–F6 practice). Tests: `tests/cards/malkavian-f10.test.ts`.

### 13.1 Gem Ghastly (G5) (200498)

"You and Gem can play cards requiring a Ventrue as if she were a
Ventrue." The hand play static `playsAsClan: { clans: ["Ventrue"],
controllerToo: true }` (`hand-play-design.md` §9.7 group 4), read by
`meetsClanAsThough` in `requirementRefusal` (her own cards) and
`controllerRefusal` (her Methuselah's masters).

- **[LSJ 20050119]: not for cards put into play other than by playing
  them.** The pool has four Ventrue cards besides Gem's own reach:
  Political Ally, Elder Kindred Network, Hostile Takeover and Uptown
  Hunting Ground (Ventrue Headquarters is a master whose clan icon is no
  requirement). None is reachable by a "put into play" path, so the
  ruling can't come up today. A future path that moves an ally or
  equipment without playing it must pass `ignoreRequirements` or check
  `m.clan` itself.
- **"Only for the effects of the card" [LSJ 20101013]:** Gem's clan stays
  Malkavian; nothing else reads the static.

### 13.2 Aleister Crowley (G5) (200043)

"Frenzy cards cannot be played on Aleister." Gotsdam's `noFrenzyCards`,
which every frenzy card's targeting already asks through
`barsFrenzyCards`.

### 13.3 Imogen (G2) (200631)

"Imogen can exchange one random card from the hand of your prey or
predator for one library card from that Methuselah's ash heap as a +1
stealth Ⓓ action." A new `grantedAction` arm, `ashSwapRandom`, beside
Lenelle's `ashExchange`.

- **Options:** one per (prey or predator, library card in their ash
  heap), only while that Methuselah holds a card. Burnt vampires in the
  ash heap are not library cards. Option id
  `act:Imogen (G2):<id>:granted:<id>:swap:<seat>:<card>`.
- **Directed** at that Methuselah through `announceEntryAction`'s
  `targetSeat`, so only their minions may block.
- **Resolution:** the hand card is drawn at random by the seeded RNG and
  goes to that Methuselah's ash heap; the named card goes to their hand.
  Not a discard, so no replacement draw.

**Readings built** (no rulings print on Imogen), **confirmed by the
owner on 2026-12-18**:

1. **Imogen's controller names the ash heap card, at announcement**, as
   Lenelle's are (p. 25). The hand card is random, so it is drawn at
   resolution.
2. **It is one exchange:** if the named card has left the ash heap, or the
   hand is empty by resolution, neither half happens.
3. **An empty hand, or no library card in the ash heap, means no option**
   for that Methuselah.

### 13.4 Found while building

- **Engine defects:** none.
- **Malkavian (Keepers of Tradition) reaches 100%** and joins the deck
  chooser (`libertine-ball-design.md` §5). It plays as **stalker** in
  `config/deck-playstyles.json`: a stealth bleed deck (Into Thin Air ×6,
  Kindred Spirits ×6, Spying Mission ×4, Veil the Legions ×4), the same
  style as Fifth Edition Malkavian. Its chooser line is the existing
  "Malkavian" one in `PRECON_STYLE`, looked up by deck name.
- **Two fixture lists went stale:** the playstyle table had no entry for
  the new precon, and the hand play test read Gem's static as an unbuilt
  vampire's. It now reads Philip van Vermeer IV, who prints the same
  clause.

## 14. Wave F9 — combat (built 0.13.29)

Four cards that act in combat. The owner approved building Mind Tricks's
new credit without a separate review (§5.2); this section is the record.
Imogen's three readings (§13.3) were confirmed on 2026-12-18.

### 14.1 Mind Tricks (101216)

"[dem] +1 stealth. [DEM] As above, with 1 optional maneuver or press
during the resulting combat if this vampire is blocked."

- **Basic:** `modifyStealth` 1.
- **Superior:** `modifyStealth` 1 and a new `actorCombatRider` field,
  `maneuverOrPress: 1`. When the block becomes combat it goes into a new
  combat-frame pool, `maneuverOrPress`. It lasts the whole combat.
- **One credit, either kind.** The range step offers `maneuver:credit`
  and the press step offers `press:continue` or `press:end` while the pool
  holds one. Spending it as a maneuver spends the press too, because they
  are the same credit.
- **Spent last.** Every other maneuver or press credit is spent first, so
  the flexible credit is never wasted on a choice a narrower credit could
  have paid for. This is the order `closeManeuvers` set for restricted
  credits.
- Maneuver and press bars (`maneuverBarred`, `pressBarred`) apply to it
  as to any credit.

### 14.2 Blessing of Chaos (100182)

"+1 stealth action. [dem] Put this card on this vampire. In combat,
opposing vampires cannot play cards requiring Dementation, Chimerstry,
Dominate or Presence. If this vampire attempts to block, the acting
vampire cannot play action modifier cards requiring any of those
Disciplines until the end of the action. [DEM] As above, and minions
cannot perform actions requiring any of those Disciplines directed at
this vampire."

- **The action:** `actionStealth` 1 and `attachSelf`, as Preternatural
  Strength does.
- **A new static, `bansDisciplineCards`** (`["dem", "chi", "dom", "pre"]`),
  read in `modeRefusal`, the one per-minion play gate. It bars a card when:
  1. a combat is live, the minion is a vampire, and the other combatant
     carries the static; or
  2. the minion is the acting minion of the live action, the card is an
     action modifier, and a minion that **attempted to block** this action
     carries the static.
- **"Attempts to block" is recorded at the attempt.** `notifyBlockDeclared`,
  the one place both block paths pass through, appends the blocker to a
  new action-frame list, `blockAttempters`. [LSJ 20080818]: the ban holds
  from the attempt to the end of the action, even if the block fails.
- **Superior:** the mode's statics add `untargetableByDisciplines` with
  the same four Disciplines (Aggressive Corpse's static). `untargetableBy`
  already reads it at every directed-action site.

### 14.3 Escaped Mental Patient (100661)

"Mortal with 1 life. 1 strength, 0 bleed. This ally can strike: hand
strike at +1 damage, aggravated; burn him at the end of combat if this
strike has resolved. This ally can enter combat with a minion as a Ⓓ
action."

- **The rush:** `rush: { targets: "minion" }`, as Amam the Devourer's.
- **The strike:** `ally.strike` gains three fields: `hand` (a hand
  strike, so `source: "hand"`, close range only, and allowed under
  "hand strikes only"), `handBonus` (+1 on his strength) and
  `burnSelfIfResolved`. `damage: null` means strength plus the bonus, as
  for a melee weapon. The plain hand strike is still offered beside it
  [ANK 20190717-2].
- **The burn:** a strike carrying `burnSelfIfResolved` puts its striker
  on a new combat-frame list, `burnAtCombatEnd`, when the strike
  resolves. `burnOneFightAllies` (Blood Brother Ambush's end-of-combat
  burn) burns that list too. A strike: combat ends from the other side
  stops his strike from resolving, so he is not burned [LSJ 20001127-2].
  A strike from another card is not his own strike, so it doesn't burn
  him [RTR 20020501].

### 14.4 White Lily (G4) (201467)

"Sabbat: Once each combat, before range is determined, White Lily can
equip with a weapon from your hand (requirements and cost apply as
normal). Black Hand."

- Fatima's ability, built for hand play (`hand-play-design.md` §12.5 path
  3b), is the same sentence. Its block in `handplay.ts` moves into one
  exported helper in `compile.ts`, `addCombatEquip`, and a new
  `permanent.combatEquip` spec field calls it. Fatima and Castiel call the
  same helper, so the two can't drift.
- Only while she is a combatant [ANK 20221021], once each combat, through
  the built `playFromHand` choice list, so requirements and cost apply.
  It isn't an action, so action cost cuts don't reach it.
- Tagged `blackHand`, as Mosfair is.

### 14.5 Readings to confirm

1. **Blessing of Chaos, "cards requiring" a banned Discipline:** a card
   whose requirement lists alternatives (for example [cel] or [pre]) is
   barred only when the vampire can't meet it without a banned
   Discipline. A card that requires two Disciplines together is barred
   when either is banned.
2. **Escaped Mental Patient, a dodged strike:** a dodge cancels the
   strike's effects (p. 33), but the strike still resolves, so he still
   burns. The burn is his card's effect, not the strike's.

**Both readings confirmed** (owner, 2026-12-18).

### 14.6 Found while building

- **Engine defect:** `untargetableByDisciplines` ("cannot be the target of
  directed actions requiring …", Aggressive Corpse) was passed the card's
  Disciplines in only two branches of `enumerateActionTargets`. Mind Numb
  (`actionStun`), the steal, diablerie and attach branches ignored it, as
  did the "Ⓓ put this card on any minion" enumerator (Enrage superior)
  and `enumerateRushTargets`. All of them pass it now. Aggressive Corpse
  is an ally, and most of those branches target vampires, so the gap only
  showed once a vampire could carry the static.
- **Engine defect:** Martinelli's Ring's "cannot have" gate covered only
  retainers and equipment, so a bearer could play an action card that
  puts itself on its actor (Blessing of Chaos). The gate in
  `requirementRefusal` now covers any card with an `attachSelf` onto its
  own actor. Mind Tricks is the bearer's own [dem] action modifier,
  barred as Confusion is [LSJ 20080212], and Escaped Mental Patient's
  rush can't target a bearer, as Muddled Vampire Hunter's can't. The
  Ring's pinned card list in `keepers-titles.test.ts` has all three.
- **Starter Kit Malkavian antitribu (Third Edition) reaches 100%.** At 5
  crypt and 43 library it stays out of the deck chooser, but it still
  gets a play style: **stalker** (Cloak the Gathering ×4, Lost in Crowds
  ×4, Kindred Spirits ×3).

## 15. Wave F11 — secret choices and changing seats

Written at 0.13.30 (2026-12-18). **Approved in full** (owner, 2026-12-18):
all six questions in §15.8 as written, with no privacy screen in hotseat.
Built at 0.13.31; what the build found is §15.9.

The three cards, from `data/vtes-raw.json`. KRCG has **no rulings** for
any of them (`src/cards/rulings.json` has no entry for 101153, 100800 or
100583), and the rulebook doesn't mention secret choices or changing
seats. So every reading below comes from the card text and the general
rules, and each is listed in §15.8.

| Card | Id | Decks | Text |
| --- | --- | --- | --- |
| Malkavian Game | 101153 | B×2 T×1 | "Play Rock-Paper-Scissors with another Methuselah. The winner steals 2 pool from the loser. Each time you tie, play again, but for 1 additional pool." |
| Game of Malkav | 100800 | F×1 | "Each other Methuselah secretly chooses a number between 1 and 5 inclusive; you choose a number between 1 and 6 inclusive. … Reveal the choices simultaneously. Each Methuselah gains the amount of pool they chose unless another Methuselah chose exactly 1 less than they did, in which case, they burn that amount of pool instead." |
| Dramatic Upheaval | 100583 | B×1 | "Choose another Methuselah. Successful referendum means you switch places with that Methuselah." |

### 15.1 What the tree has, checked at 0.13.29

- **Choices are asked one seat at a time.** A `ChoiceFrame`
  (`state.ts`) has one `seat`, and the engine loop asks that seat. Nothing
  holds an answer back from the other seats.
- **What a seat can see is decided in one place,** `redactFor`
  (`agent.ts`). It hides hands, piles and uncontrolled regions. It has
  nothing to hide an answer with, because no answer is secret today.
- **Peers never get the command history.** `PeerTransport.history` is
  `null` (`src/net/peer.ts`), so an option id holding a secret answer
  never reaches another player's machine. Only the host keeps it.
- **Seat order is the order of `state.seats`.** `preyOf`, `predatorOf`
  and `sequencingOrder` (`derived.ts`) all walk that array, and the next
  turn is `preyOf(state, tf.seat)` (`engine.ts`). Nothing reorders the
  array today.
- **Pool already moves by stealing.** Line Brawl's `actionStealPool`
  (`compile.ts`) takes `min(amount, victim's pool)` and emits
  `PoolBurned` for the victim and `PoolGained` for the thief.
- **Ousts already happen in batches.** The `oust` frame and `oustBatch`
  (`engine.ts`) oust every seat with no pool at once, and pay the 6 pool
  only to a predator who survives (p. 37).

### 15.2 The new kernel piece: a secret choice

One new frame, used by both games:

```ts
interface SecretFrame {
  kind: "secret";
  cardName: string;           // dispatch target, as ChoiceFrame
  cardId: CardInstanceId;
  key: string;                // "rps" or "number"
  round: number;              // Malkavian Game counts its ties here
  order: SeatId[];            // who answers, in sequencing order (p. 8)
  answers: Record<SeatId, string[]>;  // each seat's legal answers
  picks: Record<SeatId, string>;      // filled in as they answer
}
```

How it runs:

1. **The engine still asks one seat at a time** (architecture
   principle 3). It asks the first seat in `order` with no entry in
   `picks`. Its options are `choice:<Name>:<cardId>:<key>:<answer>`,
   the existing choice convention, with no `pass`: neither card lets a
   Methuselah decline.
2. **`redactFor` hides the other seats' picks.** It replaces every entry
   in `picks` that isn't the viewer's own with `"?"`. So a viewer sees
   *who* has answered, as at a real table where a hand is held out, but
   not *what*. This is the one change to the hidden-information boundary.
3. **Answering emits `SecretPicked { seat, cardId }`, with no value.**
   The log shows that a seat chose and nothing else. `wire.ts` needs no
   new mask for it, because it names no hidden card.
4. **When every seat has answered, the engine pops the frame and emits
   `SecretRevealed { cardId, key, picks }`** with every answer. Then the
   card's handler resolves.

What this doesn't need:

- **No change to `wire.ts` beyond declaring the two new events public.**
  Neither event shows a card.
- **No change to `PeerTransport`.** A peer only ever sees `redactFor`'s
  view and its own options.

What it does mean:

- **The host can still see the answers in its command history**, and can
  undo past them. That's already true of hidden hands: the host holds the
  real game. Nothing new is exposed to the other players.
- **In hotseat, every answer is made on one screen.** The hands are
  shown the same way today, so this design adds no privacy screen. See
  §15.8 question 2.
- **The bots see only their own picks**, because they search
  `redactFor(state, seat)`. A bot answers a secret frame by policy
  (§15.6), not by search, so the SearchAgent never has to model a `"?"`.

### 15.3 Malkavian Game (master)

- **Played in the master phase**, like any master with no ⚡ symbol. At
  play, the player chooses another standing Methuselah, carried as a seat
  param on the play option.
- **Each round raises a `SecretFrame`** with `key: "rps"` and two seats:
  the player, then the chosen Methuselah. Answers are `rock`, `paper` and
  `scissors`.
- **On the reveal:** rock beats scissors, scissors beats paper, paper
  beats rock. The winner steals the stake from the loser, the way Line
  Brawl does: `min(stake, loser's pool)`, then `PoolBurned` and
  `PoolGained`.
- **On a tie, the frame is raised again** with `round + 1`. The stake is
  `2 + ties so far`: 2, then 3, then 4. Each round's answers are hidden
  again until both are in.
- **A loser left with no pool is ousted** by the normal `oust` frame. No
  new oust path.
- **There's no cap on ties.** The card prints none, and the rules don't
  speak, so none is added (owner ruling 2026-11-29: no house rules where
  the rules speak; here they don't, so the card's own words stand).

Readings, in §15.8:

- **The stake grows by 1 for each tie,** so it adds up: 2, 3, 4. "Each
  time you tie, play again, but for 1 additional pool" reads as one more
  pool for every tie, not one more in total.
- **Stolen pool can oust.** The "stops at `pool − 1`" rule is for pool
  GIVEN or BID as an effect. A steal is neither, and Line Brawl already
  takes a Methuselah's last pool.

### 15.4 Game of Malkav (master)

- **Played in the master phase.** It raises one `SecretFrame` with
  `key: "number"`, over every standing Methuselah, the player first.
  The player's answers are 1–6; everyone else's are 1–5.
- **On the reveal, each seat's result is worked out before anything
  moves.** A seat that chose *n* burns *n* if any OTHER seat chose
  exactly *n − 1*. Otherwise it gains *n*. A seat that chose 1 always
  gains, because nobody can choose 0.
- **Then every change happens at once:** all the `PoolGained` and
  `PoolBurned` events together, each burn capped at the seat's pool.
  Then one `oust` frame for every seat left with no pool, so
  `oustBatch` applies the p. 37 exception: a Methuselah ousted at the
  same time as their prey gets the victory point but not the 6 pool.

Readings, in §15.8:

- **"Another Methuselah" means anyone else at the table,** not only a
  neighbour.
- **Two seats that choose the same number don't affect each other.**
- **The burns are simultaneous,** so the order the seats are listed in
  changes nothing.

### 15.5 Dramatic Upheaval (political action)

- **The terms are one standing Methuselah other than the caller,**
  offered as `terms:<seat>`. The referendum runs as normal.
- **On success, a new event, `SeatsSwitched { a, b }`, swaps the two
  entries in `state.seats`.** Nothing else moves: each Methuselah keeps
  their pool, victory points, hand, library, ash heap, minions and cards
  in play. The Edge stays where it is.
- **Everything derived from seat order follows by itself:** prey,
  predator, sequencing order, block order and whose turn is next.
- **The current turn stays with the acting Methuselah.** When it ends,
  the next turn goes to their NEW prey. For example, at a table seated
  A B C D E, A calls it on C during A's turn. The order becomes
  C B A D E, so D takes the next turn, then E, C, B and A.
- **In a two-player game the swap changes nothing,** because each is the
  other's prey and predator. The card still plays.

What has to be checked when it's built, because these places read seat
POSITION and would go wrong after a swap:

- **Seat colours.** `seatColorFor` (`src/ui/chain.ts`) colours a seat by
  its index in `state.seats`, so two players would swap colours. A colour
  must follow the Methuselah: colour by the seat's place in the starting
  order instead.
- **The stats page.** `src/ui/stats.ts` walks a seat list to find each
  oust's predator. After a swap that list is out of date, so the credit
  for an oust could go to the wrong player.
- **The table layout.** `src/ui/render.ts` turns the table to put the
  local seat first. That one is correct as it is: the seats really have
  moved.
- **Any seat id saved from `preyOf` or `predatorOf`.** An effect that
  named "your prey" when it was played keeps naming that Methuselah,
  because it chose a Methuselah, not a position. The build has to grep
  for every place that stores the result and check each is a choice
  made at play, not a position read later.

Reading, in §15.8: **"switch places" means seating positions.** It moves
no cards and no pool.

### 15.6 The AI

As approved in §5.1 answer 4. All of it is policy, not rules, so it can
be refined later. Every random draw uses the bot's own seeded RNG, never
the game's.

- **Malkavian Game:** each round, a uniform random pick of rock, paper or
  scissors. A bot plays the card on the standing Methuselah with the most
  pool, and only while its own pool is above the current stake, so
  `selfOustGuard` keeps holding.
- **Game of Malkav:** for each number *n* it may choose, the bot assumes
  every other seat picks uniformly from its range. Then *q(n)* is the
  chance that at least one other seat picks *n − 1*, and the expected
  value is *n·(1 − q) − min(n, pool)·q*. The bot drops any *n* that could
  oust it, then takes the best, breaking ties at random. Choosing 1 never
  burns, so there's always a safe answer.
  - At a 4–5 seat table this nearly always picks 1 or 2. That's what the
    expected value says under this assumption. A bot that guesses what
    other bots will pick would be a later refinement.
- **Dramatic Upheaval:** a bot calls it only when the swap gives it a
  prey with less pool than its current prey. It votes FOR a Dramatic
  Upheaval only when it's one of the two seats and the swap gives it a
  weaker prey. Otherwise it votes AGAINST.

### 15.7 Tests (when it's built)

- **Secret frame:** a seat's `redactFor` view shows its own pick and `"?"`
  for every other pick. Every other seat's view shows `"?"` for that pick,
  so the negative space is checked from each side. The `SecretPicked`
  event carries no value, and `SecretRevealed` comes only after the last
  answer.
- **Malkavian Game:** each of the 9 answer pairs; a tie raises the stake
  to 3 and then 4; a steal capped at the loser's pool ousts them; and the
  third Methuselah is never asked.
- **Game of Malkav:** the player's range is 1–6 and everyone else's 1–5.
  A chain such as 1, 2, 3 gives gain 1, burn 2, burn 3. Two seats on the
  same number both gain. A seat and its prey ousted together give the
  victory point and not the 6 pool.
- **Dramatic Upheaval:** prey, predator and the next turn after a swap.
  The caller can't choose themselves or an ousted seat. A failed
  referendum moves nothing. Seat colours follow the Methuselah.
- **Fuzz:** all three cards go in the fuzz decks, and the walker gets a
  rule to answer a secret frame.

### 15.8 Questions for the owner

1. **The secret-choice design (§15.2):** ask one seat at a time, hide
   other seats' picks in `redactFor`, show only that a seat has chosen,
   and reveal everything in one event. Approve?
2. **Hotseat:** no privacy screen for a secret choice, the same as hands
   today. Recommended: no screen. The alternative is a "pass the
   device" screen before each secret answer in hotseat games.
3. **Malkavian Game:** the stake adds up with each tie (2, 3, 4), there's
   no tie cap, and stolen pool can oust.
4. **Game of Malkav:** "another Methuselah" is anyone else at the table,
   seats on the same number don't affect each other, and every gain and
   burn happens at once, with one oust check after.
5. **Dramatic Upheaval:** "switch places" swaps seating positions only.
   The current turn stays with the caller, and the next turn goes to the
   caller's new prey. Seat colours follow the Methuselah, not the
   position.
6. **The AI policies in §15.6.** In particular, the Game of Malkav bot
   will nearly always choose 1 or 2 at a full table.

### 15.9 Built (0.13.31)

As designed, with these details:

- **Option ids** use the keys `secret.rps` and `secret.number`, for
  example `choice:Malkavian Game:<card>:secret.rps:rock`. Each secret
  answer carries `secret: "1"` and `rivalRanges` (how many answers each
  other seat has), which only the bots read.
- **The command log was a second leak.** `redactFor` passed
  `commandLog` through whole, and an answer's option id names it. It now
  replaces another seat's answer to an open secret frame with `?`. A
  tie in Malkavian Game re-asks under the same prefix, so an earlier
  round, already revealed, is masked in the log too. That over-masks and
  never leaks. Peers were never at risk: `wire.ts` sends them no command
  log.
- **The search agent answers a secret pick by policy**, never by
  lookahead. Every other decision searches as before.
- **At three seats the Game of Malkav bot picks high** (6 as the
  player), because with two rivals q(n) is 0.36 for every n from 2 up,
  so the value climbs with n. At four or five seats it picks 1. That's
  the §15.6 formula, as approved.
- **The fuzz can't reach these cards.** It deals one copy of each into a
  long library. `malkavian-f11.test.ts` runs its own seeded random walk
  with all three in hand, and asserts that both kinds of reveal and a
  swap happen.
- **Seat colours and the stats predator walk** read the starting
  seating through `startingSeatOrder` (`derived.ts`), which undoes every
  `SeatsSwitched` in the log.
- **Three precons reach 100%:** Malkavian antitribu (Black Hand) and
  (Third Edition) join the deck chooser; Malkavian (First Blood) is
  complete but too small for it (6 crypt, 49 library). All three play as
  **stalker**. The two antitribu decks share one new-game line, keyed by
  their shared name; First Blood's "Malkavian" already had Fifth
  Edition's.

**Bundle F is complete.**
