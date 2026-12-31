# Option listing cost design

**Status: built December 31, 2026.** The owner approved it the same day, and answered yes to both questions at the end.

## The problem in plain words

Some vampires can't take directed actions: Rabbat, The Sewer Goddess, and a slave whose controller has no ready member of the right clan. To respect that, the game tries each of that vampire's options on a scratch copy of the game, and drops the option if it turns out to be directed. The trial itself is quick. The waste is in how it starts. The copy is told only the option's name, so it lists every legal move at the table again to find the option with that name. It then throws the list away.

In the fuzz games, a seat can have 55 vampires in play, and one full list takes about 1 second. Rabbat could name 210 targets for Harass at one slow decision, and 214 for Bum's Rush at another. Each target is a separate trial, so each one builds the full list again: over three minutes for one decision. Harass isn't at fault. Any card with many targets does this.

## Recommended fix

Give the copy the option itself, not its name. The game is already holding the option, so there's nothing to look up. The slowest known decisions drop from 203 and 246 seconds to about 4.5 seconds, and offer exactly the same options. It removes the repeated question and adds no cache, so nothing can go stale. No card is named.

## What you would notice

- **The full check gets much shorter.** In the last saved check, seed 4 took 972 seconds and seed 88 took 469. The next longest part took 263. I estimated 5 to 6 minutes in all instead of about 17. With the fix built, the full check took 357 seconds.
- **I don't expect normal games to feel different.** With real decks (Red List seeds 1, 5, and 7), no decision took more than 0.3 seconds before or after the fix. I didn't measure games between the real bots.

## The cause in the code

All of it is in `src/engine/engine.ts`:

1. `dp` sends each finished list through `withoutBarredDirectedActions` (line 16384).
2. For each card or in-play option of a barred minion, that calls `announcesBarredDirected(o.id, …)` (line 16416), which makes a `trialCopy`.
3. The copy runs `choose(optionId)` (line 18448). `choose` starts with `decide(false)`, which builds the whole minion phase list, and uses it only to find the option by id.

Counted at seed 88, step 8,945 (Bum's Rush in hand, 194.65 seconds with counters on):

| What | Calls | Time | Options built |
| --- | --- | --- | --- |
| The real list | 1 | 1.06 s | 11,639 |
| Trials | 214 | 193.57 s | |
| Lists built inside the trials and thrown away | 214 | 189.68 s | 2,490,746 |
| Copies of the game | 214 | 1.98 s | |

The fault is the repeat: one extra list for each trial. The cost of one list is separate. It's 0.8 seconds for 10,914 Bum's Rush options, which is 51 vampires that can act times 214 targets. That size comes from the fuzz table, and the fix leaves it alone.

Two suspects are cleared. `minionPhaseOptions` listed the hand once, not two or three times, and no card called another card's options here.

## The change

- Split `choose` in two. The first half finds the option. The second half, a private `take(option, seat)`, logs the command, applies the option, and settles, in today's order. `choose` calls both, so everything outside the engine works as before.
- `announcesBarredDirected` receives the option and calls `take` on the copy, with its own clone of the option so that the copy can't change the real one.
- The as-played passes and the follow-up questions also use `take`, on the options that the copy just listed.

`trialCopy`, the `speculating` mark, and the three-level follow-up stay. Hand play is safe because the copy still gets the same registry. Refusal reasons are safe because only the real engine records them, and the trial's answer doesn't change.

## Other fixes considered

| Fix | Result |
| --- | --- |
| Remember the last list and reuse it (a cache) | Not needed. It would need a key and a clearing rule for every state change. |
| Also stop the copy at the announcement | Measured: 4.24 and 4.78 seconds, against 4.40 and 4.65. No real gain. |
| Work out "directed" from each card's data | Rejected. It would be a second copy of the rule, and the two would drift. |
| Merge with `announcesDirected`, which asks a similar question | Worth a look later. It doesn't follow questions asked before the announcement, so the answers could differ. |

## What could go wrong

- **A trial that fails today keeps the option.** If the copy doesn't offer the option, `choose` throws, and the option stays. With the fix, the option is tried. The two could differ only if the copy's list lacks an option that the real list has. From the code, that needs a barred vampire who also owes a mandatory diablerie (Phillipe Rigaud). I found no built card that makes one. If one did, the fix would give the right answer, and today's code wouldn't.
- **The option's data could be shared with the copy.** The clone prevents that.

## How it will be tested

1. **Same options, same order.** Play each seed before and after, and compare one hash over every option in full, every refusal reason, the commands, and the events. I did this with the fix patched in at run time. The results are below, with a repeat on the built code.
2. **A guard against its return.** A new test seats Rabbat with a rush card in hand, and checks that the card is asked for its options once for one decision.
3. **The existing tests** for Rabbat and for slaves, then `npm run check`.

## Measured numbers

I played 17 whole games twice, with the code as it is and with the fix patched in: general seeds 1 to 10, 17, and 88, Red List 1, 5, and 7, Sabbat clans 13, and Laibon 16. All 17 pairs match, and they include 2,438 trials. No slave is in those games. The 74 existing tests in the files that cover Rabbat and slaves pass with the fix patched in.

| Measured | Before | After | Same options and reasons |
| --- | --- | --- | --- |
| Seed 4, whole game | 1,020 s | 141 s | Yes |
| Seed 88, whole game | 514 s | 114 s | Yes |
| Seed 88, step 8,945 | 203 s | 4.4 s | Yes |
| Seed 4, step 13,452 | 246 s | 4.7 s | Yes, by the whole-game match |

After the fix, about 2 of the 4.5 seconds is copying the game, 1 is the real list, and 1 is settling and passes. Times vary with the load on the computer. Other work was running during these.

With the built code:

- Seed 88 took 63 seconds.
- The decision at step 8,945 took 3.9 seconds.
- 10 sample games matched.
- The full check took 357 seconds.

Not measured: games between the real bots, and the browser.

## Questions for the owner

1. May I build this fix as described? Recommended: yes.
2. Seed 17 has one decision of 5 to 7 seconds with no trials at all, because of the size of the fuzz table. Leave it? Recommended: yes, because it isn't what holds up the check.
