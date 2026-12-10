# VTES Platform — Project Memory

> **This file is only what is BINDING and what is TRUE.** It is sent with
> every request, so every line here is paid for on every turn.
>
> **SIZE RULE (binding, 2026-09-17).** Wave post-mortems, per-card
> narrative and mechanic detail go in the wave's own `docs/*-design.md`
> and in `docs/pool-widening-design.md` §6 — **never here.** This file
> carries rules, current counts and pointers. It was rewritten on
> 2026-09-07 after growing to 6,382 lines of stale wave history, and
> trimmed again on 2026-09-17 after the bucket table and the lessons had
> re-grown by half. When you finish something, **update** the status and
> the queue rather than appending to them. If a section is getting longer
> every wave, it is in the wrong file.
>
> Old copy: `docs/project-memory-archive-2026-09-07.md`.

## What this is

A browser-based platform for **Vampire: The Eternal Struggle** (VTES, 5th
Edition) with **AI players that fill empty seats**. Desktop browsers only.

Non-commercial fan project under Paradox Interactive's **Dark Pack**
agreement — **never add monetization**, and keep the Dark Pack attribution
in the UI. Card data and scans come from **KRCG** (static.krcg.org,
official VEKN data, used with permission).

**Rules source of truth:** the official V5 rulebook PDF at
`..\Vampire The Eternal Struggle Fifth Edition rulebook ENG.pdf` (one
folder above the repo). Read it rather than guessing; its text layer
extracts cleanly with a ~40-line Node script using only `zlib`. Verified
sequencing citations: `docs/impulse-design.md` §10. **When card text
contradicts the rulebook, card text wins** (the Golden Rule, p. 16).

## Scope (locked)

- **Library** = the **V5 product line** (`config/v5-sets.json`: 7 KRCG
  sets) **plus any legacy card that has been implemented.** A legacy
  library card is admitted by `config/supported.json` alone — for the
  library, "implemented" and "may be in the pool" are the same question
  (`docs/pool-widening-design.md` §6).
