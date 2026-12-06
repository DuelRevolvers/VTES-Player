# Deck advice and the deck-building tutorial (DRAFT for owner review, 2026-11-28)

> **Status: phases 1 to 3 are BUILT** (0.11.76 to 0.11.79; §7 says what
> each built and found). Phase 4 is optional and not started. The owner's
> answers are in §9.1. Written against platform `0.11.75`.

> *"Research and build something that can keep knowledge of good deck
> design that the platform can reference, whether that be a database or an
> engine or something. So before we build anything, tell me what the best
> method is for the platform to train some intelligence on good deck
> building and be able to replay it during the deck building process."*

---

## §0 The short answer

Build a **deck advisor** in three layers, all of them files the platform
ships and reads offline:

1. **Facts and exact odds about the deck in front of you**, computed from
   the catalogue: capacity spread, discipline coverage, card-type shares,
   and the probability of drawing what the deck needs. This layer is
   arithmetic. It needs no data and it's never wrong about the deck.
2. **Advice rules stored as data** (`config/deck-advice.json`), written by
   hand, each with its threshold, its sentence, its reason, and the
   source it comes from (VEKN, Codex of the Damned, the rulebook).
3. **Norms mined from winning decks at build time** and shipped as a
   generated file (`src/cards/deck-norms.json`), the same way the registry
   and the catalogue are built today. This is the "training" step: a
   script reads the Tournament Winning Deck Archive and writes down what
   winning decks look like, and the rules in layer 2 read their
   thresholds from it.

The builder replays all three as a fourth panel, **"How could it be
better?"**, beside the existing legality panel, plus an optional guided
tutorial that walks through the same advice one topic at a time (§6).

Bot simulation is useful later as an offline check on specific claims,
not as the advisor itself (§4.3). A language model running in the
browser or behind an API is ruled out (§4.4).

**The honest version of "train an intelligence".** There isn't enough
of the right data to train a model in the machine-learning sense, and a
model couldn't say *why*. The archive holds about 4,500 decks, and every
one of them is a winner, so there's nothing to contrast them with (§8.1).
What the archive *can* do is tell you what winning decks have in common,
with numbers. A statistic comes with its reason attached, which is what a
tutorial needs.

---

## §1 What the platform already has

The advisor is mostly assembly. These pieces exist and are tested:

| Piece | Where | What the advisor uses it for |
|---|---|---|
| The catalogue: all 4,149 cards, with types, clans, disciplines and levels, capacity, group, sect, costs, text and play status | `src/cards/catalog.json`, built by `scripts/build-catalog.mts`, lazily loaded | Every measure in layer 1. The advisor needs no other card data. |
| The draft: a bag of counts | `DeckDraft` in `src/ui/deckbuild.ts` | The input. The advisor is a function of a draft and the catalogue, the same shape as `reviewDraft`. |
| `reviewDraft` and its three questions kept apart (legal, cautions, dealable) | `src/ui/deckbuild.ts`, `docs/deck-builder-design.md` §9 | The pattern to copy. The advisor is a fourth question with its own colour, never merged into the other three. |
| Crypt scope and off-scope cards | `cryptScope`, `offScope` on `DraftReview` | Discipline coverage today is yes-or-no: "no vampire can play this". The advisor extends it to *how many* vampires can (§5.2). |
| The 32 precons, in the registry | `src/cards/registry.json` → `precons` | A licence-free reference set of designed decks, available now (§3.4). |
| Effect families (`bleed`, `stealth`, `intercept`, `poolGain`, `combat`, `votes` and others) | `PlayEffectTag` in `src/engine/options.ts`, computed by `src/cards/effects/summary.ts` | A way to tell what a card *does*, for archetype detection (§5.3). It covers implemented cards only. |
| The playstyle derivation | `docs/ai-playstyles-design.md` §5 and §9.3 | Proof that a deck's character can be read off its card shares. The same idea detects a deck's archetype. |
| `npm run bench` and `npm run simulate` | `scripts/aibench.mts`, `scripts/simulate.mts`, `src/ai/bench.ts` | An offline instrument for checking a claim (§4.3). |

Three constraints from the existing design apply unchanged:

- **The engine never imports the catalogue** (principle 1). The advisor
  reads the catalogue, so it lives in `src/ui/` beside `deckbuild.ts`, not
  in `src/engine/`.
- **An invented rule looks exactly like a rule**
  (`deck-builder-design.md` §9). Advice is never phrased as a rule, and it
  never appears in red.
- **Nothing labels a deck with its bot playstyle**
  (`ai-playstyles-design.md` §8). The advisor must use its own words for
  archetypes (decision 6 in §9).

---

## §2 The question behind the question

"Good deck design" means different things, and each one has a different
source:

| Meaning | Best source | Example |
|---|---|---|
| The deck works mechanically | Arithmetic on the deck itself | "Only 3 of your 12 vampires have Obfuscate, so your first four vampires have no Obfuscate one game in four." |
| The deck follows the community's craft knowledge | Guides by experienced players | "12 to 15 masters is the usual range." |
| The deck looks like decks that win tournaments | The Tournament Winning Deck Archive | "Winning stealth-bleed decks run a median of N reactions." |
| The deck beats this platform's bots | Bot simulation | "This deck averages 1.4 VP against the precon field." |

The first three are about the deck. The fourth is about the deck *and*
how the bots play it, which is a different question (§4.3).

---

## §3 The outside sources

### §3.1 The Tournament Winning Deck Archive (TWDA)

