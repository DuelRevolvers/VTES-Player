# Action prices: why bots only bleed

**Status: approved by the owner on December 24, 2026. All three changes are built
(§3 to §5).**

About 9 of 10 actions that a Normal bot takes are plain bleeds. This design has
three separate changes, in build order. Each one gets its own bench and can ship
without the next.

## 1. What's wrong

All three causes are in `src/ai/heuristic.ts`. A plain bleed scores
`bleedPrey + amount * bleedPerPoint`, which is 12 for 1 bleed on the default
weights. A card starts at `playCard`, which is 2.

1. **A bleed card is priced only for what it adds.** Enchant Kindred (bleed with
   +1 bleed) scores 5, against 12 for the plain bleed it improves on. 31 built
   cards can bleed this way.
2. **A political action is priced as 1 point.** Kine Resources Contested
   allocates 4 points, but its `poolDrain` tag has no amount, so it scores 5.
3. **A rush at a rival is refused.** The guard against giving cards away in
   `scorePlay` returns -1,000 for a play on a rival's minion, unless the play is
   tagged `deny`, `damage`, `poolDrain`, or `steal`. A rush is tagged `combat`.
   All 17 built cards that enter combat are affected. In 8 games, all 1,839 rush
   options at a rival were refused, and rushes at the bot's own minions scored 2.
   The shipped bots' seats rushed 9 times in 8,160 bench games. Rushes at rivals
   are refused, so those were probably at their own minions **[inferred]**.

**Hard bots have the same causes.** They add the result of their search to this
same score, so the search can't rescue an option that starts at -1,000. In 40
games on each of two tables, all 15,981 rush options at a rival were refused.
With the guard fixed in a test copy, Hard bots still chose none of 2,654 rushes,
because the bleed starts 10 or more points ahead. The search also rates the
fights low: on its value alone, the best rush beat every bleed in 36 of 912
decisions on the Anarchs table, and 20 of 313 on the older decks.

## 2. What a prototype measured

A subclass outside the repo made each change, and played against the shipped bot.
Each row uses six tables: mirror matches of Hecata, Toreador, Nosferatu, and
Brujah, and the two mixed tables from the bot tally. Differences are in victory
points per seat, with a 95% margin by deal.

| Change | Seeds from | Games | Difference | Plain bleeds |
| --- | --- | --- | --- | --- |
| Shipped bot | | | | 90–91% |
| 1. Bleed cards | 1 | 960 | +0.139 ±0.073 | 77% |
| 1. Bleed cards, confirming | 1001 | 960 | **+0.160 ±0.068** | 77% |
| 2. Political actions | 1 | 960 | +0.035 ±0.046 | 89% |
| 1 and 2 together | 1001 | 960 | **+0.181 ±0.071** | 73% |
| 3. Rush guard only | 1 | 960 | -0.002 ±0.004 | 91% |
| 3. Rush priced at 10 | 1 | 960 | -0.057 ±0.043 | 87% |
| 3. Rush priced at 16 | 1 | 960 | -0.079 ±0.052 | 86% |

No table was measurably worse with change 1, or with changes 1 and 2 together.

**The Bruiser style,** on both sides, on the two mixed tables and Brujah, with
seeds from 1001 and 480 games each:

| Change | Difference from the shipped Bruiser | Bum's Rush and Harass played |
| --- | --- | --- |
| Bleed cards | +0.202 ±0.099 | 2 |
| Bleed cards, and rush at 20 | +0.071 ±0.114 | 301 |
| Bleed cards, and rush at 28 | +0.002 ±0.100 | 308 |

**Hard bots** with change 1, against the shipped Hard bot, on the two mixed
tables, Brujah, and Hecata: +0.066 ±0.098 over 480 games with seeds from 1. Plain
bleeds fell from 81% to 71%. That shows no measurable loss, but not a gain.
Changes 2 and 3 weren't measured together with the search, except for the rush
trials in §1's test copy: at a bonus of 15, Hard bots rushed often and came out
-0.06 ±0.15 over 240 games on the Anarchs table.

## 3. Change 1: price a bleed card as a bleed

- **Engine:** a `playCard` option for an action card that bleeds reports `bleed`,
  the whole amount, as the plain bleed option already does. It's
  `prospectiveBleed` plus the mode's bonus, up to the mode's cap.
- **Policy:** an option with `bleed` scores what a plain bleed of that size
  scores, including the bonus for the prey's last pool, plus `playCard`, less its
  costs. The `bleed` tag isn't counted again.
