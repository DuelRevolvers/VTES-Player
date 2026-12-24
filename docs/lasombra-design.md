# Bundle G — Lasombra and Kiasyd

Status: **BUILT, waves G1 to G11** (December 23, 2026; §8). The owner opened the bundle and said to use the recommended answer on each
open question, so §5 records the answers that the waves use.

Line numbers are from the working tree at 0.13.79 plus the uncommitted
wave 138 work. Search for the symbol if a line has moved. Waves D7 and D8
and Bundle E are built before this bundle, and "from E2" means that wave of
`docs/tzimisce-design.md`.

## 0. The decks and what is left

Bundle G is three legacy precons. They miss 28 vampires and 36 library
cards. Eight vampires print no ability and come in free with the clan
opening (§0.2), and wave D7 builds Flak Jacket. That leaves **55 cards to
build**: 20 vampires and 35 library cards.

| # | Deck | Set | Size | Now | Copies left |
| --- | --- | --- | ---: | ---: | ---: |
| P | Parliament of Shadows | Sabbat Preconstructed | 12 + 77 | 62% | 34 |
| W | Lasombra | Sabbat War | 12 + 77 | 61% | 35 |
| K | Kiasyd | Heirs to the Blood | 12 + 77 | 45% | 49 |

"Now" counts crypt and library copies together. The V5 decks also use the
name "Lasombra", so everything that names deck W uses the set too (§6).

Card text is from `data/vtes-raw.json`, and rulings are from
`src/cards/rulings.json`. Page numbers are the printed page numbers of the
Fifth Edition rulebook.

### 0.1 Obtenebration is already open, and Mytherceria has no master

- **Obtenebration (`obt`)** came in with the Tremere antitribu opening. It's
  in `DISCIPLINES` (`src/engine/state.ts:206`), and Shadow Play and the
  Obtenebration master are built. This bundle adds nothing for it except
  cards.
- **Mytherceria (`myt`)** is new to the pool. No "Master: Discipline" card
  for it was ever printed, so there is none to build.

Every place that a new Discipline touches:

| Place | Change |
| --- | --- |
| `DISCIPLINES` (`state.ts:206`) | Add `"myt"` in wave G1, because Dame Hollerton has it. `tests/cards/burn-the-equipment.test.ts:112` guards it, and Vial of Elder Vitae reads it. |
| `tests/cards/discipline-cards.test.ts`, "§0: exactly the Disciplines the pool actually requires" | The last assertion expects no required Discipline to lack a master. The first Mytherceria library card (Stone Travel, wave G3) breaks it. Expect `["myt"]`, and give the reason above in the comment. |
| `ALL_DISCIPLINES` (`state.ts`), `DISCIPLINE_NAMES` (`src/cards/catalog.ts:144`) | None. Both already have `myt`. |
| Icons (`src/ui/discicons.ts`) | None. It builds the KRCG address from the code. Look at the icon once in the running app. |
| AI | None. It has no Discipline or card names (owner rule). |
| `"nec"` | Luca Italicus and Pherydima have Necromancy. Wave E4 adds the code. If G1 or G2 is built first, add it there. |

Every place that a new clan touches:

| Place | Change |
| --- | --- |
| `config/crypt-groups.json` | The three entries in §0.2, and a sentence in `note`. |
| `CLANS` (`state.ts:161`) | Add `"Kiasyd"` (G1) and `"Pander"` (G2). `tests/cards/clan-vocabulary.test.ts` and `referendum-terms.test.ts:121,324` guard it. Consanguineous Boon then offers both clans. |
| `ALL_CLANS`, clan icons | None. |
| Generated files | `npm run cards:registry`, then `docs/card-status-by-set.md` (`src/cards/CLAUDE.md`). |

### 0.2 The clan opening

Add to `open` in `config/crypt-groups.json`:

```json
{ "clan": "Lasombra", "groups": [2, 4, 5] },
{ "clan": "Kiasyd", "groups": [4] },
{ "clan": "Pander", "groups": [2] }
```

**Put the Pander line in wave G2, with Mitchell.** Every group 2 Pander
prints an ability, so the opening admits nobody by itself, and
`tests/cards/pool-widening.test.ts:65` requires each open clan and group to
admit someone.

The `isWhole` gate (`scripts/build-registry.mts`) admits exactly these 12:

- **In these decks (8):** Cameron, Ignacio, and Ramiro (Lasombra 2); Andrew
  Emory, Black Wallace, and Lord Vauxhall (Lasombra 4); Percival
  (Lasombra 5); Dame Hollerton (Kiasyd 4).
- **Not in these decks (4):** Aaron Duggan, Cameron's Toady (Lasombra 2);
  Guido Lucciano (Lasombra 2); Lucy Markowitz (Lasombra 4); Melinda
  Galbraith (Lasombra 4, cardinal).

These stay out:

- **Onaedo and Otieno (Lasombra 4)** are Laibon, which `excludeSects` bars.
- **22 ability vampires outside the decks.** Lasombra 2: Ambrosio Luis
  Monçada, Lucita (ADV), Talley. Lasombra 4: Alicia Cortez, Conrad Adoula,
  Giangaleazzo, Leila Monroe, Paulo de Castille. Lasombra 5: Appius Claudius
  Corvus, Badr, Claudia, Saul Meira. Pander 2: Angela Decker, Basil,
  Christine Boscacci, Gillian Krader, Huang, Jimmy Dunn, Lena Rowe, March
  Halcyon, Rex, Royce.

### 0.3 Inert checks

Every card here has something in the pool to work with:

- **Covincraft, Song of Pan, Zaire River Ferry, Political Struggle, and
  Political Seizure** need a Kiasyd or a Lasombra. The openings supply them.
- **Song of Pan's "changeling allies"** has no ally today (Childling Muse is
  a retainer). Mylan Horseed is the first.
- **Fae Contortion's cancel** has Immortal Grapple and Mighty Grapple.
- **Autonomic Mastery's "non-wraith"** excludes six pool cards, such as
  Vengeful Spirit and Spectral Servitor.
- **Goblinism's haven** has Body Bag, Communal Haven: Temple, Secure Haven,
  and Zaire River Ferry.
- **Vicissitude Poisoning** needs a Tzimisce who plays Vicissitude cards.
  Bundle E supplies both.
- **Absorb the Mind's steal** has 20 Discipline masters to take.

Several pool cards become live with these clans: The Path of Night, Phased
Motion Detector, Acheron Vortex, Elysian Fields, Political Hunting Ground,
and Salinger's rush.

### 0.4 Hand-play tests that name these cards

Hand play deals only unbuilt cards, so a card that's built leaves it, and
each test that uses the card there needs another example. Hand play also
already built much of the engine work below (marked "HP").

| Wave | Tests in `tests/cards/` |
| --- | --- |
| G1 | `hand-play-carolina-valez`, `hand-play-after-combat`, `hand-play-mictlantecuhtli`, `hand-play-unblocked`, `hand-play-vampire-audit` (Carolina); `hand-play-vampires` (its fixture takes the first crypt entry by id, which D1 broke) |
| G2 | `hand-play-costs` (Mitchell), `hand-play-political-placing` (Pander) |
| G3 | `hand-play-party` (Shroud of Night), `hand-play-timing` (Blanket of Night), `hand-play-self-placing` (Vaulderie) |
| G4 | `hand-play-modifier-placing` (Darksight), `hand-play-political-placing` (Lucita) |
| G5 | `combat-ends-resolution`, `keepers-combat`, `hand-play-after-combat`, `hand-play-unblocked` (Oubliette, Shadow Body) |
| G7 | `hand-play-modifier-placing` (Darkness Within) |
| G8 | `hand-play-allies` (Mylan, Jake, Nocturn) |
| G9 | `hand-play-timing` (Covincraft) |
| G10 | `hand-play-blind-spot`, `hand-play-library-look`, `hand-play-restrictions`, `hand-play-timing`, `tests/engine/hand-play-fuzz` (Blind Spot); `hand-play-fetch` (Goblinism) |
| G11 | `hand-play-shakar` (Legacy of Caine, Vicissitude Poisoning) |

Oubliette is the only subject of `hand-play-after-combat.test.ts`. If no
unbuilt card prints the same clause, move the engine cases to the built card
and keep one reader case on the catalog text.

## 1. The cards, by mechanic

"Built?" says what exists. Each wave's tests go through `runTrace`
scenarios, and each card joins the fuzz decks (`tests/engine/fuzz-game.ts`;
vampires in `tests/engine/fuzz.test.ts`).

### Wave G1 — the Lasombra and Kiasyd opening (6, plus the 12 free)

**BUILT** (December 23, 2026; §8.1). All data.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Carolina Vález (G5), archbishop | P×2 | Immune to damage from allies and retainers. | HP: `immuneToDamageFrom` (`state.ts:1513`), read by `immuneToDamage` (`derived.ts:975`). |
| Charles Delmare (G5), cardinal | P×2 | One optional press each combat. | `flatCrypt` with `pressPerCombat: 1` (Aidan Lyle, `cards.ts:22572`). |
| Ermenegildo, The Rake (G4) | K×1 | Black Hand. | `cryptPerm` with `tags: ["blackHand"]` (Mosfair, `cards.ts:23332`). |
| Lisette Vizquel (G2), bishop | W×1 | +1 intercept during diablerie actions. | `condCrypt` with `actionKinds: ["diablerize"]` (`state.ts:759`). |
| Omme Enberbenight (G4), priscus | K×1 | Cards requiring Mytherceria cost 1 less blood. | Jann Berger's line (`cards.ts:23566`) with `["myt"]`, as Meshenka in E1. |
| Roderick Phillips March (G4) | K×1 | While he's ready, your minions get +1 stealth on equip actions. | A controller aura with `whileHolderReady` and two conditional lines, as Unlicensed Taxicab has: `actionCardTypes: ["equipment"]` for a card, and `actionKinds: ["equip"]` for taking equipment from another minion (`state.ts:1878`, `cards.ts:23536`). |

**Rulings.** Carolina is also immune to an ally's damage outside combat,
such as in the unlock phase [ANK 20210228], and unpreventable damage isn't
inflicted either [LSJ 20010627] [LSJ 20010629] [LSJ 20090304-1]. Ermenegildo
keeps Black Hand if his sect changes [LSJ 20070322] [ANK 20180807].

**Tests.**

- **The opening:** the admitted set is exactly the 12 names in §0.2. Onaedo,
  Otieno, and Claudia are absent. No Pander is admitted yet.
- **Carolina:** a hand strike by an ally and Raven Spy's damage inflict
  nothing. A vampire's strike does.
- **Charles:** one press, once each combat, and again in the next combat.
- **Lisette:** +1 against a diablerie. **No** bonus against a rescue, a
  bleed, or a combat that ends in diablerie without an action.
- **Omme:** a Mytherceria mode costs 1 less, never below 0. The Obtenebration
  mode of the same card costs full price. An *effect's* blood isn't reduced.
- **Roderick:** the bonus applies to an equip card and to taking equipment
  from your own minion. **No** bonus on a recruit action, for another
  Methuselah's minions, or while he's in torpor.

