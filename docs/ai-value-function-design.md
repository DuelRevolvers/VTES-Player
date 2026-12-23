# The search agent's value function and opponent modelling (2026-12-22)

**Status: approved by the owner on December 22, 2026, with the changes in
§7.** It's built, and the results are in §9. Sections 1 to 6 describe the
search bot as it was before the work.

This document covers the open part of the AI item in `CLAUDE.md`, queue
item 4. It builds on `ai-v2-design.md` §5 and §6, and it doesn't replace
them. Line numbers refer to commit `dbf3f7c` (version 0.13.77).

Statements marked **[inferred]** are reasoning, not measurements.

## 1. Summary in plain language

The project has two kinds of bot:

- **The policy bot** (`HeuristicAgent`) gives each legal move a score from
  a price list and takes the highest. You play against this bot today.
- **The search bot** (`SearchAgent`) also tries each move on a private
  copy of the game, looks at the resulting table, and scores that table.
  It isn't used in the game, because it loses to the policy bot.

The part that scores a table is the *value function*. It's a sum, such as
"3 points per pool, plus 1 point per capacity of my ready vampires."

The main finding is a pricing mistake in that sum. A pool counter on a
vampire that isn't in play yet is worth 3 points. When the vampire enters
play, the same counter is worth only 1.3 points. So bringing a finished
vampire into play looks like a loss, and the bigger the vampire, the
bigger the loss. In the baseline run for this document, the search bot was
offered a finished vampire of capacity 7 or more 2,536 times and never
brought one into play.

You can test a repair without writing code, because the bench already
accepts these prices as options. That test is the recommended first step.

The repair might only bring the search bot level with the policy bot. To
get ahead, the search bot also needs to see what opponents do in reply.
The smallest fair version of that is to predict blocks from the face-up
vampires on the table, without guessing anybody's hand.

## 2. How the value function works today

### 2.1 One decision, step by step

1. The policy scores every option. The search keeps the best 24
   (`src/ai/search.ts:138`, `162-165`).
2. The search fills its own library with the cards it knows remain, in a
   made-up order (`search.ts:222-251`).
3. For each option, it copies the game, applies the option, and plays on
   until nothing is in progress (`search.ts:262-280`, `303-328`). Every
   seat passes, except that other seats vote (`search.ts:360-384`).
4. It scores the resulting table with `evaluate` (`search.ts:387-409`).
5. The final score is `policy + lookahead × (value after − value before)`
   (`search.ts:176-179`). The policy's own choice wins ties
   (`search.ts:187-197`).

### 2.2 What the value function counts

The defaults are at `search.ts:88-99`.

| Term | Weight | What it counts |
| --- | --- | --- |
| `victoryPoints` | 100 | My victory points |
| `pool` | 3 | My pool, per point |
| `preyPool` | −2 | My prey's pool, per point |
| `predatorPool` | −0.3 | My predator's pool, per point |
| `board` | 1 | Capacity of my minions that aren't in torpor |
| `uncontrolled` | 3 | Counters on my vampires that aren't in play yet |
| `blood` | 0.3 | Blood on my minions that aren't in torpor |
| `hand` | 0.5 | The number of cards in my hand |
| `ousted` | −500 | Whether I'm ousted |

## 3. What is measured

### 3.1 The baseline run for this document

I ran one bench on December 22, 2026: the search agent with default
weights against the default policy, on the Fifth Edition Hecata mirror
with four seats and seeds 1 to 30. That's 30 deals × 4 rotations = 120
games. It's the same match as this command:

```sh
npm run bench -- --search 1 --deals 30 --precon Hecata
```

I ran it through a temporary script outside the repository. The script
called the project's `runMatch`, split the seeds across eight processes,
and counted what the agents did. It changed no choices and no project
files.

| Measure | Result |
| --- | --- |
| Search agent | 0.267 VP per seat |
| Policy | 1.733 VP per seat |
| Difference | **−1.467 VP, margin ±0.184** |
| Errors, draws, failed simulations | 0, 0, and 0 of 71,238 |
| Search decisions with a real choice | 13,174 |
| Decisions where the search overruled the policy | 4,197 (31.9%) |
| Overrules where the policy wanted to bring a vampire into play | 3,856 (91.9% of overrules) |
| Search time per decision | mean 37.6 ms, median 26.2 ms, 95th percentile 88.5 ms, maximum 896 ms |
| Policy time per decision | mean 0.05 ms |
| Elapsed time | 91 s with eight processes |

