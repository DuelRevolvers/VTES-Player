# Card status

What's next for building cards. Update this file in place. The history of each wave is in `docs/pool-widening-design.md` §6, and how to build a wave is in `src/cards/CLAUDE.md`.

## Next

No bundle is open. The owner chooses the next one.

Bundles A to H are finished. Bundle H, Anarchs, was the last (December 24, 2026; `docs/anarchs-design.md` §8). Its three decks are whole. It also built the merge of a base and an advanced vampire (§8.8), so an advanced vampire can now join the pool when its own text and its `[MERGED]` line are built.

One known engine gap has no owner decision yet: the engine draws a replacement before the as-played period, and page 7 puts the draw after it (`docs/brujah-camarilla-design.md` §13.8, row 9). Only Infernal Pursuit draws at the right time.

The prisci vote as one block of 3, decided by their ballots (`docs/ballots-design.md` §2).

## Approved, not built

The owner approved these answers on December 24, 2026, and said not to build them yet. Ask before you start.

- **Shroud of Decay's superior is directed at the prey.** The glossary calls an ash-heap action undirected, but this card prints Ⓓ and burns the prey's pool, and cards override the rules (the Golden Rule for Cards). This changes `docs/ash-heap-design.md` §5 and two tests.
- **Bloodlust can choose any minion,** because it says "Choose X minions" and not whose. This replaces the reading in `docs/bearer-rush-grants-design.md`.
- **Secure Haven's bearer isn't fed by another Methuselah's Patshiv,** because it can't be the target of their actions.

Two answers keep what's built: Pulse of the Canaille's inferior is undirected, because it targets nobody, and so is Guard Duty, whatever location it chooses.

## Waiting on the owner

- **Whether to fix two bugs:** hand play still takes "directed" from the printed Ⓓ (`src/ui/handcards.ts`), and Distraction and Horseshoes can target a minion that has Secure Haven.