**What it is.** A chronological archive of decks that won
VEKN-sanctioned tournaments with 10 or more players and no deck changes
between rounds; national and continental championships are included
whatever the attendance. It runs from 1997 to 2026. Unless noted, each
deck is the winner's own creation.
([vekn.fr TWDA page](http://www.vekn.fr/decks/twd.htm))

**Where it lives as data.**

- **The source repository**,
  [GiottoVerducci/TWD on GitHub](https://github.com/GiottoVerducci/TWD),
  holds one text file per event (`decks/<event id>.txt`). Each file has a
  header (tournament name, location, date, format, number of players,
  winner, source URL) and then the deck, crypt first. The HTML pages are
  generated from those files.
- **KRCG publishes the whole archive as JSON** at
  [static.krcg.org/data/twda.json](https://static.krcg.org/data/twda.json),
  about 29 MB, refreshed daily from the VEKN repositories
  ([krcg-static README](https://github.com/lionel-panhaleux/krcg-static)).
  This is the same host the platform already fetches card data and scans
  from. **Verified 2026-11-28** (phase 3): an object of decks keyed by
  event id, each with `cards` (`id`, `count`, `kind`, …), an `event`
  (name, `date`, player count, place), the `player` and a comment. Every
  card id is a catalogue id. 4,709 decks, 1997 to 2026, 30.6 MB.
- **Size.** The [krcg library README](https://github.com/lionel-panhaleux/krcg)
  shows `len(decks)` returning 4,538 as an example. Treat "about 4,500"
  as approximate until the file is read.
- **Existing analysis tools.** The krcg Python library has `analyzer.stats`
  and `analyzer.affinity` (which cards appear together), and krcg-api has
  a `/candidates` endpoint that suggests TWDA cards for a partial deck
  ([krcg-api README](https://github.com/lionel-panhaleux/krcg-api)). They
  prove the analysis is feasible and useful; the platform would write its
  own in TypeScript rather than depend on a Python tool or a live API.

**Licence and terms.** This is the open question:

- **KRCG's code** (krcg, krcg-api, krcg-static) is MIT-licensed.
- **KRCG-served data** carries only the Paradox notice ("Portions of the
  materials are the copyrights and trademarks of Paradox Interactive AB,
  and are used with permission"). krcg-api describes itself as free to
  use, without warranty. No separate data licence was found.
- **The TWDA deck lists themselves have no stated licence.** The TWD
  repository has no LICENSE file and its README states none; the vekn.fr
  page shows no terms in the part that was read.

The platform already uses KRCG card data with permission. The cautious
reading is that the deck lists are unlicensed until someone with
authority says otherwise. Two things reduce the exposure, and §9 asks the
owner to choose:

- **Ship statistics, not decks.** The generated file holds counts,
  medians and co-occurrence rates. It never contains a deck list, a
  player's name or an event.
- **Ask first.** The same courtesy that got the card data: ask the KRCG
  maintainer and VEKN whether aggregate statistics from the TWDA may be
  shipped in a non-commercial fan project, with credit.

### §3.2 Codex of the Damned

[Codex of the Damned](https://codex-of-the-damned.org/en/index.html) is a
compilation of VTES strategy articles, published from the same GitHub
account as KRCG
([lionel-panhaleux/codex-of-the-damned](https://github.com/lionel-panhaleux/codex-of-the-damned)). Its
[deck-building article](https://codex-of-the-damned.org/en/strategy/deck-building.html)
gives the most quantitative guidance found:

- **Module density**, as a share of the library: "spam" above 25%,
  "strong" 14–25%, "standard" 7–14%, "tactical" below 7%. The expected
  number of a module's cards in a 7-card hand is its density times seven.
- **Masters:** 12 to 15, plus optionally up to 6 or 7 trifles.
- **Rotation:** games last roughly 10 to 20 turns; a 60-card library
  supports about 5 cards a turn over 12 turns, a 90-card library about 7
  or 8.
- **Crypt copies:** 4 or more of a star vampire, 3 of a strong one that
  isn't essential, 2 of an efficient one, 1 for support.
- **Four pillars**, in priority order: payload (how you oust), delivery
  (how it gets through), defence, and combat management.
- **A copies calculator**: the hypergeometric probability of drawing at
  least one of `c` copies in `d` draws from a library of `s` cards.

Its [archetype categories](https://codex-of-the-damned.org/en/strategy/archetype-categories.html)
are **Bleed, Vote, Wall, Toolbox, Rush and Combo**, described by their
strengths and weaknesses.

**Reuse terms.** The repository shows an MIT badge, but no licence covers
the article text explicitly. The advisor **cites Codex by link and
paraphrases its numbers**; it copies no passages.

### §3.3 VEKN's beginner guidance

VEKN's [How do I build my first deck?](https://www.vekn.net/what-is-v-tes/349-6-how-do-i-build-my-first-deck)
gives these rules of thumb:

- **Masters:** 20% of the library or less (18 or fewer in 90 cards).
- **Library size:** 90 cards is rarely a good idea; try 85 or 80 if a
  90-card deck struggles.
- **Themes** to oust your prey: bleed, political actions, combat, or a
  trick. Themes to survive: blocking, bleed bounce, rush combat, pool gain.
- **Recover pool**: include cards that move blood from minions back to
  your pool, such as Blood Doll, Vessel or Minion Tap.

It recommends two further sources that this research could **not** read:

- **Gregory Williams, "Basic Concepts in Deck Construction"**, which VEKN
  calls the definitive article. Both copies found are scanned PDFs with
  no text layer.
- **"Happy Families"**, a community theory for balancing the number of
  discipline cards against the vampires who carry each discipline. Its
  original host is gone. **Its formula isn't quoted here**, because it
  couldn't be checked; §5.2 uses only the principle VEKN states.

### §3.4 The precons, measured

The 21 precons in the registry that are full decks (the rest are New
Blood half decks) give reference numbers today, with no licence question:

| Measure | Lowest | Median | Highest |
|---|---|---|---|
| Crypt size | 12 | 12 | 12 |
| Library size | 77 | 77 | 77 |
| Masters | 9 | 12 | 16 |
| Masters, share of library | 12% | 16% | 21% |
| Trifle masters | 0 | 3 | 8 |
| Average crypt capacity | 4.8 | 5.7 | 7.7 |
| Different capacities in the crypt | 4 | 6 | 9 |

They agree with Codex (12–15 masters) and with VEKN (20% or less). They
also show their limit: every precon has exactly 12 crypt cards and 77
library cards, so they can't say anything about deck size. Precons are
starter decks designed by the publisher, not tuned competitive decks.

---

## §4 The methods compared

| | What it can tell a player | What it can't | Cost | Stays correct as the pool widens | Engine stays headless |
|---|---|---|---|---|---|
| **1. Hand-authored rules as data** | Craft knowledge with a reason and a source: masters range, library size, theme coverage, pool recovery | Anything nobody wrote down; card-by-card suggestions | Low to build; the cost is writing good advice | Yes, if rules read catalogue fields rather than card ids | Yes |
| **2. Statistics mined from winning decks at build time** | What winners look like, by archetype; which cards are played together; typical copies | Why a deck wins; anything about cards nobody plays in tournaments | Medium: a fetch, a script, a generated file, tests | Yes: it covers all 4,149 cards already; play status is read live | Yes |
| **3. Bot simulation** | How this deck does against this platform's bots | How it does against people; anything with an unimplemented card | High: hundreds of games per answer | Partly: results change as cards and the AI change | Yes, but it can't run while you type |
| **4. A runtime language model** | Fluent paragraphs | Reliable rules, reliable numbers, a source | Ongoing money or gigabyte downloads | No: it knows what it was trained on | Yes, but it breaks other rules (§4.4) |
| **Hybrid: 1 + 2, with exact odds** | Everything 1 and 2 can, plus the deck's own probabilities | Strength against people, which nothing here can measure | Medium | Yes | Yes |

### §4.1 Hand-authored rules as data

Each rule is a row: a named measure, a threshold, a sentence, a reason and
a source. A person writes them, reading Codex, VEKN and the rulebook.

- **Strength:** every tip can say *why* and *where it comes from*. That is
  the whole value of a tutorial.
- **Weakness:** the thresholds are someone's judgement. "12 to 15
  masters" is right for a stealth-bleed deck and wrong for a wall that
  runs more. Hand-written thresholds can't vary by archetype without a
  lot of hand-writing.
- **Pool widening:** a rule that reads "share of the library that is
  masters" doesn't care which cards exist. A rule that names a card id
  goes stale, so rules name measures, not cards.

### §4.2 Statistics mined at build time

A script reads a TWDA snapshot and writes a small generated JSON file:
distributions per archetype (deck size, masters, type shares, capacity),
how often each card is played and in how many copies, and which cards
appear together more than chance.

- **Strength:** it turns 4,500 decks into thresholds that differ by
  archetype, which is exactly what method 1 lacks. It also answers "what
  else goes in a deck with this card?", which no hand-written rule can.
- **Weakness:** it describes winners and can't explain them (§8.1). It is
  also a picture of the *tournament* card pool, where every card ever
  printed is legal. Most TWDA cards aren't playable on this platform yet,
  so a suggestion often names a card the platform can't deal.
- **Pool widening:** the norms cover all 4,149 cards, because the
  catalogue does. Whether a suggested card is playable *here* is read from
  the catalogue's status at render time, so a card wave changes the badge
  with no rebuild of the norms.
- **A live variant was considered and rejected:** calling krcg-api's
  `/candidates` from the browser. It is always current, but it sends the
  player's deck to a third party, fails offline, can't be tested
  deterministically and depends on someone else's server. The registry
  already settled this for card data: snapshot once, rebuild offline.

### §4.3 Bot simulation

Run a deck against a field of precons with `npm run bench`-style
matches and report victory points.

- **What it measures is the deck as the bots play it.** The bots are a
  modest player: no playstyle beats the default, and Builder plays 41–61%
  more permanents without winning more (`ai-playstyles-design.md` §9.4).
  A deck that needs skilled play would score badly for reasons that have
  nothing to do with the deck.
- **It's expensive.** The bench needed 240 games to get a margin of about
  ±0.19 VP. That's an offline job, not something to run on every card
  you add.
- **It can't see unimplemented cards**, and a paper deck usually has some.
- **Where it earns its place:** as an *offline check on a claim*. If a
  rule says "decks under 10 masters do worse", a bench run on a few
  precon variants can test it. Later, an opt-in **Test against bots**
  button could run a short batch in a Web Worker, labelled honestly as a
  playtest, not a rating.

### §4.4 A runtime language model

Ruled out, for reasons that each stand on their own:

- **No backend.** A hosted model needs an API key. A key shipped in a
  static site is public, and hiding it needs a server, which the platform
  ruled out ("Profiles are LOCAL ONLY", 2026-09-04).
- **Someone pays per request.** In a non-commercial project with no
  revenue, the owner would carry a running cost with no ceiling. Asking
  players to bring their own key sends their decks to a third party.
- **It invents rules.** VTES is niche, and a model confidently repeats
  plausible-sounding rules. That is the failure `deck-builder-design.md`
  §9 was built to refuse.
- **It can't be tested.** Its answers vary run to run, so no scenario test
  can pin one, which breaks the project's testing rule.
- **A model in the browser is gigabytes** to download, on a site that
  counts its first paint to the kilobyte (`docs/pages-design.md`), and
  small models know little about VTES.

A model can still help *during development*: drafting tip wording for a
person to check and commit. That is method 1 with a writing aid.

---

## §5 The recommendation: the deck advisor

### §5.1 Three layers, three files

```text
config/deck-advice.json        hand-written: the rules, their sentences,
                               reasons and sources (method 1)
data/twda-raw.json             snapshot of twda.json, fetched once, like
                               data/vtes-raw.json
scripts/build-deck-norms.mts   reads the snapshot and the catalogue
src/cards/deck-norms.json      GENERATED: statistics only, no deck lists
                               (method 2)
src/ui/deckadvice.ts           pure: (draft, catalogue, norms, rules)
                               → advice; beside deckbuild.ts
```

`npm run cards:registry` would chain the norms build after the catalogue,
so the three generated files can't drift. Until §9 decision 2 is
answered, `deck-norms.json` can be built from the 32 precons alone, so
layer 3 has a working fallback from the first day.

### §5.2 Layer 1: measures and exact odds

A **measure** is a named, typed function of the deck: `masterShare`,
`librarySize`, `averageCapacity`, `disciplineSupply("obf")`, and so on.
They live in TypeScript as a `Record<MeasureId, …>`, so a rule in the
JSON that names a measure that doesn't exist fails a test. That keeps the
vocabulary out of a regex, per the CLAUDE.md lesson.

Measures that need nothing but the catalogue:

- **Sizes and shares:** crypt and library size, the share of each card
  type, masters and trifles.
- **Capacity:** average, spread, and how many distinct capacities.
- **Discipline supply and demand:** for each discipline, how many crypt
  cards carry it (basic or superior), against how many library cards
  require it. This is the Happy Families *principle* as VEKN states it,
  balance discipline cards against the vampires who have them, without
  its unverified formula. It extends the existing `offScope` from "no
  vampire can play this" to "few vampires can".
- **Costs:** total pool and blood costs in the library, against the
  crypt's total capacity.
- **Exact odds** (the hypergeometric formula Codex uses): the chance your
  first four crypt cards include a vampire with your key discipline; the
  chance of at least one card of a module in a 7-card hand; the chance
  your first four vampires are all capacity 9 or more.

A worked example, using exact arithmetic: a 12-card crypt with three
Obfuscate vampires draws four with no Obfuscate C(9,4) / C(12,4) = 126 /
495 = **25%** of the time.

### §5.3 Layer 2: rules as data

A rule, sketched:

```json
{
  "id": "masters-many",
  "topic": "masters",
  "measure": "masterShare",
  "above": { "norm": "masters.share.p90" },
  "fallbackAbove": 0.20,
  "needs": { "library": 40 },
  "say": "Your library is {value} masters. Winning {archetype} decks usually run {norm.p25}–{norm.p75}.",
  "why": "Masters are played during your master phase and don't oust anyone themselves.",
  "sources": ["codex-deck-building", "vekn-first-deck", "twda-norms"]
}
```

- **`needs`** is the trigger gate. A rule stays quiet until the deck is
  far enough along to be judged, the same reasoning as `offScope`
  staying empty until there's a crypt.
- **`above` / `below`** read a threshold from the norms when they exist,
  and fall back to the hand-written number when they don't.
- **`sources`** point to a short source list in the same file (title and
  URL), shown under **Why?**.

**Archetypes.** Norms differ by archetype, so the advisor needs to guess
the deck's archetype. The playstyle work already did this from card-type
and effect-family shares (`ai-playstyles-design.md` §9.3). The same
detector runs over the TWDA decks at build time and over the draft at
render time, so the two always agree on what "a bleed deck" means. Effect
families exist only for implemented cards, so the detector also reads
catalogue fields (disciplines, types and a few text markers such as
"+1 stealth"), and says it's guessing when the signal is weak.

### §5.4 Layer 3: norms mined from the TWDA

`scripts/build-deck-norms.mts` writes these statistics only:

- **Structure, per archetype and overall:** the 10th, 25th, 50th, 75th
  and 90th percentiles of crypt size, library size, masters, each
  card-type share, average capacity and capacity spread.
- **Card popularity:** the share of decks that play each card, and the
  usual number of copies when they do.
- **Affinity:** for each card, the handful of cards most over-represented
  in decks that play it (lift, not raw count, so a staple that appears in
  almost every deck doesn't top every list).
- **A date window** (decision 3 in §9), so the norms can favour recent
  decks.

It never writes a deck list, a player's name or an event. A test pins the
relationship to the catalogue, as `cardsearch.test.ts` does for the
registry: every card id in the norms is in the catalogue.

### §5.5 Why this keeps working as the pool widens

- Layer 1 reads catalogue fields, which already cover every card.
- Layer 2 names measures, never card ids, so a card wave changes nothing.
- Layer 3 covers all 4,149 cards, and "playable here" is read live from
  the catalogue status. A new KRCG set or a fresh TWDA snapshot is a
  fetch and a rebuild, the same as card data.

### §5.6 Why the engine stays headless

The advisor reads the catalogue, which the engine must never import, so
it lives in `src/ui/deckadvice.ts`. It's a pure function, like
`reviewDraft`, so Vitest tests run it in Node with no DOM. The engine
isn't touched.

---

## §6 Replaying it while you build

### §6.1 A fourth panel: "How could it be better?"

The legality panel already asks three questions in three colours (§9 of
the builder doc). The advisor adds a fourth, in its own colour, and never
merges with the other three:

- **Red:** illegal. **Gold:** legal, but careful. **Red, different
  sentence:** can't be dealt here. **New, neutral colour:** a tip.
- A tip is one sentence. **Why?** opens the reason, the numbers and the
  source links.
- Each tip can be dismissed for this deck. Dismissals are stored under a
  `vtes-deckadvice-` key, so the backup file picks them up (backup
  rule, `docs/backup-design.md`).
- Tips never block anything. An illegal deck still saves; so does one
  with ten open tips.

### §6.2 What triggers advice

| Trigger | What appears |
|---|---|
| **Any change to the draft** (the panel repaints already) | The advisor re-runs; it's a pure function of the draft, so it's cheap. Only rules whose `needs` gate is met are shown, so a half-built deck isn't nagged. |
| **Adding a card** | One line, briefly: "Often played with: …", from the affinity norms, with each card's playable badge. |
| **The search, while a deck is open** | A new sort, **Often played with this deck**, scoring each result by its affinity to the cards already in the deck. |
| **Save** | A one-line summary ("3 tips open"), never a blocking dialog. |
| **Opening a saved deck** | The panel shows the current tips at once. |

### §6.3 The guided tutorial

An optional mode inside **Build a deck**, started from a **Guided build**
button. It's a step bar over the same rules, with a short lesson per step
written as data:

1. **Choose a theme.** A clan, a discipline pair, or a star vampire, and
   what each archetype is good and bad at (Codex's six categories).
2. **Build the crypt.** Twelve cards or more, one group or two
   consecutive, the capacity spread, and the key discipline's odds.
3. **Add the payload and the delivery.** How you oust, and how it gets
   through.
4. **Add defence and combat management.** Reactions, wakes, and what to
   do when someone hits you.
5. **Add masters.** The usual range and the economy cards.
6. **Check the size and review.** Library size, and every open tip.

Each step shows its lesson and only the tips whose `topic` matches.
**Next** is never locked by a tip; the tutorial is guidance, not a gate.
Starting from a precon works too: the tutorial then explains what the
precon already does at each step, which teaches by example.

---

## §7 Phasing

Each phase is its own design-doc section, its own version bump, and
lands green on all four checks.

1. **The advisor with no outside data.** Measures, exact odds, about 15
   to 25 hand-written tips citing VEKN, Codex and the rulebook, and norms
   built from the precons. The new panel. Needs no licence answer.
   **BUILT 0.11.76:** 12 tips, 13 measures, one check (thin
   discipline), the archetype guess, substitutes for undealable cards in
   the deck, and the **Tips** switch. Norms from the 21 full precons.
   Two findings while building: V5 text says "to their pool" where
   older text says "to your pool", so the first pool marker missed Blood
   Doll and Vessel and told 6 precons they had no economy; and no tip
   may fire on every precon, which a test now pins.
   **CHECKED ON SCREEN 0.11.77**, which found four things, all fixed:
   the combat tip fired on the Malkavian precon (5%), a stealth Bleed
   deck, so a tip may now name archetypes it skips (`unlessArchetype`,
   owner's choice 2026-11-28; phase 3's per-archetype norms are the
   fuller answer); substitutes tied on markers fell to alphabetical
   order, so shared card-text words now break the tie (Scouting Mission
   first for Chain of Command); the Tips hint sat 7px high; and a search
   the Build tab's "Playable here" filter emptied said "No card matches
   that" about cards that exist — it now counts them and offers **Show
   them**. **0.11.80** did the same for **Only cards my crypt can play**
   (owner's yes, 2026-11-28): `hiddenCounts` in `cardsearch.ts` relaxes
   each filter alone, then both together, because an unimplemented card
   needing a discipline the crypt lacks is hidden by both and either
   count alone says 0. Also found: typing in the builder dropped the crypt scope,
   because the repaint and the typing path built results from two
   queries; both now go through `activeQuery`.
2. **The guided tutorial**, on top of the phase 1 rules: the step bar and
   the lesson text.
   **BUILT 0.11.78:** the six steps are data (`steps` in
   `config/deck-advice.json`): a lesson, the tip topics the step shows,
   and a `now` line over the deck being built, so on a precon the guide
   says what the precon already does there. A **Guided build** button
   in the editor opens it on any deck; **Start from scratch** asks
   first; the **Tutorial guide** switch (`guide` in
   `vtes-deckadvice-settings`) stops the question and hides the button.
   With the guide open, the tips panel shows the open step's tips, and
   step 6 shows them all. One new measure, `stealthShare`, so step 3 can
   say how the payload gets through. Lesson sentences that state a rule
   cite the rulebook page; the strengths and costs of each archetype are
   worded as general guidance, and the step's sources are labelled
   **Read more**, not as the source of each sentence. **The owner kept
   the lesson wording as written (2026-11-28).**
3. **TWDA norms**, once decision 2 is answered: the fetch, the build
   script, per-archetype thresholds, popularity and affinity, and the
   **Often played with** sort.
   **BUILT 0.11.79** (owner's yes to the download, 2026-11-28):
   - **The fetch:** `npm run cards:twda` writes `data/twda-raw.json`,
     which is gitignored like `data/vtes-raw.json`, because it holds deck
     lists and player names. The build script reads three fields of each
     deck (card ids, copies, event year) and nothing else.
   - **The file:** `src/cards/deck-norms.json`, about 430 KB, built from
     the 4,682 full decks (27 were under 12 crypt or outside 60 to 90).
     It holds the overall norms, the norms per archetype (Bleed 1,979,
     Wall 373, Vote 142, Rush 70: the decks whose guess is sure), the
     norms that moved across 2020, 3,738 cards (decks, median copies, and
     the 10th/50th/90th percentile year) and 2,097 affinity lists. A test
     walks it: the only strings are the source and its credit.
   - **Without the snapshot**, the script KEEPS the existing TWDA norms
     rather than rebuilding from the precons. Otherwise the first card
     wave to run `cards:registry` in a worktree that never fetched the
     archive would quietly undo phase 3.
   - **Per-archetype thresholds:** `normsFor` holds a deck to its
     archetype's norms when the guess is sure and 30 or more decks back
     them, and renames the source to match ("tournament-winning Bleed
     decks"). The guide's `now` lines read the same view.
   - **Popularity and affinity:** lift, P(both) / (P(A) × P(B)), with
     floors: both cards in 10 or more decks, sharing 5 or more and 10% of
     the first card's decks, lift 1.5 or more, 8 partners kept, library
     partners only (a vampire from another group would break p. 14).
   - **On screen:** an **Often played with this deck** list in the tips
     panel (5 cards, the crypt scope applied, each with its badge, its
     deck count, the §9.2 cautions, and substitutes from the one
     `substitutesFor` when it can't be dealt); two sorts, **Most played
     in winning decks** (every search) and **Often played with this
     deck** (the Build tab); and a **Winning decks** row in the card
     detail. Not built: §6.2's one-line note on adding a card. The list
     in the panel covers it without a message that comes and goes.
   - **Age (§9.2):** a banned suggestion carries the builder's caution
     wording; a card whose median deck predates its latest printing says
     so with the date range. KRCG dates **Print on Demand** 9999-12-31,
     which first read as "its 9999 printing", so years past 9000 are
     skipped.

   **What the archive found:**
   - **The masters tip was measuring the wrong thing.** Codex's "12 to
     15" excludes its "up to 6 or 7 trifles", but the tip compared it
     with all masters, and VEKN's 20% flagged **half the winning decks**
     (median 17 masters, 20%). A new measure, `nonTrifleMasters`, counts
     Codex's way, and the tip fires above the 90th percentile of the
     norms (23 masters, or 33% of the library). The VEKN and Codex
     numbers stay in its Why?, beside the winners' range (decision 7).
   - **Winning libraries are big:** the median is 90 cards, the middle
     half 80 to 90. The library-size tip still gives VEKN's advice, but
     its Why? now says that tournament decks lean the other way (§8.3).
   - **No norm moved across 2020** by the §9.2 test (more than the
     spread of all decks). The nearest was trifles: a median of 2 before
     and 5 since, against a spread of 0 to 6. The `{era:}` sentence is
     built and tested, and silent on today's data.
   - **The old thresholds read `min` and `max`**, which over 4,682 decks
     are outliers (0 and 76 masters). Thresholds now read p10 and p90,
     and every range a tip quotes is the middle half (p25 to p75).
   - **A suggestion can be thin evidence:** on a new clan's precon
     (Hecata) the top suggestions sit in 13 to 24 winning decks, because
     few winners play the clan. The list says how many decks each
     suggestion comes from, so the reader can see it.
4. **Optional:** offline bench runs to test specific rules, or an opt-in
   **Test against bots** button.

Phases 1 and 2 deliver the whole tutorial the owner asked for. Phase 3
makes its numbers better and adds card suggestions.

---

## §8 Ways this could mislead a player

### §8.1 The archive holds only winners

Every TWDA deck won. Losing decks aren't recorded, so the archive can't
separate "winners do this *because* it wins" from "everyone does this,
winners included". A statistic says what winning decks *look like*, and
tips must be worded that way ("winning decks usually run…"), never as
cause ("decks win when…").

### §8.2 Popular is not the same as good

A card in 40% of winning decks may be there because it's cheap to own,
or fashionable that year. Affinity uses lift to soften this, and the
date window helps; neither removes it.

### §8.3 Tournament norms aren't table norms

The TWDA is tournaments of 10 or more players, under VEKN rules and time
limits, with every card ever printed. A casual table against bots on the
V5 pool is different. The advisor should say where a number comes from
every time.

### §8.4 A tip that reads like a rule

The builder refuses to invent rules. A tip in red, or worded "must",
would invent one by the back door. Tips use the neutral colour and the
words "usually", "consider" and "winning decks".

### §8.5 The archetype guess is a guess

A toolbox deck can look like three archetypes at once. When the
detector isn't sure, the advisor uses the overall norms and says so,
rather than holding a deck to the wrong archetype's numbers.

---

## §9 Decisions for the owner

**Answered 2026-11-28: see §9.1.**

1. **Is the hybrid the right direction?** Hand-written rules plus mined
   norms plus exact odds, with bot simulation kept offline and a language
   model ruled out. *Recommended: yes.*
2. **The TWDA deck lists carry no stated licence. What should the
   platform do?**
   - (a) Ask the KRCG maintainer and VEKN for permission first, and use
     precon norms until they answer. *Recommended.*
   - (b) Ship aggregate statistics only, with credit, without asking.
   - (c) Don't use the TWDA; use the precons and hand-written rules only.
3. **Which decks should the norms learn from?** All decks since 1997, or
   only recent ones, for example since V5's release in 2020? Older decks
   reflect a different card pool and older play. *Recommended: weight
   recent decks, and decide the cut-off after seeing the counts.*
4. **Should suggestions include cards this platform can't deal yet?** The
   builder already shows them and warns (builder decision 2, §9).
   *Recommended: yes, with the same badge, and a filter to hide them.*
5. **What shape should the tutorial take?** The ambient panel alone, or
   the panel plus the guided six-step mode (§6.3)? *Recommended: both,
   panel first.*
6. **May the builder name a deck's archetype?** The playstyle rule says
   nothing labels a deck with its *bot* style. Archetype is a different
   idea with different words (Codex's Bleed, Vote, Wall, Toolbox, Rush,
   Combo). *Recommended: yes, with Codex's words, and the existing
   negative-space test extended so the bot style words still never
   appear.*
7. **Whose idea of "good" wins when sources disagree?** VEKN says 20%
   masters or less; Codex says 12 to 15; the precons run 9 to 16.
   *Recommended: show the range and name each source, rather than picking
   one silently.*

---

## §9.1 The owner's answers (2026-11-28)

1. **Yes**, all three layers.
2. **Use what is best for the platform.** The platform is personal use
   only and never monetized. Reading taken: ship **statistics only, with
   credit** (option b). That is also the best design on its own merits: a
   statistic is smaller than a deck list and names no player.
3. **All decks count, whatever their age.** And where age causes a
   ruling issue or a conflict, the advisor **says what it is** (§9.2).
4. **Recommend cards whether or not they play here.** When a recommended
   card can't be dealt yet, also recommend **playable substitutes** (§9.3).
5. **Both**, the panel and the guided build. Tips are **always on** by
   default. **Start from scratch** asks whether you want the guide. Two
   switches at the top of the Deck Builder screen turn each off (§9.4).
6. **Yes**, name the archetype in Codex's words.
7. **Show the range and name each source.**

### §9.2 Saying what age changes (decision 3)

Counting every deck since 1997 is honest only if the advisor says where
the old decks disagree with the new. Three things it can detect from data
it has, and so three things it says:

- **A banned card.** The catalogue carries `banned`. A suggested card
  that is banned says so, in the builder's existing caution wording (a
  tournament restriction, not a rule).
- **A norm that moved.** The norms script computes each structural
  statistic twice more: before V5 (2020) and since. When the two medians
  differ by more than the overall spread, the tip shows both ("before
  2020: 14 masters; since: 11") instead of one blended number.
- **A card mostly played before it changed.** When most of the decks
  that play a card predate one of its later printings, the suggestion
  notes the date range of those decks, so the player knows the evidence
  is old.

What it **can't** detect: a ruling that changed how a card plays. KRCG's
rulings are text, not dated changes, so the advisor never claims to know
one. **Reading confirmed by the owner (2026-11-28), as built in 0.11.79.**

### §9.3 Substitutes for a card that doesn't play here (decision 4)

`substitutesFor(card, deck)` in `src/ui/deckadvice.ts`, one function for
every place a substitute is offered:

- **Candidates:** playable cards of the same section (`sectionOf`) whose
  requirements the deck's crypt meets (the existing `scopeMiss`).
- **Ranked by:** shared discipline requirement first, then shared
  **effect markers** read from the card text (stealth, intercept, bleed,
  vote, dodge, press, prevent, maneuver, additional strike, unlock), then
  closeness of cost.
- **Shown as a guess:** "might fill the same role", never "replaces".

Phase 1 uses it on the cards **already in your deck** that can't be dealt,
in the existing "not implemented here" box. Phase 3 uses the same function
for suggestions.

### §9.4 The two switches (decision 5)

At the top of the Deck Builder screen, above the tabs: **Tips** and
**Tutorial guide**, both on by default. Stored under
`vtes-deckadvice-settings`, so the backup file carries them. Turning
**Tips** off hides the panel; it never changes legality or the three
existing panels. Turning **Tutorial guide** off stops **Start from
scratch** from asking. Phase 1 ships the **Tips** switch; phase 2 adds the
guide, its switch and the question.

---

## §10 Sources

- [vekn.fr: Tournament Winning Deck Archive](http://www.vekn.fr/decks/twd.htm)
- [GiottoVerducci/TWD: the TWDA source files](https://github.com/GiottoVerducci/TWD)
- [KRCG static data listing](https://static.krcg.org/data/), including
  `twda.json`
- [krcg library README](https://github.com/lionel-panhaleux/krcg): TWDA
  loading, `analyzer.stats` and `analyzer.affinity`; MIT licence
- [krcg-api README](https://github.com/lionel-panhaleux/krcg-api): the
  `/candidates` endpoint; MIT licence
- [krcg-static README](https://github.com/lionel-panhaleux/krcg-static):
  daily refresh from VEKN; MIT licence
- [Codex of the Damned: Deck building](https://codex-of-the-damned.org/en/strategy/deck-building.html)
- [Codex of the Damned: Archetype categories](https://codex-of-the-damned.org/en/strategy/archetype-categories.html)
- [VEKN: How do I build my first deck?](https://www.vekn.net/what-is-v-tes/349-6-how-do-i-build-my-first-deck)
- Gregory Williams, "Basic Concepts in Deck Construction", linked from the
  VEKN page. Not read: the copies found are scanned PDFs.
- "Happy Families", linked from the VEKN page. Not read: the original
  host no longer resolves.
- The V5 rulebook, p. 14 (deck construction) and p. 4 (crypt groups),
  as already cited in `docs/deck-builder-design.md` §9.

---

## §11 Phase 2b: choosing a theme (owner-approved, built 0.11.82)

**The request (owner, 2026-11-28):** on the guide's first step, offer
buttons naming the common deck themes, all of them if the list is short.
Once a theme is chosen, a **Card suggestions** button shows that theme's
key cards in the card search on the right. Key cards only, never a whole
deck.

### §11.1 The themes

There is a short list: Codex of the Damned sorts every deck into **six**
archetypes, and the guide's first step already teaches them (§9 decision
6). The buttons are those six, in the lesson's order: **Bleed**, **Vote**,
**Wall**, **Rush**, **Combo**, **Toolbox**.

Players also use narrower labels that are not separate archetypes: "stealth
bleed" is a Bleed deck, "weenie" is a crypt of many small vampires that can
run any plan, and an ally deck ousts by whichever way its allies act. The
owner asked for four of them as a second row of buttons (§11.6):
**Stealth bleed**, **Allies**, **Weenie** and **Bounce**.

**Measured, none has key cards of its own** (4,682 full TWDA decks, the
§11.2 floors):

| Label (test) | Decks | What the key cards were |
| --- | --- | --- |
| Stealth bleed (a Bleed guess, 15%+ stealth cards) | 2,441 | The Bleed list again: 10 of its top 10 |
| Weenie (crypt average capacity 4 or less) | 614 | Generic: Delaying Tactics 43%, Carlton Van Wyk 33%, Fame 29% |
| Allies (8+ Ally cards) | 502 | Tangled with Imbued decks: The Unmasking 86% |
| Bounce (5+ cards whose text redirects a bleed) | 18 | Imbued cards: the text test caught Conviction cards |
| Star vampire (5+ copies of one vampire) | 836 | Generic: Wider View 36%, Enkil Cog 32% (not offered) |
| Power bleed (bleed bonus without stealth) | 59 | Mostly Animalism (not offered) |

So a narrower label's suggestions are **the cards that do what it names**,
most played by winners first (owner, 2026-11-28): `doesTheme` in
`deckadvice.ts`.

- **Stealth bleed:** library cards whose text adds stealth or bleed (the
  `stealth` and `bleedBonus` markers).
- **Allies:** Ally cards.
- **Weenie:** vampires of capacity 4 or less, from the groups the crypt can
  still use (one either side of a one-group crypt, the two of a two-group
  crypt, p. 14). The only theme that suggests crypt cards.
- **Bounce:** cards whose text says "Change the target of the bleed", "is
  now bleeding" or "bleed is redirected". Case matters: Narrow Minds and
  Contingency Planning, which punish a bounce, say "cards that change the
  target". Cards that mention imbued are left out. It finds ten, Deflection
  and Redirection among them.

### §11.2 Where the key cards come from

They are **measured from the TWDA**, the same snapshot phase 3 uses, rather
than written by hand. A library card is key to a theme when, among the
winning decks the archetype guess is **sure** about:

- it is in at least **15%** of that theme's decks, and
- it is there at least **1.5 times** as often as in all winning decks.

Ranked by the first number. The lift floor is what keeps Blood Doll and
other cards every deck plays off every list.

Measured on 4,682 full decks (top ten each; * = not in this player yet):

| Theme (sure decks) | Key cards |
| --- | --- |
| Bleed (1,979) | Govern the Unaligned 40%, Lost in Crowds 38%, Faceless Night 34%, Elder Impersonation 31%, Swallowed by the Night 31%, Cloak the Gathering 29%, Spying Mission 24%, The Coven 24%, Foreshadowing Destruction 20%, Perfectionist 20% |
| Vote (142) | Kine Resources Contested 94%, Voter Captivation 75%, Majesty 65%, Information Highway 65%, Bewitching Oration 65%, Banishment 53%, Awe* 49%, Conservative Agitation 45%, Parity Shift 44%, Disputed Territory 39% |
| Wall (373) | Telepathic Misdirection 82%, Powerbase: Montreal 76%, The Rack 74%, Eagle's Sight 74%, Smiling Jack, The Anarch 66%, Eyes of Argus 65%, Enhanced Senses 64%, My Enemy's Enemy 63%, Vessel 58%, Bowl of Convergence 56% |
| Rush (70) | Taste of Vitae 84%, Pursuit 81%, Bum's Rush 81%, Fame 69%, Blur 63%, Psyche! 61%, Sideslip 49%, Blood Doll 43%, Haven Uncovered 41%, Tension in the Ranks 41% |

Bleed's percentages are lower because Bleed is 42% of all winners: its
cards are common everywhere, so fewer clear the lift floor.

**Toolbox and Combo get no list.** Toolbox is never a sure guess, and the
528 decks guessed as Toolbox share no core: their top cards (Second
Tradition: Domain 36%, Taste of Vitae 35%, Fame 33%, Parity Shift 27%) are
pieces of the other four themes. Combo is never guessed at all
(`guessArchetype`), and
what makes a combo is which cards work together. For these two, **Card
suggestions** shows **Often played with this deck** instead, which is
exactly that measure, once the deck has cards in it.

### §11.3 The lists lean toward the clans that won

The Wall list is mostly Auspex, and the Rush list mostly Celerity, because
those clans won most of those decks. So the suggestions use the builder's
existing **crypt filter** (0.11.11, widened in 0.11.13), and opening the
view turns it on (owner, 2026-11-28). Once the crypt has vampires, cards it
can't play drop out, and an empty view says how many were hidden
(0.11.80); with an empty crypt the filter hides nothing. Each archetype
keeps up to **40** key cards, and the view shows the first **20** that pass
the filters, so a hidden card lets the next one in.

As built, the lists are shorter than 40 where the floors bite: Bleed 13,
Wall 33, Rush 26, Vote 38. Bleed is short because Bleed is 42% of all
winners, so few of its cards are played 1.5 times as often as everyone's.

### §11.4 What the buttons do

- **The theme buttons** sit on the guide's first step, under the lesson:
  the six archetypes, then a **Narrower** row of four. One can be chosen at
  a time; clicking it again clears it. Under them, a line says which theme
  you chose and, for an archetype, whether the deck already looks like it
  ("You chose Bleed: ... So far it looks like a Vote deck.").
- **Card suggestions** appears once a theme is chosen. It puts the search
  on the right into the suggestions view: a banner says what the list is
  and has a **Show all cards** button, and the results are the theme's
  suggestions and nothing else, in a **Suggested order** sort that only
  this view offers. Any other sort reorders the same cards, and the other
  filters, the pages and the hover preview keep working.
- Cards already in the deck are left out: these are cards to add. So adding
  one lets the next one in.
- The builder's **In this player** filter starts on **Playable here**, so
  cards this player can't deal yet are hidden like everywhere else in the
  builder; set it to **Any** to see them, badged.
- Nothing is added to the deck by itself. A theme never changes legality,
  never locks **Next**, and never changes which norms the tips use: the
  tips keep holding the deck to what it looks like, not what was chosen.
- Library cards only, except **Weenie**: a key vampire depends on the clan
  and the crypt grouping rule (p. 14), as the affinity list already
  assumes (§9.3).
- Opening, pasting, starting or closing a deck closes the view.

### §11.5 Where it lives

- `src/ui/deckthemes.ts`: the ten theme names, the narrower labels' words,
  and `findTheme`. Its own module with no imports, because the draft reads
  it and `deckadvice.ts` already imports `deckbuild.ts`.
- `scripts/build-deck-norms.mts` adds a `themes` table to
  `src/cards/deck-norms.json`, one line per archetype: up to 40
  `[cardId, percent]` pairs. Without the snapshot, the script keeps the
  committed file, `themes` included, as it already did.
- `src/ui/decknorms.ts`: `themeKeyCards(decks)`.
- `src/ui/deckadvice.ts`: `themeSource`, `doesTheme` and
  `themeCandidates`, the one place a theme's suggestions are worked out.
- `src/ui/deckbuild.ts`: `DeckDraft.theme`, written as a `Theme: Bleed`
  line beside `Half deck: yes` and read back by `parseDraft`. `importDeck`
  ignores every line that does not start with a number, so the game never
  sees it. Choosing a theme changes the deck's text, so Close asks to save.
- `src/ui/cardsearch.ts`: `CardQuery.onlyCards` (ids and how many to keep)
  and the `suggested` sort, so the view is an ordinary search.
- `src/ui/shell.ts`: the buttons, the banner and the view, added to the
  query in `builderQuery`, the one place the builder's query is made.
- `tests/ui/deckthemes.test.ts`.

### §11.6 The owner's answers (2026-11-28)

1. **The themes:** the six archetypes **and** narrower labels. After the
   measurement in §11.1, the owner chose all four offered: Stealth bleed,
   Allies, Weenie and Bounce.
2. **Their suggestions:** the cards that do what the label names, ranked
   by how many winning decks play them, rather than hand-written lists.
3. **Toolbox and Combo:** keep both buttons; their suggestions are "Often
   played with this deck", so they need some cards in the deck first.
4. **The crypt filter:** yes. The view turns it on.
5. **Remembering the theme:** saved with the deck.

### §11.7 The list is taken once, 35 cards (owner, 2026-12-06, 0.12.02)

The owner reported that adding a suggested card brought a new one into
the search every time. That was by design: the list was derived on every
read and left out cards already in the deck, so the 21st card slid in.
The owner asked for the top 35 and no more.

- `THEME_SHOWN` is 35, and the list is **taken once**, when the view
  opens: `freezeSuggestions` (`cardsearch.ts`) keeps the first 35 the
  filters let through, best first, and the screen holds them
  (`suggestFrozen`).
- **Adding cards never brings a new card in.** In 0.12.02 a card you
  added stayed in the list. Since 0.12.03 (owner, 2026-12-06) **it drops
  out**, leaving a gap that nothing fills: `suggestionsShown` hides the
  deck's cards from the frozen list at every read. The frozen list keeps
  the card, so taking it out of the deck puts it back in its place. More
  copies are added from the deck column.
- `suggestionsKey` says when to take it again: a change of theme, text,
  filter or tab. The crypt scope and "Only vampires that can play my
  cards" count as on or off only, because their contents grow as cards are
  added. The sort only reorders. Opening the view again (the **Card
  suggestions** button, or the Theme suggestions box) and opening another
  deck take a fresh list.
- **An empty list is not kept.** Toolbox and Combo suggest nothing until
  the deck has cards; keeping "nothing" would leave the view empty after
  the first card. Once they have something, it is kept like any other.
- The banner says so: "A card you add leaves this list, and no new one
  takes its place: open the suggestions again for a fresh one."