**Caution:** treat the timings as provisional. Eight processes ran at the
same time, another agent was profiling on the machine, and `src/engine/`
was changing. Repeated offers of the same vampire each count as a
decision, so the overrule count isn't a count of different vampires.

### 3.2 Earlier results that this plan respects

| Result | Source |
| --- | --- |
| `lookahead` 0 matches the policy, 0.3 gives +0.008 (±0.302), and 1 gives −1.083 (±0.244) on Hecata | `ai-v2-design.md` §5 |
| Adding the `uncontrolled` term "changed the result not at all" | `ai-v2-design.md` §5 |
| Knowing its own deck changed the search result by nothing, because the value function ignores hand contents | `ai-v2-design.md` §9 |
| A policy term that's equal across the option list can't change a choice. Two pool-pressure terms flipped 0 to 2 of 7,361 decisions | `richer-options-design.md` §8 |
| Preferring a *better* vampire over a nearly finished one costs 0.177 VP on Hecata at strength 2 | `richer-options-design.md` §7 |
| Pricing all 16 effect families was worse on Toreador. Pricing only pool effects wasn't | `richer-options-design.md` §5 |
| Weighting blocks by who is acting is neutral on three decks | `ai-block-action-value-design.md` §5.1 |
| Reading ash heaps was declined. One use changed 0 of 15 ties, and the other needs card types that the policy can't see | `ai-ash-heap-reading-design.md` §5.1 |
| No playstyle beats the default. Builder plays 41% to 61% more permanents and doesn't win more | `ai-playstyles-design.md` §9.4 |

This plan proposes no new policy weights, no hand-written block weights,
and no return of the declined items as they were designed. §6.4 names one
fact that has changed for ash heaps, and leaves the decision to you.

## 4. Specific weaknesses

### 4.1 Bringing a vampire into play looks like a loss

A vampire of capacity *c* enters play when it holds *c* counters, and the
counters become its blood (`src/engine/engine.ts:8759-8772`). In
`evaluate`, that move loses 3*c* (`search.ts:397`) and gains 1*c* + 0.3*c*
(`search.ts:395`), so the net change is −1.7*c*. The policy scores the
move at 12 and passing at 0.5. The search's total is therefore 12 − 1.7*c*:

| Capacity | Search total | Compared with passing at 0.5 |
| --- | --- | --- |
| 5 | 3.5 | Brings the vampire into play |
| 6 | 1.8 | Brings the vampire into play |
| 7 | 0.1 | Passes |
| 9 | −3.3 | Passes |

The baseline run matches the arithmetic. The search brought capacity 6
vampires into play, but it declined all 2,536 offers of a vampire with
capacity 7 or more. In the card pool, 133 of 387 crypt cards have capacity 7 or more. The Hecata
deck has five in its crypt of 12.

At `lookahead` 0.3 the total is 12 − 0.51*c*, which beats passing for every
capacity up to 22. That fits the recorded near-tie at 0.3 **[inferred]**.

How much of the 1.467 VP loss comes from this mistake isn't measured. The
second row of §3.2 is a warning: the agent also lost before the
`uncontrolled` term existed, so at least one other problem is likely.

### 4.2 The simulated action often stops at the first strike

`settle` needs a `pass` option to continue (`search.ts:324-326`, `383`).
Choosing a strike offers no pass (`engine.ts:14151-14290`), and neither
does a mandatory question. The search then scores a half-finished fight.

In the baseline, 1,466 simulations stopped at a strike and 1,368 stopped
at a question. Together that's 4.0% of the 71,238 simulations. A fight's
result is therefore invisible to the search unless it was already decided.

### 4.3 Nobody blocks in the simulation

Outside of voting, every opponent passes (`search.ts:294-297`). A bleed
into a table of unlocked vampires and a bleed into a locked table score
the same. `ai-v2-design.md` §6 calls this "the honest ceiling."

### 4.4 Public facts are missing from the sum

`evaluate` never reads the following facts, all of which are face up:

- **Locked or unlocked minions:** acting costs the chance to block, and
  the sum doesn't show it.
