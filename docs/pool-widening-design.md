# Widening the card pool beyond V5 — the phased plan

**Status 2026-09-08 (`platform v0.8.0`): the MACHINERY is built and
green; the POOL is back to V5-only, deliberately.**

- §0 **NO PARTIAL CARDS** is binding, and is now enforced by the build
  rather than by discipline.
- Phases 0, 1 and 2 built the pipeline — the config split, the group
  rule, the sect/title fixes, the ambiguity-resolving importer.
- **Phases 1 and 2 were then rolled back** (§7). They had admitted 1,104
  vampires with inert abilities, which §0 forbids. `crypt-groups.json` is
  `"groups": []` and the registry is byte-identical to a V5-only build.
- §4 decided (a) print-faithful; §5 decided (c) context-then-report; §7
  decided (a) roll back and re-widen behind the card waves. All on the
  owner's word.

Pool now: **crypt 217, library 444, total 661 — every one of them
whole**, which `tests/cards/no-partial-cards.test.ts` asserts over the
entire registry.

Written 2026-09-08 against `platform v0.7.4`. Every number is measured
from `data/vtes-raw.json` (4,149 KRCG cards, already local — no network
fetch) and `src/cards/registry.json`, not estimated.

Supersedes the one-line note in CLAUDE.md's queue ("PHASE 8 — widen the
pool beyond V5. The months-long one").

---

## §0 NO PARTIAL CARDS (BINDING — owner rule, 2026-09-08)

> *"We can't half-ass any card, ever. We need all cards added to this
> platform working at 100% entirely or we literally can't play the game
> correctly. Never skimp on building cards."*

A card is **in the pool** only when it does everything it prints. Not
most of it, not the common case, not "the ability is rare so it can
wait." A vampire whose printed ability does nothing is a card that plays
wrong every time that ability would have mattered, and the player has no
way to see it happen.

This governs every phase below and outranks any counting argument in
them. Where a phase in this document says a card is "cheap" or "free", it
means cheap **to admit**, and §7 exists because that distinction was
elided once already.

Concretely:

