# VTES Platform — Project Memory

> **This file is only what is BINDING and what is TRUE.** It is sent with
> every request, so every line here is paid for on every turn.
>
> **SIZE RULE (binding).** Wave post-mortems, feature history, per-card
> narrative and mechanic detail go in the design docs — **never here.**
> When you finish something, **replace** the status line and the queue
> entry; don't append. If a section grows every wave, it is in the wrong
> file.
>
> Older copies: `docs/project-memory-archive-2026-09-07.md` and
> `docs/project-memory-archive-2026-12-09.md` (feature history, the AI
> item-by-item record and the full design-doc index).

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
extracts cleanly with a short Node script using only `zlib`. Sequencing
citations: `docs/impulse-design.md` §10. **When card text contradicts the
rulebook, card text wins** (the Golden Rule, p. 16).

## Scope (locked)

- **Library** = the **V5 product line** (`config/v5-sets.json`) **plus any
  legacy card that has been implemented**, admitted by
  `config/supported.json` alone (`docs/pool-widening-design.md` §6).
- **Crypt** = the V5 sets **plus the clans opened ONE AT A TIME** in
  `config/crypt-groups.json` (`open: [{ clan, groups }]`). Read that file
  for what is open. **Ask before opening each.**
- **Widening is a PIPELINE, not a switch.** Opening a group admits only
  vampires that are already whole; the builder gates on it. To widen:
  implement a clan's abilities, open its groups, `npm run cards:registry`.
  `data/vtes-raw.json` holds all 4,149 KRCG cards, so no fetch is needed.
  **Never widen without the owner's say-so.**
- **Conviction is out of scope** (imbued-only, no engine model).

**ALL COUNTS ARE DERIVED.** Re-read them from `data/registry-report.txt`
and `docs/card-status-by-set.md`. Never trust a count written in a doc.

---

## Architecture principles (settled — do not relitigate)

1. **Headless engine.** `src/engine/` is pure TypeScript: no DOM, no
   networking, no rendering. It runs in Node for tests and batch AI.
2. **Deterministic + event-sourced.** All randomness through a seeded RNG.
   Game = initial state + command sequence. State fully serializable.
3. **The impulse/window system is first-class.** Compute whose decision →
   compute legal options → ask that seat's Agent → apply → repeat. Cards
   register handlers into windows; **cards are never special-cased into
   the loop.**
4. **Legal-move generator.** The UI renders only legal options; AI
   chooses only from them; the multiplayer host validates against them.
5. **Agent interface.** `Agent.decide(decisionPoint, legalOptions,
   playerView, masked?)`. Humans and AI implement the same interface.
   `playerView` is the hidden-information boundary.
6. **Cards as data + primitives**, with a bespoke tail behind the same
   interface.
7. **Transport seam.** The UI never touches the engine. `GameTransport` is
   `decision()` / `view()` / async `choose(id)` / `onChanged(cb)` /
   nullable `history`. `LocalTransport` serves hotseat, bots and the
   multiplayer host; `PeerTransport` swaps in with no UI change.

**Only runtime dependency: `peerjs` ^1.5.5.**

---

## Status

**Phases 1–7 are COMPLETE**: data pipeline, rules kernel, V5 card pool,
play UI, AI v1 + batch simulation, PeerJS multiplayer, deck importer.
Feature history (deck builder, deck advisor, saved games, backups,
keybinds, Meia Lua phases 1–4) is in the archive and in each feature's
design doc.

**The card pool is WHOLE** — every card in it does everything it prints,
asserted by `tests/cards/no-partial-cards.test.ts`.

- **Fourteen library cards are whole-but-inert** (their clan icon names a
  clan no pooled vampire has). **The owner ruled to KEEP them**
  (`docs/plain-allies-design.md` §0). A NEW inert card stays out, except
  Mistaken Identity (owner, 2026-12-03). **Discipline masters are never
  left out as inert** (`docs/data-cards-plan.md` §7).
- `docs/partial-support.md` is the ledger; its "needs engine work" table,
  cut list and blocked list are empty, and `cards.ts` has no
  `// PARTIAL:` markers.
- **`docs/card-status-by-set.md` is GENERATED**
  (`node scripts/card-status-by-set.cjs > docs/card-status-by-set.md`) in
  the same pass as any card wave. Never hand-edit it.
- **Generated files:** `src/cards/registry.json` and
  `src/cards/catalog.json` (all 4,149 cards, lazily imported, never by
  the engine), both by `npm run cards:registry`. `src/cards/deck-norms.json`
  is chained into the same command and KEEPS the committed TWDA norms when
  `data/twda-raw.json` is absent.