- **Crypt** = the V5 sets **plus the clans opened ONE AT A TIME** in
  `config/crypt-groups.json` (`open: [{ clan, groups }]`, owner ruling
  2026-11-08 — a bare group list opened every clan at once). Open today:
  **Toreador antitribu groups 4–5** (wave 115), **Nosferatu groups
  4–5** (wave 116), **Ventrue groups 4–5** (wave 117), **Tremere
  groups 4–5** (wave 118), **Toreador groups 4–5** (wave 119) and
  **Tremere antitribu groups 2–4** (0.11.88, for Bundle B; 27 whole
  vampires; Keith Moody added in 0.11.98, the bundle's last) and
  **Brujah antitribu groups 2–4** (0.11.99, for Bundle C; 11 whole
  vampires at opening). Ask before opening each.
- **Widening is a PIPELINE, not a switch** (`docs/pool-widening-design.md`).
  Opening a group admits only vampires that are already whole — the
  builder gates on it, so the pool can never get ahead of the card waves.
  A 2026-09-08 widening to 1,680 crypt cards was rolled back because it
  admitted 1,104 inert abilities; the gate is what stops that recurring.
  To widen: implement a clan's abilities, open its groups,
  `npm run cards:registry`.
- `data/vtes-raw.json` already holds all 4,149 KRCG cards, so every
  widening is a config edit plus a rebuild — no network fetch.
  **Never widen without the owner's say-so.**
- **The crypt is cheap to ADMIT and not cheap to FINISH.** An
  unimplemented crypt ability is reported as inert rather than blocking
  the deck, which is exactly why the gate exists rather than being left
  to judgement.

**ALL COUNTS ARE DERIVED.** Re-read them from `data/registry-report.txt`
(library / crypt / total / supported) and `docs/card-status-by-set.md`
(what is left, by bucket). Never trust a count written in a doc.

---

## Architecture principles (settled — do not relitigate)

1. **Headless engine.** `src/engine/` is pure TypeScript: no DOM, no
   networking, no rendering. It runs in Node for tests and batch AI.
2. **Deterministic + event-sourced.** All randomness through a seeded RNG.
   Game = initial state + command sequence. State fully serializable.
   This is what makes replays, reconnection, undo and reproducible bugs
   work.
3. **The impulse/window system is first-class.** VTES sequencing (impulse
   order, block-attempt states, "as played" windows, wakes) is an explicit
   state machine. The loop is: compute whose decision → compute legal
   options → ask that seat's Agent → apply → repeat. Cards register
   handlers into windows; **cards are never special-cased into the loop.**
4. **Legal-move generator.** The engine always knows every legal option at
   every decision point. The UI renders only these; AI chooses only from
   these; the multiplayer host validates client intents against these.
5. **Agent interface.** `Agent.decide(decisionPoint, legalOptions,
   playerView, masked?)`. Humans and AI implement the same interface.
   `playerView` is a masked view — the hidden-information boundary.
6. **Cards as data + primitives.** A vocabulary of parameterized effect
   primitives; most cards are data referencing primitives, with a bespoke
   tail behind the same interface.
7. **Transport seam.** The UI never touches the engine. `GameTransport` is
   `decision()` / `view()` / async `choose(id)` / `onChanged(cb)` /
   nullable `history`. `LocalTransport` serves hotseat, bots **and the
   multiplayer host**; `PeerTransport` swaps in with no UI change.

---

## Status

**Phases 1–7 are COMPLETE.** Data pipeline, rules kernel, the V5 card
pool, the play UI, AI v1 + batch simulation, PeerJS multiplayer with lobby
and room codes, and the deck importer (32 precons; 18 playable as
printed — the rest are New Blood starters, half decks by design, offered
in the chooser labelled and exempt from p. 14's two minimums BY SEAT).

**The card pool is WHOLE — every card in it does everything it prints**,
asserted over the whole registry by `tests/cards/no-partial-cards.test.ts`.

- **Library: 100% of what is admitted** — the V5 sets plus the legacy
  cards taken by the waves. Growing every wave.
- **Crypt: V5 plus the opened clans.** Some print an ability and have an implementation;
  the rest print none and need none. Both kinds are whole; there is no
  third kind.
- **Fourteen library cards are whole-but-inert**: their printed clan icon
  names a clan no vampire in the pool has (seventeen until the Brujah
  antitribu opening made three live, 0.11.99). **The owner ruled to KEEP
  them** (2026-11-29, `docs/plain-allies-design.md` §0); each goes live
  the day §7 opens a clan that can play it. A NEW inert card still stays
  out, with one owner exception: Mistaken Identity, for Sabbat War Brujah
  antitribu (2026-12-03). **Discipline masters are never left out as
  inert** (owner, 2026-12-03: "Stop leaving disciplines out"): build each
  as soon as the engine can (`docs/data-cards-plan.md` §7).
- `docs/partial-support.md` is the ledger of cards with a known-missing
  clause. **Its "needs engine work" table is empty**, there are no
  `// PARTIAL:` markers in `cards.ts`, and the cut and blocked lists are
  empty.
- **`docs/card-status-by-set.md` is the whole picture** — every one of the
  4,149 KRCG cards by set and state, the 32 V5 precons with their
  implemented % and whether each is playable as printed (two different
  questions), and the 49 legacy precons as a REPORT that admits nothing.
  It is **GENERATED**: regenerate it in the same pass as any card wave
  (`node scripts/card-status-by-set.cjs > docs/card-status-by-set.md`) and
  never hand-edit its numbers.

**Everything plays.** `npm run play` deals a real game from real decks;
bots fill any seat; two people can play over a room code.

**Keyboard shortcuts** landed 0.11.19 (`src/ui/keybinds.ts`): a key only
ever `.click()`s a button already on screen. The menu's Profile button is
now **Settings** (tabs Profile / Bots / Controls); the table's Settings
dialog has General / Controls.

**Green baseline: 407 test files, 5139 tests** (0.12.61), with `npm run typecheck`,
`vite build` and `npm run simulate` all clean. If a fresh session sees
fewer, something regressed.

**Saved games and default bot names** landed 2026-09-09
(`docs/saved-games-design.md`): named slots plus a **Last game** slot the
table rewrites every turn, loadable from there or from a `.json` file. A
save records **which seats were bots** (`SavedGame.botSeats`) **and how
each one was playing** (`botPlaystyles`, added 2026-09-19). Since 0.12.02
they are under the menu's **Load a game** (tabs Saved games / Backup),
no longer in Settings.

**Backups and autosave** landed 0.11.75 (`docs/backup-design.md`): Load a
game → Backup (Settings until 0.12.02) downloads/loads one file holding **every `vtes-` localStorage key**
(by prefix — a new store must use it; `tests/ui/backup.test.ts` enforces
it), and autosaves it to a chosen file every N minutes on Chrome/Edge. A
browser cannot be asked whether it was cleared; §3 lists the three signals
it does have.

**The DECK ADVISOR, phase 1,** landed 0.11.76 (`docs/deck-advice-design.md`;
owner's answers in §9.1): a fourth builder panel, "How could it be
better?", fed by `src/ui/deckadvice.ts` (pure measures and exact odds),
`config/deck-advice.json` (hand-written cited tips) and
`src/cards/deck-norms.json` (GENERATED by `scripts/build-deck-norms.mts`,
chained into `npm run cards:registry`; built from the TWDA since 0.11.79).
A tip never changes legality. A **Tips** switch tops the Deck Builder.
Checked on screen and fixed in 0.11.77 (§7 item 1): a tip can skip
archetypes (`unlessArchetype`). **Phase 2, the guided build,** landed
0.11.78: six steps as data (`steps` in `config/deck-advice.json`), a
**Tutorial guide** switch, and the question on **Start from scratch**.
**Phase 3, the TWDA norms,** landed 0.11.79 (§7 item 3): per-archetype
thresholds, popularity, affinity, an **Often played with this deck**
list and sort, and the §9.2 age cautions. The snapshot
`data/twda-raw.json` is gitignored (`npm run cards:twda` fetches it);
**without it the norms script KEEPS the committed TWDA norms**, so a card
wave's `cards:registry` cannot quietly revert them to the precons'.
**0.11.80**: an empty search names what the crypt filter hid, as it
already did for **In this player** (`hiddenCounts`).
**0.11.81** (`deck-builder-design.md` §18–§19): saved decks as TILES
(the first vampire's scan, by the one `byCryptOrder`), grid/list
remembered per tab under `vtes-deck-tiles`; Build a deck reordered, with
the lobby's precon folds (`preconSetsMarkup`) and **Paste a deck** in
place of My decks' paste box; full-width screen; a click toggles one
item in the advanced lists. **"Save successful"** (`notice.ts`, on
`document.body`) follows every CLICKED save and download, never the
automatic ones.
**0.11.82** (`deck-advice-design.md` §11): the guide's first step has
**theme buttons** (Codex's six plus Stealth bleed / Allies / Weenie /
Bounce, `deckthemes.ts`), saved as a `Theme:` line in the deck text, and
**Card suggestions** puts the builder search into a view of that theme's
cards (`CardQuery.onlyCards`, `themeCandidates`). Since 0.12.02 the view
holds 35, taken once when it opens (`freezeSuggestions`, §11.7): adding
cards never brings new ones in, and since 0.12.03 a card added drops out
(`suggestionsShown`). Archetype lists are
measured (`themes` in the norms file); the narrower labels measured no key
cards of their own, so they list the cards that DO the thing.
**0.11.83** (`deck-builder-design.md` §20): a **Theme suggestions** box in
both Advanced searches (`CardQuery.theme`, only a search); the Build tab's
filters reflow; **Only vampires that can play my cards**
(`CardQuery.vampiresFor`) beside **Only cards my crypt can play**, both in
the Advanced search row, and Clear filters clears them; a draggable
divider (`vtes-deckbuilder-split`); discipline lines under CRYPT and
LIBRARY in copies, with a crypt-vs-library table (`disciplineTable`; a
library card's levels come from `[dom]`/`[DOM]`, p. 6); three new balance
tips (superior, unused, lopsided).
**0.11.84** (`deck-builder-design.md` §21): a **SIDEBOARD** under the
MAIN DECK (S and M move one copy; crypt and library both) and a
collapsible **Description** under the name, both in the deck TEXT as
`SB:` and `Description:` lines. `importDeck` never deals a sideboard: it
skips `SB:` lines and stops at a `Sideboard` header. The sideboard is a
second bag (`DeckDraft.sideboard`), so nothing that judges a deck reads it.
**0.11.85** (`deck-builder-design.md` §22): KRCG's discipline ICONS in
front of discipline names: the card detail (superior where the card
prints it), the CRYPT and LIBRARY discipline lines, the crypt table and
the "can't play" list. `src/ui/discicons.ts` is the one builder: a CSS
mask in the text colour, because the SVGs are `currentColor`. A `<select>`
option and a tooltip can't hold an image; §22.3 lists what has none.

**The DECK BUILDER** landed 0.11.07 (`docs/deck-builder-design.md`): a
fourth menu item (its button and title read **Library** since 0.12.02;
the code still says deckbuilder) that now owns the deck library and the importer (moved
off Profile, which keeps a pointer), the **deck builder** (0.11.09; the
panel was a reserved placeholder until then), and a **search over all
4,149 cards** badged by state (since 0.12.60: Fully built / Hand
playable / Not in the player / Out of scope). `src/cards/catalog.json` is a
SECOND GENERATED FILE beside the registry — all cards, browsing data only,
built by `scripts/build-catalog.mts`, which `npm run cards:registry` now
chains so the two cannot drift. It is **lazily imported** (3.2MB, its own
chunk) and the engine must never import it. **0.11.08** made the screen
three tabs (My decks / Build a deck / Card search — one body DRAWN, not
three hidden) and paged the search at 30, 50, 75 or 100 a page.
**0.11.09 built the BUILDER** (§9): start from a precon or from scratch,
deck left and the same search right. A draft is a **bag of counts** that
serialises to the text `importDeck` already reads, so a built deck needs
no new plumbing — tested through the real importer, not asserted.
Reopening one uses `parseDraft` against the CATALOGUE, never
`importDeck`, which would delete the unimplemented cards the builder
exists to warn about. **Three deck-construction rules it refuses to
invent** (p. 14, read from the PDF): no per-card copy limit, no crypt
maximum, and a duplicated unique is the rulebook's own "CAUTION" rather
than illegal. **"Banned" appears nowhere in the rulebook** — it is a VEKN
tournament restriction and is labelled as one. **0.11.10 lets you BUILD
a half deck** (§10): the declaration lives in the deck TEXT (`Half deck:
yes`, read by the one `findHalfDeck`), because `halfDeckSeats` matched
only `kind: "precon"` — so waiving the minimums in the builder alone
would have made half decks buildable and unseatable. **0.11.11** adds a
discipline SCOPE to the builder search (off the vampires, never their
clans; an empty crypt switches it off), names deck cards no vampire can
play, gives capacity/cost asc-desc, and fixes the page jumping to the top
on every add — `paint()` rebuilds `.shell`, which IS the scroller, so it
now saves and restores scroll (`SCROLL_KEEPERS`). **0.11.12** lets Save
overwrite (`replaceDeck`, which keeps the deck-s place and created date
where delete-then-save would not): re-saving a deck you had opened FAILED
outright before, because `saveDeck` refuses any name in use. It asks
first, except when saving the deck you opened under its own name.
**0.11.13** widened the builder scope filter to CLANS and SECTS as well as
disciplines. Two traps, both recorded in `docs/deck-builder-design.md`
§13: a clan icon on a MASTER is not a requirement (179 of them carry
one), so the catalogue has `requiresClans` separate from `clans`; and a
library card sect requirement is PARSED from text at build time, anchored
to a sentence-initial "Requires" so it cannot read a description or a
negation as a rule. **0.11.14** lets you READ a saved deck from My decks
(grid or list, plus Edit, which reuses openSavedDraft so Save still
overwrites): one deckCardsMarkup renderer serves the viewer and the
builder, differing only in view and editable. **0.11.16**: every save that
replaces a saved deck asks (reversing 0.11.12-s self-save exemption), and
the builder-s two columns scroll independently (both in SCROLL_KEEPERS).
**0.11.17**: Close asks Save/Close when the draft differs from its
baseline TEXT; the badge tooltips and status sentences are gone; the
table-s hover preview runs on every Deck Builder tab, reading the
CATALOGUE by data-zoomid, bound once in the constructor (see §16).

**Only runtime dependency: `peerjs` ^1.5.5.**

### The queue

1. **PHASE 9 — PUBLISH.** Groundwork done and verified
   (`docs/pages-design.md`). The banner is now a 559 KB WebP with alpha
   (0.11.87, §3), so first paint is about 2.5 MB. Deploying is the
   owner's act; nothing in the tree publishes by itself.

2. **PHASE 8 — widen the pool beyond V5** (`docs/pool-widening-design.md`).
   **The LIBRARY is widening one implemented card at a time; the CRYPT
   one clan at a time** (owner chose library AND crypt, 2026-11-08). Wave
   115 made Libertine Ball the first legacy precon at 100%; **a legacy
   precon joins the chooser only at 100%** (owner ruling 2026-11-08,
   0.11.65, `libertine-ball-design.md` §5). The config split, the crypt group
   rule, the sect/title fixes and the ambiguity-resolving deck importer
   all landed. **Widening is downstream of card work:**
   - **§6 — the library, IN PROGRESS.** Three tranches in order: **T1**
     no discipline, **T2** only disciplines the V5 crypt already has,
     **T3** a legacy discipline. The library comes first because the
     nearest crypt cards carry legacy disciplines nothing in the pool yet
     requires.
   - **§7 — the crypt abilities.** Clan-by-clan waves, each of which lets
     its clan's groups be opened in `config/crypt-groups.json`. Over a
     thousand legacy vampires print an ability with no implementation; a
     few hundred print none and enter free the day their group opens.

   **What is left, by bucket:** re-derive from
   `docs/card-status-by-set.md` (regenerate it with
   `scripts/card-status-by-set.cjs`). Buckets, largest first: Master,
   Action, Political Action, Equipment, Ally, Action Modifier, Reaction,
   Event, Combat, Retainer, mixed types. **Conviction is out of scope**
   (imbued-only, no engine model).

   **For what a bucket's last waves did and what they found, read
   `docs/pool-widening-design.md` §6** — it has a section per wave, newest
   first. Do not duplicate it here.

   **If a family needs an ability the engine does not have, BUILD IT**
   (owner rule, 2026-09-12). A missing mechanic is not a reason to defer a
   batch of cards. Deferring stays right for a card that is *inert* (§0)
   or whose clause the pool cannot express at all.

   **Sequence by MECHANIC, never alphabetically.** A wave is a family
   sharing a primitive — that is what makes one new primitive pay for four
   or five cards and what makes the negative-space tests meaningful.

   **WAVES TARGET THE INCOMPLETE PRECONS (owner rule, 2026-11-08).** Pick
   each wave's family from cards in the precons below 100% in
   `docs/card-status-by-set.md` (all 32 V5 precons are whole, so this
   means the "Precon decks outside V5" table). Cards outside those decks
   join a wave only when they share its mechanic. The mechanic rule above
   still decides how a wave is grouped. **`docs/precon-bundles-plan.md`**
   (2026-11-25) groups the unfinished decks into clan BUNDLES that share
   cards and one clan opening, plus a cross-bundle commons wave. **Order
(owner, 2026-12-03): waves D2 then D1 (`docs/data-cards-plan.md` §6),
then the rest of Bundle C, then Bundle F (Malkavian), then D and E.**
D2 (0.12.01), D1 (0.12.02) and the Chimerstry and Necromancy masters
(0.12.03) are built. **Two sessions then numbered in parallel and were
merged at 0.12.58:** the card-wave session built Bundle C wave 134
(0.12.04, superseded), Abombwe and Agent of Power (D3, 0.12.05) and
Bundle C waves 135 (0.12.07) and 136 (0.12.09); this one built
`meialua-ideas-design.md` phases 1–4 (§4.6 finished 0.12.28–0.12.30),
Bundle C wave 134 (0.12.34, the build kept), and hand play
(`hand-play-design.md` §9): steps 1–5 (0.12.31–0.12.46), the §9.7 rules
refused vampires wait for (0.12.47–0.12.54), and step 6 (§9.8) so far:
equipment and retainers (0.12.55), masters that stay in play (0.12.56),
events (0.12.57), self-placing action cards (0.12.59, 14 dealt),
political actions put in play by their referendum (0.12.61, 8 dealt:
Crusades and a Praxis Seizure through the built factories' spec; action
modifiers, reactions and combat cards that stay in play still wait). The Library's card states (badge
and filter: Fully built / Hand playable / Not in the player / Out of
scope, `src/ui/cardstate.ts`, `deck-builder-design.md` §23) landed
0.12.60. **Next (owner, 2026-12-07; 2026-12-09: finish step 6 first):
the rest of step 6, then step 7, then Meia Lua phases 5–8 (8.1–8.2 wait on
KRCG's permission for the rulings text). Bundle C wave 137, and Bundles
F, D and E, are built in the SEPARATE card-wave session.**

3. **AI.** Weight-tweaking is exhausted, demonstrably
   (`docs/richer-options-design.md` §5–§8). A search agent exists, is
   guarded, and is **not better yet**; the unsolved part is the VALUE
   FUNCTION, then modelling an opponent's reply — which needs sampling
   their hidden cards and is always a guess, because deck lists are
   private.

   **Weight-tweaking being exhausted is not the same as the policy being
   finished.** Eleven changes were designed on 2026-09-18 and **none are
   built** — index and build order in
   `docs/ai-improvements-roadmap-2026-09-18.md`. They are about
   INFORMATION the projection throws away, not about weights: the
   headline is that `viewFor` never projected the referendum frame, so
   the bots vote **FOR 70, AGAINST 0** — measured — including on
   referendums that oust them. Plus **bot playstyles** (owner request,
   same date): Balanced / Bruiser / Turtle / Politician, attached to the
   precons, overridable per bot in Profile, never labelled in the UI.
   **The three gating decisions were TAKEN on 2026-09-18** (roadmap
   §"The three gating decisions"): a referendum primitive **declares
   whether it burns or gains**; the styles are **Balanced / Bruiser /
   Turtle / Politician**, fixed as stored values; a **save records each
   bot's playstyle**. Nothing gates the build order now.

   **Item 0 is BUILT (0.10.66):** `config/playtest-decks-politics.json`
   (Toreador / Ventrue / Nosferatu, generated from the precons),
   `npm run simulate:politics`, and `tests/ai/politics-table.test.ts`.
   **4.5× the referendum density** of the default table, which is
   untouched and still the default so old measurements stay comparable.
   It immediately falsified a claim in its own design doc — see
   `ai-vote-scoring-design.md` §2.1.

   **Item 1 is BUILT (0.10.67):** `PlayerView.referendum` is projected
   like `action`/`combat`, and **every political action declares which
   way it moves pool** (`referendumPolarity` in `compile.ts` is a
   `Record` over the `ref*` kinds, so a new primitive is a compile error
   until it declares; `CardSpec.referendumEffect` covers the bespoke
   tail). A generic per-seat parse of the TERMS was built and **cut** —
   Parity Shift takes pool off the *chosen* seat and gives it to the
   *allocated* ones, the reverse of an allocate-burn, so the same key
   carries opposite signs on different cards
   (`ai-referendum-view-design.md` §5.1). Signing the pool needs per-card
   knowledge and moved to item 3.

   **Item 2 is BUILT (0.10.68):** `src/ai/seats.ts` is the one ring walk
   — `preyOf`, `predatorOf`, `relationTo`, `relations` — structural over
   both a `PlayerView` and a `GameState`, so `heuristic.ts` and
   `search.ts` can no longer drift. **The policy has a `predatorOf` for
   the first time.** No behaviour change; it is measured through its
   consumers.

   **Item 3 is BUILT (0.10.69) — the bots vote properly now.** The 70/0
   is gone: 20 games gives **FOR 26 / AGAINST 44** on the default table
   and **FOR 82 / AGAINST 60** on the politics one, plus directed grants
   left unspent when they push the wrong way. The scorer prices the
   referendum by seat relation and takes the side of the price, with an
   oust cliff that reads the NET delta (a card can name one seat as both
   beneficiary and victim). **Limit worth knowing: only 9 of the 22
   pool-moving political actions name seats in their TERMS**; the other
   13 charge the table from the board and still fall back to a weak
   prior (`ai-vote-scoring-design.md` §5.1).

   **Item 4 is BUILT (0.10.70):** a bot now AIMS its own referendum
   instead of answering the terms in offered order. The engine backfills
   `chooseTerms.perSeat` centrally (the `answerChoice.card` treatment),
   `resolvePerSeat` moved to `state.ts` so the view and the terms
   decision share one parse, and `scoreTerms` reuses the vote scorer's
   `poolWeight`/`oustWeight` so aiming and voting cannot disagree.
   Measured: 15 of 16 terms decisions priced, aimed at the prey; the one
   case that hits the caller is a heads-up table where the card forces
   it.

   **Item 5 is BUILT (0.10.71):** `VtesEngine.referendumDecided` answers
   "can any remaining vote change this" from public information (p. 28,
   ties fail), stamped on each vote as `castVote.decided`, and the policy
   now reads `o.toll` — which it never did — refusing to pay into a
   settled referendum. **One polling decision in five is already
   settled.** But **no tolled vote exists in either deck**, so the cost
   half is correct, tested and unreachable in a real game until a toll
   card joins the politics table (`ai-vote-economy-design.md` §5.1).
   **Item 6 is BUILT (0.10.72):** the AI reads `view.combat.range` for
   the first time — a grep for it used to return nothing. **16% of strike
   decisions happen at LONG range**, where a bare hand strike resolves to
   nothing (p. 29) and used to score highest on the list, lethal bonus
   included. It now loses to any alternative, and `useManeuver` is priced
   by whether it CLOSES rather than at a flat `playCard`. **No engine
   change was needed**: a weapon's strike arrives as a `useAbility`, so
   every `chooseStrike` with `strike: "hand"` is the bare one
   (`ai-combat-range-design.md` §5.1). Round-awareness in press was
   **deliberately not built** — the round is identical across the press
   options, so by the §8 law it cannot change an argmax.
   **Item 7 is BUILT (0.10.73):** `view.action` now carries `cardName`
   and a `political` flag, and a referendum is worth more to stop than a
   plain action card. **But it is UNREACHABLE on these decks** — 0 of 45
   political block decisions had a block that could succeed, because an
   undirected action has +1 stealth (p. 22) and nothing in these decks
   answers it. `blockCardEffect` was never reached either. The follow-up
   is a deck with INTERCEPT in it, not a policy change
   (`ai-block-action-value-design.md` §5.1). The actor-relation term (c)
   ships at **0** on the `influenceUnlocks` precedent: live (flips 12% of
   block decisions on one table, 0.3% on the other) but unvalidated.
   **Item 8 is BUILT (0.10.74):** choice frames are no longer answered in
   offered order. Two families are 98 of the 106 answerable choice
   decisions in 40 games — Smiling Jack's toll (pool vs blood: blood
   unless the vampire is at ≤1) and the p. 7 discard-down (shed the most
   redundant card, using the agent's own deck composition). The
   discard half **fired on 0 of 45 decisions at first**: it keyed off the
   backfilled card NAME, and a discard-down names its card by INSTANCE ID
   (`ai-answer-choice-design.md` §4.1). §3(c) is not built — 3 decisions
   in 40 games, and the one needing a polarity the frame lacks.
   **Item 9 is BUILT (0.10.75):** `SearchAgent` evaluates a vote at the
   TALLY. `settle` did not count a referendum as in flight, so a cast
   vote was valued *at the cast* and both directions looked identical.
   **The project's first OPPONENT MODEL** (owner ruling 2026-09-19,
   option c): other seats' polling decisions are modelled with the same
   policy formula, from a state **already redacted for the searcher** —
   so a modelled opponent is never better informed than the searcher, only
   less. Scoped to votes only; `SearchAgent` is still guarded and not the
   default, and **no strength claim is made**
   (`ai-vote-search-horizon-design.md` §5.1).
   **PLAYSTYLES ARE BUILT — SIX of them (0.10.80).** Balanced / Bruiser /
   **Stalker** / Turtle / Politician / **Builder** as `Partial<Weights>`
   overlays (`src/ai/playstyles.ts`). Stalker and Builder were added
   after re-deriving the precon assignment from what cards DO (effect
   families) rather than from card types: stealth-bleed is **seven**
   decks, not one, and six precons are mostly PERMANENTS and fitted none
   of the first four. Economy and damage-prevention were measured and
   rejected as clusters (`ai-playstyles-design.md` §9.3);
   `config/deck-playstyles.json` attaches one to each of the 32 precons;
   **`src/ui/botagent.ts` is the ONE place a bot is built** — a grep for
   `new HeuristicAgent` in `src/ui/` returns nothing. A dropdown beside
   each bot-name box overrides it, defaulting to "Default" = the deck's.
   **Nothing labels a deck with its style**, asserted structurally.
   `balanced` is `{}`, so the feature ships inert. **No strength claim**:
   no style has been benched (`ai-playstyles-design.md` §9.2).

   **Item 10 (ash heap) is CLOSED as measured-and-declined (2026-09-19),
   not skipped.** Its two proposed uses came out opposite ways: the terms
   tie-break flips **0 of 15** ties (dead), the block term flips 6–21%
   (live). It is still not built because **`PlayerView`'s ash heap is
   `{id, name}` with no card types**, so the AI cannot classify a
   discard without a registry — and putting one there is the second model
   of the pool every doc refuses. Building it means either a registry in
   `viewFor` or recording the type as a card enters the ash heap (the
   `CardInstance.capacity` pattern). Not worth it for a 6% flip rate in a
   function §8 measured as indifferent. **Revisit when a deck has real
   intercept**, or when a second consumer wants types out of the ash heap
   (`ai-ash-heap-reading-design.md` §5.1).

   **THE WHOLE 2026-09-18 SET IS NOW RESOLVED** — items 0–9 built,
   playstyles built, item 10 measured and declined.

   **Both follow-ups done (0.10.77).** The politics table is now
   generated from the precons **and then augmented**, so two rules that
   were correct-but-unreachable can occur: Alexander Silverson ×3 (a vote
   TOLL) took tolled vote decisions from **0 to 22 in 40 games**, and
   Oluwafunmilayo ×3 plus intercept retainers took viable political
   blocks from **0 of 45 to 2 of 41 — and the bot blocked both**, which
   demonstrates `blockPolitical` rather than arguing it. The cards being
   present is asserted statically (`ai-politics-bench-design.md` §7.3).

   **Combat range finished off (0.10.79).** A weapon now declares whether
   it REACHES (`weaponProfile.ranged`), the engine stamps it on the
   strike option, and the bot takes a gun at long range for a positive
   reason rather than by elimination. **`.44 Magnum` declared no weapon
   profile at all** — the flagship gun was the one weapon that could not
   say it reaches; fixed. Maneuvering now asks which range suits the
   minion: close when it cannot reach, **open when it is holding a gun**,
   stay otherwise (`ai-combat-range-design.md` §5.2).

   **CANDIDATE ITEM, now CONTESTED BY EVIDENCE: "the policy never plays
   its defensive permanents."** A permanent is scored at `playCard` (2)
   against a bleed at `bleedPrey` (12+), so bots rarely employ retainers.
   That was called a policy defect — but the **Builder** playstyle raises
   exactly that valuation, plays **+41% to +61% more permanents** and
   **does not win more** (`ai-playstyles-design.md` §9.4). Do not build
   on the original claim without re-testing it.

   **PLAYSTYLES ARE BENCHED (0.10.81), and none beats the default.**
   `npm run bench -- --style <name> [--against-style <name>]`. Control is
   a clean 0.000 VP. All five styles land INSIDE their margins on their
   own decks — and **all five are negative** (−0.021 to −0.125), which is
   a weak collective signal that hand-written styles are slightly worse
   than a default that is four rounds of measurement deep. They change
   BEHAVIOUR measurably; they do not change strength. Treat them as a
   feel feature, not a strength feature.

   **THE BOTS NOW WANT TO SURVIVE (0.11.06, owner request 2026-09-22):**
   `poolFloor` / `lowPoolThreshold` / `lowPoolCaution`, and **every
   playstyle states all three** (`ai-pool-preservation-design.md`). The
   policy had ONE brake — a cliff at 2 pool, on the PLAY path only — so a
   transfer, which is a pool spend the influence scorer knew nothing
   about, walked a seat on 4 pool down to 0 every turn. Now: a cliff on
   plays *and* transfers, a gradient above it (`lowPoolCaution=0` turns it
   off), taking counters BACK when at the floor, and two exemptions so
   thrift is not paralysis — a card that pays for itself, and a seat with
   nothing in play. Turtle floor 5 / threshold 14; Builder is the reason
   caution is a separate weight (watch early at 11, charge lightly at
   0.8). **No strength claim**: gradient-off vs on is −0.063 VP inside
   ±0.252. `SearchAgent` still prices pool linearly and is the follow-up.

---

## The lessons that keep paying (read these)

Distilled from ~60 card waves and several playtests. Each has bitten more
than once. **One line each on purpose** — the full story is in the design
doc named beside it.

### Before you build

- **READ THE RULINGS BEFORE CHOOSING THE TYPE, not after.** A near-miss in
  the TYPE is invisible to every test you would think to write — a boolean
  that should be a named value, a `+1 level` that should be `set to
  superior` (`cancel-in-combat-design.md`, `discipline-granting-equipment-design.md`).
- **A deferral is a claim about the code AS IT WAS — and so is a
  NON-deferral.** Five cut-list rows in eight waves named a blocker that
  had since been built. Check the tree before designing against a note;
  "it already exists" is a claim to CHECK, not to make. **And a recorded
  DEVIATION is a claim about the card POOL as it was** — admitting
  Unflinching Persistence expired one by itself (`armour-design.md` §4).
  **And "the engine has no such mechanic" is the same claim, inverted:**
  borrowed control already existed as `controlRevertsTo`, filed under a doc
  about ACTIONS, and a second model was three edits in before the first was
  found (`borrowed-minions-design.md` §1). Grep for the VERB the rule uses,
  not for the noun you would have named it. **And a card can be left out
  with no recorded reason at all** — Praxis Seizure: Washington, D.C. was
  the plain shape, missed because the full stop in "D.C." read as a rider
  (`title-riders-design.md` §1). Re-derive a family's exclusions from the
  TEXT, not from the ledger.
- **A card can be WHOLE and still be INERT, and the pool wants neither.**
  Before implementing a card that filters on a clan, title, sect, card
  type or DISCIPLINE, check the pool actually contains one (Tradition
  Upheld needs a Caitiff; Gangrel Justicar a Camarilla Gangrel; Mokolé
  Blood a Serpentis card — the V5 pool has none of the three). **Filter the
  candidate list FIRST**, before reading any card text: the V5 crypt's
  disciplines are exactly `ani aus cel dom for obf obl pot pre pro tha`, and
  a text search knows nothing about clan icons — four of wave 92's first six
  cards were inert (`stealable-locations-design.md` §1).
- **A CLAN ICON on a minion card is a REQUIREMENT (p. 10)** and KRCG's
  text does not repeat it. Registry `clans` non-empty on a minion-type
  card ⇒ `requiresClans()` non-empty. Masters are the exception.
- **The registry's clan names are not the card's** — and neither are its CARD
  names. Text says Assamite and Follower of Set; the registry says Banu Haqim
  and Ministry. KRCG prints "Hunt Club, The"; the registry says "The Hunt
  Club". A filter or a spec name spelled from the card text matches nothing;
  `supported.test.ts` is what catches the name
  (`blood-hunt-answers-design.md` §4).
- **A set derived from "the registry" has to name its card KIND.** A
  library card's clan is an ICON, not a vampire; the two sets stopped
  being equal when the legacy library arrived.
- **A parenthetical often DESCRIBES existing behaviour** rather than
  asking for new behaviour. Building to it is how a re-entrancy bug gets
  written. Five instances.
- **AN OPEN QUESTION PHRASED AS ACCOUNTING GETS AN ACCOUNTING ANSWER.**
  "Per seat or per vampire — the tally is identical" never mentioned that
  Protected District prints "votes AGAINST", so the sign-off could not
  see it. Put the card's sentence in the question
  (`polling-votes-design.md` §9).

### Tests that lie

- **Empty for the wrong reason.** A filter matching nothing, an empty
  option list, a zero — these look identical whether correct or broken.
  The fuzz **structurally cannot** see a too-permissive or too-narrow
  option list; only negative-space assertions catch it.
- **A GUARD CLAUSE IN A TEST IS A SILENT SKIP.** A fixture a test needs,
  the test BUILDS; what it cannot build, it asserts is there.
  (`threeSeatGame`'s uncontrolled region is empty, its
  `masterActionsLeft` is 0, and its LIBRARY is empty — so "drew nothing"
  and "owed nothing" look identical, which hid a whole card family
  replacing nothing for two waves. All three have passed a test for the
  wrong reason.)
- **WHEN EVERY CASE IN A TEST IS A NEGATIVE, the test is telling you about
  the FIXTURE, not the card.** A test with no passing positive has not
  tested anything.
- **An assertion about a total set is a hostage to every future change.**
  Pin the *reason*, not the count.
- **A card in the fuzz decks is not a card the fuzz can PLAY**, and a card
  it can play is not a GATE it can open. Tally what is actually OFFERED
  after a deck change. **The ten standing seeds are a regression guard,
  not a search** — widening to 120 seeds found two engine throws the ten
  never reach.
- **A green fuzz before and a red one after a deck change is usually a
  latent bug being dealt in, not a new one.** Read it as a report about
  the ENGINE first.
- **A walker that takes `options[0]` plays the board.** Test walkers must
  prefer `pass`, then `end`. And a fixture that sets blood to 0 has
  enabled a MANDATORY hunt (p. 21) — seven instances.
- **Measure before you design, and on more than one deck.** A measuring
  instrument needs a negative control (A vs A is a dead heat) *and* a
  positive one (a crippled policy loses), or "no difference" means
  nothing.

### Things that drift

- **One question asked in two places will drift.** Funnel through one
  helper. And when you add a RICHER record, re-point the readers of the
  poorer one. The block bars lived in `blockOptions` alone, so every FORCED
  block skipped them (`master-intercept-design.md` §1).
- **A TARGET OFFERED IS NOT A TARGET DELIVERED.** `targetRider` builds the
  options; a separate hand-written switch turns the chosen param into
  `params.targetMinion`. Teach only the first and every option enumerates
  perfectly while every payoff silently does nothing
  (`choosing-a-minion-design.md` §5).
- **A NEW `permanent` CLAUSE MUST BE ADDED TWICE** — to the destructure AND
  to the long negated guard that decides whether `addLocationAbilities`
  installs an enumerator at all. One of two means the card compiles,
  typechecks, enters play and offers nothing (`hunt-payouts-design.md` §5).
- **A SPEC FIELD WITH NO READER IS A PARTIAL CARD NO TEST CAN SEE**, because
  nothing fails when a field is merely ignored. `burnInUnlockPhase` was
  declared and never read, so Shadow Cloak never burned itself. When two
  clauses spell the same rule, make them call one helper
  (`hunt-payouts-design.md` §5).
- **When you add a hook to a FAMILY, re-read the SIBLINGS** — they were
  written at different times and they do not agree. Same for option
  enumerators (`meetsRequirements` has been forgotten four times), for
  the two put-in-play compilers, and for card FACTORIES
  (`praxisSeizure` was fixed; the Justicars beside it were not).
- **A hook that iterates `seat.permanents` does not exist for attached
  cards** — and every crypt ability is attached. Use `allEntries()`. **It
  is not only hooks:** an APPLY and a TALLY have had it too.
- **A RULE WELDED TO A CARD TYPE IS NOT SHARED, IT IS MERELY NEARBY.**
  `spec.weapon` compiled inside `compileEquipment`, though what a weapon
  does is a question about the ENTRY IN PLAY
  (`armed-mid-combat-design.md`).
- **A COMMENT CLAIMING "one place" is a claim to CHECK.** Rules inside a
  loop are not shared; a function is (`before-range-attachments-design.md`).
- **A VOCABULARY KEPT IN A REGEX IS A LIST NOBODY GREPS.** Adding a
  `vulnerableTo` outcome teaches three sites that read as a set — and a
  fourth, a regex spelling the verbs, three thousand lines away. When you
  add a case to a union, grep for a SIBLING's *value*
  (`blood-banking-locations-design.md`).
- **HALF-RIGHT IS THE WORST STATE FOR A BUG, because the obvious test
  passes.** Two Justicars contested their TITLES correctly and their CARDS
  not at all (`justicars-design.md`).
- **Machinery documented as general quietly does not apply to one case.**
  `onAnyUnlock`, `onBleedSuccess` and `onMasterPhase` each missed attached
  cards; `onActionAnnounced` fired one step early for its whole life;
  `onEnterPlay` never fired for a card that puts ITSELF in play on a
  successful action. The tell each time: that path emits the entry event
  by hand instead of going through the shared helper. **A printed action
  TYPE is the same trap:** Psychophagia printed "hunt action" and announced
  a `cardEffect`, so no hunt rule ever saw it (`hunt-success-design.md` §1).
- **A new call beside an existing one should copy its GUARDS before its
  shape.** The guards around a line are part of what that line means.
- **AN EVENT NO REDUCER READS IS A LOG LINE, NOT A STATE CHANGE.**
  `CardCanceled` was emitted and the cancelled card was filed nowhere, so
  it left the game, and every cancel since V5 did it
  (`out-of-turn-cancels-design.md` §5).
- **AN ENUMERATOR IN A WINDOW THAT RE-OFFERS NEEDS ITS OWN LATCH.** The
  unlock and master windows are asked until they are empty, so "you can
  do X" that consumes nothing observable is offered again the moment it
  is used — Shilmulo Tarot moved a whole library in one phase
  (`table-ux-2026-09-20.md` §2). Its siblings self-limit by spending a
  hand card or locking; that is why only it was wrong. **Gathii's reveal
  was the same bug** — unbounded stealth off one top card, since
  revealing does not move it (`crypt-wave-7.md` §4, fixed 0.11.05).

### Reads and layers

- **A derived read must be TOTAL.** A minion can leave play at any point —
  an ally's life IS its blood. Use `findMinion`, never `getMinion`, in
  derived code and option enumerators.
- **CHOICE FRAMES ARE A STACK — the last raised is asked first.** Two
  choices from one resolution are raised in REVERSE printed order
  (`new-vampires-design.md` §4).
- **A strike is CHOSEN in one window and RESOLVED in another**, and a
  combatant can leave the table in between. Same family: prevention costs,
  and any target list chosen at announcement.
- **A FILTER THAT READS A STATE THE ANNOUNCEMENT CHANGES IS EVALUATED
  TWICE, AND THE TWO DISAGREE.** Options are enumerated before the actor
  locks (p. 25). Exclude the actor at enumeration; re-derive the target
  set at resolution (`blood-bank-actions-design.md`).
- **AN EARLY RETURN MEANING "NOTHING TO DO" STOPS BEING TRUE the day the
  effect gains a term that does not depend on the count.** The tell is a
  constant in the card's sentence (`table-pool-swings-design.md`).
- **A condition can be unanswerable in the LAYER you put it in.** Before
  putting a condition in an existing layer, check what that layer is given
  when it is asked (`fee-stake-design.md`).
- **A field that exists at TWO LEVELS needs its READER checked, not its
  spelling.** `usable` sits on the spec and on the mode; the gate reads
  the mode's.
- **A handler lookup cannot answer a question whose answer differs by
  mode.** Denormalize onto the frame or the entry (the `isMaster`
  treatment). `redirectsBleed` was a per-card boolean until Murmur of the
  False Will's +1-bleed half read as a redirect (`bleed-redirects-design.md`).
- **A ZONE RECORDS WHAT TODAY'S READERS NEED, AND IS WRONG FOR
  TOMORROW'S.** Write the answer down as the thing leaves play; the tell
  is a card interrogating something already filed away
  (`ash-heap-resource-design.md`).
- **Anything scoped to a live frame is DERIVED on every read, never
  stored.** A combat ends four different ways; a flag cleared at all of
  them will one day survive one.
- **Which seat an ability belongs to is a per-card question**, and getting
  it backwards offers the card to nobody, silently. Bitten six times. **For
  a SEAT permanent, `useAbility`'s `owner.seat` is the DECIDING seat**, not
  the holder — invisible until a rival uses the card, when "pay the owner"
  pays the renter (`hunting-ground-variants-design.md` §1).
- **Restoring a widget after a repaint means restoring everything the
  repaint threw away** — inline style is the easy one to forget, because
  nothing in the markup shows it was there
  (`table-ux-2026-09-11.md`).
- **A feature that cannot be discovered is indistinguishable from one that
  is absent.** Reported twice by the owner about features that worked.
- **A CROSS-PRODUCT MENU BECOMES SEQUENTIAL PICKERS FOR FREE, and the
  sequencing is unobservable** — choice frames ask nobody else anything,
  so nothing moves between the steps. A pair list is rules-pure and
  unreadable at 28 rows (`cheap-tail-design.md` §1). It does NOT work
  where the params are fixed at announcement (p. 25).
- **AN OPTION DRAWN ON A CARD IS A CLAIM THAT THE CARD CAN DO IT** — and
  a rules bug report can be about the CLAIM, not the engine. Indexing a
  rescue under its torpid victim showed that vampire eight actions p. 34
  forbids it; probing the option list first is what found that the engine
  was right (`table-ux-2026-09-20.md` §4).

---

## Version numbering (BINDING — owner rule, 2026-09-07)

The platform version shows in small text at the foot of the main menu.

- **It lives in `src/version.ts`** (`PLATFORM_VERSION`), the single source
  of truth. `package.json` carries the same string and
  `tests/ui/version.test.ts` fails if they drift.
- **BUMP IT BY 0.0.1 EVERY TIME CHANGES ARE MADE** — a card wave, a bug
  fix, a UI tweak each earn exactly one, and so does a change that
  touches only docs (owner rule, 2026-12-06). This is a build counter people
  can quote in a bug report, not semver: do not reserve the patch digit
  for "small" changes or save several up for one bump.
- **THE PATCH DIGIT IS TWO DIGITS AND ROLLS OVER AT 99** (owner rule,
  2026-09-21). After `0.10.99` comes **`0.11.00`**, not `0.10.100` — the
  patch field is a zero-padded pair, so `0.11.00` → `0.11.01` → … →
  `0.11.99` → `0.12.00`. Write the padding: `0.11.00`, never `0.11.0`.
- Bump it in the same pass that edits the code, so a build and its number
  cannot disagree.
- **Read the current version from the file**, never from a doc.

## No partial cards (BINDING — owner rule, 2026-09-08)

> *"We can't half-ass any card, ever. We need all cards added to this
> platform working at 100% entirely or we literally can't play the game
> correctly. Never skimp on building cards."*

A card is **in the pool** only when it does everything it prints. Not most
of it, not the common case, not "that clause is rare".

- **A vampire's printed ability counts.** A crypt card whose ability does
  nothing plays wrong every time it would have mattered, and nothing on
  the table shows it happening.
- **"Reported as inert" is not a substitute for implemented.**
  `inertAbilities` exists so a playtest is not misled — never as a licence
  to ship the card that way.
- **Admitting a card to the registry is a promise about it.**
- This outranks any counting argument. "Cheap" in a design doc means cheap
  to ADMIT (`docs/pool-widening-design.md` §0 and §7).
- **It is enforced, not trusted.** `tests/cards/no-partial-cards.test.ts`
  asserts it over the whole registry, and `widenedCrypt` in
  `scripts/build-registry.mts` refuses a card that fails it. Do not weaken
  either to make a widening land.

## Card registry rules

- `src/cards/registry.json` is **generated** (cards AND the 32 precon
  decks) — never hand-edit. Rebuild with `npm run cards:registry`, which
  also rebuilds `src/cards/catalog.json` (all 4,149 cards, for the Deck
  Builder's search; reads the registry for its badge, so the order
  matters and the one script runs both).
- `config/supported.json` (card id → true) is hand-maintained. A card may
  be flipped to supported **only** when it has (a) an effects
  implementation and (b) a passing scenario test. The pipeline reads it,
  never writes it.
- Deck import validates against the registry and reports unsupported
  cards — never silently drops or breaks.

## Adding a card (established workflow)

1. Read the exact card text from `src/cards/registry.json` — never guess;
   check the rulebook and rulings for timing subtleties.
2. Express it as a `CardSpec` if the vocabulary covers it; extend the
   vocabulary if the pattern recurs; otherwise hand-roll a `CardHandler`
   in `cards.ts` (the bespoke tail). **Never special-case the engine
   loop.**
3. Write a deterministic scenario test in `tests/cards/`. Fixtures'
   `runTrace(engine, [[seat, optionIdPrefix], …])` drives every decision
   explicitly. **Assert the negative space too** (option NOT offered).
4. Flip the id in `config/supported.json`, run `npm run cards:registry`.
   **`implementedIds` is only for a bespoke handler with NO spec** — it
   already starts with `...cardSpecs.map(s => s.krcgId)`, so adding a
   spec-compiled card again makes a duplicate and `supported.test.ts`
   fails. Then regenerate `docs/card-status-by-set.md` (owner rule,
   2026-09-09) — never hand-edit its numbers.
5. Add the card (and any discipline it needs) to the fuzz decks in
   `tests/engine/fuzz.test.ts`.
6. `npm run typecheck` && `npm test` green before done.

### A WAVE (what the owner means by "onto the next")

A wave is 3–6 cards that **share a mechanic**, not a letter of the
alphabet. **A wave that needs no new engine code may hold up to 10**
(owner ruling 2026-12-03, `docs/data-cards-plan.md` §5). Picking the family is most of the work: one new primitive should
pay for the whole wave, and the cards should differ in ways worth
asserting against each other.

1. **Pick the family** from the bucket list, and **check the pool can
   actually produce its targets** — inert cards stay out (§0).
2. **Read the printed text from the raw snapshot**, not from memory, and
   **read the RULINGS**.
3. Implement, test and admit each card by the six steps above.
4. **Bump `src/version.ts` and `package.json` by 0.0.1** in the same pass.
5. **`npm run typecheck`, `npm test`, `npx vite build`, `npm run
   simulate`** — all four, every wave.
6. **Update three files**: a wave section in
   `docs/pool-widening-design.md` §6, the counts and green baseline in
   this file, and `docs/card-status-by-set.md` (regenerated).
7. **Report to the owner**: library / crypt / total, re-derived from
   `data/registry-report.txt`, plus what the wave found. The card counts
   are the least interesting part — **the engine defects the cards
   uncovered are the point**, and every wave since 11 has found at least
   one.

**Edit source files with the file-editing tools, never with shell string
surgery.** `node -e`, heredocs and `sed` mangle TypeScript — backticks,
`${...}` and apostrophes get eaten by the shell, and this has silently
corrupted `render.ts` and `cards.ts` more than once. Shell is fine for
JSON and for read-only queries.

### Option-id conventions (trace tests match by prefix)

- `play:<Name>:<mode|->:<minion>:<params…>:<cardInstanceId>` — hand plays
- `ability:<Name>:<cardInstanceId>:<params>` — in-play abilities
- Built-ins: `pass`, `bleed:<minion>`, `hunt:<minion>`, `leave:<minion>`,
  `diablerize:<actor>:<victim>`,
  `rescue:<actor>:<victim>:<actorPortion>`, `block:<minion>`,
  `strike:hand`, `press:continue|end`, `inf:add/take/out:<id>`,
  `inf:crypt`, `edge:gain`, `discard:<cardId>`, `end`
- `act:<Name>:<cardInstanceId>:<targetMinion>` — granted rush;
  `act:<Name>:<cardInstanceId>:<what>:<actingMinion>` for a non-rush grant
  (`burn`, `counter`, `raid`, …; one card may grant several)
- `endcombat:<Name>:<cardInstanceId>` — an end-combat offer from a card
  NOT in play, on the combat frame (Monomancy's target)
- `maneuver:credit`, `terms:<…>`, `vote:<source>:for|against`
  (source = minion id — a vampire's title AND card-granted votes, one group
  (p. 28) — `blood:<minion>:<offer>`, `edge`, `grant:<cardId>` /
  `grantFor:` / `grantAgainst:` for a Methuselah's card, `caller`, or
  `card:<id>`), `cancelvotes:<locker>:<target>` (Emissary),
  `diablerize:offer:<blocker>:<victim>`,
  `choice:<Name>:<cardInstanceId>:<key>:<answer>` (declining an optional
  choice is plain `pass`)

### The three gates that make an option vanish

Each has cost an hour of "why is my card not offered":

1. **Stealth/intercept are only offered when NEEDED** (p. 26). Use a
   **hunt** (+1 inherent stealth) when a test needs intercept to be live;
   use a plain **bleed** (0 vs 0) when it needs stealth to be offerable.
2. **Only one LIMITED bleed bonus per action** (p. 10) — stacking bleed
   modifiers to build a scenario does not work after the first.
3. **Reactions live in state A, not the announce cycle**, and a wake is
   only playable by a *locked* vampire — so a reacting seat's minions must
   be locked for a wake to appear.

## Testing (non-negotiable)

- Vitest. `tests/engine/` (kernel + fuzz), `tests/cards/` (per-card
  scenarios + `supported.test.ts` metadata cross-check), `tests/ui/`,
  `tests/net/`, `tests/ai/`.
- Every card implementation lands with a deterministic scenario test.
- Fuzz (`tests/engine/fuzz.test.ts`): seeded 4-seat random games to
  completion. Invariants: options non-empty with unique ids, blood within
  [0, capacity], lock-at-announcement, pool/blood conservation by
  replaying the event log. Failures report their seed.
- Run `npm run typecheck` and `npm test` before declaring anything done.

---

## Owner decisions on record

- **Never auto-skip a player** — per-seat auto-pass toggle, default off,
  applied outside the engine core. The **pass clock** (0.11.03, owner
  request 2026-09-21) lives beside this rule rather than against it: off
  by default, host-only, **never on a seat's own turn**, and it can only
  take an answer the engine already offers — so a mandatory decision has
  no `pass` to take and is never timed out
  (`docs/pass-timeout-design.md` §0).
- **Design docs get owner review before kernel code.**
- **Profiles are LOCAL ONLY** (2026-09-04). No backend: profile and
  leaderboard in browser storage, avatar as a data URI, username unique
  only within a room. A public room list would need a directory server and
  is ruled out; room codes and join links cover playing with friends.
- **Stun** (2026-08-31; the word appears in no rulebook): lock the minion
  and put a stun counter on them; a minion with stun counters does not
  unlock as normal, and during that unlock phase all counters they had at
  the *beginning of the turn* are burned.
- **NO HOUSE RULES WHERE THE RULES SPEAK** (2026-11-29). Follow the real
  rules; decide only where they are ambiguous. This WITHDREW the
  2026-11-13 "ready-only" house rule: **a vampire's abilities work in
  torpor, active and passive [LSJ 20011022]**. Torpor bars only what the
  rulebook lists: actions but leave torpor, blocks, reactions, votes
  (p. 34), title contests (p. 18) and combat
  (`docs/ready-only-audit-design.md`, 0.11.89).
- **THE CARD'S OWN WORD WINS** (2026-11-25). If a card's text, or a
  ruling on that card, goes against an earlier built or house ruling, go
  with the card. Fall back to general rulings only where the card is
  silent (`first-blood-toreador-design.md` §0.1).
- **[ANK 20190425]** (2026-11-29): an "as the action is announced" card
  or effect must come before any "regular" action modifier or reaction
  card, from ANY seat; another as-announced card does not close it. One
  helper, `asAnnouncedOpen` (`docs/as-announced-design.md`, 0.11.89).
- **A Methuselah MAY PAY THEIR LAST POOL** (2026-12-05): "Only a
  Methuselah with enough pool can play a card with a pool cost" (p. 9)
  means pool ≥ cost, and the payment ousts them (p. 44). Every pool gate,
  card cost or effect cost, reads `seat.pool < cost` → refuse. The old
  "never oust yourself" reading is gone from the engine; the AI's
  `selfOustGuard` is a policy choice and stays (0.12.27; four missed
  gates fixed in 0.12.28). **Not a cost, so not covered (owner,
  2026-12-06):** pool GIVEN or BID as an effect — Life Boon and Extremis
  Boon keep stopping at `pool - 1`.
- **ANY CARD WHOSE PLAYING MINION HAS LEFT PLAY BEFORE IT RESOLVES
  FAILS** (owner, 2026-12-07, extending the next rule to every card): no
  effect, a cost already paid stays paid — never an action's OWN cost,
  which p. 26 pays only on success. And p. 16: a cancelled ACTION card
  does not lock, pay or spend its own limit; any other cancelled card
  pays unless its canceller prints "no cost is paid".
- **AN ACTION WHOSE ACTOR HAS LEFT PLAY FAILS** (2026-12-06; the
  rulebook is silent, p. 18 and p. 27). At resolution it is
  unsuccessful and no effect takes place; a cost already paid stays
  paid. Built and hand actions alike. Not the [ANK 20220218] fizzle,
  whose actor is still in play (`hand-play-design.md` §9.5). Built
  0.12.35: ONE check, `actorGone`, asked in `resolveAction`,
  `askBeforeSuccess` and `continueActionUnblocked`.
- **Open War's 4-counter payout goes to the card's CONTROLLER**, not to
  whoever places the fourth counter.
- **The AI plays with what a player can see** (2026-09-06). Handing an
  agent the real `GameState` is out, permanently. It searches
  `redactFor(state, seat)` — the same cards face up and face down that a
  remote player receives (reworded by the owner 2026-12-04: a remote
  player's card IDs are stand-ins and its log is masked, the bots' are
  not; `stand-in-ids-design.md` §8).
- **The AI knows its own deck** (2026-09-06): composition, never order.
  The library stays face down even to its owner (p. 14).
- Five gates were unblocked by the owner and built: the ash heap,
  wraith/zombie, token vampires and the Path cards. **The blocked list is
  empty.**

## Known deviations (intentional)

- Clan-change and sect-change are out of scope, except Trophy: Chosen's
  "becomes Sabbat" (`MinionSectChanged`, 0.12.53).
- A referendum whose terms have no legal choice passes with no effect —
  except where the play gate enforces [LSJ 20100129] (Lextalionis and
  every `refAttachToChosen`: Archon, Warrant), which refuses the call.
- Diablerie's Red List trophies are unmodelled (TODO in
  `commitDiablerie`); steps 2 and 4 are built.
- The `.44 Magnum` bespoke handler does not honour the
  equipment-restriction static (it does honour `handStrikesOnly`).
- **Equipment statics that become COMBAT CREDITS are read once, when the
  combat frame is pushed** — so "cannot use equipment" applied at block
  resolution cannot take back a maneuver credit already summed
  [RTR 20010710]. `docs/discipline-granting-equipment-design.md` §3.
- Fuzz games end in a draw at `maxTurns` — an engine safeguard, not a
  rule.
- The acting minion may legally unlock mid-action (superior Majesty);
  "locked at announcement" is the real invariant.
- **Which windows open is a hidden-information rule** (owner,
  2026-12-04; `meialua-ideas-design.md` §2.2, 0.12.06).
  `action.beforeReferendum` and `referendum.afterResolution` ALWAYS
  open. `action.afterResolution` opens, and `combat.damageResolution`
  asks a seat, when that seat's in-play abilities, hand OR LIBRARY could
  hold a card for it (`deckGatedIndex`, names only, never order;
  `seatCouldPlayIn` is the one question). The engine no longer
  auto-passes: `LocalTransport` answers a lone pass after 1–3 s of
  `Math.random`, so speed gives nothing away. Trace tests skip the new
  all-pass openings through `runTrace`'s `passCeremony`.

---

## Running it

**The owner does not want to run terminal commands to play.**
**`Play VTES.bat`** at the repo root is the double-click launcher: it
checks for Node, runs `npm install` on first use only, then `npm run play`
(`vite --open`). The console window it opens IS the server — it must stay
open. If the dev command changes, change the `play` script, not the batch
file.

## Commands

- `npm run play` (server + browser) / `dev` / `build` / `preview` /
  `typecheck` / `test` / `test:watch`
- `npm run simulate:politics` — the same, on the POLITICS table
  (`--decks config/playtest-decks-politics.json`). Use it for anything
  that touches referendums; the default table has almost no politics in
  it (`docs/ai-politics-bench-design.md`).
- `npm run simulate` — batch AI games (`-- --games 200 --seed 7
  --verbose`); exits non-zero if any game errors, so it doubles as a soak
  test
- `npm run bench` — fair mirror-match AI comparison
- `npm run cards:fetch` → `cards:sets` → `cards:registry` (KRCG pipeline;
  fetch needs network)

---

## Working with the owner

- Experienced game developer (JS/HTML games, Godot), but **new to
  TypeScript, npm tooling and terminals** — explain toolchain steps
  plainly, give exact commands, no unexplained jargon.
- Strong preferences: **plan before code**; present design tradeoffs
  before building; systems-level depth over quick hacks; headless
  validation before delivery.
- Prefers being walked through decisions rather than having them made
  silently. When a rules question is ambiguous, **cite the rulebook
  section and ask**.
- **Report the card count with every card wave** — library, crypt and
  total, re-derived from `data/registry-report.txt`. **And regenerate
  `docs/card-status-by-set.md`** in the same pass; the owner reads it as
  the picture of platform completeness, so a stale copy misreports.
- The owner plays the build and finds real bugs by looking at the table.
  Take that feedback literally and check the rules before assuming it is
  cosmetic — half of what looks like a bug is the engine being right about
  a rule, and saying so plainly (with the citation) is the right answer.

## Reference material: Cockatrice

A Cockatrice source tree sits in the repo folder as **reference only**
(gitignored; GPL-2.0 C++/Qt). **Never port its code — including
hand-translating a file into TypeScript — as that would put this project
under the GPL.** Patterns only. See `docs/cockatrice-lessons.md`; the key
finding is that Cockatrice has **no rules engine**, which is why it
supports every MTG card with zero card implementations and equally why it
**cannot have AI players**.

---

## Design docs — the index

240 files under `docs/`, one per mechanic that took a decision. **Read the
doc before touching the mechanic** rather than re-deriving it; each holds
the rulebook citations and the readings taken. `ls docs/` for the current
list — names are `<mechanic>-design.md`.

**Start here:** `impulse-design.md` (the frame stack and impulse cycle;
§10 is the citation list), `card-primitives.md` (the CardSpec vocabulary),
`partial-support.md` (the ledger), `pool-widening-design.md` §6 (every
card wave, newest first).

**Kernel / sequencing:** impulse, choice-frames, control-change,
derived-traits, contested, old-gaps-closeout, victory-points (the oust
window and the one VP award), boons (the `torpor` window, a block resolved
as if unblocked, a bleed someone else pays).

**Combat:** cancel-in-combat, armed-mid-combat, one-each-round,
conditional-weapons, basic-combat, first-strike, first-strike-cards,
strike-effects, strike-sources, ammo, aim, dodge-additional-strikes,
weapons, weapon-riders, one-shot-weapons, frenzy, actor-riders,
dawn-operation, outside-combat, round-recurring-combat,
combat-attachments, round-end, last-combat, positional-combat, armour, thrown-objects, aggravated-damage, equipment-stripping, undodgeable-strikes, bigger-strikes, dodges, strength-before-range, thaumaturgy-strikes, round-sequencing, after-combat-payoffs.

**Actions and blocking:** lock-as-currency, buying-a-block, rush-actions,
rush-outcome, granted-actions, granted-rush, block-restrictions, block-taxes, pay-to-unlock, lock-as-price, blood-and-gear, torpor-prey, hand-churn,
block-tax, fail-block, no-combat, unlock-and-block, end-action,
after-resolution, other-vampire-modifiers, second-minion-modifiers,
minion-target-actions, permanent-target-actions, avoiding-the-block, conditional-reactions, reading-the-outcome, bleed-payoffs,
choosing-a-minion, hunt-payouts, stealable-locations, out-of-turn-cancels,
as-announced (the one "as the action is announced" window, [ANK 20190425]),
bleed-redirects, master-intercept, hunt-success, marked-vampires,
granted-action-requirements, bearer-rush-grants (pre-play pickers, the one
action-toll helper), granted-hunts (Week of Nightmares' steal as a real
hunt; the p. 19 stuck rule in the option generator), equipment-rush
(wave 113, built 0.11.58: a card on the bearer that provides a rush, the
[RTR 19960221] fizzle for any card on the actor, `equipmentMovable`, the
shared `addUnlockUpkeep`), hand-rush (wave 114, built 0.11.59: one rush
target predicate `rushTargetOk` at announcement and resolution, and a
successful rush's combat runs INSIDE resolution, step `rushCombat`, before
the after-resolution window and the end-of-action tail in `finishAction`),
libertine-ball (wave 115, 0.11.64: per-clan crypt groups, `untitledOnly`
auras; §5 is the rule for legacy precons in the chooser),
first-blood-nosferatu (wave 116, 0.11.66: an open hand is open to the
whole table; granted rushes re-ask their target terms at resolution),
first-blood-ventrue (wave 117, 0.11.67: the `onCardCanceled` hook,
`usesThisReferendum`, the inert `putsVampireInPlay` action tag),
first-blood-tremere (wave 118, 0.11.68: a retainer employed onto any
minion, `PermanentSetAside`, the one-direction vote bar; §0's ready-only
ruling was WITHDRAWN 0.11.89, see ready-only-audit),
first-blood-toreador (wave 119, 0.11.69: a block bar on a whole seat, a
cancel paid by the blocking minion, `titleContestBloodCost`; §0.1 is the
card's-own-word ruling),
keepers-of-tradition (bundle A, waves 120–122; wave 120 built 0.11.70:
`barsFrenzyCards`, `queueRematch`, `fromMeleeWeapon`,
`pairedWithAnother`; wave 121 built 0.11.71: `unownedVotes`, the
canceller on a cancel, `refPutInPlay` passing auras; wave 122 built
0.11.73: `forcesTitleYield`, `bearerBarsCard` and `burnBarredCards`,
`modifiersClosed`; both decks at 100%),
commons (waves 123, 125–126, the cards most unfinished decks share; wave 123
built 0.11.84: `trapPress`, one-direction combat bars read through
`maneuverBarred`/`pressBarred`, a `pressStep` round damage, frenzy
provenance for strength and round damage; wave 125 built 0.11.91:
`Strike.disciplines`, `disciplineStrikeBonus`,
`PendingDamage.fromInitialStrike` and the `prevent:initialStrike` buy;
wave 126 built 0.11.92: the `goingToTorpor` combat step, `torporDeferred`,
Rötschreck's end of combat, and `strikeDamageOf`, the one strike-damage
computation; a new combat cycle step must be listed in `settleCombat`,
`combatDecision` AND `applyCombatPass`),
x-cost-investments (wave 124, 0.11.90: `poolCostX` / `xPool`, stores sized
by X, `onLeaveReady`'s `info.combat`, the `onCardPlayed` hook; Giovanni is
owner-admitted in `clan-vocabulary.test.ts` for Swiss Cut),
tremere-antitribu (bundle B, waves 127–132; §5 holds the owner's answers;
wave 127 built 0.11.93: `opposingDamageReductionOf` at BOTH places damage
from the opposing minion is made, auras with `kind` and `conditional`, one
`conditionalsOn` list, `fetchAlly`; "ready" is out of torpor, not
unlocked); wave 128 built 0.11.94: `asThoughGrants`, the ONE
"plays as though" predicate (an ally's levels are `playsAsVampire`, never
`disciplines`), `actionBurnBloodOrDamage`, and §6.7's "ready" audit:
a filter asks for ready only where the card prints it; wave 129 built
0.11.95: a paid replacement for the block's lock inside
`lockBlockerForBlocking`, the `afterBlockCombat` window that HOLDS the
block combat's riders so Fast Reaction can make them lost [LSJ 19980109],
`CombatFrame.strikeBarred`, `ActionFrame.disciplineCardsBarred` read by
`canPlayMode` (which now takes the state), and `burnCountedOutCards`;
wave 130 built 0.11.96: per-vampire per-MODE combat limits off
`playedHistory.mode`, `CombatFrame.openHands`, damage from a source on
NEITHER side (`srcSide` in `pushPendingDamage`), `damageAggravatedAgainst`,
an equipment destroy strike either combatant makes, and p. 34's weapon
destroyed by first strike losing its strike; wave 131 built 0.11.97:
action cards by a vampire IN TORPOR (`byTorporVampire`, `canActFromTorpor`,
`blockedAsTorpor`, the family's fizzle), Torpid Blood's tax stamped at
announcement and paid on success (`torporActionTax`), the rescue discount
off the action's cost whoever pays, and `borrowerNextTurnEnd`; Black Hand
Tremere antitribu reached 100% and joined the chooser; wave 132 built
0.11.98: hand size reconciled IN `emit` around every event that moves a
card in play (p. 7, both directions), `refPutInPlayOnSeats` and
`chosenSeats`, `noTimingWindow` (the one no-timing list), `searchCrypt`;
**bundle B is FINISHED**, all four decks at 100%),
brujah-antitribu (bundle C, waves 133–138; plan approved 2026-12-03, §1
is the wave split; the clan opened 0.11.99; wave 133 built 0.12.00:
`stealthGrant` on the bearer's own bleed, `enteredPlayTurn` and
`contested` stamps, `requiresControlledCapacityAbove`; a bespoke wrapper
over a CRYPT spec reads `cryptSpecs`, which `specByName` does not search;
wave 134 built 0.12.34: `ActionFrame.resolvedBleed`, the bleed STAMPED as
it resolves — a reader after the bleed must not recompute it, because a
successful bleed takes the Edge (Urraca read 2 as 3); a rush granted by
a card in play now re-checks its target at resolution; `finishAction`
removes ITS OWN frame, not the top of the stack, which hung a game when
a choice was raised at the end of an action; a second build of wave 134,
0.12.04, was merged away at 0.12.58, keeping only `rushGrant`'s target
clan union, §6.7);
wave 135 built 0.12.07: `strikeDamage` riders
`preventOpposing` and `celerityEscape` (`prevent:escape`), and an aura
on a vampire's own card now reaches the table — `cryptEntry` carries
`aura` and `bleedAuraAgainst` walks attached cards; wave 136 built
0.12.09: `onTitleGained` (fired from `emit`, `restored` titles skipped)
and `onBlockFailed` hooks, `targetControlsReadyTitle`,
`refAshHeapToLibrary`, and `removedFromGameAfterPlay`, one check on
`CardBurned` in `emit` plus the cancel branch; the Starter Kit Brujah
antitribu reached 100% and joined the chooser).

**Politics:** table-pool-swings, justicars, table-referendums,
referendum-blood, referendum-riders, crusades, fee-stake,
acting-minion-reactions, politics, abstain-gate, politics-followups,
polling-votes, ballots, politics-locations, referendum-terms, blood-hunt-answers,
once-in-a-game, borrowed-minions, title-riders, in-this-referendum,
referendum-margin, vampire-votes (whose every vote is; supersedes
polling-votes §3), vote-changing (turning a vampire's group; the one vote
count in `derived.ts`), referendum-outcomes (the after-the-effects scope,
the fail window, `referendumOpenToPlay`).

**Cards and economies:** auctions, blood-bank-actions, blood-banking-locations,
the-edge, ash-heap-resource, before-range-attachments,
vehicles-and-havens, hunting-ground-variants, investments, stores-you-fill, burn-the-equipment, equip-unlocks, discipline-granting-equipment,
events, gehenna-events, gehenna-unlock, counter-clock-events,
table-rule-events, gehenna-taxes, discipline-masters, clan-sect,
on-vampire-statics, conditional-statics, opposing-statics, counters,
cost-sources, counter-sinks, play-cost, discipline-filtered,
library-search, store-plays, ash-heap, pool-drain, unlock-tolls, stun,
transfer-currency, uncontrolled-graduation, temporary-hand-size, allies-retainers, destroyer-allies,
vozhd-allies,
retainer-wave, retainer-prices, retainer-upkeep, archetypes,
combat-retainers, wraith-zombie, token-vampire, new-vampires, path-cards, diablerie,
plus the lock-grant, attachment and location docs.

**Planning and audits:** crypt-plan, crypt-wave-1…-7,
remaining-mechanics-roadmap, one-off-sweep, library-audit,
ledger-closeout, partial-support, card-status-by-set.

**AI:** ai-v1-design, ai-bench-design, richer-options-design, ai-v2-design.
**AI — the 2026-09-18 improvement set, all DESIGNED AND NOT BUILT:**
`ai-improvements-roadmap-2026-09-18` is the index and the build order;
`ai-decision-profile-2026-09-18` is the measurement they all cite. Then
ai-politics-bench, ai-referendum-view, ai-seat-relationships,
ai-vote-scoring, ai-referendum-terms, ai-vote-economy, ai-combat-range,
ai-block-action-value, ai-answer-choice, ai-vote-search-horizon,
ai-ash-heap-reading, ai-playstyles, ai-pool-preservation.

**UI, net and shipping:** deck-builder, debug-ui, shell, saved-games, backup, lobby,
lobby-rework-2026-09-06, multiplayer, deck-import, fresh-game, game-log,
futile-options, playtest-2026-09-05, table-ux-2026-09-11, table-ux-2026-09-18,
table-ux-2026-09-20, pass-timeout, play-menu-steps, pages,
cockatrice-lessons, meialua-comparison (another VTES table, studied from
the outside: no licence, so patterns only, never its code; **§7 lists
five hidden-information leaks in multiplayer, all FIXED: §7.1–§7.2 in
0.12.04, §7.3 in 0.12.05, §7.4 in 0.12.06, §7.6 in 0.12.15 —
`referendumDecided` judges a rival's card vote by hand OR library, by
name, never by hand (`cardVotesNotCast`)**), meialua-ideas (a design
for every idea the comparison recommends, in build order; phase 1 BUILT:
§2.1 in 0.12.05 — a shared game's rewind asks the table
(`src/ui/rewindask.ts`, `PROTOCOL_VERSION` 2) and the host's Show all
hidden cards is forced off; §2.2 in 0.12.06; phase 2 BUILT in
0.12.07–0.12.14: 3.12 phase bar and 3.1 trackers (`src/ui/steps.ts`),
3.3 chain (`chain.ts`), 5.1 alert (`alert.ts`), 4.3 misclick guard
(`misclick.ts`), 4.1 play row (`playrow.ts`), 3.10–3.11 windows
(`stagewindow.ts`; the uncast-vote count is in `derived.ts`); phase 3
BUILT in 0.12.16–0.12.24: 4.2 transfer plan (`transferplan.ts`; the
engine states `transfers` on each transfer option), 3.2 events banner
(`playback.ts`), 7.2 compact log (`compactlog.ts`), 3.4 stacks
(`stacks.ts`), 3.5–3.6 motion (`motion.ts`), 3.7 seat badges
(`seatbadge.ts`), 3.8 glow (`glow.ts`), 3.9 helpers (`pointers.ts`);
phase 4 is under way; §4.6, why a card can't be played, is BUILT:
0.12.28 the engine half (`refusals.ts`, `DecisionPoint.unplayable`, a
`refuse` at every compiler gate, the fuzz invariant), 0.12.29 every
hand-written handler in `cards.ts` (no `other` left in the tally),
0.12.30 the note on a greyed hand card (`src/ui/refusal.ts`, kept open
by `pruneSelection`); §8.1–§8.2 wait on
the KRCG question; the owner answered
all 15 §12 questions 2026-12-04, and asked for §3.10–§3.12, the combat
and referendum windows and the phase bar), stand-in-ids (built 0.12.04: `src/engine/wire.ts`
rewrites every card ID a peer is sent and masks the log by a
`Record<GameEvent["type"], Sight>`, so a NEW EVENT TYPE MUST DECLARE WHO
SAW ITS CARD; `AliasBook` in `src/net/aliases.ts`; `redactFor` and the
bots untouched; a peer is sent no command log, `rngState` or
`knowledge`), hand-play
(Any card tables: unbuilt cards played by hand; the owner answered all
five §10 questions 2026-12-04, combat cards and any vampire IN; §6 and
§7 wait for owner review; §9.1 is step 1's plan, §9.2 step 2's (approved 2026-12-06), §9.4 the gap fixes and §9.5 steps 4–7 (both answered 2026-12-06: a lasting clause that loosens a gate or restricts an opponent is read into the def and ENFORCED through the rule built cards use; a clause with no such rule is refused). Step 1
BUILT 0.12.31: `GameSetup.handPlay`, `HandCardDef` carried by
`DeckList.handCards` in the setup and copied to `GameState.handPlay`,
because a crypt def does NOT ride with a deck and a peer never gets the
setup; `src/ui/handcards.ts` decides which cards can be dealt and says
why not; `importDeck`'s optional catalogue; `buildTable` refuses a bot
holding a hand card; the lobby switch and the **Any card table** label).
Step 2 BUILT 0.12.32: `src/cards/effects/handplay.ts` compiles each def
by TYPE through `compileSpec` and adds the hand window's tools;
**`registryFor(state, base)` is the per-game registry** (a NEW object,
never the shared one), so every place that builds an engine must call it
— the UI through `freshEngine(setup)` in `history.ts`; a bleed's window
opens BEFORE the burn through the `beforeActionSuccess` hook). Step 3
BUILT 0.12.33: `botOptions` keeps a bot off hand plays however it got
the seat; `cardinfo.ts` draws a hand card from its def; **`wireState`
sends each viewer only the defs of cards it can already see**
(`handPlaySeenIn`), because `state.handPlay` lists every deck's
unbuilt cards). §9.4 part 1 BUILT 0.12.35: starting stealth from the
printed line (p. 24), printed TIMING read into the def through a
`Record` of tags to built rules (`HAND_TIMING_RULES`; an unknown
sentence refuses the card), after-resolution hand cards in the per-game
`deckGatedIndex`, one `stealthNeeded`/`interceptNeeded` helper shared
with `effectsRefusal` (p. 26); admitted 367 → 243). Part 2 BUILT
0.12.36: the gap 4 tools and the move tool (each move goes through an op
or event that already declares its sight), self-limits enforced
(`withHandLimits`, by the log, like `oncePerGameByName`); admitted 243
→ 176). Step 4 BUILT 0.12.37: combat cards by hand through
`handCombat` and the existing credits, no new combat step; ruling 8 in
ONE place, `cardPlayerGone` in `resolveCardPlay` (sharing `leftPlay`
with `actorGone`), emitting the public `CardFailed`; admitted 194).
Step 5 BUILT 0.12.46: `HandVampireDef` in `GameState.handPlay.vampires`,
`readCryptClause` the one sect/title parse, `handVampireHandler`'s
`hand:use` and printed action; a vampire's "cannot" is dealt only when
its subject is the vampire itself, and a clause the engine applies by
itself (no replacement, no contest) is refused).
in-page-dialogs (0.12.01: `dialog.ts`'s `askConfirm` / `askText` / `tell`
replace every browser `confirm`, `prompt` and `alert`; they do NOT freeze
the page, so read before asking and re-check after).

**Archive:** `project-memory-archive-2026-09-07.md`.

---

## What a new session should read first

1. **This file, top to bottom.** The scope lock, the seven architecture
   principles, the card registry rules and the testing rules are binding.
2. **The lessons section above** — the distillation of every expensive
   mistake this project has made.
3. `docs/impulse-design.md` before touching sequencing, and the specific
   doc for whatever mechanic is in play.
4. `docs/partial-support.md` **before designing against any deferral** —
   and verify it against the tree.
5. **If the task is a card wave:** `docs/pool-widening-design.md` §6 for
   what the last waves did and why, `docs/card-status-by-set.md` for what
   is left, and "A WAVE" above for the rhythm. **Re-derive every count
   from `data/registry-report.txt`.**

Do not relitigate the settled decisions (headless engine, event sourcing,
the impulse system, the legal-move generator, the V5-only crypt, the
transport seam) without the owner raising it first.