- **The Edge:** `state.edge` has no reader in `search.ts`.
- **Permanents and attached cards:** a location, a retainer, or a weapon
  is worth 0. A card that costs pool therefore looks like a pure loss
  unless it changes a counted term during the simulation.
- **Rivals' minions:** burning a rival's vampire is worth 0.

The absences are facts about the code. Whether each one costs victory
points is **[inferred]**. The Builder result in §3.2 is evidence that more
permanents don't automatically win.

### 4.5 A point of pool is worth the same at 25 pool and at 2

Both pool terms are straight lines (`search.ts:391`, `403`). The policy
gained low-pool caution in 0.11.06, and `ai-pool-preservation-design.md`
§6.1 records the search as the follow-up. The policy's version showed no
strength change (−0.063, margin ±0.252), so expect little from this alone.

### 4.6 The two halves of the score use different units

The policy's numbers rank options. The value function's numbers describe
pool and victory points. The final score adds them (`search.ts:178`), so
some facts count twice. For example, a bleed earns 4 per point from the
policy and 2 per point from the prey's pool.

Apart from the vampire decisions in §4.1, the search overruled the policy
341 times in 13,174 decisions (2.6%). Repairing §4.1 might therefore leave
an agent that mostly copies the policy at a much higher cost
**[inferred]**. The share can change when the search has a normal board.

### 4.7 The search can see future dice rolls

This is a hidden-information problem, not a strength problem. `redactFor`
copies the whole state, including `rngState`, the position of the game's
random number generator (`src/engine/agent.ts:341`). The copy sent to
remote players leaves `rngState` out (`src/engine/wire.ts:446`).

`SearchAgent` runs its simulations on the bot copy, so a simulated coin
flip or random discard gives the result that the real game is about to
give. Cards do use that generator
(`src/cards/effects/compile.ts:8304`, `14664`).
`tests/ai/information-boundary.test.ts` checks card names, so it can't
catch this. The bots you play against don't simulate, so they gain nothing
from it. I read this in the code and didn't build a test case for it.

## 5. Staged plan

### 5.1 Rules for every measurement

**Sample size.** Recorded matches between similar agents imply a spread of
about 1.55 VP per game. The bench's margin is then approximately as
follows:

| Games | Margin | Time in one process | Time in eight processes |
| --- | --- | --- | --- |
| 240 (60 deals) | ±0.20 VP | 20 min | 3 min |
| 800 (200 deals) | ±0.11 VP | 70 min | 10 min |
| 3,200 (4 decks × 800) | ±0.054 VP | 4.5 h | 40 min |

The times are estimates scaled from the baseline run, not measurements. A
repaired agent can play longer or shorter games.

**The four decks** are Hecata, Toreador, Brujah, and Nosferatu, as in the
earlier work.

**Tuning and confirming use different deals.** Tune on seeds that start at
1, and confirm on seeds that start at 1001.

**The standard threshold** has two parts, and a step passes when both hold:

1. The pooled difference over 3,200 confirming games is above zero by more
   than its margin.
2. No single deck is measurably worse. With four decks, one can look worse
   by chance, so repeat that deck once on new seeds before you reject the
   step.

**Time budget.** On this machine, the 95th percentile stays at or below
100 ms per decision, and the maximum stays at or below 1 s.

### 5.2 The steps in order

| Step | Change | Expected gain | Effort |
| --- | --- | --- | --- |
| 1 | Repair the price of a vampire entering play | Large, from a proven defect | Very small |
| 2 | Let the bench compare two search agents | None directly | Small |
| 3 | Hide the dice from the search | None (fairness) | Small |
| 4 | Finish the simulated action | Moderate **[inferred]** | Medium |
| 5 | Predict blocks from the face-up board | Moderate **[inferred]** | Medium |
| 6 | Add the missing public facts, one at a time | Unknown | Small for each fact |
| 7 | Fit the weights from recorded bot games | Unknown, possibly large | Large |
| 8 | Guess hidden cards | Unknown | Very large |

### 5.3 Step 1: repair the price of a vampire entering play

