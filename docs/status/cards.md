# Card status

What's next for building cards. Update this file in place. The history of each wave is in `docs/pool-widening-design.md` §6, and how to build a wave is in `src/cards/CLAUDE.md`.

## Next

No bundle is open. The owner chooses the next one.

Bundles A to H are finished. Bundle H, Anarchs, was the last (December 24, 2026; `docs/anarchs-design.md` §8). Its three decks are whole. It also built the merge of a base and an advanced vampire (§8.8), so an advanced vampire can now join the pool when its own text and its `[MERGED]` line are built.

One known engine gap has no owner decision yet: page 7 says that cards replaced later reduce your hand size, but `handSizeOf` ignores held replacements (`docs/replacement-timing-design.md` §7).

The prisci vote as one block of 3, decided by their ballots (`docs/ballots-design.md` §2).

## Approved, not built

The owner answered these on December 24, 2026 (`docs/decisions.md`):

- **Emerson Bridges:** read "Washington, DC" as "Washington, D.C." when they're played by hand.
- **Secure Haven and later choices:** first audit the riders and referendum terms that choose a minion, and write a short design for the owner to review.

## Known bugs, not approved to fix

- Shroud of Decay's superior removes the top seven cards instead of letting the player choose them [LSJ 20090710], and burns 3 pool with fewer than seven.
- The Platinum Protocol picks its minion at announcement instead of at resolution [ANK 20240706].
- Kaymakli Barrier's surcharge on directed actions isn't gated for cards with a blood cost.
- The `actionBurnBloodOrDamage` effect can't choose the acting minion's own retainers.
- Hand play treats the actions that others take on Mary Johnson, Olga Triminov, and Maldavis as those vampires' own.

Older ones are in `docs/anarchs-design.md` §7.

## Waiting on the owner

Whether to fix the known bugs, and which cards come next.