- **Other modes** don't report `bleed`, so they keep their own price. An example
  is the superior version of Govern the Unaligned.
- **Allies and equipment** with a bleed keep today's price. They have the same
  tag, which is why the policy can't use the tag for this.
- **Force of Will** keeps its own rule about wounding its vampire.

**Prediction:** at least +0.08 victory points for Normal bots on fresh seeds.

**Measured as built,** against the shipped bot (0.14.16), with seeds from 2001:

| Bots | Games | Difference | Plain bleeds, new and old |
| --- | --- | --- | --- |
| Normal | 960 | **+0.257 ±0.073** | 77% and 90% |
| Bruiser | 480 | **+0.267 ±0.092** | 78% and 92% |
| Hard | 480 | +0.054 ±0.098 | 69% and 79% |

The tables are the same as in §2. No table was measurably worse. For Hard bots,
2.2% of decisions took more than 100 ms, against 2.4% before.

**A side effect:** bots explain their plain bleeds to the table, but never a card
from hand (`publicOptions` in `src/ai/reasons.ts`). A bleed made with a card has
no line, so there are fewer lines than before.

## 4. Change 2: price a political action by its referendum

- **Engine:** an option for a political action reports the pool that each choice
  of terms would move, from the card's own `referendumTerms` and
  `referendumSeats`. It also reports the standing votes of each seat's ready
  vampires, so that the bots don't keep a second copy of the voting rules. These
  are public facts.
- **Policy:** it takes the best choice for this seat, valued with the weights
  that already price votes. A point there counts as a point of bleed, so the
  price is `bleedPrey + value * bleedPerPoint`, plus the existing bonus for an
  oust.
- **Will it pass?** The bot compares its own visible votes, plus one for the
  card, with the votes of the seats that lose pool and half of everyone else's.
  When it isn't ahead, the price is multiplied by 0.4. That number is a guess,
  and hasn't been tuned.
- **Coverage:** 11 of the 119 built political actions report what each choice
  does. The rest keep today's price. Titles and cards put in play have no pool
  value to read, and Parity Shift already scores close to a bleed.

- **Last pool:** a bot refuses a call when every choice takes its own last pool.
- **What everyone pays:** the seat map had no place for the 1 pool that each
  Methuselah burns to Screw the Masquerade!, so a bot on 1 pool could have ousted
  itself. The map now has `alsoLose`, which also corrects the vote bar.
- **Not counted:** the Edge, ballots, vote cards in hand, and a card's own vote
  rules, such as the -1 vote for titled vampires in Eat the Rich.

**Prediction:** Kine Resources Contested is called 8 to 10 times as often, with
no measurable change in strength.

**Measured as built,** against the shipped bot (0.14.20, which has change 1),
with seeds from 2001:

| Bots | Games | Difference | Plain bleeds, new and old | Kine Resources Contested called, new and old |
| --- | --- | --- | --- | --- |
| Normal | 960 | +0.008 ±0.048 | 73% and 76% | 549 and 65 |
| Bruiser | 480 | +0.025 ±0.058 | 75% and 77% | 202 and 36 |
| Politician | 480 | **+0.147 ±0.100** | 75% and 81% | 570 and 66 |
| Hard | 480 | +0.021 ±0.040 | 68% and 69% | 159 and 78 |

Normal, Bruiser, and Hard bots used the same tables as in §3. The Politician used
the two mixed tables and Toreador. No table was measurably worse. The Brujah,
Hecata, and Nosferatu mirror matches have none of the 11 cards, so nothing changed
there. For Hard bots, 2.0% of decisions took more than 100 ms, the same as before.

## 5. Change 3: let bots rush, and make it the Bruiser's habit

- **Tag:** cards that enter combat get a new `rush` tag. The guard counts it as
  hostile. The `combat` tag can't do this, because equipment and combat cards
  have it too.
- **Own minions:** a rush at one's own minion is refused.
- **Price:** a new weight, `rush`, is worth its full value against the prey, 0.7
  of it against the predator, and 0.2 across the table. Add `strikeLethal`, on
  the same scale, when one hand strike would send the target to torpor. Take off
  8 when the target's hand strike would do the same to the attacker. A vampire
  goes to torpor when the damage is more than its blood, and an ally is burned
  when the damage equals its life. The prototype counted equal damage for both.
