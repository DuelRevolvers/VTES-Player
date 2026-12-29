# Cards

What's next, and what waits on the owner: `docs/status/cards.md`.

## The pool

- **No partial cards** (owner, 2026-09-08). A card is in the pool only when it does everything it prints, vampire abilities included. `tests/cards/no-partial-cards.test.ts` and `widenedCrypt` in `scripts/build-registry.mts` enforce this; don't weaken either.
- **The library** is the V5 product line (`config/v5-sets.json`) plus every legacy card that's built. **The crypt** is the V5 sets plus the clans opened in `config/crypt-groups.json`. Opening a clan admits only the vampires that are already whole. Ask the owner before opening each one.
- **`config/supported.json` is edited by hand.** Add a card only with an implementation and a passing scenario test.
- **These files are generated; never edit them by hand:** `src/cards/registry.json`, `src/cards/catalog.json`, `src/cards/deck-norms.json`, `src/cards/rulings.json`, and `src/cards/hand-built.json` (all from `npm run cards:registry`; the last by `scripts/build-hand-built.mts`), and `docs/card-status-by-set.md`.
- **`cards:registry` needs `data/vtes-raw.json`,** which isn't in Git. In a new worktree, copy it from the main folder first. To refresh the card data, run `npm run cards:fetch`, then `cards:sets`, then `cards:registry`.
- **Deck import reports unsupported cards.** It never drops one silently.

## Add a card

1. Read the exact text in `src/cards/registry.json` or the raw data, and its rulings, before you choose the type. A near miss in the type is invisible to every test you'd write (`docs/cancel-in-combat-design.md`).
2. Express it as a `CardSpec` (`docs/card-primitives.md`). If the pattern recurs, extend the vocabulary; otherwise write a bespoke `CardHandler` in `src/cards/effects/cards.ts`. Never special-case the engine loop.
3. Write a deterministic scenario test in `tests/cards/`, including what must not be offered.
4. Add it to `config/supported.json`, and run `npm run cards:registry`. `implementedIds` is only for a bespoke handler with no spec.
5. Add it to the fuzz decks in `tests/engine/fuzz-game.ts`.

A built card gets its by-hand version from the readers or its spec by itself. A new bespoke card needs a short by-hand spec in `src/cards/effects/byhand-cards.ts`, or a reason in `LEFT_OUT` there; the registry test (`hand-play-built-registry.test.ts`) fails until it has one. Sort a new `CardHandler` hook in `HOOKS` in `byhand.ts`, and a new `CardSpec` field in `SPEC_FIELDS`. A test's option list holds by-hand options only if the switch was used.

## Build a wave

A wave is 3–6 cards that share a mechanic, or up to 10 with no new engine code. Sequence by mechanic, never alphabetically, and aim at the unfinished decks in the "Precon decks outside V5" table of `docs/card-status-by-set.md`.

1. Pick the family, and check that the pool can produce its targets.
2. If the family needs an ability the engine lacks, build it (owner, 2026-09-12). Write the design section first and get it reviewed. Defer only an inert card, or a clause the pool can't express.
3. Build, test, and admit each card as in the preceding section.
4. Regenerate the status table: `node scripts/card-status-by-set.cjs > docs/card-status-by-set.md`.
5. Run `npm run check`.
6. Add the wave to `docs/pool-widening-design.md` §6, newest first, and update `docs/status/cards.md`.
7. Report the library, crypt, and total counts from `data/registry-report.txt`, and every engine defect the wave uncovered.

## Lessons: before you build

- **A deferral, a recorded deviation, and "the engine has no such mechanic" are claims about the code as it was.** Check the tree. Grep for the verb the rule uses, not the noun you'd name it (`docs/borrowed-minions-design.md` §1). Re-derive a family's exclusions from the card text, not the ledger (`docs/title-riders-design.md` §1).
- **A card can be whole and still inert.** Filter candidates by what the pool can produce first (`docs/stealable-locations-design.md` §1). A new inert card stays out; `docs/decisions.md` lists the exceptions.
- **A clan icon on a minion card is a requirement** (p. 10). Masters are the exception.
- **The registry's clan and card names are not the card's:** Banu Haqim, Ministry, and "The Hunt Club" are spelled otherwise (`docs/blood-hunt-answers-design.md` §4).
- **A set derived from "the registry" has to name its card kind.**
- **A parenthetical often describes existing behavior.**
- **Put the card's sentence in an open question,** not an accounting summary (`docs/polling-votes-design.md` §9).

## Lessons: things that drift

- **A new `permanent` clause must be added twice:** the destructure and the negated guard in `addLocationAbilities` (`docs/hunt-payouts-design.md` §5).
- **A spec field with no reader is a partial card no test can see.** A field at two levels needs its reader checked.
- **When you add a hook to a family, re-read the siblings,** `meetsRequirements`, both put-in-play compilers, and the card factories. Copy an existing call's guards before its shape.
- **A rule welded to a card type is not shared** (`docs/armed-mid-combat-design.md`).
- **A vocabulary kept in a regex is a list nobody greps.** Grep for a sibling's value (`docs/blood-banking-locations-design.md`).
- **A path that emits the entry event by hand skips the shared helper.** A printed action type is the same trap (`docs/hunt-success-design.md` §1).
- **A target offered is not a target delivered** (`docs/choosing-a-minion-design.md` §5).
- **A handler lookup can't answer a per-mode question.** Denormalize (`docs/bleed-redirects-design.md`).
- **Which seat an ability belongs to is per card.** For a seat permanent, `useAbility`'s `owner.seat` is the deciding seat (`docs/hunting-ground-variants-design.md` §1).
- **A cross-product menu can become sequential pickers,** but not where the parameters are fixed at announcement (`docs/cheap-tail-design.md` §1).