- **Change:** make a counter keep its value when the vampire enters play.
  Two settings do that. With `board=3`, a ready vampire is worth 3.3 per
  capacity, so entering play gains 0.3*c*. With `uncontrolled=1.3`, the
  move is neutral, but moving pool onto a vampire then costs 1.7 per
  counter. I recommend `board=3`, because pool, counters, and ready
  vampires then share one price.
- **Files:** none for the test. If it passes, one default in
  `src/ai/search.ts` and one test in `tests/ai/search.test.ts`: the search
  brings a finished capacity 9 vampire into play.
- **Bench:** run both settings on Hecata, 240 games each:

  ```sh
  npm run bench -- --search fitted=0,board=3 --deals 60 --precon Hecata
  npm run bench -- --search fitted=0,uncontrolled=1.3 --deals 60 --precon Hecata
  ```

  Then run the better setting on all four decks, 240 games each, with
  `--seed 1001`. The pooled margin is about ±0.10.
- **Pass:** the Hecata difference is −1.20 VP or better. That's more than
  the combined margin of the two runs (0.27) above the −1.467 baseline.
- **Second threshold, for the next decision:** if the pooled four-deck
  difference is above −0.10 VP, the agent is level with the policy, and
  the plan continues. If it's below, use the tally from step 2 to find
  which kind of decision still loses before you start step 4.
- **A check on the diagnosis:** the Fifth Edition Nosferatu crypt has no
  vampire above capacity 6. If §4.1 is the main cause, the unrepaired
  agent loses by less on that deck than on Hecata.
- **Decision time:** no added work per simulation.
- **Risk:** low. `board=3` also triples the cost of losing a vampire to
  torpor, which can make the agent too careful in combat.

#### Measured (2026-12-22, on `dbf3f7c`, defaults unchanged)

Both settings pass the −1.20 threshold on Hecata. Each row is 240 games
on the same deals (seeds 1 to 60):

| Setting | Difference from the policy |
| --- | --- |
| Today's defaults | −1.433 VP (±0.138) |
| `board=3` | −0.458 VP (±0.198) |
| `uncontrolled=1.3` | −0.209 VP (±0.201) |

The gap between the two repairs (0.25) is inside its own margin (0.28), so
neither is proven better. `uncontrolled=1.3` scored higher, so it went to
the four-deck run, with 240 games for each deck (seeds 1001 to 1060):

| Deck | Difference from the policy |
| --- | --- |
| Hecata | −0.300 VP (±0.211) |
| Toreador | −0.304 VP (±0.197) |
| Brujah | −0.038 VP (±0.208) |
| Nosferatu | −0.016 VP (±0.196) |
| Pooled | −0.165 VP (±0.102) |

The pooled result misses the second threshold (above −0.10), so the agent
isn't level with the policy. By this plan, step 2's tally comes next, to
find which decisions still lose. All 1,680 games finished without errors.
The unrepaired agent wasn't run on Nosferatu, so the check on the
diagnosis is still open. Margins combine the bench's separate parts.

### 5.4 Step 2: let the bench compare two search agents

- **Change:** four additions to the bench:
  - `--against-search`, so that a new search can play the old one. Today
    the baseline side is always a policy (`scripts/aibench.mts`).
  - `--workers N`, to run deals in parallel.
  - A tally of what the search overrules, by kind of decision, as in §3.1.
  - A second margin computed per deal. The four rotations of a deal share
    one shuffle, but `runMatch` treats them as separate samples
    (`src/ai/bench.ts:214`, `233`). In the baseline, the per-deal margin
    is ±0.157 and the per-game margin is ±0.184.
- **Files:** `scripts/aibench.mts`, `src/ai/bench.ts`, and
  `tests/ai/bench.test.ts`.
- **Pass:** a search agent against itself gives exactly 0.000. One worker
  and eight workers give identical results for the same seeds. A search
  agent with `preyPool=40`, which avoids bleeding its prey, loses to the
  default by more than its margin over 240 games.
- **Decision time:** none in the game.
- **Risk:** low. Keep the per-game margin in the output, so that old
  results stay comparable.

### 5.5 Step 3: hide the dice from the search

- **Change:** in `determinize`, replace `rngState` with a number from the
  agent's own random stream. All options in one decision share it, so the
  comparison stays fair. The early return for a seat with no deck list
  (`search.ts:224`) needs the same replacement.
