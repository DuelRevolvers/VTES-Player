# Bots keep a blocker back

**Status:** approved 2026-12-31.

**The goal:** a bot keeps a blocker back when a bleed could oust it. The life-or-death rule is the same for every playstyle and difficulty. Below that, styles can differ.

## 1. What goes wrong today

Acting locks a minion (p. 18), and it stays locked until its controller's next unlock phase (p. 17). Your predator's turn comes last before yours, and only ready unlocked minions of the bleed's target can block the bleed (p. 25). So each minion that acts can't block your predator.

The bots never weigh that. A bleed scores 12 or more and ending the minion phase scores 0.4, so every ready minion acts. `scoreBlock` does value a block that stops an ousting bleed (+50), but by then nobody is unlocked.

Measured over 880 games between Normal bots, on four mixed four-player tables:

| When a bot ended its turn | Rounds | Ousted by a bleed before its next turn |
| --- | --- | --- |
| Its predator's face-up bleed could oust it, and nobody was free to block | 2,215 | 68% |
| The same, with somebody free to block | 404 | 27% |

Of the 2,014 bots ousted by a bleed, 88% had a ready minion but nobody free. For Hard bots it was 90% of 1,077, over 440 games. The two rows are different positions, so the gap between them isn't all due to the blocker.

## 2. The rule

**The threat** is what the predator's minions could bleed for on their next turn, from face-up cards: the whole bleed of each ready minion that will unlock, each bleeding once (p. 20).

**The guard** is the smallest number of blockers that keeps the bot alive, if each one stops the biggest bleed left. With 5 pool against bleeds of 3, 2, and 1, the guard is one: stopping the 3 leaves 3. With 3 pool, it's two.

A bot counts as possible blockers its ready unlocked minions that no card bars from blocking. The rule then applies in four places:

1. **Its own actions.** A minion doesn't act if that would leave fewer blockers than the guard. The minions with the best actions still go first, so the one that stays back has the least to do.
2. **Blocks before the predator's turn.** Blocking locks the blocker (p. 27), so the bot doesn't spend its guard on another player's action.
3. **Blocks on the predator's turn.** The +50 for stopping an ousting bleed also counts the bleeds still to come. Today, a bot with 3 pool can let three bleeds of 1 through when its blocker would lose the fight, because no single one ousts it.
4. **Transfers.** In the influence phase, a bot doesn't move the pool that would make its guard too small. Without this, it could let everyone act at 8 pool and then transfer down to 4.

**When the rule doesn't apply:**

- **Only two players are left** (§4). Each is the other's predator and prey, so both bots would hold back and the game would stall.
- **Nothing would save it.** If all its possible blockers aren't enough, the bot plays on as today and tries to win the race.
- **The action ousts its prey.** That gives 6 pool and a victory point (p. 37). The bot then counts again.
- **The action is mandatory,** such as a hunt by a vampire with no blood (p. 19).
- **The minion couldn't block anyway,** such as a vampire leaving torpor.

## 3. What the bot can't know

It reads no hands and no ash heaps (`docs/decisions.md`), so it doesn't foresee bleed modifiers, action cards, stealth, a bleed redirected by another player, or a new minion that comes into play. A kept-back blocker helps, but it isn't a guarantee.

**No safety margin.** I tried counting extra bleed for cards in the predator's hand. Each row is 1,408 games against today's Normal bot, on the same deals, without the two-player exception:

| Version | Lead in victory points per seat | Games drawn |
| --- | --- | --- |
| Face-up bleed only | +0.02 ±0.08 | 3 |
| 1 more | −0.02 ±0.08 | 10 |
| 2 more | −0.12 ±0.08 | 20 |

A margin of 2 makes the bots weaker, and more caution means more stalled games. So the rule uses face-up numbers only.

## 4. Stalled games

Without the two-player exception, the rule stalls games. A trial game stops as a draw after 60 turns, but a real game has no turn limit, so it could drag on.

| Hard bots, rule against today | Games | Draws |
| --- | --- | --- |
| Rule at any number of players | 1,056 | 96 (9%) |
| The same, on the deals of the next row | 352 | 29 (8%) |
| Rule off at two players | 352 | 14 (4%) |

Of the 96 draws, 82 had two players left and 14 had three. With the exception, Normal bots drew none of 704 games. Also letting one minion act every turn made no further difference.

**Measured with Hard bots:** 352 games for each version, on the same deals, played to 240 turns.

| Hard bots | Past 60 turns | Never finish |
| --- | --- | --- |
| Before | 7 | 4 |
| With the rule only | 27 | 13 |
| Finished build: the rule and the discard change | 22 | 6 |

So about the same number of games never finish, but more of them run long.

**The cause** is older than the rule. No bot discards by choice (`discard` is −1 and `pass` is 0.5), so a hand of unplayable cards stays forever. When every bot has one, and a free blocker, the same round repeats. The rule makes that more common, and it happens with three or four players too.

**The discard change** (approved 2026-12-31). In its discard phase, a bot whose hand hasn't changed since the last one began discards one card, if it would otherwise do nothing: a second copy first, and then the card held longest. It doesn't when its library is empty, or when a discard costs pool (Camarilla Threat). `src/ai/stale-hand.ts` remembers the hand for both bots (`tests/ai/stale-hand.test.ts`).