- **Default weight: 0,** with the old price of 2. Other styles can now rush a
  rival when they have nothing better than a hunt or a pass, and never do it
  instead of a bleed. Every higher price tried on the default weights lost a
  little.
- **Bruiser weight: 20,** just over its plain bleed of 19.

The price reads strength and blood, not the combat cards in the bot's hand. So a
Bruiser sometimes starts a fight that it has no cards for. It also leaves out the
strength that a rush card adds, such as the +2 on Purity of the Beast. Rushes
that a card in play grants aren't cards from hand, so this price doesn't cover
them.

**Prediction:** Bruisers rush in about 3% of their actions, and stay at least
level with today's Bruiser. On the Anarchs table the prototype was behind by
0.16 ±0.13, so that table is the one to watch.

**Measured as built,** against the shipped bot (0.14.23, which has changes 1 and
2), with seeds from 2001. The Bruiser has a second run, with seeds from 3001:

| Bots | Games | Difference | Plain bleeds, new and old | Bum's Rush and Harass played, new and old |
| --- | --- | --- | --- | --- |
| Bruiser | 1,920 | **-0.070 ±0.037** | 71% and 75% | 1,056 and 9 |
| Normal | 960 | 0.000 ±0.000 | 73% and 73% | 6 and 6 |
| Hard | 480 | -0.008 ±0.016 | 68% and 68% | 6 and 0 |

The tables are the same as in §3. For the Bruiser, the Anarchs table was at -0.09
±0.08, the older decks at -0.09 ±0.06, and Brujah at -0.03 ±0.05. That is the
price of fighting, and it's within the owner's limit (§9).
No table was measurably worse for Normal or Hard bots. For Hard bots, 2.0% of
decisions took more than 100 ms, the same as before.

## 6. Not proposed

- **Giving the search more say in Hard bots.** The search liked Kine Resources
  Contested more than the bleed in 139 of 400 decisions, but chose it 18 times.
  Change 2 closes most of that gap. Measure again after it.
- **New facts for the Hard bot's fitted weights,** such as a rival's blood or
  torpor. That needs a new fit and its own review.
- **A price for permanents.** The owner decided to leave it
  (`docs/decisions.md`).
- **The zeroes in `effectValue`.** None of these changes touch them.

## 7. Tests

- An action card that bleeds reports the amount that it then bleeds for,
  including attached cards and a cap. Its other modes report nothing.
- With both on offer, a bot plays the bleed card, and not when it would spend
  the vampire's last blood.
- A political action's reported pool changes match the terms that it then
  offers.
- Every card with `actionEnterCombat` has the `rush` tag. No bot refuses one at a
  rival for being a gift, and none plays one on its own minion.
- `tests/ai/information-boundary.test.ts` still passes.

## 8. Build and bench

1. Build one change at a time, in the order of §3 to §5.
2. After each, run `npm run check`, then the bench on the six tables, with 960
   games on seeds from 2001. Run `npm run simulate:politics` for change 2.
3. Check the time per decision for Hard bots after changes 1 and 2. The limit is
   100 ms for 95% of decisions.
4. Ship a change if no table is measurably worse, with one repeat on new seeds
   for a table that looks worse. Change 1 must also be measurably better overall.
   For change 3, that rule covers the default weights, and the Bruiser follows
   the owner's limit in §9.
5. Update row 28 in `docs/anarchs-design.md` §7.

## 9. The owner's limit for the Bruiser

The Bruiser can give up at most 0.13 victory points per seat to fight (owner,
2026-12-24). That's what rushing cost it in the prototype, out of the 0.20 that
it gained from bleed cards.

## 10. When a strike ends a fight

A vampire mends with its last blood and stays up, so it goes to torpor only when
damage is more than its blood (p. 31). An ally is burned when damage reaches its
life. The bots used the ally's rule for both, so they dodged strikes that they
could mend, and counted on strikes that only emptied a vampire.

`fells` in `src/ai/heuristic.ts` is now the one place that asks this. Strikes,
dodges, presses, rushes, and the cards that weigh a fight all use it.

The owner approved this fix on 2026-12-24. Bots rarely chose differently, about
once in 2,200 decisions. Against 0.14.26, on seeds from 5001, nothing changed
measurably:

| Bots | Games | Victory points per seat |
| --- | --- | --- |
| Normal | 960 | 0.002 ±0.030 |
| Bruiser | 960 | -0.016 ±0.020 |
| Hard | 480 | 0.004 ±0.040 |