- **Files:** `src/ai/search.ts`, and a new test in `tests/ai/`. The test
  builds two games that differ only in hidden facts: rivals' hands,
  library order, and `rngState`. The agent must make the same choice in
  both. `information-boundary.test.ts` stays unchanged and green.
- **Bench:** 800 games against the step 1 agent.
- **Pass:** the new test passes, and the agent isn't measurably worse. If
  it is worse, the earlier strength came from hidden information, and the
  change still ships.
- **Decision time:** one assignment for each decision.
- **Risk:** low.

### 5.6 Step 4: finish the simulated action

- **Change:** the simulation makes a real choice in three places where it
  passes or stops today:
  - At my own decisions, the simulation takes the option that my policy
    scores highest. I know my own hand, so this is fair.
  - At a rival's strike, the simulation picks the best strike that's
    visible on the table: a hand strike or a face-up weapon.
  - At a rival's mandatory question, the simulation takes the option that
    the rival's policy scores highest from the rival's own view.
- **Files:** `src/ai/search.ts` (`settle` and `settleChoice`) and
  `tests/ai/search.test.ts`. Use `policy.score`, not `policy.decide`,
  because `decide` draws from the tie-breaking stream. A draw would break
  the control where `lookahead=0` equals the policy.
- **Bench:** the new search against the step 3 search, 3,200 games.
- **Pass:** simulations that stop at a strike fall by at least 95%, and
  the standard threshold in §5.1 holds. If the result is neutral, keep the
  change, because step 5 depends on it. If it's measurably worse, revert.
- **Decision time:** more steps for each simulation. The cost isn't
  measured. The time budget in §5.1 decides.
- **Risk:** medium. A simulated turn now contains the policy's mistakes,
  and `settle` stops after 60 decisions (`search.ts:303`). Count how often
  that limit is reached.

### 5.7 Step 5: predict blocks from the face-up board

- **Change:** at a rival's block decision, the simulation uses the policy's
  block score instead of passing. §6 has the details.
- **Files:** `src/ai/search.ts` (`settleChoice`), and a new
  `tests/ai/block-model.test.ts`.
- **Bench:** the new search against the step 4 search, 3,200 games. Repeat
  800 games against the Turtle playstyle, which doesn't share the default
  weights.
- **Pass:** both of the following hold:
  - On logged decisions from real bench games, the prediction is right
    more often than "nobody blocks."
  - The standard threshold in §5.1 holds.
- **Decision time:** simulated blocks lead to simulated fights, so this
  step can cost more than step 4. The cost isn't measured.
- **Risk:** medium. The bench opponents use the same block formula as the
  prediction, so the bench flatters this step. A person blocks less
  predictably. Step 5 must follow step 4. Otherwise, the search predicts
  the block, forgets the stealth card in its own hand, and stops bleeding.

### 5.8 Step 6: add the missing public facts

- **Change:** add four terms, each with a default of 0, and test each one
  alone: capacity of my unlocked minions, holding the Edge, my cards in
  play, and rivals' ready capacity.
- **Files:** `src/ai/search.ts` and `tests/ai/search.test.ts`. The
  `--search` option accepts new weight names without a script change.
- **Bench:** first count how many decisions the term changes in 30 games.
  If it changes none at five times its strength, delete it, as §8 of
  `richer-options-design.md` did. Otherwise, run 800 games on Hecata and
  800 on Toreador at two strengths, then confirm the better strength.
- **Pass:** the standard threshold in §5.1. A term that changes decisions
  but doesn't pass stays at 0.
- **Decision time:** a few additions for each simulation. I expect no
  visible change **[inferred]**.
- **Risk:** low for each term. The history in §3.2 says that most
  hand-written terms end up neutral, so stop after these four.

### 5.9 Step 7: fit the weights from recorded bot games

- **Change:** replace guessed weights with measured ones:
  1. Play about 2,000 policy games across the four decks.
  2. At the start of each turn, record each seat's public totals.
  3. Record how many more victory points that seat goes on to score.
  4. Fit the weights that best predict that number, including separate
     prices for pool under 8 and pool above 8.

  The value function then speaks in expected victory points, which
  addresses §4.5 and §4.6 together. `lookahead` becomes the exchange rate
  between the two halves of the score.