- **Any new `vtes-` localStorage key** must use that prefix; the backup
  takes keys by prefix (`tests/ui/backup.test.ts`).

**Green baseline: 503 test files, 7032 tests** (0.13.78), with
`npm run typecheck`, `vite build` and `npm run simulate` all clean. If a
fresh session sees fewer, something regressed.

### The queue

1. **DONE: Meia Lua phases 1–8** (`docs/meialua-ideas-design.md`;
   phase 8, Sound, is §11, 0.12.88, Kenney CC0 sounds with credits in
   `src/ui/sounds/CREDITS.md`). The later items the owner asked for
   (2026-12-22) are built too: 4.4, 4.5, 4.7, 4.8, 6.2, 7.1 and 10.1
   (0.13.63 to 0.13.71); 10.2 and 10.3 are skipped. **Hand play is done** (`docs/hand-play-design.md`
   §9, steps 1–7, through 0.12.68); the four kholos are refused, as they
   need an engine rule that moves a card by itself (§9.8). Half-built
   legacy precons are offered at Any card tables, the blocked ones greyed
   out (§11, 0.12.86). **§12, five more hand tools for those precons,
   is approved** (§12.10); steps 1–6 of §12.8 are built, step 6's paths
   1 and 2 through 0.12.99. **Cost changes on hand vampires (question 7,
   option A) built 0.13.06** (§12.10.1 "Built"), and question 12's six
   missed sentences settled 0.13.07 (§12.10.3). **Path 3
   (§12.5, approved §12.10.2): 3a to 3c and question 11 (a master from a
   library) built (0.13.05).** **§12.10.4 is built (0.13.09 to
   0.13.13)**: Reginald Moore, Blind Spot, and the six ash-heap cards
   (Kiss of Lachesis, Grasp the Ghostly, Filchware's Pawn Shop,
   Possession, Daemonic Possession, Blessed Resilience). **§13, tools for the closest
   half-built precons, is BUILT** (0.13.43 to 0.13.45, ending with Go
   Anarch, §13.12); Anarch Barons is dealable at Any card tables.
   **§14, allies by hand and the next closest precons, is approved**
   (§14.9, which reopens §10's answer on allies). Steps 1–5 are
   built (Tool A, allies, 0.13.47, §14.10; Tool B, as if unblocked,
   0.13.48, §14.12; Tool C, after combat ends, 0.13.49, §14.13;
   Tool D, Shakar, 0.13.50, §14.14; Courier, 0.13.51, §14.15);
   Step 6, the vampire-reader audit (0.13.52, §14.16), refused 41
   vampires, which made Parliament of Shadows and Black Hand / Nosferatu
   antitribu undealable again. **§14.17 is approved** (owner,
   2026-12-20): the combat-ends fix (0.13.53, §14.17.8), Psyche!
   (0.13.54, §14.17.9), Option C (skip Determine Range, 0.13.55,
   §14.17.10; Black Hand / Nosferatu antitribu is dealable again) and
   Option B (Carolina Vález's immunity, 0.13.56, §14.17.11; Parliament of
   Shadows is dealable again) are built, and so are the follow-ups
   (0.13.57 to 0.13.61, §14.17.12 to §14.17.16), and Telepathic Tracking
   and Hunting the Quarry after an early end (0.13.74, §14.17.18; bots
   don't use them to undo their own strike's combat end, 0.13.75,
   §14.17.19) and the blood hunt votes of Ilyana, Styles and Karsh
   (0.13.77, §14.17.20).
2. **Card waves — SEPARATE SESSION.** Bundle C wave 138 (Sabbat War, the
   last Bundle C deck; wave 137 built 0.13.14, `brujah-antitribu-design.md`
   §9), then Bundles F, D and E (`docs/precon-bundles-plan.md`). Not built
   here. **Bundle F (`docs/malkavian-design.md`) is approved** (§5.1,
   2026-12-13); F1 opened Malkavian antitribu 2–4 and Malkavian 4–5, and
   F2 is built (§6), merged with wave 137 at 0.13.18. F7 is built (F7a
   0.13.19, F7b Learjet 0.13.20, §7), F3 (0.13.21, §8), F4 (0.13.22, §9),
   F5 (0.13.23, §10) and F6 (0.13.24, §11). Every built reading F2–F6
   left open is confirmed (owner, 2026-12-18, §5.2), and Mind Tricks's
   new rider may be built without a separate review. F8 (0.13.27,
   §12), F10 (0.13.28, §13; Imogen's readings confirmed 2026-12-18) and
   F9 (0.13.29, §14) are built, and **F11 (0.13.31, §15.9) completes
   Bundle F**; every F9 and F11 reading is approved (owner, 2026-12-18).
   **Bundle D (`docs/brujah-camarilla-design.md`) is opened** (owner,
   2026-12-18) and **approved** (all eight §5 readings, §5.1). D1
   (0.13.33, §6; Brujah 2–4 open), D2 (0.13.34, §7), D3 (0.13.35, §8),
   D4 (0.13.36, §9), D5 (0.13.37, §10) and D6 (0.13.38, §11) are built,
   and Anathema's §9.2 reading is confirmed. D7–D8 wait for Bundle C
   wave 138. §12, the basic equip-from-another-minion action D7 needs,
   is built (0.13.41), as is Cathedral's fix. Then Bundle E, on the
   owner's say-so.
3. **DONE: Phase 9, publish** (`docs/pages-design.md`). The site is live
   on GitHub Pages, and a push to `main` deploys it.
4. **AI.** The 2026-09-18 set is resolved (items 0–9 built, playstyles
   built and benched, item 10 declined); record in the archive and
   `docs/ai-improvements-roadmap-2026-09-18.md`. The unsolved part is the
   SearchAgent's VALUE FUNCTION and opponent modelling: designed in
   `docs/ai-value-function-design.md`, step 1 measured (§5.3), no code
   until the owner approves (§7). Playstyles are a
   feel feature, not a strength feature. The "bots never play defensive
   permanents" claim is contested by evidence
   (`docs/ai-playstyles-design.md` §9.4).

### Card-wave rules (for whichever session builds them)

- **If a family needs an ability the engine lacks, BUILD IT** (owner,
  2026-09-12). Defer only an inert card or a clause the pool can't
  express.
- **Sequence by MECHANIC, never alphabetically.**
- **Waves target the incomplete precons** in
  `docs/card-status-by-set.md`'s "Precon decks outside V5" table.
- **A legacy precon joins the chooser only at 100%**
  (`libertine-ball-design.md` §5).
- What each past wave built and found: `docs/pool-widening-design.md` §6,
  newest first.

---

## The lessons that keep paying (read these)

One line each on purpose — the full story is in the doc named beside it.

### Before you build

- **READ THE RULINGS BEFORE CHOOSING THE TYPE.** A near-miss in the TYPE
  is invisible to every test you would write (`cancel-in-combat-design.md`).
- **A deferral, a non-deferral, a recorded deviation and "the engine has
  no such mechanic" are all claims about the code AS IT WAS.** Check the
  tree; grep for the VERB the rule uses, not the noun you'd name it
  (`borrowed-minions-design.md` §1). Re-derive a family's exclusions from
  the TEXT, not the ledger (`title-riders-design.md` §1).
- **A card can be WHOLE and still INERT.** Filter candidates by what the
  pool can produce FIRST (`stealable-locations-design.md` §1).
- **A CLAN ICON on a minion card is a REQUIREMENT (p. 10)**; masters are
  the exception.
- **The registry's clan and card names are not the card's** (Banu Haqim,
  Ministry, "The Hunt Club") (`blood-hunt-answers-design.md` §4).
- **A set derived from "the registry" has to name its card KIND.**
- **A parenthetical often DESCRIBES existing behaviour.**
- **Put the card's sentence in an open question**, not an accounting
  summary (`polling-votes-design.md` §9).

### Tests that lie

- **Empty for the wrong reason** — only negative-space assertions catch a
  too-permissive or too-narrow option list.
- **A guard clause in a test is a silent skip.** Build the fixture or
  assert it's there.
- **When every case is a negative, the test is about the FIXTURE.**
- **Pin the reason, not the count.**
- **A card in the fuzz decks is not a card the fuzz can PLAY.** Tally what
  is OFFERED. The ten seeds are a regression guard, not a search.
- **Red fuzz after a deck change is usually a latent engine bug dealt in.**
- **Test walkers prefer `pass`, then `end`.** Blood 0 enables a MANDATORY
  hunt (p. 21).
- **Measure on more than one deck, with negative and positive controls.**

### Things that drift

- **One question asked in two places will drift.** Funnel through one
  helper; re-point readers of the poorer record (`master-intercept-design.md` §1).
- **A target offered is not a target delivered** (`choosing-a-minion-design.md` §5).
- **A new `permanent` clause must be added twice** — destructure AND the
  negated guard in `addLocationAbilities` (`hunt-payouts-design.md` §5).
- **A spec field with no reader is a partial card no test can see.**
- **Adding a hook to a family? Re-read the siblings** (and
  `meetsRequirements`, both put-in-play compilers, card factories).
- **`seat.permanents` misses attached cards** — use `allEntries()`.
- **A rule welded to a card type is not shared** (`armed-mid-combat-design.md`).
- **"One place" is a claim to check** (`before-range-attachments-design.md`).
- **A vocabulary kept in a regex is a list nobody greps** — grep for a
  sibling's value (`blood-banking-locations-design.md`).
- **Half-right is the worst state for a bug** (`justicars-design.md`).
- **A path that emits the entry event by hand skips the shared helper**;
  a printed action TYPE is the same trap (`hunt-success-design.md` §1).
- **Copy an existing call's GUARDS before its shape.**
- **An event no reducer reads is a log line** (`out-of-turn-cancels-design.md` §5).
- **An enumerator in a re-offering window needs its own latch**
  (`table-ux-2026-09-20.md` §2).

### Reads and layers

- **Derived reads must be TOTAL** — `findMinion`, never `getMinion`.
- **Choice frames are a stack** — last raised is asked first.
- **A strike is chosen in one window and resolved in another**; so are
  prevention costs and announced target lists.
- **A filter on state the announcement changes is evaluated twice** —
  exclude the actor at enumeration, re-derive at resolution.
- **An early "nothing to do" return breaks when a constant term appears**
  (`table-pool-swings-design.md`).
- **Check what a layer is given before putting a condition in it**
  (`fee-stake-design.md`).
- **A field at TWO levels needs its READER checked.**
- **A handler lookup can't answer a per-mode question** — denormalize
  (`bleed-redirects-design.md`).
- **Write the answer down as a thing leaves play** (`ash-heap-resource-design.md`).
- **Anything scoped to a live frame is DERIVED, never stored.**
- **Which seat an ability belongs to is per-card**; for a seat permanent,
  `useAbility`'s `owner.seat` is the DECIDING seat
  (`hunting-ground-variants-design.md` §1).
- **Restoring a widget after a repaint means restoring inline style too.**
- **A feature that can't be discovered looks absent.**
- **A cross-product menu can become sequential pickers** — not where
  params are fixed at announcement (`cheap-tail-design.md` §1).
- **An option drawn on a card is a claim the card can do it** — probe the
  option list first (`table-ux-2026-09-20.md` §4).

---

## Version numbering (BINDING — owner rule)

- Lives in `src/version.ts` (`PLATFORM_VERSION`); `package.json` carries
  the same string and `tests/ui/version.test.ts` fails if they drift.
- **BUMP IT BY 0.0.1 EVERY TIME CHANGES ARE MADE**, docs-only changes
  included, in the same pass as the change.
- **THE PATCH DIGIT IS TWO DIGITS AND ROLLS OVER AT 99**: `0.11.99` →
  `0.12.00`. Write the padding.
- **Read the current version from the file**, never from a doc.

## No partial cards (BINDING — owner rule, 2026-09-08)

> *"We can't half-ass any card, ever. We need all cards added to this
> platform working at 100% entirely or we literally can't play the game
> correctly. Never skimp on building cards."*

- A card is in the pool only when it does everything it prints, vampire
  abilities included. "Reported as inert" is not implemented.
- Enforced by `tests/cards/no-partial-cards.test.ts` and `widenedCrypt` in
  `scripts/build-registry.mts`. Do not weaken either.

## Card registry rules

- `src/cards/registry.json` is **generated** — never hand-edit. Rebuild
  with `npm run cards:registry`.
- `config/supported.json` is hand-maintained; flip a card only with (a) an
  implementation and (b) a passing scenario test.
- Deck import reports unsupported cards — never silently drops them.

## Adding a card

1. Read the exact text from `src/cards/registry.json`; check rulebook and
   rulings for timing.
2. Express it as a `CardSpec` if the vocabulary covers it; extend the
   vocabulary if the pattern recurs; otherwise a bespoke `CardHandler` in
   `cards.ts`. **Never special-case the engine loop.**
3. Deterministic scenario test in `tests/cards/` via `runTrace`.
   **Assert the negative space.**
4. Flip it in `config/supported.json`, run `npm run cards:registry`.
   **`implementedIds` is only for a bespoke handler with NO spec.**
   Regenerate `docs/card-status-by-set.md`.
5. Add it to the fuzz decks in `tests/engine/fuzz-game.ts` (each seed runs
   from its own file in `tests/engine/fuzz/`).

### A WAVE

3–6 cards that **share a mechanic** (up to 10 with no new engine code).

1. Pick the family; check the pool can produce its targets.
2. Read the text from the raw snapshot, and the RULINGS.
3. Implement, test and admit each card as above.
4. Bump the version.
5. **`npm run typecheck`, `npm test`, `npx vite build`, `npm run
   simulate`** — all four, every wave.
6. Update `docs/pool-widening-design.md` §6, the baseline here, and
   regenerate `docs/card-status-by-set.md`.
7. Report library / crypt / total from `data/registry-report.txt`, and
   **the engine defects the wave uncovered**.

**Edit source files with the file-editing tools, never with shell string
surgery.** Shell is fine for JSON and read-only queries.

### Option-id conventions (trace tests match by prefix)

- `play:<Name>:<mode|->:<minion>:<params…>:<cardInstanceId>` — hand plays
- `ability:<Name>:<cardInstanceId>:<params>` — in-play abilities
- Built-ins: `pass`, `bleed:<minion>`, `hunt:<minion>`, `leave:<minion>`,
  `diablerize:<actor>:<victim>`, `rescue:<actor>:<victim>:<actorPortion>`,
  `block:<minion>`, `equip:<actor>:<source>:<card,card…>`, `strike:hand`,
  `press:continue|end`,
  `inf:add/take/out:<id>`, `inf:crypt`, `edge:gain`, `discard:<cardId>`,
  `end`
- `act:<Name>:<cardInstanceId>:<targetMinion>` — granted rush;
  `act:<Name>:<cardInstanceId>:<what>:<actingMinion>` for other grants
- `endcombat:<Name>:<cardInstanceId>`, `maneuver:credit`, `terms:<…>`,
  `vote:<source>:for|against` (source = minion id, `blood:<minion>:<offer>`,
  `edge`, `grant:<cardId>` / `grantFor:` / `grantAgainst:`, `caller`,
  `hunted:<minion>`, or `card:<id>`), `cancelvotes:<locker>:<target>`,
  `diablerize:offer:<blocker>:<victim>`,
  `choice:<Name>:<cardInstanceId>:<key>:<answer>` (declining is `pass`)

### The three gates that make an option vanish

1. **Stealth/intercept are only offered when NEEDED** (p. 26): use a
   **hunt** to make intercept live, a plain **bleed** to make stealth
   offerable.
2. **Only one LIMITED bleed bonus per action** (p. 10).
3. **Reactions live in state A**, and a wake needs a *locked* vampire.

## Testing (non-negotiable)

- Vitest: `tests/engine/` (kernel + fuzz), `tests/cards/`, `tests/ui/`,
  `tests/net/`, `tests/ai/`.
- Every card lands with a deterministic scenario test.
- Fuzz: seeded 4-seat games to completion; invariants are non-empty unique
  options, blood within [0, capacity], lock-at-announcement, pool/blood
  conservation by replay. Failures report their seed.

---

## Owner decisions on record

- **Never auto-skip a player.** Auto-pass is per seat, off by default. The
  pass clock is host-only, never on a seat's own turn, and only takes an
  offered `pass` (`docs/pass-timeout-design.md` §0).
- **Design docs get owner review before kernel code.**
- **Profiles are LOCAL ONLY.** No backend; room codes and join links only.
- **Stun:** lock the minion and add a stun counter; it doesn't unlock as
  normal, and that unlock phase burns all counters it had at the start of
  the turn.
- **NO HOUSE RULES WHERE THE RULES SPEAK** (2026-11-29). **A vampire's
  abilities work in torpor [LSJ 20011022]**; torpor bars only actions but
  leave torpor, blocks, reactions, votes (p. 34), title contests (p. 18)
  and combat (`docs/ready-only-audit-design.md`).
- **THE CARD'S OWN WORD WINS** (2026-11-25) over earlier general rulings
  (`first-blood-toreador-design.md` §0.1).
- **[ANK 20190425]**: an "as announced" card comes before any regular
  modifier or reaction, from any seat. One helper, `asAnnouncedOpen`.
- **A Methuselah MAY PAY THEIR LAST POOL** for a cost (p. 9, p. 44): gate
  is `seat.pool < cost`. Pool GIVEN or BID as an effect still stops at
  `pool - 1`. The AI's `selfOustGuard` is policy and stays.
- **A card whose playing minion has left play before it resolves FAILS**
  (no effect; a paid cost stays paid, never an action's own cost). A
  cancelled ACTION card doesn't lock, pay or spend its limit; other
  cancelled cards pay unless the canceller says "no cost is paid" (p. 16).
- **An action whose actor has left play fails** (`actorGone`, asked in
  `resolveAction`, `askBeforeSuccess`, `continueActionUnblocked`).
- **Open War's 4-counter payout goes to the card's CONTROLLER.**
- **The AI plays with what a player can see**: it searches
  `redactFor(state, seat)`, never the real `GameState`. It knows its deck's
  composition, never its order.
- **Hand play** (`hand-play-design.md` §10, §9.5): combat cards and any
  vampire are in; a lasting clause that loosens a gate or restricts an
  opponent is ENFORCED through a built rule, or the card is refused.

## Known deviations (intentional)

- Clan-change and sect-change are out of scope, except Trophy: Chosen's
  "becomes Sabbat" and Go Anarch by hand (`hand-play-design.md` §13.12).
- A referendum whose terms have no legal choice passes with no effect,
  except where [LSJ 20100129] refuses the call (Lextalionis,
  `refAttachToChosen`).
- Equipment combat credits are read once, when the combat frame is pushed
  [RTR 20010710].
- Fuzz games draw at `maxTurns`.
- The acting minion may unlock mid-action; "locked at announcement" is the
  invariant.
- **Which windows open is a hidden-information rule**
  (`meialua-ideas-design.md` §2.2): `seatCouldPlayIn` is the one question;
  `LocalTransport` answers a lone pass after 1–3 s; trace tests skip
  all-pass openings through `runTrace`'s `passCeremony`.

## Key seams to know

- **`registryFor(state, base)` is the per-game registry** for hand play;
  every place that builds an engine must call it (the UI through
  `freshEngine(setup)`).
- **`src/engine/wire.ts`**: a NEW event type MUST declare who saw its card.
- **`src/ui/botagent.ts`** is the one place a bot is built.
- **A new combat cycle step** must be listed in `settleCombat`,
  `combatDecision` AND `applyCombatPass`.

---

## Running it

The owner doesn't run terminal commands to play. **`Play VTES.bat`** runs
`npm install` on first use, then `npm run play`; its console window IS the
server. Change the `play` script, not the batch file.

## Commands

- `npm run play` / `dev` / `build` / `preview` / `typecheck` / `test` /
  `test:watch`
- `npm run simulate` (`-- --games 200 --seed 7 --verbose`; non-zero on
  error); `npm run simulate:politics` for anything touching referendums
- `npm run bench` — fair mirror-match AI comparison
  (`--style <name> [--against-style <name>]`)
- `npm run cards:fetch` → `cards:sets` → `cards:registry`; `cards:twda`

## Working with the owner

- Experienced game developer (JS/HTML, Godot), **new to TypeScript, npm
  and terminals** — explain toolchain steps plainly, give exact commands.
- **Plan before code**; present tradeoffs; walk through decisions. When a
  rule is ambiguous, **cite the rulebook and ask**.
- **Report the card count with every card wave** and regenerate
  `docs/card-status-by-set.md`.
- The owner finds real bugs at the table. Check the rules before assuming
  it's cosmetic; when the engine is right, say so with the citation.

## Reference material: Cockatrice

A Cockatrice source tree sits in the repo folder as **reference only**
(gitignored, GPL-2.0). **Never port its code, even by hand-translating.**
Patterns only (`docs/cockatrice-lessons.md`).

---

## Design docs

One file per mechanic under `docs/`, named `<mechanic>-design.md`.
**Read the doc before touching the mechanic.** `ls docs/` for the list;
the full categorized index is in
`docs/project-memory-archive-2026-12-09.md`.

**Start here:** `impulse-design.md` (frame stack, §10 citations),
`card-primitives.md` (CardSpec vocabulary), `partial-support.md` (the
ledger), `pool-widening-design.md` §6 (every wave, newest first),
`hand-play-design.md` (hand play).

## What a new session should read first

1. This file. The scope lock, architecture principles, registry rules and
   testing rules are binding.
2. The lessons section.
3. The design doc for whatever mechanic is in play, and
   `docs/partial-support.md` before designing against any deferral —
   verified against the tree.
4. For a card wave: `docs/pool-widening-design.md` §6,
   `docs/card-status-by-set.md` and "A WAVE" above.

Do not relitigate the settled decisions without the owner raising it.
