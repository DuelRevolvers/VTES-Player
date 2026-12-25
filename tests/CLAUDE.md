# Tests

Every card lands with a deterministic scenario test in `tests/cards/`, written with `runTrace`. Run one file with `npx vitest run tests/cards/<name>.test.ts`. Run everything with `npm run check`.

The fuzz test plays seeded four-seat games to the end and reports the seed of a failure. Its invariants are options that are unique and not empty, blood within [0, capacity], lock at announcement, pool and blood conserved by replay, and each crypt card in one place. Its decks hold every card, so one bundle's cards almost never come up: `tests/engine/fuzz-decks.ts` plays the same game with real preconstructed decks. Add a table and a few seeds there when a bundle completes its decks.

## Tests that lie

- **Empty for the wrong reason.** Only an assertion about what must not be offered catches an option list that's too wide or too narrow. Assert the negative space in every card test.
- **A guard clause in a test is a silent skip.** Build the fixture, or assert that it's there.
- **When every case is a negative, the test is about the fixture.**
- **A check right after a play proves nothing about draws.** The as-played window is still open, and no card is replaced until it closes (`docs/replacement-timing-design.md`). Pass until the `cardPlay` frame is gone, and then check.
- **Pin the reason, not the count.**
- **A card in the fuzz decks isn't a card the fuzz can play.** Tally what's offered. The seeds are a regression guard, not a search.
- **Red fuzz after a deck change is usually a latent engine bug that got dealt in.**
- **Test walkers prefer `pass`, then `end`.** A vampire at 0 blood must hunt (p. 21).
- **Measure on more than one deck,** with negative and positive controls.

## Three gates that make an option vanish

1. **Stealth and intercept are offered only when they're needed** (p. 26). Use a hunt to make intercept live, and a plain bleed to make stealth offerable.
2. **Only one limited bleed bonus applies per action** (p. 10).
3. **Reactions live in state A,** and a wake needs a locked vampire.

Trace tests also skip openings where every seat passes, through `passCeremony` in `runTrace`.

## Option ids

Trace tests match these by prefix:

- `play:<Name>:<mode|->:<minion>:<params…>:<cardInstanceId>`: a card from hand. A second one that ends in `:credit` spends an optional discount (Inner Essence)
- `ability:<Name>:<cardInstanceId>:<params>`: an ability in play
- `act:<Name>:<cardInstanceId>:<targetMinion>`: a granted rush
- `redlist:mark:<minion>` and `redlist:rush:<actor>:<minion>`: the mark, and the rush into a marked Red List minion (p. 41)
- `act:<Name>:<cardInstanceId>:<what>:<actingMinion>`: any other granted action
- `choice:<Name>:<cardInstanceId>:<key>:<answer>`: a choice; declining is `pass`
- `vote:<source>:for|against`, where the source is a minion id, `ballot:<minion>` (a priscus), `blood:<minion>:<offer>`, `ownblood:<minion>`, `edge`, `grant:<cardId>`, `grantFor:`, `grantAgainst:`, `caller`, `hunted:<minion>`, or `card:<id>`
- `endcombat:<Name>:<cardInstanceId>`, `cancelcombat:<Name>:<minion>` (the acting minion's, Stone Travel), `maneuver:credit`, `maneuver:blood`, `strike:ranged:<damage>`, `terms:<…>`, `cancelvotes:<locker>:<target>`, `diablerize:offer:<blocker>:<victim>`
- Built in: `pass`, `end`, `bleed:<minion>`, `hunt:<minion>`, `leave:<minion>`, `anarch:<minion>` (the Become Anarch action, p. 24), `block:<minion>`, `diablerize:<actor>:<victim>`, `rescue:<actor>:<victim>:<actorPortion>`, `equip:<actor>:<source>:<card,card…>`, `strike:hand`, `strike:card` (the strike card already played for its maneuver), `press:continue|end`, `inf:add/take/out:<id>`, `inf:merge:<uncontrolled id>` (p. 37), `inf:crypt`, `edge:gain`, `discard:<cardId>`, `burn:intercept:<minion>`, `burn:bleed:<minion>`