- **Files:** a new offline script in `scripts/`, a new weights file in
  `config/`, `src/ai/search.ts`, and tests. The game needs no new
  dependency and does no fitting while you play.
- **Bench:** try four values of `lookahead` on Hecata, 240 games each, and
  then run the standard 3,200 confirming games.
- **Pass:** on games that the fit never saw, the fitted weights predict
  victory points with less error than the step 6 weights on all four
  decks. Then the standard threshold in §5.1 holds.
- **Decision time:** the same sum with different numbers.
- **Risk:** high. The weights describe how *these bots* play these four
  decks. A fact can also go along with winning without causing it. For
  example, a seat that is already winning tends to hold the Edge.

### 5.10 Step 8: guess hidden cards

- **Change:** deal rivals several plausible hands, simulate against each,
  and average the results. §6.4 lists the limits.
- **Gate:** don't design this in detail until step 5 passes. If predicting
  visible blocks doesn't help, guessing invisible cards is unlikely to
  help **[inferred]**.
- **Bench and pass:** the standard threshold in §5.1, with 3,200 games
  against the best earlier agent.
- **Decision time:** multiplies by the number of hands. Four hands turn a
  38 ms mean into about 150 ms, which breaks the time budget unless the
  search looks at fewer options.
- **Risk:** high, and the most work.

### 5.11 When to stop

If the search isn't measurably ahead of the policy after step 5, pause and
review before steps 6 to 8. An agent that ties the policy at several
hundred times the decision cost has no place in the game.

## 6. Opponent modelling

### 6.1 What a bot may use

A bot may use what a person in its chair can see. The following facts are
public and already in `PlayerView`:

| Public fact | What it suggests |
| --- | --- |
| Unlocked ready minions, and their intercept against an action's stealth | Who can block now, with no card |
| Weapons, retainers, and strength | How a fight goes if nobody plays a card |
| Disciplines of ready vampires | Which kinds of cards that seat could play |
| Pool, the Edge, and seating | What that seat wants, and whom it threatens |
| Number of cards in hand | How many answers are possible |
| Cards that this seat was legally shown | Exact cards, until they're played |
| Ash heaps, in full (p. 16) | What the deck has shown so far |
| Counters on uncontrolled vampires | When a new vampire is likely to arrive |

### 6.2 What a bot must not use

The bot's copy of the game contains some hidden facts in disguise.
Opponent modelling code must not read them:

- **Card IDs:** an ID such as `A-lib-12` is a position in the deck list
  (`src/ui/decks.ts:531`, `580`). `stand-in-ids-design.md` §8 kept these
  IDs for bots because no bot reads them that way.
- **`eventLog` and `commandLog`:** the bots' logs aren't masked.
- **`rngState`:** see §4.7.
- **A rival's precon name, deck list, or playstyle setting.**

The test in step 3 guards against the use of library order, hands, and
dice. Extend it in step 5 to give hidden cards different IDs as well.

### 6.3 The smallest useful first version

Predict blocks from the board alone. This extends the voting model that
you approved on September 19, 2026, and it keeps the same safeguards:

- **It uses the seat's own formula.** The prediction calls `policy.score`
  from `viewFor(sim.state, thatSeat)`, exactly as voting does
  (`search.ts:365-369`).
- **It knows less than the real player.** The starting copy is already
  masked for the searching bot, so the rival's hand is blank.
- **It uses facts that the engine already computes.** Each block option
  carries `wouldSucceed`, which compares intercept with stealth
  (`engine.ts:13836`). Both numbers come from face-up cards.
- **It never plays a card for the rival.** It can't invent a reaction.
- **It counts itself.** Add a public `modelledBlocks` counter, like
  `modelledVotes`, so that a model that never runs is visible.

The model has a known blind spot: a rival can add intercept, wake a locked
vampire, or redirect a bleed from hand. The search doesn't see those
answers, which is also true today.

### 6.4 Later versions, not proposed for approval now

- **Ash heaps.** Roadmap item 10 was declined partly because the policy
  can't tell a card's type. `SearchAgent` already holds the card handlers
  (`search.ts:117`), and each handler states whether it's a reaction
  (`src/engine/handlers.ts:1433`) and what its effects are
  (`handlers.ts:1612`). So that blocker doesn't apply to the search. The
  other objections still stand: the signal is thin, and you haven't
  answered whether you want bots to read discards.