## 5. Styles

The rule has no weight, so no playstyle can turn it off, and it's the same at both difficulties.

Below it, **styles don't get their own caution for now.** The trials say that more caution costs strength. Styles still differ in what they already set: how much they value a block, how much pool they hold, and which actions they prefer. If the owner wants a more careful Turtle, a margin of 1 for that style alone is the version to try.

## 6. What to build

- **`src/ai/guard.ts`** (new, pure): the threat, the guard, and one question, "does this option break the guard?". Both bots call it, so they can't drift apart.
- **`HeuristicAgent`:** an option that breaks the guard scores below every ordinary option, and still above ousting itself. A forced choice still gets made.
- **`SearchAgent`:** it drops those options before it searches, unless nothing else is left. Its lookahead stops when an action resolves, so it can't see the predator's turn.
- **Two public facts from the engine,** because a bot's view doesn't have them. Neither changes a rule or an option id:
  - `PlayerView.predatorBleeds`: each predator minion that will be able to bleed, with the amount from `prospectiveBleed`. It respects stun and cards that stop an unlock (`unlockSuppressed`).
  - `playCard.announces`: true on an action card, because some plays in the minion phase aren't actions and don't lock.
- **A reason in the game log,** in public words, when a bot ends its minion phase early for this: "keeps a blocker back". Everything that it's based on is face up.

Existing saves load as before, and no setting changes. A replay runs from its recorded commands, so it isn't affected.

**How the build reads §2 where it left room:**

- **Predator minions that count.** "Will be able to bleed" leaves out a vampire that must hunt (p. 21), a minion that can't pay for its bleed (Minor Boon), and a borrowed minion that goes home first. "Will unlock" also covers a counter burned instead of unlocking (Touch of Oblivion) and an unlock that costs too much blood (Whispers of the Nictuku).
- **The bot's own blockers.** One borrowed until the end of the turn doesn't count, because it goes home before the predator's turn. The bars that count are the ones on the blocker itself.
- **Place 1.** An ability in play never announces an action, so none is refused. The engine offers granted actions as `useEntryAction`, which counts.
- **Place 2.** A bleed at the bot costs pool if it's let through. If the guard couldn't save the bot after that, the block isn't refused.
- **Place 3.** The +50 applies only when stopping this bleed saves the bot, with its other blockers taking the rest. It doesn't tell a bot to save its blocker for a bigger bleed. A block of the predator's other actions on that turn isn't refused either.
- **Place 4.** A crypt draw and a merge also cost 1 pool from the transfers (pp. 36–37), so they get the same test. Pool costs of cards and abilities don't. A bot with no minion in play is exempt, as it already was for the pool it holds.
- **`predatorBleeds` is there only where it can matter:** in the seat's own minion and influence phases, and during an action that it may block.
- **The log reason** appears only when a basic action, such as a bleed or a hunt, is what the bot held back. If it held back only a card, it says nothing, because a line would show that it holds one.

## 7. Tests and measurements

**Unit tests:** the guard's arithmetic; each of the four places; each exception; two players, where the rule is off; every style and both difficulties keep the same guard; and swapping hidden cards changes nothing (`tests/ai/information-boundary.test.ts`).

**Before and after, in the bench:** Normal and Hard, on the four mixed tables, one mirror table, and one five-player table, at 3,000 or more games for the mixed tables. Then `npm run check` and `npm run simulate:politics`.

**It ships if:**

- fewer at-risk rounds end in an oust by a bleed. Between Normal bots, the trial went from 60% (640 of 1,062) to 50% (540 of 1,081). Without the two-player exception it was 38%, so part of the benefit pays for games that finish
- it isn't measurably weaker at either difficulty
- neither difficulty draws measurably more games than today
- the slowest decision doesn't get measurably slower

**Results of the finished build (2026-12-31),** against the bots before it, in victory points per seat:

| Table | Normal | Hard |
| --- | --- | --- |
| Four mixed tables | +0.06 ±0.05 (3,168 games) | +0.13 ±0.09 (1,056 games) |
| Mirror | +0.17 ±0.15 (352) | −0.03 ±0.21 (176) |
| Five players | +0.04 ±0.15 (330) | +0.21 ±0.20 (165) |

At-risk rounds that ended in an oust by a bleed went from 61% to 42% for Normal bots, and from 56% to 32% for Hard bots. The slowest Hard decision took 0.5 seconds, as before. The Hard bench stopped at 1,056 mixed games, short of the 3,000 planned, because its lead was already outside the margin.

The bar on draws isn't met at 60 turns: 22 Hard games ran past that, against 7 before (§4). Measured by games that never finish, it's 6 against 4, which is no measurable difference.

## 8. Owner decisions (2026-12-31)

1. **The rule is off when only two players are left** (§4), at every style and difficulty, because otherwise the endgame can stall.
2. **The rule covers transfers** (place 4).
3. **No style gets extra caution for now** (§5), because more caution cost strength in the trials.
4. **Both bots discard from a hand that hasn't changed** (§4), because games got stuck when every bot held a dead hand.