- A card with a known-missing clause does not get flipped in
  `config/supported.json`. That rule already existed (CLAUDE.md, "Card
  registry rules"); this states the reason.
- "Reported as inert" is **not** a substitute for implemented. Telling
  the player a card does nothing is honest, and an honest wrong card is
  still a wrong card.
- Admitting a card to the registry is a promise about it. If the ability
  is not built, the card does not come in yet.

---

## §1 The finding the whole plan rests on

**Crypt and library are gated in completely opposite ways.** From
`validateDecks` (`src/ui/decks.ts`):

- **A library card that is not implemented makes the whole deck
  unplayable.** Hard gate, per card.
- **A crypt card is never gated on support at all.** Any crypt id in the
  registry plays. An unimplemented ability is reported as `inertAbilities`
  — *"the vampire is a real card with real stats and the game plays fine
  without its text"* — and is explicitly not fatal.

That is why the pool already reads "99/217 have implementations, and ALL
217 play correctly".

So widening the crypt is nearly free, and widening the library costs one
card wave per card. **Every phase below is ordered by that fact.**

### What the crypt actually carries

Verified for the 347 candidates in §3, and for the existing 217 by
`tests/ui/crypt-sect-title.test.ts`:

| Field | Source | Risk |
| --- | --- | --- |
| Capacity | KRCG `capacity` | none — 0 missing |
| Clan | KRCG `clans` | none — 0 missing, and KRCG already uses **V5 clan names** ("Ministry", not "Follower of Set"), so V5 clan filters match legacy vampires |
| Disciplines | KRCG `disciplines`, level by letter case | none structurally — but see §4 |
| **Sect** | **parsed from card text** | the one that can rot |
| **Title** | **parsed from card text** | the one that can rot — titles are votes |

Sect and title are the only two facts not read straight from the data.
Both are verified clean for the current 217, in both directions (nothing
missed, nothing invented).

---

## §2 Phase 0 — the groundwork (do this whatever else is agreed)

Small, and every later phase needs it.

1. **Split the pool filter.** `config/v5-sets.json` admits *whole sets*,
   and `scripts/build-registry.mts:171` is one line:
   `cards.filter((c) => intersectSets(c, poolSets).length > 0)`. Widening
   by set drags in that set's library cards, which are hard-gated — so a
   set-level widening breaks decks. Add a second config
   (`config/crypt-sets.json`) and admit a card if it is in the V5 sets
   **or** it is a vampire in the crypt sets.
2. **Keep precons scoped to the V5 sets.** `collectPrecons(inPool,
   poolSets)` derives from the same snapshot; unscoped, it will emit
   half-built decks into the picker.
3. **Exclude Imbued explicitly.** `isCryptRaw`
   (`scripts/krcg-common.mts:63`) returns true for `"Imbued"`, and there
   are 20 outside the pool. They are not vampires — life instead of
   blood, conviction, powers — and the engine has no model for them. See
   §8.
4. **De-hardcode the count assertions.** 661 / 444 / 217 appear in tests
   and in CLAUDE.md. Pin the *reason*, not the count (CLAUDE.md: "an
   assertion about a total set is a hostage to every future change").
5. **Two small decisions, cheap now and expensive later:**
   - **Laibon.** 6 candidates print `Laibon`. The importer's regex matches
     the word but `Sect` is `camarilla | anarch | sabbat | independent`
     (`src/engine/state.ts:129`), so they land sectless. The V5 rulebook
     does not mention Laibon at all — I searched it. Owner call: map to
     Independent, or exclude.
   - **Inner Circle.** The engine values `innerCircle` at 4 votes
     (`TITLE_VOTES`), but the importer's title table has no entry for it,
     and its parse matches single words only — "Inner Circle" is two. No
     V5 crypt card prints it, so nothing is broken today. But a card in
     the pool reads *"Requires a prince, justicar or Inner Circle
     member"*, so the first legacy Inner Circle vampire admitted would
     parse titleless and silently lose 4 votes.

**Deliverable:** the registry can admit crypt from outside the V5 sets,
and nothing else changes. Fully reversible — revert the config.

---

## §3 Phase 1 — crypt, groups 5–7 (the easiest real win)

**347 vampires, no engine work.**

Every crypt card is printed with a **group number** (1–7): a
compatibility band. A deck's crypt may only mix **adjacent** groups (5+6,
6+7 — never 5+7). The current pool is group 5:2, 6:188, 7:27, so groups
5–7 are the vampires that can legally sit alongside what is already
there.

| | count |
| --- | --- |
| Bare text **and** every discipline already used by the pool — completely correct, completely usable | **34** |
| Every discipline usable (some have ability text that will be inert) | **150** |
| Structurally correct and playable; part of the discipline line inert | **347** |
| …of which Laibon, pending §2.5 | 6 |

Mostly from Keepers of Tradition (82), Heirs to the Blood (56), Lords of
the Night (40), The Unaligned (33).

**Be honest about what this buys.** These are *more bodies with correct
stats, sects and titles* — useful for politics immediately, since votes
come from titles. It is **not** 347 new strategies: 197 of them carry at
least one legacy discipline that no card in the pool requires (§4), so
half their discipline line does nothing until §6.

**Tests:** `tests/ui/crypt-sect-title.test.ts` already walks whatever the
registry holds, so all 558 are covered by it — sect and title verified in
both directions. `tests/cards/pool-widening.test.ts` pins the pipeline's
negative space (no library admitted, no Imbued, no unconfigured group, no
Laibon, precons still V5-only) with a control that the widened set is
non-empty, so those five cannot pass by matching nothing.

### What Phase 1 actually cost, in hindsight

Three things the plan did not predict, all caught by the existing suite:

1. **`CLANS` had to grow, 14 → 35.** It is what Consanguineous Boon
   offers, and p. 49 says "an EXISTING clan … even if no vampires of the
   chosen clan are in play" — every clan *in the pool*. The bloodlines and
   the antitribu arrived with the widening, so a card offering 14 of 35
   would have been wrong by its own citation. Hand-listed still (the
   kernel stays free of the card data); `clan-vocabulary.test.ts` now
   asserts `CLANS` equals the registry's set exactly.
2. **Two count-hostage tests fell**, exactly as §2.4 predicted — the clan
   count (14) and the city-contest list (Mannheim/Pittsburgh). Both
   rewritten to pin the reason.
3. **The bundle grew ~163 KB** (1,108 → 1,271 KB raw, 244 → 271 KB
   gzipped) from 341 extra registry entries. Worth knowing against
   phase 9's first-paint work, though it is dwarfed by the banner.

One rules correction worth recording: a first draft of the contest test
asserted that a shared city must be claimed by *different* titles. That is
wrong — the widened pool has two Princes of Chicago, and p. 39 says a city
title is contested by any vampire claiming **any** title to the same city,
so the same title is the primary case, not an anomaly.

---

## §4 The legacy-discipline problem (a decision, not a phase)

The pool knows 11 disciplines: `ani aus cel dom for obf obl pot pre pro
tha`.

The 347 candidates bring 18 more — `nec`(39) `dem`(28) `chi`(24)
`vic`(23) `obt`(23) `qui`(22) `ser`(19) `san`(10) `vis`(10) `thn`(10)
`val`(9) `dai`(7) `obe`(6) `myt`(5) `tem`(4) `spi`(4) `mel`(4) `abo`(3)
— the Necromancy / Dementation / Chimerstry / Vicissitude / Obtenebration
/ Quietus / Serpentis family.

Nothing breaks: they are stored correctly, the UI prints discipline codes
generically, and `disciplineOk` simply never matches them. **They are
inert, not wrong.**

**The decision:** V5 folded several of these into new disciplines
(Necromancy and Obtenebration into Oblivion, much of Serpentis into
Protean). Two readings:

- **(a) Print-faithful.** A legacy card says Serpentis, so it *is*
  Serpentis — a distinct discipline. Legacy cards work with legacy cards;
  V5 cards do not see them. This is what the code does today, by
  accident, and it is almost certainly correct — the Golden Rule (p. 16)
  says card text wins.
- **(b) Translate.** Map `ser` → `pro` etc. so legacy vampires can use V5
  cards. Simpler decks, but it rewrites printed card text, and every
  mapping is a judgement call.

**Recommendation: (a).** It needs no code and no rulings. It does mean
legacy vampires are politically and statistically useful long before they
are mechanically interesting, which is the honest trade.

---

## §5 Phase 2 — crypt, groups 1–4 — **DONE**

**Status 2026-09-08: complete.** Attempted, rolled back on a blocker,
resolved by owner decision (c), and landed. **Crypt 1,680, library 444,
total 2,124** — every group, 61 advanced printings, 36 clans.

### The blocker, and how it was resolved

Crypt names stop being unique across all seven groups: **73 bare names
cover 148 cards**, in two shapes — base vs advanced at the same group
(`Alan Sovereign (G3)` / `(G3 ADV)`) and the same vampire in different
groups (`Annabelle Triabell (G3)` / `(G6)`). Deck lists match by name, so
V5 precons round-tripped as *illegal*: a bare name resolved to a group-2
vampire inside a group-6 deck.

**Owner decision: option (c) — context first, ambiguity reported when
context does not settle it.** Built as:

- `findCards()` returns EVERY printing a written name could mean, rather
  than silently preferring one. An exact spelling is unambiguous by
  construction because the group is part of it.
- **A bare name always means the BASE printing.** Base and advanced share
  a group, so no context could separate them, and every deck list marks
  the advanced one explicitly (p. 6). Treating a bare name as ambiguous
  would reject lists that are perfectly clear.
- `importDeck` runs **two passes**: pass one resolves every unambiguous
  line and records the deck's groups; pass two settles the rest against
  them via `narrowByGroup`. What the group rule guarantees is what makes
  this safe rather than a guess — a crypt spans at most two consecutive
  groups, so a candidate that cannot sit beside the groups already seen
  cannot be the one meant.
- Anything still unsettled is **reported with its candidates**
  ("several cards are called that — write the group, e.g. …"), never
  guessed. A deck importer that guesses builds a deck the player did not.

### What landed and stays

- **The group rule itself**, `cryptGroupProblem()` in `src/ui/decks.ts`,
  wired into `validateDecks`'s `illegalDecks` with seven tests. p. 4/6:
  *"a single group or from two consecutive groups. This does not restrict
  a Methuselah from stealing vampires from other groups through play."*
  That second sentence is why it is a deck-construction check and never an
  engine one. `ANY` (Anarch Convert, New Blood) is a wildcard, dropped
  before the span is measured.
- **A real bug in the sect/title parser.** An advanced vampire's text
  opens `"Advanced, Sabbat bishop"`, and the sect clause is anchored to
  the start — so the prefix hid the sect *and the title* on every advanced
  card. Invisible while the pool was V5-only, which has none; groups 1–4
  brought 22, four of them titled, and **a lost title is lost votes**.
  Fixed in `importCryptCard` by stripping the marker before the clause is
  read (p. 6: "an advanced card is a type of vampire card", so the marker
  is not part of the clause).

### What blocked it: crypt names are no longer unique

**73 bare names are ambiguous, covering 148 of the 1,684 cards.** Deck
lists are matched by name, and with one group range a bare name was
unique. Across all seven it is not, and the ambiguity has two shapes:

- **Base vs advanced, same group** — `Alan Sovereign (G3)` /
  `Alan Sovereign (G3 ADV)`. The larger share.
- **Same name, different groups** — `Annabelle Triabell (G3)` /
  `(G6)`.

The symptom is not subtle: three deck-import tests failed, including
V5 precons round-tripping as **illegal** because a bare name resolved to a
group-2 vampire in a group-6 deck.

### Two more findings, both from the same root

The `Advanced,` marker sits BEFORE the sect clause, and **two separate
places read that clause by its first word**:

1. `importCryptCard` — fixed above, and worth 22 sects and 4 titles.
2. `widenedCrypt` in the registry builder — the Laibon exclusion read the
   first word too, so **four advanced Laibon walked straight through it**.
   Caught by the sect test, not by inspection. Fixed the same way.

That is the "one question asked in two places" lesson arriving on
schedule, and it was nearly a third: a second copy of the group rule was
written beside `validateDecks`'s other p. 14 checks before it was noticed
that `deckimport.ts` already had one. There is now exactly one
`cryptGroupProblem`, in `decks.ts`, and the importer calls it.

### The cost, measured

- **Bundle 1,271 → 1,760 KB raw** (271 → 346 KB gzipped). The registry is
  now 2,124 entries. Against phase 9's first-paint work this is no longer
  negligible — it is a quarter of what the banner costs.
- `simulate` unchanged at ~17 games/sec.

**1,199 more vampires** (group 1:119, 2:403, 3:261, 4:416).

Same zero engine cost per card, but it needs one real rule first:
**crypt-group legality is not modelled anywhere** — `decks.ts` never
looks at `group`. Today that does not matter, because the whole pool is
5–7. Admit groups 1–4 and players will silently build illegal crypts.

So Phase 2 = the group-adjacency rule in `validateDecks` (a deck problem,
reported like any other), then the cards. Do it *after* Phase 1 has been
played for a while, so the rule lands with something to test it on.

---

## §6 Phases 3–5 — the library, in three tranches

**1,920 cards.** By type: Action 404, Master 395, Combat 336, Action
Modifier 202, Reaction 158, Political Action 154, Equipment 143, Ally 99,
Event 40, Retainer 40.

**There is no free lunch here.** Only **3** of the 1,920 share printed
text with an already-implemented card, so "same card, different name"
is not a shortcut worth building tooling for.

The tranches, cheapest first:

| Phase | Tranche | Count | Why this order |
| --- | --- | --- | --- |
| **3** | Requires **no discipline** | **1,130** | No discipline prerequisite, so each is reachable by any vampire; many are Masters and Equipment, the shapes the CardSpec vocabulary covers best |
| **4** | Requires only **pool disciplines** | **275** | Playable by the existing crypt the day they land |
| **5** | Requires a **legacy discipline** | **515** | Gated on §4 and on Phase 1/2 — pointless before there are vampires who have those disciplines |

Each card follows the existing workflow unchanged (CLAUDE.md, "Adding a
card"): read the text from the registry, express as a `CardSpec` or a
hand-rolled `CardHandler`, deterministic scenario test asserting the
negative space, flip `config/supported.json`, rebuild, add to the fuzz
decks.

**Sequence within a tranche by mechanic, not alphabetically.** The waves
that went fastest in phases 1–7 were the ones that shared a primitive.
Expect the vocabulary to grow; extend it when a pattern recurs, per
principle 6.

**This is where the months are.** At the ~15–25 cards per wave this
project has sustained, tranche 3 alone is dozens of waves. It is also
the only part that is genuinely optional: Phases 0–2 stand on their own.

### How a legacy library card reaches the pool — STARTED 2026-09-09

**There is no config file for the library, and that is the design.**
The crypt needs `config/crypt-groups.json` *and* a wholeness gate,
because a vampire can be legitimately whole with no implementation at
all — it prints no ability. A library card has no such case: its text
*is* the card, so "implemented" and "may be in the pool" are the same
question. `widenedLibrary` in `scripts/build-registry.mts` therefore
reads `config/supported.json` and nothing else.

That makes §0 structural rather than enforced. There is no lever that
would let the library get ahead of the card waves, because the only way
to admit a card is to implement it. Adding one is the ordinary workflow
(CLAUDE.md, "Adding a card") — flipping the id in `supported.json` both
implements it and admits it, in one edit.

### Wave 1 — the legacy weapons (14 cards), 2026-09-09

Library **444 → 458**. Chosen because their entire printed text is a
strike, which is the shape `spec.weapon` already covers:

Desert Eagle, Bang Nakh — Tiger's Claws, Bastard Sword, Meat Cleaver,
Sengir Dagger, Blow Torch, Saturday-Night Special, Submachine Gun,
Chainsaw, Gas-Powered Chainsaw, Sawed-Off Shotgun, Brass Knuckles,
Combat Shotgun, Mark V.

**One thing the vocabulary could not say**, and six of the fourteen
print it: `weapon.usableOnce: "combat" | "round"`. Both latches already
existed on the combat frame (`usedThisCombat`, `usedThisRound`, the
latter emptied by the engine at the start of every round); the gate is
on OPTIONS, and the strike is spent when it is CHOSEN, not when it
resolves — a dodged strike was still a use.

**Keyed on the CARD INSTANCE, not the bearer.** The ruling is explicit:
*"a second copy allows a second use in the same combat"*
[ANK 20230316]. Keying it to the bearer would silently take a strike
away from anyone holding two Chainsaws. Note this is the opposite of
`spec.combatLimit`, which is per combat FRAME — a recorded deviation in
CLAUDE.md, and the two must not be confused.

### Wave 2 — the legacy locations (13 cards), 2026-09-09

Library **458 → 471**. Ten hunting grounds plus three lock-grant
locations:

**The ten hunting grounds** (Amusement Park, Base, Campground, Corporate,
Fetish Club, Institution, Morgue, Port, Shanty Town, University) print the
same clause as the twelve already in the pool and take the same
`huntingGround` helper — zero new code. **The clan icon is decorative**:
every hunting ground carries one (the V5 Society is Toreador, Zoo is
Gangrel) and none restricts who plays it or who gains the blood, so
Amusement Park being a Brujah antitribu card costs nothing.

**London Evening Star, Tabloid Newspaper** is WMRH Talk Radio without the
pool penalty; **Monastery of Shadows** is a seat `handSize` static plus a
capacity-filtered stealth grant. Both were already sayable.

**The Mausoleum, Venice** needed one knob: `lockGrant.extraUnlessInPlay`,
for *"with an additional +1 vote if the card named /Ventrue Headquarters/
is not in play"*. "In play" is ANY Methuselah's, and the amount is now
asked twice — the option's label and the grant — so both read one
`voteAmount` helper. A label saying "+2" over a grant of 1 is exactly the
drift CLAUDE.md warns about.

#### What this wave found: a library card's clan is not a clan

`clan-vocabulary.test.ts` broke, and it was right to. It derived the
clan vocabulary from **both** card kinds, which was harmless while the
library was V5-only — every library clan was also a crypt clan. The
legacy library brought in Giovanni, Osebo, Brujah antitribu and eighteen
more, and `CLANS` is what Consanguineous Boon offers, which p. 49 says
must be the clans **in the pool**.

A library card's clan is an ICON or a requirement, not a vampire. The
test now derives the vocabulary from the **crypt alone**, and a new
control asserts the library's icon-only clans really exist in the
registry and really stayed out of `CLANS` — otherwise the split is a set
that happens to be empty rather than a decision.

The same correction tightened the filter check: a clan literal in the
card sources is compared against `MinionState.clan`, so it must be a
**crypt** clan. Naming a library icon compiles, reads fine and matches
nobody — the "Assamite" bug, one widening later.

**This is the tax the library widening charges**, and it will recur:
every set derived from "the registry" has to be re-asked as "which card
kind, and why".

### Wave 3 — the legacy equipment statics (7 cards), 2026-09-09

Library **471 → 478**. Equipment whose whole printed text is a standing
property of the bearer — nothing to use, nothing to decide:

Aaron's Feeding Razor, IR Goggles, Hawg, Laptop Computer, Sacré-Cœur
Cathedral, The Signet of King Saul, Cloak of the Abalone.

Four needed nothing new (`maneuverPerCombat`, `pressPerCombat`, `bleed` +
`exclusiveKey`, `cannotBeBlockedBy.kinds` + the Living Manse
`notEquipment` opt-out). Three needed exactly one knob each:

- **`statics.hunt`** — "+1 hunt" on the BEARER. There was already a
  `hunt` on `PermanentAura`, and using it would have been the bug: an
  aura with no clan/sect/scope filter radiates onto *every* minion at the
  table, and `auraBonus` scans attached cards too. `huntAmountFor` now
  folds both, and the negative-space test asserts the other seats' minions
  are unchanged.
- **`cannotBeBlockedBy.minCapacity`** — the mirror of Rexton's
  `maxCapacity`, read through `capacityOf`.
- **`cannotBeBlockedBy.clans`** — a clan bar. **An ally has no clan**
  (`MinionState.clan` is nullable), and a null reaching `includes` is a
  silent false rather than a crash, so the null check is deliberate and
  pinned.

#### Two standing guards fired, and both were right

- **The equipment-tag guard** pinned Living Manse as the only card in the
  pool printing "does not count as equipment while in play". Sacré-Cœur
  prints the same clause, so the list is now two — and sorted, so spec
  order cannot break it.
- **The rules-panel guard** (`render.test.ts`) demanded that every printed
  sub-type in the pool be findable in How to Play. "Electronic" was new.
  This guard was written *for* the widening and it worked exactly as
  designed: the panel cannot quietly fall behind the cards.

Also: **the coverage guard** ("every supported card is named by some test
or fuzz deck") caught all seven before their tests existed. Between it,
the tag guard and the rules guard, the standing checks are now doing more
to keep a wave honest than the wave's own tests are.

### Wave 4 — legacy retainers and allies (7 cards), 2026-09-09

Library **478 → 485**. A life total and one static apiece, and **no new
vocabulary at all**: J. S. Simmons Esq., Tasha Morgan, Jackie Therman,
Childling Muse (retainers); Loyal Street Gang, The Knights, Gypsies
(allies).

#### The wave's real finding: `meetsRequirements`, fourth instance

Childling Muse requires a Malkavian, and the test that said so failed —
it was offered to a Brujah. `permanentActionOptions`, the **shared**
recruit-ally / employ-retainer / put-permanent-in-play enumerator, never
called `meetsRequirements`.

**This was not a new bug.** Four V5 cards were already affected:
Crypt's Sons (requires an anarch), Feral Hound (Ravnos), Szlachta
Assistant and Szlachta Bodyguard (Tzimisce) — every one of them could be
played by any minion at all. It is the fourth instance of this exact
shape, after the modifier/reaction loop, `requiresControlledTitle` and
the equipment compiler, and it is the second time the fix was applied to
one enumerator while a sibling went without. `legacy-minions.test.ts`
pins the V5 case as a regression, not just the new card.

#### …and the two bugs the fix then dealt in

Fixing the enumerator changes the option space, so every seeded fuzz game
reshuffles. Two failures appeared, and both were latent
(CLAUDE.md: *"a green fuzz before and a failure after usually means a
pre-existing latent bug just got dealt in"*):

- **An engine bug.** Crypt's Sons' `enterPlayBurn` picks a target at
  ANNOUNCEMENT and burns it at RESOLUTION. If the target is gone by
  then — burned in the combat the action provoked — `findMinion` returns
  null, the code fell through to `burnPermanent`, and that THROWS. A
  derived read must be total; it now checks `controllerOfEntry` first.
- **A test bug.** The fuzz's blood-conservation fold learns a vampire's
  capacity from the setup snapshot or a `VampireEnteredPlay` event. A
  TOKEN vampire (Waters of Duat, the Path cards) has neither — it emits
  `VampireTokenEnteredPlay` — so `cap` stayed `Infinity` and the fold
  added blood the engine had correctly clamped. The invariant was
  reporting a conservation failure against an engine that was right.

The fuzz's error wrapper now carries the STACK as well as the message: a
bare "no permanent in play: B-card-72" says nothing about which of ~460
cards asked for it.

### Wave 5 — the Praxis Seizures (13 cards), 2026-09-09

Library **485 → 498**. The hunting-ground treatment applied to politics:
thirteen political actions that differ only in the city name, built by
one `praxisSeizure(id, city)` helper. Amsterdam, Atlanta, Boston,
Chicago, Cleveland, Dallas, Dublin, Frankfurt, Houston, London, Miami,
Seattle, York.

**One new knob**, and the codebase had been waiting for it:
`refPutInPlay` gained `onActor` and `grantsTitle`.
`ReferendumFrame.cardInstanceId` has carried the comment *"kept so a
title-granting referendum can attach it on a pass"* since it was
written, and this is the first card to use it. The title is granted the
same way `permanent.grantsTitle` does it for a master — a `title` tag
plus a `TitleGranted` event — so one convention covers both and a card
filtering on titled minions cannot see one kind and miss the other.

#### The contested title — an assertion that was wrong, and the engine gap under it

The first cut of this wave left `unique` OFF, reasoning that *"this could
lead to a contested title"* merely DESCRIBES the rules and that
uniqueness here is the city rather than the card. Both halves of that
were wrong in a way worth recording.

**The engine's contest detector gates on `registry[name].isUnique`.**
Describing a contest is not the same as being reachable: without
`unique: true` the printed clause could never fire, and two Princes of
Chicago would simply coexist. The specs now set it — uniqueness *is* the
city, the card names one, and a second copy in play is the contest.

**Turning it on then exposed a real engine gap, pre-dating this wave.**
`burnPermanent` has always emitted `TitleLost` when a card tagged `title`
is burned. The CONTESTED path did not: `ContestBegan` pulls the card out
of the bearer's `attached` — "turned face down and out of play" (p. 17) —
and the bearer went on being a prince, granted by a card that was no
longer there. **Regent (V5) has the same shape**, so this was a live bug
in the existing pool, not something the widening introduced.

Fixed on both sides, because a contest can be won turns later:
`ContestBegan` now carries the `title` it took, `ContestedCard` holds it,
and `ContestWon` grants it back when the card returns to its bearer.
`tests/engine/contested.test.ts` pins all three, with a non-title card in
the same contest as the control.

**What is still not built, and matches nothing:** the LSJ ruling that a
weapon's optional maneuver cannot be used when its strike cannot
(Saturday-Night Special, Submachine Gun, and the V5 Assault Rifle and
AK-47). Its example card, Hidden Lurker, is outside the pool, and the
pool's own `handStrikesOnly` card — Immortal Grapple — is
`onlyAtCloseRange`, so it is played *after* the range step and the flag
clears at the start of each round. There is no ordering in this pool that
reaches the case.

**Fourteen of the twenty-seven stayed out.** Athens raises a Tremere
prince's capacity, and the rest each print a rider. §0: a card comes in
when all of it is built, so those wait for a wave that builds the rider.
The test asserts the pool holds exactly thirteen, so a later wave cannot
quietly admit a partial one.

They are not in the fuzz decks, and that is on purpose: the fuzz's
vampires are Sabbat and anarch, so a Camarilla-gated card would be dealt
and never playable — presence without exercise.

### Wave 6 — legacy referendums (4 cards), 2026-09-09

Library **498 → 502**. Autarkis Persecution, Perpetual Care, Exclusion
Principle, Rabble Razing — four political actions that differ only in a
filter and a resource, so they share **one** new primitive rather than
four bespoke ones:

```
refPerMinion { effect: "gainPool" | "burnPool" | "burnBlood", amount, who? }
```

`burnBlood` charges each MINION; the other two charge the seat, so the
effect decides who pays as well as what.

**One primitive, four filters is the risk**, and it is the "empty for the
wrong reason" shape: a filter that is too broad pays for minions the card
never named, one that is too narrow pays for none, and neither throws. So
each card has a case its filter EXCLUDES as well as one it includes —
allies counted by Autarkis (which says *minion*) and not by Rabble Razing
(which says *vampire*), capacity 4 spared where 3 burns, a torpid
Independent not paid by Exclusion Principle. A whole-table fail-path test
is the baseline every one of those is measured against.

**Two fixtures failed for the reasons CLAUDE.md warns about**, not the
cards: a torpid vampire cannot call the referendum it is meant to be
excluded from, and a vampire set to 0 blood has a MANDATORY hunt (p. 21)
and so cannot act either. Both moved off the caller.

#### Closed out from wave 3

Hawg's one-vehicle limit and Laptop Computer's one-per-minion limit were
asserted as TAGS. Both are now behaviour: the option really disappears
for a minion already carrying one, and Laptop Computer is still offered
to a different minion — the half that separates `exclusiveKey` from
`unique`.

### Wave 7 — legacy one-shot masters (6 cards), 2026-09-09

Library **502 → 508**. Ascendance, Vulnerability, Unnatural Disaster,
Effective Management, Tribute to the Master, Letter from Vienna.

The master compiler already had a one-shot path with its own effect
switch beside the permanent/attach path, so each card is one small case
in it: `gainPool`, `burnTorpidVampire`, `burnLocation`,
`cryptToUncontrolled`, `eachOwnReadyVampireBloodToPool`,
`lockAllMatching`. **This opens the largest remaining bucket** — 380-odd
legacy masters — at roughly one switch case per card shape.

#### Two rulings that answer the same question in opposite directions

May a card be played when it would do nothing? Both of these say so
explicitly, and neither answer is derivable from the card text:

- **Effective Management** — *"cannot be played when the target crypt is
  empty"* [RTR 20000501]. Gated in the OPTIONS enumerator, so an empty
  crypt makes it unplayable rather than a wasted master phase.
- **Tribute to the Master** — *"can be played with no ready vampire"*
  [ANK 20210717]. Deliberately NOT gated.

Guessing either would have looked right. Both directions are asserted.

#### Two things read the way this codebase has been bitten before

- **`burnLocation` keys on the printed `location` TAG, not the card
  type.** Living Manse and Sacré-Cœur are equipment cards that print
  "represents a location", and they are locations for every card that
  names one.
- **It searches attached cards as well as `seat.permanents`.** Reading
  only the seat's own list is the recurring bug here, and those two
  location-equipments are exactly the case that would have been missed.

Both burns read their target TOTALLY at resolution (`findMinion`,
`controllerOfEntry`): the target was fixed when the card was played and
can be gone by the time it resolves — the Crypt's Sons crash from wave 4,
one wave later.

### Wave 8 — legacy cost-modifier masters (7 cards), 2026-09-09

Library **508 → 515**. Therbold Realty, Centralized Background Check,
Bureaucratic Overload, and the four Path masters (Metamorphosis, Night,
Paradox, Typhon).

**The question that matters is WHOSE cost changes.** A seat-level
`playCostMod` reaches every Methuselah unless it says otherwise, so
"locations cost YOU 1 less" (`controllerOnly`) and "weapons cost an
additional pool" (everyone, its own controller included) are different
scopes written in almost the same words. Getting either backwards charges
the wrong table and nothing throws, so both are asserted in both
directions.

**One new knob for four cards:** `vulnerableTo.actorDamage`, for
*"…as a Ⓓ action that inflicts 1 unpreventable environmental damage on
acting vampires"*. It is the mirror of `bearerPenalty` — a price on the
ACTOR rather than on the card's bearer — and it goes through
`damageAfterAction`, the Daring the Dawn path, so it lands after
resolution and cannot be prevented. VAMPIRES only: an ally may take the
action and pays nothing, which is what the card says.

**A measurement worth recording: the legacy masters have no families.**
Clustering all 380-odd by normalised text shape found **no group of three
or more**. The hunting-ground and Praxis-Seizure multiplier does not
repeat here — from now on masters are hand-picked, a few per wave, and
the Path four are the largest family left.

**The Path masters' discount matches nothing today** (no card in the pool
requires Vicissitude, Obtenebration, Chimerstry or Serpentis) — the Wall
Street Night precedent, and fine under §0 because the card does
everything it prints. Their CLANS were checked the other way: a filter
naming a clan no vampire has would be the "Assamite" bug, so the test
asserts Tzimisce, Lasombra, Ravnos and Ministry all exist in the crypt.

### Wave 9 — legacy action modifiers (4 cards), 2026-09-09

Library **515 → 519**. Mantle of the Moon, Stiff Contempt, Spoils of War,
Acheron Vortex. Four cards, four small extensions:

- **`blockRestriction.who: "all"`** — "this action is unblockable" is the
  UNION of the two kind bars, not a new kind of state, so every site that
  already reads them is right with no change of its own.
- **`blockCost.kinds`** — and this one is load-bearing. "VAMPIRES must
  burn 1 blood to attempt to block" without a kind filter reaches allies,
  and an ally facing a blood-only toll *cannot pay and so cannot block at
  all* (p. 22). The card would read "vampires pay 1" and behave as
  "allies cannot block". Checked before the allies-cannot-pay-blood rule
  for exactly that reason.
- **`modifyAllIntercept.exemptDisciplines`** — Acheron Vortex spares
  minions with Necromancy or Obtenebration. Nothing in this pool carries
  either, so the exemption spares nobody today; the test gives a vampire
  `nec` by hand so the exempt branch actually runs rather than sitting
  inert until a legacy crypt wave lands.
- **`actionGainPool`** — the pool twin of `actionGainBlood`.

#### The bug this wave found in itself: two switches, one question

`actionGainBlood` had a case in `applySuccessEffects` — the ACTION-CARD
success path — and none in the action-MODIFIER apply path. Spoils of War
is a modifier, so it paid nothing and threw nothing. Both switches now
answer it. This is the "one question asked in two places will drift"
shape, caught only because the card was tested end to end rather than by
asserting its spec.

#### A test that passed for the wrong reason, caught by a seat check

The first Mantle of the Moon assertion — "no block options are offered" —
passed while the decision still belonged to ALICE, in the as-played
window, before the card had done anything. An action modifier's effects
land when that window CLOSES. The tests now assert `dp.seat === "Bob"`
before reading the block list, so the same mistake cannot pass again.

### Wave 10 — legacy referendum reactions (3 cards), 2026-09-09

Library **519 → 522**. Surprise Influence, Conflict of Interests,
Irregular Protocol.

All three are played by a NON-CALLING seat during the polling step
(p. 28) — machinery the V5 abstain cards already built, and the polling
enumerator already offers reactions to those seats. **Surprise Influence
needed nothing new at all.** The other two added three flags to
`forceAbstain`:

- `sameClanAsReactor` — "a vampire who belongs to the same clan as this
  REACTING minion", a filter against the card's player rather than a free
  choice.
- `callingMinionOnly` — "force THE ACTING vampire to abstain": one
  target, named by the referendum.
- `lockSelf` — "LOCK THIS REACTING VAMPIRE to force…", the mirror of
  `lockTarget`. Getting those two the wrong way round locks the wrong
  minion and still abstains the right one, so only the lock state tells
  them apart — which is what the test reads.

Both cards also carry *"cannot be used during a referendum that is
automatically passing"* [PIB 20150105]: an auto-passing referendum casts
no votes, so there is nothing to cancel. Carried per card rather than
applied to every abstain, because the two V5 cards using this effect do
not print the ruling.

**The as-played lesson from wave 9 repeated**, and the tests were written
for it this time: a reaction's effects land when its as-played window
CLOSES, and the polling step then resumes with the CALLER rather than
with whoever just played. Both are driven generically instead of assumed.

### Wave 11 — legacy action cards (6 cards), 2026-09-09

Library **522 → 528**. Computer Hacking, Vermin Channel, Art Scam, Dark
Mirror of the Mind, Kindred Intelligence, Forgery — numbers on a card,
and a number that never reaches the table is the quietest failure there
is, so all six are asserted through a real action rather than a spec.

Only one extension: `cryptToUncontrolled` reached the ACTION path.
Kindred Intelligence and Effective Management (wave 7) carry **the same
ruling** — *"cannot be played when the target crypt is empty"*
[RTR 20000501] — so one effect now carries one gate on both sides of the
card-type divide.

#### Two dead ends in the strike enumerator, found by the fuzz

Adding six cards reshuffled every seeded game and seed 8 stopped with
**no legal options at all** in `combat.chooseStrike`. Both causes were
latent, and the second is the one that mattered:

- **The weapon compiler duplicated the engine's "whose strike is it"
  rule** — and got it wrong. It read *"`strikes.acting === null` means it
  is the acting side's turn"*, which is true in a normal round and FALSE
  in an additional sub-round, where only the minions with additional
  strikes strike (p. 32) and a non-participant's `strikes[side]` stays
  null for the whole sub-round. An opposing bearer with the extra strike
  was offered nothing. It now uses the same rule as `nextStriker`. This
  is "one question asked in two places will drift", exactly.
- **A commitment can outlive the card it names.** The AK-47 rider commits
  the strike to the gun; if the gun is burned in between, the commitment
  bars the hand strike while the gun offers nothing. A commitment to a
  card that has left play is now no commitment.

Together those two produced an option list of length zero — a state the
fuzz asserts against directly, and one that no card test would have
reached. The fuzz's failure message now names the seat, the window and
the frame stack.

### Wave 12 — legacy rush and burn actions (4 cards), 2026-09-09

Library **528 → 532**. Arson, Bum's Rush, Ambush, Entrenching. Three of
them needed nothing new: `actionOnPermanent`, `actionEnterCombat` with
its maneuver rider, and `delayedReplace: "afterAction"` were all already
there. Entrenching added one flag, `actionGainBlood.ifActorBloodAtLeast`,
read at RESOLUTION on a total lookup — blood spent getting there counts
against the threshold.

#### Ambush's ruling exposed a gap in a V5 card

*"If the action is unblocked when it resolves and the target is unlocked,
the action fizzles (the cost is paid, it counts as successful, but no
combat occurs)."*

"Enter combat with a LOCKED minion" is a gate at ANNOUNCEMENT **and again
at RESOLUTION** — the target can unlock in between. Only the first half
existed: `lockedOnly` filtered the option list, and the rush then started
combat on success without re-reading it. **Fleetness superior (V5) prints
the same clause and had the same gap**, so this was a live defect in the
existing pool, not something the widening introduced.

`ActionFrame.rushRequiresLockedTarget` now carries the clause to
resolution, where the combat is skipped and the action still succeeds.
The test asserts the fizzle AND its control — the same trace without the
unlock, which must still fight, or the fizzle test would pass for a card
that never rushes at all.

**This is the second wave running where a legacy card's RULING found a
V5 card's missing half** (wave 11: the same empty-crypt gate on two card
types). Reading the rulings is doing more than filling in the new cards.

### Wave 13 — legacy political actions (5 cards), 2026-09-10

Library **532 → 537**. Transfer of Power, Tithings, Diversity, The Final
Nights, Consanguineous Condemnation. The first wave into the POLITICAL
ACTION bucket, which is 135 cards and the third-largest in tranche 1
after the masters and the plain actions.

Wave 6's `refPerMinion` counts minions INSIDE a seat. These five ask a
question ABOUT the seat, which is a different shape:

- **`refStealPerSeat`** — "you steal 1 pool from each Methuselah who
  \<condition\>" (Transfer of Power: richer than you; Tithings: controls
  no vampire above capacity 6). A steal is a TRANSFER, so the two halves
  are computed per victim: a seat with less than the card asks gives what
  it has, and the caller gains only what actually moved. The condition is
  read for every seat BEFORE any pool moves — otherwise taking from the
  richest seat first would change who is "richer than you" partway down
  the table.
- **`refClanDiversity`** — "each Methuselah gains X pool, where X is the
  number of CLANS to which his or her ready vampires belong". A tally of
  distinct clans, not of vampires. Three ready Brujah are one clan.
- **`refLockClan`** — "choose a clan; successful referendum locks all
  vampires of that clan", sharing Consanguineous Boon's terms
  enumeration: the clans in the POOL, not the ones on the table (p. 49).
  One question, one enumeration.

#### The first failure clause in the pool

The Final Nights prints *"If this referendum fails, the acting vampire
burns 1 blood"*, and nothing in the pool had a clause for a referendum
that did NOT pass. Neither existing hook could carry it:
`applyReferendum` is by contract never called for a failure, and
`onReferendumLost` iterates cards IN PLAY, while the calling card is in
the ash heap by then. So `CardHandler.applyReferendumFailed` was added as
the mirror of `applyReferendum`, called on the calling card's own
handler.

A CANCELLED referendum is still not a failed one
(`docs/abstain-gate-design.md`): it never resolves, so the hook never
fires for it, which is exactly what "if this referendum fails" says.

**The first version of that call threw on every blood hunt.** A blood
hunt is a referendum with no calling card and an empty `cardName`, which
`handler()` raises on — the guard the neighbouring line already spelled
as `rf.cardInstanceId &&`. Five test files went red at once. It reads the
registry directly now, so a referendum with no card simply has no failure
clause. **A new call beside an existing one should copy its guards before
it copies its shape.**

### Wave 14 — the political removal family (5 cards), 2026-09-10

Library **537 → 542**. Command of the Harpies, Excommunication,
Sacrifice, Permanent Vacation, Screw the Masquerade!.

Four of them are "choose a ready \<filter\>, then take something away
from it", which is one primitive, `refRemoveChosenMinion`, with four
filters and **three outcomes that are not interchangeable**:

| Outcome | What is left | Reachable afterwards |
|---|---|---|
| `loseTitle` | the minion, untitled | yes, it is still in play |
| `burn` | nothing in play | yes, from the ash heap |
| `removeFromGame` | nothing at all | **no** — p. 16 |

Burned and removed look identical on the table and differ entirely in the
ash heap, so both are pinned, and the removal is asserted against the
EVENT LOG as well: an absent name in an ash heap is empty for two
possible reasons, and only the log says which.

Screw the Masquerade! is the fifth, and it extended `refChooseSeatsBurn`
rather than adding a primitive: `chooseExactly` (the card says "choose A
Methuselah", where the primitive's default is any non-empty subset) and
`everySeatBurns` ("each Methuselah burns 1 AND the chosen burns an
additional pool" — the chosen seat pays both).

#### Tradition Upheld was pulled from this wave: the pool has no Caitiff

The wave was originally built with **Tradition Upheld** ("choose a ready
Caitiff … burn that Caitiff"). It compiled, its tests passed, and
`clan-vocabulary.test.ts` then failed it: **no vampire in the pool is
Caitiff.** 36 legacy vampires are, and none of them are in the V5 sets,
so with the crypt still V5-only the card could never find a target.

That is not a partial card — it does everything it prints — but it is an
**inert** one, which "No partial cards" (§0) exists to keep out just as
firmly: a card that can never do anything is a card that plays wrong the
moment somebody puts it in a deck. It was replaced with **Sacrifice**,
which wants the same primitive and the same burn outcome but filters on
*the same clan as the acting vampire* — relative to the caller, so it
stays correct however the crypt widens.

**Tradition Upheld is deferred to §7**, and it enters the pool for free
the day any Caitiff group opens. The guard is what caught this, and it
caught it for exactly the reason it was written: the lesson in CLAUDE.md
about registry-derived sets naming their card kind was learned on a clan
filter that named a clan the registry did not have.

### Wave 15 — the pay-to-keep sweeps (3 cards), 2026-09-10

Library **542 → 545**. Jericho Founding (locations), Kindred Segregation
(allies), Peace Treaty (weapons). One referendum burns a whole category
off the table, and every Methuselah is asked, card by card, whether to
ransom theirs at its printed pool cost.

`refBurnAllKeepable` raises **one choice frame per card**, which is the
largest fan-out of frames any card in the pool produces. Three decisions
shaped it:

- **The question precedes the burn.** Nothing is burned in
  `applyReferendum`; the burn lives in the answer. This is the Rutor's
  Hand rule — a ChoiceFrame raised during resolution only queues, and the
  obvious build there asked after the damage had landed. A ransomed card
  is therefore one that never left play, which the test asserts by the
  absence of any burn event rather than by a count.
- **Mandatory with two answers, not optional with a decline.** A declined
  optional choice is a plain `pass` the handler is never told about, and
  the burn lives on the decline.
- **Affordability is read at ANSWER time, not at raise time.** An earlier
  answer in the same sweep can spend the pool a later one needed. A seat
  that cannot pay is still asked and is offered only the burn, which is
  an option list that is short for the right reason.

#### The fuzz found a pre-existing hole in strike resolution

Adding these three to the fuzz decks turned seed 1 red with
`unknown minion` out of `strengthOf`, and stashing the deck change turned
it green again — the CLAUDE.md prediction exactly: *a green fuzz before
and a failure after usually means a pre-existing latent bug just got
dealt in.*

`inflict()` read both combatants with `getMinion`. **Strikes are chosen
in one window and resolved in another**, and a combatant can leave the
table in between — an ally paying a cost with the life that IS its blood,
a burn, a removal. The gap predates this wave by a long way; a card that
burns allies from outside combat simply made it reachable. `inflict` now
returns when either combatant is gone, which is also the right rule: a
minion no longer in play neither strikes nor is struck.

#### A stale deviation, corrected

CLAUDE.md's known-deviations list still named *"Rutor's Hand's
pay-to-opt-out"*. The card's own comment says it was completed
2026-09-03, `optOutBlood` is on its superior mode, and
`partial-support.test.ts` records the closeout. The line was removed. **A
deferral is a claim about the code as it was**, and this one had been
false for a week.

The tranche-3 backlog measured from the raw snapshot is **1,206** rather
than the 1,130 in the table above; the difference is 3 Conviction cards
(Imbued, out of scope) and cards this plan's earlier count classified by
a slightly different discipline test. Re-derive it rather than trusting
either number.

### Bundle K wave K8 — Charming Lobby, December 29, 2026

`docs/laibon-design.md` §8. Built Charming Lobby. All four Laibon decks are whole.

- **New:** an action that calls the referendum of another card, from the hand or in play; a card of
  the hand that's set aside, face down; and an automatic pass for the next referendum that any
  vampire calls. "The card that called this referendum" and "the action's card" can now be two cards.
- **Behavior changed on built cards:** Epikasta Rigatos can take back an action card during a
  political action, and still not a political action card [LSJ 20090430]. When a referendum that a
  card in play calls is canceled, that card stays in play. The caller used to get it in hand too.

### Bundle K wave K7 — the kholos, December 29, 2026

`docs/laibon-design.md` §8. Built Akunanse Kholo, Guruhi Kholo, Ishtarri Kholo, and Osebo Kholo.
The Ishtarri, Osebo, and Akunanse decks are whole.

- **New:** a title card that moves by itself to the oldest vampire who can have the title, a
  question for its bearer's controller on a tie, and a title contest whose cards are out of play.
  The card answers to the controller of the vampire that it's on (p. 10).
- **Behavior changed on built cards:** when a contested vampire is yielded, the cards that are
  face down on them are burned too. They used to end up in no zone. A vampire that can't play
  reaction cards is no longer offered one during a referendum (King's Favor, for example).

### Bundle K wave K6 — referendums, December 29, 2026

`docs/laibon-design.md` §8. Built Awe, Overseer, King's Favor, Political Flux, and Rumors of
Gehenna.

- **New:** votes bought with a card's X, votes that are cast and that the tally ignores, a card
  that goes into play when its vampire's votes decided the referendum, a number for the next
  oust to pay, and two master phase actions instead of one.
- **Behavior changed on built cards:** a title card burns when its vampire gains another title,
  or loses the title (p. 43, "Title"). It used to stay, and burning it later took the newer
  title away.

### Bundle K wave K5 — combat, December 28, 2026

`docs/laibon-design.md` §8. Built Elephant Guardian, Kerrie, Disguised Weapon, Improvised
Flamethrower, Riposte, The Death of My Conscience, and Rowan Ring.

- **New:** a weapon with a second strike that puts it out of play until the end of the action, a
  weapon that sends its victim to torpor and goes with them, a weapon that goes off when its bearer
  is damaged at long range, equipping while choosing a strike, and strength for cards burned from
  hand.
- **"A minion can have only one" now holds for a retainer.** `compileRetainer` ignored
  `exclusiveKey`, which no built retainer needed until Elephant Guardian.

### Bundle K wave K4 — blood and the unlock phase, December 26, 2026

`docs/laibon-design.md` §8. Built Palace Hunting Ground, Jungle Hunting Ground, Ugadja (G4),
Uchenna (G4), Kamiri wa Itherero (G4), Reliquary: Biague, and Reliquary: Akunanse Remains.

- **New:** a hunting ground that saves up its blood, a block toll on younger vampires only, a
  burn of an ally that blocks, blood moved from a vampire to an uncontrolled one as an action,
  a look at the top of any library, and a Discipline chosen each unlock phase.
- **`disciplinesListed`** says which Disciplines a card lists, for a card that isn't being
  played. `requiresDisciplines` answers for one line.

### Bundle K wave K3 — Abombwe and frenzy, December 26, 2026

`docs/laibon-design.md` §8. Built Devil-Channel: Hands, Devil-Channel: Throat, Invoking the
Beast, Predator's Mastery, Unseen Hibernation, and Secret Passage.

- **New:** a reflex line that cancels a frenzy card played on a vampire, whatever the card's
  type, a block bar on part of a kind of minion, a reaction that needs the action to be directed
  at the vampire that plays it, and a master that's burned to make an action fail.
- **Behavior changed on a built card:** Deep Song is a frenzy only at superior, where the word
  is printed. Its [ani] bleed isn't one.

### Bundle K wave K2 — what an action requires, December 26, 2026

`docs/laibon-design.md` §8. Built Shasa Abu Badr, Marijava Ghoul, Jibade el-Bahrawi,
Ganhuru, The Guruhi Are the Land, Psychic Projection, New in Town, and Legendary Vampire.

- **New:** bonuses for an action card that requires a Discipline, a record of the influence
  phase that a vampire came in, a pool for a successful bleed while a named vampire is
  ready, and an action modifier that adds blood to a hunt or unlocks after an equip action.
- **Behavior changed on built cards:** a card that takes "[a] or [b]" counts as requiring
  only the Disciplines that the vampire has.

### Bundle K wave K1 — the Laibon, December 26, 2026

`docs/laibon-design.md` §8. Opened Guruhi, Osebo, and Akunanse groups 3 and 4 and Ishtarri
group 4, and let the Laibon in, which admits 26 vampires with no ability. Built Tatu Sawosa,
Amavi, Batsheva, Cesewayo, Aren, Nangila Were, Khalu, The Parthenon, Enforcer, and
Ancestor's Insight.

- **New:** blood to cancel a predator's or prey's minion card, and a location that locks for
  a master phase action.
- **Three vampires came in from clans that were already open:** Guedado, Kamau Jafari, and
  Tsunda, who are Laibon.

### Bundle J wave J8 — Mata Hari, December 26, 2026

`docs/red-list-design.md` §8. Built Mata Hari (G4). The Anathema deck is whole, and so is
the bundle.

- **New:** a vampire who plays cards as if she were of any sect or clan, counted as such by
  the card's own effects and not once it's in play, cards that work only for a bearer of
  their sect or clan, and a mark that tells bots a play would do nothing.
- **Behavior changed on built cards:** Abbot, Blooding, Firebrand, Libertas, Khabar: Glory,
  Childling Muse, Stolen Police Cruiser, Crypt's Sons, Gift of Proteus, Sight Beyond Sight,
  Aching Beauty, and Saulot's three do nothing for a bearer who isn't of the sect or clan
  that they name. Gem Ghastly's ability no longer reaches Concealed Weapon or Piper. Under
  Siege requires any titled Sabbat vampire.

### Bundle J wave J7 — gear on the move, and Rabbat, December 26, 2026

`docs/red-list-design.md` §8. Built Heidelberg Castle, Germany, and Rabbat, The Sewer
Goddess (G4). The Alastors deck is whole.

- **New:** a window between two actions of another Methuselah, which opens only for a card
  that can be used there, several moves between two vampires for one lock, a strike that
  sends to torpor or burns an ally, hunt blood that goes to the pool, a minion that can't
  take directed actions, and one that blocks only actions at itself.
- **Behavior changed on built cards:** a slave with no ready member of its clan is no longer
  offered directed action cards.

### Bundle J wave J6 — the unlock phase, December 26, 2026

`docs/red-list-design.md` §8. Built Society of Leopold, Jayne Jonestown (G4), Sabbat
Threat, and Benedict Giovanni, Agent (G4).

- **New:** a card that takes blood from its bearer in the unlock phase, at a moment that the
  bearer's controller picks, an action that moves its own card, an unlock-phase ability that
  moves a named card, counters on a Methuselah that burn pool, and a vampire that other
  Methuselahs' vampires can steal in the unlock phase.
- **Behavior changed on built cards:** a Methuselah with two effects of this kind waiting,
  such as Deploy the Hand's counter and a threat counter, now picks which comes first.

### Bundle J wave J5 — strikes and damage, December 26, 2026

`docs/red-list-design.md` §8. Built Anastasz di Zagreb (G3), Juggler (G3), and Jaroslav
Pascek (G3).

- **New:** a title that gives fewer votes while another vampire with it is ready, a dodge
  that comes with an additional strike, a maneuver for blood once each combat, extra damage
  with melee weapons, and an action that damages several of the prey's vampires.
- **Behavior changed on built cards:** none.

### Bundle J wave J4 — after the block, and cards held back, December 26, 2026

`docs/red-list-design.md` §8. Built Hidden Lurker, Sleep Unseen, Skidmark (G4), and Lucas
Halton (G3).

- **New:** a second combat for the acting side after a block, a vampire that only superior
  Auspex can target, replacements that wait for a vampire's whole action, and blood instead
  of the lock for a block.
- **Behavior changed on built cards:** the acting Methuselah can now have a card to play
  after a block's combat, before Fast Reaction and Cardinal Sin: Insubordination. Bots
  value Fast Reaction more when the reacting vampire is close to beating the acting minion.

### Bundle J wave J3 — bleeds, rushes, and merged vampires, December 26, 2026

`docs/red-list-design.md` §8. Built Lucinde (G3), Antara (G4), Count Germaine (G4 and
G4 ADV), and Marcus Vitel (G3 and G3 ADV).

- **New:** a bar on weapons alone, a bleed bonus that depends on the vampires that the
  target controls, auras that need their holder to be a prince, a sect, or merged, a press
  for a merged vampire, and an action that burns a retainer.
- **Behavior changed on built cards:** none for players. Bots now choose what to burn with
  an action (Arcanum Investigator) by whose minion loses it: the prey's before anyone
  else's, and the strongest minion's first.

### Bundle J wave J2 — becoming Red List, December 25, 2026

`docs/red-list-design.md` §8. Built Red List, Trumped-Up Charges, Big Game, Rebirth, and
Echo (G4).

- **New:** a minion that becomes Red List, a window between a diablerie action and its
  blood hunt, referendum votes for each Red List minion in play, and a rush that gives a
  maneuver or press and an unlock against a Red List minion.
- **Behavior changed on built cards:** the rush into a marked Red List minion is the
  engine's own action, not one of the minion's cards (Enkidu, Alexis, and vampires played
  by hand). A minion that gained the trait shows a "Red List" badge.
- **Found, not fixed:** when Go-getter continues a blocked diablerie as if unblocked, the
  victim isn't burned (`continueActionUnblocked` doesn't call `commitActionDiablerie`).

### Bundle J wave J1 — four clan openings and the data cards, December 25, 2026

`docs/red-list-design.md` §8. Opened Giovanni 4, Ravnos 4, Lasombra 3, and Nosferatu
antitribu 4, which bring in 16 vampires that need no code. Built Madame Guil (G3), Alexis
Sorokin (G4), and Forced March.

- **New:** nothing in the engine. Giovanni is now a clan that the engine knows.
- **Behavior changed on built cards:** an action that steals equipment (Saankaláxt, Tutu,
  and now Alexis) doesn't offer the acting vampire's own equipment, or equipment that the
  acting vampire can't have. Bots no longer steal from their own minions.

### Bundle I wave I11 — Hartmut, Phillipe, and Inquisition, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Hartmut Stover (G3), Phillipe Rigaud (G4), and
Inquisition. Kindred Most Wanted's Gangrel antitribu deck is whole, which completes
Bundle I.

- **New:** a blood cost at the tally for voting against one vampire's referendums, pool
  for the Edge in the discard phase, a diablerie that a vampire must attempt, and an
  action that takes the titles of one or more vampires.
- **Behavior changed on built cards:** a diablerist no longer takes equipment that it
  can't have (Beast, Enkidu, and a second vehicle or other "only one" card). That
  equipment burns with the victim. Change of Target stops a second diablerie. A vote
  against a referendum with Cheval de Bataille shows its blood cost.
- **Found, not fixed:** a barred slave is offered directed action cards, AK-47 gives
  additional strikes without a limit, and nobody discards down when a ready vampire with
  a hand size bonus burns.

### Bundle I wave I10 — combat cards for the Gangrel antitribu deck, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Shadow Feint, Quick Meld, Harry Reese (G3), Black
Spiral Buddy, and Talons of the Dead.

- **New:** first strike for one round, a maneuver sold for one round, extra strike damage
  against allies that aren't mortal, an additional strike that a minion must use once each
  combat, and a master phase burn that belongs to the bearer's controller alone.
- **Behavior changed on built cards:** a vampire with Kaymakli Barrier isn't offered a
  directed action that it can't pay the additional blood for, on top of the action's own
  cost. The button shows that blood, and the bots count it. Survivalist is now a mortal,
  and Amam the Devourer no longer is, as their cards say.

### Bundle I wave I9 — Poker, Brick Laying, and Deploy the Hand, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Poker, Brick Laying, and Deploy the Hand. Black
Hand's Nosferatu antitribu and Toreador antitribu decks are whole.

- **New:** prevention records what its card required, so a weapon can burn itself when a
  Discipline prevents its damage. Also a weapon that's aggravated against one clan, an
  action on a location or a minion, and a referendum that gives counters to Methuselahs.
- **Behavior changed on built cards:** none in play. The log no longer shows more damage
  prevented than there was, and the table shows a Methuselah's counters as badges.
- **Found, not fixed:** Blood Fury's bar on prevention doesn't reach prevention that
  recurs each round (Tranquility Shield).

### Bundle I wave I8 — the rest of the Ventrue antitribu deck, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built March Halcyon (G2), Dominique (G2), Out of
Control, Antediluvian Awakening, and Thoughts Betrayed. Sabbat War's Ventrue antitribu
deck is whole.

- **New:** a bar on the blood hunt that the victim carries, a master that burns a vampire
  by clan, a tax in each unlock phase with a way out, a bar on strike cards, round damage
  for one round, and named counters on a card in play. `burnVampire` replaces
  `burnRecentVampire` (Toy Chest Test).
- **Behavior changed on built cards:** a blood store's offer that spends a master phase
  action can be used once for each action [LSJ 20020814]. This applies to Protracted
  Investment, Short-Term Investment, Slave Auction, Secret Horde, Swiss Cut, Ventrue
  Investment, and Powerbase: New York. Bots no longer burn their own vampire with Toy
  Chest Test or Vulnerability.
- **Found, not fixed:** Open War's fund and Maabara's move back to the library cost no
  master phase action, although both cards say "use a master phase action".

### Bundle I wave I7 — hidden cards and Marijava, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Kendrick (G2), Courier, Steam Tunnels, and
Marijava Thuggee.

- **New:** a look at a bled Methuselah's library, a look at the prey's library from a
  card in play, and damage to a vampire as a granted action. `peekPreyHand` replaces
  `unlockPeekPreyHand` (Gerard Rafin), and works in the master phase too.
- **Behavior changed on built cards:** none.

### Bundle I wave I6 — blood, pool, and unlocking, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Kyle Strathcona (G2), Venere Carboni (G3),
Ventrue Investment, Bay and Howl, Patronage, and Zillah's Tears.

- **New:** `oncePerTurnByName` counts by the table or by the Methuselah, for every card
  type. Also a store that starts with 1 blood for each vampire of a clan.
- **Behavior changed on built cards:** a canceled Instability still uses up the turn's
  only one.
- **Found here, fixed in wave I8:** an investment could be cashed only once a phase, even
  with a second master phase action.

### Bundle I wave I5 — votes, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Quentin (G2), Vincent Day (G2), Kindred
Manipulation, Demonstration, City Gangrel Connections, and Confusion of the Eye.

- **New:** `permanent.forcesAbstention`, which Kateline Nadasdy uses too, the
  `changeVotes` effect, and a referendum that knows whether it needs a titled caller.
- **Behavior changed on built cards:** bots now play abstention cards on rivals, and
  never on their own vampires.

### Bundle I wave I4 — bleeds and intercept, December 25, 2026

`docs/sabbat-clans-design.md` §8. Built Donatien (G2), Greta Kircher (G2), Matteus
(G2), Teresita (G3), and Yong-Sun (G2 ADV).

- **New:** a granted bleed at chosen Methuselahs, a paid title requirement
  (`paysToMeetTitle`), and intercept that can be bought more than once.
- **Fixed:** a bar on repeating a bleed didn't reach granted bleeds (Codex of the
  Edenic Groundskeepers).
- **Behavior changed on built cards:** a bot blocks with Ilyana Ravidovich when her
  blood can buy the intercept that she lacks.
- **Found, not fixed:** The Embrace and cards like it count as crypt cards in an ash heap.

### Bundle I wave I3 — rushes, bars, and the range, December 24, 2026

`docs/sabbat-clans-design.md` §8. Built Beast (G2), Enkidu (G4), Cailean (G2), and
Michael diCarlo (G4), who opened Banu Haqim group 4.

- **New:** a vampire that can't play action cards, a vampire that sets the range
  (`permanent.setRange`), and the first built Red List vampire (`RED_LIST_RUSH`).
- **Behavior changed on built cards:** a minion that can't have equipment can't get
  it from a strike, a combat card, or an auction. Vast Wealth burns an equipment
  that it can't place. Omael Kuman works only in his employer's combat.
- **Found, not fixed:** Vast Wealth leaves an equipment that its finder can't afford.

### Bundle I wave I2 — five library cards, December 24, 2026

`docs/sabbat-clans-design.md` §8. Built Shakar, Nosferatu Kingdom, Shadow of the
Beast, Quicken Sight, and The Path of the Feral Heart.

- **New:** a cost cut that asks the clan of the vampire that pays
  (`PlayCostMod.payerClan`).
- **Behavior changed on built cards:** the four Paths already built now cut costs,
  which they never did. A referendum to burn a card does nothing if the card has
  left play.

### Bundle I wave I1 — the Sabbat clan openings and their data vampires, December 24, 2026

`docs/sabbat-clans-design.md` §8. Opened Ventrue antitribu group 2, Nosferatu
antitribu groups 2 and 3, and Gangrel antitribu groups 3 and 4, and added groups
2 and 3 to Toreador antitribu. Built Dylan (G2), Lazverinus, Calebos, Jost Werner,
Ingram Frizer, Skryta Zyleta, Miller Delmardigan, Mitru, Christanius, and Jessica
(G2 ADV). The 37 vampires in those groups that print no ability came in with them.

- **New:** three clans in `CLANS`. No other engine code.

### Bundle H wave H8 — other minions, and the merge, December 24, 2026

`docs/anarchs-design.md` §8.8. Built Gengis (G3), Lord Ashton (G3), and Jeremy
MacNeil (G3 ADV), the first advanced vampire. Bundle H is complete: Anarch Barons,
Anarch Gang, and the Anarchs Gangrel deck are whole, and each has a playstyle and a
line of its own.

- **New:** the merge of a base and an advanced vampire (p. 37) for any pair, a loan
  that any Methuselah's vampire can take, and a hidden library search that belongs
  to another Methuselah's card.
- **Behavior changed on built cards:** a vampire back from the ash heap has its
  printed Disciplines, the winner of a title contest keeps the city, and bots don't
  swap the card on Storage Annex, which they could do without end.
- **Fuzz:** a check that every crypt card is in one place, and real-deck games with
  the three decks.
- **Found, not fixed:** rows 24 to 28 of §7. The last says how seldom bots take
  any action but a bleed.

### Bundle H wave H7 — how an action ends, December 24, 2026

`docs/anarchs-design.md` §8.7. Built Uncontrollable Rage, Force of Will, and The
Kiss of Ra, after the rule that Frenzy needed: "cannot use equipment" takes away
everything that equipment gives.

- **New:** an action that's canceled before it resolves, an action by a locked
  vampire, damage after resolution even if the action is blocked, and a hand-strike
  bonus that lasts for the action.
- **Behavior changed on built cards:** Frenzy, Form of the Bat, Drawing Out the
  Beast, and Terror Frenzy now bar a maneuver, a press, a Discipline, strength, and
  a cost reduction from equipment, and equipment that's burned to use it. Cards
  usable after resolution can be played before the damage of Daring the Dawn and
  the cards like it, as well as after.
- **Found and fixed:** a bar after Sniper Rifle left no legal strike, and a retainer
  stayed silenced after a canceled combat (§7, rows 17 and 18).
- **Found, not fixed:** rows 19 to 22 of §7. Two are about Change of Target.

### Bundle H wave H6 — combat, December 24, 2026

`docs/anarchs-design.md` §8.6. Built Xaviar (G3), Ecstatic Agony, Improvised
Tactics, and Frenzy.

- **New:** a round's own press that shares Trap's queue, bars that last one round,
  strength bought with blood, strength from the last round's damage, a press after
  damage, a draw each press step, a strike for 2R at long range, and a maneuver
  bought with blood.
- **Behavior changed on built cards:** none.
- **Found, and fixed before wave H7:** a maneuver or press that equipment gave
  survives a "cannot use equipment" bar (§7, row 16). It was known before.

### Bundle H wave H5 — referendums, December 24, 2026

`docs/anarchs-design.md` §8.5. Built Sundown (G3), Ilyana Ravidovich (G3), Michael
Luther (G3), and Free States Rant.

- **New:** a vote that a vampire's own text sells, intercept for blood on a crypt
  card, a lock that changes another vampire's votes, a draw as combat begins, and
  blood burned by points among ready vampires.
- **Behavior changed on built cards:** an ability that asks a question now gives
  the impulse back to the acting Methuselah (p. 8), as other abilities do. Bots
  don't burn a vampire's last blood for one vote from Mob Rule or Rant!.
- **Found, not fixed:** two defects in the votes that Mob Rule and Rant! sell (§7,
  rows 14 and 15).

### Bundle H wave H4 — looks, draws, and the unlock phase, December 24, 2026

`docs/anarchs-design.md` §8.4. Built Ramona (G2), Beckett (G3), Gerard Rafin
(G3), Kurt Densch (G3), and Ira Rivers (G3).

- **New:** blood moved between two of your vampires in the unlock phase, a look
  at a random card in your prey's hand, a private look at your top library card
  with a move to the bottom, an action that draws and then discards down, and an
  additional draw asked as a card is played.
- **Behavior changed on built cards:** none.
- **Found, not fixed:** nothing new.

### Bundle H wave H3 — rushes and one-line crypt rules, December 24, 2026

`docs/anarchs-design.md` §8.3. Opened Caitiff group 3, which admits only Eddie
Gaines (G3). Built Faruq (G2), Hrothulf (G3), Iliana (G2), Ruth McGinley (G3),
Stanislava (G2), and Eddie Gaines.

- **New:** a rush that costs the Edge, strength for the actor in a rush, a
  vampire that contracts can't target, first strike with a gun, retainers that
  lose their abilities for a combat, and a hunt that skips the next unlock.
- **Behavior changed on built cards:** none.
- **Found, not fixed:** nothing new.

### Bundle H wave H2 — becoming Anarch, and the cards that need one, December 24, 2026

`docs/anarchs-design.md` §8.2. Built Go Anarch, Galaric's Legacy, Skullduggery,
Border Skirmish, Smash and Grab, and The Mole.

- **New:** the rulebook's Become Anarch action (p. 24), one helper for every
  sect change, an action directed at several Methuselahs, and life burned from
  an ally or a retainer.
- **Rules corrected:** a title that doesn't fit its vampire's sect is dormant
  (p. 39). It gives no votes, ballots, or city, and doesn't meet a requirement.
- **Behavior changed on built cards:** every card that reads a title follows
  that rule. The Justicar cards offer only Camarilla vampires, and a Praxis
  Seizure's extra capacity goes with the prince's title.
- **Found, not fixed:** `docs/anarchs-design.md` §7, defects 9 to 13.

### Bundle H wave H1 — the Anarchs openings and their data vampires, December 24, 2026

`docs/anarchs-design.md` §8.1. Opened Gangrel groups 2 and 3, and group 3 of
Malkavian, Nosferatu, Toreador, Tremere, and Ventrue. Built Suzanne Kadim (G3),
Antonino (G3), Chandler Hungerford (G2), David Morgan, The Scourge (G3),
Katarina (G2), and Ingrid Rossler (G2). The vampires in those groups that print
no ability came in with them.

- **New:** one definition of the same unique vampire, by printed name without
  the group or the advanced marker.
- **Rules corrected:** two printings of one vampire contest, and you can't bring
  out a second copy of a vampire that you control (p. 17).
- **Behavior changed on built cards:** Gather and Tomb of Rameses III don't
  offer a second copy, and a stolen or borrowed vampire burns if its new
  controller has any printing of it.
- **Found, not fixed:** `docs/anarchs-design.md` §7, defects 6 to 8.

### Bundle G waves G10 and G11 — cards that name another card, and the kernel masters, 2026-12-23

`docs/lasombra-design.md` §8.10 and §8.11. Built Blind Spot, Song of Pan,
Shadow Twin, Goblinism, Zaire River Ferry, Legacy of Caine, Vicissitude
Poisoning, and Political Seizure. Kiasyd and Sabbat War's Lasombra are
complete, each with its playstyle and its line, so Bundle G is finished.

- **New:** a minion barred while one vampire acts, damage to any minion or
  retainer, an aura for allies of one sub-type, damage at the discard phase, a
  lock that makes an action fail, a bar on the basic hunt alone, a hunt that
  steals, a hook for the end of an action, and a contest over a card that isn't
  a copy.
- **Behavior changed on built cards:** Khabar: Glory, Shadow Cloak, and Festivo
  dello Estinto burn in their own controller's unlock phase. Bots play
  Horseshoes, Rampage, and Week of Nightmares' hunt better.
- **Found, not fixed:** `docs/lasombra-design.md` §7, defect 22.

### Bundle G waves G8 and G9 — minions entering play, and votes and ballots, 2026-12-23

`docs/lasombra-design.md` §8.8 and §8.9. Built Zillah's Valley, Shade, Mylan
Horseed, Jake Washington, Nocturn, Gratiano (G2), Alvaro, The Scion of Angelica
(G2), Antonio Delgado (G2), Covincraft, and Political Struggle. Parliament of
Shadows is complete, with its playstyle and its line.

- **New:** an action that unlocks any vampire, an ally that burns for blood, an
  ally whose recruit can be repeated in the same turn, ballots from a card, a
  hook for the end of a political action, a free unlock in the discard phase,
  and votes won from a rival's vampire.
- **Behavior changed on built cards:** none.
- **Found, not fixed:** `docs/lasombra-design.md` §7, defects 19 to 21.

### Bundle G waves G6 and G7 — a card's own strikes, and taking from the opponent (4 library, 4 crypt), 2026-12-23

`docs/lasombra-design.md` §8.6 and §8.7. Built Antón de Concepción (G4),
Aurora Van Brande, Paladin (G2), Luca Italicus (G4), Lord Leopold Valdemar
(G5), Tinglestripe, Absorb the Mind, Autonomic Mastery, and Darkness Within.
Library 1,103 → 1,107, crypt 444 → 448, total 1,547 → 1,555, supported
1,323 → 1,331. Parliament of Shadows is at 96%, Sabbat War's Lasombra at 90%,
and Kiasyd at 90%.

- **New:** one shape for a strike that a vampire's own card gives, a weapon
  whose version depends on the level it was equipped at, a stolen Discipline
  master, a strike that burns a retainer, a strike after which combat ends, and
  blood taken each round.
- **Rules corrected:** a dodge stops a strike that steals blood (p. 33), and
  two such strikes move their blood at the same time (p. 51). After a weapon's
  maneuver, an additional strike is chosen freely (p. 30). A maneuver that a
  combat card gives before range is for that round (p. 29).
- **Behavior changed on built cards:** §8.6 and §8.7 list them.
- **Found, not fixed:** `docs/lasombra-design.md` §7, defects 16 to 18.

### Bundle G waves G4 and G5 — intercept, and shadow strikes (10 library, 1 crypt), 2026-12-23

`docs/lasombra-design.md` §8.4 and §8.5. Built Aura Absorption, Folderol, Fae
Contortion, Eyes of the Night, Darksight, Lucita (G2), Arms of the Abyss,
Shadow Strike, Entombment, Shadow Body, and Oubliette. Library 1,093 → 1,103,
crypt 443 → 444, total 1,536 → 1,547, supported 1,312 → 1,323. Parliament of
Shadows is at 89%, Sabbat War's Lasombra at 89%, and Kiasyd at 80%.

- **New:** a maneuver or press for a blocker, stealth that depends on who's
  being bled, an incapacitating strike for allies only, a blocked action that
  continues only if it's of the right kind, and blood burned from the opponent
  after combat.
- **New rule:** a strike card's maneuver is used by playing the card in the
  determine range step, and it's then the round's strike (p. 29).
- **Behavior changed on built cards:** Aid from Bats, Diversion, Mercury's
  Arrow, Slam, and Thrown Gate follow that rule. A weapon's maneuver is refused
  if its bearer can't make that strike. Melange isn't attached if it has left
  the ash heap.
- **Found, not fixed:** `docs/lasombra-design.md` §7, defects 11 to 15.

### Bundle G wave G3 — stealth and failed blocks (6 library), 2026-12-23

`docs/lasombra-design.md` §8.3. Built Shroud of Night, Shroud of Absence,
Blanket of Night, Tenebrous Form, Stone Travel, and Vaulderie. Library
1,087 → 1,093, crypt 443, total 1,530 → 1,536, supported 1,306 → 1,312.
Parliament of Shadows is at 82%, Sabbat War's Lasombra at 73%, and Kiasyd at
66%.

- **New:** a combat-ends strike and a promise to cancel the combat for the
  acting minion (`actorCombatRider`), blood burned by an effect
  (`bloodCost` on the three `modify…` effects), a lock as the price of failing
  a block, and a card in play burned to fail one (`burnToFailBlock`).
- **Behavior changed on built cards:** a minion already attempting to block
  pays or resigns when Where the Veil Thins or Unthinkable Humiliation is
  played [LSJ 20031121-2]. Night Terrors' strike now obeys Immortal Grapple and Dog
  Pack.

### Bundle G wave G2 — vampires who pay, and the Pander opening (6 crypt), 2026-12-23

`docs/lasombra-design.md` §8.2. Opened Pander group 2 and built Mitchell,
Isanwayen, Pherydima, Francisco Domingo de Polonia, Virginie, and Angelica.
Crypt 437 → 443, library 1,087, total 1,524 → 1,530, supported 1,300 → 1,306.

- **New:** a rescue price that the rescued vampire raises (`rescuePrice`),
  blood for bleed, a pool to unlock, a lock for a master phase action, and a
  set of cards discarded for intercept.
- **Behavior changed on built cards:** Vast Wealth and Magic of the Smith now
  count as equip actions.
- **Found, not fixed:** Larissa Moreira and Haqim's Law: Retribution are
  offered after the bleed is blocked or resolved (`docs/lasombra-design.md`
  §7, defects 6 to 8).

### Bundle G wave G1 — the Lasombra and Kiasyd opening (18 crypt), 2026-12-23

`docs/lasombra-design.md` §8.1. Opened Lasombra groups 2, 4 and 5 and Kiasyd
group 4: 12 vampires that print no ability, and Carolina Vález, Charles
Delmare, Ermenegildo, Lisette Vizquel, Omme Enberbenight, and Roderick
Phillips March. Crypt 419 → 437, library 1,087, total 1,506 → 1,524, supported
1,294 → 1,300. Parliament of Shadows is at 69%, Sabbat War's Lasombra at 66%,
and Kiasyd at 53%.

- **New:** nothing in the engine. `CLANS` gains Kiasyd, and `DISCIPLINES`
  gains Mytherceria.
- **Found, not fixed:** Vast Wealth's equip action isn't marked as an equip
  action (`docs/lasombra-design.md` §7, defect 5).

### Bundle E wave E9 — the combat kernel (4 library), 2026-12-23

`docs/tzimisce-design.md` §8.10. Built Primal Instincts, Kraken's Kiss, Reform
Body, and Blood of Acid. Library 1,083 → 1,087, crypt 419, total 1,502 →
1,506, supported 1,290 → 1,294, precon decks 56 → 57. **Sabbat War's Tzimisce
is whole, and so is Bundle E.**

- **New:** a strike canceled for another (`cancelOwnStrike`); damage counted
  over a combat (`damageWatch`); a window for a vampire who would be burned
  (`burning`); and a strike resolution whose damage is applied together
  (`strikeBatch`), only under Blood of Acid.
- **Built cards changed:** none in what they do when nobody can save the
  vampire. §8.10 lists the ones whose code path moved.
- **Fuzz games with real decks** (`tests/engine/fuzz-decks.ts`): the bundle's
  four decks at one table, in three seeds.
- **Found, not fixed:** "prevent damage from the opposing minion's strike"
  cards also stop environmental damage (§8.3, row 21).

### Bundle E waves E7 and E8 — blocks, extra draws, and hidden cards (5 library, 2 crypt), 2026-12-23

`docs/tzimisce-design.md` §8.8 and §8.9. E7 built Read the Winds, Cardinal
Sin: Failure of Mission, and Neighborhood Watch Commander. E8 built Count
Vladimir Rustovitch (G4), Duality (G4), Pulse of the Canaille, and Scrying of
Secrets. Library 1,078 → 1,083, crypt 417 → 419, total 1,495 → 1,502,
supported 1,283 → 1,290, precon decks 53 → 56. **Den of Fiends and Third
Edition's two Tzimisce decks are whole.** Sabbat War's Tzimisce is at 96%.

- **New:** `unlockAndBlockUse`, one question for every card that unlocks a
  vampire to block; an extra draw that filters on what was played
  (`replaceBonusDraw`); hands open to one seat for a turn (`handsOpenTo`);
  and a look at another Methuselah's library (`lookAtTargetLibrary`).
- **Built cards changed:** the older unlock-and-block cards can be used
  during the vampire's own attempt [ANK 20181122-2], and are refused after a
  decision not to block. §8.8 lists them.
- **Revolutionary Council asks one question at a time**
  (`docs/last-buildable-design.md` §4.1). An old saved game in which somebody
  chose its terms stops loading at that command.
- **Answered on December 24, 2026:** an action on another Methuselah's minion is
  directed, whatever the card prints (`docs/tzimisce-design.md` §8.7).

### Bundle E waves E5 and E6 — marks on the opponent, and cards that feed your minions (6 library, 3 crypt), 2026-12-23

`docs/tzimisce-design.md` §8.6 and §8.7. E5 built Bonecraft, Fleshcraft, Dr.
Morrow (G5), Violet Tremain (G2), and Sascha Vykos (G2). E6 built Pentex™
Loves You!, Local 1111, Root of Vitality, and Jack of Both Sides. Library
1,072 → 1,078, crypt 414 → 417, total 1,486 → 1,495, supported 1,274 →
1,283, precon decks 53 (unchanged). The four Tzimisce decks are at 92% to
97%.

- **New:** capacity loss (`CapacityReduced`); a strength loss that waits for
  the end of the strike resolution step; a grant whose recipient decides
  (`lockGrant.recipientDecides`); a rescue as a card action
  (`actionRescue`); and an action's price beyond its own card (`more`).
- **Kindred Coercion asks for its vampires one at a time**
  (`docs/vote-changing-design.md` §2), and is back in the fuzz game. An old
  saved game in which somebody played it stops loading at that command.
- **Built cards fixed:** The Rumor Mill's burn belongs to the chosen
  vampire's controller. §8.3, rows 10 to 15, lists the others.
- **Engine defect found by fuzz seed 17:** a cancel that refunds a cost
  crashed the game when an ally had paid it with its last life.

### Bundle E waves E3 and E4 — combat cards, aggravated hands, and a strike for blood (8 library, 3 crypt), 2026-12-23

`docs/tzimisce-design.md` §8.4 and §8.5. E3 built Horrid Form, Starvation of
Marena, Plasmic Form, Breath of the Dragon, Meld with the Land, and Inner
Essence. E4 built Body Arsenal, Chiropteran Marauder, Lambach (G2), Lady
Vadislava (G5), and Laika (G4). Library 1,064 → 1,072, crypt 411 → 414,
total 1,475 → 1,486, supported 1,263 → 1,274, precon decks 53 (unchanged).
The four Tzimisce decks are at 87% to 93%.

- **New:** `PlayCostMod.optional`, a discount that a play may use or leave
  (`combatCostCredit`); `unlockOpponent` on a "combat ends" strike;
  `closeRangeOnly` on `selfDamage`; a second window for aggravated hands; and
  `permanent.strikeForBlood`.
- **`combat.beforeResolution` is deck-gated,** so opening it no longer shows
  that somebody holds a card for it.
- **Built cards fixed** [RTR 19960112]: Claws of the Dead, Wolf Claws, Bone
  Spur, and Crossbreaker can be used after strikes are chosen.
- **Engine defects found and fixed** (§8.3):
  - After a step that asked only some seats, the rest of that combat left
    the others out.
  - An ability used after strikes are chosen didn't put the impulse back to
    the first seat (p. 8).

### Bundle E waves E1 and E2 — Tzimisce opens, conditions, and prices (1 library, 23 crypt), 2026-12-23

`docs/tzimisce-design.md` §8. The clan opened for groups 2 to 5, which
admits 13 vampires with no ability. E1 built Anton (G2), Corine Marcón (G2),
Ludmijla Rakoczy (G5), Meshenka (G2), and Lady Zara Slatikov (G4). E2 built
Rurik Rakoczy (G5), Stravinsky (G2), Jane Sims (G4), Dragos (G2), Radu
Bistri (G4), and Purchase Pact. Library 1,063 → 1,064, crypt 388 → 411,
total 1,451 → 1,475, supported 1,252 → 1,263, precon decks 53 (unchanged).
The four Tzimisce decks are at 71% to 74%.

- **New:** `exceptCardTypes` and `waivesBlood` on `PlayCostMod`;
  `whileReadyNamed` and `targetClanYounger` on `ConditionalStatic`; and
  `permanent.unlockGainIfInPlay`.
- **Engine defects found and fixed** (§8.2 and §8.3):
  - A card with two types was priced as both. It now counts only as the type
    it's played as [PIB 20150924-2].
  - Hidden Strength's X was an effect, and it's a cost [LSJ 19970224].
  - Another minion's card could use up a one-use discount.

### Bundle D wave D8 — strikes and the combat loop (2 library, 1 crypt), 0.13.82 (2026-12-23)

`docs/brujah-camarilla-design.md` §14. The wave built Stutter-Step, Akram
(G2), and Infernal Pursuit. Library 1,061 → 1,063, crypt 387 → 388, total
1,448 → 1,451, supported 1,249 → 1,252, precon decks 51 → 53. Camarilla
Edition's Brujah and Keepers of Tradition's Brujah are complete, which
finishes Bundle D.

- **New:** a strike that is a hand strike and a dodge (`withHandStrike`);
  `notAsAdditionalStrike` and `noAdditionalStrikesSelf`;
  `permanent.rematchAfterCombat` on the hook `onCombatEnding`; and
  `extraOnReplace`, a queue of replacements that each bring additional cards.
- **Engine defect found and fixed** (§13.8, row 11): Undead Strength, Brute
  Force, and Projectile let a minion strike with a weapon while it couldn't
  use equipment.

### Bundle D wave D7 — equipment that prevents (2 library), 2026-12-23, 0.13.81

`docs/brujah-camarilla-design.md` §13. The wave built Flak Jacket and
Bundi. Library 1,059 → 1,061, crypt 387, total 1,446 → 1,448, supported
1,247 → 1,249, precon decks 51. Both Brujah decks in Bundle D now wait only
for wave D8.

- **New:** `Strike.handStrike` and the question `isHandStrike`, for a strike
  that is a hand strike and a weapon's strike at once; `weapon.handStrike`;
  `permanent.preventEachMeleeStrike`; and the `"strike"` scope of
  `preventDamageAbility`.
- **Engine defects found and fixed** (§13.8): the game stopped when Immortal
  Grapple met a minion committed to a gun; Immortal Grapple let Brute Force
  use a sword, and allowed Earthshock; Wolf Claws made a sword's damage
  aggravated; a card's hand strike wasn't one for Forearm Block or Hektor;
  Kevlar Vest worked for a minion that can't use equipment; Haymaker's bonus
  repeated on an additional strike; and weapons were still offered after
  Haymaker or Wind Dance fixed the strike.

### Bundle C wave 138 — equipment and Rave (4 library), 2026-12-22, 0.13.80

`docs/brujah-antitribu-design.md` §10 (built note §10.9), after the
owner's 2026-12-22 answers to §10.6. Sword of Judgment, Wooden Stake,
Pier 13, Port of Baltimore, and Rave. Library 1,055 → 1,059, crypt 387,
total 1,442 → 1,446, supported 1,243 → 1,247, precon decks 50 → 51.
**Sabbat War Brujah antitribu is at 100% and joins the chooser**, which
finishes Bundle C. Black Hand's Toreador antitribu becomes dealable at an
Any card table.

- **New:** `weapon.usableByClan`, `weapon.additionalStrikeEachRound`,
  `weapon.torporOverDamage`, `permanent.phaseEquip`, the action effect
  `moveToVampires` with the hook `prePlayPlan`, the condition
  `bearerClan`, and `locationsOf`.
- **Rule change (owner):** moving equipment no longer asks the card's
  requirement [ANK 20180719-3], and a card that names its bearer works
  only for that bearer (Treasured Samadji, Enchanted Marionette, Shilmulo
  Tarot, Sword of the Archangel).
- **Found:** a minion that "cannot have or use equipment" could take it
  with the equip action or Nod; equipping from the hand without an action
  skipped "only one" and "cannot have equipment", and Ravnos Cache
  couldn't pay for it; and a location on a minion couldn't be stolen,
  voted on, or counted.

### Bundle D wave D6 — uncontrolled regions and locations (2 library, 1 crypt), 2026-12-18, 0.13.38

`docs/brujah-camarilla-design.md` §11. The wave built Menele (G3), Cairo
Int'l Airport and Rampage. Library 1,053 → 1,055, crypt 386 → 387, total
1,439 → 1,442, supported 1,240 → 1,243, precons at 100% 50. Camarilla
Edition Brujah is at 94%.

- **New:** the permanent clause `unlockBloodToUncontrolled`;
  `grantedAction.actors: "controller"` and the arm
  `burnUncontrolledBlood`; the event `UncontrolledBloodBurned`;
  `actionOnPermanent.includeOwn` and `ownStealth`.
- **Engine defects found:** none in what the wave touched.
- **Engine gap found, not fixed:** a minion's own granted action has no
  once-each-turn check (p. 20), so a vampire that unlocks could use it
  again (§11.3).
- **Anathema's reading is confirmed** (owner, 2026-12-18, §9.2).

### Bundle D wave D5 — handling equipment (3 library, 1 crypt), 2026-12-18, 0.13.37

`docs/brujah-camarilla-design.md` §10. The wave built Herbert Westin
(G4), Nod, Phased Motion Detector and Illegal Search and Seizure. Library
1,050 → 1,053, crypt 385 → 386, total 1,435 → 1,439, supported 1,236 →
1,240, precons at 100% 50.

- **New:** the permanent clauses `drawAfterAction` and
  `interceptOnModifier`; the effects `burnCostlyWeapon` (predicate
  `costlyWeaponOk`) and `rearrangeEquipment` (`rearrangeFeasible`);
  `CardHandler.exclusiveKey`; `onCardPlayed`'s info now carries the
  play's `mode`, `variant` and `minion`.
- **Engine defects found:** none in what the wave touched.
- **Engine gaps found, not fixed:** the basic "equip from another minion
  you control" action (p. 20) isn't modeled, and Cathedral's equipment
  transfer checks neither "a minion can have only one" nor Living Manse's
  "does not count as equipment" (§10.3).

### Bundle D wave D4 — referendums and blood hunts (2 library, 1 crypt), 2026-12-18, 0.13.36

`docs/brujah-camarilla-design.md` §9. The wave built Anathema, Finding
the Path and Theo Bell (G2). Library 1,048 → 1,050, crypt 384 → 385,
total 1,432 → 1,435, supported 1,233 → 1,236, precons at 100% 50.

- **New:** the static `burnWhenEmptiedInCombat`, marked in `emit`
  (`emptiedInCombatFor`) and paid by the `settle` sweep
  `burnEmptiedInCombat`; `refChooseSeatsBurn.chooseAtLeastHalf` and
  `othersGain`; the static `noBloodHuntWhileControllerHasReadyTitle`, read
  in `pushBloodHunt`.
- **Engine defects found:** none. One hand-play reader test used
  Anathema as its unbuilt example; it now checks Anathema's text with an
  unbuilt status.
- **A reading to confirm:** an Anathema'd vampire that the same damage
  empties and sends to torpor is still burned, and its capacity is paid
  (§9.2).

### Bundle D wave D3 — who may block, and what blocking costs (1 library, 2 crypt), 2026-12-18, 0.13.35

`docs/brujah-camarilla-design.md` §8. The wave built Speed of Thought,
Volker and Dónal O'Connor. Library 1,047 → 1,048, crypt 382 → 384, total
1,429 → 1,432, supported 1,230 → 1,233, precons at 100% 50.

- **New:** `actionBleed.poolCap`; the effect `blockersNeedDiscipline` and
  `EngineOps.requireBlockDiscipline`, which writes
  `blockRestrictions.requiredDiscipline`; the statics `cannotBlockTitles`
  and `blockerBurnsBlood`. Every bar is read in `mayAttemptBlock`.
- **Engine defects found:** none.

### Bundle D wave D2 — "a Methuselah who controls a ready X" (3 crypt), 2026-12-18, 0.13.34

`docs/brujah-camarilla-design.md` §7. The wave built Constanza Vinti,
Vasilis and Tomaine. Library 1,047, crypt 379 → 382, total 1,426 →
1,429, supported 1,227 → 1,230, precons at 100% 50.

- **New:** the static `preyHandSizeWhileReady` (Tomaine), read in
  `handSizeOf`, and the helper `auraHolderConditionsHold`.
- **Engine defects found:** `auraConditionals` didn't ask an aura's
  `whileHolderReady` or `whilePreyHasTorporVampire`, though `auraBonus`
  asked both. Vasilis would have given his bonus from torpor. All three
  aura readers now share one helper.

### Bundle D wave D1 — the Brujah opening and its data vampires (16 crypt), 2026-12-18, 0.13.33

`docs/brujah-camarilla-design.md` §6. The wave opened Brujah groups 2–4 in
`config/crypt-groups.json`, which admits 12 vampires that print no
ability. It also built 4 vampires: Gwendolyn, Reginald Moore, Adana de
Sforza and Jann Berger. Library 1,047, crypt 363 → 379, total 1,410 →
1,426, supported 1,223 → 1,227, precons at 100% 50.

- **New:** nothing. Every card uses existing vocabulary (`flatCrypt`,
  `condCrypt`, `playCostMod`, `cannotBlockClans`, `cannotRushClans`).
- **Engine defects found:** none. One hand-play test failed because of
  its fixture, not the engine: its fake def's capacity matched Adana's
  real capacity of 11. That test is fixed.

### Bundle F wave F11 — secret choices and changing seats (3 library), 2026-12-18, 0.13.31

`docs/malkavian-design.md` §15. Built: Malkavian Game, Game of Malkav,
Dramatic Upheaval. Library 1,044 → 1,047, crypt 363, total 1,407 →
1,410, supported 1,220 → 1,223, precons at 100% 47 → 50: Malkavian
antitribu (Black Hand) and (Third Edition) join the chooser, and
Malkavian (First Blood) is complete but too small for it. All three play
as **stalker**.

- **New:** the `secret` frame (`SecretFrame`, `raiseSecret`,
  `resolveSecret`), masked in `redactFor` (picks and the command log);
  the events `SecretPicked` (no answer), `SecretRevealed` and
  `SeatsSwitched`; the primitive `refSwitchSeats` and the effect tag
  `seatSwap`; `startingSeatOrder`, which seat colours and the stats
  predator walk now read.
- **Engine defects it uncovered:** `redactFor` passed the whole command
  log through, and an answer's option id names it. Harmless until an
  answer was secret; masked now. Seat colours and the stats predator walk
  read seat POSITION, which a swap changes.
- **The fuzz can't reach these cards** (one copy each in a long
  library). The F11 test has its own seeded random walk with them in
  hand, asserting that both reveals and a swap happen.

### Bundle F wave F9 — combat (3 library, 1 crypt), 2026-12-18, 0.13.29

`docs/malkavian-design.md` §14. Built: Mind Tricks, Blessing of Chaos,
Escaped Mental Patient, White Lily. Library 1,041 → 1,044, crypt 362 →
363, total 1,403 → 1,407, supported 1,216 → 1,220. Precons: Starter Kit
Malkavian antitribu (Third Edition) 94% → **100%** (too small for the
chooser: 5 crypt, 43 library); Malkavian antitribu (Third Edition) 93% →
99%; Malkavian antitribu (Black Hand) 94% → 97%; Malkavian (First Blood)
93% → 98%.

- **New:** the combat pool `maneuverOrPress` (one credit, either kind,
  spent last); the static `bansDisciplineCards`, read in `modeRefusal`;
  the action-frame record `blockAttempters`; `ally.strike`'s `hand`,
  `handBonus` and `burnSelfIfResolved`, with the combat-frame list
  `burnAtCombatEnd`; `permanent.combatEquip`, compiled by the helper
  `addCombatEquip` that the hand vampires now share.
- **Engine defects it uncovered:** `untargetableByDisciplines`
  (Aggressive Corpse) was honoured in only two branches of
  `enumerateActionTargets` and not at all by the attach-to-a-minion
  enumerator or `enumerateRushTargets`. All three now pass the card's
  Disciplines. Its doc comment claimed every call site honoured it.
  Martinelli's Ring's "cannot have" gate missed an action card that puts
  itself on its actor (Blessing of Chaos); it covers `attachSelf` now.
  Starter Kit Malkavian antitribu plays as **stalker**.

### Bundle F wave F10 — the odd ones out (3 crypt), 2026-12-18, 0.13.28

`docs/malkavian-design.md` §13. Built: Gem Ghastly, Aleister Crowley,
Imogen. Library 1,041 (unchanged), crypt 359 → 362, total 1,400 → 1,403,
supported 1,213 → 1,216. Precons: Malkavian (Keepers of Tradition) 98% →
**100%**, joining the chooser (46 precons, 26 playable as printed);
Malkavian antitribu (Black Hand) 93% → 94%; Malkavian (First Blood) 91%
→ 93%.

- **New:** the `grantedAction` arm `ashSwapRandom` (Imogen), directed at a
  Methuselah through `announceEntryAction`'s existing `targetSeat`. Gem
  and Aleister reuse `playsAsClan` and `noFrenzyCards`. Keepers
  Malkavian plays as **stalker**.
- **Engine defects it uncovered:** none. Two test lists needed the new
  precon and a new unbuilt example vampire.

### Bundle F wave F8 — locations, masters and votes (3 library, 2 crypt), 2026-12-18, 0.13.27

`docs/malkavian-design.md` §12 (approved 2026-12-18, built §12.9).
Built: High Museum of Art (Atlanta), Bleeding the Vine, Vox Senis, Osric
Vladislav, Lutz von Hohenzollern. Library 1,038 → 1,041, crypt 357 →
359, total 1,395 → 1,400, supported 1,208 → 1,213. Precons: Malkavian
(Keepers of Tradition) 93% → 98%; Malkavian antitribu (Third Edition)
92% → 93%; Malkavian (First Blood) 89% → 91%.

- **New:** `onControlChanged`'s fourth argument (the seat losing
  control); the hooks `onContested` and `onContestWon`;
  `CardHandler.outOfTurnMasterIn`, the out-of-turn flag per play; the
  static `votePerSeat`, a vote for every Methuselah derived in
  `pollingOptionsFor` with the source `table:<cardId>:<seat>`.
- **What it found:** "is this an out-of-turn master?" was asked of the
  HANDLER in three places, so one card could not be both kinds. All three
  now read one per-play answer. The out-of-turn trifle's next-phase gain
  reads the play's frame.
- **Engine defects it uncovered:** none.

### Bundle F wave F6 — moving blood and minions (3 library, 3 crypt), 2026-12-16, 0.13.24

`docs/malkavian-design.md` §11. Built: The Call, Blooding, Memory's
Fading Glimpse, Apolonia Czarnecki, Hannibal, Virgil. Library 1,035 →
1,038, crypt 354 → 357, total 1,389 → 1,395, supported 1,202 → 1,208.
Precons: Malkavian antitribu (Black Hand) 88% → 93%, (Third Edition)
91% → 92%; Malkavian (First Blood) 87% → 89%; Keepers of Tradition 93%
and Starter Kit 94% unchanged.

- **New:** the action effect `actionBuryUncontrolled` and its event
  `UncontrolledBuried` (with the op `buryUncontrolled`, a third way out
  of the uncontrolled region that opts in to `notifyUncontrolledLeft`);
  `addUncontrolledBlood.discipline`; the granted actions `stealRetainer`
  and `drainRetainer`; `burnBlood.targetSect` and `.upTo`, the amount
  asked at resolution through a `stealUpTo` choice.
- **What it found:** no crypt granted action asked Secure Haven's
  "cannot be the target of other Methuselahs' actions" — Terrell
  Harding, Thadius Zho, Ayelea and the rest could all name a protected
  vampire. It is now asked once, for every arm that names a minion
  (§11.3). Two fixture traps: `minionHasTag` reads only the vampire's
  own crypt entry, while every Black Hand reader asks any attached card;
  and two players' copies of a UNIQUE retainer are contested, so
  neither is a target — the test's first fixture offered Virgil nothing.
- **Engine defect it uncovered:** fuzz seed 88 overflowed the call stack.
  The new crypt entries put 164 Sabbat vampires on the fuzz table, Esbat
  offered 561,372 recipient pairs, and `minionPhaseOptions` spread them
  into `push(...)`. That site is now a loop; Esbat's list is still
  quadratic (§11.3).

### Bundle F wave F5 — torpor (3 library), 2026-12-16, 0.13.23

`docs/malkavian-design.md` §10. Built: Coma, Sleep of Reason, Cardinal
Sin: Insubordination. Library 1,032 → 1,035, crypt 354, total 1,386 →
1,389, supported 1,199 → 1,202. Precons: Malkavian antitribu (Black
Hand) 83% → 88%; Malkavian (Keepers of Tradition) 91% → 93%; Malkavian
(First Blood) 85% → 87%; Malkavian antitribu (Third Edition) 91% and
Starter Kit 94% unchanged.

- **New:** `strikeIncapacitate.vampireOnly` and `.skipNextUnlock`; the
  action effect `actionTorporVampire`; the usability rule
  `afterCombatWithThis` and the effect `torporCombatOpponent`, offered
  after a block combat or a rush's combat; `ActionFrame.rushFought`.
- **What it found:** the list of after-resolution rules was written in
  three places, and a new rule has to be in all three or the window
  never opens for it. `AFTER_RESOLUTION_RULES` is now the one list
  (§10.3). Coma answers the strike half of the Martinelli's Ring
  question: a bearer may play it (§10.2, for the owner to confirm); it
  is never played at a bearer, and Sleep of Reason never names one. The
  Ring's pinned list in `keepers-titles.test.ts` gained both.

### Bundle F wave F4 — intercept and unlocking to block (3 library, 1 crypt), 2026-12-15, 0.13.22

`docs/malkavian-design.md` §9. Built: Babble, Random Patterns, Communal
Haven: Temple, General Perfidio Díos. Library 1,029 → 1,032, crypt
353 → 354, total 1,382 → 1,386, supported 1,195 → 1,199. Precons:
Malkavian antitribu (Black Hand) 79% → 83%, (Third Edition) 90% → 91%;
Keepers of Tradition 91%, Starter Kit 94% and First Blood 85%
unchanged.

- **New:** the spec effects `giveBlockerIntercept` and
  `lockSelfUnlockOther`; `payToUnlock.onlyAtOwnLocation`; the spec field
  `onePerMethuselah` (the master phase's seat gate without uniqueness);
  and one derived-layer condition, `ConditionalStatic.targetMinion`,
  read off `ActionAnnounced.targetMinion` (§9.2).
- **What it found:** `unique: true` was used for "a Methuselah can have
  only one" (Augury of Doom), which also makes that card contestable
  across seats. Left as built; a follow-up (§9.3). Martinelli's Ring now
  gates both [dem] cards per mode (§9.4). Four older tests pinned these
  cards as unbuilt, or held a ratio the pool outgrew, and were updated:
  the Ring's list, a hand-play reader list, the Malkavian opening's crypt
  list, and the catalogue's "three times the pool" check, which now
  counts the cards outside the pool instead.

### Bundle F wave F3 — the block attempt (4 library), 2026-12-15, 0.13.21

`docs/malkavian-design.md` §8. Built: Voice of Madness, Shattered
Mirror, Circumspect Revelation, Dominion. Library 1,025 → 1,029, crypt
353, total 1,378 → 1,382, supported 1,191 → 1,195. Precons: Malkavian
antitribu (Black Hand) 75% → 79%, (Third Edition) 89% → 90%; Malkavian
(Keepers of Tradition) 87% → 91%; Starter Kit 94% and First Blood 85%
unchanged.

- **New (no kernel logic):** the spec effect `actorBurnsBloodOrLife`;
  `attach.blackHand` on a master's target; `kinds` on the persistent
  `blockToll` (a type field: `blockTollFor` already read it off the
  spread entry); and the "only one" gate on a reaction that puts itself
  on the ACTING minion now asks the actor, not the player. Martinelli's
  Ring gates the two blocker reactions per mode (§8.3).
- **What it found:** Archon's toll ("VAMPIRES attempting to block … burn
  1 blood") bars allies from blocking, and a test pins that reading,
  while Stiff Contempt's identical clause and now Dominion's leave allies
  free. Left as built; an open question for the owner (§8.2). Three
  older tests pinned these cards as unbuilt or unread (the Ring's list,
  two hand-play reader lists) and were updated.

### Bundle F wave F7b — Learjet (1 library), 2026-12-15, 0.13.20

`docs/malkavian-design.md` §7.2, approved by the owner 2026-12-15.
Library 1,024 → 1,025, crypt 353, total 1,377 → 1,378, supported
1,190 → 1,191. Precons: Malkavian (Keepers of Tradition) 84% → 87%;
the other four unchanged.

- **New (kernel):** every hold in `scheduleReplacement` carries the
  minion that played the card as an acting minion (`HeldReplacement.by`,
  and `…By` lists beside each seat-keyed hold), released into
  `drawToReplace(seat, "replace", by)`. The static `replaceBonusDraw` is
  read there, at the draw [PIB 20110718], by `offerReplaceBonus`.
- **What it found:** a choice raised during a card's own play lands
  UNDER that card's play frame, so it is asked only after the whole
  action has resolved. Learjet's offer is now held and raised above the
  play frame. Black Market Cache's draw redirect, raised at the same
  point, still has this latent timing defect: unfixed, out of scope.

### Bundle F wave F7a — cards that tick (4 library), 2026-12-15, 0.13.19

`docs/malkavian-design.md` §7.1. Built: The Haunting, Cooler, Palatial
Estate, Catacombs. Library 1,020 → 1,024, crypt 353, total 1,373 →
1,377, supported 1,186 → 1,190. Precons: Malkavian antitribu (Black
Hand) 72% → 75%, (Third Edition) 87% → 89%, Starter Kit 92% → 94%;
Malkavian (Keepers of Tradition) 81% → 84%; First Blood unchanged at
85%. Learjet (F7b) waits for its kernel design (§7.2).

- **New:** the blood-store offer `cardToBearer` (Cooler) and the static
  `masterPhaseBearerBlood`, read by an `onMasterPhase` hook (Palatial
  Estate). The other two reuse Phantasmagoria's attach, Gregory
  Winter's upkeep, Living Manse's location-that-is-equipment and
  Saulot's Healing Touch's rescue discount.
- **What it found:** the "put this card on a minion" target list never
  asked Martinelli's Ring. Nothing reached it until The Haunting, the
  first `attachSelf` card requiring Dementation. It asks now.

### Bundle C wave 137 — maneuvers, the round's end and the hunt (4 library), 2026-12-13, 0.13.14

`docs/brujah-antitribu-design.md` §9 (built note §9.6), after the owner's
2026-12-13 answers to §9.5. Alacrity, Survivalist, Pulled Fangs, Mistaken
Identity. Library 1,012 → 1,016, crypt 323, total 1,335 → 1,339,
supported 1,165 → 1,169, precon decks 44 → 45. **Third Edition Brujah
antitribu is at 100% and joins the chooser**; Sabbat War 92% → 96%.

- **New:** a round-scoped maneuver credit (`roundManeuvers`), an ally's
  lock for it (`allyAbilities.lockForManeuver`), an attach that inflicts
  damage (`attachInCombat.damageTarget`), `torporIfMustHunt` settled in
  `settleTurn`, `vulnerableTo.actionsToBurn`, the usable gate
  `notDuringOrAfterBlock` and the effect `actorToTorpor`.
- **Rule change (owner):** "cannot hunt" on a card ON the minion bars
  every hunt action, not only the basic hunt, for Talbot's Chainsaw too.
- **Mistaken Identity is inert** (no Ventrue antitribu in the pool),
  admitted as the owner's 2026-12-03 exception and tested on a fixture.
- **Found:** two latent defects. `vulnerableTo`'s per-minion use check
  only ever matched `burnCard` (Heartblood of the Clan's uses were never
  seen), and the end-of-round window ignored `onlyVsVampire`.

**Merge, 0.13.18:** Bundle F's F1, F2a and F2b were built beside wave
137, and their counts below are from before the merge. Merged: library
1,020, crypt 353, total 1,373, supported 1,186, precon decks 45.

### Bundle F wave F2b — four new sentences on bleeds, stealth and hand size (1 library, 3 crypt), 2026-12-13, 0.13.17

`docs/malkavian-design.md` §6.2. Built: Into Thin Air, Aristotle de
Laurent, Bela and Tryphosa. Library 1,015 → 1,016, crypt 350 → 353, total
1,365 → 1,369, supported 1,178 → 1,182. Precons: Malkavian antitribu
(Black Hand) 71% → 72%; Malkavian (Keepers of Tradition) 72% → 81%;
the others unchanged.

- **New rules:**
  - `handSizeEachSeatWhileReady`: a crypt card's hand size paid to every
    seat while its vampire is out of torpor (Aristotle).
  - `cannotActPolitical` as a static on the minion's own card, read in
    `auraBlocksPolitical` (Bela).
  - An aura's `whileHolderReady` gate, and `bleedBloodCost`: a cost read
    at announcement by `bleedSurchargeFor`, stamped as `bleedSurcharge`,
    paid only on success (Torpid Blood's shape) [PIB 20121031]. Every
    bleed gate now asks `bleedGateBlood` (Tainted Vitae's announcement
    tax plus this) (Tryphosa).
  - `grantInterceptPenaltyBurn` and the `burnForPenalty` option: the
    actor's mirror of Eyes of the Wild's burn, once per card, offered only
    during a block attempt by an ally or younger vampire and only while
    needed (p. 26) (Into Thin Air). Lost in Crowds now names Into Thin Air
    in `notWithThisAction`, as both cards print.
- **What it found:** a 0-blood vampire's only option is the mandatory
  hunt (p. 21), so an "can't afford the bleed" test must be read on a
  bleed card with its own cost, not on the basic bleed.

### Bundle F wave F2a — bleed and stealth with no new engine code (3 library, 1 crypt), 2026-12-13, 0.13.16

`docs/malkavian-design.md` §6.1. F2 split in two because four of its
eight cards need a new sentence (§6.2, wave F2b). Built: Kindred Spirits
(a bleed at any seat that gains pool), Deny (a press, or +1 stealth at
superior), Enchanted Marionette (bleed equipment for a Malkavian
antitribu) and Harold Zettler (+1 stealth, and Hektor's bleed aura for
Giovanni). Library 1,012 → 1,015, crypt 349 → 350, total 1,361 → 1,365,
supported 1,174 → 1,178. Precons: Malkavian antitribu (Black Hand)
64% → 71%, (Third Edition) 78% → 87%, Starter Kit 83% → 92%; Malkavian
(Keepers of Tradition) 63% → 72%, (First Blood) 69% → 84%.

- **Each card reuses a built sibling's shape.** The one new line is a
  Martinelli's Ring gate in `compileCombatCard`, found by the Ring's pin
  test: a non-strike Dementation or Serpentis combat mode (Deny's press)
  isn't offered to the bearer. It extends the owner's 2026-11-25 ruling
  on the bearer's own action modifiers, and waits on owner confirmation
  (`malkavian-design.md` §6.1).
- **What it found:** an undirected action carries +1 stealth of its own,
  so a "stealth only during bleeds" test must compare a hunt against 1,
  not 0. And the Ring's pin test did its job: it stopped Deny joining the
  pool unread against the Ring.

### Bundle F wave F1 — the Malkavian opening and its data vampires (9 crypt, plus 17 free), 2026-12-13, 0.13.15

`docs/malkavian-design.md` §0.2, §1. Owner approval 2026-12-13 (§5.1):
opened **Malkavian antitribu groups 2–4** and **Malkavian groups 4–5**,
and added `"Malkavian antitribu"` to `CLANS`. The opening admits 17
vampires that print no ability (12 antitribu, 5 Malkavian). Built: Kite
(+1 intercept), Persephone Tar-Anis, Rodolfo, Quira, Bloody Mary and
Lazarus James (+1 bleed), Muriel Foucade (+1 strength), The Colonel and
Roger Farnsworth (the `blackHand` tag, Mosfair's shape). Library 1,012
(unchanged), crypt 323 → 349, total 1,335 → 1,361, supported
1,165 → 1,174. Precons: Malkavian antitribu (Black Hand) 56% → 64%,
(Third Edition) 67% → 78%, Starter Kit 75% → 83%; Malkavian (Keepers of
Tradition) 56% → 63%, (First Blood) 65% → 69%.

- **No new engine code.** Each card is `flatCrypt` or `cryptPerm`.
- **What it found:** a widened crypt name keeps its printed comma
  ("Antoine, The Lost", "Cassandra Langely, The Waif"), so the design
  doc's short names don't match the registry. The test pins the
  admissions by card id.

### Wave 134 — entering combat as an action (2 library, 4 crypt), 2026-12-06, 0.12.34

Bundle C's second wave (`docs/brujah-antitribu-design.md` §6, built
note §6.6). It follows the owner's December 6 answers to §6.5: Dogs of
War cancels a blood hunt after the votes, and Vendetta reads the
bleed's amount when it resolves.

- **Counts:** library 990 → 992, crypt 312 → 316, total 1,302 → 1,308;
  supported 1,132 → 1,138. Bundle C's decks: Sabbat War 82% → 85%,
  Third Edition 83% → 87%, Starter Kit 90% → 92%.
- **Cards:** Amelia, Salinger, Alessandro Garcia, Hugo, Dogs of War,
  Vendetta.
- **Mechanics:**
  - The crypt rush gains `stealth`, a `vampireMaxCapacity` bound and a
    clan union, all on `RushTargetFilter`.
  - A conditional static's acting-minion clan can be a union.
  - Dogs of War wraps its spec to cancel a blood hunt after the votes,
    using Absolution's `cancelBloodHunt`.
  - Vendetta gets a reaction gate on the bleed's amount
    (`ifBledForMoreThan`), an attach onto the acting minion that stays
    under the player's control (`onActor`), and a burn on torpor only
    (`burnWhenBearerToTorpor`).
- **Found:** three engine defects.
  1. **A rush granted by a card IN PLAY was never re-asked at
     resolution.** Wave 116 fixed the crypt and ally rush and not
     `permanentRushGrant`, so Scourge's capacity bound and Templar's
     "another Methuselah" were asked only when the option was offered.
     One target filter now serves both.
  2. **After-resolution bleed readers re-derived the bleed from a board
     the bleed had already changed.** A successful bleed takes the
     Edge, so Urraca's bleed of 2 read 3 a moment later.
     `ActionFrame.resolvedBleed` stamps what the bleed WAS for, and
     `ifBleedSucceeded` reads it too.
  3. **The end of an action could hang the game for good.** This was
     found by a 120-seed sweep and predates the wave. A delayed
     replacement draw (Arson) asked "draw from Black Market Cache
     instead?", and `finishAction`'s `pop()` took that question instead
     of the action. `settle` then finished the same action forever.
     `finishAction` now removes its own frame.
- **The design doc was wrong in four places**, each found by checking
  the tree before building:
  - the crypt rush primitive, not the in-play one;
  - `foeStrength` already existed as `opposingStrengthBonus`;
  - Heroic Might's burn fires on any leave-ready, not only torpor;
  - `currentBleed` isn't safe after resolution.
- **For the owner:** Vendetta on an ally offers no rush, because the card
  says "this vampire". Flipping that is one line.
- **Not fixed:**
  - A bearer-scope granted rush doesn't ask Secure Haven's
    `untargetableBy`. That's a rules question, not a typo.
  - The same sweep's seed 88 fails the fuzz's lock-then-announce
    invariant. Every announcement path charges action tolls (Enrage
    superior, Kaymakli Barrier) between the two events. That's a
    sequencing choice for the owner (`brujah-antitribu-design.md`
    §6.6).
### Bundle C wave 136 — bishops and archbishops (2 library, 4 crypt), 2026-12-06, 0.12.09

`docs/brujah-antitribu-design.md` §8. Crusade: Rome, Reinforcements,
Armin Brenner, Sela, Sarah Brando, Rigby. Library 997 → 999, crypt
319 → 323, total 1,316 → 1,322. **The Starter Kit Brujah antitribu is at
100% and joins the chooser** (bruiser; its own play-style line).

- **New hooks:** `onTitleGained` (fired from `emit`, with the title held
  before and a `restored` flag for a title coming back as a contest
  ends) and `onBlockFailed` (fired from `applyToFrames`, where every
  `BlockFailed` passes).
- **New vocabulary:** `controller.targetControlsReadyTitle`, the
  `refAshHeapToLibrary` referendum, and `removedFromGameAfterPlay`.
- **What it found:** a played card reaches the ash heap through eight
  `CardBurned` sites and the cancel branch. The removal is one check in
  `emit` on `CardBurned` plus the cancel branch, not nine edits; a discard
  is not a play and still files the card.
- The "raise in reverse to ask in table order from the caller" comment on
  `refEachSeatChoosesVampire` reverses the SEAT order, not an order
  rotated to the caller. Reinforcements rotates explicitly.

### Bundle C wave 135 — strikes (3 library, 3 crypt), 2026-12-06, 0.12.07

`docs/brujah-antitribu-design.md` §7. Stunt Cycle, Decapitate, Starshell
Grenade Launcher, Bronwen, Hektor, Richter. Library 994 → 997, crypt
316 → 319, total 1,310 → 1,316, supported 1,140 → 1,146. Brujah antitribu
(Sabbat War) 85% → 89%. New: the `strikeDamage` riders `preventOpposing`
(automatic, stamped on the opposing strike's damage at the push
chokepoint, so it covers a first strike) and `celerityEscape` (the
`prevent:escape` option, open to any minion with Celerity — owner,
2026-12-06), the bespoke `decapitate` and `starshellGrenadeLauncher`.
**Found:** two places an aura on a vampire's OWN card was invisible.
`bleedAuraAgainst` walked seat permanents only, and `cryptEntry` returned
statics and tags only, so a crypt card's `aura` was dropped before it
reached the table. Either alone would have let Hektor's Baali clause pass a
test that put the aura on a seat card and never fire in a game. Also: a
vampire whose aggravated damage sends it to torpor is `inTorpor` at once,
not `torporPending`, so "not usable by a vampire going into torpor" has to
ask `isReady`.

### Wave D3 — Abombwe and Agent of Power (2 library), 2026-12-03, 0.12.05

`docs/data-cards-plan.md` §7.2. Library 992 → 994, total 1,308 → 1,310,
supported 1,138 → 1,140. New: the union attach filter `attach.anyOf`
and `laibon` in `Sect`. **Found:** the §0 Discipline-master test read
only "+1 level of", so it could not see Abombwe's "one level of" — a
master that grants a Discipline nothing requires would have slipped past
the pin. Agent of Power offers every Discipline (Infernal Pact's ruling)
and writes its choice as a fresh `statics` object, because the spec's
object is shared by every copy in play.

### Bundle C wave 134 — entering combat as an action (2 library, 4 crypt), 2026-12-03, 0.12.04

**Superseded at the merge (0.12.58).** The same six cards were built again
as 0.12.34 (above), and the merge kept that build. Its three primitives no
card used afterwards were removed (`brujah-antitribu-design.md` §6.7).

`docs/brujah-antitribu-design.md` §6. Amelia, Salinger, Alessandro
Garcia, Hugo, Dogs of War, Vendetta. Library 990 → 992, crypt 312 → 316,
total 1,302 → 1,308, supported 1,132 → 1,138. **Found:** §6.3 planned a
new `foeStrength` static that already existed as Kevin Jackson's
`opposingStrengthBonus` (the "it does not exist" claim, inverted, again);
`rushCrypt` cannot express a stealth, capacity or clan-filtered rush, so
crypt rushes now also go through `rushGrant`; and the conditional
`actingMinion.clan` could not say "Lasombra and Tzimisce" as one
condition. The Brujah antitribu deck: 82% → 85%.

### Chimerstry and Necromancy masters (2 library), 2026-12-03, 0.12.03

On the owner's ruling that Discipline masters are never left out as inert
(`docs/data-cards-plan.md` §7). Library 988 → 990, total 1,300 → 1,302,
supported 1,130 → 1,132. Two table rows; no engine code, no defect.
Abombwe and Agent of Power need engine work and wait for review (§7.2).

### Wave D1 — five Discipline masters (5 library), 2026-12-03, 0.12.02

The second data wave (`docs/data-cards-plan.md` §6.2). Wave D2 made
Dementation, Vicissitude, Obtenebration, Serpentis and Quietus required,
so their masters are live rather than inert.

- **Counts:** library 983 → 988, crypt 312, total 1,295 → 1,300;
  supported 1,125 → 1,130.
- **Cards:** Dementation, Vicissitude, Obtenebration, Serpentis, Quietus.
  Five rows in the `disciplineCards` table; the printed text is
  Animalism's word for word. No engine code.
- **Still out:** Chimerstry, Necromancy, Abombwe and Agent of Power grant
  a Discipline no admitted card requires (§0).
- **Found:** nothing in the engine. The discipline-master test's §0 pin
  is back to its binding form: no master grants an unrequired Discipline,
  and no required Discipline lacks its master.

### Wave D2 — bleed, stealth, block and strike in five more Disciplines (7 library), 2026-12-03, 0.12.01

The first data wave (`docs/data-cards-plan.md` §6). It runs ahead of
Bundle C's wave 134 on the owner's word, and it comes before D1 because
no library card in the pool required Dementation, Vicissitude,
Obtenebration, Serpentis or Quietus: their masters would have been inert.

- **Counts:** library 976 → 983, crypt 312, total 1,288 → 1,295;
  supported 1,118 → 1,125.
- **Cards:** Eyes of Chaos, Changeling, Confusion, Shadow Play, Truth of
  a Thousand Lies, Black Sunrise, Taste of Death. Every one is a spec
  over built primitives and usable tags; no new primitive.
- **Found:** Martinelli's Ring did not bar its bearer's own Dementation
  and Serpentis ACTION MODIFIERS. The owner's 2026-11-25 ruling says a
  card the bearer would play on themselves isn't offered, but the gate
  lived in `meetsRequirements` for retainers and equipment only — no such
  modifier had been in the pool. The pinned "every card the Ring can bar"
  test caught it, which is the job it was written for. The action-modifier
  enumerator now refuses any modifier whose requirement the ACTING minion
  bears a bar against (§6.5 of the plan).
- **Pinned-set tests moved, on purpose:** the discipline-master test
  asserted granted = required; it now asserts the binding half (no master
  grants an unrequired Discipline) and pins the gap to the five D1
  masters. And a fuzz roster id clash (`${id}d` was taken).

### Wave 133 — bleed, the Edge and "since your last turn" (1 library, 3 crypt), 2026-12-03, 0.12.00

Bundle C's first wave (`docs/brujah-antitribu-design.md` §5). Brujah
antitribu groups 2–4 opened just before it (0.11.99, owner approval),
admitting 11 vampires that print no ability and making three of the
kept-inert library cards live.

- **Counts:** library 975 → 976, crypt 309 → 312, total 1,284 → 1,288;
  supported 1,118. Before the opening: crypt 298, total 1,273.
- **Cards:** Father Juan Carlos, Urraca, Marcel de Breau, Toy Chest Test.
- **Mechanics:** `stealthGrant` learns the bearer's own action, an
  action-kind filter and a paired bleed change; a vampire records the
  turn it entered play and whether it was ever contested; a master
  requirement can ask for capacity on the same vampire as the sect.
- **Found:** no engine defect. `specByName` cannot see crypt specs (a
  trap for bespoke crypt wrappers), and a fixture card id collision.
  The owner reversed Father Juan's once-per-action ruling the same day.

### Wave 132 — the Edge, hand size and the crypt (4 library, 1 crypt), 2026-12-03, 0.11.98

`docs/tremere-antitribu-design.md` §10, Bundle B's last wave. Hand
Intervention, Recruitment, plus Year of Fortune and Soul Scan (added by the
owner, §10.5), and Keith Moody (G4). No clan opening. Library 975, crypt
298, total 1,273. **Bundle B is finished:** Pact with Nephandi, Tremere
antitribu (Third Edition) and Starter Kit Tremere antitribu reach 100% and
join the chooser (43 precons, all `bruiser`).

- **New mechanics:** a referendum that puts a card in play naming one or
  more seats (`refPutInPlayOnSeats`, `PermanentInPlay.chosenSeats`, and a
  per-chosen-seat hand size); a named seat burning its Edge to burn the
  card at any no-timing point (`noTimingWindow`, the ONE list of those
  windows: now read by Dreams of the Sphinx and The Louvre too); the prey
  burning its Edge at the bearer's unlock to burn a blood; a crypt search
  (`searchCrypt`, `CryptCardSearched`, `CryptShuffled`) with "younger than
  the actor" and Obfuscate filters.
- **Found:**
  - **Hand size was reconciled only on DRAW-UP, and only when a card
    entered play.** p. 7 says draw up or discard down "immediately"
    whenever hand size changes. Burning Elder Library left its controller
    holding 8 of 7; a rival's Hand Intervention entering play changed a
    seat that never got asked. The check moved into `emit`: around every
    event that adds, removes or moves a card in play, each seat's size is
    compared before and after, and the existing discard-down question is
    raised once per seat.
  - A vampire's own hand size from text ("while ready") is not covered by
    that check yet, because entering or leaving the ready region is not
    one of those events. Recorded as a follow-up.
  - Recruitment's 2-pool cost was missing in the first build;
    `supported.test.ts` caught it, the reason the printed-cost
    cross-check exists.

### Wave 131 — torpor, blood and control (3 library, 4 crypt), 2026-12-03, 0.11.97

`docs/tremere-antitribu-design.md` §9, Bundle B's fifth wave. Recure of the
Homeland, Rapid Healing, Regeneration (the owner added the two Fortitude
cards, §9.5), Frondator (G4), Terrell Harding (G3), Ayelea (G2) and Bryan
Van Duesen (G2). No clan opening. Library 971, crypt 297, total 1,268.
**Tremere antitribu (Black Hand) 96% → 100%, so it joins the chooser**
(40 precons; playstyle `bruiser`, read off its 21 combat cards and four
Harass); Third Edition and the Starter Kit 96% → 98%.

- **New mechanics:** an action card played by a vampire IN TORPOR
  (`byTorporVampire`, the predicate `canActFromTorpor`); a card that takes
  the default leave-torpor action's blocked branch (`blockedAsTorpor`); the
  `leaveTorpor` effect; a fizzle for the whole family when the actor has
  left torpor [ANK 20220218]; action-card tags (`actionTags`, Rapid
  Healing's "is a leave torpor action"); a `youngerOnly` steal; a loan
  until the end of the borrower's NEXT turn (`borrowerNextTurnEnd`, turned
  into an end-of-turn loan at that turn's unlock — no turn counter).
- **Found:**
  - **The rescue discount offered splits that overpaid.** It came off the
    rescuer's share only, so with Doc Martina the rescued vampire could be
    charged 2 for a rescue that costs 1, and Saulot's Healing Touch let
    the victim pay 2 for a rescue that costs 0. [PIB 20110918]: the
    discount is the action's, whoever pays. Only the splits that add up to
    the discounted total are offered now; the ids keep their meaning.
  - **Torpid Blood's tax was charged at ANNOUNCEMENT** for every torpor
    action but the default leave-torpor (p. 27: a cost is paid only on
    success). Unreachable until this wave. It is now stamped on the frame
    at announcement and paid with the cost on success, and its three
    readers share one function (`torporActionTax`).
  - **A blocked leave-torpor offered diablerie of a vampire no longer in
    torpor** — reachable only through the new fizzle case. Gated on the
    victim's torpor (p. 23).
  - A legacy precon reaching 100% needs a playstyle and a play-style line
    in the same pass: two UI tests catch it.

### Wave 130 — before range, and the Black Hand (2 library, 3 crypt), 2026-12-02, 0.11.96

`docs/tremere-antitribu-design.md` §8, Bundle B's fourth wave. Alejandro
Aguirre (G3), Selena (G3), Mosfair (G4), Aura Reading and Meat Hook. No
clan opening. Library 968, crypt 293, total 1,261. Tremere antitribu
(Black Hand) 90% → 96%, (Third Edition) 94% → 96%; Starter Kit stays 96%.

- **New mechanics:** an open hand held on the combat frame; a crypt
  ability used from OUTSIDE a combat whose damage carries its own source;
  a victim static that makes damage from a tagged source aggravated, read
  through one helper at both places damage with a source is made; a press
  granted when a weapon's strike lands undodged at close range; an
  equipment destroy strike offered to either combatant.
- **Found:**
  - **Every non-null damage source was taken for a combatant.**
    `pushPendingDamage` read "not the acting minion" as "the opposing
    one", so damage from outside the combat would have tripped the
    opposing side's prevent-all, Aim riders and ranged bonus. It now
    works out the side, which can be neither.
  - **p. 34 was unbuilt:** a weapon "stolen or destroyed with first
    strike" means its strike is lost. Strikes resolved whatever happened
    to the weapon in between. Meat Hook's first-strike destroy made it
    reachable.
  - **The per-mode combat limit was per frame**, the last known
    combat-limit deviation. It now counts per vampire, as printed (owner
    ruling 2026-12-02); Terror Frenzy and Sideslip moved with it.

### Wave 129 — blocks and the hunt (3 library, 2 crypt), 2026-12-02, 0.11.95

`docs/tremere-antitribu-design.md` §7, Bundle B's third wave. Lucubratio
(G4), Paul Cordwood (G4), Concoction of Vitality, Fast Reaction and
Strained Vitae Supply. No clan opening. Library 966, crypt 290, total
1,256. Tremere antitribu (Black Hand) 88% → 90%, (Third Edition) 88% →
94%, Starter Kit 90% → 96%.

- **New mechanics:** a paid, optional replacement for the block's lock,
  asked inside the one lock helper; a crypt card as a cost; an
  action-scoped bar on Discipline cards read by `canPlayMode`; a window
  after the block combat that HOLDS the combat's after-combat riders, so a
  card played there can make them lost [LSJ 19980109]; one combatant's
  strike barred for a round; a master-phase ability any seat can use; a
  burn at "counters ≥ Methuselahs", checked when either number changes.
- **Found:** the design had Fast Reaction yielding to "continue as if
  unblocked"; the card's ruling says the continuation is lost, and that
  is what was built (§7.6). Three pieces the plan called new already
  existed (`cardRequiresDiscipline`'s any-mode reading,
  `removeTopOfCryptFromGame`, Flaming Candle's `announceUnblockable`) —
  the "grep for the verb" lesson again.

### Wave 128 — plays as though (2 library, 3 crypt), 2026-12-02, 0.11.94

`docs/tremere-antitribu-design.md` §6.6–§6.7, Bundle B's second wave.
Ian Forestal (G2), Infernal Pact, Uta Kovacs (G4), Reverend Blackwood
(G2) and Cryptic Mission. No clan opening. Library 963, crypt 288, total
1,251. Tremere antitribu (Black Hand) goes from 79% to 88%.

- **New mechanics:** one "plays as though" predicate, `asThoughGrants`,
  read only by `disciplineOk` (four rulings, §6.6); an ally's
  "plays as a vampire" levels moved out of `m.disciplines` into
  `playsAsVampire`; a Discipline chosen as a card enters play;
  `actionBurnBloodOrDamage`; a standing strike bonus per Discipline; Master:
  Discipline cards turned superior; the Deck Builder's as-though scope.
- **Defects found:** retainers carried no "retainer" tag, so two cards that
  read it were broken in play; `burnerOf` compared a seat id with a minion
  id, so Young Bloods never paid; three test helpers put ally Disciplines
  where the bug would have been invisible.
- **The "ready" audit** (owner ruling: ready only where printed) changed
  about 40 sites, from attach targets to Khin Aye's hand size, and added a
  structural test over every attach spec (§6.7).

### Wave 127 — mage and demon allies (5 library, 1 crypt), 2026-12-02, 0.11.93

`docs/tremere-antitribu-design.md` §4, the first wave of Bundle B.
Nephandus, Succubus, Talaq, Carlton Van Wyk, The Unmasking and Antonio
d'Erlette (G4). No clan opening. Library 961, crypt 285, total 1,246.
Pact with Nephandi goes from 80% to 97%.

- **New mechanics:** `opposingDamageReduction`, read through one helper
  (`opposingDamageReductionOf`) at both places damage from the opposing
  minion is made; a standing `aggravatedHandStrikes`; `burnLifeForBleed`,
  once each turn, only during her own bleed before resolution; an
  `anyMinion` steal that reaches allies and empty vampires; a discard-phase
  burn of a diablerist (`burnSelfBurnDiablerist`); a `fetchAlly` transfer
  ability; and auras that filter by minion `kind` and carry `conditional`
  statics.
- **Conditional statics had two readers with two loops** (with an action
  and without one). Both now read one list, `conditionalsOn`, so an aura's
  conditional cannot reach one and miss the other.
- **One gap found and closed:** Catatonic Fear's after-combat damage skips
  the combat damage chokepoint, so Nephandus's reduction would have missed
  it, against [LSJ 20080630]. Hence the one helper.
- **A wrong test, not a wrong engine:** "while Antonio is READY" was tested
  as "unlocked". Ready means out of torpor (p. 34); `isReady` was right.

### Wave 126 — going to torpor in combat (3 library), 2026-12-01, 0.11.92

`docs/commons-design.md` §4. Amaranth, Undead Persistence and Rötschreck.
No clan opening. Library 956, crypt 284, total 1,240.

- **New mechanics:** a `goingToTorpor` combat step and window, opened only
  when some seat can answer; `MinionState.torporDeferred` (ready, but
  wounded for damage); the three-quiet-rounds clock on the combat frame;
  and a Rötschreck end of combat whose torpor goes through the one torpor
  door at the `CombatEnded` site.
- **Strike damage is one computation now** (`strikeDamageOf`), shared by
  resolution and Rötschreck's gate.
- **Two defects found** (§4.3): a combat cycle step has to be listed in
  three switches, and Meditative Grove read the wrong vampire for a frenzy
  master.

### Wave 125 — damage in and out (3 library), 2026-12-01, 0.11.91

`docs/commons-design.md` §3. Increased Strength, Superior Mettle and Wolf
Companion; each is in four unfinished precons. No clan opening. Library
953, crypt 284, total 1,237.

- **New mechanics:** a strike now records the disciplines its CARD
  required (`Strike.disciplines`, stamped once in `chooseCardStrike` from
  the central `requiresDisciplines` query, so bespoke strike cards are
  covered); a combat-long per-side bonus read where a strike becomes
  damage (`disciplineStrikeBonus`); `PendingDamage.fromInitialStrike`,
  stamped at the push from `cf.strikeRound`; and a built-in
  `prevent:initialStrike` option, once a round, latched by ROUND NUMBER
  rather than a flag cleared at round end.
- **Wolf Companion needed nothing new**, as predicted: the Zombie shape.
- **Owner question 2 had a hole in it.** "The current round counts" can
  only matter when the initial strike left a SECOND packet after the card
  prevented the first (Dragon's Breath Rounds): by the time an additional
  strike lands, the round's initial strike has already resolved. The
  ruling is built as given; it is just rarely reachable.
- **Test trap, recorded:** `DamageInflicted` is emitted when a strike
  RESOLVES, before the prevention window, so a count of it says nothing
  about prevention. The tests subtract `DamagePrevented`. And a block is
  declared before the combat frame exists, so "step while in combat" from
  the block returns at once.

### Wave 124 — X costs and investments (3 library), 2026-12-01, 0.11.90

`docs/x-cost-investments-design.md`. Secret Horde, Bounty and Swiss Cut.
No clan opening. Library 950, crypt 284, total 1,234. Secret Horde lifts
four unfinished precons (Nosferatu CE, Gangrel Anarchs, Akunanse, Brujah
antitribu 3rd Ed).

- **New mechanics:** an X pool cost chosen at play (`poolCostX`, one option
  per X, X riding as `xPool` and in the option's `cost`); stores sized by X
  (`bloodStore.start: { perX, plus }`), burning at once when empty; the
  combat a minion is leaving on `onLeaveReady` (`info.combat`, captured on
  `torporPending.otherSeat` for the Minor Boon window); an `onCardPlayed`
  hook at both `CardPlayed` sites; a clan filter on `cardToVampire`.
- **Found and fixed before it shipped: a refunding cancel would have kept
  X.** `CardPlayFrame.paid` recorded the printed price, so Sudden Reversal
  gave back 0 of a Secret Horde's X. `paid.pool` now includes X. The same
  gap exists for `xBlood` on a refunding cancel of Kindred Coercion; it is
  NOT changed here, because `paid.blood` is also read at action resolution.
- **The doc's general X = 0 rule was narrowed.** "Check `burnWhenEmpty` at
  enter-play for every store" would have burned Powerbase: New York, which
  enters empty on purpose. Only an X-sized store burns at entry.
- **A second Swiss Cut at another seat is contested (p. 17)**, which the
  first draft of the self-play test ran into. The test now has no rival
  copy; contesting is a different question.
- **`clan-vocabulary.test.ts` gained `OWNER_ADMITTED`**: Giovanni, for
  Swiss Cut's unreachable payout (owner ruling 2026-12-01). A second test
  fails the day a Giovanni enters the pool, so the exemption cannot outlive
  its reason.

### Wave 123 — the press step (3 library), 2026-11-29, 0.11.84

`docs/commons-design.md` §2, the first commons wave. Trap, Drawing Out the
Beast and Mighty Grapple. No clan opening. Library 947, crypt 271, total
1,218.

- **New mechanics:** a press that a card in play provides on its own at
  the start of each press step (`trapPress`, `enterPressStep`, a queue for
  a second Trap's press, and `noteCardPlayedInCombat` at both `CardPlayed`
  sites); one-direction combat bars (`CombatRestrict`, read only through
  `maneuverBarred` and `pressBarred`); a `pressStep` timing for
  `roundDamage`; a round-scoped continue-only press from a strike
  (`riders.pressContinueOnly`); `onlyVsVampire`; frenzy provenance for
  strength and round damage, so Tranquility Shield takes them back.
- **Found and fixed: Terror Frenzy was too strong.** The card prints
  "cannot maneuver to close range, press to continue combat". It was built
  as full bars, so it also took away the opponent's maneuver to long range
  and press to end. No test caught it, because no test gave the opponent a
  maneuver or a press. It now bars one direction each, and its new tests
  cover both directions.
- **Found and closed, latent: weapon maneuvers ignored maneuver bars.**
  Only the equipment bar reached them. No card could show it, because the
  one card with a maneuver bar also barred equipment. They now ask
  `maneuverBarred` like every other maneuver.

### Wave 122 — Keepers of Tradition titles (2 vampires + 2 library), 2026-11-25

`docs/keepers-of-tradition-design.md` §3, bundle A's last wave. No clan
opening. **Keepers Toreador and Keepers Ventrue both reach 100%** and join
the chooser (playstyle: politician, the First Blood precedent). Library
944, crypt 271, total 1,215.

- **New mechanics:** a rival's forced title yield (`forcesTitleYield`,
  ready-only); a card that bars cards by what they REQUIRE
  (`bearerBarsCard`, `CardRequirement`, `specRequirement`, the
  `burnBarredCards` sweep after every attach or move event, and
  `RushTargetFilter.sourceRequires`); an action closed to modifiers
  (`ActionFrame.modifiersClosed`, one filter in `handlerOptions`).
- **Found:** `startAutoBlock` read its blocker with the non-total
  `getMinion`. Fuzz seed 9 dealt an ally (Procurer) that paid its last life
  for Eluding the Arms of Morpheus, so the queued block threw. Fixed, with
  a regression test.
- **Found, not fixed (owner's call):** ten reactions print "only usable by
  a locked VAMPIRE" without `requiresVampire`; three need no Discipline, so
  an ally can play them, which is how Procurer played Eluding at all. And three action modifiers
  carry a clan icon their spec does not require (Innocent Bystander,
  Uncontrolled Impulse, Walk through Arcadia), so any vampire can play
  them. §4.3 of the bundle doc has both lists.
- **Found:** the [ANK 20190425] ordering rule for "as the action is
  announced" cards was not enforced anywhere, though §3 assumed it was.
  It is now enforced for Approximation of Loyalty only.

### Wave 121 — Keepers of Tradition votes (2 vampires + 3 library), 2026-11-25

`docs/keepers-of-tradition-design.md` §2, bundle A's second wave. No clan
opening. Keepers Ventrue 82% → 97%; Keepers Toreador stays at 93%.
Library 942, crypt 269, total 1,211.

- **New mechanics:** a lock that gives votes to any seat's chosen vampire,
  in political referendums only (`lockGrant.toVampire`, `politicalOnly`);
  `refPerMinion` `gainBlood` with `alsoUncontrolled`; votes that belong to
  no Methuselah (`ReferendumFrame.unownedVotesFor`, from
  `vulnerableTo.countersAsVotesFor`); the `directedStealth` aura; the
  `notIfCopyInPlay` play gate; and the canceller recorded on a cancelled
  card (`canceledBy`) and referendum (`cancelledBy`), passed to
  `onCardCanceled` and `onReferendumLost`.
- **Found:** `refPutInPlay` never passed the card's aura to the entry, so
  **Beyond Reproach and Raising the Portcullis entered play doing
  nothing**. Their tests built the entry by hand from the spec, so none
  failed. Fixed, with a regression test that plays each through a real
  referendum.
- **Found:** `referendumDecided` did not count Urban Jungle's votes, which
  only the tally counted. Both now read one helper, `unownedVotes`.
- **Dementation joins `DISCIPLINES`** with Johannes, as §0 item 2 said.

### Wave 120 — Keepers of Tradition combat (2 vampires + 3 library), 2026-11-25

`docs/keepers-of-tradition-design.md` §1, bundle A's first wave. No clan
opening. Keepers Toreador 82% → 93%, Keepers Ventrue 75% → 82%. Library
939, crypt 267, total 1,206.

- **New mechanics:** standing aggravated-as-normal in combat and a standing
  frenzy-card bar (`barsFrenzyCards`, asked by all four frenzy target
  lists), a queued rematch at End of Round (`queueRematch`), damage that
  records its melee weapon (`fromMeleeWeapon`), and a weapon profile that
  depends on holding a second copy (`pairedWithAnother`).
- **Found:** the "one weapon maneuver per side per combat" slot has no
  rulebook source; Beretta's own text overrides it for a pair. Psyche!
  makes Mercy for the Weak's "lost if combat continues" ruling reachable,
  and every strike: combat ends rider is now dropped on a rematch.

### Wave 119 — First Blood Toreador (5 vampires + 1 action modifier, 10 crypt in), 2026-11-25

`docs/first-blood-toreador-design.md`. Opened **Toreador groups 4–5** on
the owner's word. First Blood Toreador went from 85% to 100%. Library 936,
crypt 265 (was 255), total 1,201.

- **New mechanics:** a block bar on a whole SEAT (`cannotBlockSeats`), a
  cancel-as-played paid by the blocking MINION in blood or life and priced
  by level (`payToCancel.blockerBlood`), a crypt bar on blocking a clan
  (`cannotBlockClans`), a vote that appears once the Edge is burned
  (`votesAfterEdgeBurned`), a crypt ability that forces an abstain, and an
  after-resolution retrieval of the action card.
- **Found:** the title-contest price was a literal 1 in two places (the
  option and the payment); both now read `titleContestBloodCost`. A new
  derived read of `rf.usedSources` wasn't total and failed on a hand-built
  frame; fixed in the read. Vasily is whole but can't come up in today's
  pool.
- **Owner ruling (same day):** a card's own text or rulings beat an
  earlier house ruling, so Kateline works in torpor. General rulings apply
  only where the card is silent.

### Wave 118 — First Blood Tremere (4 vampires + 1 retainer, 10 crypt in), 2026-11-13

`docs/first-blood-tremere-design.md`. Opened **Tremere groups 4–5** on the
owner's word. First Blood Tremere went from 87% to 100%. Library 935,
crypt 255 (was 245), total 1,190.

- **New mechanics:** a retainer employed onto ANY minion
  (`employOnAnyMinion`, directed when the target is a rival's), a card set
  aside off a burning bearer (`PermanentSetAside` plus a choice), a vote bar
  on one DIRECTION (`vampireMayVoteThatWay`), and a clan arm on the
  opposing-intercept penalty.
- **Found:** the pool now has Disciplines (`chi`, `vic`) that vampires have
  and no library card requires, so `DISCIPLINES` grew and its drift test
  became a subset check. Charnas's employer immunity and Rutor's penalty
  are whole but can't come up in today's pool. The ten fuzz seeds never
  reach a playable Charnas; a 120-seed run did, 298 times, all green.
- **Owner ruling (same day):** a vampire's abilities work only while ready
  unless the card says otherwise. Not yet enforced engine-wide; an audit
  is queued.

### Wave 117 — First Blood Ventrue (5 vampires + 6 free), 2026-11-10

**The third crypt clan opened** (§7): Ventrue groups 4–5, owner's word
2026-11-10. Five vampires print an ability and are implemented: Emily
Carson, João Bilé, Lodin, Mustafa, The Heir and Victor Donaldson. Six more
entered free, Graham Gottesman among them. First Blood Ventrue is **100%**
and joins the chooser as a labelled half deck. Design:
`first-blood-ventrue-design.md`. Version 0.11.67. Library 934, crypt 245,
total 1,179.

**The findings:**

- **No card in play could hear a cancel.** `CardCanceled` filed the card
  in the ash heap (`out-of-turn-cancels-design.md` §5) but no hook fired, so "if a card you play is
  canceled" was unexpressible. `onCardCanceled` now fires over
  `allEntries()` after the filing, so crypt abilities hear it too.
- **A once-per-user limit inside a referendum had nowhere to live.** The
  referendum frame now carries `usesThisReferendum`, which dies with the
  frame (the "scoped to a live frame" lesson).
- **João's second clause is whole but inert** (owner ruling): no action in
  the pool puts a vampire in play. The condition reads the announcing
  card's tags, so the first such card costs one tag.

### Wave 116 — First Blood Nosferatu (5 vampires + 3 free), 2026-11-10

**The second crypt clan opened** (§7): Nosferatu groups 4–5, owner's word
2026-11-10. Five vampires print an ability and are implemented: Jeremy
"Wix" Wyzchovsky, Gustaphe Brunnelle, Harold Tanner, Petra and Benjamin
Rose. Three more entered free, Beetleman among them; 15 other Nosferatu in
those groups stay out behind the builder gate. First Blood Nosferatu is
**100%** and joins the chooser as a labelled half deck. Design:
`first-blood-nosferatu-design.md`. Version 0.11.66. Library 934, crypt 234,
total 1,168.

**The findings:**

- **A granted rush was never re-asked at resolution.** A rush played from
  the hand re-checked its target terms (the [LSJ 20070411] fizzle), but a
  rush GRANTED by a card in play (`rushGrant`, every rush vampire and
  ally) passed no filter, so resolution never asked. It now passes
  `rushTargetFilter` like the hand path.
- **An open hand was open to one seat.** `openHandsFor` showed Owl
  Companion's open hand only to the owl's controller. Owner ruling
  2026-11-10: an open hand is open to the whole table. Owl Companion's
  test was changed to match, and Harold Tanner reuses the same static.

**New pieces:** `RushTargetFilter.controlledBy: "predatorOrPrey"`; a
game-long hand-size grant on the seat (`SeatState.handSizeBonus`, scope
`"game"` in `addHandSizeBonus`); `politicalGrant.who.self` and
`effect.handSizeForGame`; and `pressToContinueBloodToll`, asked at both
places a press is used.

**Two tests pinned a count rather than a reason**, and the second clan
broke both: Libertine Ball's "no other legacy clan" test expected the open
list to be exactly one clan, and the deck-import test expected every
non-playable precon to be New Blood. Each now asserts the rule instead.

### Wave 115 — Libertine Ball (3 cards + 8 vampires), 2026-11-08

**The first wave aimed at a legacy precon** (owner rule, 2026-11-08), and
**the first to open a crypt clan** (§7): Toreador antitribu groups 4–5.
Cards: Foundation Exhibit and Palla Grande (T1 masters) and L'Épuisette
(G4). Eight more vampires entered free because they print no ability.
Libertine Ball is now **100%** implemented, the first legacy precon to get
there. Design: `libertine-ball-design.md`. Version 0.11.64. Library 934,
crypt 226, total 1,160.

**The finding:** `config/crypt-groups.json` opened a GROUP for every clan
at once. Opening groups 4–5 would have admitted 126 vampires from every
clan in one rebuild. The config is now `open: [{ clan, groups }]` (owner
ruling, 2026-11-08), and the builder throws on a clan no vampire has, so a
misspelling can't read as a closed config.

**New pieces, all small:** `PermanentAura.untitledOnly`, read by a new
`auraReaches` helper that `auraBonus` and `auraFlag` now share (they each
spelled the clan / sect / title filters out by hand);
`targetControlsReadyClan` beside Osvaldo's `targetControlsClan`; and
`permanent.discardPhaseCountdown` in `compileMasterCard`.

**The guards that fired, all correctly:** `CLANS` lacked Toreador
antitribu (two tests), and `fresh-game.test.ts` built its "legal" deck
from the lowest crypt ids, which are now group 4, so its crypt mixed
groups 4, 5 and 6.

### Wave 114 — hand rush cards (6 cards), 2026-11-03

**Cards:** Games of Instinct, Harass, Monomancy, Purity of the Beast and
Rumble (T1), and Taunt the Caged Beast (T2, Animalism). Each is an action
card from the hand that enters combat. Big Game waits for Red List
vampires (owner ruling, Q1). Design and owner rulings:
`hand-rush-design.md`. Version 0.11.59. Library 932, crypt 217, total
1,149.

**The mechanic** is `actionEnterCombat` again. New pieces:
- **One target predicate**, `rushTargetOk` in `derived.ts`, reads every
  printed term (`othersOnly`, `targets: "ally"`, `controlledBy: "prey"`,
  `sect`, `olderOnly`, and `maxBlood` with `orAnyLocked`). Enumeration and
  resolution both call it, so Harass's fizzle [LSJ 20070411] and Ambush's
  are the same code. `ActionFrame.rushTargetFilter` replaces
  `rushRequiresLockedTarget`.
- Two rush riders: `pressContinueOnly` (Harass) and `handSize` (Rumble,
  through the combat-scoped `addHandSizeBonus`).
- Two outcome effects: `readyGainsBlood` (Games of Instinct reads a burned
  opponent's capacity off its ash-heap entry) and `attachToOpposing`
  (Monomancy). One helper, `holdsCardForOutcome`, decides which outcomes
  hold the card aside.
- Monomancy's end-combat offer, from a card not in play: a frame rider
  (`CombatFrame.opposingMayEnd`) and a new built-in option,
  `endcombat:<Name>:<cardInstanceId>`, ended through
  `endCombatFromOutside`. Only that offer attaches the card
  [RTR 20020501].
- `actionPairCombat` (Taunt `[ANI]`): two chosen vampires queued into a
  combat, with the prey's vampire first [LSJ 20070319].
- `poolBurnIfActorNotReady` (Rumble), read in `finishAction`.

**Two engine defects, both fixed** (§3 of the design doc):
- **D1:** "Do not replace until after this action" drew before a
  successful rush's combat, so Bum's Rush replaced itself before it
  fought [LSJ 20001120].
- **D2:** the after-resolution window opened before a successful rush's
  combat, so Freak Drive could unlock a rusher before the fight.

The fix (owner ruling, Q2): a successful rush's combat now runs inside
resolution, with the action frame still on the stack (new step
`rushCombat`), which is where a blocked action's combat already ran
(p. 27). The order is the combat, then the after-resolution window, then
the end-of-action tail in `finishAction` (the replacement draws and
Rumble's burn). Go-getter's continued rush goes through the same path and
doesn't reopen the window. Two existing test files had asserted the old
order (`equipment-rush`, and Cappadocian Crypt in `blood-locations`).

### Wave 113 — equipment rush (3 cards), 2026-11-02

**Cards:** Alastor (political action), Eye of Hazimel and Talbot's
Chainsaw (equipment), all T1. Each sits on a vampire and lets the bearer
enter combat as a Ⓓ action. Design and owner rulings:
`equipment-rush-design.md`. Version 0.11.58. Library 926, crypt 217,
total 1,143.

**The mechanic** is `permanent.rushGrant` again, which reached an
equipment entry unchanged. New pieces:
- **[RTR 19960221]**: `ActionFrame.grantedBy` records a granting card on
  the actor, and the rush fizzles beside `lockedOk` if the card has left.
  It covers every card on the minion, not only equipment (owner ruling).
- `statics.cannotHunt` on an attached card, read by `auraBlocksHunt`.
- `cannotDiablerize`, gated at all three sites that offer a diablerie.
- `immovableWhileReady` through one predicate, `equipmentMovable`, at
  every move: the strike steal, the granted steal (re-checked at
  resolution), carrying gear, and the auction.
- `burnDamagesBearer` in `burnPermanent`.
- `permanent.unlockUpkeep { blood?, pool? }`, moved out of the retainer
  statics (Robert Carter's choice key is now `upkeep`).
- `unlockDamageOwnMinion`.
- A mandatory first-round press, which a press to end can cancel (owner
  ruling).
- `disciplineGrants`, for more than one grant on a card.
- Alastor's `fetchEquipment`: a half-cost library play through one
  `halvedCost` helper, sharing `bearerRefuses` with `playFromHandChoices`.

**No engine defect this wave.** One was suspected and was false. A tag
test for `"equipment"` looked as if it missed 57 of 62 equipment specs,
but `buildHandlerRegistry` already adds the tag centrally
(`last-equipment-modifiers-design.md` §1), and it honours Living Manse's
opt-out, which the "fix" would have broken. It was reverted. "It's
missing" is a claim to check, the same as "it already exists".

### Wave 112 — bearer rush grants (4 cards), 2026-10-28

**Cards:** Scourge and Templar (political actions, T1), Enrage and
Bloodlust (Presence actions, T2). Each lets its bearer, or the minions it
chooses, enter combat as a Ⓓ action — the sibling of wave 111. Design and
owner rulings: `bearer-rush-grants-design.md`. Version 0.11.55.

**The mechanic** is `permanent.rushGrant` again. New pieces:
`target.vampireMaxCapacity` (Scourge), `target.othersOnly` (Templar),
`requiresTag` (only Enrage inferior grants the rush), `chosenMinions` on a
seat card (Bloodlust), `refAttachToChosen.who.sameSectAsCaller` and
`unlockCaller`, the statics `actionToll`, `burnAfterBearerAction`,
`burnAtEndOfTurn` and `chosenPressPerCombat`, and one new kernel piece:
**pickers that run before a hand play is announced** (`prePlayPicks`, the
engine-owned `prePlayPick` choice key). Meditative Grove now cancels a
frenzy ACTION card played on a Salubri you control, which changes Deep
Song superior (owner ruling).

**Defect 1 — Kaymakli Barrier was charged on one announce path of three.**
Directed action cards and granted actions skipped its surcharge. One
helper, `chargeActionTolls`, now serves all three, and Enrage superior's
toll uses it.

**Defect 2 — granted rushes ignored Secure Haven.** `permanentRushGrant`
never asked `untargetableBy`. Archon, Warrant and Blood Hunt could rush an
untargetable vampire. Fixed.

**Defect 3 — War of Ages refused a regent.** Its spelled title list left
regent out; it now uses `requiresTitled`, as Cold War does.

**Raised with the owner, not changed:** the Grove's "(cost is still paid)"
against p. 16 for a cancelled action card (built as card text wins), and
whether `attachSelf`'s targeted branch should bar a second copy by default
(design §9.2).

### 0.11.54 — what a granted action requires (0 new cards), 2026-10-27

**No card admitted; nine already-supported cards now do what they print.**
Design and owner answers: `granted-action-requirements-design.md`.

- **§3, clans:** a granted action requires the clans its grant LISTS
  [LSJ 20080604], recorded as `ActionFrame.grantRequires` and read only
  through `actionRequiresClans`. Cappadocian Crypt and "Mother" Anja now
  answer The Gate of Acheron's and Pit of Contemplation's counter actions,
  and not the Gate's burn action.
- **§4, political:** a granted referendum stamps `af.political` and the
  announcement's `cardTypes`. Aaradhya, Oluwafunmilayo, **Rebel** and the
  bots' `view.action.political` now see it.
- **§5, titles:** `TITLE_SECT` (pp. 39–40, all ten titles) feeds the
  central `requiresSects`. Powerbase: Los Angeles and Garibaldi-Meucci
  Museum now see the four baron cards.

**What building found:**

- **Mother Anja read "Hecata OR Oblivion" as AND.** `unlockAfterAction`
  tested the two lists as separate gates, so she fired only for a card
  requiring both — never for an Oblivion card without a Hecata icon. She
  is the only spec with both lists. Cappadocian Crypt, with the same
  words, was already a union.
- **Rebel was a third reader of "political action"**, which the design
  missed. It read the played card's printed type.
- **The design's Deck Builder side effect does not happen.** The
  catalogue parses "Requires an Anarch" from the TEXT at build time
  (`build-catalog.mts`), not from `requiresSects`, so the builder still
  does not show the baron cards as needing an Anarch. A follow-up, not a
  rules defect: the play gate checks the title.

### Wave 111 — marked vampires (5 cards), 2026-10-27

**Cards:** Warrant (political action), Blood Hunt and War Party (actions),
Rogue and Contract (masters), all T1. Each goes on a minion and lets OTHER
minions enter combat with it. Design and owner rulings:
`marked-vampires-design.md`. Version 0.11.53.

**The mechanic** is the existing `permanent.rushGrant` with a bearer
target. New pieces: `rushGrant.cost` (Warrant's 1 blood),
`rushGrant.who.othersOnly` (Blood Hunt), `rushGrant.stealthByActor`
(Rogue's Auspex), `refAttachToChosen.who.younger`, `targetFilter.notTitles`,
`inTorporToo` on both attach filters (p. 44), and
`MinionState.lastDiablerieTurn`, stamped by the `DiablerieCommitted`
reducer, with `committedDiablerieSinceLastTurn` beside the Lextalionis
helper.

**Defect 1 — a passed `refAttachToChosen` recorded no controller.** On a
rival's vampire, Archon read as controlled by the bearer's player, not the
caller (p. 16). Nothing in Archon reads it, so nothing showed. Fixed.

**Defect 2 — Archon could be called with no legal choice.** The
[LSJ 20100129] gate existed for Lextalionis only. `attachToChosenCandidates`
now serves the terms and the play gate for every `refAttachToChosen`.

**Found, not fixed — a granted action does not count as requiring its
card's clan** [LSJ 20080604]. The readers of "an action requiring X" look
only at a card played from hand. Contract is whole (no reader asks about
Banu Haqim), but The Gate of Acheron's counter action should count as
requiring Hecata, and four Hecata readers exist. Raised with the owner
(`marked-vampires-design.md` §8).

### Wave 110 — referendum outcomes (5 cards), 2026-10-24

**Cards:** Treachery (T2, Presence), Poison Pill, Political Backlash, Aura
of Invincibility and Vox Domini (T1). Design and owner rulings:
`referendum-outcomes-design.md`. Version 0.11.50.

**The mechanic.** "After the referendum effects are applied" was not a
point in the code. Ancient Influence and Reins of Power pay out only when the
LAST seat answers its choice, decisions after `applyReferendum` returns. A
passed referendum now opens `state.referendumAftermath` before the effect,
`emit` adds each seat's ACTUAL pool decrease to it, and settle closes it when
the frame stack is back to the referendum's depth. At the close: any oust
the effect caused, then the `onReferendumPassed` sweep (moved here), then
the riders in play order. Treachery's superior burn is a `postTally` rider,
because it lands at the tally, before the effects.

**Defect 1 — "before votes and ballots are cast" was not enforced on three
cards.** Elder Kindred Network, Bribes and Malkavian Rider Clause print it,
and the polling branch never checked it: all three were offered after a vote.
The rule was spelled at six sites. It is one helper now,
`referendumOpenToPlay` in `derived.ts`, and the spec rule `beforeVotesCast`.

**Defect 2 — the `onReferendumPassed` sweep ran before the effect
finished.** For an effect with choices, it ran before the table was paid.
Guru only gains blood, so nothing could observe it. It moved to the close.

**Defect 3 — two pass-side abilities relied on the window opening only on a
pass.** Privileged Position's `afterReferendumBurn` and the archetypes'
"unlock after a referendum called by them passes" had no `passed` test.
The window opens on a fail now, for Political Backlash, so both test it, and
a fail-side test pins Privileged Position.

**New kernel pieces:**
- `rf.afterEffects` (`burnCallerPool`, `mirrorPoolLoss`,
  `attachFromAshHeap`) and `ops.addAfterEffect`.
- The after-resolution window opens on a fail too, with the
  `whenReferendumFails` rule. `burnActingSeatPool` reads the caller on a
  referendum.
- `rf.pollingEnded` and `ops.endPollingAndFail`: Vox Domini fails the
  referendum at once and keeps the votes already cast.
- `votesWhenCalling.perCounter` (Aura's +1 vote per counter).
- `NEEDS_CALLING_VAMPIRE`: the caller riders are not offered on a referendum
  with no calling vampire (a blood hunt).

**Follow-up (0.11.51): testing the two untested cases found two more
defects**, both on Yoruba Shrine. Using an in-play ability during polling
did not hand the impulse back to the caller (p. 8): the rewind in
`useAbility` listed frame kinds and the referendum, oust and torpor frames
were missing. And the Shrine never unlocked the calling vampire, because it
looked only for an action frame. Details: `referendum-outcomes-design.md` §6.

**Follow-up (0.11.52): no reaction card in a blood hunt (p. 35).** Malkavian
Rider Clause was offered in a blood hunt, and so were other reactions: the
rulebook bars every reaction there, and nothing enforced it. One filter,
`notInBloodHunt`, now covers the polling step. Details:
`referendum-outcomes-design.md` §7.

### Wave 109 — changing a vampire's votes (4 cards), 2026-10-24

**Cards:** Pulling Strings and Kindred Coercion (T2, Dominate), Under the
Skin and Distant Friend (T2, Auspex/Dominate + Presence combos). Design and
owner rulings: `vote-changing-design.md`. Version 0.11.49.

**The mechanic.** Wave 108's vote groups made "change the votes of a
vampire" expressible: `ops.changeVotes` turns every cast of the vampire and
writes `rf.votesChangedTo`, which `voteGroup` reads first, so the votes it
has NOT cast are bound too — Kindred Coercion's ruling [RTR 19991001],
applied to Distant Friend because it prints the same sentence. Distant
Friend's superior forced cast goes through the ordinary cast path
(`castVoteInto`), so a toll is paid and a lock-on-vote fires.

**Defect 1 — "has a vote" was asked three ways.** The abstain enumerator
looked at the title and the grants; Saulot's Guiding Wisdom at the title and
`statics.votes`; the polling step counted everything. A titleless vampire
with a rider, an aura or a conditional vote could vote and could not be made
to abstain. One count now: `vampireVotes`, plus `hasVoice` and
`bloodVoteOfferFor`, all in `derived.ts`. `vampireMayVote` moved there too.

**Defect 2 — the same reaction twice in one referendum.** p. 24's
once-per-action record lives on the action frame, which has popped by the
time its referendum polls, so nothing stopped one vampire playing Conflict
of Interests twice. The referendum frame now carries `played`, seeded from
the action's, and the engine filters the referendum windows' card options
against it — spec and bespoke handlers alike.

**New kernel pieces:**
- A generic `xBlood` play param, paid at the play (a canceled non-action
  card still pays, p. 16) — Kindred Coercion's "Cost: X blood".
- `PermanentInPlay.chosenMinion`, carried on `PermanentEnteredPlay`, and
  `putInPlayOnSuccess.chooseVampire` taught in all three places a target is
  (`targetRider`, the enumerator, the params switch).
- The `lockOnPass` post-tally rider (Under the Skin superior).
- The `VotesChanged` event, narrated, and a narration for `VampireAbstained`,
  which had none.

### Wave 108 — a vampire's votes are one group (4 cards), 2026-10-24

**Cards:** Traditionalist, Tribunal Judgment and Emissary (T1), and
Disarming Presence (T2). Design and owner rulings:
`vampire-votes-design.md`. Version 0.11.48.

**The mechanic.** The engine now records whose every vote is. A card that
gives "this vampire" votes credits that vampire, and each cast records its
vampire. That one change gives p. 28's rule a reader: a vampire's first
cast fixes the direction of all its other votes, including votes it gains
later and votes it buys with Mob Rule.

**The defect the wave was built to fix.** Card-granted votes were pooled per
seat, a choice `polling-votes-design.md` §3 made on a tally argument. That
choice put 39 implemented cards in breach of p. 28 and the p. 47 Bewitching
Oration ruling:

- A seat could split one vampire's votes.
- Granted votes survived the vampire going to torpor.
- Granted votes slipped every bar on the vampire: abstention, Detection,
  Expulsion, The Hunt Club, Closed Session and Investiture.
- Mob Rule's bought votes went either way, and abstaining didn't un-cast
  them.

The bars now live in one helper, `vampireMayVote`, which the vampire's
own votes and its bought votes both call.

**Found while classifying.** Powerbase: Madrid prints "a titled Sabbat
vampire", with no "you control". The handler required your own vampire
and credited your seat. It now chooses any titled Sabbat vampire.

**Methuselah sources split per card** (owner ruling): Ventrue Headquarters,
The Black Throne, Oxford University, The Mausoleum and Ferraille are each
their own source, keyed `grant:<cardId>`.

**New kernel pieces:**
- `GameState.lastReferendum`, written by the `ReferendumResolved` reducer.
- The `votedAgainst` list on `onReferendumLost`.
- `rf.lockOnVote`.
- The `cancelVotes` option kind (`cancelvotes:<minion>:<target>`).

**Test churn:** 23 existing tests moved from `vote:grant:*` to the vampire's
source. That's the reversal working.

### Wave 107 — five archetypes that pay 1 blood (5 cards), 2026-10-23

Library **896 → 901**. Bravo, Capitalist, Creep Show, Guru, Sociopath.
Write-up: `docs/archetypes-design.md` §7. Each pays 1 blood once per turn,
automatically, on the existing archetype skeleton. None is inert: four need a
Sabbat vampire, and the V5 crypt has them.

New: `CombatFrame.rushBy` (the actor of the rush that entered a combat) and
`CombatFrame.leftReady` (combatants that left the ready region during it),
both passed to `onCombatEnded`. Two hooks: `onStrikeResolved`, fired before
damage for each strike that resolves, and `onReferendumPassed`, fired after a
political referendum's effects apply.

**Found, two defects fixed:** (1) **the combat-leave hook never reached an
attached card**, so Egidia Arrú (G6)'s pool drain never fired. Her test was
named for the drain and asserted only her strength. (2) **Monster missed an
opponent going to torpor** in Minor Boon's window: it read `inTorpor` where
the other readers use `isReady`.

**Owner rulings, 0.11.46.** Creep Show keeps paying for a dodge against an
undodgeable strike. Sociopath pays only for its own vampire's burn or torpor,
so each leave now records `by`, the combatant whose strike caused it. Applying
that ruling found a third defect: **an ally killed by a strike never left its
combat.** It was burned at the next settle, which fires no combat-leave hook,
so neither Sociopath nor Egidia Arrú saw it. It is now burned on the spot.

**Owner ruling, 0.11.47.** Bravo pays when Minor Boon keeps its vampire out
of torpor after the rush, because that vampire never stopped being ready. The
engine had no hook for a kept-out vampire, so this added one:
`onTorporPrevented`, fired by `ops.preventTorpor`. The pending record now
carries the combat's `rushBy`, because the combat frame is gone by the time
the boon is played (archetypes §7.5).

**Left out: Traditionalist.** The engine files card-granted votes per seat,
so it can't tell that a vampire cast them. That's also a live deviation from
p. 28 ("all of the votes and ballots from any given vampire … must be cast in
agreement as a group"), and it's the next politics family.

### Wave 106 — the actor unlocks after the equip (4 cards), 2026-10-23

Library **892 → 896**. Baseball Bat, Leather Jacket, Powder of Rigidity,
Repo Man. Write-up: `docs/equip-unlocks-design.md`. Each one unlocks its
actor after a successful equip or recruit. None is inert: Protean is a V5
Discipline, Double Deuce is a werewolf, and six vehicles are supported.

New: `successUnlocksActor` (end of turn, or the next discard phase through
`MinionState.unlocksInDiscardPhase`). Leather Jacket's burn to prevent all of
the opposing minion's strike. Powder's per-combat Discipline bar
(`CombatFrame.disciplineBans`), read by both option gatherers, with
`cardRequiresDiscipline` now the one answer to "requires Protean". Repo Man's
vehicle search with a chosen bearer and a mandatory payment. A bot guard that
keeps Powder unless the opponent has something to lose.

**Found, one defect fixed:** **an action card's own "do not replace until
after this action" replaced at once.** Its action is announced only when the
card resolves, so the deferral found no action frame and fell through to the
immediate draw. Arson, Bum's Rush and New Management have replaced early
since they were admitted, and no test covered any of them. A new held
replacement (`ownAction`) moves the draw onto the action the card announces.

### Wave 105 — auctions for control (3 cards), 2026-10-22

Library **889 → 892**. Hostile Takeover, Malkavian Time Auction, Temptation
of Greater Power. Write-up: `docs/auctions-design.md`. They are the only
unbuilt T1 cards that bid, and none is inert.

New: one auction for four cards (`AuctionRules` and its helpers). Extremis
Boon was moved onto it, so the bidding rule lives in one place.
`takeMinionControl`, a permanent take that ends any loan the vampire was on.
`SeatState.poolDebt` and the `PoolDebtChanged` event for Temptation's credit,
paid 1 pool as the debtor's discard phase opens and shown as an "owes N"
badge. The Time Auction's choice of a new bearer for a possession. Bot
guards and bid pricing (`bidOn`, `pays`, `runnerUpPays`, `credit`).

**Found, five defects fixed:** (1) **a master on a stolen vampire changed
hands with it**. A master is its player's (p. 9), and only minion cards
follow the bearer (p. 10). (2) **A combat went on after a combatant left it
before damage resolution.** p. 30 says "at any point during combat". Fuzz
seed 8. (3) **Underbridge Stray could burn itself out of the combat its own
block started.** "Blocking minion" includes the successful blocker (p. 41).
This reverses a recorded reading. (4) **A failed referendum to burn a card in
play filed a copy in the caller's ash heap** and left the card in play
(Camarilla Threat, fuzz seed 132). (5) **Aggravated damage on an unwounded
vampire was one wound whatever the amount.** Each point after the first costs
1 blood or burns the vampire (p. 32). Seven older tests asserted the old
totals. Defects 2 to 4 surfaced once a fuzz vampire was given a justicar
title, which let Temptation be offered at all.

### Wave 104 — boons (4 cards), 2026-10-22

Library **885 → 889**. Lesser Boon, Major Boon, Minor Boon, Extremis Boon.
Write-up: `docs/boons-design.md`. King's Favor is also a Boon and stays out:
it needs a Guruhi, and the V5 crypt has none.

New: `BlockAttemptFrame.asIfUnblocked`, a block that neither succeeds nor
fails. `ActionFrame.bleedPayer`, so someone else burns a bleed's pool while
the bleed stays the target's. `bleedBoonApplied` and the
`playableWhenActionWouldSucceed` handler query, which after a Major Boon
leave only "would be successful" plays. `MinionState.torporPending`, the
`torpor` window and `TorporFrame`, for a vampire GOING to torpor. Also new:
`vampireToTorpor`, the one door to torpor, which replaced three copies of
it. `bleedBarred`, which makes "cannot bleed you" an unpayable announcement
tax. `PermanentInPlay.boonCreditor`, and an auction as a chain of choice
frames. Plus five statics and bot guards for all four cards.

**Found, two defects fixed:** (1) **Blood Trade's "burn all boons" could not
see Life Boon.** It burns entries tagged `boon`, and Life Boon entered play
untagged. `putPermanentInPlay` now tags every boon from its printed keyword.
(2) **The mandatory-bleed gate never asked the announcement tax**, so Tainted
Vitae could be charged on an Elen Kamjian who could not pay it.

### Wave 103 — victory points (4 cards), 2026-10-22

Library **881 → 885**. Momentum's Edge, Gambit Accepted, Lextalionis, Life
Boon. Write-up: `docs/victory-points-design.md`. The first cards that read,
spend, move or date a VP. The other boons (Lesser, Major, Minor, Extremis)
are the next family: Extremis Boon shares this wave's oust window and adds
an auction.

New: `OustFrame` and the `oust` window, the moment between running out of
pool and leaving the game, opened only when some seat can use it.
`gainVictoryPoint` is the one award (oust, last standing, withdrawal, cards),
and it asks `claimsVictoryPoint` first. Also new: `VictoryPointLost`, the
`lastVictoryPointTurn` and `lastTurnEnded` stamps, the `onSeatWithdrew` and
`onGameEnd` hooks, `endGame` on both end paths, `refLockSeatMinions`, and a
bot guard against saving its own prey.

**Found, two defects fixed:** (1) **two Methuselahs ousted at once were
scored one at a time.** A predator at 0 pool could be paid 6 pool for its
prey and survive, and a point could pass to the wrong seat round the ring
(p. 46). `oustBatch` reads every predator before anybody leaves. (2) **A seat
card used in another Methuselah's unlock window was credited to the turn
seat**, because `currentSeatOfTop` read the turn frame. Life Boon's steal
gave the debtor back its own pool. `choose` now records the deciding seat.

### Wave 102 — a successful hunt (4 cards), 2026-10-21

Library **877 → 881**. Masquerade Endangered, XTC-Laced Blood, Tainted
Vitae, Restricted Vitae. Write-up: `docs/hunt-success-design.md`. Six
"successful hunt" cards were filtered out first as inert: Earth-Feeder,
Follow the Blood, Ghost-Eater, The Guruhi Are the Land, Ravager and
Wanderer's Counsel. Each needs a clan or sect the V5 crypt doesn't have.
Enhanced Coagulant waits for a weapon wave.

New: `payHunt`, the one place hunt blood is paid. Success is decided there:
a hunt is successful only if it gains blood [LSJ 20050720-2]. Also new:
`mustHunt(m)` for p. 19 plus XTC-Laced Blood, the Ⓓ steal hunt
(`hunt:<m>:steal:<v>`), `bleedAnnounceTax` across all three bleed
announcements, and the `vampireHunts` replacement condition.

**Found, one defect fixed and one filed:** (1) **a hunt action card wasn't a
hunt.** Psychophagia prints "+1 stealth hunt action" but announced a
`cardEffect`, so Thirst, Festivo's −1 stealth and the mandatory hunt never saw
it. The `huntAction` flag fixes it. (2) **Kaymakli Barrier's directed-action
tax reaches only basic actions** and is emitted between the lock and the
announcement. It's filed as its own task, because it's a sibling of this
wave's tax rather than a member of the family. The first draft of this
wave's own tax broke the same lock invariant, and fuzz seed 140 caught it.

### Wave 101 — intercept from masters and locations (4 cards), 2026-10-21

Library **873 → 877**. Special Report, Warning Sirens, Club Zombie, Guard
Duty. Write-up: `docs/master-intercept-design.md`. Trophy: Domain prints the
same unlock-and-block, but a trophy only reaches a vampire through the
unmodelled Red List award (p. 41), so it waits for that family. The
out-of-turn masters that need a clan, sect or imbued the V5 crypt lacks
(Battle Frenzy, Gangrel Conspiracy, Ebony Fox Hunt, Angel of Berlin) were
filtered out first as inert.

The machinery was mostly there: `unlockAndAttemptBlock`, `lockGrant`,
`grantedStrikes` with `roundOnly`, `raiseChoice`. New: the shared
`mayAttemptBlock` predicate; `interceptBurnGrants` became a record with a
currency and a once-only flag (Special Report's pool, beside Eyes of the
Wild's blood); `lockGrant.vampireOnly`; and two entry fields,
`unlockedAtTurnStart` (written by the unlock sweep before it unlocks
anything) and `chosenCard`.

**Found — two defects:** (1) **a forced block skipped every bar a declared
one honours.** The per-minion bars (Pentex™ Subversion's "cannot block",
Libertas, Rexton, Clan Loyalty, "X cannot block this action") lived inside
`blockOptions` alone, and `startAutoBlock` asked only about the toll. So
Eluding the Arms of Morpheus, Under Siege and every other "unlock and attempt
to block" could push a minion that cannot block into an attempt, against
[LSJ 20010714-2]. Both doors now call one predicate. (2) **An unlock-and-block
"unlocked" a minion that was already unlocked**, firing an unlock and charging
Burden the Mind's unlock tax on a vampire nothing had unlocked. It now
unlocks only a locked minion.

### Wave 100 — bleed redirects (3 cards), 2026-10-06

Library **870 → 873**. Two Wrongs, Contingency Planning, Murmur of the False
Will. Write-up: `docs/bleed-redirects-design.md`. Determine (imbued) and
Spirit Marionette (Obeah modes) were filtered out first as inert.

The family is "a card that changes the target of a bleed", which the engine
already knew as `CardHandler.redirectsBleed` — but as a per-CARD boolean,
read only by Narrow Minds. New: it is now **per mode**
(`redirectsBleed(mode, variant)`), stamped on the card-play frame; a
redirect **shield** on the action frame, answered at push (Two Wrongs); and
`bleedPoolCap`, a ceiling on the pool a bleed BURNS rather than on its amount
(Contingency Planning). `outOfTurnCancel` gained `ownTurn`.

**Found — three defects:** (1) **the redirect flag was per card where the
question is per mode.** Murmur's +1 bleed half would have paid Narrow Minds'
tax and been cancellable as a redirect. (2) **Narrow Minds taxes MINION
cards**, but its filter read only the effect. The first master that
redirects (Two Wrongs) would have been charged blood with no minion to pay
it; `minionCardRedirects` now asks both questions. (3) **`youngerOnly` let an
ALLY count as "a younger vampire"**: an ally's capacity reads 0. That made
Redirection's basic mode legal against every ally bleed since it landed.

### Wave 99 — out-of-turn cancels (6 cards), 2026-10-06

Library **864 → 870**. Direct Intervention, Dark Influences, Not to Be, Wash,
Emergency Preparations, Personal Involvement. Write-up:
`docs/out-of-turn-cancels-design.md`.

One factory (`outOfTurnCancel`) now builds every out-of-turn master that
cancels a card as it is played, Sudden Reversal included, so the p. 9 budget
and the never-oust-yourself price are spelled once. New engine surface: the
card-play frame now carries `isEvent` / `isGehenna` / `isOutOfTurnMaster` /
`cancels`; there is a handler declaration `cancelsAsPlayed`, enforced with a
throw in `cancelPendingCard` and caught by every existing cancel card's own
test under mutation; `gainMasterActions`; pay-to-cancel by **any**
Methuselah, with a refund and a `harms` seat; and `PlayerView.pendingCard`.

**Found — three engine defects, all in the cancel path every earlier cancel
card used:** (1) **a cancelled card vanished.** The cancelled branch filed
it nowhere, but p. 16 says it is still played. It now goes to the ash
heap. (2) **A cancelled card's held replacement was never released**
[LSJ 20080630]. A cancelled `whileInPlay` Gehenna event waited for ever for a
card that never entered play. (3) **An out-of-turn trifle's master action
(p. 9) was lost.** The only trifle branch wanted a running master phase as
the parent frame, and Wash resolves inside another card's window. Also: the
bots could not tell whose card was on the stack, so Hide the Mind could
already have cancelled its own player's card. Two readings are flagged for
the owner (Dark Influences, §4 of the write-up).

### Wave 98 — new vampires (4 cards), 2026-09-26

The Embrace, Third Tradition: Progeny, Creation Rites, Tumnimos — actions
whose card becomes a vampire (`new-vampires-design.md`). `becomesVampire`
gained `sectFromActor`, `cannotActThisTurn`, `disciplines`,
`bloodFromActor` and `disciplineMasterFromHand`. **Found:** choice frames are
a STACK, and the first draft raised the master search and the blood gift in
printed order under a comment claiming that was the asking order — so the
blood was offered before the +1-capacity master had made room. Also pinned:
a 0-blood childe that cannot act is not forced into p. 21's hunt. Library
864 / crypt 217 / total 1081.

### Wave 97 — stores you fill yourself (3 cards), 2026-09-26

Library **857 → 860**. Threestar Cab Company, Grand Temple of Set, Arcanum
Chapterhouse. Write-up: `docs/stores-you-fill-design.md`.

Two locations you build up and then spend (blood, or a stolen prey vampire at
capacity + 1 counters) and the tax on every hunting ground your neighbours hold.
Four blood-store additions (`locks`, `cardToVampire`, `poolToCard`,
`burnToSteal`) and two `unlockDrain` siblings (`predatorOrPrey`,
`perHuntingGround`).

**No engine defect; every mutation caught first time.** Two things recorded that
would have failed silently: (1) **a card can be a hunting ground by TAG alone** —
Threestar prints "Hunting ground" but has no feeding grant; the word makes it
COUNT (Arcanum, Poacher's X) and binds its blood-to-vampire to the one-ground
rule, which the blood store had never heard of until now; (2) **a two-valued test
with a third value added falls through** — `whose === "any" || … === prey` meant
"not any is prey", so `"predatorOrPrey"` would have charged the prey alone
without the branch being named.

### Wave 96 — the investments (3 cards), 2026-09-26

Library **854 → 857**. Protracted Investment, Short-Term Investment, Slave
Auction. Write-up: `docs/investments-design.md`.

Pool paid in advance and drawn back one master action at a time — data on the
existing `bloodStore` clause, plus one start value (`perMethuselah`, for Slave
Auction: the Methuselahs still in the game).

**What it found: a clause that has never been able to fire.** Wall Street Night
has long been in the pool, and its "move a counter from an INVESTMENT card"
action had no target — its own comment said it "starts working the day one
exists", and its test raided a hand-built stand-in. The investments are that day,
and the whole of it rests on one word: the `investment` TAG. Leave it off and
everything compiles, passes and plays, and the old clause stays dead with nothing
failing. So the wave's test raids a REAL investment played from hand, and Slave
Auction — which pays out like one but is not printed "Investment" — is asserted
unraidable.

**And a test that passed for the wrong reason:** "a draw costs the master action"
was first asserted as "no second draw is offered", which the store's own
once-per-phase limit also produces. A mutation making the draw FREE passed it; the
case now reads `masterActionsLeft`.

### Wave 95 — hunting-ground variants (3 cards), 2026-09-26

Library **851 → 854**. Gurchon Hall, Kingston Penitentiary Ontario, Poacher's
Hunting Ground. Write-up: `docs/hunting-ground-variants-design.md`.

Three hunting grounds that each bend a different part of p. 21 — WHO it feeds
(Gurchon: the two oldest, fixed, in one use), WHO may use it (Kingston: a rival
rents it for 1 pool in their own unlock phase), HOW MANY times (Poacher's: X =
other seats' non-derivative grounds). All extend the one `huntingGround` clause.

**What it found:**

1. **For a seat permanent, `useAbility`'s `owner.seat` is the DECIDING seat.** The
   engine corrects `owner` only for attached cards. Kingston is the first ground a
   RIVAL uses, and "pay the owner" written with `owner.seat` paid the renter back
   his own pool — a free rental that still locked the card. Fixed with a
   `holderOf` read off the table; the engine's contract is left alone because the
   other any-seat cards already work around it by passing the seat in `params`.
   The "which seat an ability belongs to" lesson, a sixth time — caught only
   because the test checked the OWNER's pool as well as the renter's.
2. **A fixture flag the engine resets is a silent skip.** Setting
   `usedHuntingGroundThisTurn` in the fixture does nothing — the unlock sweep
   clears it first — so the "already fed" case tested a vampire that had not
   fed. It now feeds from a real second ground in the same phase.
3. A stale comment on `huntingGround.path` ("MinionState has no path") corrected;
   the enumerator was already right.

Mutation-checked three ways, including restoring the `owner.seat` bug.

### Wave 94 — in this referendum (3 cards), 2026-09-26

Library **848 → 851**. Eat the Rich, Investiture, Praxis Seizure: Istanbul.
Write-up: `docs/in-this-referendum-design.md`.

Three political actions whose OWN referendum changes who votes and how much:
titled vampires quieter and the Edge louder; cardinals louder and the Camarilla
silenced; Banu Haqim louder, then locked unless one of them is the new prince.

**What it found:**

1. **The machinery existed in three places.** `voteModifiers` (Absolute Tyranny,
   Fee Stake), the Justicars' inline `voteBonusClan` in a bespoke helper, and
   `voteRestriction`. The wave added ONE declaration (`CardSpec.referendumRiders`)
   and ONE helper (`applyReferendumRiders`), and **re-pointed the Justicars at
   it**, so "each <clan> gets +1 vote" is no longer written twice. On spec cards
   the riders are GRAFTED onto `referendumSetup`: the Fee Stake claims the same
   hook with assign-if-absent, and a second assignment would have silently
   replaced it.
2. **Wave 93 understated Istanbul's blocker.** Its note said "a clan-vote rider";
   the card also prints "and if this vampire is not an Assamite, lock all
   Assamites" — swallowed by the regex that listed the riders, because it shares a
   sentence with the city. Re-reading the whole text found it; wave 93's doc is
   corrected in place.
3. **Two sentences, one rule.** "Each priscus −1 ballot, each non-priscus titled
   vampire −1 vote" is one modifier here, because `ballots-design.md` counts a
   priscus's ballot through the vote machinery.

Asserted at the POLLING STEP, where a vote rider is observable, against a control
(Empires Fall: same shape, no riders). Four mutations, each failing only its own
case — one caught only by a "no cardinal, no grant" assertion added for it.
`simulate:politics` clean.

Deferred with blockers: Free States Rant (Eat the Rich's twin in the vote clause,
but it allocates among VAMPIRES and `refAllocateBurn` allocates among seats;
built since, in Bundle H's wave H5);
Praxis Venice (the Giovanni/Hecata question).

### Wave 93 — the title riders (14 cards), 2026-09-26

Library **834 → 848**. Praxis Seizure: Washington D.C.; Praxis Seizures Athens,
Barcelona, Berlin, Brussels, Cairo, Geneva, Glasgow, Monaco, Paris, Rome,
Stockholm; Crusades Berlin and Istanbul. Write-up: `docs/title-riders-design.md`.

Fourteen title cards the earlier waves left out — **and none for the reason that
was written down.** Two riders on the existing factories paid for all of them:
`capacityBonusIfClan` ("if the prince is <clan>, capacity +1", read in
`capacityOf` against the bearer) and a discard-phase unlock for the bearer (Feral
Hound's shape, lifted out of the retainer compiler into the generic tail).

**What it found — three stale reasons:**

1. **Praxis Seizure: Washington, D.C. has no rider.** It is the plain shape, and
   was missed because the full stop INSIDE "D.C." split off a fake "C." sentence
   when the family was sorted. A card excluded by a parsing artefact has no ledger
   entry saying why.
2. **The Crusade exclusion note was about the pool as it was.** "A clan rider
   naming a clan the pool does not have" stopped being true for Berlin (Lasombra)
   and Istanbul (Tzimisce) when the V5 Sabbat crypt arrived.
3. **The Praxis riders were never about absent clans** — all eleven name a V5
   clan (asserted against the real registry). They waited for a rider, and the
   test pinning `length === 13` failed the moment one was built; it now pins the
   REASON instead (the two still out print an unbuilt clan-vote rider).

Checked rather than claimed: a FULL prince who loses the +1 to a contest is not
left over capacity — `settle()`'s `drainOverCapacity`, written for Discipline
masters leaving play, already drains it. Also confirmed: `onEnterPlay` fires for a
card a referendum puts in play.

**Left for the owner:** the eight antitribu Crusades and Aragon (Lucita) were
recorded "inert by §0", which sits awkwardly beside wave 8's Path-master ruling
("a clause matching nothing today is fine under §0 because the card does
everything it prints"). Their titles work in this pool; only the rider cannot
fire. Deferred with blockers: Praxis Istanbul and Venice (a per-referendum
clan-vote rider; and whether Hecata answer to "Giovanni").

### Wave 92 — stealable locations (3 cards), 2026-09-26

Library **831 → 834**. New Management, The Line, The Louvre Paris. Write-up:
`docs/stealable-locations-design.md`.

Two locations whose own text invites theft, and the action that steals any
location costing 1 or less. The cost filter separates them (both locations are
free; a 2-pool location is exactly what New Management may not take), and the two
locations differ in who may steal them — "vampires" against "minions".

**What it found: four of the first six cards were inert.** The wave was first
planned from a text search for "take control of" — Legend of the Leopard (an
OSEBO clan icon, a requirement on a minion card, and the V5 crypt has no Osebo),
Puppeteer (Necromancy), Lure of the Serpent (Serpentis), Restructure
(Dementation). The V5 crypt's disciplines are exactly `ani aus cel dom for obf obl
pot pre pro tha`. Three engine extensions had been written for the first plan;
all three were REVERTED, because a field with no writer claims a capability the
pool never exercises and the next reader would build on it — the dual of wave
88's "spec field with no reader". Filter candidates by the crypt's clans and
disciplines BEFORE reading card text.

The Line is a cost source that pays from NOWHERE — one field (`flat`) and one read
(`costSourceAvailable`), where the offer and the spend had each read the counters
separately. Its parenthetical ("not locked if that card is canceled as it is
played") is already true, since action cards pay at resolution. The Louvre's
untimed lock follows the Dreams of the Sphinx reading already on record. One
behaviour change outside the wave: the spend now skips a locking source locked
since announcement — the card text supports it, and a flat source would otherwise
pay from nothing every time.

Deferred with blockers named: The Shard (discounts "a card you play", and cost
sources are wired only into action and equipment payments) and High Museum of Art
(a rules question on whether winning back a contested copy is "gaining control").

### Wave 91 — borrowed minions (3 cards), 2026-09-25

Library **828 → 831**. The Art of Love, Malkavian Dementia, From a Sinking Ship.
Write-up: `docs/borrowed-minions-design.md`.

Three masters that take a minion off another Methuselah, differing along two axes:
HOW LONG (end of your turn → your next unlock phase → never given back) and WHO
(an ally → a ready Malkavian → anything a Methuselah on 3 or fewer pool controls,
capacity 6 or less).

**What it found, before a line was written: the mechanism already existed and this
wave nearly built a second one.** The design had got as far as a
`GameState.borrowedMinions` list, an `until` on `ControlChanged` and a fold to
maintain it when `endTurn` turned out to already contain `controlRevertsTo` and a
return sweep, written for Puppet Master superior and filed under
`docs/taking-actions-design.md` — a doc about ACTIONS, which is why a search for
control machinery missed it. All of it was reverted; the wave added ONE FIELD
(`controlRevertsAt`, absent meaning "end of turn" so Puppet Master is untouched)
and one shared sweep called from both moments. Nothing would have failed had the
second model shipped, until the first card borrowed through one mechanism and read
through the other.

Rules worth keeping: the moment is the BORROWER's, not the owner's; the return
happens BEFORE the unlock sweep, so a minion borrowed locked goes home locked
rather than being rested by its borrower's phase; "ready" is the region, not the
lock (a locked Malkavian is a legal target, a torpid one is not); and the capacity
cap is about VAMPIRES, since an ally's `capacity` field holds its life.

**A test-writing trap:** a master option id is
`play:<Name>:<mode>:<target>:<cardInstanceId>`, so the target is the
SECOND-TO-LAST segment. Matching the end of the string reported all three cards as
offering nothing, which looks exactly like three unimplemented cards.

### Wave 90 — once in a game (4 cards), 2026-09-25

Library **824 → 828**. Ancient Influence, Reins of Power, Camarilla Exemplary,
Sabbat Priest. Write-up: `docs/once-in-a-game-design.md`.

Four political actions that name a VAMPIRE and pay out from what that vampire IS,
in **two pairs of twins** — the cheapest correctness test there is, because each
pair differs in exactly one thing and either card alone would look right with that
one thing reversed. Ancient Influence and Reins of Power share one new primitive
and differ in WHICH SEAT'S choice each number reads (your own capacity minus a
flat 5, against a flat 6 minus your PREDATOR's pick). Camarilla Exemplary and
Sabbat Priest differ only in the sect named, and needed no new code at all:
`refAttachToChosen` plus `blockToll` are both already there, written for Archon.

**The new primitive is a per-seat CHOICE SWEEP during a referendum's
resolution**, and three decisions are worth carrying forward: the choice is
MANDATORY with an explicit "choose nobody" answer (an optional choice is a plain
`pass` the handler never hears, which would strand a payout that must read every
seat's answer — the `refBurnAllKeepable` lesson applied before it bit); the payout
fires once, after the last answer, identified by RECOMPUTING who was askable
rather than remembering a count; and it runs for every STANDING seat, asked or
not, because "each Methuselah then burns 5 pool" charges a seat with no vampire
too.

**Nothing was broken — second wave running.** The reason is worth keeping: a
per-seat choice sweep had been built once before (the keepable ransom), and the
SECOND user of a pattern is where you learn whether the first one generalised. It
did. What the wave cost was finding that a new referendum primitive must be
declared in THREE places: `REFERENDUM_POLARITY` and `EFFECT_TAGS` (both compile
errors by design, both fired) and the `choiceByKey` key, which must match the
string used to raise the choice and which nothing checks — the same shape as wave
88's install guard and wave 87's target rider.

### Wave 89 — the blood hunt (3 cards), 2026-09-25

Library **821 → 824**. The Hunt Club, Absolution of the Diabolist, Lay Low.
Write-up: `docs/blood-hunt-answers-design.md`.

The blood hunt (p. 35) had been engine-only: the diablerie's fifth step pushed
it, the table voted, a pass burned the diablerist, and no card in the pool could
touch any of it. One card here tilts the VOTE (the hunted vampire cannot vote on
its own pyre) and two answer the VERDICT — cancel it outright, or move the anarch
to the uncontrolled region so there is nobody left to burn.

**No engine defect, and the reason is the finding:** this mechanism had been
written defensively years of waves ago. The `referendum.afterResolution` step
already runs BEFORE a passed referendum's effect is applied, the burn was already
guarded by "if still in play (a mid-referendum effect could have removed them)" —
Lay Low is the first card to make that comment true — and the out-of-turn master
debt is already taken centrally. What the wave cost instead was two pieces of
metadata no compiler checks:

1. **The registry's name is not the printed name.** KRCG prints "Hunt Club, The";
   the registry normalises it to "The Hunt Club". `supported.test.ts` catches it.
   The clan-name lesson applied to card names.
2. **A bespoke handler must declare its printed types** (`costTypes`), or the card
   is invisible to every play-cost modifier and every type filter;
   `central-queries.test.ts` enforces it.

Both answers are bespoke handlers beside Sudden Reversal, because the one
usability rule that reaches the after-referendum window (`afterReferendumPassed`)
requires the player to be the CALLER with a calling minion — and a blood hunt has
no calling card, while its "caller" is the seat whose vampire is being burned.

Also recorded: a `conditional` key belongs INSIDE `statics`, and putting it beside
it broke type inference for three hundred unrelated specs.

**Deferred with the blocker named: Veles' Hunt (102099)** — a political action
that CALLS a blood hunt, which would make this family reachable without a
diablerie. Its "no more Veles' Hunts can be played this game if this one fails" is
a game-scoped latch conditional on a FAILURE, which `oncePerGameByName` (a query
over `CardPlayed`) cannot express.

### Wave 88 — the hunt payout (4 cards), 2026-09-25

Library **817 → 821**. Hospital Food, Inbase Discotek Frankfurt, Festivo dello
Estinto, Harvest Rites. Write-up: `docs/hunt-payouts-design.md`.

Four cards that all put one more blood on a successful HUNT — the one built-in
action nothing in the pool had bent. What differs is the price and the moment:
one location locks **at announcement** (a bet: a blocked hunt spends the lock and
pays nothing), the other locks **after the hunt succeeded** (never wasted, and
that is what its 2 pool buys), a master fills every Sabbat vampire at the table
to capacity while taking −1 stealth off their hunts, and an attached card pays
once each turn.

**Three defects, none of them about hunting.**

1. **`onHuntSuccess` was dispatched over seat permanents only** — one line below
   `onBleedSuccess`, which iterates `allEntries()`. Every attached hunt trigger
   was dead, including any crypt ability. The fourth instance of that lesson, and
   the tell was again a hand-written `for (const s of this.state.seats)` beside a
   sibling that calls the helper.
2. **Shadow Cloak has never burned itself.** `afterResolutionAttach` declares
   `burnInUnlockPhase` and NOTHING read it — a spec field with no reader, so the
   card sat on its vampire for the rest of the game and kept non-Auspex minions
   from targeting them. A partial card in the pool, invisible to
   `no-partial-cards.test.ts` because nothing fails when a field is ignored.
   `attachSelf.burnAtControllerUnlock` spells the same rule and was honoured;
   all three spellings now call one helper.
3. **A location clause must be added in TWO places**: the destructure and the
   long negated guard that decides whether to install the enumerator at all.
   `huntBlood` was in the first only, so the card compiled, typechecked, entered
   play and offered nothing — wave 87's `targetRider` find in a new place.

Also worth keeping: `resolvedSuccess` is OPTIONAL, not nullable, so a `=== null`
test for "not yet resolved" is false for the whole life of the action; and a hunt
is inherently +1 stealth (p. 21), so a "blocked hunt" fixture without real
intercept on the blocker is quietly testing a successful one.

Mutation-checked four ways, each failing exactly one case.

### Wave 87 — choosing a minion (3 cards), 2026-09-21

Library **814 → 817**. Precognizant Mobility, Distraction, Horseshoes.
Write-up: `docs/choosing-a-minion-design.md`.

Second wave in the ACTION bucket. Three actions that each name a minion at
announcement and then unlock it, lock it, or damage it — one mechanism, three
different **filters**, which is the part worth asserting: age-or-kind
("a younger vampire or an ally"), relation ("controlled by your predator or
prey") and readiness ("a ready minion", which includes a LOCKED minion and
excludes a torpid one).

**What it found: offering a target is not the same as the target reaching the
frame.** Every filter test passed on the first run and every payoff test failed.
`targetRider` — the list of kinds that makes the enumerator emit one option per
target — had been taught the three new kinds; the params switch that turns
`play.params["target"]` into `params.targetMinion` had not, and it is a second
hand-written list of the same kinds. `af.targetMinion` was `null` on all three
cards, the applies read it, found nothing and returned quietly. Nothing threw.
A wave that asserted only its option lists would have admitted three inert cards.

**And the fix surfaced the rules question underneath it: does the Ⓓ or the target
make an action directed?** The target does (p. 25; owner, December 24, 2026,
`docs/tzimisce-design.md` §8.7). This wave went by the Ⓓ, and that code is gone.

Also: `actionDrawThenDiscard` uses `discardDownToHandSize`, the wave-86 trap
applied before it bit.

Mutation-checked: dropping `targetNotDirecting` fails exactly the undirected
assertion and nothing else; clean on restore.

### Wave 86 — bleed payoffs (3 cards), 2026-09-21

Library **811 → 814**. Legal Manipulations, Media Influence, Flurry of Action.
Write-up: `docs/bleed-payoffs-design.md`.

**First wave in the ACTION bucket**, the second largest left. Three directed
bleed actions whose superior changes what the bleed buys — pool, cards, or an
unlock — so the wave completes a set: `poolGainOnBleedSuccess` existed, and
`drawOnBleedSuccess` and `unlockOnBleedSuccess` now sit beside it in the same
switch reading the same `bleedOk`.

**What it found: `unlockAfterResolution` silently did nothing.** It looked like
the right primitive for "if the bleed is successful, this vampire unlocks", but
it is applied in the card-PLAY resolve switch and reads a `CardPlayFrame` —
which an action card's own effects do not have. The case was never reached: the
bleed landed and the vampire stayed locked with nothing to show why. The tell was
that every other case in that switch reads a variable this caller has no access
to. (It is also not optional — "unlocks", not "may unlock".)

**Second trap: `drawUpToHandSize` is not "discard afterward".** It REFILLS a
short hand, so a fixture with a small hand ended up holding seven cards.
"(Discard afterward)" is p. 7's discard-DOWN, which leaves a short hand alone.
The two ops are interchangeable only when the hand is already full — the case a
test is least likely to set up.

Legal Manipulations and Media Influence print the IDENTICAL basic, which is the
control for the bonus; and the draw rider needed its own control, because three
cards leave the library and one of them is the played card's own replacement.

Mutation-checked: draw dropped, unlock dropped, `locked` filter removed — three
failures, clean on restore.

### Wave 85 — reading the outcome (3 cards), 2026-09-21

Library **808 → 811**. Innocent Bystander, Burnt Offerings, Zephyr. Write-up:
`docs/reading-the-outcome-design.md`.

Three cards played after an action resolves, gating on how it went — a bleed
that succeeded (from BOTH sides of the table) and an action that failed.

**Two rules were welded to one card each, and this wave needed half of each:**

- **The after-resolution window could only be opened by the ACTING seat.**
  `afterResolutionByActor` was the only rule that opened it and the enumerator
  gated on exactly that rule, so a reaction the VICTIM plays after resolution
  could not be offered at all. Burnt Offerings is the first, and needed
  `afterResolutionByTarget`.
- **`predatorBleedingYou` had "and three or more Methuselahs remain" inside
  it**, because My Enemy's Enemy prints both clauses. Burnt Offerings prints the
  predator clause and not the count, so the count became
  `threeMethuselahsRemain` and My Enemy's Enemy names both. Asserted: Burnt
  Offerings still works with a seat ousted.

**A rule welded to a card is not shared, it is merely nearby** — twice in one
wave. Neither was wrong while one card used it.

Also new: the pool's first effect to touch a CRYPT (removing its top card from
the game, gated on the crypt being non-empty [RTR 20000501]), and an
end-of-turn unlock beside wave 84's deferred draw. Zephyr's "unsuccessful"
excludes a FIZZLE for free, because a fizzle resolves and is recorded as
successful [ANK 20220218].

**The mutation check earned its keep.** Nine green first time; three of four
mutations failed and one did not — deleting the end-of-turn unlock debt changed
nothing, because the test walked 60 steps and sailed into Alice's NEXT turn,
whose unlock phase unlocks her vampires for free. The walker is now bounded to
her turn, with a control showing V1 still locked there without the card.
**"Empty for the wrong reason" applies to a walker's DISTANCE, not just to an
option list.**

### Wave 84 — conditional reactions (3 cards), 2026-09-20

Library **805 → 808**. Steadfastness, Sonar, Dread Gaze. Write-up:
`docs/conditional-reactions-design.md`.

Three reactions conditioned on WHAT is being answered — two on a directed
action, one on a referendum. Every primitive existed, including the
`actionDirectedAtYou` gate under that exact name, so the cards were nearly free.

**Five of the nine candidates are INERT** and stayed out: Covincraft needs a
Kiasyd, Truth in Ink and Watch Commander a Black Hand vampire, Their Master's
Voice a Gargoyle, Mistaken Identity a Ventrue antitribu — none in the crypt.

New: `delayedReplace: "turn"`. Every existing deferral hangs off a frame the
player owns or an event, but **a reaction is played on somebody else's turn**, so
"the current turn" is THAT turn and not the reacting seat's own discard phase
(which is what `delayedDrawsDiscard` waits for, a whole round later).

**What the fuzz found: two blood-vote offers collide.** Seed 6 went red with a
duplicate `vote:blood:Ae:for`. The enumerator loops offers and, inside, every
qualifying minion — and **two cards can each install an offer** (Mob Rule and
Rant!), so a vampire qualifying under both was enumerated twice under one id.
Nothing before this wave dealt both to the same table. The offer index now rides
in the option ID and `source` deliberately stays `blood:<minion>`, because
`source` is the bookkeeping key `bloodVotesBought` and `maxBloodPerMinion` count
against.

**Rules question for the owner:** with two offers in play, may a vampire buy
under both? The fix offers both options (the conservative reading — it does not
collapse two permissions into one), but the per-minion cap is shared.

Fixtures were most of the cost: intercept is only offered when NEEDED and stealth
only during a live block attempt, both gated on the same thing, so a directed
action with stealth on it takes the real back-and-forth. Six of nine assertions
failed first time from counting impulses; all are walkers now.

### Wave 83 — avoiding the block (3 cards), 2026-09-20

Library **802 → 805**. Uncontrolled Impulse, Walk through Arcadia, Horrific
Countenance. Write-up: `docs/avoiding-the-block-design.md`.

**First bucket change in nine waves** — Action Modifier rather than Combat.
Three cards that buy the same thing (not being blocked) at three prices: the
turn's first action, a coin flip, and 4 blood after the block has happened.
`restrictBlocking("all")` already meant "unblockable", so two of the three
needed no new way to say it.

New: a turn-frame count of NON-MANDATORY actions (incremented at announcement,
the only moment that can tell a mandatory hunt from a chosen one, because the
blood is still 0 there); and the pool's **first coin flip**, through
`ops.randomIndex` so replays and the fuzz's log-replay stay honest.

Several nearby cards are INERT and stayed out — Strange Day, Dusk Work,
Excellent Thirst, Neebi all need a Laibon or Aye, and the pool has neither.

**No engine defect. The cost was entirely in the fixtures**, and that is the
finding worth keeping: six of nine assertions failed first time, every one an
assumption about WHERE a modifier is offered. A modifier lives in
`action.effects`, not `action.announce`; a STEALTH modifier is only offered while
a block attempt is underway (p. 26), which is one window further again;
`threeSeatGame` gives Alice one minion; and **a fixed trace between announcement
and resolution is a guess** — the helper is now a walker, because a trace one
step short leaves the engine mid-action with nothing to show it.

Mutation-checked per wave 79: turn gate widened, coin forced to heads,
unblockable dropped — four failures, clean on restore.

### Wave 82 — after-combat payoffs (3 cards), 2026-09-20

Library **799 → 802**. Flesh Bond, Mercy for the Weak, Torrent. Write-up:
`docs/after-combat-payoffs-design.md`.

Three "combat ends" cards, two carrying a payoff that lands after the combat.
New: a `gainBlood` after-combat rider ("opposing vampire gains 1 blood, even at
long range") and an `onlyIfMoreBloodThanFoe` gate — the only card in the pool
that compares the two combatants' blood, strictly and only against a VAMPIRE,
since an ally has life in the same field.

**What the wave found: a ruling that cannot yet be modelled, and why.** Both
cards carry [RTR 20020501] — the payoff does not happen if an effect CONTINUES
the combat. It was built first (a rider flag discarded at the round boundary),
and then the test for it failed, which was the useful part: **nothing in the pool
can continue a combat that a combat-ends strike ended.** A press cannot — the
strike ends the combat at strike resolution and the press step never arrives —
and the pool's one continue-the-combat card (Hunting the Quarry superior) is
gated `onlyIfCombatWouldEnd`, which by definition excludes a PREMATURE ending.

So the machinery was **removed rather than shipped untested**, and the two tests
were rewritten to pin the PRECONDITION: a press does not continue such a combat,
so the payoff lands. The cards are whole without it — the cancellation is not
printed on either one; it is an interaction with cards not in the pool (the
ruling names Psyche!).

`docs/after-combat-payoffs-design.md` §3 records what to build the day such a
card is admitted. That is wave 72's deviation-as-a-claim-about-the-pool shape,
written down deliberately this time rather than discovered later.

### Wave 81 — the shape of the round (4 cards), 2026-09-20

Library **795 → 799**. Vanish from the Mind's Eye, Sanguinary Wind, Rapid
Thought, Relentless Pursuit. Write-up: `docs/round-sequencing-design.md`.

Four cards that change how the ROUND runs rather than what a strike does. Three
new round-scoped mechanics, each earned by one card:

- **Who chooses a strike first.** `nextStriker` hard-coded "acting, then
  opposing" (the p. 30 default); Rapid Thought's superior flips it for the
  round. The gate is the interesting half — "only if this vampire WOULD choose
  first" — and because the swap makes the other side first, the card can never
  be played twice. Asserted, including that it is absent from Alice's list after
  the swap.
- **Strikes undodgeable for the round.** A third source folded into the one read
  in `resolveStrikes`, beside the Strike's own flag and the striker's static —
  and NOT a gate on the dodge option, because "the dodge just has no effect"
  [LSJ 20030902-2]. The card's two modes differ only in WINDOW, so the effect
  carries the window as data.
- **A grant that depends on what happens next.** "If another round starts, you
  get +2 hand size" cannot be answered when the card resolves — the press it
  rides on is what might start the round — so it is owed at play and paid at the
  round boundary.

Vanish needed nothing new and is the control: its RESTRICTED press is the basic
and the free one the superior, so a gate applied to the card rather than the mode
would show there.

Mutation-checked per wave 79: all eleven green first time, so all three
mechanics were broken in one pass — five failures across the three, clean on
restore. Note from doing it: the restore of one read did not match by string
replacement and needed the editing tools. **Shell surgery is fine for making a
temporary mutation and unreliable for undoing it** — check the restore.

### Wave 80 — thaumaturgy ranged strikes (3 cards), 2026-09-20

Library **792 → 795**. Drain Essence, Eldritch Glimmer, Machine Blitz.
Write-up: `docs/thaumaturgy-strikes-design.md`.

Three [tha] ranged strikes whose AMOUNT is not a printed constant — one steals
blood, one buys damage with blood (`perBloodX` on `strikeDamage`, the shape
`prevent` already used), one reads its number off the opponent's weapon.

**The first wave where the RULINGS did the design work** rather than confirming
it, and it was cheap because each one pointed at machinery that already existed:

- Machine Blitz's X is `weaponProfile.damage`, whose own doc comment cites the
  same ruling [RTR 19980623] — it was built for Concealed Weapon's threshold and
  this card is its second reader.
- X is captured **at announcement** [LSJ 19970224], the opposite of
  `strikeWeaponCost` (Up Yours!), which reads at resolution. Both are right: a
  printed pool cost cannot change between the two moments and a weapon's current
  damage can.
- It is **not a use of the weapon** [LSJ 20010806-1] — no burn-after-use, no
  once-per-combat, not aggravated — so it never touches the weapon-strike path.
  Asserted by the weapon still being attached afterwards.

One gate deliberately NOT added: "can target a minion with less blood than the
amount stolen" [RTR 20010711], so Drain Essence is offered against a 1-blood
victim and takes the 1. Asserted, because that is the kind of gate added for
tidiness that then makes a card unplayable in the case it was printed for.

Mutation-checked per wave 79's method: all nine green first time, so both new
amount calculations were broken on purpose — two failures, clean on restore.

### Wave 79 — strength, before range (3 cards), 2026-09-20

Library **789 → 792**. Fists of Death, Song of Serenity, Shadow of the Wolf.
Write-up: `docs/strength-before-range-design.md`.

Three cards played in the same window that all move STRENGTH, and between them
they complete a 2×2 the pool had three corners of: own/combat
(`addStrength`), own/round (`combatCredits.strength`), and now the OPPONENT's
in both scopes (`opposingStrength`, carrying a `scope` because one card prints
both).

**No new engine op was needed** — `addRoundStrengthTo` and
`addCombatStrengthTo` already take a MINION and resolve the side, because they
were written for in-play abilities with no `CardPlayFrame`. A negative amount on
the foe is those same ops. The minion-addressed form existing for another
reason is what made the new quadrant cheap.

`combatCredits` also gained `additionalStrike`: Shadow of the Wolf grants one
before range, and the standalone primitive lives in the choose-strike window —
using it would have offered the mode three steps after its own text allows.

**Method note, not a defect:** all ten assertions passed on the first run, which
waves 77 and 78 had both just been caught by. Instead of reasoning about it, the
penalty was temporarily flipped from `-1` to `0` and the suite re-run — **two
tests failed, then passed again on restore.** A mutation check is cheap and
conclusive where staring at assertions is neither; worth doing whenever a wave's
test file is green first time.

### Wave 78 — dodges (6 cards), 2026-09-20

Library **783 → 789**. Vampiric Speed, Staredown, Preternatural Evasion,
Sideslip, Acrobatics, Behind You!. Write-up: `docs/dodges-design.md`.

Six cards built on "Strike: dodge", which already existed — so the wave is
about what each buys ALONGSIDE the dodge and which window that lives in. Two
put their two modes in two different windows.

Small additions: a `bloodCost` on `strikeCombatEnds` (Preternatural Evasion
"burns 1 blood to end combat", the `preventAllThisRound` shape), and
`oncePerRoundAtSuperior` for Sideslip — which needed **no engine work at all**,
because `modeCombatLimit` has accepted `"round"` since it was written and
nothing had ever returned it.

**Behind You! is the card that finally checks wave 73's hoist.** That wave
found `onlyFirstRound` being read inside `combat.beforeRange` only and hoisted
it above the window switch, with nothing in the pool exercising it. Behind
You!'s basic is a MANEUVER, in `combat.range`, and carries the gate — so before
the hoist it would have stayed playable in round 2 with nothing to show it. Both
windows now assert it is withheld in round 2. **A hoist is untested until a card
needs it in the second window.**

**All 14 assertions passed on the first run, and one was passing for the wrong
reason.** "The second Sideslip is not offered" walked back to the damage window
— but the first Sideslip prevented the whole 1-point hit, `pendingDamage`
emptied, the window CLOSED, and the negative held against an empty list. M now
hits for 3 and the test asserts `pass` is on the table before claiming anything
is missing. Same lesson as wave 76's dodge that never happened: **a negative
needs the thing it negates to have been possible.**

### Wave 77 — bigger strikes (4 cards), 2026-09-20

Library **779 → 783**. Undead Strength, Pushing the Limit, Brute Force,
Cauldron of Blood. Write-up: `docs/bigger-strikes-design.md`.

Four cards that say "swing harder", three of them on a hand strike OR a melee
weapon strike. It looked like the cheapest wave yet — `strikeHandBonus` and
`orMeleeWeapon` both existed — and it found the most consequential defect so
far, in a card already in the pool.

**What it found: "or use a melee weapon strike" threw the weapon away.** The
card path built `{ damage: null, ranged: false, handBonus: <the card's bonus> }`
— so the weapon's own strike was discarded and replaced with a bare
strength-plus-bonus one. Every melee weapon in the pool is `damage: null,
handBonus: N`, so **Anticipation with a Righteous Blade dealt a point less than
it prints**, with a passing test asserting the wrong total. The weapon's strike
shape lived only inside the weapon compiler's closure; the handler exposed only
`weaponProfile`, a MEASURE for the AI. There is a `weaponStrike` beside it now.

Two things fell out of fixing it: a fixed-damage weapon ignores `handBonus` at
resolution, so a card bonus on a gun folds into the number instead; and
`ranged` now comes from the weapon, where it was hard-coded `false` — which
wave 76's Projectile ("or use a RANGED weapon strike") had just started
depending on.

Third wave running for the same shape: **a value welded into the site that
first needed it, invisible until a second caller arrives.**

Also new: `weaponBonus`, for Brute Force's weapon variant being worth more than
its hand variant (+1 hand / +2 melee). And a ruling the design already honoured
— Immortal Grapple's gate is per MODE, so the melee option survives it
[LSJ 20090114], now asserted.

The fixture lesson: the first draft attached an INVENTED weapon, which has no
registry entry and so no strike. "The weapon variant is bigger" quietly became
"the same". **What the fixture puts on the table has to be a thing the registry
knows** — wave 71's duplicate instance id, one level up.

### Wave 76 — undodgeable strikes (3 cards), 2026-09-20

Library **776 → 779**. Scorpion Sting, Earthshock, Projectile. Write-up:
`docs/undodgeable-strikes-design.md`.

Three cards whose point is that a DODGE does not answer them, which makes the
dodge the control. The flag sits on a hand strike, on a ranged strength strike
and on a fixed-damage-or-weapon strike, so one sentence is asserted against
three kinds of blow.

**Two engine findings, both about siblings that had drifted:**

1. **A strength-based strike was hard-gated to close range.** The
   fixed-damage branch of strike resolution consults `ranged`; the
   strength branch hard-coded `cf.range !== "close"`, because every card that
   had printed a strength strike so far WAS a hand strike. Earthshock's
   "strength RANGED damage" is the first that is not.
2. **"Hand damage is aggravated" reached it too.** Bone Spur and Claws of the
   Dead are applied in that same branch, so they would have promoted a ranged
   strength strike. Now gated on `!strike.ranged`; nothing pre-existing
   changes. **A branch that used to identify one kind of strike stops doing so
   the moment a second kind reaches it.**

Also `orRangedWeapon` as `orMeleeWeapon`'s sibling, and a flight gate for
Earthshock (flight only ever arrives from a card — no V5 vampire prints it).

**What the wave found in its own test:** the walker asked Bob to dodge and
**Bob never dodged** — a dodge is not a free option, it comes from a card, so
`strike:dodge` was always absent and the walker hand-struck instead. Six of
seven tests passed, including every undodgeable assertion, on a board where
nothing was ever dodged. It surfaced only because Scorpion Sting's basic is
*supposed* to be stopped. The walker now reports whether it dodged and the
helper throws if it asked and did not get one: **a control that can silently
not happen is not a control.**

### Wave 75 — stripping the gear (4 cards), 2026-09-20

Library **772 → 776**. Fractured Armament, Shattering Blow, Canine Horde, Fast
Hands. Write-up: `docs/equipment-stripping-design.md`.

Four strikes that take an opponent's equipment away. Most of the machinery
existed (`Strike.burnEquipment`, from Heroic Might); the wave's work was
reaching it from a card MODE rather than only from a granted strike, plus a
`stealEquipment` sibling that moves the card instead of burning it.

**Armor of Vitality is deliberately NOT here** — it is a prevention card, in a
different window, and it needs a fact nothing records yet: *which weapon dealt
this damage*. That belongs beside `PendingDamage.fromGun`, stamped at the push
chokepoint, and is worth a wave with the other cards that read it.

**What it found: "destroy equipment" could not also deal damage.** The
resolution burned the card and then returned unconditionally, so Fractured
Armament's "as above, with 1 damage" would have dealt none. The fix is the
guard its own neighbour four lines up already uses — `attachToVictim`
distinguishes "the attach IS the strike" from "the attach is a rider on a
damaging strike" the same way. **The guards around a line are part of what that
line means.**

Also: the test passed 12 of 12 first time and had **no assertion for
`firstStrike`**, a flag three of the four superiors print. All-green-first-time
was the tell. Added as a per-card pair, and it then failed three times before
passing — the same fixture fact as waves 73 and 74: **a card play's effects
happen in `resolve`, after the as-played window**, so nothing it does is
visible immediately after `choose`.

### Wave 74 — aggravated damage (5 cards), 2026-09-20

Library **767 → 772**. Burning Wrath, Song in the Dark, Bone Spur, Burst of
Sunlight, Adaptability. Write-up: `docs/aggravated-damage-design.md`.

Five cards about the aggravated FLAG in both directions — three put it on, two
take it off. **Raking Talons stayed out as INERT** (requires a Gargoyle; the
V5 crypt has none) and **Jua Vema** too (its superior needs an "Aye" nothing
in the pool produces).

Three small mechanics, each earned by a card: a **combat-long**
hand-aggravated flag beside the existing round one (Bone Spur's two modes
differ only in scope, and the round boundary has to clear one and not the
other); a **per-item** conversion for Adaptability, whose scope is one STRIKE
where Skin of Night's is the round; and an **aggravated-only** prevention.

**What it found: a strike rider welded to weapons.** Burst of Sunlight's "this
striking vampire also takes N aggravated damage" is already modelled —
`Strike.bearerSelfDamage` — but was reachable only from a weapon:
`chooseCardStrike` could not set it, and `oneShotRiders` opened with
`if (!strike?.weaponCard) return;`. **What a strike does to its own striker is
a question about the STRIKE.** Third instance in three waves of the same
lesson (`spec.weapon` inside `compileEquipment`, then the round gates inside
one window, now this).

Carried over intact from wave 72: neither conversion clears `aggravated`, so
Resilience's non-aggravated prevention still cannot touch converted damage
[LSJ 20040812-2] — asserted as a pair, with the basic mode still offered so
the gate is shown to narrow the MODE and not the card.

### Wave 73 — thrown objects (5 cards), 2026-09-19

Library **762 → 767**. Sacrament of Carnage, Thrown Gate, Mercury's Arrow,
Thrown Sewer Lid, Well-Aimed Car. Write-up: `docs/thrown-objects-design.md`.

Five ranged strikes with riders, two gated on the range and one also on the
round. **No new primitive and no new gate** — both mode-level gates already
existed (a first grep found only the weapon profile's copies and suggested
otherwise, which is "it already exists" being a claim to CHECK). The cards
are a lens; three defects came out of it.

1. **The round gates were each checked in ONE window.** The range gates had
   been hoisted above the combat-window switch; `onlyAfterFirstRound` and
   `onlyFirstRound` were left behind, so either clause printed on a card whose
   effect lives in another window did nothing. Well-Aimed Car's own gate
   worked by luck. Both are hoisted now.
2. **"…with an optional press" granted a COMBAT-LONG press.** All four strike-
   rider sites used `grantCombatPress`, though "the optional press can only be
   used during the current round" [TOM 19960521] — a ruling printed on
   **Backflip**, whose test asserted the wrong pool and kept the defect green.
   Same shape as wave 72's prevention credit, one field over: **when a family
   has two pools, check which one each member writes to.**
3. **The fuzz found a card in two zones at once.** `resolveCardPlay` files a
   played card unless it "went into play instead", asked at CARD resolution —
   and Molotov Cocktail puts itself in play at STRIKE resolution. It was filed
   AND attached, so every ash-heap card offered it twice and `onCombatEnded`
   burned it twice. Fixed at the chokepoint: `PermanentEnteredPlay` clears the
   card from every ash heap. The dodge case needs no special case — the card
   stays filed, which is what [ANK 20200203-1] says.

Also: the fuzz's duplicate-id error printed the DEDUPED id set, the one view
in which a duplicate is invisible. It now prints the ids that repeat.

### Wave 72 — the armour cards (5 cards), 2026-09-19

Library **757 → 762**. Skin of Rock, Resilience, Skin of Steel, Unflinching
Persistence, Skin of Night. Write-up: `docs/armour-design.md`.

Five [for] cards about TAKING damage. Four are existing prevention
vocabulary; the new primitive is `treatAggravatedAsNormal`, and a ruling
shaped it: Resilience "cannot be used to prevent aggravated damage **even if
the minion treats them as normal damage** (eg. Skin of Night)"
[LSJ 20040812-2]. So the conversion is recorded on the MINION and read only
where "aggravated" means "cannot be mended" (p. 34) — the damage item stays
aggravated, and the ruling holds by construction rather than by a special
case.

**What it found: a prevention CREDIT forgot two things, and one card exposed
both.**

1. **It outlived its own sentence.** `combatCredits.prevent` is documented as
   "this round only" and was written into the COMBAT-LONG pool, so Obedient
   Flesh's and Bear's Skin basic's credits always survived into later rounds.
   The tell was already in the tree: the covering test is *named* "ROUND-
   scoped … gone next round" and asserted the combat-long field. There is now
   a round pool, reset at the round boundary.
2. **It could not be Discipline-filtered.** `discipline-filtered.test.ts`
   carried an explicit recorded deviation — a credit is a bare count, so
   `noPreventBy` ("cannot be prevented by cards requiring Fortitude") cannot
   reach it — safe only while no credit-granting card required a Discipline
   the filters name. **Unflinching Persistence requires [for].** Admitting
   the card expired the deviation's own precondition. Each credit now carries
   its granting mode's disciplines.

A recorded deviation is a claim about the CARD POOL as it was, the same way a
deferral is a claim about the code. A wave can invalidate one without
touching anything the note described.

### Wave 71 — positional combat (8 cards), 2026-09-19

Library **749 → 757**. Fade from View, Gleam of Red Eyes, Form of the Ghost,
Nimble Feet, Quick Exit, Read Intentions, Movement of the Mind, Dissolution.
Write-up: `docs/positional-combat-design.md`.

**The first wave with NO new primitive, on purpose.** Every one of the eight
is a press, a maneuver, a dodge or an additional strike at two levels — all
vocabulary waves 1–70 built. That is what made it eight cards instead of
four for the same gate, and it is the shape the rest of the Combat bucket
should take: once a bucket's primitives are finished, the wave's job is to
DRAIN them rather than to add one.

Three of the eight print a press that may only **end** the combat, which the
`press.endOnly` gate already covered (Qetu). Dissolution's `maneuver OR
press` is two variants of one mode offered in two different windows — the
option list is the choice, so no frame is needed — and its superior is
`maneuver` plus a per-round press credit.

What it found: **a duplicate card-instance id is invisible to an "is it
offered" test.** The fixture pushed the card in as `{ id: "c1" }`, which
`threeSeatGame` already uses for Conditioning; the option was offered under
the right NAME and `choose` resolved the other card. Twelve of seventeen
assertions passed anyway. Only the three that went on to USE the card
noticed. See `docs/positional-combat-design.md` §5.

### Wave 70 — churning the hand (4 cards), 2026-09-19

Library **745 → 749**. Deal with the Devil, Lupine Assault, Specialization,
Servitor of Irad. Write-up: `docs/hand-churn-design.md`.

Four cards whose whole effect is on HANDS: one throws its own away, one throws
everybody's away, one sells a duplicate, one draws off another Methuselah's
Gehenna card. One new op (`drawUpToHandSize`), one new deferral
(`delayedReplace: "afterResolve"`), one new hook (`onGehennaPlayed`).

**What it found: `oncePerGameByName` was honoured by ONE card type.** The flag
has existed since wave 61 and was checked inside the political-action
compiler's own enumerator — so a MASTER carrying it could be played twice,
silently. It now lives in the engine's single hand-play enumerator, which
every type flows through. **When you add a flag to a FAMILY, check which
compiler reads it**: fourth instance of a flag living in one type's compiler
when it meant every type.

**And `afterAction` is not a deferral for a master.** That branch needs an
action frame; a master has none, so the chain fell through to the immediate
draw — the exact thing Deal with the Devil's printed clause exists to prevent.
A card type without the frame a deferral names gets no deferral at all.
"Replacement" also had to mean "bring the hand back to SIZE" rather than "draw
one", or the new hand ended one card over size.

**Two self-inflicted lessons, both already in CLAUDE.md.**
`addLocationAbilities` early-returns unless one of its gate fields is present,
and two new fields were added without being added to that gate (one in wave 69
too) — the ability enumerates nothing and the hook is never installed, with
nothing in a stack trace. And several patches were applied with shell
string-replacement: **a replace whose anchor has drifted is a silent no-op**,
which is why the rule says to edit source with the file-editing tools.

### Wave 69 — preying on a vampire in torpor (4 cards), 2026-09-19

Library **741 → 745**. Cloak of Blood, Stealing Years, Crematorium,
Corruption's Purge. Write-up: `docs/torpor-prey-design.md`.

Diablerie as an ACTION CARD for the first time (the engine's `diablerize:`
built-in was the only route), plus a location that burns a bloodless torpid
vampire and a referendum that creates them.

**What it found: a frame pushed from inside action resolution is thrown
away.** Calling `commitDiablerie` during a card's resolution silently lost
the BLOOD HUNT — step 5 pushes a referendum, and the action's own `pop()`
discarded it. The diablerie happened, the victim burned, and the hunt the
rules attach to every diablerie never occurred, with nothing thrown. Now
queued on the action frame and flushed in `finishAction`, beside
`queuedCombats`, whose comment says the same thing. That is the THIRD
mechanism in the engine that needs this rule (`deferChoices` is the second).

**And a zero-vote skip ate a vote rider.** The vote enumerator's
`if (votes <= 0) continue;` skipped every titleless vampire before the
per-vampire bonuses were read — correct while every bonus modified an
existing voice, wrong the moment a card GIVES one. Both new cards hand votes
to vampires with no title, and neither worked until the rider was summed
INTO the total. Wave 61's early-return lesson, in a different enumerator.

**A choice KEY is a global namespace:** the card's "gain a Discipline the
victim had" question was raised under `diablerieDiscipline`, which is the
ENGINE's key for step 4, so the answer went to the engine and the card's
question was never asked.

Also recorded: `attachSelf`'s statics are the EFFECT's, not the permanent
block's — Stealing Years' capacity rise in `permanent.statics` attached a
card that did nothing.

### Wave 68 — moving blood and gear (3 cards), 2026-09-18

Library **738 → 741**. Communal Haven: Cathedral, The Spawning Pool, Blood
Trade. Write-up: `docs/blood-and-gear-design.md`.

Blood had only ever moved from the bank to a vampire or out of one as a cost.
These three move it SIDEWAYS — between two of your own, onto a card, and
across the table — and the Cathedral moves EQUIPMENT the same way, on the same
one lock. One new event (`EquipmentMoved`, which keeps the entry so counters
and lock state travel with it), one new spec field, and a bar on a printed
KEYWORD.

Three cards rather than four: the family's other members are inert here
(Giovanni is not a V5 clan, so Powerbase: Cape Verde and Glass Walker Pact
name nobody), and The Status Perfectus needs a one-sided "cannot use any
strikes" that the combat kernel does not have — named in the write-up for a
later wave rather than half-built.

**What it found: nothing broken, and three fixture truths** — each a lesson
already in CLAUDE.md, aimed somewhere new:

- **The unlock phase cannot be set by hand.** The sweep runs as a turn BEGINS
  and only then opens the window, so a fixture that assigns `tf.phase =
  "unlock"` is asked for a MASTER-phase decision. Walk from the previous
  seat's discard phase, as wave 66's tests do.
- **A bleed goes to the actor's PREY**, so "a bleed against you" needs your
  PREDATOR to act — the first draft had the wrong seat bleeding and saw no
  option, with the card's gate perfectly correct.
- **A combat does not reach round two by itself** (p. 32): a clause in the
  second round is reachable only when somebody paid for a press. That is the
  Spawning Pool's real cost of entry, not a test artefact.

Also recorded: the Pool's unpreventable damage goes through
`applyEnvironmentalDamage`, which is documented as damage OUTSIDE combat. What
the card needs is its two guarantees — no prevention window, no strike source
— and no other op gives them.

### Wave 67 — the lock as a price (4 cards), 2026-09-18

Library **734 → 738**. Elysium: Sforzesco Castle, Elysium: The Arboretum,
Powerbase: Savannah, Atonement. Write-up: `docs/lock-as-price-design.md`.

Blocking costs a lock (p. 25); ending a combat from outside costs a card's
lock. These four move that price onto a card, onto ANOTHER card, or off the
table. Half the wave was already built (`combatEndGrant.sect` is the
Arboretum verbatim), and the two new statics are an exemption and a
substitution at the one place a blocker's lock is emitted.

**What it found: a failed block attempt could be repeated for ever.** The
dealt-game test walked 20,000 steps of `block → fail → block → fail`,
because nothing was consumed: the engine's own comment said "a failed
attempt does not lock the blocker … the same Methuselah may attempt again",
and with stealth persisting for the whole action a second attempt by the
same minion faces identical numbers. The failed blocker now goes into
`cannotBlock` — the bookkeeping the `forceFail` path beside it already did.
**Recorded reading, for the owner** (`lock-as-price-design.md` §5): the
alternative is that one minion may re-attempt within an action, which only
matters if their intercept rose in between.

**And `undefined === undefined`.** Wave 66's `clanDoesNotUnlock` compared
straight against the minion's clan, so a card without the field and a minion
without a clan matched — `unlockSuppressed` returned true for every ally and
clanless vampire, and the game stalled. **An equality between two optionals
is a claim that both are set.** Both bugs surfaced in the same run of the
same test, which is worth remembering: the dealt game builds its decks by
NAME ORDER over the whole supported pool, so every wave reshuffles it.

Also, for the second wave running, `supported.test.ts` caught a printed COST
the spec had as 0 (Atonement costs 2 blood). Read the cost off the raw
snapshot, not off the card's sentence.

### Wave 66 — paying blood to unlock (4 cards), 2026-09-18

Library **730 → 734**. Detection, Children of Osiris, Firebrand, Eternal
Vigilance. Write-up: `docs/pay-to-unlock-design.md`.

Unlocking is free (p. 17). These four put a price on it or sell it back, in
four different windows — the controller's unlock phase (twice: one bearer,
one clan across the whole table), their minion phase (for somebody else's
vampire), and mid-action to block into. One new spec field
(`permanent.payToUnlock`) pays for all four, and the two "does not unlock as
normal" halves went into `unlockSuppressed`, which already carried three
forms of that clause.

**What it found: nothing broken in the engine** — the first wave in a while
where the cards fell out of existing machinery plus one primitive. Two
things worth recording anyway:

- **Whose offer it is.** Three of the four sit on a vampire their own
  controller does not control (Detection is a hate card; Children of Osiris
  taxes every Ministry vampire at the table), so the buy-back belongs to the
  BEARER's controller and is enumerated for `ctx.seat` before the controller
  gate, with `abilityAnySeat`. **Which seat an ability belongs to is a
  per-card question** — sixth instance.
- **`supported.test.ts` earned its keep.** Eternal Vigilance prints a 1
  blood cost on the ACTION, and the first draft had 0 there while correctly
  implementing the 1 blood its ABILITY asks for later. Two prices on one
  card, and the obvious one is the one a reader skips.

Also: Eternal Vigilance's `andBlock` goes through `unlockAndAttemptBlock`
rather than emitting the unlock itself, so wave 65's Burden the Mind
surcharge charges it correctly — two consecutive waves meeting through the
funnel the first one taxed.

### Wave 65 — taxing and barring a block (4 cards), 2026-09-18

Library **726 → 730**. Aching Beauty, Artistically Inept, Kaymakli Barrier,
Burden the Mind. Write-up: `docs/block-taxes-design.md`.

The persistent side of the block-restriction family: cards that sit on a
minion and change what blocking costs or whether it is possible.

**Half the wave was already built.** Aching Beauty is `blockedPoolToll`
(written for Terrifying Visage, which prints the same sentence) and
Artistically Inept is `cannotBeBlockedBy.clans` (written for Cloak of the
Abalone). Two cards, zero new machinery, found by looking before designing
— **a NON-deferral is also a claim about the code**, and the cheap half of
a wave is usually a field that exists under another card's name. Their
tests still earn their place on the negative space: Aching Beauty charges
nothing when the bleed goes UNBLOCKED, which is what separates it from the
block tax.

The two new statics each went in beside an existing sibling rather than
somewhere new: `cannotBlockUndirected` is the third member of the
cannot-block family (unconditional, by actor kind, by what the action is
aimed at) and `directedActionBloodTax` sits next to the torpor tax and
copies its guards. **Burden the Mind's surcharge is one private helper both
unlock-to-react ops call** — the `onAnyUnlock` lesson applied before it bit,
rather than after.

**What the tests found, about tests:** an option id is
`play:<Name>:<mode>:<actor>:<target>:<cardId>`, so a substring probe for
`:M:` answers about the ACTOR segment as readily as the target. The first
draft of the Kaymakli test "failed" against correct code; it now asserts
the whole option list. Same family as the guard-clause lesson: a probe that
can match the wrong thing is a test that can lie in both directions.

### Wave 64 — the uncontrolled region (4 cards), 2026-09-18

Library **722 → 726**. Gather, Heartblood of the Clan, Social Ladder, Tomb
of Rameses III. Write-up: `docs/uncontrolled-graduation-design.md`.

Wave 63 made the influence phase's currency a thing cards touch; this wave
touches the REGION it feeds. Nothing had ever moved a vampire OUT of the
uncontrolled region except the phase's own `inf:out`, so the move is now
one helper — the pool tax and the counters-become-blood cap are rules of
the MOVE, not of the phase. Two new hooks:
`onTransferToUncontrolled` (per transfer) and `onInfluencePhaseEnd` (the
fifth phase hook, and the second that fires as a phase closes).

**What it found: the granted-action recogniser was a regex spelling the
verbs.** `vulnerableTo` writes an option id
`act:<Name>:<cardId>:<verb>:<actor>`, and the merged granted-action
provider decides who owns a chosen id with
`/:(burn|steal|shuffle|strip|raid|vote):/` — three thousand lines away.
Heartblood of the Clan's friendly outcome writes `feed`, so its action
**enumerated perfectly and threw the moment it was used**. The verb now
comes from one function and the recogniser's list is derived from it.
**A VOCABULARY KEPT IN A REGEX IS A LIST NOBODY GREPS**, verbatim, and the
second half-right bug in three waves.

**And, in this wave's own code: `ops.emit` applies immediately.** Social
Ladder moves all of a vampire's blood to an uncontrolled vampire with two
events, and the first draft read `bearer.blood` for both — so the
destination got 0. **An amount that appears twice is read once, into a
local.** The test caught it only because it asserted the DESTINATION's
counters rather than just that the bearer was gone.

### Wave 63 — transfers as a currency (4 cards), 2026-09-17

Library **718 → 722**. Ennoia's Theater, King's Rising, Whispers of the
Nictuku, Inconnu Tutelage. Write-up:
`docs/transfer-currency-design.md`.

The influence phase's counter, which until now only ever went DOWN and only
for its own controller. Four relationships to it: gained for a lock,
banned for the seat that played the card, and spent — by ANY Methuselah,
out of their own pocket — to burn a card or to find one.

**What it found: a master that pays out AND stays on the table could not
exist.** `compileMasterCard`'s resolve put the card in play and returned
before the effects loop, so a one-shot clause written beside a `permanent`
block was silently dropped: King's Rising gained no pool at all. The pool
payouts now run first, which is also the order the card's own condition
needs ("if you have 5 **or fewer** pool" is a question about the pool
before its own gain). Same shape as wave 62's `onEnterPlay` finding — an
early `return` on a path that looked complete.

**And a ban is narrower than it reads.** "You cannot use transfers to move
counters to or from your uncontrolled minions" bars two of the four things
the phase offers: the crypt draw spends transfers but moves no counter onto
a minion, and influencing a full vampire out is free (p. 36). Both legal
cases are pinned, because "no transfers at all" passes a test that only
checks the two it does bar.

**Recorded reading, for the owner:** Whispers of the Nictuku says every
Nosferatu "burns 1 additional blood to unlock". A vampire with no blood is
treated as unable to pay and **does not unlock** (p. 17's "does not unlock
as normal" family, and the `spendUnlockSink` precedent). The alternative —
skip the cost, unlock free — would make the card do nothing to a starving
Nosferatu. One line to change if the owner reads it the other way.

### Wave 62 — the stores you play out of (2 cards), 2026-09-17

Library **716 → 718**. Gift of Proteus, Storage Annex. Write-up:
`docs/store-plays-design.md`.

Two cards, not three to six, because **the family is mostly inert in a
V5-only pool**: of the eight legacy cards that print a face-down store,
Mokolé Blood filters on Serpentis (no card and no vampire in the pool has
it), Blessing of the Beast on Ahrimane, Père Lachaise on a burnt vampire
in the ash heap (deliberately unmodelled), and Research's "research area"
is read by nothing. Two more (Light Intensifying Goggles, Inceptor) are
real cards that need mechanics of their own and are named in the write-up
for a later wave.

**What it found: `onEnterPlay` has never fired for a card that puts
ITSELF in play on a successful action.** `putsInPlayOnSuccess` and
`attachOnSuccess` both emit `PermanentEnteredPlay` by hand and return, so
neither goes through `notifyEnterPlay` — which is documented as firing
"from both entry paths". Every Fee Stake, every Praxis Seizure, Heart of
the City, Preternatural Strength and Tier of Souls arrived without their
own arrival hook; it cost nothing only because none of them had an
arrival clause to run. Third instance of this exact omission (the ally
path had it, the token-vampire path is right), and the tell is the same
every time: **the path emits the entry event itself instead of going
through the shared helper.**

**And "as if from your hand" was two routes, one of them half right.**
The store's own `ability:<store>:…:play:` route offered stored cards only
in `turn.minion` and could only bring a PERMANENT into play. The Erciyes
Fragments takes any library card out of its prey's ash heap, so a stored
combat card was unplayable — the card was partial and no test could have
seen it. Fleshforge Chamber's ghoul, meanwhile, arrived with no employ
ACTION at all, because the helper it borrowed reasons — correctly, about
the Piper family it was written for — that "there is no action to block in
this family". Now there is one route: the ordinary hand-play enumerator,
with the pile swapped. **A new call beside an existing one should copy its
GUARDS before its shape.**

Also: the only thing the pile changes is the REPLACEMENT DRAW, and the
guard goes around the whole delayed-replacement chain rather than into
each branch — every branch there answers "when is it replaced", and the
answer for a card that was never in hand is "never".

### Wave 61 — table-wide pool swings (4 cards), 2026-09-17

Library **712 → 716**. Treaty of Tyre Enforced, Political Stranglehold,
Can't Take it with You, Mark of the Damned. Write-up:
`docs/table-pool-swings-design.md`.

Four referendums that bill or pay EVERY Methuselah at once, counted from
something they control. `refPerMinion` already carried two of them behind
a filter; the other two count things that are not minions, which is the
new sibling primitive `refPerSeatCards`.

**What it found: `if (hits.length === 0) continue;`.** `refPerMinion`
skipped any seat whose tally was zero — correct for every card it had ever
carried, and wrong the moment one prints a FLAT term. Treaty of Tyre
Enforced is "each Methuselah burns **X+1** pool, where X is the number of
Assamites he or she controls", and the whole point of the card is the
Methuselah with none paying 1 anyway. The guard would have billed only the
seats that deserved it, and read as sensible behaviour in a log. **An
early return meaning "nothing to do" stops being true the day the effect
gains a term that does not depend on the count** — the tell is a constant
in the card's sentence.

**And the tally reads ENTRIES, not `seat.permanents`.** "Each equipment,
location or retainer card he or she controls": equipment and retainers
live on MINIONS and only locations sit in the seat's own area, so a count
off `seat.permanents` returns a smaller number that looks correct. The
`allEntries` lesson in a tally rather than a hook.

Also: `oncePerGameByName` ("only one can be played or called in a game")
is a QUERY over the event log rather than a latch — nothing to reset,
nothing to serialize, and no gap between "played" and "called". And the
clan trap for the second wave running: the card prints "Assamite", the
registry says Banu Haqim.

### Wave 60 — the clan Justicars (6 cards), 2026-09-17

Library **706 → 712**. Banu Haqim, Brujah, Lasombra, Nosferatu, Tremere
and Ventrue Justicar. Write-up: `docs/justicars-design.md`.

The Praxis Seizure treatment on a family that already had its helper:
`titleGrant()` has carried the whole shape since wave 13 and two Justicars
were using it, so the wave is a table that builds **both** the specs and
the handlers — the list that cannot drift from its sibling.

**What it found: the two Justicars already in the pool were shipped
without `unique`.** "The UNIQUE Camarilla title of Malkavian Justicar" is
a claim on the CARD as well as the title, and the card-control contest
(p. 17) gates on `registry[name].isUnique`. This is **wave 13's Praxis
Seizure lesson verbatim, in the card family immediately next to it** — the
fix went into `praxisSeizure()` and the Justicars beside it went without.
The third time a fix has landed in one place while its sibling went
unvisited, and the first time in a card FACTORY rather than an option
enumerator.

What hid it: the TITLE contest was already right. `titleContestKey` keys
`justicar` on the vampire's clan and always has, so two Brujah Justicars
would contest their titles while their cards did not. **Half-right is the
worst state for this kind of bug**, because the obvious test passes.

**And one card held back as inert:** Gangrel Justicar prints "choose a
ready CAMARILLA Gangrel" and every Gangrel in the V5 crypt is Anarch — 14
of 14. Built, it would pass every test and never do anything (§0, the
Tradition Upheld shape). It costs nothing the day a Camarilla Gangrel
group opens.

The Justicars also had **no scenario test at all** before this wave; the
two in the pool were covered only by being in the fuzz decks.

### Wave 59 — feeding from the blood bank (4 cards), 2026-09-17

Library **702 → 706**. Blood Feast, Patshiv, Esbat, Khabar: Loyalty.
Write-up: `docs/blood-bank-actions-design.md`.

Four actions whose whole effect is blood arriving from the BANK, differing
only in who gets fed. Two new primitives (`bankBloodSweep`,
`bankBloodSplit`) over **one shared filter helper**, because the sweep and
the split ask the same question and differ only in whether anybody chooses
the answer.

**What it found: an option offered to a minion that cannot satisfy the
card's own condition.** Esbat feeds "unlocked Sabbat vampires", and
options are enumerated BEFORE the actor locks at announcement (p. 25) — so
the acting vampire was offered as a recipient of its own card, and would
have been locked and unqualified by the time the blood moved. The engine
already knew this: `actionStun`'s enumerator carries the reasoning in
full, written down as a fact about stunning rather than as a fact about
**any filter that says "unlocked"**. The sweep half was never wrong,
because it re-derives at resolution. **A filter reading a state the
ANNOUNCEMENT changes must be evaluated twice, and the two evaluations do
not agree.**

The split's apply now re-derives its recipients at resolution too, instead
of trusting ids chosen at announcement.

**And the clan trap, live.** Khabar: Loyalty prints "a younger
**Assamite**"; the registry says **Banu Haqim**. Spelled from the card
text it compiles, typechecks, matches nothing and offers the card to
nobody. Both icon-bearing cards in the wave also took `requiresClan`
(p. 10).

`ownOnly` is the field that exists to be left OFF: Blood Feast says "you
control", Patshiv and Esbat name no controller and feed the whole table.
A "yours" default would have passed every single-seat test, so the tests
seat a Ravnos and a Sabbat vampire at another Methuselah's table.

### Wave 58 — the Powerbases that bank blood (5 cards), 2026-09-16

Library **697 → 702**. Powerbase: Barranquilla, Chicago, Mexico City, New
York and Washington, D.C. Write-up:
`docs/blood-banking-locations-design.md`.

Five unique locations that are one shape said five ways: blood sits on the
card, the controller draws it down, and a minion of another Methuselah can
take the whole pile as a Ⓓ action. One new spec block
(`permanent.bloodStore`) pays for all five; the dials that differ — which
window, how much, who may raid, whether an empty card burns — are what
makes the negative-space assertions worth writing.

**What it found: a FOURTH list of the same verbs, written as a regex.**
Adding a `vulnerableTo` outcome means teaching three sites in
`vulnerableGrant` that sit together and read as a set — the option-id verb
segment, the `grantedEffect.key`, and `resolveGrantedAction`. It also
means teaching a fourth, three thousand lines away:
`owns: (id) => /:(burn|steal|shuffle|strip|vote):/.test(id)`, the
dispatch predicate on the composed granted-action handler. Miss it and the
card compiles, typechecks, enumerates its option, and is offered to
exactly the right minions with exactly the right stealth — then **throws
when anyone takes it**. "One question asked in two places will drift",
with the second place spelled as a regex, which is why grepping the
outcome names does not find it.

**And one rule where two knobs were asking to be built.** "Burn this card
if it has no blood" (Mexico City, Barranquilla) and "burn this card when
the last blood counter on it is REMOVED" (New York) read like two rules,
and the difference matters: New York enters play EMPTY by design. One rule
covers both — the check runs after every change and never at put-in-play —
so there is no second field to set the wrong way round.

Also new: `stealthFor[].titled`, and the master put-in-play path finally
passing the `counters` argument `putPermanentInPlay` has always taken.
`start.capacityOfReady` takes the largest eligible vampire rather than
raising a choice frame, and the spec comment records **why that is correct
rather than convenient** (this card's counter-play burns it instead of
taking the blood, so more counters is never worse) — because the next card
of the shape may not have that property.

### Wave 57 — the Edge as a currency (4 cards), 2026-09-16

Library **693 → 697**. Esteem, Leverage, Instability, Regaining the Upper
Hand. Write-up: `docs/the-edge-design.md`.

`state.edge` has been in the kernel since the beginning and **nothing in
the pool touched it** except the turn's optional 1 pool and Kalinda's
`unlockForEdge`. These four are the first cards whose subject it is, and
they take four different positions on it across four card types: one
gains it, one spends it, one is gated on where it sits, one moves it by
vote.

**No engine defect** — the third wave running. What the cards found was
the shape of two things:

**An action reaches a seat TWO WAYS.** "Directed at the Methuselah with
the Edge" has to read `af.target` (a bleed names the seat) *and* the
controller of `af.targetMinion` (a rush names one of its minions). A card
reading only the first would have been offered on bleeds and silently
never on rushes — the `meetsRequirements` family in a new place.

**And a test whose positive case was impossible.** Esteem's obvious
scenario is a bleed, and on a bleed it can almost never fire: p. 21 gives
the Edge to a bleeder of 1+, so by the after-resolution window the target
no longer holds it. The first draft asserted three absences and would have
passed with the card unimplemented. **When every case in a test is a
negative, the test is telling you about the fixture, not the card.**

Also: `takeEdge` / `burnEdge` ops, `ActionFrame.edgeBurnedInsteadOfTaken`
(Leverage's rider is a REDIRECTION, not a suppression — the token still
moves, to the middle of the table), `spec.requiresEdge`,
`spec.oncePerTurnByName` with `TurnFrame.oncePerTurnCards` (the printed
line scopes it to the TURN, not the seat), and `refGiveEdge` riding the
`seats` term `refChooseSeatsBurn` already built.

### Wave 56 — the cancel half of the basic combat cards (3 cards), 2026-09-16

Library **690 → 693**. Backstep, Disengage, Groundfighting. Write-up:
`docs/cancel-in-combat-design.md`.

The "do not replace until after combat" cards wave 20 deferred by name,
each of which adds a second clause to a plain maneuver or press — and for
two of them that clause is a CANCEL.

**It found nothing broken**, the second such wave in a row, and the first
time in this run that a DEFERRAL turned out to be accurate: wave 20 named
the blocker (a second clause per card) and named the shared piece already
built (`delayedReplace: "afterCombat"`), and both claims held sixteen
waves later. What made it survive is that it named a **mechanism** rather
than a feeling.

**One near-miss, caught by a ruling rather than by the code.**
"Restricts this anarch's choice of strikes" is stamped centrally onto the
play frame as `restrictsStrikeChoice`, joining `isStrike` and `keywords`.
As a BOOLEAN it reads correctly, compiles and typechecks — and is wrong
for an unarmed anarch, because *"can cancel cards preventing the use of
equipment IF THE TARGET HAS A WEAPON"* [LSJ 20050221]. It is a named value
(`"strikes" | "equipment"`), since the two bars are cancellable under
different conditions.

Also: `cancelCombatCard` gains `bloodCost` (a gate on the OPTION — *"the
card cannot be played if the minion cannot afford to burn the blood"*
[ANK 20210226]), `keywords`, `restrictsStrikeChoice` and `costIsStillPaid`
— the refund being the CARD's printed clause, not the cancel's, so
Disengage refunds and Groundfighting does not. New
`pressToStrikerIfDamaged` with `cf.pressIfDamaged`: the only credit in the
pool handed to the OPPONENT.

### Wave 55 — armed mid-combat (3 cards), 2026-09-16

Library **687 → 690**. Concealed Weapon, Zip Gun, Molotov Cocktail.
Write-up: `docs/armed-mid-combat-design.md`.

Three combat cards that each end with a weapon on the table that was not
there a moment ago — one pulled out of your HAND, and two where the card
itself becomes the weapon (one that stays, one that does not).

**It found a weapon's abilities welded to the EQUIPMENT card type.**
`spec.weapon` — the strike, the maneuver, the sniper's long range, the
keyword cancel, the unlock-on-kill rider — was compiled inside
`compileEquipment`, and nothing about it is particular to equipment: what
a weapon does is a question about the ENTRY IN PLAY. Weighted Walking
Stick's own doc comment had been recording the symptom since wave 8 —
*"the weapon strike … which no other card shape provides"* — which is a
description of where a function happened to sit, written down as though it
were a fact about the game. It is `addWeaponAbilities(spec, handler)` now,
called by both compilers, composing rather than assigning.

Also: `weapon.selfDamageOnStrike` (Zip Gun's bearer damage, latched AFTER
`resolves()` and not off `cf.gunUses`, which counts at declaration
[LSJ 20100310]), `weapon.burnAtEndOfCombat`, `weapon.notUsableAttachRound`
with a new `PermanentInPlay.attachedRound` (the CARD's age, which nothing
could answer — `cf.round` and `notFirstRound` both ask about the COMBAT),
`strikeAttachSelfWeapon`, a `"noAmmo"` tag read by wave 53's
`ammoTargetGun`, and `CardHandler.weaponProfile` for the three printed
limits Concealed Weapon reads off a card still in a hand.

### Wave 54 — the ash heap as a resource (4 cards), 2026-09-15

Library **683 → 687**. Redeem the Lost Soul, Waste Management Operation,
Maabara, The Erciyes Fragments. Write-up:
`docs/ash-heap-resource-design.md`.

The ash heap has existed since 2026-09-01 and every card that touched it
PUT things there. These four take things out, or spend what is in it —
including the first card that reaches into a PREY's heap.

**It found a zone that recorded only what its current readers needed.**
An ash-heap entry was `{id, name, crypt?}` — right for every card that
had ever read it, since the only questions were "how many" and "is it a
library card". Redeem the Lost Soul is the first card to ask a **burnt
vampire a question about itself** ("half of the capacity of that
vampire"), and the answer was not there. The registry lookup that looks
like the fix is wrong twice: a TOKEN vampire has no registry entry, and
capacity is DERIVED, so a vampire carrying a capacity master was bigger
than its printed card. The entry now records `capacity` as it burns.

Also: `storeCard` gains `from: "ashHeap"` with a `fromSeat` (the
Fragments reach into the prey's heap — the first stored card whose source
pile is not the holder's own), `store.addFromAshHeap`,
`store.toLibraryInMasterPhase`, and `permanent.ashToLibrary` for the one
card with no store in between.

### Wave 53 — before-range attachments (3 cards), 2026-09-15

Library **680 → 683**. Focus the Blood, Nosferatu Putrescence, Magazine.
Write-up: `docs/before-range-attachments-design.md`.

Three combat cards played before range that do nothing on resolution and
LAND somewhere to be cashed in later — on the vampire with its own blood
on it, on either combatant whoever controls them, and on a GUN holding an
ammo card.

**It found the four ammo rules were not in one place after all.** Their
enumerator's own comment said *"ONE PLACE FOR THE FOUR RULES EVERY AMMO
CARD PRINTS"* — true only while every caller came from a HAND, because
they were steps in a loop over hand cards rather than a question anyone
could ask. Magazine reaches that window holding an ammo card that was
never in a hand. They are now `ammoTargetGun(cf, side, minion,
minGunUses)` and both callers ask it; Glaser's load-time gate moved onto
`AmmoLoad`, since a gate both paths must see belongs on the load.

**And that `usable` exists on the spec AND on the mode**, with the
outside-combat gate reading the MODE's. Nosferatu Putrescence with it at
spec level compiled, typechecked and was offered to nobody — the "offers
the card to nobody, silently" failure, from a field that was real and in
the wrong real place.

### Wave 52 — referendums that become a table rule (3 cards), 2026-09-14

Library **677 → 680**. Beyond Reproach, Camarilla Threat, Masquerade
Enforcement. Write-up: `docs/table-referendums-design.md`.

Three political actions whose success leaves a card in play that changes
a rule for the whole table until somebody calls another referendum to
burn it. The shell (`refPutInPlay` + `vulnerableTo via politicalAction`)
already existed, so each card is one rule: an aura that bars primogen
from political actions and docks their vote, a pool tax on the discard
phase action, and the influence phase's first price.

**It found a test that passed by doing nothing.** The Masquerade
Enforcement test read `uncontrolled[0]` and bailed out if it found
nothing — and `threeSeatGame`'s uncontrolled region is EMPTY, so it was
green from the first run without asserting anything. **A guard clause in
a test is a silent skip.**

**And that `auraBlocksHunt` had drifted from `auraBonus` by two
filters** — it read only the singular `p.aura`, ignoring the additive
`auras` list, and knew nothing of `titledOnly`. Found by writing its
sibling, which is now the same helper with a key argument rather than a
copy beside it. The political bar also had to go into all THREE political
enumerators, the `meetsRequirements` failure for the fifth time.

### Wave 51 — Fee Stake (6 cards), 2026-09-14

Library **671 → 677**. Fee Stake: Boston, Corte, Los Angeles, New York,
Perth, Seattle. Write-up: `docs/fee-stake-design.md`.

The Anarch title, and the first title in the pool taken by an ORDINARY
ACTION rather than won by a referendum. One factory, the Praxis
Seizure treatment.

**It found the two put-a-card-in-play compilers had drifted**: the master
path emitted `TitleGranted` (with the city) and tagged the entry
`"title"`; the action path (`attachOnSuccess`) did neither, because no
action card in the pool had ever granted a title. Same family shape as
`onMasterPhase` and `PermanentShuffledIntoLibrary` — two paths that mean
the same thing, written at different times, that do not agree.

**And that a condition can be unanswerable in the layer you put it in.**
"+1 vote during referendums THEY CALL" looks like a `ConditionalStatic`
and would have compiled as one and silently never fired: the vote count
asks the conditional layer with no action and no referendum in hand. A
static that reads the FRAME belongs where the frame is. It is
`PermanentStatics.votesWhenCalling`, read against `rf.callingMinion`.

Also new: `voteModifiers` gains `titledOnly` / `notSect`, seeded through
`referendumSetup`, for "during that referendum, non-Anarch titles are
worth -1 vote" — a vote rider scoped to one referendum.

### Wave 50 — the Gehenna unlock-phase trio (3 cards), 2026-09-14

Library **668 → 671**. The New Inquisition, Becoming of Ennoia, Recalled
to the Founder. Write-up: `docs/gehenna-unlock-design.md`.

Three events that fire in every Methuselah's UNLOCK phase and each ask
the phase's own Methuselah a question — a shape wave 32's three did not
have. Two new `eachMethuselah` kinds (`damageReadyVampire` with
`whose`/`optional`, `burnSameClanVampire`), plus `gehennaGateOthersOnly`
("other Gehenna cards controlled by OTHER Methuselahs") and
`vulnerableTo.who.titled`.

**The "requires N other Gehenna events" gate has never been reachable by
random play** — a tally over 120 seeds found Conquest of Humanity, which
has carried it since wave 32, offered zero times. These three are proven
by scenario tests in both spaces instead.

**Two engine defects, both found by widening the fuzz to 120 seeds**, both
unrelated to the cards:

- **`preventDamage` threw when its own minion had burned itself paying
  for the card.** A 1-life ally playing a 1-blood prevention pays with
  the life that IS its blood (p. 11) — the "chosen in one window,
  resolved in another" lesson reaching the prevention path. Now a no-op.
- **`cancelPendingCard` addressed `this.top()`**, and paying for a cancel
  by discarding pushes a replacement draw that can push a frame — so the
  cancel hit a choice frame. The frame is captured before the payment
  now. An assumption a function states in its own comment is still an
  assumption.

### Wave 49 — the mummies, closed (3 cards), 2026-09-14

Library **665 → 668**. Akhenaten, Kherebutu, Tutu the Doubly Evil One —
**all six mummies are now in**. Write-up: `docs/mummies-design.md` §§4–5.

New `grantedAction` arm **`burnSelfAndBurnMinion`** (two of the three
cards): its own arm rather than a priced `burnPermanent`, because "burn
himself AND a Tremere" is one sentence with two burns — the actor goes
whether or not the target is still there. Plus
`allDamageAggravatedVsClan` (Akhenaten prints "any damage", which
`handStrikesAggravated` is the wrong half of), `unlockAtMinionPhase` and
`stealEquipment.fromTorporOnly`.

**Tutu's dodge needed nothing built**: `grantsStrikePerCombat` (Treasured
Samadji) already worked on a self-attached ally entry. The "it already
exists is a claim to CHECK" rule paying off in the cheap direction for
once.

### Wave 48 — the mummies (3 cards), 2026-09-14

Library **662 → 665**. Qetu the Evil Doer, Saatet-ta, Nephren-Ka. Write-up:
`docs/mummies-design.md`.

The family primitive — "if burned, shuffle into the owner's library" —
landed in wave 47 with Amam, so each card here cost one knob:
`endPressPerCombat` (a press credit that can ONLY end combat, the mirror
of Righteous Blade's continue-only pool), `lockGrant.grants` (one lock,
three answers — `useAbility` needed no change, it already dispatched on
`params.grant`), and `preventNonAggOnly`.

**The mirror needed a guard the original did not.** `press:continue` was
enumerated whenever any credit existed — true and correct for a
continue-only pool, true and WRONG for an end-only one, which has no
press to cancel yet. It now tests the pools that can actually buy it.

Three mummies remain (Akhenaten, Kherebutu, Tutu), each needing a
self-burning kill grant or a minion-phase self-unlock.

### Wave 47 — the deferrals, built (3 cards), 2026-09-14

Library **659 → 662**. Young Bloods, Gregory Winter, Amam the Devourer —
the three cards wave 46 deferred. Write-up:
`docs/plain-allies-design.md` §5.

Four mechanics: **several granted actions per card** (the compiler's
granted-action block is now a loop, and every option/use/resolution
carries the grant's INDEX so one grant's resolver cannot answer for
another); `ally.burnBounty` (the burner DERIVED from the live combat or
action frame); `ally.shuffleIntoLibraryOnBurn`;
`ally.opposingBurnedGainLife`; and `statics.unlockBurnLife`.

**`PermanentShuffledIntoLibrary` searched `seat.permanents` alone**, so
shuffling an ALLY home would have left its self-attached entry in play
while putting a copy of the card in the library. The `onMasterPhase`
family bug in an *apply* this time, not a hook.

### Wave 46 — plain allies II (3 cards), 2026-09-14

Library **656 → 659**. Thadius Zho, ECTU Operative, Rom Gypsy. Write-up:
`docs/plain-allies-design.md` §4.

Two new `grantedAction` arms — `burnBlood` (a Ⓓ action that burns blood
from another Methuselah's ready vampire; `steal` for the shape that keeps
it) and `burnTorporVampire` (burns a vampire in torpor; `gainLife` for the
feeders) — both reading their target at resolution with `findMinion`, so
a rescue or a burn in the action's own windows leaves nothing to do
rather than a throw.

**`permanent.lockGrant` was compiled only inside `compileMasterCard`**, so
Rom Gypsy's "Lock to give a Ravnos you control +1 stealth" — the Channel
10 sentence on an ally — compiled to nothing and was offered to nobody,
silently. The `delayedReplace` shape from wave 33 (a field wired in some
compilers and not another). Extracted to `addLockGrant(spec, handler)`,
called by the master compiler and by the shared tail for everything else.

### Wave 45 — plain allies, and the clan icon (5 cards), 2026-09-14

Library **651 → 656**. The Slashers, Outcast Mage, Rafastio Ghoul,
Procurer, Muddled Vampire Hunter. Full write-up:
`docs/plain-allies-design.md`.

**The clan icon on a minion card is a REQUIREMENT (p. 10), and 57
supported cards had none.** Dog Pack, Political Ally, War Ghoul, Zombie,
the Vozhds, Psychophagia, Night Terrors, Kali's Fang … were playable by
any minion. `requiresClan` now names the icon on all 86 icon-bearing
minion-type cards; 68 tests were fixtures with no clan and are fixed;
three negative-space fixtures that had been leaning on an icon card were
swapped for one that prints none. **Fourteen of the 57 print a clan no V5
vampire has and are now whole-but-inert until §7** — kept in the pool
pending the owner's word (§0 of the design doc lists them).

Two enumerator narrowings: `grantedAction.vampiresOnly` (Procurer:
"vampire", where Seraphina says "minion") and `rush.othersOnly` (the
Hunter: "another Methuselah", where War Ghoul reaches its own).

### Wave 44 — one each round (3 cards), 2026-09-13

Library **648 → 651**. Death Seeker, Leathery Hide, High Ground. Full
write-up: `docs/one-each-round-design.md`.

Three combat cards printing "a vampire can play only one X each round",
picked to close a RECORDED DEVIATION.

#### What the wave found

**The deviation's fix had been sitting in the same function since wave
29.** `spec.combatLimit` was enforced per combat FRAME — the gate read
`playedThisRound`/`playedThisCombat`, which hold NAMES only — so one
combatant playing a Leathery Hide barred the other from playing theirs.
`cf.playedHistory` has recorded `{name, minion, round}` since Haymaker
needed it, sits beside those lists, and the gate never looked at it. Four
lines. *"One question asked in two places will drift"* in its purest
form; the corollary recorded is **when you add a richer record, re-point
the readers of the poorer one**.

Still per frame, and now the only remainder of that deviation: the
per-MODE limit (`modeCombatLimit`, Terror Frenzy), because
`playedHistory` does not record modes.

Second, smaller: High Ground's flight test cannot be `minionHasTag`,
which reads the SELF-attached entry and so answers "what does this minion
PRINT". No vampire in the pool prints flight, so the printed-only
question would have made the clause permanently dead — whole by the
letter of §0 and inert in fact.

Also new: `cancelCombatCard` (`cancelStrikeCard` one condition wider) and
`maneuver.onlyToLong` (the mirror of `onlyToClose`). Death Seeker's six
rulings all turned out to describe behaviour the engine already had.

### Wave 43 — retainer upkeep (3 cards), 2026-09-13

Library **645 → 648**. Faithful Servant, Fortune Teller, Robert Carter.
Full write-up: `docs/retainer-upkeep-design.md`.

Three retainers whose whole text is a PHASE — the first wave outside
Equipment since 38, and picked by the window they fire in.

#### What the wave found

**The phase-hook family had a hole, and a sibling with the bug this
project has now fixed three times.**

`onMasterPhase`, `onInfluencePhase` and `onDiscardPhase` all fire as
their phase OPENS; `onMinionPhaseEnd` (wave 32) fires as one CLOSES.
There was **no opener for the minion phase** — `tf.phase = "minion"` was
a bare assignment — which is invisible until a card says "at the
beginning of his or her minion phase". New `onMinionPhase`, over
`allEntries()`.

And `onMasterPhase` was iterating `seat.permanents`, so it **did not
exist for attached cards** — every crypt ability and every retainer —
despite a doc comment saying "every card in play". Same bug as
`onAnyUnlock` (found by Fame) and `onBleedSuccess`. Corollary now
recorded: **when you add a hook to a family, re-read the siblings** —
they were written at different times and do not agree.

Fortune Teller is also the first card to reveal exactly ONE card of a
hand rather than all of it, and the first where WHICH card is a die roll;
the pick goes through `ops.randomIndex` so a replay sees the same card.

### Wave 42 — vehicles and havens (3 cards), 2026-09-13

Library **642 → 645**. Helicopter, Delivery Truck, Body Bag. Full
write-up: `docs/vehicles-and-havens-design.md`.

Three equipment cards ending "a minion may have only one \<class\>" —
the pool's first exclusivity CLASS shared across card NAMES, where
`exclusiveKey` had only ever held a card's own name (Living Manse). It
needed no code: the key is pushed onto the entry as a tag and the equip
enumerator already asks for it.

New: `PermanentStatics.locksOnEquip` (in `enterPermanent`, the shared
equip pipeline — *"directly put, not locked; equipped in any fashion,
locked"* [LSJ 20090415] [LSJ 20100119]), and two equipment abilities,
`lockToUnlockAfterSuccess` and `burnBloodToFailAction`. The store gained
`max` and `notTags` for Delivery Truck.

#### What the wave found

**One card that would have gone in wrong.** Body Bag prints *"only usable
by an anarch"*, which reads exactly like a play requirement — and is not:
*"can be equipped by a NON-ANARCH and would still count as a haven,
although the rest of his effect does not apply"* [LSJ 20030607]. The sect
gates the ABILITY, not the card. A `requiresSect` on the card would have
been invisible, because the card works correctly every time an anarch
wears it, which is every time anyone would play it. **"Only usable by" is
not "Requires".**

Otherwise nothing broken: the exclusivity key, the store and the equip
pipeline all did what the cards needed with two small parameters between
them. Three waves in, Equipment is mostly assembly.

### Wave 41 — burn the equipment (3 cards), 2026-09-13

Library **639 → 642**. Blood Tears of Kephran, Mummy's Tongue, Vial of
Elder Vitae. Full write-up: `docs/burn-the-equipment-design.md`.

Three equipment cards whose price is the CARD ITSELF — the
generalisation of the one-off `burnForIntercept` wave 40 added. Four new
arms on `equipmentAbilities`: prevent damage, gain blood, lock any
vampire in your master phase (+ `skipNextUnlock`), and +1 level of a
chosen Discipline until your next unlock phase. All burn the card FIRST.

Vial of Elder Vitae buys a trait that OUTLIVES the card paying for it, so
the boost sits on the minion as `disciplineBoostUntilUnlock` and is
cleared at one place — the controller's unlock sweep, beside
`skipNextUnlock`. An unlock phase is not a frame that ends four ways, so
the "derive, never store" lesson does not bite here.

#### What the wave found

**A missing vocabulary, and it was missing quietly.** "Any one
Discipline" is a rulebook phrase the way "every clan in the pool" is
(p. 49), and the engine had `CLANS` with a registry drift guard and
nothing equivalent for Disciplines. New `DISCIPLINES` (eleven codes), and
the guard asks the registry TWICE — a Discipline a vampire HAS and a
Discipline a library card REQUIRES are different sets that are equal
today, which is exactly when one assertion passes for the wrong reason.
The `clan-vocabulary` lesson in a new place.

Also observed: wave 40 added `burnForIntercept` as a one-off; three cards
later the same price has four payloads. `equipmentAbilities` is now a
small "burn-this-card-to-X" vocabulary, and the NEXT one that arrives
should be the refactor into `{ price, effect }` rather than a fifth
field.

### Wave 40 — discipline-granting equipment (3 cards), 2026-09-13

Library **636 → 639**. Changeling Skin Mask, Drum of Xipe Totec,
Veneficorum Artum Sanguis. Full write-up:
`docs/discipline-granting-equipment-design.md`.

Three equipment cards whose first sentence is *"the vampire with this
equipment has superior \<D\>"*. The engine had `disciplineBoost` ("+1
level of Celerity", the Discipline masters) and that is a different
thing: a boost is a STEP, so a vampire with none gets basic where these
cards say superior. New `PermanentStatics.disciplineGrant` carries the
LEVEL and applies in `disciplinesOf` as a floor, after boosts.

Second sentences: Changeling Skin Mask burns ITSELF for +2 intercept
(`interceptForBlood` with the card where the blood was, so no repeat and
no latch); the Drum's maneuver is the existing `maneuverPerCombat`;
Veneficorum is `rushGrant` with `scope: "any"` — the card offering its Ⓓ
action to every seat at the table.

#### What the wave found

A field that already existed, whose name and type FIT the new sentence
and which is wrong by exactly one level — the "empty for the wrong
reason" shape in a different costume. A card written with
`disciplineBoost` would have compiled and tested green against any
vampire that already printed the Discipline.

Second, from the Drum's ruling rather than its text: **equipment statics
that become combat credits are read once, when the combat is pushed**, so
`restrict.equipment` arriving at block resolution cannot revoke them
[RTR 20010710]. Pre-existing (Biothaumaturgic Experiment has had it since
it landed) and recorded as a known deviation beside the `.44 Magnum` one.

Also widened `rushGrant.who.clan` to a union — "Tremere **or Tremere
antitribu**", where the single string would have looked right and been
narrower than the card the day §7 opens that clan.

### Wave 39 — conditional weapons (3 cards), 2026-09-13

Library **633 → 636**. Deer Rifle, Blade of Bellona, RPG Launcher. Full
write-up: `docs/conditional-weapons-design.md`.

Three weapons whose whole text is a condition on WHEN they may be used —
the Equipment bucket's first wave since 23. Damage, range and the
once-per-combat latch already existed; what did not was a weapon with
more than one maneuver, a maneuver restricted in direction, or a strike
barred for a whole round.

`CombatFrame.usedWeaponManeuver` is ONE SLOT per side, holding the card
that maneuvered — it enforces "one weapon per side" and is what the .44
committed-strike rule reads. Rather than widen it into a count map (fewer
fields, but it would quietly change what `committedStrike` reads), the
count went beside it as `weaponManeuversUsed`, keyed by card INSTANCE for
the Chainsaw reason: two copies are two weapons [ANK 20230316].

"Only usable to get to close range" needed no new state: a maneuver flips
the range, so only a long round can reach close.

#### What the wave found

**Nothing broken** — the second wave running where the cards asked for
extensions rather than repairs, each landing one line from an existing
condition. **Writ of Acceptance is out of scope** ("is considered a
Camarilla vampire" is a sect change).

### Wave 38 — blood at the referendum (3 cards), 2026-09-13

Library **630 → 633**. Mob Rule, Rant!, Cheval de Bataille. Full
write-up: `docs/referendum-blood-design.md`.

Three polling-step modifiers that move BLOOD. The engine models voting as
SOURCES — a vampire spends its votes once and the source is then spent —
so there is nowhere to hold a bought vote: a purchase burns 1 blood and
casts immediately, which is exactly the ruling ("burn one blood at a time
and wait to see"), and is why it does not spend a vote source. The offer
lives on the referendum frame and is read by EVERY seat's enumeration:
Mob Rule hands the table a lever, and your prey can pull it harder.

§0: the pool holds 19 titled Sabbat vampires, so Cheval de Bataille is
not inert — worth checking, since "titled Sabbat" is two filters at once.

#### What the wave found

**Nothing broken — but a distinction the pool forced.** Cheval de
Bataille reads almost exactly like Alexander Silverson ("vampires burn
blood to vote against"), which the engine already has as a per-cast toll.
The ruling says otherwise: it "will cause the loss of blood to vampires
voting 'no' BEFORE it is played, as well as after" [RTR 19951110], so it
can only be a sweep at the TALLY. Building it as the toll would have
passed any test written from the card text and been wrong in every game
where it was played late — which is when it is played. **When a new card
looks like one already built, the ruling is where the difference lives,
and the difference is usually *when*, not *what*.**

**Emissary is deferred**: "any Camarilla vampire older than that anarch
can lock to cancel that anarch's votes and ballots" is a cross-seat
optional response to a vote already granted, and the referendum frame has
no such window.

### Wave 37 — the lock as currency (3 cards), 2026-09-13

Library **627 → 630**. Minor Irritation, Lost in Translation, Fillip.
Full write-up: `docs/lock-as-currency-design.md`.

Three reactions in which the lock is the price, the refund, or the thing
being worked around. Two needed almost nothing: Lost in Translation is
`redirectBleed` with `lockSelf` (and the existing enumerator already
excludes the acting seat, which is the card's "other than the acting
minion's controller"), and Fillip is a WAKE — `awake` is exactly "can
react and block without being unlocked" (p. 44). New:
`alsoByLockedMinion` ("USABLE by a locked vampire" allows both states,
where `byLockedMinion` means ONLY locked), `oncePerTurnPerVampire`, and
`noLockForBlocking`.

#### What the wave found

**An enumerator that returns an option without asking the card.** The
`afterBlockResolution` branch finds the mode, checks the blocker is locked
and can pay, and hands back the option — right while every card reaching
it was unconditional (Cats' Guidance, Forced Vigilance), wrong for the
first card with a condition, which was offered against anybody.

The near-miss is worth as much: the obvious fix — call `effectsLegal` here
too — broke Cats' Guidance at once, because those gates are written for
state A, where `unlockAndAttemptBlock` is legal and no combat has started.
**A shared helper is not automatically safe to call from a new window.**

**Coterie Tactics is deferred**: two vampires blocking as one with pooled
intercept, one then chosen as *the* blocker while the other is "still
considered to have blocked" [LSJ 20090509] — a second blocker in the
block-attempt frame, not a modifier on the first.

### Wave 36 — buying a block (3 cards), 2026-09-13

Library **624 → 627**. Legwork, Pack Tactics, Eluding the Arms of
Morpheus. Full write-up: `docs/buying-a-block-design.md`.

Three reactions that each pay a different price to get a block in, and the
first non-event wave since 30. Eluding needed NO engine work —
`unlockAndAttemptBlock` has existed since Sense the Savage Way, so the
card is four lines of data. New: `onlyIfNoIntercept` (a gate on a DERIVED
value of the reacting minion, so it cannot be a `UsabilityRule` — those
are asked once per card play, not once per candidate minion) and
`notWithThisAction`.

#### What the wave found

**A deferral note expired the moment its other half arrived.** Elder
Intervention has carried the comment *"Pack Tactics clause is moot: that
card is not in the V5 pool"* since the V5 build. Admitting Pack Tactics
made Elder Intervention PARTIAL — silently, in the same pass, with nothing
failing. `no-partial-cards.test.ts` asserts a card's own text is
implemented, and its own text was, right up to the moment the card it
names entered the pool. **A card whose text names another card by name is
a two-ended dependency**, and admitting either end has to check the other.
No other card in the pool names one this way (checked, not assumed).

### Wave 35 — events that keep a counter (3 cards), 2026-09-12

Library **621 → 624**. Dr. Marisa Fletcher CDC, FBI Special Affairs
Division, Fueled by Heart's Blood. Full write-up:
`docs/counter-clock-events-design.md`.

Three directions on one mechanism: a clock that rises to a threshold and
resets, one that rises until it burns its own card, and one that falls
from 10 — whose falling count makes the shield it grants WIDER as the
game goes on. New: `startsWithCounters` (applied in `notifyEnterPlay`,
before the card's own `onEnterPlay`), `burnCounterOnGehennaEvent` (on the
event-play site wave 33 built), and `CombatFrame.damageAfterCombat`,
drained at the engine's one `CombatEnded` site.

#### What the wave found

**Burning the acting minion from inside a successful block threw.**
`resolveBlockAttempt` pushes a combat the moment a block succeeds and
`pushCombat` reads both combatants with `getMinion`; Dr. Marisa Fletcher
removes the actor a few lines earlier, so the first time the card fired
the game died with `unknown minion`. The fix is the same shape as the
guard already sitting above it for a BLOCKER that has left play — written
as defence in depth for a case the engine could not then reach. It can
now.

**Wormwood is deferred**: its capacity cap needs `capacityOf` to read the
table, and that function takes only a minion. **Waiting Game** is out —
"becomes Camarilla" is a sect change (recorded out-of-scope).

25 events remain.

### Wave 34 — events that are one table-wide rule (3 cards), 2026-09-12

Library **618 → 621**. Port Authority, NRA PAC, Urban Jungle. Full
write-up: `docs/table-rule-events-design.md`.

The non-Gehenna events: one sentence each, no trigger and no requirement,
each changing a rule the whole table plays under. Three subsystems — the
replacement draw, the unlock sweep, the referendum tally — and each
already had the hook the card needed.

NRA PAC's two rulings pull opposite ways ("does not affect equips
performed before it arrived" [LSJ 20061218]; "regardless of whether it is
still in play" [LSJ 20080619]), which together say the card is read when
the equip SUCCEEDS and never again — so the flag lives on the minion.

#### What the wave found

**Nothing broken, and that is the finding** — the first wave in a long
run whose cards are simple rather than novel, which is evidence the
primitives have caught up with this bucket. The one engine change with
teeth is an ordering fix: "the cards are replaced BEFORE unlocking cards"
[ANK 20200129] and the deferred-draw drain ran at the END of the unlock
sweep. Nothing in the pool can tell the difference today; the ruling is
explicit, so it moved.

Two guards fired and both were right: the library audit refused three
cards named by no test or fuzz deck, and `render.test.ts` refused
**Government** and **Inconnu** as printed keywords the in-app rules never
explain.

28 events remain. **Blood Cult Awareness Network is inert by §0** — it
requires a ready imbued.

### Wave 33 — Gehenna taxes (3 cards), 2026-09-12

Library **615 → 618**. Torpid Blood, The Slow Withering, The Rising. Full
write-up: `docs/gehenna-taxes-design.md`.

The other half of the Gehenna family: events whose text is a **rule the
whole table plays under**, and whose replacement draw waits on a
**condition** rather than a phase. `delayedReplaceUntil` +
`GameState.drawWhenCondition`, released from inside `emit` — before the
event is applied, because "until your PREY is ousted" must read the
seating ring as it was when the oust happened.

Two smaller additions: a play-cost filter on the **level** of the mode
being played (`requiresSuperior`, the sibling of `requires`), with a
per-minion exemption that a diablerie sets and any Gehenna event clears;
and a pool-gain bar that DROPS the `PoolGained` event at `emit` rather
than applying it as zero — the fuzz proves pool conservation by replaying
the log, so a logged gain that never landed would break the replay.

#### What the wave found

**Narrow Minds shipped broken in wave 31.** `delayedReplace` was wired in
the combat and modifier compilers and nowhere else; Narrow Minds is an
EVENT, compiled through the master compiler, so its "do not replace until
your next unlock phase" did nothing at all. A partial card in the pool
that `no-partial-cards.test.ts` could not see — that test asserts the SPEC
is complete, not that the compiler reads every field of it. Now wired once
in `compileSpec`, where every card type passes.

31 events remain.

### Wave 32 — Gehenna: the recurring event (3 cards), 2026-09-12

Library **612 → 615**. Dragonbound, Thirst, Conquest of Humanity. Full
write-up: `docs/gehenna-events-design.md`.

The family wave 31's card type exists for: **one card, in one Methuselah's
play area, firing in EVERY Methuselah's phase, for that Methuselah**. The
three hang off three different phases — discard, the END of the minion
phase (a new hook, `onMinionPhaseEnd`, and the only one of its four
siblings that fires as a phase closes, which is what lets Thirst ask "who
did not hunt during that minion phase"), and unlock.

"Gehenna" enters as a **printed keyword that counts itself**: Conquest of
Humanity gates on 2 or more OTHER Gehenna events in play (a PLAY-TIME
check only [PIB 20121031]), and Thirst's waterline is the number of
Gehenna events in play **including itself**. §0 accordingly required the
wave to put three on the table at once, which is why it is these three.

`delayedReplace` gained `whileInPlay` — "do not replace as long as this
card is in play" names no phase, no action and no combat, so it cannot be
a counter on a seat; `GameState.drawWhenLeavesPlay` keys the wait by CARD
and `burnPermanent` releases it.

#### What the wave found

**The in-app rules screen is part of the pool's vocabulary.**
`render.test.ts` asserts every printed sub-type and keyword in the
registry is explained in the rules text, and "Gehenna" was not. Worth
noting wave 31 passed that test without an **Event** entry at all, purely
because the word "event" appears in the log section's prose — the
detector is a substring match, so it can pass for the wrong reason.

**Waves 27–31's cards were never added to the fuzz decks.** Step 5 of the
wave ritual was missed five waves running; the deck list ends at wave 26.
Wave 32's three are in. Flagged rather than fixed: adding fifteen cards
reshuffles every seeded game at once.

34 events remain.

### Wave 31 — EVENTS, the card type (3 cards), 2026-09-12

Library **609 → 612**. The Bitter and Sweet Story, Hunger Moon, Narrow
Minds. Full write-up: `docs/events-design.md`.

The Event bucket was untouched — "expect this to need machinery, not just
cards" — so this is the card type plus the three simplest events on it.
p. 37: an event is put into play with a **discard phase action**, no more
than one per phase, and **each event only once each game**.

`cardType: "event"` compiles as a master card in a different window (an
event goes into play, is controlled by whoever played it, and its text is
a static or a hook — none of that differs). The once-per-game bar is
`GameState.eventsPlayed`, by NAME and recorded at play time, so it
outlives the card. **Hand cards had never been enumerated in the discard
phase at all**, because until now nothing in hand could be played there.

Two smaller additions: a hand-size static that every seat reads against
its OWN victory points (one card, whole-table effect), and a
`PlayCostMod` that matches on what a card DOES (`redirectsBleed`) rather
than on its name, type or printed tag.

#### What the wave found

**`central-queries` was right and my shortcut was wrong.** I first mapped
the event type to no cost types, reasoning that nothing in the pool
prices an event; the test that every library card names a printed type
caught it. The cost vocabulary is the PRINTED TYPE LINE, not the set of
types somebody has written a modifier for.

37 events remain, most of them Gehenna cards gated on how many other
Gehenna events are in play.

### Wave 30 — blocked, but no combat (3 cards), 2026-09-12

Library **606 → 609**. Clan Loyalty, Blood Brother Ambush, Ghoul Escort.
Full write-up: `docs/no-combat-design.md`.

Three cards that replace the SECOND consequence of a successful block
(p. 27): the blocker locks, and the minions enter combat. These leave the
first and cancel the second. **Ghoul Escort was deferred by wave 26** and
is built here, under the owner's standing rule that a missing mechanic is
not a reason to defer a batch.

`cancelCombat` drops the combat frame and emits **`CombatCancelled`** — a
new event, distinct from `CombatEnded` so that End of Round does not run
and no after-combat rider fires. Two outcomes: the action continues (Clan
Loyalty unlocks the blocker again, [ANK 20180321]) or stays blocked
(Ghoul Escort, Blood Brother Ambush). Also new: a block bar that outlives
its action (`TurnFrame.clanBlockBars`), and a card that BECOMES a minion
mid-combat — `allyEntry` is now shared rather than the ally compiler's
alone.

#### What the wave found

**There are two effect-apply switches, not one** — one for combat cards,
one for modifiers and reactions. The new case went into the wrong one, so
Clan Loyalty played, paid its blood, emitted `CardResolved` and did
nothing. An effect kind missing from a switch is a silent no-op in the
switch that never sees it.

**An unrestricted modifier is offered in the ordinary action window**, so
Clan Loyalty was playable during the block attempt, where cancelling a
combat means nothing. Caught by the negative-space test, which was
passing through a path that never reached its clan check.

### Wave 29 — the first-strike cards (3 cards), 2026-09-12

Library **603 → 606**. Quick Jab, Forearm Block, Haymaker — the three
wave 28 deferred, built on the first-strike kernel
(`docs/first-strike-design.md`). Full write-up:
`docs/first-strike-cards-design.md`.

New: a damage CEILING on a strike ("ignore the excess", capped at
infliction so only one point ever needs preventing [LSJ 20071117]); a
round-scoped prevention pool filtered to HAND strikes, zeroed by the
first one it meets because the card says "prevent", not "can prevent"
[ANK 20200318]; a next-round first-strike grant promoted at the round
boundary; a forced normal-round strike; and `cf.playedHistory`, the only
record of WHO played WHAT in WHICH round — which is what "not usable if
this minion played a Haymaker LAST round" needs.

#### What the wave found

**`strikeHandBonus` was not forwarding its new fields.** The spec, the
engine and the card all agreed; the compiler's case passed neither
`firstStrike` nor `capDamage` through, so Quick Jab struck for full
damage and the test looked like a broken cap rather than an unread one.

**`pendingSecondStrike` was cleared one line too early** — nulled before
the call that reads it, so the second striker's blow silently vanished.
The kernel's own tests could not see it: in all of them the second
striker dies or dodges.

**The range gates were checked inside `combat.chooseStrike` only**, so a
card played in any other combat window carried an inert range clause.
Hoisted above the window switch. Second time in two waves a range gate
turned out to be in the wrong scope.

### Wave 28 — what a strike is made of (4 cards), 2026-09-12

Library **599 → 603**. Channeling the Beast, Lucky Blow, Up Yours!,
Backflip. Full write-up: `docs/strike-sources-design.md`.

Four combat cards that declare a strike, picked so the differences are
the content. Channeling the Beast and Lucky Blow print the SAME strike
and differ only in cost and "do not replace until after combat" — each is
the other's control. Backflip is a dodge with a press. Both pairs are
data on existing machinery.

Up Yours! is not: it is **the first strike whose size is printed on
somebody else's card** ("X damage, where X is the pool cost of the chosen
weapon"). `strikeWeaponCost` enumerates one option per weapon on the
opposing minion, so the choice is fixed as the card is played, and the
cost is read at resolution through `ops.registry` — which exists for
exactly this. With no weapon to name, the card is not offered at all.

#### What the wave found

No engine defect; two mistakes of mine, both about WHERE a thing belongs.

**A rider is not a second effect.** Backflip's press was first written as
a `press` effect beside `strikeDodge` in the same mode — but a mode
resolves in ONE window, and those two kinds map to different ones, so one
of them never fired. `strikeDamage` already had the answer (riders live
inside the strike primitive); `strikeDodge` gained the same field.

**The range gates are MODE rules.** `onlyAtLongRange` / `onlyAtCloseRange`
are read from `mode.usable` and are silently ignored on the spec —
`rulesHold` lists them as "checked elsewhere" and falls through. Written
at spec level, Backflip was offered at close range. A gate that does
nothing looks exactly like a gate that passes.

### Wave 27 — a second minion helps the action (3 cards), 2026-09-12

Library **596 → 599**. Suppressing Fire, Zapaderin, Stealth Ritus. Full
write-up: `docs/second-minion-modifiers-design.md`.

Three action modifiers played on the acting side by a minion that is NOT
the actor: one lends an intercept penalty to the blocker, one taxes a
whole class of would-be blockers, one has a third minion pay the price.

Two real additions. `requiresAttachedTag` — "only usable by a minion WITH
A GUN", a `meetsRequirements` clause reading equipment tags rather than a
discipline or clan. And a **yardstick that is not the acting minion**:
`ActionInterceptModified` already carried a `youngerThan` id, but it was
hard-coded to `af.acting` and only resolved when the minion handed to the
filter WAS the actor. Zapaderin measures against the Ravnos who played it,
who by the card's first sentence is not the actor.

#### What the wave found

No engine defect; two mistakes of mine, both more instructive.

**I rebuilt a primitive that already existed.** `modifyBlockerIntercept`
has been in the pool since Forced Confessional, with a better gate than
the one I wrote. It compiled only because `EFFECT_TAGS` is a total
`Record` over the effect union — an exhaustive map is what turned a
silent duplicate into a compile error. "It already exists" is a claim to
CHECK, and so is its opposite.

**A fixture that shared a card instance id.** `threeSeatGame` deals Alice
a Conditioning with id `c1`, and the fixture pushed the wave's card with
the same id — so the engine resolved the wrong card and three working
cards looked like three broken ones. The event log said so plainly
(`BleedAmountModified` from a card that modifies no bleeds); it is the
first thing to read when an effect "does not happen".

Also relearned: a modifier resolves when the impulse cycle it was played
in COMPLETES, not when its as-played window closes.

### Wave 26 — retainers bought with a price (3 cards), 2026-09-12

Library **593 → 596**. Corpse Minion, Malajit Chandramouli, Omael Kuman.
Full write-up: `docs/retainer-prices-design.md`.

Wave 22 asked what a retainer does in a fight; this one asks what one
**costs**. Three different answers: the employer's blood (Corpse Minion,
+1 intercept), the retainer's own lock (Malajit, +1 stealth), and blood
again for something that is not a bonus at all (Omael Kuman, the range).

Corpse Minion is the pool's first **repeatable** in-window price — *"may
be used any number of times during a single action"* [TOM 19960109] — so
it carries no latch, which is what makes "burn X for +X" and "burn 1 for
+1, repeatedly" the same offer rather than an approximation.

Malajit's second clause, *"if that action is blocked, burn him"*, fires at
the block-success site beside `blockedToll` and `blockedPoolToll` — the
two statics that already meant "the actor pays for having been blocked" —
and only for a LOCKED card, since locking him is how he is spent.

#### What the wave found

No engine defect; one test defect worth more than an engine one. The
first draft built the retainer entry by hand with `statics: {}`, so
Malajit's burn-when-blocked clause **was not in the fixture at all** and
the test failed against a copy of the card that had never had it. That is
"empty for the wrong reason" in its test-side form: a fixture assembled by
hand is a second, silently drifting model of the card. The helper now
takes its statics from the compiled handler.

Also worth recording: with a bare blocker, +1 stealth simply WINS, so the
action is not blocked and the burn clause is never reached. The blocker
has to be given enough intercept to succeed anyway, or the test passes
without testing anything.

**Deferred: Ghoul Escort** — "burn this retainer and unlock instead of
entering combat" replaces the block's second consequence (p. 27) rather
than pricing a bonus, and wants a choice raised before `pushCombat`.

### Wave 25 — destroyer allies (3 cards), 2026-09-12

Library **590 → 593**. The Bruisers, Arcanum Investigator, Felix "Fix"
Hessian. Full write-up: `docs/destroyer-allies-design.md`.

Three allies that print stats and one clause: a Ⓓ action that **burns a
card in play**. The action existed (`actionOnPermanent`, from Conceal and
Arson) and the grant existed (`permanent.grantedAction`, from the crypt
waves) — but none of `grantedAction`'s six arms **destroyed** anything,
so the two had never met. `burnPermanent` is a seventh arm carrying
`what` (location or equipment) and `scope` (prey / predator-or-prey /
any other Methuselah), plus a `poolCost` field, because an ally's blood
IS its life (p. 11) and Felix's pool price is not interchangeable with
one.

Scope gates the OPTION, not the resolution: announcing locks the ally and
spends its action, so a target that was never legal must not be
announceable. Never your own cards either — Felix's text is as
unqualified as Arson's, and Arson has excluded the acting seat since it
was built.

#### What the wave found

No engine change at all — three cards, three scopes, one switch case and
one field, which is the `grantedAction` shape finally paying for itself
(the previous ally wave needed a mechanism per card).

One test lesson: a hand-written pass list pinned the wrong seat order,
because the impulse cycle after an announcement does not begin at the
acting seat. The test now walks whatever the engine asks and asserts
**which seats were offered a block** — which is what Ⓓ means, and is
immune to where the cycle starts.

### Wave 24 — reactions that read the acting minion (4 cards), 2026-09-12

Library **586 → 590**. Banner of Neutrality, Keep it Simple, Nest of
Eagles, Venetian Conference. Full write-up:
`docs/acting-minion-reactions-design.md`.

`CardSpec` had eight `requires*` fields and every one asks about the
vampire **playing** the card. These four ask about the minion being played
**against** — "only usable if a Camarilla or Sabbat vampire is bleeding
you", "not usable if the acting minion is an Assamite or wraith or has
flight" — and nothing could say it. `UsabilityRule` was the near-miss: it
already carries acting-side clauses, but it is a string union, so it can
say "the acting minion is an undead ally" and can never say "…is one of
these two sects". Hence `requiresActing`, a record checked in the one
place `spec.usable` is.

Two smaller firsts: a bleed modifier whose SIZE is read off the action
(Keep it Simple, −1 per point of the actor's stealth, a snapshot that
works because the bleed amount is a fold), and a `bonus.extra` that is
**negative** — Nest of Eagles' "by 3 **instead**" is base −1 plus extra
−2, which is the whole difference between "instead" and "as well".

#### What the wave found

No engine defect — the first wave in a while without one. It found a
**shape** instead: a card's conditions were expressible either as a
parameterless `UsabilityRule` or as a `requires*` about the player, and
the acting minion had no home in either.

**"Assamite" is the pool's BANU HAQIM.** The clan filter that matched
nothing is already in the CLAUDE.md lessons; here the failure would have
been backwards and silent, because Nest of Eagles' clause is a NEGATIVE
one — the wrong name would not make the card unplayable, it would make it
playable against precisely the minions it says it cannot answer.

**Venetian Conference costs 1 blood**, which its printed text does not
say; `supported.test.ts` caught the spec disagreeing with the registry.

### Wave 23 — one-shot weapons (4 cards), 2026-09-12

Library **582 → 586**. Grenade, White Phosphorus Grenade, Smoke Grenade,
Waxen Poetica. Full write-up: `docs/one-shot-weapons-design.md`.

Four weapons that print **"Burn after use"**, and the wave is about *when*
"use" happens. `usableOnce` is spent when a strike is CHOSEN — on
purpose, because a dodged strike was still a use of the weapon. These
four burn when the strike **resolves**, and the rulings insist on the
difference from both sides: *"does not burn nor inflict damage if combat
ends before it resolves"* [LSJ 19981006], and yet the Smoke Grenade,
whose own strike IS "combat ends", *"still burns when used"*
[LSJ 20001127-2]. Both fall out of one loop in the combat-ends branch
that burns a weapon only when the combat-ends strike is its own.

The rest is three riders on `spec.weapon`: environmental self-damage at
close range (`source: null`, [LSJ 19970801] — so no dodge, prevention or
reaction that reads "damage from the opposing minion" can see it), a
strike that ends combat, and a "not usable against" gate read off the
opposing minion.

#### What the wave found

**`chooseWeaponStrike` pinned `combatEnds` to false.** The field had been
on `Strike` since the start; every weapon that existed dealt damage, so
the weapon path never passed it through.

**Blood is not evidence of aggravated damage.** Both aggravated cards
failed their first assertions: this engine sends a ready vampire to
torpor on *any* aggravated damage, so 1 point and 2 look identical
afterwards. The tests read `DamageInflicted` instead — which is also the
only way to assert the environmental packet, the thing the wave adds.

**Deferred:** Bomb (a Ⓓ action that burns a location, on top of the same
one-shot machinery) and Improvised Flamethrower (burns on *being hit* at
long range, a trigger no weapon has).

### Wave 22 — the combat retainers (3 cards), 2026-09-11

Library **579 → 582**. Vengeful Spirit, Zombie, Resplendent Protector.
Full write-up: `docs/combat-retainers-design.md`.

Three retainers whose whole content is what they do once a fight starts —
and between them they cover every way a retainer can be involved in one:

| shape | card | needed |
|---|---|---|
| hits each round | Vengeful Spirit | **nothing** — `combatRoundDamage` is six waves old |
| prevents, and is NOT spent | Resplendent Protector | a per-COMBAT latch |
| IS spent, for something outside the fight | Zombie | a granted action priced in the card granting it |

Vengeful Spirit is in the wave BECAUSE it needed nothing: it is the
control that says the other two are not more of the same.

#### What the other two found

`retainerAbilities.lockToPrevent` existed, but it is **paid for by
locking the retainer**; Resplendent Protector's "prevent 1 damage each
combat" is not paid for at all. A rate is not a cost, and reusing the
lock would have made the card lock itself — losing the retainer's other
work every time it prevented. `preventPerCombat` differs only in the
latch (`usedThisCombat`), which is exactly what the card says.

`grantedAction` had six arms and none could be **priced in the card
offering the action**. Zombie's "burn this retainer to gain 2 blood" is
not `addBlood` with a cost: after paying, the action's own source is
gone. Hence `burnSelfForBlood`, which resolves blood first and burns
second, and reads its target with `findMinion` because the employer can
leave play between announcement and resolution.

**Deferred:** Ghoul Retainer and Duma Rafiki (a retainer wielding a weapon
outside the strike system, and a choice at strike resolution); Razor Bat,
Elephant Guardian and Stone Dog, which are Gargoyle- and Laibon-gated and
therefore **inert by §0**.

### Wave 21 — referendum outcome riders (4 cards), 2026-09-11

Library **575 → 579**. Elder Kindred Network, Bribes, Malkavian Rider
Clause, Cryptic Rider. Full write-up: `docs/referendum-riders-design.md`.

Four cards played while a referendum is live whose effect waits for the
RESULT. `postTally` already carried a payload past the tally (Scorn of
Adonis) — but its doc comment says "whatever the outcome", and that was
the gap: **no rider could ask which way the vote went**, and none read
`margin`, though the field had been on the frame since the margin wave.

#### The engine gap: a card's rule was living in the engine

Two of the four grant "the next referendum a vampire you control calls
passes automatically". `SeatState.autoPassReferendum` existed for Día de
los Muertos — as a BOOLEAN, with that card's condition written into the
consumption site: `if (flag && caller?.sect === "sabbat")`. Día de los
Muertos says "a SABBAT vampire"; the two new cards name no sect, so
neither could ever have fired. The flag is now a record carrying the
granting card's own conditions (`{ sect?, thisTurnOnly? }`), and the
engine only asks whether they are met — which also let Malkavian Rider
Clause keep the fact that it does NOT say "this turn", so its grant
survives `TurnBegan`.

A smaller trap: the polling-step branch of the compiler handles its own
effects and returns, so Bribes' plain "gain 1 pool" sitting beside its
rider was silently skipped. The rider worked; the card paid nobody. Only
asserting the two halves separately made it visible.

**Deferred:** Poison Pill (needs pool loss attributable to a referendum's
own effect), Aura of Invincibility (a counter permanent), and **Political
Backlash** — "only usable when a referendum FAILS", which has nowhere to
be played because the after-resolution window opens only on a PASS. That
gate is small; the branch behind it is caller-scoped and the card is a
reaction, so it lands in reaction timing and wakes. A wave of its own.

### Wave 20 — the basic combat cards (5 cards), 2026-09-10

Library **570 → 575**. Dodge, Fake Out, Boxed In, Dead-End Alley, Open
Grate. Full write-up: `docs/basic-combat-design.md`.

Five cards whose whole text is one of the three things any minion may
already do in combat — dodge, maneuver, press — with no Discipline, no
cost and no rider. The effects are as old as the combat kernel; what
makes them a family is **what a card with no requirement pays instead**.

#### The engine gap: a deferral one window too late

Three of the five print "**do not replace until after combat**", and
`delayedReplace` had `unlock`, `afterAction` and `discard` but not this.

`afterAction` would have compiled and looked right. It is wrong by
exactly one window: **combat ends before the action it happened inside
resolves** — a blocked action still has its resolution ahead of it — so a
card deferred to "after the action" comes back one step late, and
anything played in that window sees a hand a card short.

So `drawAfterCombat` lives on the COMBAT frame and is flushed at the
engine's single `CombatEnded` site: combat ends four different ways, and
a deferral flushed at three of them is a card that never comes back.
Outside combat the clause has nothing to wait for, so the card replaces
normally.

The other two carry a usage restriction instead of the deferral, which is
the comparison worth having in one wave. Open Grate's "only usable to
**end** combat" needed a new `press.endOnly` gate, and p. 32 makes it
narrow: a press never ends combat directly, it can only cancel one that
is standing. The three press cards partition that one step between them,
so each one's absence is another's presence at the same moment — which is
what the negative-space tests assert.

### Wave 19 — the Crusades (12 cards), 2026-09-10

Library **558 → 570**. The twelve Crusades whose whole text is the Praxis
Seizure in the other sect. Full write-up: `docs/crusades-design.md`.

**Expected to be pure data; wasn't.** §0 passed easily (48 crypt cards
print a `Sabbat:` line, and sect is parsed off that text at import — note
there is no `sect` field on a registry crypt entry, which is a trap for
the obvious query). Everything else was built: `requiresSect`,
`refPutInPlay`, the archbishop title at 2 votes.

#### The engine gap: `TitleGranted` never recorded the city

`titleContestKey` keys prince, baron and archbishop on the **city alone**
— p. 39, "contested by another vampire who claims ANY title to the same
city", with p. 41 ruling archbishop the same way. It reads
`MinionState.titleCity`, and nothing that grants a title from a CARD ever
wrote it: the field had exactly two writers, the crypt importer and test
fixtures.

So every Praxis Seizure prince since wave 13 keyed on `null` and
contested with nothing. It looked right because wave 13 fixed the OTHER
uniqueness — card-level `isUnique`, which makes two copies of *Praxis
Seizure: Chicago* contest — and prince-against-prince was the only
card-granted contest the pool could reach. An archbishop is a different
card claiming the same city, which card-level uniqueness cannot see.

`TitleGranted` gains an optional `city`; `refPutInPlay` carries
`grantsTitleCity`. The city was already in the permanent's tag
("Prince of Chicago"), where nothing that mattered could read it. The
thirteen Praxis Seizures are fixed by the same line.

**Eleven Crusades stayed out**: each adds a rider naming a clan or a
vampire the pool lacks (Tzimisce, Lucita), which would be an inert clause.

### Wave 18 — the Discipline masters (5 cards), 2026-09-10

Library **553 → 558**. Animalism, Auspex, Fortitude, Presence,
Thaumaturgy. Full write-up: `docs/discipline-masters-design.md`.

**Twenty lines of data and no new primitive.** The factory has existed
since `derived-traits-design.md`; the content of this wave is *which five*,
and that turned out not to be a preference.

A Discipline master granting a Discipline no card in the pool requires is
**whole and inert** — the Tradition Upheld shape — so §0 decides the wave
by a set difference over the registry: the supported library requires
eleven Disciplines, six already had their master card, and these are the
other five (each required by 45–79 cards in the pool). The nine remaining
Discipline masters grant Disciplines nothing asks for and stay out until
§7 opens the clans that use them, at which point they cost nothing.

Worth noting the §0 question ran **backwards** here. Usually it asks "can
the pool produce a target this card names?"; this asks "can the pool USE
what this card gives?". Same rule, and the answer was a query rather than
a judgement — which is why it became the wave's one new test, written as a
**reason** (granted == required) rather than as a count.

**This wave found no engine defect** — the first since wave 11 that did
not, and said so rather than dressing something up. It did correct a false
claim in `CLAUDE.md`: "zero melee weapons are in the pool", carried from
wave 16 and repeated in wave 17, was never true (ten are, all tagged
`melee`). It came from a bad registry query and was never re-derived.

### Wave 17 — the aim cards (3 cards), 2026-09-10

Library **550 → 553**. Target Hand, Target Head, Target Leg. Full
write-up: `docs/aim-design.md`.

The second wave into the **Combat** bucket, and the family wave 16 passed
over — correctly, at the time: the four aim cards do share a wrapper and
need four different payloads. What made them a wave rather than four
builds is a trigger nobody had written down as shared. All four print
**"if any damage from this strike is successfully inflicted on the
opposing minion, …"**, and the engine had no way to hold a payload until
that moment.

#### The engine gap: a card already in the pool was not waiting

`Target Vitals` (shipped in the weapon-riders wave, tested, passing)
applied its "**they cannot press this round**" clause at PLAY time. The
`if` governs both of its clauses, and [RTR 19960221] says an aim "can be
played on a strike that does no damage, **even a dodge or a combat ends**,
but has no effect in that case" — so a Target Vitals played on a strike
the opponent dodged was still barring their press.

`CombatFrame.aimRiders` holds the payload and fires it at the damage
chokepoint, spent as it fires. Target Vitals moved onto it and got its
timing back; the three new cards hang four more payloads off the same
trigger.

#### Two damage bonuses that are not the same bonus

Target Head prints "**the strike does +2 damage**"; Target Vitals prints
"they take **+2 from this strike**" if damage lands. They read alike and
differ under prevention — against a 1-damage strike with 1 prevention,
Target Vitals inflicts nothing and Target Head inflicts 2. Folding the
first into the second would have made Target Head's bonus
**unpreventable**, and no test that counts damage would have noticed.
Hence `aimStrikeBonus` (inside `inflict`, where the ammo bonus lives)
beside the rider's own.

#### Restrictions are gates on OPTIONS

[LSJ 20011214-5] on Target Head is unusually specific — the barred minion
"cannot play a card that provides an additional strike, **even if just to
benefit from another effect**" — so the bar drops the option as well as
refusing the grant. Target Leg's "maneuvers or presses only if they
require Obfuscate, Blood Sorcery or Flight" takes every CREDIT (a rush
rider's maneuver, a weapon's, a press from a card in play: none requires
a Discipline) and filters card plays on the mode's own Discipline.

**Deferred: Target Retainer (101941)** — its other half is an ordinary
rider, but retargeting a strike at a **retainer** means addressing a
permanent from the damage path, which nothing does today.

### Wave 16 — the ammo cards (5 cards), 2026-09-10

Library **545 → 550**. Manstopper Rounds, Glaser Rounds, Scattershot,
Dragon's Breath Rounds, Caseless Rounds. Full write-up:
`docs/ammo-design.md`.

**The first wave into the COMBAT bucket**, which was 58 cards and
completely untouched. The family was picked over the Aim cards (Target
Hand / Head / Leg / Retainer) on the wave test in CLAUDE.md: one new
primitive should pay for the whole wave. Ammo does — the aim cards share
a wrapper but need four different payloads behind it, which is four
builds, not a wave.

**§0 was checked before anything was written**: four guns are in the pool
(.44 Magnum, AK-47, Assault Rifle, Sniper Rifle), so the family has real
targets and none of the five is inert. There are **zero melee weapons**
in the pool — worth knowing for a later wave.

#### The engine gap: declaration and resolution were one step

All five say "only usable before resolution of a gun's strike", and
[RTR 19990105] defines that as *after strikes have been declared but
before they resolve*. `settleCombat` ran `resolveStrikes` the instant both
strikes were in, so that moment did not exist.

The rulebook keeps the halves apart — strike declaration is ordered and
public, resolution is simultaneous (p. 30) — so this is a new **window
inside step 4**, `combat.beforeResolution`, not an eighth rulebook step.

It **opens only when a seat can actually use it**, the same recorded
deviation `combat.damageResolution` and `action.afterResolution` already
carry. That was not an optimisation but a requirement: this window sits
between every strike pair in every round of every combat, and cycling
four seats through an empty question twice a round would have added
decisions to the most-played part of the engine — and moved the trace of
every existing combat test. No existing trace moved.

#### A latent bug closed on the way

`isGunStrike` searched the whole table for a weapon by NAME and took the
first match — a wrong answer as soon as two minions in one combat carry
a .44 Magnum, which nothing prevents. Ammo needed to name a specific gun
anyway, so every weapon strike now records `Strike.weaponCard` and the
name search is only a fallback. It had been harmless because its one
caller set a cosmetic flag.

#### A rules reading, from p. 33

A dodge "cancels the effects of the opposing strike **on this minion**" —
so the ammo effects split by whose side they act on. The damage bonus is
cancelled by a dodge; **burning your own gun (Dragon's Breath) and
granting yourself an extra strike (Caseless) are not**, and they moved
out of `inflict` (which returns early on a dodge) into a pass over both
declared strikes.

#### What the existing tests caught

Both immediately, and neither was a bug in a card:

- `supported.test.ts` — Caseless Rounds costs **1 pool** and the spec
  omitted it. The metadata cross-check exists for exactly this.
- `render.test.ts` — `['ammo']` was missing from How to Play. A new
  printed keyword in the pool is a word players will see on a card, and
  the in-game rules now explain it beside Grapple, Aim and Boon.

Fuzz green on the first run with all five dealt in — no latent bug came
in with them, which after wave 15 is worth stating rather than assuming.

---

## §7 Phase 6 — the crypt abilities (1,104 cards)

**This phase did not exist until 2026-09-08, and its absence was a
mistake in this document.** §1 says widening the crypt is "nearly free",
and that is true of *admitting* a vampire — it is not true of making its
printed ability work. The plan costed the first and never costed the
second, which is how 1,104 vampires with inert abilities entered the pool
without a line item.

### The backlog

| | count |
| --- | --- |
| Crypt in the pool | 1,680 |
| Ability implemented | 99 |
| Needs no code — a bare sect/title line and nothing else | 477 |
| **Needs an implementation** | **1,104** |

Where they came from, which is the uncomfortable part:

| | needing an implementation |
| --- | --- |
| The original V5 sets | **0** |
| Phase 1 (groups 5–7) | 282 |
| Phase 2 (groups 1–4) | 822 |

**Before the widening the pool was already at 100% by §0's standard** —
444/444 library, and 217 crypt made whole by 99 implementations plus 118
cards that need none. Every one of the 1,104 arrived in the two phases
above.

### Sequencing

Spread across 35 clans, so clan-by-clan waves are the natural unit: a
clan is a coherent chunk of rules text, it shares disciplines, and
finishing one makes a real archetype playable rather than leaving 35
half-finished. Largest first — Banu Haqim 65, Toreador 61, Ventrue 59,
Gangrel 58, Tremere 55, Nosferatu 54 — or smallest first to bank whole
clans early. Either beats an arbitrary order.

**The library and the crypt are entangled**, and the crypt is the one
that should follow. 197 of the group 5–7 vampires alone carry legacy
disciplines (`nec`, `vic`, `chi`, `ser`, …) that no card in the pool yet
requires, so their abilities have nothing to interact with until §6's
tranche 3 lands. Implementing them first would mean testing abilities
against a pool that cannot exercise them.

### The size of it

At this project's demonstrated 15–25 cards per wave, 1,104 cards is
**roughly 50–70 waves** — comparable to the entire library effort that
produced 444/444. Added to §6's 1,920 library cards, full pool support at
§0's standard is the largest remaining body of work in the project by a
wide margin.

### The choice — DECIDED (a), 2026-09-08

Three ways out were put to the owner: **(a)** roll back and re-widen
behind the waves, **(b)** keep the pool and treat the 1,104 as declared
debt, **(c)** keep only what is whole. **The owner chose (a).**

What was done:

1. **`config/crypt-groups.json` is `"groups": []`.** The registry is
   byte-identical to a V5-only build: **crypt 217, library 444, total
   661**, and every one of them whole.
2. **The wholeness gate is now in the BUILDER**, not in the discipline of
   whoever edits the config. `widenedCrypt` admits a vampire only when
   `isWhole()` — implemented, or printing no ability at all. Opening a
   group can no longer admit a card whose text does nothing, which is
   exactly how the 1,104 got in.
3. **`tests/cards/no-partial-cards.test.ts` asserts §0 over the whole
   registry**, not just the widened part: every entry is implemented, or
   is a crypt card printing no ability. It carries its own control — the
   two whole kinds must ACCOUNT FOR the entire pool and both must be
   non-empty — so it cannot pass on an empty or half-built registry.

**The gate is proven, not asserted.** Re-opening groups 5–7 as a dry run
admits **59** vampires where the ungated widening admitted 341, and all
59 are whole. That is the pipeline working: the config says where to look,
§0 says what may come through.

### How to widen from here

Widening is now a consequence of card work rather than a decision of its
own:

1. Implement a clan's abilities as a normal card wave (CLAUDE.md,
   "Adding a card"), flipping ids in `config/supported.json`.
2. Open the groups you want in `config/crypt-groups.json`.
3. `npm run cards:registry`.

Every vampire whose ability landed in step 1 comes in; every one that did
not, does not. The count goes up as the waves land, and it can never get
ahead of them.

---

## §9 Phase 8 — the deck importer and the browser

Not last for difficulty, but it must follow the pool. Once the pool is
wider than the V5 precons, the importer's error messages carry more
weight: a rejected deck should say *which* cards are unimplemented and
whether the deck would be legal otherwise. That surface already exists
(`unknown` / `unsupported` / `inertAbilities`) and mostly needs the
screens to use it well.

---

## §10 Out of scope unless the owner says otherwise

- **The Imbued** — 20 crypt cards plus 17 Power/Conviction library cards.
  A separate subsystem with its own resource (conviction), its own card
  types and its own rules. Not a widening; a second game mode. Recommend
  excluding explicitly rather than letting `isCryptRaw` admit them by
  accident (§2.3).
- **Clan-change and sect-change** — already a recorded deviation.
- **Translating legacy disciplines** — see §4(b).

---

## §11 What to do first

If the plan is accepted, the smallest useful slice is **§2 + §3**:
groundwork plus groups 5–7. That is a config split, one filter line,
two small decisions, and 347 vampires. No engine work, no card waves,
fully reversible, and it makes the political game noticeably richer
immediately because titles are votes.

Everything after that is a choice about how much of the library is worth
the months it costs.