### Wave G2 — vampires who pay, and the Pander opening (6)

**BUILT** (December 23, 2026). §8.2 lists what differs from this section.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Mitchell, The Headhunter (Pander G2) | W×1 | Rescuing him costs 1 more blood. | New: a surcharge on the rescued vampire. |
| Isanwayen (Kiasyd G4) | K×2 | Ready in your master phase: lock him for +1 master phase action. Rescuing him costs 1 more blood. | `gainMasterActions` (`engine.ts:9345`). The surcharge is shared. |
| Pherydima (Kiasyd G4), bishop | K×1 | In your discard phase, burn 1 pool to unlock her. | `unlockForEdge: "discardPhase"` (Emily Carson, `cards.ts:22548`; `compile.ts:18840`) is the shape. New: a pool price. |
| Francisco Domingo de Polonia (G2), archbishop | W×1 | Once each turn, burn 1 blood for +1 bleed for the current action. | `stealthGrant` (`spec.ts:4820`) is the shape for blood spent during an action. New: a bleed twin with `oncePerTurn`. |
| Virginie, Prodigy (G4), bishop | K×1 | During an action, burn 1 blood for +1 bleed. | The same, with no limit. |
| Angelica, The Canonicus (G2), cardinal | W×1 | Discard X master cards for +X intercept. | `discardFor` with `when: "anyAction"` (`spec.ts:4539`). New: several cards at once, intercept only. |

**The surcharge.** The rescue price is computed in three places: the offer
(`engine.ts:13892`), the action toll check (`engine.ts:13970`), and the
payment (`engine.ts:12203`). All three call `rescueDiscountFor`
(`derived.ts:2223`). Put the surcharge into one helper there and have the
three sites split its total. The extra blood can come from either vampire,
because the split applies to the action's cost "regardless of who pays"
[PIB 20110918] (p. 23). Today the option id carries the actor's share of a
fixed 2. Keep those ids for a price of 2, so that saved games replay.

**Francisco and Virginie** can do this only during a bleed action, before it
resolves [LSJ 19970718] [ANK 20231124]. The bonus comes from a crypt card, not an action
modifier, so it doesn't use the one "(limited)" bonus (p. 20).

**Angelica** can do this once for each action, only if she needs intercept,
and can get more than she needs [LSJ 20010111]. All the cards go at once
[LSJ 19981005]. Ask for the cards in one choice window, then discard the set
and replace the cards together. Don't offer one option per subset.

**Tests.**

- **Mitchell:** a rescue costs 3 in total, and each legal split is offered.
  With 0 blood on him, the actor pays 3. **Not** offered to an actor with 2.
  Leaving torpor by himself still costs 2. A rescue by a card effect
  (Root of Vitality, E6) costs nothing extra.
- **Isanwayen:** **not** offered while he's locked or in torpor, in another
  Methuselah's master phase, or in your minion phase.
- **Pherydima:** offered in your discard phase only, while she's locked, in
  torpor too (no "ready" is printed). **Not** offered when unlocked.
- **Francisco:** **not** offered twice in a turn, on another minion's bleed,
  on a non-bleed action, or at 0 blood. It stacks with Conditioning.
- **Virginie:** offered again after each use, until she has no blood.
- **Angelica:** **not** offered when she isn't blocking, when her intercept
  is enough, a second time in the action, or with no master card in hand.

### Wave G3 — stealth and failed blocks (6)

**BUILT** (December 23, 2026). §8.3 lists what differs from this section.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Shroud of Night | P×4 W×1 | [obt] +1 stealth, not during a bleed. [OBT] +1 stealth. | Data: `modifyStealth` and `notDuringBleed`. |
| Shroud of Absence | P×4 K×1 | [dom][obt] +1 stealth. [DOM][OBT] also strike: combat ends in the first round if blocked. | New: `combatEndsStrike` on `actorCombatRider` (`spec.ts:181`). `blockerCombatRider` has it (Night Terrors, `cards.ts:18316`). |
| Blanket of Night | P×2 K×1 | [obt] +1 stealth. [OBT] another ready vampire of yours locks to make a block attempt fail. | `failBlockAttempt` (`spec.ts:312`) with `byOtherUnlockedVampire` (`compile.ts:7703`). New: `lockSelf`. |
| Tenebrous Form | P×2 | [obt] +1 stealth. [OBT] also, minions without Obtenebration burn 1 blood to try to block; allies can't. | Data: `blockCost` (`spec.ts:490`) with `payWith: "blood"`, which already bars allies (`derived.ts:2316`), and `exemptDiscipline: "obt"`. |
| Stone Travel | K×6 | [obt] burn 1 blood for +1 stealth. [myt] +1 stealth. [MYT] also, you can cancel the combat if blocked. | New: `bloodCost` on `modifyStealth`, and the promise to cancel. `cancelCombat("actionBlocked")` (`engine.ts:11268`) is built. |
| Vaulderie | W×2 | Needs a ready archbishop, priscus, cardinal, or regent. Put it on the acting vampire; burn it when a Sabbat vampire tries to block, and the attempt fails. | `attachSelf`, and Circumspect Revelation's blocker filter (`cards.ts:22022`). New: that effect as an ability of a card in play. |

**Stone Travel.** The blood is an effect, not a cost: reducers don't change
it, and without the blood the card can't be played [ANK 20210226]. Aura
Absorption and Folderol use the same rule (G4), so add `bloodCost` to all
three `modify…` effects now. At superior, record the promise on the action
frame. Ask in the first window of the combat that the block produced, where
Clan Loyalty asks (`compile.ts:7248`). The action stays blocked and fails.

**Rulings.** Only the acting minion's controller can play Blanket's superior
[LSJ 19990425], and different vampires can each play a copy in one action
[ANK 20200515]. If Tenebrous Form is played during an attempt, the blocker
can withdraw and pay nothing [LSJ 20031121-2].

**Tests.**

- **Shroud of Night:** basic **not** offered during a bleed; superior is.
  **Not** offered without a need for stealth (p. 26).
- **Shroud of Absence:** needs both Disciplines at the level. The strike is
  offered in round 1 to the acting vampire. **Not** in round 2, to the
  blocker, or if the action isn't blocked.
- **Blanket:** superior **not** offered to the acting vampire, a locked
  vampire, another Methuselah, or without a block attempt. The vampire is
  locked afterward, and that blocker can't try again. A second blocker can.
- **Tenebrous Form:** an ally can't try to block. A vampire with `obt` pays
  nothing. A vampire with 0 blood can't try.
- **Stone Travel:** [obt] **not** offered at 0 blood, and Omme pays the full
  1. After [MYT] and a block, the option is there once. If it's used, there's
  no combat, the action fails, and the blocker stays locked. If it's
  declined, combat goes on. **Not** offered after [myt] or [obt].
- **Vaulderie:** **not** offered to a bishop, against an ally, a non-Sabbat
  vampire, or an action of another minion.

### Wave G4 — intercept, and cards with two Disciplines (6)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Aura Absorption | K×4 | Reaction: [aus] burn 1 blood for +1 intercept, or [myt] +1 intercept. Modifier: [MYT] +1 stealth. | `modifierOrReaction` with `role` (Murmur of the False Will, `cards.ts:16772`) and `bloodCost` from G3. |
| Folderol | K×2 | [aus] burn 1 blood to reduce a bleed against you by 1. [myt] reduce it by 1. [MYT] a bleed against any Methuselah. | `modifyBleed: -1` with `bleedTargetsYou` (`compile.ts:355`). At superior, use `onlyDuringBleed` instead. |
| Fae Contortion | K×3 | [myt] cancel a grapple card as it's played, unpaid. [obt] or [myt] maneuver. [MYT] +1 stealth. | `cancelCombatCard` with `keywords: ["grapple"]` (Disengage; `spec.ts:1590`) and `compileModifierOrCombat` (`compile.ts:23509`). |
| Eyes of the Night | W×2 | [obt] +1 intercept. [OBT] also 1 maneuver or press if this vampire blocks. | New: `maneuverOrPress` on `blockerCombatRider`. The acting side has it (Mind Tricks, `cards.ts:19195`). |
| Darksight | W×2 | [obt] +1 intercept. [OBT] also, if it blocks, put it on the acting minion: −1 stealth when bleeding you. Any minion burns it, +1 stealth. | `attachToActorOnBlock` (`engine.ts:9943`) and `vulnerableTo`. New: stealth that depends on the bleed's target. |
| Lucita (G2), Independent | W×1 | Younger Sabbat vampires get −1 intercept against her. | `opposingInterceptPenalty` (`state.ts:1556`) is a union of filters. New: an `all` filter that needs both "younger" and the sect. |

**Two modes at one level.** Fae Contortion has two [myt] modes and one [obt]
mode at basic. Give each a `variant`, as Invigorate does (`cards.ts:6822`).
E2's fix that a dual card is priced as the type it's played as covers all
three dual cards here, because Omme's discount and any combat-only price
must read the mode.

**Rulings.** A card with two Disciplines requires only the one it's played
with, and counts as requiring either in the hand, library, and ash heap
[LSJ 20011204-3] [PIB 20130704]. Fae Contortion's cancel must be used at once,
as the grapple is played [LSJ 20061207] [LSJ 20061013]. A canceled
card still counts as played [ANK 20190104] [LSJ 19980212], and its "do not
replace" clause is canceled too [LSJ 20080630] [LSJ 20011023]. Darksight goes
to the ash heap when played. If it leaves the ash heap before the block, it
isn't attached [ANK 20220805]. Folderol's superior follows the sequencing
rules [ANK 20200607].

**Tests.**

- **Aura Absorption:** the stealth mode is **not** offered to a reacting
  vampire, and the intercept modes are **not** offered to the acting one.
- **Folderol:** basic **not** offered on a bleed against another Methuselah;
  superior is. **Not** offered to the acting Methuselah, or on a bleed that's
  already 0.
- **Fae Contortion:** cancels Immortal Grapple, and the opponent pays
  nothing and can choose again. **Not** offered against a non-grapple card,
  against your own card, or to a vampire with only [obt].
- **Eyes of the Night:** one credit, spent as either. **Not** both.
- **Darksight:** −1 applies to a bleed of the reactor's controller only,
  **not** to other actions or other targets. It follows the bleed if the
  target changes. **Not** attached if the block fails.
- **Lucita:** a younger Sabbat vampire has −1. A younger Camarilla vampire,
  an older Sabbat vampire, and an ally don't.

### Wave G5 — shadow strikes (5)

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Arms of the Abyss | W×3 | [obt] dodge. [OBT] also 1 additional strike (limited). | Data: Arms of Ahriman's superior (`cards.ts:10652`). |
| Shadow Strike | W×2 | [obt] strength ranged, 1 maneuver. [OBT] also 1 press. | Data: `strikeHandBonus` (`spec.ts:854`) with `bonus: 0`, `ranged: true` (Earthshock), and its `riders`. |
| Entombment | W×1 | [obt] burn the opposing ally. [OBT] send the opposing vampire to torpor. | `strikeIncapacitate` (`spec.ts:1343`): `vampireOnly` (Coma) for the superior. New: `allyOnly`. |
| Shadow Body | P×3 W×2 | [obt] combat ends. [OBT] also, if blocked on a non-bleed, non-political action, it continues as if unblocked. | `afterCombatEnds.continueAction` (Torrent, `cards.ts:13987`). New: the action condition. HP has the check (`unblockedHolds`). |
| Oubliette | P×3 W×1 K×3 | [obt] combat ends. [OBT] also, the opposing minion burns 1 blood or life after combat ends, at any range. | HP: the `burnWindow` rider (`engine.ts:5520`), with its dodge and new-combat rules. New: a rider kind `burnBlood` that applies by itself. |