- **Guessed hands.** Deck lists are private, so a guess can use only the
  public card pool, visible Disciplines, and shown cards. Such a guess can
  be badly wrong, and it needs a check on how often it's right before any
  bench.

## 7. Owner decisions (December 22, 2026)

The owner approved every step, with these changes to the plan in §5:

1. **The policy bot stays the default.** The search agent can become an
   optional Hard bot, only after it beats the policy on the four decks
   combined.
2. **The search leaves the influence phase to the policy.** One move ahead
   is too short to see what influence buys, and those decisions were 92% of
   the overrules in §3.1. This is a new part of step 1. The switch is the
   search weight `searchInfluence`.
3. **A lighter search gets a test.** Step 1 also measures `lookahead` 0.3
   with the repaired price.
4. **The dice are hidden (step 3),** even if the agent gets weaker.
5. **The opponent model grows from votes to blocks (step 5).** It reads
   face-up cards only.
6. **Step 6 becomes part of step 7.** The fit includes the four missing
   public facts, instead of a separate hand-written test for each one.
7. **The weights can come from recorded bot games (step 7).** The owner
   reviews fitted weights before they ship.
8. **The target for thinking time is 100 ms for 95% of decisions.** Bots
   run on the same thread as the screen, so the limit counts simulated
   moves, not time. A clock would also make results depend on the computer.
9. **The stop rule in §5.11 stands.**
10. **Difficulty is separate from playstyle.** A Hard bot keeps its style, a
    save remembers its difficulty, and it explains its moves in the log
    before it ships.

Not approved for now: reading ash heaps, guessing hands (step 8), a higher
price for permanents, and a finer cross-table ring.

## 8. What isn't established

- How strong the Hard bot is against people. Every match in §9 is bot
  against bot.
- Decision times on a slow computer.
- How well a block prediction describes a person instead of a bot.
- What each fitted weight means. They predict results together, and a few
  probably aren't causes (§9.4).

## 9. Results (December 23, 2026)

The search bot beats the policy bot by about 0.8 VP per seat, so it passed
the stop rule in §5.11 and became the optional Hard bot.

Margins are 95%, per game. Each match plays four or five rotations of every
deal. "Mixed" means a different deck in every seat, and "mirror" means the
same deck in every seat.

### 9.1 The finished Hard bot against the policy bot

These matches ran on the final code, on deals that no tuning used:

| Match | Games | Lead in VP per seat |
| --- | --- | --- |
| Mixed, four tables of Fifth Edition decks | 3,200 | +0.81 ±0.04 |
| Mirror, the four decks from §3 | 1,600 | +0.94 ±0.07 |
| Mixed, two tables of decks that no tuning used | 800 | +0.82 ±0.09 |
| Mixed, five seats | 600 | +0.69 ±0.09 |
| Hard Turtle against Normal Turtle, mixed | 960 | +0.73 ±0.09 |

It leads at every table in every match. On a quiet 28-thread computer, a
decision averages 1.8 ms, 95% take 8 ms or less, and the longest took
137 ms.

### 9.2 What worked, and what didn't

- **The price of a vampire entering play (step 1) was only part of the
  problem.** With `uncontrolled` at 1.3, the search still lost by 0.12
  ±0.06 over 3,200 mirror games.
- **Leaving influence to the policy made the search weaker:** −0.28 ±0.06
  over the same games. §7 item 2 was a mistake, so `searchInfluence` stays
  at 1.
- **A lighter search (`lookahead` 0.3) didn't help.**
- **Contested cards were worth nothing,** so the search gave up every
  contest. `contested: 4` turned the mirror result from about even to +0.77.
  Contested titles had the same fault, fixed by `contestedTitle: 0.7`.
- **Finishing the simulated action (step 4) may add a little.** Mirror
  results went from +0.77 to +0.89, each ±0.09, and it's on.
- **Predicting blocks (step 5) is accurate but changes nothing** that the
  bench can measure, so `modelBlocks` stays at 0. It was right 258 times of
  258 against bots, which use the formula that it predicts with.
- **Most of the lead comes from which cards the bot plays.** On one mixed
  table, a search that decided only card plays led by 0.63, and one that
  decided only crypt draws led by 0.28.

### 9.3 Fairness and limits

