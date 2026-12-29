# Engine

Engine changes need a design doc that the owner has reviewed. Read the mechanic's own doc before you change it.

## How it works

- **Windows are first-class.** The loop finds whose decision it is, lists the legal options, asks that seat's `Agent`, applies the answer, and repeats. Cards register handlers into windows; none is special-cased into the loop.
- **`playerView` is the hidden-information boundary.** Which windows open is part of it: `seatCouldPlayIn` is the one question, and `LocalTransport` answers a lone pass after 1–3 s so that the timing reveals nothing (`docs/meialua-ideas-design.md` §2.2).
- **State is fully serializable,** and a replay of the commands reproduces the game exactly.

## Seams

- `registryFor(state, base)` is the per-game registry for hand play. Every place that builds an engine must call it; the UI does so through `freshEngine(setup)`.
- Once `state.handPlayBuilt` is there, `registryFor` also wraps built handlers. `tableCommand` asks for a new registry through `RegistryBuilder` when the switch changes, so read `engine.registry` each time and never keep it.
- An engine hook call about a play must pass its variant or params (`playedVersion`).
- A new event type must declare who saw its card, in `src/engine/wire.ts`.
- A new combat cycle step must be listed in `settleCombat`, `combatDecision`, and `applyCombatPass`.
- `src/ui/botagent.ts` is the one place a bot is built.

## Rulings built in

Each of these can look like a bug. Don't "fix" one without the owner.

- **Abilities work in torpor** [LSJ 20011022]. Torpor bars only actions other than leaving torpor, blocks, reactions, votes (p. 34), title contests (p. 18), and combat (`docs/ready-only-audit-design.md`).
- **"As announced" comes first** [ANK 20190425]: such a card is played before any regular modifier or reaction, from any seat. The one helper is `asAnnouncedOpen`.
- **A Methuselah may pay their last pool** for a cost (p. 9, p. 44), so the gate is `seat.pool < cost`. Pool given or bid as an effect stops at `pool - 1`. The AI's `selfOustGuard` is policy, not a rule, and stays.
- **A card whose playing minion has left play fails:** it has no effect. A cost already paid stays paid, and an action's own cost, which is due at resolution, isn't paid. The same goes for an action whose actor is gone (`actorGone`, asked in `resolveAction`, `askBeforeSuccess`, and `continueActionUnblocked`).
- **A canceled action card** doesn't lock, pay, or use its limit. Other canceled cards pay, unless the canceller says "no cost is paid" (p. 16).
- **Stun:** lock the minion and add a stun counter. It doesn't unlock as normal, and that unlock phase burns all the counters it had at the start of the turn.
- **Open War's 4-counter payout** goes to the card's controller.
- **Equipment combat credits** are counted once, when the combat frame is pushed. "Cannot use equipment" takes away the unspent ones, and what else the card gives its bearer, only while the bar lasts [RTR 20010710]. Read and spend them through `usableCredits` and `spendCredit` (`docs/anarchs-design.md` §8.7).
- **A referendum with no legal choice of terms** passes with no effect, except where [LSJ 20100129] refuses the call (Lextalionis, `refAttachToChosen`).

## Known deviations (intentional)

- Fuzz games end in a draw at `maxTurns`.
- The acting minion may unlock mid-action. The invariant is "locked at announcement".

## Lessons: things that drift

- **One question asked in two places will drift.** Funnel it through one helper, and re-point readers of the poorer record (`docs/master-intercept-design.md` §1). "One place" is itself a claim to check (`docs/before-range-attachments-design.md`).
- **`seat.permanents` misses attached cards.** Use `allEntries()`, or `activeEntries()` to call hooks: it skips a retainer that lost its abilities (`docs/anarchs-design.md` §8.3).
- **An event no reducer reads is a log line** (`docs/out-of-turn-cancels-design.md` §5).
- **An enumerator in a re-offering window needs its own latch** (`docs/table-ux-2026-09-20.md` §2).
- **Half-right is the worst state for a bug** (`docs/justicars-design.md`).

## Lessons: reads and layers

- **Derived reads must be total:** `findMinion`, never `getMinion`.
- **Read a title with `effectiveTitle`, never `m.title`:** a title that doesn't fit its vampire's sect gives nothing (p. 39, `docs/anarchs-design.md` §8.2). In the same way, `actionTargets` says who an action is directed at.
- **A minion can be two cards** (a merged vampire, p. 37). Ask `isOwnCard`, never `card.id === m.id` (`docs/anarchs-design.md` §8.8).
- **Choice frames are a stack:** the last one raised is asked first.
- **A strike is chosen in one window and resolved in another.** So are prevention costs and announced target lists.
- **A filter on state that the announcement changes is evaluated twice.** Exclude the actor at enumeration, and re-derive at resolution.
- **An early "nothing to do" return breaks when a constant term appears** (`docs/table-pool-swings-design.md`).
- **Check what a layer is given before you put a condition in it** (`docs/fee-stake-design.md`).
- **Write the answer down as a thing leaves play** (`docs/ash-heap-resource-design.md`).
- **Anything scoped to a live frame is derived, never stored.**