**Oubliette.** Add `burnBlood` to `AfterCombatRider`, `ON_OPPOSING_MINION`
(`engine.ts:373`), and `NEW_COMBAT_FATE` as `lost`. Those tables already
encode the rulings: nothing burns if the strike is dodged [LSJ 19980526]
[RTR 20041202], or if a new combat starts [RTR 20020501] [LSJ 19980109]. It
isn't damage [LSJ 20080226], and the loss comes after combat, so it doesn't
set off Taste of Vitae or Anathema [LSJ 20031123].

**Shadow Body.** The five rulings match Torrent's built behavior: lost if
combat continues, not after a rush [RTR 19970630], and those who declined to
block get no second chance [ANK 20190116]. The action card must still be in
the ash heap for it to return to play [LSJ 20070808-1].

**Entombment** works at close range only [LSJ 20000110]. The vampire goes to
torpor wounded [LSJ 20090622-2]. **Shadow Strike's** maneuver can be used
only if the strike can be [LSJ 20021028], and the press only in the current
round [TOM 19960521].

**Tests.**

- **Oubliette:** 1 blood from a vampire, 1 life from an ally (burning it at
  1), and nothing at 0, at long range too. **Nothing** if dodged, on
  [obt], or after Psyche!.
- **Shadow Body:** a blocked hunt, recruit, or equip action continues. A
  blocked bleed and a blocked vote **don't**. **Not** for the blocker.
- **Entombment:** basic **not** offered against a vampire, and superior
  **not** against an ally. Neither lands at long range.
- **Arms of the Abyss:** **not** offered the extra strike after another
  limited additional strike.
- **Shadow Strike:** reads strength at resolution (+1 from an attached card).

### Wave G6 — strikes that a card gives each round (5)

**BUILT** (December 23, 2026). §8.6 lists what differs from this section.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Antón de Concepción (G4), archbishop | P×2 | 1 optional maneuver in the first round of combat. | `roundManeuvers` (`state.ts:4491`) is filled from a card's rider (`engine.ts:6127`). New: a static that fills it at combat start. |
| Aurora Van Brande, Paladin (G2) | W×1 | Can strike: 1R damage. | `rangedDamageStrike` (`state.ts:1357`). |
| Luca Italicus (G4), archbishop | P×2 K×1 | Once each round after the first, can strike: 2R damage. | The same. New: `fromRound: 2`, `oncePerRound`. |
| Lord Leopold Valdemar (G5), priscus | P×2 | Can strike, ranged: steal 2 blood or life (as blood). | `strikeStealBlood` (`spec.ts:1345`). New: the standing form. |
| Tinglestripe | K×2 | A weapon, once each round. [myt] 2R damage. [MYT] or 1R damage with 1 maneuver each combat. | `weaponStrike` (`handlers.ts:1464`) holds one strike. New: several profiles, each with a level. |

