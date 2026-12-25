# Card status

What's next for building cards. Update this file in place. The history of each wave is in `docs/pool-widening-design.md` §6, and how to build a wave is in `src/cards/CLAUDE.md`.

## Next

**Bundle J, the two Red List decks, is next** (`docs/red-list-design.md`). The owner asked for the rest of the precons, 18 decks in six bundles, in the order in `docs/precon-bundles-plan.md` §6.

Bundles A to I are finished. Bundle I, four Sabbat clan decks, was the last (December 25, 2026; `docs/sabbat-clans-design.md` §8). Its four decks are whole. Bundle H, Anarchs, built the merge of a base and an advanced vampire (§8.8), so an advanced vampire can now join the pool when its own text and its `[MERGED]` line are built.

One known engine gap needs a design: some hand size changes don't make anyone draw or discard, such as a vampire with a "while ready" bonus going to torpor or burning (Christanius Lionel, Carmelita Neillson). Seed 28 of the Sabbat clans fuzz table fails for this reason, so that table leaves it out (`docs/held-hand-size-design.md` §9).

The prisci vote as one block of 3, decided by their ballots (`docs/ballots-design.md` §2).

## Approved, not built

Nothing.

## Known bugs, not approved to fix

- Marchesa Liliana removes the top seven cards of your ash heap instead of letting you choose them. An ash heap has no order [LSJ 20090710].
- Revelation of the Serpent burns the 2 counters without asking and picks the minion itself, though the card says "can".
- The `actionBurnBloodOrDamage` effect can't choose the acting minion's own retainers.
- Hand play treats the actions that others take on Mary Johnson, Olga Triminov, and Maldavis as those vampires' own.
- Vast Wealth leaves equipment that its finder can't afford in the library, although paying for it isn't optional [RTR 19941109].
- Redeem the Lost Soul and a hand-played Possession treat a library card that became a vampire (The Embrace) as a vampire in an ash heap. It isn't one [LSJ 20020115].
- Open War's fund and Maabara's move to the library don't need or spend the master phase action that both cards print.
- Storage Annex takes a card from your hand, and you don't draw to replace it (p. 7). It's in Sabbat War's Brujah antitribu deck, so a fuzz table with that deck fails.
- The Anarch Free Press, Kumpania, Gather, and Pit of Contemplation count as locations, but their text doesn't call them that.
- Blood Fury doesn't stop prevention that recurs each round, such as Tranquility Shield's.
- AK-47's additional strike ignores the limit of one limited strike (p. 30). Each strike with the gun gives another, so a round can go on without end.
- A slave with no ready member of its clan is still offered directed action cards.
- Uncontrolled Impulse counts Elen Kamjian's mandatory bleed as non-mandatory, and doesn't count action cards or granted actions.

Older ones are in `docs/anarchs-design.md` §7.

## Waiting on the owner

- Does a burned vampire count toward Shroud of Decay's "7 cards"? The game counts only library cards for it, but it counts burned vampires for Marchesa Liliana. Recommended: yes, it counts, because The Gate of Acheron says "library card" and these two say "cards".
- Whether to fix the known bugs.