- **No hidden information is behind the lead.** Over 27,583 decisions,
  swapping every hidden card for another changed no score and no choice.
  `tests/ai/search-hidden-facts.test.ts` keeps this check.
- **Work is limited by engine steps,** 300 for each decision (`maxSteps`),
  so results don't depend on the computer. About 1% of decisions reach the
  limit. Only an option that was simulated to the end can overrule the
  policy.
- **Reasons in the log** come from a spectator's copy of the table, so they
  can't show what the bot holds. Most overrules stay silent, because no
  public reason explains them.

### 9.4 Fitted weights: better, and on

`scripts/fit-search-weights.mts` fitted `config/search-weights.json` from
2,002 games. On 604 games that it hadn't seen, the fitted weights predict
future VP better than the hand-set weights on every table. The owner
approved them on December 23, 2026.

To turn them off, set `fitted` to 0 in `DEFAULT_SEARCH_WEIGHTS`
(`src/ai/search.ts`). The Hard bot then plays on the hand-set weights again.
One test expects the default, and the tests of the hand-set weights set
`fitted: 0` themselves.

`fitted: 1` against the hand-set weights, search against search:

| Match | Games | Lead in VP per seat |
| --- | --- | --- |
| Mixed, four tables | 3,200 | +0.19 ±0.05 |
| Mixed, five seats | 600 | +0.18 ±0.11 |
| Mixed, decks that no tuning used | 800 | +0.07 ±0.10 |
| Mirror | 960 | +0.04 ±0.10 |

A shorter rerun on the cards of 0.13.88, over 300 games at three mixed tables,
gave +0.19 ±0.17 against the hand-set weights and +1.09 ±0.12 against the
Normal bot. The +0.81 in §9.1 is for the hand-set weights.

What to know about them:

- **On their own, they can score ousting your prey as a loss,** because the
  next prey usually has more pool. So `fitted: 1` keeps the hand-set prices
  for a victory point and for being ousted.
- **Some weights describe winners instead of causing wins,** such as the
  Edge at 0.21 VP.
- **With `fitted: 1`, contested titles have no price,** and the bot gives
  the policy's reasons only.

### 9.5 Changes that would make the Normal bot stronger

`cryptDraw=0` is on: Aaron approved it on December 23, 2026. `contestPay=4`
is off, because it helps only mirror tables. The matches in this table ran
before the seed fix in §9.6.

| Policy weight | Mixed | Mirror |
| --- | --- | --- |
| `cryptDraw=0`: don't pay 4 transfers and 1 pool for a new crypt card | +0.33 ±0.09 | +0.22 ±0.10 |
| `contestPay=4`: pay to keep a contested card instead of flipping a coin | 0.00 ±0.09 | +0.35 ±0.10 |

A rerun of `cryptDraw=0` against `cryptDraw=3` on 0.13.91, after the seed fix:

| Bot | Tables | Games | Lead in VP per seat |
| --- | --- | --- | --- |
| Normal | Mixed, two tables | 800 | +0.36 ±0.10 |
| Normal | Mirror, four decks | 640 | +0.20 ±0.13 |
| Hard | Mixed, two tables | 800 | 0.00 ±0.10 |

The Hard bot shares this policy, but its two sides tied exactly on every
deal. The leads over the Normal bot in §9.1 and §9.4 are from before this
change, so expect them to be smaller now.

### 9.6 Bugs found on the way

- **Fixed: two bots could share one random stream.** `HeuristicAgent` used
  `seed | 1`, so seeds 2n and 2n+1 were the same. Two such bots tied at the
  Malkavian Game forever, in 46 of 400 bench games. The default bot names
  never collided. The matches in §9.1 and §9.4's 3,200 games ran after the
  fix, and the stage results in §9.2 ran before it.
- **Fixed: saves lost the bots' playstyles,** because the transport wrote
  them from a list that held only `true`.
- **Fixed in 0.13.91: `faceDownMinion` (`src/engine/agent.ts`) left
  `titleCity` and `path` on face-down vampires.** That could reveal a hidden
  vampire to a remote player's browser (`docs/stand-in-ids-design.md` §10).
- **Fixed: bots in hosted games** played Normal and ignored playstyle. They
  now follow the host's settings (`LobbyHost.start`).