**One "granted strike" shape.** E4 adds a crypt strike that costs blood
(Laika) and `markUsedThisRound`; E9 adds "once each round" to a steal strike
(Kraken's Kiss). Extend that shape with `fromRound` and a steal amount, and
don't add a second one. The `rangedDamageStrike` offer is inside a function
that returns early unless the card has an `attachSelf` grant
(`compile.ts:21206`), so a crypt static isn't offered until that gate also
reads `spec.permanent.statics`.

**Rulings.** Stolen life becomes blood, and blood above capacity drains
(p. 33). Tinglestripe's maneuver can be used only if the weapon strike can be
[LSJ 20021028], so it commits the strike to the 1R profile.

**Tests.**

- **Antón:** 1 maneuver in round 1, **gone** in round 2 if unused.
- **Aurora:** offered in every strike step, additional strikes included, at
  both ranges. **Not** while only hand strikes are allowed.
- **Luca:** **not** offered in round 1, or for a second strike in the same
  round. Offered again in round 3.
- **Leopold:** takes 1 from a minion with 1. At full capacity, the excess
  drains. A dodge stops it, and damage prevention doesn't.
- **Tinglestripe:** the [myt] bearer sees 2R only. One use each round across
  both profiles. A bearer without Mytherceria can carry it and **can't**
  strike with it.

### Wave G7 — taking from the opponent (3)

**BUILT** (December 23, 2026). §8.7 lists what differs from this section.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Absorb the Mind | K×3 | [dom] dodge. [myt] ranged: steal 1 blood. [MYT] also steal 1 Discipline master from the opposing vampire. | `strikeDodge` and `strikeStealBlood`. `moveAttachment` (`engine.ts:8788`) moves the card. New: the choice and its limits. |
| Autonomic Mastery | K×1 | Close range. [dom] burn the opposing non-wraith ally or a non-wraith retainer. [DOM] hand strike for no damage; combat ends after it unless dodged. | `handStrike` (D7), `allyOnly` (G5). New: a strike that burns a retainer, and "combat ends after this strike". |
| Darkness Within | K×2 | Before range, once each combat. [obt] in play: each round, move 1 blood or life from the opponent to it; after combat, half of it (rounded up) goes to this vampire. [OBT] also 1 maneuver. | `storeCombatBlood` (`engine.ts:10677`) and `roundDamage` (`engine.ts:7302`) are the shapes. New: a move each round, and half to the player. |

**Absorb the Mind.** It works against a vampire with no blood
[RTR 20010711]. A master that the striker couldn't be given, such as one for
a Discipline they already have at superior, can't be stolen [LSJ 20011205-2].
Ask as the strike resolves (§5 question 12). The stolen card changes
controller, so the granted level leaves one vampire and joins the other. The
[dom] mode is a dodge, so both kinds of strike come from one card.

**Autonomic Mastery.** The superior is a hand strike that lands at the same
time as the opponent's, whose strike still does damage [LSJ 20071112]. It
isn't a "combat ends" strike: it resolves in the normal order, and it does
nothing if it's dodged or at long range. "Reduced to zero" applies to the
final amount, after strength and bonuses. Combat ends before any additional
strikes and before the press step.

**Darkness Within.** The blood goes during strike resolution, before damage
is mended, and not if a "combat ends" strike resolves [LSJ 20051123]. The
acting minion's controller orders it against steals [LSJ 20020301]. It isn't
damage, so nothing prevents it and Carolina isn't immune.

**Tests.**

- **Absorb the Mind:** against an ally, [myt] takes 1 life. [MYT] with no
  master to take still steals 1 blood. A skill card that isn't a Discipline
  master, and one for a Discipline at superior, **aren't** offered. A dodge
  stops both parts. The striker's granted level works at once.
- **Autonomic Mastery:** basic **not** offered against a wraith ally, or a
  vampire with no retainer or only a wraith one. Superior **not** offered
  against an older vampire, one of the same age, or a wraith. No second
  round, even after an earlier press card. A dodge means that combat goes on.
- **Darkness Within:** two rounds, then 2 counters, then 1 to the vampire and
  1 to the bank. 3 counters give 2. **Nothing** moves in a round that ends by
  "combat ends". It works at long range. A second copy **isn't** offered in
  the same combat. If the vampire has left play, the card burns.

### Wave G8 — minions entering play (5)

**BUILT** (December 23, 2026). §8.8 lists what differs from this section.

This wave finishes deck P.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Zillah's Valley | P×2 | Master, 5 pool. Add 4 blood to a vampire in your uncontrolled region with capacity 8 or more. | `addUncontrolledBlood` (`spec.ts:541`) is an action's effect. New: the same from a master, with `minCapacity`. |
| Shade | W×1 | Retainer. 1 damage each round at close range. 2 life, or 3 at superior. | Data: `combatRoundDamage` with `retainerLife` for each mode (Dread Mastiff). |
| Mylan Horseed | P×1 | Changeling ally. Dodge once each combat. Can't block vampires. Unlock a ready non-Camarilla vampire of capacity 8+ as a +1 stealth action. | `grantsStrikePerCombat`, `cannotBlockKind` (`state.ts:1366`). New: a `grantedAction` that unlocks. |
| Jake Washington | P×1 | A master that becomes a mortal ally. In your unlock phase, burn him to add up to 4 blood to a ready vampire with no blood. | HP: `putAllyFromCardInPlay` (`engine.ts:11317`). New: the unlock ability. |
| Nocturn | K×2 | Demon ally that acts at once, plays non-ally [obt] cards, and burns in your unlock phase. Superior: do it again this turn, for 1 more blood each time. | Spectral Servitor (`cards.ts:21203`) is nearly identical. New: "non-ally" cards, and the repeat. |

**Nocturn.** Servitor's bar covers every action card
(`playsAsVampireNonActionOnly`, `compile.ts:12268`), so change the static
into a list of barred types. Nocturn can then equip, employ, and play action
cards that need basic Obtenebration. For the repeat, the recruiting vampire
is barred by "the same named action card more than once each turn" (p. 20),
which `playedSinceUnlock` checks (`compile.ts:12024`). After a *successful*
superior recruit, store the count on the vampire for this turn. That lifts
the bar for Nocturn alone and adds the count to the cost.

**Rulings for Nocturn** (12 in all; these need a test or a check): its last
life paid for a modifier makes the action fail, and for a strike ends combat
before strikes resolve [ANK 20180928-1]; its last life paid for an action
still lets the action resolve [LSJ 20080512]; a card that would send it to
torpor burns it [LSJ 20060409]; it can meet one Discipline requirement of a
two-Discipline card, and no more [LSJ 20011217]; it doesn't have the
Discipline [LSJ 19980303], so it pays Tenebrous Form's toll by being barred;
and it can't act in another Methuselah's turn [ANK 20200930].

**Other rulings.** Shade's damage is environmental with the retainer as its
source [ANK 20180612]. It lands despite a dodge, not after "combat ends"
[PIB 20140324], and not during additional strikes [RTR 19941109]. Its level
is fixed when it's employed [RTR 19941109]. Mylan's action is undirected on
your vampire and directed on another's [PIB 20121028]. Jake isn't an ally in
the ash heap [LSJ 20071014] and his starting life is 1 [LSJ 20030520-2].

**Tests.**

- **Zillah's Valley:** **not** offered with only younger vampires, or for
  another Methuselah's region. Blood above capacity is allowed there as for
  other effects of this kind; copy the built rule.
- **Shade:** 3 life at superior only. Inflicts nothing on Carolina.
- **Mylan:** the action is **not** offered for a Camarilla vampire, one of
  capacity 7, an unlocked one, or one in torpor. He can block an ally.
- **Jake:** he can act the turn he's played, because an ally that enters
  other than by recruiting can (p. 22). The ability is **not**
  offered for a vampire with 1 blood or in torpor. "Up to 4" is a choice.
- **Nocturn:** unlocks the vampire on the first recruit of the turn only. A
  second costs 2, a third costs 3. **Not** repeatable after the basic, or
  after a blocked superior. **Not** offered an ally card. Burned in your
  unlock phase, with no pool option.

### Wave G9 — votes and ballots (5)

**BUILT** (December 23, 2026). §8.9 lists what differs from this section.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Gratiano (G2), priscus | W×1 | +1 ballot. +1 bleed. | The engine has no ballots (§7, defect 1). New: the prisci block. |
| Alvaro, The Scion of Angelica (G2), archbishop | W×1 | After any political action resolves, if he abstained, even in torpor, he can gain 2 blood. +1 bleed. | `onActionResolved` (`handlers.ts:1947`). New: did he vote? |
| Antonio Delgado (G2), archbishop | W×1 | If his political action's referendum passes, he can unlock in the discard phase. | `discardPhaseUnlock` (`state.ts:501`, `engine.ts:13338`) costs 1 blood today. New: a free form. |
| Covincraft | K×2 | Needs a Kiasyd. Reduce a bleed against you by 1, or gain 4 votes in a referendum. | `modifyBleed: -1` and `modifyVotes: 4` as reactions with `requiresClan`. |
| Political Struggle | W×1 | Needs a Lasombra. +1 stealth Ⓓ: put it on another's ready vampire. The acting vampire can rush them. If they burn or go to torpor, burn it, and the acting vampire gets +X votes. | `rushGrant` with `scope: "chosen"` (`spec.ts:4276`). New: the payoff. |

**The prisci block.** Build it first, in its own commit. The rulebook
(p. 40): "The prisci as a group have 3 votes … Each ready priscus provides 1
ballot for this sub-referendum … Whichever side has the greater number of
ballots in the sub-referendum gains 3 votes in the main referendum. If the
sub-referendum is tied, the prisci block abstains."

1. Set `TITLE_VOTES.priscus` to 0 (`state.ts:255`).
2. Add `ballots` to `ReferendumFrame`: seat, minion, count, direction. A
   priscus gets one ballot option in each direction, from a new
   `vampireBallots` beside `vampireVotes` (`derived.ts:2800`). The same bars
   apply (`vampireMayVote`).
3. Compute the block as the votes change, in `unownedVotesIn`
   (`derived.ts:3017`), as 3 votes for the leading side. `referendumTally`
   and `referendumDecided` already read that function, and the block can
   shift as ballots come in.
4. Make `voteGroup` (`derived.ts:2978`) read votes and ballots together,
   because a vampire casts all of them the same way (p. 28) [LSJ 20051113-2].
5. Everything that says "votes and ballots" acts on both: forced
   abstention, `changeVotes`, Cheval de Bataille's tax, Scorn of Adonis,
   and lock-on-vote. A card that says only "votes" (the Fee Stakes, Rant!)
   doesn't touch the block [ANK 20180307-1] [LSJ 20041202].
6. Eat the Rich gives a priscus −1 ballot, so an ordinary priscus has none.
7. Show the block as its own row in the referendum window
   (`src/ui/stagewindow.ts:339`), in the narration, and to the bots' vote
   scoring (`src/ai/heuristic.ts:1265`). `src/ui/rules.ts:392` already
   describes the block correctly.

This changes Bronwen, Hektor, and Khin Aye, who are built, plus Meshenka,
Lady Vadislava, and Sascha Vykos from Bundle E, and Investiture.
`votesNotCast` must count ballots that could still come, or the "decided"
flag is wrong. Bots read that flag before they pay for a vote
(`heuristic.ts:1284`).

**Gratiano** has 2 ballots. If he loses or changes his title, he keeps 1
[LSJ 20040519].

**Alvaro.** "Abstained" means that he cast no votes and no ballots, even with
no title or in torpor [LSJ 20010526]. It's any Methuselah's political action
(§5 question 5).

**Political Struggle.** The votes come however the vampire is burned
[LSJ 19990119], and before the blood hunt if it's diablerie [LSJ 20050707].
X counts the votes that vampire has, with permanent bonuses and without
conditional ones [ANK 20211009], without a contested title, and without
ballots [LSJ 20041025]. Read X in `onLeaveReady`, before the title goes.
Only the vampire who performed the action gets the rush and the votes.

**Rulings.** Covincraft can't be used in a referendum that passes
automatically [PIB 20150105].

**Tests.**

- **The block:** 1 priscus for and 4 against is 3 against, not 1 to 4. A tie
  is 0. A ballot that breaks a tie moves the block. A priscus in torpor has
  no ballot (p. 34). A forced abstention removes the ballot. A priscus with
  +1 vote from a card casts it separately, in the same direction only.
- **The regression:** a Fee Stake leaves the block at 3, and Eat the Rich
  takes a priscus to 0 ballots.
- **Gratiano:** 2 ballots, and 1 after he loses his title. None in torpor.
- **Alvaro:** asked after each referendum in which he cast nothing. **Not**
  asked if he cast any, if the action was blocked, or if he's uncontrolled.
- **Antonio:** offered in that turn's discard phase at no cost. **Not** if
  the referendum failed, for another's action, or next turn.
- **Covincraft:** **not** offered to a non-Kiasyd, to the acting
  Methuselah, or on a bleed against someone else.
- **Political Struggle:** **not** offered on your own vampire, an ally, or
  one in torpor. The rush is **not** offered to your other vampires. A prince
  gives +2, a priscus gives 0. No votes if the acting vampire is gone.

### Wave G10 — cards that name another card (5)

**BUILT** (December 23, 2026). §8.10 lists what differs from this section.

This wave finishes deck K.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Blind Spot | K×2 | Choose your vampire, and an ally or younger vampire of your prey. While the first acts this turn, the other can't block or play reactions. | HP: `MinionBarredThisTurn` and `turnBarred` (`derived.ts:2646`). New: the master with two choices. |
| Song of Pan | K×1 | Needs a Kiasyd, 1 pool, unique. Unlock the actor. All Kiasyd and changeling allies get +1 bleed. In your discard phase, burn it: 1 unpreventable damage to each of yours that didn't bleed successfully. | Bleed auras and `unlockActor` are built. New: the discard-phase clause. |
| Shadow Twin | W×1 | +1 stealth Ⓓ. 1 unpreventable damage to any minion or retainer. Superior: also put it on the minion, −1 stealth, until your unlock phase. | `actionDamageMinion` (`compile.ts:3120`) takes ready minions only. Cryptic Mission's targets include retainers (`compile.ts:3131`). New: both, plus the attach. |
| Goblinism | K×1 | [pot] Ⓓ burn a location. [myt] search for a location. [MYT] a haven can go on this vampire instead. | HP: `searchEquip` with `toHand` (`spec.ts:1284`). `burnLocation` (`spec.ts:2373`) is Arson's. |
| Zaire River Ferry | K×1 | Needs a Lasombra. A haven on this vampire. Lock it to make an action directed at them fail, or for +1 stealth. | `notEquipment` and `exclusiveKey: "haven"` (Body Bag, `cards.ts:1500`). New: the two locks on an equipment card. The ally forms are built (`compile.ts:20390`, `20413`). |

**Goblinism.** The [pot] action is directed at the location's controller and
undirected on your own location [LSJ 20090324]. The engine's convention for
Arson excludes your own locations; this ruling is on this card, so allow them
here. The search can fail to find (p. 48).

**Zaire River Ferry.** E6's Local 1111 builds the same frame: equipment in
the hand, library, and ash heap, and a location in play [LSJ 20080114]. When
its controller changes, the new one puts it on any of their minions, or it
burns [RTR 19960112] (`rehomeLocation`, `engine.ts:744`). The fail is used as
the action is announced, before any ordinary modifier or reaction
[ANK 20190425], with the acting player first [LSJ 20081105]. The action isn't
blocked [LSJ 20070219], it did reach resolution, so it can't be repeated that
turn [ANK 20211015], and after-action effects still work [ANK 20221205].

**Tests.**

- **Blind Spot:** the chosen minion can block and react to your other
  minions, and to the first vampire next turn. **Not** offered an older
  vampire, one of the same age, or your predator's.
- **Song of Pan:** +1 bleed for another Methuselah's Kiasyd too. The actor
  can act again. A Kiasyd who bled for 0, or was blocked, takes 1. One in
  torpor takes 1. Your non-Kiasyd and other players' Kiasyd take **none**.
- **Shadow Twin:** a vampire in torpor, a retainer, and your own minion are
  targets. On a retainer, the superior does nothing more [LSJ 20010303].
  Burned in *your* unlock phase, not the bearer's.
- **Goblinism:** [MYT] offers the haven's cost and requirements as printed: a
  Kiasyd **isn't** offered Zaire onto itself, because it needs a Lasombra. A
  vampire who already has a haven isn't offered it.
- **Zaire:** the fail is **not** offered against an undirected action, one
  aimed at you or at another minion, when locked, or after a modifier. The
  stealth is for the bearer's own action only. "Destroy equipment"
  effects **don't** reach it.

### Wave G11 — the kernel masters (3)

**BUILT** (December 23, 2026). §8.11 lists what differs from this section.

This wave finishes deck W.

| Card | Decks | Needs | Built? |
| --- | --- | --- | --- |
| Legacy of Caine | W×1 | On another's vampire with capacity above 6. It can't hunt as normal, and can hunt by stealing 1 blood from another vampire as a Ⓓ action. | Week of Nightmares' steal (`cards.ts:33293`) is this hunt. New: the clause on an attached card. |
| Vicissitude Poisoning | W×1 | On a Tzimisce. 1 counter for each Vicissitude card they play. More counters than capacity: burn them at the end of the action or combat. | `onCardPlayed` (`handlers.ts:2231`), with `by` from E8. New: the burn at the end. |
| Political Seizure | W×1 | Needs a Lasombra, 2 pool. It contests a location as if it were the same card. If the last copy would be yielded, burn this and take that card face up. | Contests by card name (`settleContests`, `engine.ts:2401`). New: a contest between two different cards. |

**Legacy of Caine.** Don't use `cannotHunt` on the bearer, because
`bearerCannotHunt` (`derived.ts:1596`) bars *every* hunt. "As normal" bars
only the basic one, and hunt cards such as Abactor still work
[LSJ 20090606]. Add `cannotHuntAsNormal`, read by `auraBlocksHunt`. The steal
goes through `payHunt`: hunt value adds to it and comes from the target
[RTR 20030519], it can't take more than the target has, and at 0 the hunt is
unsuccessful though the action succeeds [LSJ 20050720-2]. The excess goes to
the bank [LSJ 20010809-1]. Once each turn. If no other vampire is in play,
the bearer can't perform it [LSJ 19970224], and a bearer with no blood is
then stuck (p. 19). The action comes from the bearer's controller, not the
card's.

**Vicissitude Poisoning.** Count a card only if the mode that was played
requires Vicissitude (§5 question 9). Mark the vampire when the count passes
its capacity, and check again as the combat or action ends. The burn runs
after the combat frame has gone, beside `burnAtCombatEnd`
(`engine.ts:11263`).

**Political Seizure.** `settleContests` finds rivals by name, and
`contestClaimants` counts them by name. Add an optional `contests` link
(the target's card id and name) to `ContestedCard` (`state.ts:2053`):

1. As the master resolves, both cards go to their controllers' contested
   piles, this one with the link.
2. A claim is keyed by the link when there is one, and by name otherwise, so
   a *second* copy of a non-unique location stays in play.
3. Each side pays 1 pool or yields in its own unlock phase (p. 17).
4. If the location's holder yields and no other copy contests it, burn
   Political Seizure, and move the location to the seizer, face up, at once.
   If it was on a minion, use `rehomeLocation`.
5. If Political Seizure is yielded, it burns. It never becomes a location
   [LSJ 19980223], and the holder gets theirs back in their next unlock phase.
6. If the seizer is ousted, the holder gets it back as in step 5. If the
   holder is ousted, the location leaves the game, and Political Seizure
   burns.

**Tests.**

- **Legacy:** **not** offered on your own vampire or one of capacity 6. The
  basic hunt is **not** offered; a hunt card is. A bearer with no blood must
  use the steal, can aim it at an empty vampire, and is stuck only if it's
  alone. Blocked by the target's controller only. With +1 hunt, takes 2.
- **Vicissitude Poisoning:** at capacity 4, the fifth card burns the vampire
  after the combat, not during it. The other mode of a dual card, a canceled
  card, and another vampire's card: check each against [ANK 20190104]
  (a canceled card was played, so it counts).
- **Political Seizure:** both cards are face down and do nothing. Four
  endings: holder yields, seizer yields, a third real copy joins, and an
  ousting on either side. **Not** offered on your own location or with none
  in play. Another copy of a non-unique location is untouched.
  `tests/engine/contested.test.ts` stays green.

## 2. Order and progress

| After | P | W | K |
| --- | ---: | ---: | ---: |
| Now | 62% | 61% | 45% |
| D7 (Flak Jacket) | 62% | 62% | 45% |
| G1 | 68% | 66% | 52% |
| G2 | 68% | 69% | 57% |
| G3 | 82% | 73% | 66% |
| G4 | 82% | 78% | 76% |
| G5 | 88% | 88% | 79% |
| G6 | 95% | 89% | 83% |
| G7 | 95% | 89% | 89% |
| G8 | **100%** | 91% | 92% |
| G9 | 100% | 95% | 94% |
| G10 | 100% | 96% | **100%** |
| G11 | 100% | **100%** | 100% |

- G3 comes before G4, which uses `bloodCost`. G5 comes before G7 (`allyOnly`).
- G6 needs E4 and E9. G7 needs D7. G8 comes before G10, because Song of Pan
  needs a changeling ally for its tests.
- G9 stands alone. It can move earlier.

## 3. Engine work, in order of risk

1. **Political Seizure (G11).** It gives a contest a second key. The sweep
   that finds contests runs several times for each decision, and a wrong key
   takes cards out of play.
2. **The prisci block (G9).** It changes the tally that every referendum
   uses, the "decided" flag, the UI, the bots, and six vampires that
   are built before it. Run `npm run simulate:politics` and `npm run bench`.
3. **Darkness Within (G7).** Blood moves inside strike resolution, before
   mending, with an order against steals.
4. **Autonomic Mastery (G7).** Combat ends after a strike pair, before
   additional strikes and presses.
5. **Nocturn's repeat (G8).** It relaxes the once-each-turn rule for one
   card name.
6. **Legacy of Caine (G11).** A wrong gate leaves a vampire stuck, or lets
   it skip a mandatory hunt.
7. **Tinglestripe (G6).** Every reader of `weaponStrike` assumes one strike
   for each weapon.
8. **The rescue price (G2).** Three sites must agree, and the option ids are
   in saved games.
9. **Vicissitude Poisoning (G11), Stone Travel's promise (G3),** and
   **Political Struggle (G9).** One new trigger each.

Everything else is a new field on an existing shape.

A new event type goes in `src/engine/wire.ts`. `settleCombat`,
`combatDecision`, and `applyCombatPass` all need a new combat step. A new
`permanent` clause is added twice in `addLocationAbilities`
(`src/cards/CLAUDE.md`).

## 4. What this bundle doesn't do

- It doesn't build the 22 other ability vampires (§0.2).
- It doesn't change the old model of any title except priscus.
- It adds no Mytherceria master, because none exists.

## 5. Open questions and the answers in use

1. **Open these groups, with the 4 vampires from outside the decks?**
   RECOMMENDED: yes. Every earlier opening did the same, and the gate admits
   only whole cards.
2. **Leave the other 22 ability vampires?** RECOMMENDED: yes, for a later
   wave, as in Bundle E.
3. **How does a priscus vote?** There is a conflict. The rulebook: the
   prisci "as a group have 3 votes", decided by ballots (p. 40).
   `docs/ballots-design.md`: ballot cards "don't need a separate ballot
   *source* parallel to votes", with priscus worth 1 vote. RECOMMENDED: the
   rulebook, built in G9. The older choice was made when no pool card counted
   ballots. "Gratiano gets +1 ballot" does, and 1 extra vote isn't what he
   prints, so he'd be a partial card.
4. **Does Gratiano keep a ballot without his title?** RECOMMENDED: yes, 1
   ballot [LSJ 20040519]. The rulebook gives a ballot only to a priscus
   (p. 40), and a card's own ruling wins.
5. **Alvaro: when has he "abstained"?** RECOMMENDED: when a political
   action's referendum was held and he cast no vote and no ballot in it. That
   includes votes he bought or was given. A blocked action held no
   referendum, so there was nothing to abstain from. This last part is my
   reading; the ruling covers only the titleless and torpor cases.
6. **Political Seizure: when does the seizer get the location?**
   RECOMMENDED: at once, when the last other copy would be yielded. The
   rulebook makes a contest's winner wait for their next unlock phase (p. 17),
   but the card says "instead … take control of the other card, face up".
   Card text wins.
7. **Song of Pan: when in the discard phase?** The card gives no moment.
   RECOMMENDED: as the phase begins, without asking. Nothing in that phase
   can make a bleed successful, so waiting changes nothing about who's hit.
   "Successfully" means a bleed of 1 or more (p. 20).
8. **Legacy of Caine: whose vampire, and how much stealth?** RECOMMENDED: any
   other vampire, your own included, because the card says "another vampire".
   On your own, the action is undirected. It has the hunt's +1 stealth
   (p. 21), because a special version of a basic action keeps its rules
   (p. 24).
9. **Vicissitude Poisoning: does a two-Discipline card count?** RECOMMENDED:
   only when it's played with Vicissitude. Other cards' rulings say that such
   a card requires "the Discipline used" when it's played [LSJ 20011204-3]. "The
   current action or combat" is the combat, if there is one. If the count is
   no longer above the capacity when it ends, nothing burns.
10. **Does Zaire River Ferry work for a bearer who isn't a Lasombra?**
    RECOMMENDED: no. It can be moved to any minion [RTR 19960112], but both
    abilities say "this Lasombra". Body Bag's "his" ability works the same
    way [LSJ 20030607]. It still counts as a haven.
11. **Tenebrous Form: does an ally that plays [obt] cards pay?**
    RECOMMENDED: it can't try to block at all. It doesn't have the Discipline
    [LSJ 19980303], and "allies cannot burn blood".
12. **Absorb the Mind: when is the master chosen?** The card doesn't say.
    RECOMMENDED: as the strike resolves, by the striker. The steal is
    mandatory if one can be taken.
13. **Darkness Within: what if a new combat starts?** RECOMMENDED: the card
    stays out of the new combat's rounds ("each round *this combat*") and
    still pays out, as Morbidity's store does (`returnStoredBlood` is `kept`).
    If its vampire has left play, all the blood goes to the bank.
14. **Political Struggle: how long do the votes last?** RECOMMENDED: for good.
    The card prints no limit. They stay on the acting vampire and are lost
    with it.
15. **Shadow Twin: can it hit a vampire in torpor?** RECOMMENDED: yes. "Any
    minion" has no "ready", the reading that the owner settled for Cryptic
    Mission (December 2, 2026).

## 6. Playstyles and play-style lines

Add these when each deck reaches 100%, not before. In
`config/deck-playstyles.json`:

| Key | Style | Why |
| --- | --- | --- |
| `Sabbat Preconstructed\|Parliament of Shadows` | `politician` | Kine Resources Contested ×8 and seven other political cards, behind 16 stealth cards. Every vampire in the crypt has a title. Govern the Unaligned is the second plan. |
| `Sabbat War\|Lasombra` | `bruiser` | Thrown Gate ×4, Arms of the Abyss ×3, Blood Feast, Scouting Mission, and War Party. The rest is singletons. |
| `Heirs to the Blood\|Kiasyd` | `stalker` | Govern the Unaligned ×6 and Bonding ×6 for the bleed; Stone Travel ×6, Shadow Play ×4, and Aura Absorption ×4 to get there. |

In `PRECON_STYLE` (`src/ui/deckimport.ts:657`). The bare `Lasombra` line
belongs to the V5 decks, so deck W needs its set key:

- `"Parliament of Shadows"`: "Sabbat politics from the dark — archbishops and
  cardinals slip Kine Resources Contested past every block, and Govern the
  Unaligned finishes what the vote began."
- `"Sabbat War|Lasombra"`: "Lasombra elders who like a fight — Thrown Gate
  and Arms of the Abyss win it, Oubliette and Shadow Body leave it, and old
  titles carry the vote."
- `"Kiasyd"`: "Stealth bleed from the fae side — Stone Travel walks past the
  blockers, and Govern the Unaligned and Bonding make each bleed count."

`tests/ui/newgame.test.ts` checks each line. Add a test that deck W and the
V5 "Lasombra" deck show different lines.

## 7. Existing defects found while planning

1. **Each priscus casts 1 vote of its own; the rulebook gives the prisci one
   block of 3 (p. 40).** Confirmed by a probe of `vampireVotes` and
   `referendumTally`: 1 priscus for and 4 against tallies 1 to 4, and should
   be 0 to 3. Bronwen, Hektor, Khin Aye, Investiture, and Eat the Rich play
   wrong today. `docs/fee-stake-design.md` §3 says that the sub-referendum
   "is unmodelled". Fixed in G9.
2. **The rules page contradicts the engine.** `src/ui/rules.ts:392` tells
   players that the prisci "vote as a block worth 3". Confirmed by reading
   both. G9 makes it true.
3. **A crypt static can't offer a ranged strike.** The offer for
   `rangedDamageStrike` returns early unless a mode has an `attachSelf` grant
   (`compile.ts:21206`). Read only. It's harmless until Aurora, unless E4 or
   G6 fixes it first. **Settled:** a vampire's own strike has its own offer,
   `permanent.ownStrike` (§8.6).
4. **`actionDamageMinion` takes ready minions only,** so it can't be reused
   for a card that says "any minion" without a flag (`compile.ts:3120`). Read
   only. Not a defect for the cards that use it, which print "ready".
5. **FIXED before G2 (§8.2). Vast Wealth's equip action isn't marked as an
   equip action.** Its card
   prints "as a +1 stealth equip action", but `searchEquipGrant`
   (`compile.ts`) announces it with no `cardTypes`, so nothing that asks for
   an equip action sees it: Roderick Phillips March gives it no +1 stealth,
   and the same goes for Herbert Westin's draw and every `equip` action
   condition. Filchware's Pawn Shop passes `cardTypes: ["equipment"]`, which is
   the likely fix. Found in G1 by reading the code.
6. **Larissa Moreira and Haqim's Law: Retribution are offered too late.**
   "The ability to increase bleed can only be used during a bleed action
   before Action Resolution" [ANK 20231124] [LSJ 19970718], but neither
   checks the window, so both are offered throughout the block's combat and
   after resolution. The bonus does nothing there, and the player loses the
   card. Confirmed by a probe in G2: `discardFor` with `when: "bleedAction"`
   and `discardForBleed` in `compile.ts`. `bleedForBlood` has the gate they
   need. Not fixed.
7. **Port Authority holds back too many replacements.** It names a card
   discarded with "a discard phase action", but `discardCard` applies it to
   every discard that's replaced, such as an ability's cost at another time.
   Read only. Angelica isn't affected: `replaceCards` doesn't ask it.
   Not fixed.
8. **Torpid Blood's surcharge can't be split.** Its "+1 blood" is worded as
   Mitchell's is, and a change to a rescue's cost "applies to the action,
   regardless of who pays" [PIB 20110918], but `rescueActorPays` always
   charges it to the rescuer (`docs/tremere-antitribu-design.md` §9.3).
   Read only. Not fixed.
9. **FIXED in G3 (§8.3). A strike that a rider grants ignored two bars.**
   Night Terrors' "combat ends" was offered in a round where only hand
   strikes can be used (Immortal Grapple), and against a minion that bars it
   (Dog Pack).
10. **FIXED in G5 (§8.5). A strike card's maneuver was a credit for the whole
    combat.** It must be used by playing the card in the determine range step,
    and then that card is the strike (p. 29).
11. **FIXED in G6 (§8.6). Aid from Bats' superior had no maneuver.** It prints
    "As above, with 1 optional press", which includes the basic maneuver. No
    other built strike card has the same gap.
12. **FIXED in G7 (§8.7). Obedient Flesh's maneuver lasted too long.** It
    prints "this round", but the spec used the credit for the whole combat.
    Darkness Within needed the same fix.
13. **A strike committed to a weapon stops additional strike cards and aim
    cards from the hand.** Only strikes should be stopped (p. 29). Read only.
    Not fixed.
14. **Bots never reduce a bleed.** The score of a `modifyBleed` effect is its
    amount times a positive weight, so a reducer such as Folderol scores below
    a pass. Read only. Not fixed, because it changes how bots play cards that
    are already built.
15. **A strike card played by hand can't be played for its maneuver** in the
    determine range step. Read only. Not fixed.
16. **Projectile isn't offered after its gun's maneuver.** "A minion who
    maneuvers with a gun may still use Projectile to shoot with that gun as
    his initial strike that round" [LSJ 20050304]. Defect 13 is the cause.
    Read only. Not fixed.
17. **Projectile skips three limits on a weapon:** not usable in the first
    round, only at long range, and not in the round it was attached. The
    weapon's own strike checks them. Read only. Not fixed.
18. **Telepathic Tracking's maneuver lasts past its round.** It gives "1
    optional maneuver that round", the round that its press starts, but the
    credit lasts for the rest of the combat. The pool for one round is cleared
    as that round starts, so it needs a pool for the next one. Read only. Not
    fixed.
19. **Spectral Servitor can't play any action card.** Its bar,
    `playsAsVampireNonActionOnly`, covers every ally, retainer, and action
    card, even one that requires no Discipline. The card limits only what it
    plays "as a vampire", and any ready minion can play the rest (p. 22).
    `playsAsVampireExcept` (§8.8) is the shape that it needs. Read only. Not
    fixed.
20. **A card that goes on a chosen minion doesn't ask its target's terms
    again.** Kaymakli Barrier, Phantasmagoria, Enrage, and the others land on a
    target that stopped qualifying during the action, against
    [LSJ 20070411]. If the target left play, the card goes on the acting minion
    instead. Read only: `enterPermanentFromAction` (`engine.ts`).
    `bearerStillOk` (§8.9) is the check that they need. Not fixed.
21. **Playing an ally, a retainer, or equipment from the hand skips "cannot
    perform the same action again this turn"** (Change of Target, Obedience).
    `permanentActionOptions` (`compile.ts`) asks `playedSinceUnlock` but not
    `canRepeatAction`, which the other action cards ask. Read only. Not fixed.
22. **Horseshoes, Precognizant Mobility, and Distraction can name a protected
    minion.** Their target lists (`enumerateActionTargets`, `compile.ts`) don't ask
    `untargetableBy`, so a minion in a Secure Haven, which "cannot be the
    target of other Methuselahs' actions", is offered. Read only. Shadow
    Twin's list asks. Not fixed.
23. **FIXED in G10 (§8.10). A card that burns "during your unlock phase" went
    by the wrong Methuselah.** It burned in the unlock phase of the Methuselah
    who controls its bearer, not of the one who controls the card (p. 16).

## 8. What was built

### 8.1 Wave G1 (December 23, 2026)

The opening admits exactly the 12 free vampires in §0.2. All six built cards
are data, with no engine change.

- **Carolina:** `immuneToDamageFrom: ["ally", "retainer"]`.
- **Charles:** `pressPerCombat: 1`.
- **Ermenegildo:** the `blackHand` tag.
- **Lisette:** a conditional static with `actionKinds: ["diablerize"]`. A card
  action that diablerizes, such as Amaranth, isn't a diablerie action
  [ANK 20190701], so it gets no bonus.
- **Omme:** `playCostMod`, −1 blood, `requiresDiscipline: ["myt"]`. No
  Mytherceria card is in the pool until G3, so her discount is tested on a
  constructed card. G3 should test it on Stone Travel.
- **Roderick:** an `aura` with `whileHolderReady` and two conditional lines.
- **The clan and the Discipline:** `CLANS` gains Kiasyd and `DISCIPLINES`
  gains `"myt"`, which Dame Hollerton brings.

**What differs from the design**

1. **Raven Spy inflicts no damage** (it gives +1 intercept), so Carolina's
   retainer case uses Murder of Crows.
2. **The progress table** (§2) reads P 69%, W 66%, K 53% after G1.
3. **Hand play (§0.4):** only two cases changed, both Carolina's negative
   control on Parliament of Shadows, in `hand-play-after-combat` and
   `hand-play-carolina-valez`. A built card never blocks a deck, so each now
   marks her `absent` as well as rewording her. The other listed tests pass
   unchanged.

**Bots.** Nothing changed: each ability is read by the derived values that the
bots already use.

**Tests.** `tests/cards/lasombra-data-wave.test.ts`. The six built vampires
are in the fuzz decks (`tests/engine/fuzz-game.ts`).

### 8.2 Wave G2 (December 23, 2026)

**First, defect 5 (§7).** An action that a card grants, or an action card that
searches for equipment, now says which card types it counts as.
`searchEquipGrant` passes its `cardTypes`, and `CardActionParams` has a
`cardTypes` field that `announceCardAction` adds to the announced types. Two
built cards changed:

- **Vast Wealth** "is an action of the appropriate type" [RTR 19960124].
- **Magic of the Smith** has the same ruling [TOM 19960130], and the same gap
  on the action card's path.

Both now get Roderick's +1 stealth and Herbert Westin's draw, and meet an
`equip` action condition. Tests: `tests/cards/equip-action-sort.test.ts`.

**The Pander opening:** `config/crypt-groups.json` and `CLANS`. It admits
Mitchell and nobody else.

- **Mitchell and Isanwayen's rescue:** `rescueSurcharge`, a static on the
  rescued vampire. `rescuePrice` (`derived.ts`) is the one helper for the
  offer, the toll check, the announcement, and a card's rescue. An option id
  still carries the actor's share of the price before discounts, so the ids
  for a price of 2 are unchanged.
- **Isanwayen's lock:** `lockForMasterAction`.
- **Pherydima:** `unlockForPool`, beside `unlockForEdge`.
- **Francisco and Virginie:** `bleedForBlood`, with `oncePerTurn` for
  Francisco. It's offered in the action's windows before resolution only.
- **Angelica:** `discardForIntercept`. Using it opens a choice that picks one
  master card at a time, with "done" once there's one. The last answer
  discards the set, gives the intercept, and then replaces the cards
  (`replaceCards`, a new operation).

**What differs from the design**

1. **Root of Vitality on Mitchell costs the acting vampire 1 blood,** not
   "nothing extra". A card's rescue drops only the default action's cost
   [ANK 20181017]. His surcharge is his own text and names no kind of rescue.
   Bundle E reached the same reading for Torpid Blood
   (`docs/tzimisce-design.md` §8.7), after this design was written. The split
   belongs to the default action (p. 23), so the acting vampire pays it.
2. **Isanwayen's ability is still offered with no master phase action left.**
   The card says "during your master phase", and that's when it matters most.

**Bots** (`src/ai/heuristic.ts`, `tests/ai/lasombra-scoring.test.ts`). They
never spend the last blood on a bleed. They pay Pherydima's pool only with
pool to spare. They lock Isanwayen only for a master card that has no action
left. They start Angelica's discard only with enough masters to reach the
action, and stop at what the block needs.

**Tests.** `tests/cards/lasombra-payers.test.ts`.

### 8.3 Wave G3 (December 23, 2026)

- **Shroud of Night:** data.
- **Shroud of Absence:** `combatEndsStrike` on `actorCombatRider`.
- **Blanket of Night:** `lockSelf` on `failBlockAttempt`, in a
  `byOtherUnlockedVampire` mode.
- **Tenebrous Form:** data, the twin of Where the Veil Thins.
- **Stone Travel:** `bloodCost` on `modifyStealth`, `modifyIntercept`, and
  `modifyBleed`. The gate adds it to the card's own cost (`effectBloodOf`), and
  it's burned as the effect resolves (`burnForEffect`). The promise is
  `mayCancelCombat` on `actorCombatRider`, copied to
  `CombatFrame.actorMayCancel`. The option is `cancelcombat:<card>:<minion>`.
- **Vaulderie:** `burnToFailBlock`, a `permanent` clause that takes a
  `PartyCondition`. The card's controller burns it, even if another
  Methuselah controls the vampire (p. 16). It prints no limit, so copies
  stack, and `stacks` now works for a card that goes on the acting vampire.

**Readings**

- **A minion already attempting when Tenebrous Form is played** can resign and
  pay nothing [LSJ 20031121-2]. **If it carries on, it doesn't pay.** The toll
  is paid as an attempt is declared (`docs/block-tax-design.md` §3), and the
  ruling doesn't say that carrying on costs blood. It could be read that way.
  The cited thread, as far as it could be read, doesn't settle it, so this is
  a question for the owner.
- **Shroud of Absence and Stone Travel's superior lines need stealth to be
  needed** (p. 26), as Mind Tricks and Alacrity do. Tenebrous Form's superior
  doesn't, as Where the Veil Thins doesn't: its toll works without an attempt.

**Built cards whose behavior changed**

- **Where the Veil Thins and Unthinkable Humiliation** carry the same resign
  ruling, and it lives in the shared `imposeBlockCost`, so a minion that's
  already attempting can now resign against them too. Seeds of Terror carries
  it as well, but it's played only as the action is announced, before any
  attempt.
- **Night Terrors:** §7, defect 9. Shroud of Absence uses the same strike, so
  the fix belonged here.

**Omme's discount** (§8.1) is tested on Stone Travel: he pays the full 1 blood
for [obt].

**Hand play (§0.4).** Vaulderie's refusal case uses Ahrimane Protectorate.
No unbuilt card prints Shroud of Night's clause, or both of Blanket of Night's
conditions on one line, so those cases read the card's own text as an unbuilt
card.

**Bots.** They cancel the combat only if they'd lose it, and burn Vaulderie
only once the block would succeed. They don't resign from a block, as before.

**Tests.** `tests/cards/lasombra-stealth.test.ts`. The 12 cards of G2 and G3
are in the fuzz decks. The deck percentages match §2 for deck P (82%), W (73%),
and K (66%).

### 8.4 Wave G4 (December 23, 2026)

- **Aura Absorption and Folderol:** data, with an [aus] and a [myt] variant at
  basic. Folderol's superior uses `onlyDuringBleed`.
- **Fae Contortion:** data, with a cancel and two maneuvers at basic.
  `cancelsAsPlayed` and `setsStrike` now take the variant, because one level
  can hold a cancel and a maneuver.
- **Eyes of the Night:** `maneuverOrPress` on `blockerCombatRider`.
- **Darksight:** `stealthWhenBleeding` on `attachToActorOnBlock`. The card
  remembers the vampire that played it. `currentStealth` compares that
  vampire's controller with the bleed's current target, so the penalty follows
  a bleed that's redirected.
- **Lucita (G2):** `youngerSects` on `opposingInterceptPenalty`.

**What differs from the design**

1. **Folderol is offered on a bleed that's already 0.** The design's test said
   it isn't, but a bleed can be reduced "to 0 or less" (p. 46), and a later
   increase then starts from below 0. Built bleed reducers already work this
   way.
2. **Lucita's filter** is `youngerSects` beside `younger`, not a general `all`.

**Reading.** Darksight's burn action prints no Ⓓ, so it's undirected, as
Bonecraft's is. The owner's open question about such actions
(`docs/tzimisce-design.md` §8.3) covers it.

**Built cards whose behavior changed**

- **Melange** is no longer attached if it left the ash heap before the block
  [ANK 20220805]. It shares `attachToActorOnBlock` with Darksight.

**Bots.** They burn a Darksight only when it's on their own minion.

**Tests.** `tests/cards/lasombra-intercept.test.ts`.

### 8.5 Wave G5 (December 23, 2026)

- **Arms of the Abyss:** data.
- **Entombment:** `allyOnly` on `strikeIncapacitate`.
- **Shadow Body:** `continueAction.action`, the same condition that hand play
  uses, read by the same helper (`blockedActionOf`).
- **Oubliette:** `burnBloodOpposing` on `afterCombatEnds`, a rider of kind
  `burnBlood`.
- **Shadow Strike:** data, but its maneuver needed a rule that the engine
  didn't have.

**A maneuver on a strike card.** "To use a maneuver from a strike card, the
minion plays the strike card during this step instead of during the choose
strike step" (p. 29). The engine gave a credit when the strike was chosen, too
late for that round, and the credit then lasted for the combat. Now:

- The card is offered in the determine range step. `resolveCardPlay` puts its
  strike in `CombatFrame.heldStrike` and maneuvers.
- The minion is committed to that strike for the round. It can't play another
  strike card or use a weapon's maneuver (`strikeManeuverBarred`).
- In the choose strike step, its one option is `strike:card`. Other cards that
  aren't strikes, such as additional strike cards, can still be played.
- If the strike can't be made, such as a ranged one under Immortal Grapple,
  the minion has no strike [TOM 19951217].
- A minion that can't strike isn't offered the maneuver [LSJ 20001126].
- If the card is canceled, there's no maneuver, and the strike is free (p. 30).

**Built cards whose behavior changed**

- **Aid from Bats (basic), Diversion [tha], Mercury's Arrow (basic), Slam
  (superior), and Thrown Gate** use the maneuver as described earlier. Slam's
  works only to get to close range, as it prints.
- **Every weapon with a maneuver** refuses it when the bearer can't strike, or
  is committed to another strike. An ability that grants a strike is refused
  in the same way.
- **Diversion's** [tha] line counts as a strike card, and its other lines
  don't.

**Shadow Body's action card.** The ruling that the action card must still be
in the ash heap [LSJ 20070808-1] needs no code. The engine keeps a blocked
action's card with the action until the action ends, so nothing can take it.

**Hand play (§0.4).** The cases that used Shadow Body and Oubliette as unbuilt
cards now take them out of the registry (`registryWithout` in
`tests/engine/fixtures.ts`). The `burnWindow` rider stays for hand play.

**Progress.** Parliament of Shadows is at 89%, Lasombra at 89%, and Kiasyd at
80%, each a point above §2.

**Bots.** They play a strike card for its maneuver when the new range suits the
strike, and not when it already does. They value `strike:card` as they do the
strike it holds.

**Tests.** `tests/cards/lasombra-strikes.test.ts`, and
`tests/ai/lasombra-scoring.test.ts` for both waves. All 11 cards are in the
fuzz decks.

### 8.6 Wave G6 (December 23, 2026)

- **Aurora, Luca, and Leopold:** `permanent.ownStrike`, which replaces Laika's
  `strikeForBlood`. One shape holds the damage or the blood stolen, a cost in
  blood, the first round it works in, and "once each round".
  `ownStrikeOpen` answers whether it can be used.
- **Antón:** the static `maneuverFirstRound`, read when combat starts.
- **Tinglestripe:** an equipment card with two modes. The mode it's equipped
  with is kept as the static `superiorVersion`, and `weapon.superiorStrike`
  holds the 1R strike and its maneuver.
- **Aid from Bats:** the superior has the basic's maneuver (§7, defect 11).

**Departure: who can strike with Tinglestripe.** Section 1 says that a bearer
without Mytherceria can't strike with it. The rulebook says otherwise: equipment
that requires a Discipline uses the basic version when it's put into play by
other means than equipping (p. 22). So the requirement belongs to the equip
action, and a later bearer uses the version it was equipped at.

**Rule corrected: an additional strike after a weapon's maneuver.** "For
additional strikes, any strike can be chosen, even if a maneuver of a strike
card or a weapon has been used" (p. 30). The engine kept the minion committed
to the weapon. Without this fix, a minion that maneuvered with Tinglestripe
would have had no strike to choose. `CombatFrame.committedAdditional` keeps the
commitment for the additional strikes that must use the same gun (AK-47,
Caseless Rounds).

**Built cards whose behavior changed**

- **Every weapon with a maneuver,** such as .44 Magnum: any strike can follow
  as an additional strike.
- **Weapons usable once each round or combat,** such as Chainsaw, Brass
  Knuckles, Combat Shotgun, and Mark V: a strike through Anticipation, Brute
  Force, Projectile, or a similar card counts as the use. A used weapon isn't
  offered through such a card, and doesn't offer its maneuver.
- **Aid from Bats** (superior), as described earlier.

**Bots.** A vampire's own strike is scored by one helper, `scoreOwnStrike`. A
steal is worth nothing against an empty minion. Of Tinglestripe's two strikes,
the bigger one wins.

**Tests.** `tests/cards/lasombra-own-strikes.test.ts` and
`tests/ai/lasombra-scoring.test.ts`.

### 8.7 Wave G7 (December 23, 2026)

- **Absorb the Mind:** `stealMaster` on `strikeStealBlood`. `stealableMasters`
  is the one question, and it asks the master's own terms through
  `couldBePutOn` [LSJ 20011205-2]. With one candidate, the card moves with no
  question.
- **Autonomic Mastery:** `strikeBurnAllyOrRetainer`, with one option for the
  ally and one for each retainer. The superior is `strikeHandBonus` with
  `capDamage: 0`, `endsCombatAfter`, and `onlyVsAllyOrYounger`. Combat ends once
  the damage of that resolution is dealt, and the End of Round step still
  occurs.
- **Darkness Within:** `combatBloodDrain`. `CombatFrame.bloodDrains` moves the
  blood in the normal strike resolution, and the after-combat rider
  `halfStoredBlood` pays out. A new combat keeps the rider (§5, question 13).

**One place moves blood.** `takeByStrikes` moves everything that a pass of
strike resolution takes, before any damage. `askAsStrikesResolve` asks what must
be decided first: which master, and whether a drain comes before or after the
steals [LSJ 20020301]. The second question goes to the acting minion's
controller, and only when the order changes where blood ends up.

**Rules corrected**

- **A dodge stops a strike that steals blood.** It "protects the dodging minion
  and their possessions from the effects of the opposing strike" (p. 33). The
  engine let the steal through.
- **Two such strikes move their blood at the same time** (p. 51). The engine
  moved the blocker's first, so a full vampire lost what it took.
- **A maneuver that a combat card gives before range is for that round**
  (p. 29).
- **An acting ally that the blocker's strike burns still strikes.** Strikes
  resolve simultaneously (p. 30).

A dodge doesn't protect a retainer (p. 33), so Autonomic Mastery burns the
retainer of a dodging minion.

**Built cards whose behavior changed**

- **The strikes that steal blood** follow the first two corrections: Theft of
  Vitae, Drain Essence, Form of the Cobra (basic), Diversion [tha], Hunger of
  Marduk, and Kraken's Kiss.
- **Obedient Flesh:** its maneuver ends with the round (§7, defect 12).
- **Entombment** (basic), when the blocker plays it against an acting ally.

**Hand play (§0.4).** Darkness Within left the list of refused cards in
`hand-play-modifier-placing.test.ts`. Its sentence is still tested, on a card
that isn't built.

**Bots.** They play Autonomic Mastery's superior when they would survive one
more strike but not two. They put their own drain after the steals, and a
rival's before.

**Progress.** Parliament of Shadows is at 96%, Lasombra at 90%, and Kiasyd at
90%, each a point above §2.

**Tests.** `tests/cards/lasombra-taking.test.ts` and
`tests/ai/lasombra-scoring.test.ts`. All eight cards are in the fuzz decks.

### 8.8 Wave G8 (December 23, 2026)

- **Zillah's Valley:** `addUncontrolledBlood` on a master, with a new
  `minCapacity`.
- **Shade:** data only, as planned.
- **Mylan Horseed:** `grantedAction` with `do: "unlockVampire"`, `notSect`, and
  `minCapacity`. The terms are asked when he announces the action and again at
  resolution [LSJ 20070411]. An ally's subtype can be `changeling`.
- **Jake Washington:** `allyAbilities.unlockBurnForBlood`. The vampire is
  chosen first, then Jake burns, then the amount is asked: from 1 to 4, or to
  what the vampire can hold. The card says "a ready vampire", so another
  Methuselah's empty vampire is a target.
- **Nocturn:** two statics. `playsAsVampireExcept: ["ally"]` lists the card
  types that he can't play with [obt], and `recruitAgain` allows the repeat.

**Nocturn's repeat.** A successful superior recruit emits
`ActionRepeatGranted`. It takes the name off the vampire's `playedSinceUnlock`
and adds 1 blood to `actionSurcharge` for that name, which `playCostFor` reads.
Both end with the turn. A recruit at basic, or a blocked one, grants nothing,
so it's the last one that turn.

**Where this differs from §1**

- **Spectral Servitor keeps its own static.** §1 planned one list for both
  cards. Servitor's bar covers every action card, even one that requires no
  Discipline, and that's wrong (§7, defect 19). Nocturn's bar covers only a
  card whose requirement he meets by playing as a vampire, so any minion's
  action card (p. 22) stays open to him.

**Hand play (§0.4).** The tests in `hand-play-allies.test.ts` that play Mylan
and Jake by hand still do. They start from the registry as it was before the
two cards were built (`registryWithout`). Three tests that deal Parliament of
Shadows by hand put its list back through `hand-precon-fixture.ts`, because the
catalogue lists only half-built decks.

**Bots.** They burn Jake only for their own empty vampire, and give it as much
as they can. Mylan unlocks only their own vampires.

**Progress.** Parliament of Shadows is at 100%. It has its playstyle and its
line (§6).

**Tests.** `tests/cards/lasombra-allies.test.ts` and
`tests/ai/lasombra-scoring.test.ts`. All five cards are in the fuzz decks.

### 8.9 Wave G9 (December 23, 2026)

**The prisci block** was built before this wave (`docs/ballots-design.md`).
Items 1 to 7 in §1 are true, and `tests/cards/prisci-block.test.ts`,
`tests/ui/stagewindow.test.ts`, `tests/ui/narrate-ballots.test.ts`, and
`tests/ai/vote-economy.test.ts` hold them. Its place in item 3 differs: the
block is `prisciBlock`, which `referendumTally` adds.

- **Gratiano:** a `ballots` static, which `vampireBallots` adds whatever his
  title is.
- **Alvaro:** `gainIfAbstained`, on a new hook, `onPoliticalActionResolved`.
- **Antonio Delgado:** `freeDiscardUnlockOnPass`. `discardPhaseUnlockFree` is
  the permission that Fiendish Tongue gives, with no blood to burn.
- **Covincraft:** data only, as planned.
- **Political Struggle:** `attachSelf` with `targetFilter.othersOnly`,
  `rushGrant` with `who: { scope: "chosen" }`, and `votesFromLostBearer`, which
  also records the acting vampire on the card. The payoff emits `VotesGained`,
  and `votesGained` on the vampire keeps the votes (§5, question 14). Moving to
  the uncontrolled region or the ash heap loses them.

**Where this differs from §1**

- **`onActionResolved` can't tell Alvaro anything.** It fires as a political
  action succeeds, before its referendum is called. The new hook fires when
  the referendum is over, with its effects, riders, and questions done, and
  gives the vampires that cast. `ActionFrame.referendumCasters` carries them.
- **Alvaro and a canceled referendum.** He's asked: the action resolved, and
  he cast nothing that stands. §5, question 5, says that a referendum "was
  held", and no ruling covers one that's canceled.
- **Alvaro at full blood isn't asked.** The blood would drain away (p. 6).

**X in Political Struggle** is `standingVotes`: the title, the votes that cards
give for good, and votes gained earlier. It leaves out conditional votes and
votes for one referendum [ANK 20211009], ballots [LSJ 20041025], and a
contested title, which `title` doesn't hold (p. 17). A vampire that's removed
from the game or leaves for the uncontrolled region pays nothing, because the
card says "burned or sent to torpor".

**A target that stops qualifying.** Political Struggle asks its target's terms
again as it lands, and burns if they no longer hold [LSJ 20070411]. The older
cards that go on a chosen minion don't ask (§7, defect 20).

**Hand play (§0.4).** `hand-play-timing.test.ts` named Covincraft as a card
that hand play refuses. It names The Eldest Are Kholo now, which hand play
refuses with the same sentence.

**Bots.** They put Political Struggle on a rival's vampire, a titled one if
they can. They take Alvaro's blood and Antonio's unlock. They don't play
Covincraft to reduce a bleed (§7, defect 14).

**Tests.** `tests/cards/lasombra-ballots.test.ts` and
`tests/ai/lasombra-scoring.test.ts`. All five cards are in the fuzz decks.

### 8.10 Wave G10 (December 23, 2026)

- **Blind Spot:** `barPreyMinionThisTurn`, which emits the hand-play tool's
  `MinionBarredThisTurn`. Your vampire is the play's target, and the other
  minion is picked next (`prePlayPicks`), before the card is played. That's
  two short lists instead of one for each pair.
- **Song of Pan:** `putInPlayOnSuccess` with `unlockActor` and two auras, one
  for Kiasyd and one for allies tagged `changeling`. `discardPhaseToll` burns
  it and does the damage. `bledSuccessfullyThisTurn` on a minion records a
  bleed that succeeded for 1 or more (p. 20).
- **Shadow Twin:** `actionDamageMinion` with `any`, which lists minions and
  retainers, ready or in torpor. The superior also uses `attachSelf` with
  `onActionTarget`. On a retainer, or with the target gone, the card burns
  [LSJ 20010303].
- **Goblinism:** `burnLocation` with your own locations included, and the
  hand-play search (`toHand`, with `intoPlayTags` at superior).
- **Zaire River Ferry:** `equipmentAbilities.lockToFailAction` and
  `lockForStealth`, on the frame that Local 1111 uses.

**Where this differs from §1**

- **A surcharge on either of Blind Spot's minions counts.** "Master cards
  targeting this minion cost 1 additional pool" (Secure Haven) names no first
  target, so `playCostFor` takes a list of targets.

**Built cards whose behavior changed**

- **Khabar: Glory, Shadow Cloak, and Festivo dello Estinto** burn in the
  unlock phase of the Methuselah who controls the card (§7, defect 23). That
  differs only when someone else controls the bearer.

**Hand play (§0.4).** The Blind Spot and Goblinism tests start from the
registry as it was before those cards were built (`registryWithout`).

**Bots.** They play Blind Spot for a vampire that can act, against a minion
that can block. Shadow Twin never hits their own minion, and prefers a kill.
Neither Goblinism nor Rampage burns their own location, and Horseshoes no
longer hits their own minion.

**Open question.** Shadow Twin can name the acting minion itself, because the
card says "any minion".

**Progress.** The Kiasyd deck is at 100%. It has its playstyle and its line
(§6).

**Tests.** `tests/cards/lasombra-naming.test.ts` and
`tests/ai/lasombra-scoring.test.ts`. All five cards are in the fuzz decks.

### 8.11 Wave G11 (December 23, 2026)

- **Legacy of Caine:** `attach` with the scope `others`, the static
  `cannotHuntAsNormal`, which only `auraBlocksHunt` reads, and
  `bearerStealHunt`, which is Week of Nightmares' hunt for one bearer.
- **Vicissitude Poisoning:** `bearerPoison`. It counts on `onCardPlayed`, and
  burns on `onCombatEnded` and on a new hook, `onActionEnded`, which fires as
  the action leaves the stack.
- **Political Seizure:** `contestLocation`, and a `contests` link on
  `ContestedCard`. `contestKeyOf` is the one place that says what a card is
  contested as: its name, or, for a location that isn't unique, that one card.

**Two new events.** `ContestSeized` moves the location to its new controller,
and `ContestLapsed` takes Political Seizure out of a contest that ends without
its being yielded. Both are public.

**Where this differs from §1**

- **Political Seizure doesn't need a Lasombra.** §1 says that it does, but the
  card prints no such line, and a clan icon on a master isn't a requirement
  (p. 10).
- **Vicissitude Poisoning remembers nothing.** §1 marks the vampire as the
  count passes the capacity and checks again at the end. The check at the end
  gives the same result alone, so there's no mark. If the count passes the
  capacity outside any action or combat, the vampire burns as the next one
  ends.

**Endings of a seizure that §1 doesn't list**

- With two of them on one location, the first clockwise from the yielding
  Methuselah takes it. The other goes on contesting what was taken.
- If its player gets a real copy too and wins with that, the seizure burns.
- A location from a minion that has left play goes on any minion of its new
  controller [RTR 19960112]. If they have none, it burns.
- Nobody controls a contested location, so when one is taken, High Museum of
  Art pays its new controller and costs nobody. `onControlChanged` passes
  `null` for the Methuselah who lost it.

**Hand play (§0.4).** `hand-play-shakar.test.ts` names Oath of Loyalty,
Society of Leopold, and Tragic Love Affair now. Hand play refuses them for the
same reasons.

**Bots.** They poison only a rival's vampire that has Vicissitude, a small one
first. They contest their prey's location first. A hunt that steals is scored
as a hunt: from a rival's vampire that has blood, if there is one. Week of
Nightmares' hunt is scored the same way now, so a Ravnos no longer steals from
its own side, or for nothing, unless it must hunt.

**Progress.** Sabbat War's Lasombra deck is at 100%, so all three decks are
complete. It has its playstyle and its line (§6).

**Tests.** `tests/cards/lasombra-kernel-masters.test.ts` and
`tests/ai/lasombra-scoring.test.ts`. All three cards are in the fuzz decks.

### 8.12 Real-deck fuzz games (December 23, 2026)

`LASOMBRA` in `tests/engine/fuzz-decks.ts` seats these decks:

| Set | Deck |
| --- | --- |
| Sabbat Preconstructed | Parliament of Shadows |
| Sabbat War | Lasombra |
| Heirs to the Blood | Kiasyd |
| Sabbat War | Tzimisce |

The seeds were 53, 139, and 258, chosen from a search of seeds 1 to 300.
Since Bundle H's wave H2 moved every random game, the three files play seeds
942, 902, and 519, from a search of seeds 300 to 989. Wave H5 moved those games
again. No seed from 1 to 1200 plays everything that seed 519 was chosen for, so
there are now four files: seeds 7, 366, 928, and 1014. Together they play every
card in the table.

**Not in the table,** because no option names them: Carolina, Charles,
Ermenegildo, Lisette, Omme, Roderick, Mitchell, Lucita, Antón, Gratiano, and
Antonio Delgado. Their abilities are numbers or permissions, and Antonio's
unlock is offered as `unlock:discard:<minion>`.

**A gap in the fuzz's capacity check, fixed.** Seeds 62 and 163 failed with
"capacity fold for C-v8: expected 8 to be 9". In both, a Discipline master
moves onto that vampire (`PermanentMoved`), as Absorb the Mind's steal does.
The check in `tests/engine/fuzz-game.ts` took a moved card's capacity bonus
off the old bearer and never added it to the new one. The engine was right.
