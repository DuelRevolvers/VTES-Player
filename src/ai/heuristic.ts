/**
 * AI v1 — a scoring policy agent (phase 5, docs/ai-v1-design.md).
 *
 * Three rules govern this file, and they are not style preferences:
 *
 * 1. **It sees only the `PlayerView`.** Architecture principle 5 makes
 *    that projection the hidden-information boundary, and an AI that
 *    reaches around it would be cheating *and* would stop working the
 *    moment it ran as a remote seat in phase 6. There is no `GameState`
 *    import here on purpose.
 * 2. **It is deterministic.** Every tie is broken by a seeded RNG the
 *    caller supplies, never `Math.random`. Architecture principle 2 says
 *    a game is its seed plus its command log; an AI that rolled its own
 *    dice would make replays a lie.
 * 3. **It only ever returns an offered option id.** It scores the list it
 *    is given and picks from it — the legal-move generator is the single
 *    source of legality (principle 4), and the AI never reasons about
 *    whether something is allowed.
 *
 * It is a POLICY, not a search: one pass over the options, a score each,
 * highest wins. No lookahead, no simulation of its own. That is enough to
 * play a coherent game and is the honest v1; a searching agent needs
 * `applyTo`-style cloning and belongs in v2.
 */

import type { Agent, PlayerView } from "../engine/agent.ts";
import type { DecisionPoint, LegalOption, PlayEffect, PlayEffectTag, WindowId } from "../engine/options.ts";
import type { MinionState, SeatId } from "../engine/state.ts";
import { OUST_POOL } from "../engine/state.ts";
import { isRedList, RED_LIST_TAG } from "../engine/redlist.ts";
import { effectiveTitle } from "../engine/titles.ts";
import { breaksGuard, guardedOptions, stopsOustingBleeds } from "./guard.ts";
import { type Factor, type Trace, guardReasonFor, reasonFor } from "./reasons.ts";
import { predatorOf, preyOf, relationTo, swappedRing } from "./seats.ts";
import { StaleHand } from "./stale-hand.ts";

/**
 * Every weight the policy uses, in one place so it can be read, argued
 * with and tuned without reading the code. Positive is "want to do",
 * negative is "avoid".
 */
export interface Weights {
  /** Bleeding the prey is how you win (p. 4: you win by ousting them). */
  bleedPrey: number;
  /** …per point of bleed the action is actually worth. */
  bleedPerPoint: number;
  /** Bleeding anyone else transfers pool to a player you do not oust. */
  bleedNonPrey: number;
  /** A vampire with no blood MUST hunt (p. 21), and one nearly empty is
   *  about to be useless. */
  huntWhenEmpty: number;
  hunt: number;
  /**
   * A hunt that would put NO blood on the vampire — 43.9% of the hunt
   * options in real games, because the vampire is already at capacity and
   * p. 6 sends the excess to the blood bank rather than to the
   * Methuselah's pool.
   *
   * It is not free: acting LOCKS the vampire (p. 25), so a futile hunt
   * trades the ability to block for nothing. Hence below `pass`. Kept as
   * a weight rather than written into the code so the claim is
   * falsifiable — `--weights huntFutile=1` restores the old behaviour of
   * pricing it like any other hunt.
   */
  huntFutile: number;
  /** The basic Become Anarch action, when it turns on at least one card in
   *  the hand or on the table; its negative when it turns on none. Below a
   *  bleed at the prey for one card, and above it for three. */
  becomeAnarch: number;
  /** …per card it turns on, up to three. */
  becomeAnarchPerCard: number;
  /** Getting vampires out is the whole early game. */
  influenceTransfer: number;
  /**
   * WHICH vampire the counter goes on, which the policy used not to ask
   * at all: every transfer scored the same, so ties broke on the random
   * stream and the AI chose by coin flip.
   *
   * Divided by the counters still needed, so it is worth most on a
   * vampire that is nearly out. That one term does both jobs — **finish
   * what you started**, because counters already spent do nothing until
   * the vampire is in play, and **cheap first**, because a 4-capacity
   * body arrives four turns before an 11.
   */
  influenceProgress: number;
  /**
   * Among vampires needing the SAME number of counters, prefer the bigger
   * one: same price, more vampire. Deliberately small, so it breaks ties
   * without ever outweighing being closer to done.
   *
   * **Unproven, and kept knowingly.** Two bench runs put it at +0.033 and
   * +0.049 VP — consistently positive and consistently inside the margin
   * (±0.113 over 800 games), so showing it would take some 4,000. Kept
   * because the reasoning stands on its own and because a deterministic
   * tie-break is better hygiene than the random one it replaces; not
   * claimed as an improvement.
   */
  influenceCapacity: number;
  /**
   * Per card in hand this vampire could actually play — and **ZERO, as a
   * MEASURED NEGATIVE RESULT.** Do not raise it without reading this.
   *
   * The idea is obvious and wrong: a vampire whose Disciplines unlock six
   * cards you are holding looks worth more than one that unlocks none.
   * The engine reports the count (`LegalOption.playableCards`), the
   * candidates really do differ on it in **28.1%** of the influence
   * choices with more than one candidate, and at a weight of 0.5 it
   * changes **9.0%** of those decisions — so it is live, not inert.
   *
   * It just does not help, and at strength it HURTS: weight 2 is
   * **−0.177 VP on Hecata** (margin ±0.110), with the other three decks
   * neutral. A behavioural probe says exactly why — the first vampire
   * reaches play at turn **6.46 instead of 5.08**, because preferring a
   * *better* vampire diverts counters from *finishing* a nearly-done one.
   * That works directly against the one change that has produced a large
   * measured win (bodies out fast, turn 8 → 3), and getting a body onto
   * the table beats getting the right body onto it.
   *
   * Kept at 0, with the option field left in place, so the experiment is
   * one flag away and nobody re-derives a dead end
   * (docs/richer-options-design.md §7).
   */
  influenceUnlocks: number;
  /**
   * Paying 4 transfers and 1 pool for a new crypt card. **ZERO, as a
   * MEASURED RESULT:** below `pass`, so the bot never does it. At the old
   * value of 3 it cost 0.36 VP a seat at mixed tables and 0.20 at mirror
   * tables (docs/ai-value-function-design.md §9.5).
   */
  cryptDraw: number;
  influenceOut: number;
  /** Merging the base and the advanced version of a vampire (p. 37), when
   *  it gains something and no other vampire needs the transfers. */
  mergeVampires: number;
  /** Rescuing and diablerising are situational but usually good. */
  rescue: number;
  diablerize: number;
  /** Blocking: worth roughly what the action would have cost you. */
  blockBleed: number;
  blockPerBleedPoint: number;
  /**
   * Blocking something that is not a bleed, BY WHAT THE ACTION IS.
   *
   * This was a single `blockOther` for every one of them, which put
   * stopping a **diablerie** — a vampire destroyed for good, its blood and
   * a Discipline handed to the eater (p. 34) — at the same price as
   * stopping a **hunt**, which gains its actor a point of blood and costs
   * the blocker a lock and a combat to prevent.
   */
  blockDiablerize: number;
  blockHunt: number;
  /** Rescuing a vampire out of torpor, or walking one out (p. 23): a body
   *  the table is about to get back. */
  blockRescue: number;
  /** An action card — unknown in detail, but it cost them a card and an
   *  action, which is a floor on what it was worth to them. */
  blockCardEffect: number;
  /**
   * A POLITICAL ACTION, whose success calls a referendum (p. 24, p. 27).
   *
   * `ActionKind` has six members and one of them is `"cardEffect"`,
   * meaning every action card in the game — so a Govern, an Embrace and a
   * Kine Resources Contested about to burn four pool off the table all
   * returned the same constant. **Blocking the action is the cheapest
   * answer to politics in VTES**: no votes needed, no cards spent beyond
   * the block, and the referendum never happens.
   *
   * Above `blockCardEffect` because a referendum is a TABLE-WIDE pool
   * event rather than one seat's private gain, and below the lethal-bleed
   * cliff because nothing outranks not being ousted.
   */
  blockPolitical: number;
  /**
   * WHOSE action it is, scaled by the actor's relation to you — and
   * **ZERO, on the `influenceUnlocks` precedent.** Read this before
   * raising it.
   *
   * The idea is reasonable: an action by your PREDATOR that grows their
   * board is worth more to stop than the same action by a cross-table
   * seat who is not coming for you. The information is real and the term
   * is LIVE rather than inert — measured over 20 games it would change
   * **30 of 255 block decisions (12%)** on the playtest table, which is
   * the same order as `influenceUnlocks` at 9%.
   *
   * It is 0 because "live" is not "better" — and that is now MEASURED
   * rather than assumed. Benched against the tuned default on three
   * mirror decks at two strengths, 240 games each:
   *
   * | deck | weight | gap vs default |
   * | --- | --- | --- |
   * | Nosferatu | 3 | +0.017 |
   * | Nosferatu | 8 | +0.017 |
   * | Gangrel | 6 | −0.029 |
   * | Brujah | 6 | −0.017 |
   *
   * Every one inside its ±0.20 margin, and the four straddle zero. §8 had
   * already found that **two quite different blocking policies produce
   * statistically identical games**; this is the same result arriving for
   * the same function a third time.
   *
   * Kept at 0 rather than deleted, on the `influenceUnlocks` criterion:
   * the project deletes a weight that flips NOTHING (`blockPressure`) and
   * keeps at zero one that flips decisions but has not earned its place.
   * This flips 12%. The experiment stays one flag away, and the bench
   * numbers above are why nobody should expect much from it.
   *
   * Note the asymmetry it encodes, which is the part worth arguing with:
   * on the politics table the same term flips **1 of 290**, so whatever
   * it is picking up is deck-shaped rather than general.
   */
  blockActorRelation: number;
  /** Anything `ActionKind` grows later. */
  blockOther: number;
  /** Blocking with a minion that will lose the fight badly. */
  blockOutmatched: number;
  /** Playing cards at all — a small positive so the AI uses its hand,
   *  scaled by how much pool it costs. */
  playCard: number;
  poolCost: number;
  /**
   * SURVIVAL (docs/ai-pool-preservation-design.md).
   *
   * Pool is life (p. 4) and the bots did not act like it. `poolCost` is a
   * flat price per point, so a card was worth the same at 30 pool and at
   * 4 — and the only brake was a single hard cliff in `scorePlay` that
   * refused to spend below 2. Between "comfortable" and "one point from
   * dead" there was nothing at all, which is how a bot at 5 pool pays 3
   * for a master and hands its predator the game.
   *
   * Three weights rather than one, because the three answer different
   * questions and the playstyles want to answer them differently:
   *
   *  - **`poolFloor`** — the pool this seat will not spend below,
   *    whatever the card promises. A cliff, priced at `selfOustGuard`.
   *    Defaults to 2, which is exactly the number that was hard-coded,
   *    so `balanced` keeps its measured behaviour at the cliff.
   *  - **`lowPoolThreshold`** — where thrift STARTS. Above it a point of
   *    pool costs `poolCost` and nothing more; from there down to the
   *    floor the price rises smoothly. The owner's number (2026-09-22).
   *  - **`lowPoolCaution`** — how steep that rise is. **At 0 the whole
   *    layer is off**, so the claim is falsifiable with
   *    `--weights lowPoolCaution=0` rather than by editing code.
   *
   * The gradient is applied only where it can change an argmax. Pool is
   * the same for every option in a decision, so by the §8 law a flat
   * discount on a decision whose options all cost the same flips nothing
   * — it is the *differences* in cost, and the comparison against `pass`,
   * that this moves (docs/richer-options-design.md §8).
   */
  poolFloor: number;
  lowPoolThreshold: number;
  lowPoolCaution: number;
  /**
   * What the card DOES, per family, per point
   * (docs/richer-options-design.md §5).
   *
   * Until these existed the policy scored every play by its cost and the
   * window alone, so a master that wins the game and a master that does
   * nothing were worth the same. The engine now reports the families on
   * the option, so this is a price list rather than a second model of the
   * card pool.
   *
   * The ordering is the claim, not the exact numbers: pool moves the game
   * (VTES is won by ousting), a bleed is how pool moves, denial is worth
   * about what it denies, and a card on the table is worth having but
   * pays out later than any of them.
   */
  effectValue: Record<PlayEffectTag, number>;
  /**
   * Entering combat with the prey's minion by an action card (Bum's Rush).
   * It takes the place of `playCard`, so it compares with `bleedPrey` plus
   * the bleed. At 0, a rush keeps the price of any other card: every price
   * tried on the default weights lost a little.
   * docs/ai-action-prices-design.md §5
   */
  rush: number;
  /** Never oust yourself. Dominates everything. */
  selfOustGuard: number;
  /** Combat. */
  strikeLethal: number;
  strikeDamage: number;
  /**
   * A HAND STRIKE AT LONG RANGE, which does not reach (p. 29) — the
   * engine resolves it to nothing at all: `range === "long" && !ranged`
   * returns before any damage.
   *
   * Neither agent had ever read `view.combat.range`; a grep for it
   * returned nothing. So the highest-scoring combat option was, in that
   * position, worth zero — and worse, `lethal` was awarded on a strike
   * that could not land, making a hand strike at long range the best
   * thing on the list precisely when it was the emptiest.
   *
   * Below every real alternative, and deliberately NOT below `pass`: a
   * strike must be chosen, so this only has to lose to the other strikes.
   * It is the `declareBlock.wouldSucceed` rule one frame over — an option
   * that cannot do the thing must not be priced as if it does.
   */
  strikeUnreachable: number;
  /**
   * Maneuvering to CLOSE the range, when the striker cannot reach.
   *
   * A maneuver is how you change the range (p. 29) and it was priced at
   * a flat `playCard` beside "burn a blood for intercept" — two things
   * that have nothing to do with each other. Worth roughly what the
   * strike it enables is worth, and this VARIES across the option list
   * (the maneuver and the strike are different options in the same
   * decision), so it is the shape §8 says a term must have to matter.
   */
  maneuverToClose: number;
  /**
   * Maneuvering to OPEN the range, when you are the one who can shoot.
   *
   * The mirror of `maneuverToClose`, and it is a real VTES play rather
   * than a curiosity: a ranged strike works at any range (p. 30) and a
   * hand strike does not, so a minion holding a gun is strictly better
   * off at long range against a minion holding nothing.
   *
   * Smaller than closing, because closing rescues a strike that would
   * otherwise do nothing, while opening only denies the opponent theirs —
   * and this policy cannot see whether the opponent has a gun too, in
   * which case opening buys nothing.
   */
  maneuverToOpen: number;
  /**
   * A weapon strike that REACHES, chosen at long range.
   *
   * Above `playCard`, which is what every ability was worth before: the
   * bot preferred its gun at long range only because the hand strike had
   * been penalised, so it was choosing by elimination. This is the
   * positive reason.
   */
  strikeRangedAtLong: number;
  dodgeWhenLosing: number;
  pressToFinish: number;
  pressWhenLosing: number;
  /**
   * A small bias toward your OWN referendum passing — you paid a card and
   * an action for it, so a genuinely neutral one should still pass.
   *
   * It used to be the whole vote policy, together with
   * `voteAgainstOthers`, and the pair were named for a condition —
   * "is this MY referendum" — that **nothing in scope could evaluate**,
   * because `PlayerView` did not project the referendum frame. So the
   * code was `inFavor ? 6 : 4` unconditionally and the bots voted FOR
   * everything: 70 for, 0 against, over 20 games
   * (docs/ai-decision-profile-2026-09-18.md).
   *
   * Now it is what its name says, and it is a TIE-BREAK rather than the
   * decision: the pool arithmetic below outranks it.
   */
  voteOwn: number;
  /**
   * The prior on a RIVAL's referendum whose pool effect this policy
   * cannot price — an "other" referendum, or one whose terms name no
   * seats (docs/ai-vote-scoring-design.md §3).
   *
   * Someone paid a card and an action for it, so it is probably good for
   * them and they are probably not you. That is a weak argument and it is
   * deliberately a weak weight; it exists so the bots do not simply
   * abstain from every title grant, which is what a pure
   * pool-arithmetic scorer would do.
   */
  voteAgainstOthers: number;
  /**
   * What a point of pool moving ONTO a seat is worth to you, by that
   * seat's relation (src/ai/seats.ts). Positive means "I want this".
   *
   * The signs are the game rather than a preference: pool on you is your
   * life (p. 4), pool on your prey is what you must remove to score, and
   * pool on your predator is what they will bleed you with. Cross-table
   * pool is somebody else's problem, and priced like it.
   *
   * These are what make a vote decision a real fork: the two options
   * differ in DIRECTION, so a term that reads the referendum necessarily
   * takes different values on them — which is exactly the condition
   * `richer-options-design.md` §8 says a new term must meet, and the one
   * `blockPressure` and `bleedPressure` structurally could not.
   */
  votePoolMe: number;
  votePoolPrey: number;
  votePoolPredator: number;
  votePoolCross: number;
  /**
   * A referendum that would take a seat to ZERO POOL.
   *
   * Ousting your prey pays twice over and the engine says so:
   * `processOusts` reads the predator before adjacency is rewritten and
   * awards them a victory point (p. 44) **and 6 pool** (p. 36),
   * whatever caused the oust. So a referendum that finishes your prey is
   * not merely progress — it IS the point, and it is worth roughly what
   * a lethal bleed is worth.
   *
   * There is no gradient below the cliff, for the reason §8 measured: the
   * seat's pool is the same for both sides of the fork, so only the
   * threshold can change a decision.
   */
  voteOustsPrey: number;
  voteOustsPredator: number;
  voteOustsCross: number;
  /**
   * Paying a cost in BLOOD rather than in POOL, when the choice is
   * offered (Smiling Jack's unlock toll: "burn 1 pool, or 1 blood from a
   * vampire").
   *
   * Pool is your life and the game is won by removing other people's
   * (p. 4); blood is fuel. So blood first — unless the vampire cannot
   * spare it, which is the guard below.
   *
   * This is the single commonest choice frame in real games: **53 of the
   * 106 answerable choice decisions over 40 games**, every one of them a
   * genuine pool-versus-blood fork, and every one of them previously
   * decided by the seeded tie-break.
   */
  choicePayBlood: number;
  /**
   * Paying blood from a vampire who has little left.
   *
   * "A vampire with no blood left to mend goes to torpor" (p. 31), a
   * vampire at 0 blood MUST hunt (p. 21), and one at 1 cannot pay the
   * next toll. The same judgement `scoreBlock` already makes about a
   * nearly-empty blocker, made in the one other place it matters.
   */
  choicePayBloodEmpty: number;
  /**
   * Paying to keep contesting a card (p. 17), over yielding it.
   *
   * **ZERO, and at zero the two answers tie**, so the seeded tie-break
   * decides every contest by coin flip. A positive value pays while the
   * pool stays above `poolFloor`. Measured in
   * docs/ai-value-function-design.md §9; the default is the owner's call.
   */
  contestPay: number;
  /**
   * Discarding the card you can most afford to lose, per REDUNDANT copy —
   * copies the deck was BUILT with, plus copies still in your hand.
   *
   * A discard-down (p. 7) is 45 of those 106 decisions and was answered
   * in offered order. This scores what the policy can legitimately know:
   * the owner's ruling of 2026-09-06 gives an agent its own deck
   * COMPOSITION, so "how many more of these will I see" is arithmetic a
   * player at a table does all the time.
   *
   * It is deliberately NOT a judgement about what the card DOES. That
   * would need a table of card names, which is the failure mode every
   * doc in this set refuses — and the projection gives a card in hand as
   * `{id, name}` with no traits, so the policy could not make one
   * honestly even if it wanted to.
   */
  choiceDiscardRedundant: number;
  /** A blood hunt burns a VAMPIRE, not pool (p. 35), so it is priced by
   *  whose vampire it is rather than through `perSeat`. */
  voteBurnMyMinion: number;
  voteBurnTheirMinion: number;
  /**
   * Per point of BLOOD a cast costs — Alexander Silverson's toll on
   * voting against, or a vote bought with blood (Mob Rule, Rant!).
   *
   * The policy read `o.toll` nowhere at all before this, so it would
   * happily burn blood to add votes to a referendum that was going to
   * pass anyway. Blood is fuel rather than life, so this is smaller than
   * a point of pool — but it is not free, and a vampire at 1 blood
   * cannot pay tolls or mend (p. 31).
   */
  voteTollCost: number;
  /** Taking the Edge is nearly free pool. */
  gainEdge: number;
  /** Announcing a withdrawal (p. 38). Offered only once the library is
   *  exhausted, which is a losing position — 1 guaranteed victory point
   *  beats decking out, so this is worth taking when it appears. */
  withdraw: number;
  /** Discarding: shed the least useful card, but discarding is a cost. */
  discard: number;
  /**
   * Answering a card's question rather than declining it.
   *
   * Must stay above `pass`: declining an OPTIONAL ChoiceFrame is a plain
   * pass, so anything lower makes the AI refuse every optional payoff in
   * the game. Which answer it picks is still offered order.
   */
  answerChoice: number;
  /** A tiny bias toward passing, so the AI does not take pointless
   *  actions purely because they scored 0.001. */
  pass: number;
}

export const DEFAULT_WEIGHTS: Weights = {
  bleedPrey: 8,
  bleedPerPoint: 4,
  bleedNonPrey: -6,
  huntWhenEmpty: 20,
  // Below `pass` (0.5): a hunt that gains nothing still locks the vampire.
  huntFutile: -0.5,
  hunt: 1,
  becomeAnarch: 8,
  becomeAnarchPerCard: 3,
  influenceTransfer: 6,
  influenceProgress: 6,
  influenceCapacity: 0.1,
  // ZERO by measurement, not by omission — see the Weights comment.
  influenceUnlocks: 0,
  // ZERO by measurement, not by omission — see the Weights comment.
  cryptDraw: 0,
  /**
   * Left at 12, and MEASURED rather than assumed.
   *
   * Raising it to 30 looked obviously right — moving a finished vampire
   * into play costs no transfer, where a transfer that would finish a
   * different one now scores up to ~12.4 and could outrank it. The bench
   * says it changes **nothing**: 240 games, an exactly identical result,
   * because the ordering does not matter — the AI adds the last counter
   * first and then moves BOTH vampires out in the same phase.
   *
   * Reverted rather than shipped, because a weight that provably does
   * nothing is noise in a table whose whole purpose is to be argued with.
   */
  influenceOut: 12,
  // Above any one transfer (up to about 12.8), so that a phase for merging
  // starts with it: it needs all 4 transfers.
  mergeVampires: 14,
  rescue: 5,
  diablerize: 9,
  blockBleed: 3,
  blockPerBleedPoint: 3,
  // A vampire eaten is gone for good and its eater is stronger for it, so
  // this is worth a bad combat.
  blockDiablerize: 25,
  // A hunt gains its actor 1 blood. Blocking costs a lock, a combat, and
  // the chance to block something that matters — so it is deliberately
  // BELOW `pass`, and the AI lets hunts through.
  blockHunt: 0,
  blockRescue: 4,
  blockCardEffect: 3,
  blockPolitical: 7,
  blockActorRelation: 0,
  blockOther: 1,
  blockOutmatched: -6,
  playCard: 2,
  poolCost: -2,
  // The cliff that was hard-coded in `scorePlay`, now a weight.
  poolFloor: 2,
  // The owner's number: "low health, maybe like 8 or so".
  lowPoolThreshold: 8,
  lowPoolCaution: 1,
  /**
   * MEASURED, and the result was not the one I expected.
   *
   * The first version priced all sixteen families on plausible reasoning
   * (a card on the table is worth having, combat advantage is worth
   * having, denial is worth about what it denies). Four mirror matches of
   * 800 games said that policy was **better on Hecata (+0.115 ±0.112) and
   * WORSE on Toreador (−0.155, replicated on fresh deals)** — which fails
   * this project's own bar of "never measurably worse".
   *
   * Pricing only what moves POOL — the currency the game is actually won
   * in (p. 43) — clears the bar: Toreador **+0.106 ±0.105**, Hecata
   * +0.056, Brujah +0.045, Nosferatu −0.099, the last three inside their
   * margins. So that is what ships.
   *
   * THE ZEROES ARE A RESULT, NOT AN OMISSION. What is NOT established is
   * which of the twelve is responsible: they were only ever measured
   * together, and "board and combat are harmful" would be over-claiming
   * from the runs actually made. The plausible reading is that this policy
   * has no way to CONVERT board presence or combat advantage into pool, so
   * paying for them only diverts it from bleeding — but that is a
   * hypothesis, and isolating the twelve is a measurement someone can
   * make. The tags stay in the vocabulary because they are correct facts
   * about the option, wanted by the UI and by any search agent.
   */
  effectValue: {
    bleed: 3,
    poolDrain: 3,
    poolGain: 2.5,
    steal: 3,
    deny: 0,
    board: 0,
    bloodGain: 0,
    damage: 0,
    votes: 0,
    unlock: 0,
    combat: 0,
    stealth: 0,
    intercept: 0,
    prevent: 0,
    search: 0,
    wake: 0,
    // Priced by `seatSwapGain`, never flat (docs/malkavian-design.md §15.6).
    seatSwap: 0,
    // 0, as `combat`, which it was split from. `scorePlay` refuses it when
    // it would undo this seat's own combat end.
    restartCombat: 0,
    // Priced by the fight at hand in `scorePlay`, never flat.
    strikeAndDodge: 0,
    // 0, as `damage`, which the same play carries. `scorePlay` refuses it
    // when no hand strike would land.
    aggravatedHands: 0,
    // Priced by the opposing minion in `scorePlay`, never flat.
    returnedDamage: 0,
    // `scorePlay` refuses it: see there.
    strikeAgain: 0,
    // Priced by the fight at hand in `scorePlay`, never flat.
    endsCombatAfter: 0,
    // This policy hardly uses what it sees in a rival's hand, so a look only
    // loses to the same card's other mode. docs/tzimisce-design.md §8.9
    look: -0.5,
    // Priced by the votes it takes in `scorePlay`, never flat.
    silence: 0,
    // Priced by the vampire it frees in `scorePlay`, never flat.
    barsMinion: 0,
    // Priced by the target in `scorePlay`, never flat.
    hurtsTarget: 0,
    // Priced by the target in `scorePlay`, never flat.
    locksTarget: 0,
    // Priced by the target in `scorePlay`, never flat.
    burnsVampire: 0,
    // Each priced or refused by the action at hand in `scorePlay`, never
    // flat. docs/anarchs-design.md §8.7
    hurtsActor: 0,
    handsThisAction: 0,
    cancelsAction: 0,
    // Priced by the action that the actor keeps in `scorePlay`, never flat.
    unlocksActor: 0,
    // Priced by its target in `rushPrice`, never flat.
    rush: 0,
    // Each priced by the minion it names in `scorePlay`, never flat.
    // docs/red-list-design.md §8
    huntsRedList: 0,
    makesRedList: 0,
    // Priced by the vampire it goes on, in `drainWorth`.
    drainsBearer: 0,
    // Each priced by its vampire in `scorePlay`, never flat.
    // docs/laibon-design.md §4
    exposesBearer: 0,
    huntBonus: 0,
    // Priced by the fight at hand in `scorePlay`, never flat.
    strengthForCards: 0,
  },
  rush: 0,
  selfOustGuard: -1000,
  strikeLethal: 12,
  strikeDamage: 2,
  strikeUnreachable: -2,
  maneuverToClose: 4,
  maneuverToOpen: 2.5,
  strikeRangedAtLong: 5,
  dodgeWhenLosing: 6,
  pressToFinish: 5,
  pressWhenLosing: -4,
  voteOwn: 2,
  voteAgainstOthers: 1.5,
  votePoolMe: 1,
  votePoolPrey: -1,
  votePoolPredator: -0.6,
  votePoolCross: -0.2,
  voteOustsPrey: 25,
  voteOustsPredator: 6,
  voteOustsCross: 2,
  voteBurnMyMinion: -20,
  voteBurnTheirMinion: 6,
  voteTollCost: 1.5,
  choicePayBlood: 1.5,
  choicePayBloodEmpty: -4,
  contestPay: 0,
  choiceDiscardRedundant: 0.4,
  gainEdge: 5,
  withdraw: 12,
  discard: -1,
  answerChoice: 2,
  pass: 0.5,
};

/** A seeded, reproducible stream. The same shape the engine's RNG uses. */
export interface Rng {
  rngState: number;
}

/** xorshift32 — the engine's own generator, so an AI and a game seeded
 *  alike behave alike across runs and machines. */
function nextInt(rng: Rng, bound: number): number {
  let x = rng.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  rng.rngState = x | 0;
  return Math.abs(x) % Math.max(1, bound);
}

function seatOf(view: PlayerView, id: SeatId) {
  return view.seats.find((s) => s.id === id);
}

/** What `me` gains in PREY if `a` and `b` switch places (Dramatic
 *  Upheaval): the current prey's pool less the new prey's. Positive means
 *  a weaker prey. docs/malkavian-design.md §15.6 */
function seatSwapGain(view: PlayerView, me: SeatId, a: SeatId, b: SeatId): number {
  const now = preyOf(view, me);
  const then = preyOf(swappedRing(view, a, b), me);
  if (now === null || then === null || now === then) return 0;
  return (seatOf(view, now)?.pool ?? 0) - (seatOf(view, then)?.pool ?? 0);
}

/** The best prey `me` could get by calling a Dramatic Upheaval. */
function bestSeatSwapGain(view: PlayerView, me: SeatId): number {
  let best = 0;
  for (const s of view.seats) {
    if (s.ousted || s.id === me) continue;
    best = Math.max(best, seatSwapGain(view, me, me, s.id));
  }
  return best;
}

/**
 * A secret number for Game of Malkav (docs/malkavian-design.md §15.6):
 * assume every OTHER seat picks uniformly from its range, so q(n) is the
 * chance at least one of them picks n − 1, and the value is
 * n·(1 − q) − min(n, pool)·q. A pick that could oust this seat is never
 * made; 1 never burns, so there is always a safe answer.
 */
function secretNumberValue(n: number, rivalRanges: number[], pool: number): number | null {
  let none = 1;
  for (const r of rivalRanges) if (n - 1 >= 1 && n - 1 <= r) none *= 1 - 1 / r;
  const q = 1 - none;
  if (q > 0 && n >= pool) return null;
  return n * (1 - q) - Math.min(n, pool) * q;
}

/** Every minion on the table, with the seat that controls it. */
function allMinions(view: PlayerView): Array<{ m: MinionState; seat: SeatId }> {
  return view.seats.flatMap((s) => s.minions.map((m) => ({ m, seat: s.id })));
}

function findMinion(view: PlayerView, id: string): { m: MinionState; seat: SeatId } | null {
  return allMinions(view).find((x) => x.m.id === id) ?? null;
}

/** Is this card in play controlled by `me`, on a minion or not? */
function controlsCard(view: PlayerView, me: SeatId, cardId: string): boolean {
  return view.seats.some(
    (s) =>
      s.permanents.some((p) => p.card.id === cardId && (p.controller ?? s.id) === me) ||
      s.minions.some((m) => m.attached.some((p) => p.card.id === cardId && (p.controller ?? s.id) === me)),
  );
}

/** What an option that breaks the guard scores, give or take what it would
 *  score without the rule: below every ordinary option, and above ousting
 *  itself. Not a weight, so no style can change it.
 *  docs/ai-keep-blocker-design.md §6 */
const GUARD_BROKEN = -500;

/** The least bleed worth a vampire in torpor (Force of Will). */
const BLEED_WORTH_TORPOR = 4;

/** What's left of a referendum's price when this seat isn't ahead on votes.
 *  A guess that nothing has tuned. docs/ai-action-prices-design.md §4 */
const CALL_WITHOUT_THE_VOTES = 0.4;

/** What the second card of a call costs (Charming Lobby), and what it's worth
 *  that the next referendum passes automatically: to the seat that can call
 *  it this turn, and against a rival's referendum that would give the pass to
 *  whoever calls next. Guesses that nothing has tuned.
 *  docs/laibon-design.md §4 */
const SECOND_CARD = 0.25;
const NEXT_PASSES = 0.5;

/** What a rush is worth against each seat, as a share of `Weights.rush`, and
 *  what it loses when the target would send the attacker to torpor.
 *  docs/ai-action-prices-design.md §5 */
const RUSH_SHARE = { me: 0, prey: 1, predator: 0.7, cross: 0.2 };
const RUSH_INTO_TORPOR = 8;

/** The least that a chosen vampire's title and wounds are worth, for a bot to
 *  give its controller a chance to block (Inquisition).
 *  docs/sabbat-clans-design.md §8 */
const STRIP_ENOUGH = 0.65;

/** A rough "how hard does this minion hit" — printed strength plus any
 *  strength its attached cards advertise. The view shows attachments on
 *  face-up minions, so this is information the AI is entitled to. */
function power(m: MinionState): number {
  let s = m.strength;
  for (const p of m.attached) s += p.statics.strength ?? 0;
  return s;
}

/** Does this much normal damage send a vampire on `blood` to torpor, or burn
 *  an ally? A vampire mends with its last blood and stays up, so it takes a
 *  point more (p. 31). An ally is burned at its last life.
 *  docs/ai-action-prices-design.md §10 */
function fells(damage: number, m: MinionState, blood = m.blood): boolean {
  return damage >= (m.kind === "ally" ? blood : blood + 1);
}

/** Pool the seat would have left after paying `cost`. */
function poolAfter(view: PlayerView, seat: SeatId, cost: number): number {
  return (seatOf(view, seat)?.pool ?? 0) - cost;
}

/**
 * What a play PAYS BACK in pool, so a card that costs 1 and returns 3 is
 * not read as a spend at all.
 *
 * Without this the survival layer would refuse exactly the cards a seat
 * on 4 pool most needs — the blood-to-pool masters whose entire purpose
 * is to undo the position that triggers the refusal.
 */
function poolGainOf(effects: PlayEffect[] | undefined): number {
  let gain = 0;
  for (const e of effects ?? []) if (e.tag === "poolGain") gain += e.amount ?? 1;
  return gain;
}

export interface HeuristicOptions {
  weights?: Partial<Weights>;
  /** Seed for tie-breaking. Two agents with the same seed and the same
   *  decisions behave identically. */
  seed?: number;
}

export class HeuristicAgent implements Agent {
  private readonly w: Weights;
  private readonly rng: Rng;
  private readonly staleHand = new StaleHand();

  constructor(opts: HeuristicOptions = {}) {
    this.w = { ...DEFAULT_WEIGHTS, ...(opts.weights ?? {}) };
    // A non-zero state: xorshift is stuck at zero. Not `seed | 1`, which
    // gave seeds 2n and 2n+1 one stream: two such bots tied at the
    // Malkavian Game forever.
    this.rng = { rngState: (opts.seed ?? 0x5eed) | 0 || 0x5eed };
  }

  decide(dp: DecisionPoint, options: LegalOption[], view: PlayerView): string {
    if (options.length === 0) throw new Error("no options offered");
    // Out before the scan, not only scored low: a tie between two of them
    // would draw from the random stream, and the search drops them as well.
    const open = guardedOptions(options, dp, view);
    let best: LegalOption = open[0]!;
    let bestScore = -Infinity;
    let ties = 0;
    for (const o of open) {
      const s = this.score(o, dp, view);
      if (s > bestScore) {
        best = o;
        bestScore = s;
        ties = 1;
      } else if (s === bestScore) {
        // Reservoir sampling on the seeded stream: every tied option is
        // equally likely, and the choice is reproducible.
        ties += 1;
        if (nextInt(this.rng, ties) === 0) best = o;
      }
    }
    const stale = this.staleHand.discard(options, dp, view);
    if (stale && best.kind === "pass") best = stale;
    this.last = { chosen: best, dp, options, view };
    return best.id;
  }

  /** What the last `decide` was given and chose, for `explain`. */
  private last: {
    chosen: LegalOption;
    dp: DecisionPoint;
    options: LegalOption[];
    view: PlayerView;
  } | null = null;

  /**
   * Why the last `decide` chose what it did, in public words, or null
   * (docs/meialua-ideas-design.md §7.1, src/ai/reasons.ts).
   *
   * RECORDS, NEVER DECIDES: it re-reads scores, which has no side effect,
   * and draws nothing from the random stream, so a game plays out the same
   * whether anybody asks or not. Ask right after `decide`, before the
   * choice is applied: the view describes that moment.
   */
  explain(): string | null {
    const l = this.last;
    if (!l) return null;
    return (
      reasonFor(l.chosen, l.dp, l.options, l.view, (o, dp, view, trace) => this.score(o, dp, view, trace)) ??
      guardReasonFor(l.chosen, l.dp, l.options, l.view, (o, dp, view) => this.ordinaryScore(o, dp, view))
    );
  }

  /** The whole policy. One score per option; no side effects. */
  /** PUBLIC so a search agent can blend this opinion with a lookahead and
   *  use it to order candidates (docs/ai-v2-design.md §4). Reading a score
   *  changes nothing, so exposing it costs no invariant.
   *
   *  `trace` is told the parts of the score as they are added, for
   *  `explain`. It is only ever told: no number depends on it. */
  score(o: LegalOption, dp: DecisionPoint, view: PlayerView, trace?: Trace): number {
    const s = this.ordinaryScore(o, dp, view, trace);
    if (s <= this.w.selfOustGuard || !breaksGuard(o, dp, view)) return s;
    return GUARD_BROKEN + Math.max(-100, Math.min(100, s));
  }

  /** The score without the guard (src/ai/guard.ts), which `explain` compares
   *  with to say that the guard is why. */
  ordinaryScore(o: LegalOption, dp: DecisionPoint, view: PlayerView, trace?: Trace): number {
    const w = this.w;
    const me = view.you;
    const prey = preyOf(view, me);

    switch (o.kind) {
      case "pass":
        return w.pass;

      case "takeAction":
        return this.scoreAction(o, view, me, prey, trace) - this.surchargePrice(o, view);

      case "endMinionPhase":
        // Slightly worse than passing, so the AI does not close its phase
        // while it still has something worth doing. If nothing else
        // scores above `pass`, this is what is left.
        return w.pass - 0.1;

      case "gainEdgePool":
        return w.gainEdge;

      case "announceWithdrawal":
        // The engine offers this only when the library is EXHAUSTED and
        // the hand is short (p. 38) — a position with no way back, since
        // nothing will ever be drawn again. One certain victory point is
        // worth more than playing out the deck-out.
        return w.withdraw;

      case "declareBlock":
        return this.scoreBlock(o, view, me, trace);

      case "chooseStrike":
        return this.scoreStrike(o, view, me);

      case "usePress":
        return this.scorePress(o, view, me);

      case "castVote":
        return this.scoreVote(o, dp, view, me, trace);

      case "playCard":
        return this.scorePlay(o, dp, view, me) + this.xPoolTieBreak(o, view, me);

      case "discard":
        return w.discard;

      case "burnOptionDiscard":
        // A card no minion of ours can use, swapped for a fresh draw at no
        // cost (p. 17) — always worth more than holding it.
        return w.discard + 1;

      case "transferToVampire":
        return this.scoreInfluence(o, view, me);
      case "influenceOut":
        return w.influenceOut;
      case "mergeVampires":
        return this.scoreMerge(o, dp, view, me);
      case "cryptDraw":
        return w.cryptDraw;
      case "transferToPool":
        // Pulling counters back off a vampire undoes your own influence —
        // and is precisely what a seat about to be ousted should do with
        // them. Counters sitting in the uncontrolled region buy nothing
        // until the vampire arrives, and a seat that is ousted first never
        // gets there.
        //
        // The condition is the FLOOR rather than the gradient, so it is
        // self-limiting: each counter taken back raises the pool, and the
        // moment the pool clears the floor this goes back to being the
        // worst option on the list. No unbounded stripping of the region.
        if ((seatOf(view, me)?.pool ?? 0) <= w.poolFloor) return w.influenceTransfer;
        return -w.influenceTransfer;

      case "diablerizeOffer":
        return w.diablerize;

      case "useAbility":
        // A VAMPIRE'S OWN RANGED STRIKE (Laika, Aurora, Luca, Leopold), and
        // hand strikes made aggravated for blood (Lambach).
        // docs/tzimisce-design.md §8.5, docs/lasombra-design.md §8.6
        if (o.params["act"] === "ownStrike") {
          return this.scoreOwnStrike(o.params, view, me);
        }
        // A DODGE AT LONG RANGE THAT GIVES ANOTHER STRIKE, for blood
        // (Juggler). docs/red-list-design.md §8
        if (o.params["act"] === "grantStrike" && o.params["additional"] !== undefined) {
          return this.scoreDodgeAgain(o.params, view, me);
        }
        // THE RANGE, SET FOR THE ROUND (Cailean, Michael diCarlo, Omael
        // Kuman). docs/sabbat-clans-design.md §8
        if (o.setsRange) return this.scoreSetRange(o.setsRange, view, me);
        if (o.params["act"] === "aggravated") {
          const spend = Number(o.params["blood"]);
          return this.aggravationPays(view, me, spend) ? w.playCard - spend * 0.5 : w.selfOustGuard;
        }
        // A WEAPON THAT REACHES, at a range where hands do not. The
        // engine says which abilities are ranged strikes, so this is a
        // positive reason to pick the gun rather than the leftover after
        // the hand strike was penalised.
        if (o.strikeReaches && view.combat?.range === "long") {
          // The smaller of a weapon's two strikes, when both are there
          // (Tinglestripe). docs/lasombra-design.md §8.6
          return w.strikeRangedAtLong - (o.params["version"] === "superior" ? 0.5 : 0);
        }
        // A WEAPON THAT SENDS THEM TO TORPOR, whatever they have left (Rowan
        // Ring): as good as a strike that finishes them.
        // docs/laibon-design.md §2, K5
        if (o.params["torpor"] !== undefined) return w.strikeDamage + 1 + w.strikeLethal;
        // The smaller of a weapon's two strikes up close: Tinglestripe's
        // second, and Kerrie's, which puts the weapon out of play as well.
        if (o.params["action"] === "strike" && o.params["version"] !== undefined) return w.playCard - 0.5;
        // NEVER BUY OUT A BOON. "Burn this card by giving that Methuselah 6
        // pool" (Extremis Boon) is six pool now against a debt this policy
        // cannot price, so it keeps paying the debt instead.
        // docs/boons-design.md §7
        if (o.params["give"] !== undefined) return w.selfOustGuard;
        // "The opposing minion cannot use cards requiring Protean or
        // Vicissitude … a werewolf gets -2 strength" (Powder of Rigidity)
        // does nothing to an opponent that is neither, and the card has no
        // other use — so it is kept for one that is.
        // docs/equip-unlocks-design.md §6
        if (o.params["do"] === "ban") {
          const opp = view.seats
            .flatMap((s) => s.minions)
            .find((m) => m.id === view.combat?.opponent);
          if (!opp) return -w.playCard;
          // Read off the viewed minion, not `derived.ts`, which this module
          // may not import: printed Disciplines, and the werewolf tag on the
          // ally's own card.
          const d = opp.disciplines;
          const wolf = opp.attached.some((p) => p.card.id === opp.id && p.tags.includes("werewolf"));
          return d["pro"] || d["vic"] || wolf ? w.playCard : -w.playCard;
        }
        // BLOOD FOR BLEED (Virginie, Francisco): as `burnForBleed`, never the
        // last blood (p. 21). docs/lasombra-design.md §8.2
        if (o.params["act"] === "bleedForBlood") {
          const mine = findMinion(view, o.params["minion"] ?? "")?.m;
          return mine && mine.blood > Number(o.params["blood"]) ? w.playCard : w.selfOustGuard;
        }
        // BLOOD FROM ONE OF MY OWN VAMPIRES TO ANOTHER (Ramona): only from
        // one that has at least 2 more, or a swap back is next turn's best
        // move. That also leaves the source blood to spare.
        // docs/anarchs-design.md §8.4
        if (o.params["act"] === "bloodFrom") {
          const from = findMinion(view, o.params["from"] ?? "")?.m;
          const to = findMinion(view, o.params["to"] ?? "")?.m;
          if (!from || !to || from.blood - to.blood < 2) return -1;
          return w.playCard + (from.blood - to.blood) * 0.1;
        }
        // BLOOD AND CARDS BETWEEN TWO OF MY OWN (Heidelberg Castle): only when
        // some move is worth making, or the lock is spent on
        // nothing and the first question has no good answer.
        // docs/red-list-design.md §8
        if (o.params["act"] === "moveBetween") {
          const a = o.params["a"] ?? "";
          const b = o.params["b"] ?? "";
          const gear = (o.params["gear"] ?? "").split(",").filter(Boolean).map((x) => x.split(">"));
          const wanted =
            this.bloodToMove(view, a, b) > 0 ||
            this.bloodToMove(view, b, a) > 0 ||
            gear.some(([, to]) => this.gearIdle(view, to === a ? b : a, to ?? ""));
          return wanted ? w.playCard : w.selfOustGuard;
        }
        // BLOOD FROM ONE OF MY VAMPIRES TO ANYBODY'S (Kyle Strathcona): by
        // the same measure, but never to a rival's.
        // docs/sabbat-clans-design.md §8
        if (o.params["act"] === "bloodTo") {
          const from = findMinion(view, o.params["from"] ?? "")?.m;
          const to = findMinion(view, o.params["to"] ?? "");
          if (to?.seat !== me || !from || from.blood - to.m.blood < 2) return w.selfOustGuard;
          return w.playCard + (from.blood - to.m.blood) * 0.1;
        }
        // A CARD BURNED ONCE TO UNLOCK ITS VAMPIRE (Zillah's Tears): for a
        // second action in my own turn, or for a block that reaches an
        // action aimed at me. Otherwise it keeps. Not from torpor.
        // docs/sabbat-clans-design.md §8
        if (o.params["act"] === "burnToUnlock") {
          const mine = findMinion(view, o.params["minion"] ?? "")?.m;
          if (!mine || mine.inTorpor) return w.selfOustGuard;
          if (dp.window === "turn.minion") return mine.blood > 0 ? w.playCard : w.selfOustGuard;
          const act = view.action;
          if (!act || act.actingSeat === me || act.target !== me || act.attempt?.wouldSucceed) return w.selfOustGuard;
          return act.stealth <= (act.intercept[mine.id] ?? 0) ? w.playCard : w.selfOustGuard;
        }
        // MY OWN MASTER, OFF MY OWN VAMPIRE (Talons of the Dead): it was put
        // there for what it gives, which the blood it costs doesn't undo.
        // docs/sabbat-clans-design.md §8
        if (o.params["act"] === "burnFromBearer") return w.selfOustGuard;
        // A FAVOR CALLED IN (King's Favor): a rival's blood for my vampire,
        // for a card that also stops one blocker. Worth the card at 2 blood or
        // more, or when mine would have to hunt (p. 21).
        // docs/laibon-design.md §2, K6
        if (o.params["act"] === "callFavor") {
          const by = findMinion(view, o.params["from"] ?? "");
          const to = findMinion(view, o.params["to"] ?? "");
          const n = Number(o.params["blood"]);
          if (!by || by.seat === me || to?.seat !== me || n < 1) return w.selfOustGuard;
          return n >= 2 || to.m.blood === 0 ? w.playCard + n * 0.1 : w.selfOustGuard;
        }
        // THE EDGE FOR A COUNTER THAT HURTS MY MINIONS (Deploy the Hand): in
        // my own unlock phase, once the Edge has paid its pool, and only with
        // a minion to spare the damage. Until then the Edge keeps. Its effect
        // comes at the end of the phase anyway, so never early.
        // docs/sabbat-clans-design.md §8
        if (o.params["act"] === "seatCounterNow" || o.params["act"] === "upkeepNow") return -w.playCard;
        // …AND FOR COUNTERS THAT BURN MY POOL (Sabbat Threat): the Edge pays 1
        // pool a turn, so only when they burn more than that, or my last.
        // docs/red-list-design.md §8
        if (o.params["act"] === "seatCounterEdge" && o.params["toll"] !== undefined) {
          const toll = Number(o.params["toll"]);
          const worth = toll >= 2 || poolAfter(view, me, toll) <= 0;
          return dp.window === "turn.unlock" && worth ? Math.min(w.playCard, w.gainEdge - 0.5) : -w.playCard;
        }
        // A CARD THAT DRAINS ITS BEARER, MOVED FOR NOTHING (Jayne Jonestown):
        // onto a rival's vampire that it hurts more than it hurts this one.
        // docs/red-list-design.md §8
        if (o.params["act"] === "moveNamedCard") {
          const to = o.params["to"] ?? "";
          if (findMinion(view, to)?.seat === me) return w.selfOustGuard;
          const better = this.drainWorth(view, me, to) - this.drainWorth(view, me, o.params["from"] ?? "");
          return better > 0 ? w.playCard + better : -w.playCard;
        }
        // A RIVAL'S VAMPIRE FOR 1 BLOOD (Benedict Giovanni): always, and paid
        // by a vampire that keeps some (p. 21). docs/red-list-design.md §8
        if (o.params["act"] === "stealBearer") {
          const payer = findMinion(view, o.params["minion"] ?? "")?.m;
          const spare = payer !== undefined && payer.blood > Number(o.params["blood"]);
          return w.playCard + (spare ? 1 : 0);
        }
        if (o.params["act"] === "seatCounterEdge") {
          const ready = seatOf(view, me)?.minions.some((m) => !m.inTorpor) === true;
          return dp.window === "turn.unlock" && ready ? Math.min(w.playCard, w.gainEdge - 0.5) : -w.playCard;
        }
        // A HAND CARD FOR THE ONE IN STORE (Storage Annex): never. The card
        // sets no limit, and a bot has no way to say which of the two is
        // better, so each swap looked as good as the last, and it swapped
        // without end. docs/anarchs-design.md §7, row 12
        if (o.params["act"] === "swap") return -w.playCard;
        // A POOL TO UNLOCK (Pherydima): a blocker for the table's turn, when
        // the pool is spare, by `payToCancel`'s measure.
        if (o.params["act"] === "poolUnlock") {
          return poolAfter(view, me, Number(o.params["pool"])) >= w.poolFloor + 2 ? w.playCard : w.selfOustGuard;
        }
        // THE EDGE FOR BLOOD (Lucinde): only when she'd have to hunt soon, and
        // once the Edge has paid its pool, as for a seat's counter above.
        // docs/red-list-design.md §8
        if (o.params["act"] === "edgeBlood") {
          const mine = findMinion(view, o.params["minion"] ?? "")?.m;
          return mine && mine.blood <= 1 ? Math.min(w.playCard, w.gainEdge - 0.5) : -w.playCard;
        }
        // POOL NOW FOR BLOOD TO CASH LATER (Powerbase: New York): only onto
        // an empty card, so each further master phase action cashes what is
        // there, and only when the pool is spare, by `payToCancel`'s measure.
        // docs/blood-banking-locations-design.md §2
        if (o.params["buys"] !== undefined) {
          const spare = poolAfter(view, me, Number(o.params["buys"])) >= w.poolFloor + 2;
          return spare && Number(o.params["held"]) === 0 ? w.playCard : w.selfOustGuard;
        }
        // ALL THE BLOOD SAVED ON A CARD, AT ONCE (Jungle Hunting Ground): a
        // full load, or to a vampire who'd have to hunt soon. Otherwise the
        // lock is better spent on one more blood for the card, which beats
        // this, but not on nothing. docs/laibon-design.md §2, K4
        if (o.params["movesAll"] !== undefined) {
          const fed = findMinion(view, o.params["target"] ?? "")?.m;
          if (!fed) return w.selfOustGuard;
          const gain = Math.min(Number(o.params["movesAll"]), fed.capacity - fed.blood);
          return gain >= 3 || fed.blood <= 1 ? w.playCard + gain * 0.1 : w.playCard - 1;
        }
        // A BLOOD TO SWAP A HAND CARD (Uchenna): only one that none of my
        // minions could play, and only with blood to spare.
        // docs/laibon-design.md §2, K4
        if (o.params["act"] === "burnFromHand") {
          const payer = findMinion(view, o.params["minion"] ?? "")?.m;
          const spare = payer !== undefined && payer.blood > Number(o.params["blood"]) + 1;
          return spare && o.params["dead"] === "1" ? w.playCard : w.selfOustGuard;
        }
        // THE TOP CARD OF ANY LIBRARY, FOR NOTHING (Reliquary: Biague): my
        // prey's, because that's who I act against. docs/laibon-design.md §2, K4
        if (o.params["act"] === "lookAtLibrary") {
          return o.params["pile"] === prey ? w.playCard : w.playCard - 0.5;
        }
        // A VAMPIRE'S TURN FOR ANOTHER MASTER (Isanwayen): only with a
        // master card in hand that the actions left can't play.
        if (o.params["act"] === "lockForMasterAction") {
          return Number(o.params["spare"]) > 0 ? w.playCard / 2 : w.selfOustGuard;
        }
        // A CARD CANCELED FOR BLOOD (Khalu): only one that makes a bleed
        // against this seat bigger. Worth it at any price when the card is
        // what ousts this seat. Otherwise the pool has to beat the blood, at
        // half a pool for each, and leave him some (p. 21).
        // docs/laibon-design.md §8
        if (o.params["act"] === "cancelMinionCard") {
          const saves = Number(o.params["saves"]);
          const blood = Number(o.params["blood"]);
          const pool = seatOf(view, me)?.pool ?? 0;
          const rest = view.action?.bleed ?? 1;
          if (saves > 0 && pool > rest && pool <= rest + saves) return w.playCard * 2;
          const left = (findMinion(view, o.params["minion"] ?? "")?.m.blood ?? 0) - blood;
          return left > 0 && saves > blood * 0.5 ? w.playCard : w.selfOustGuard;
        }
        // CANCEL THE BLOCK'S COMBAT (Stone Travel): the action has failed
        // either way, so it's the pressing question asked early: fight on
        // unless losing. docs/lasombra-design.md §8.3
        if (o.params["act"] === "cancelCombat") {
          return this.moreCombat(view, me) < 0 ? w.playCard : -1;
        }
        // A CARD BURNED TO BREAK A BLOCK (Vaulderie): once the block would
        // succeed, and not before.
        if (o.params["act"] === "failBlock") {
          return o.params["needed"] === "1" ? w.playCard : -1;
        }
        // BLOOD FOR INTERCEPT (Ilyana): only when it reaches the action, and
        // never the last blood (p. 21). docs/anarchs-design.md §8.5
        if (o.params["act"] === "interceptForBlood") {
          const mine = findMinion(view, o.params["minion"] ?? "")?.m;
          const spare = mine !== undefined && mine.blood > Number(o.params["blood"]);
          return spare && o.params["enough"] === "1" ? w.playCard : w.selfOustGuard;
        }
        // BLOOD FOR A SMALLER BLEED (Greta Kircher): a point of pool for a
        // point of blood, but not the last one (p. 21), not for a bleed that
        // is already worth nothing, and not while a block is stopping it.
        // docs/sabbat-clans-design.md §8
        if (o.params["act"] === "reduceBleed") {
          const mine = findMinion(view, o.params["minion"] ?? "")?.m;
          const spare = mine !== undefined && mine.blood > Number(o.params["blood"]);
          const stopped = view.action?.attempt?.wouldSucceed === true;
          return spare && !stopped && (view.action?.bleed ?? 0) > 0 ? w.playCard : w.selfOustGuard;
        }
        // BLOOD FOR STRENGTH ALL COMBAT (Xaviar): when his hands don't already
        // finish the fight, the added strength counts, and he keeps enough
        // blood to stand what comes back. docs/anarchs-design.md §8.6
        if (o.params["act"] === "strengthForBlood") {
          const spend = Number(o.params["blood"]);
          const { mine, foe, lethal, losing } = this.fight(view, me, spend);
          if (!mine || !foe || lethal || losing || mine.blood <= spend + 1) return w.selfOustGuard;
          return w.playCard;
        }
        // A LOCK TO TURN A VAMPIRE'S VOTES (Michael Luther): a rival's, cast
        // the way I don't want or not cast yet. The choice that follows says
        // which way. docs/anarchs-design.md §8.5
        if (o.params["act"] === "turnVotes") {
          const worth = this.silenceWorth(view, me, o.params["target"] ?? "");
          return worth > 0 ? w.pass + worth : w.selfOustGuard;
        }
        // BLOOD OR A LOCK TO MAKE A VAMPIRE ABSTAIN (Quentin, Demonstration):
        // only one that voted against what I want, because it works once, and
        // never with the last blood (p. 21). docs/sabbat-clans-design.md §8
        if (o.params["act"] === "silence") {
          const user = findMinion(view, o.params["minion"] ?? "")?.m;
          const spare = user === undefined || user.blood > Number(o.params["blood"]);
          const worth = this.silenceWorth(view, me, o.params["target"] ?? "");
          return spare && worth > 1 ? w.pass + worth : w.selfOustGuard;
        }
        // MASTER CARDS FOR INTERCEPT (Angelica): only when the hand holds
        // enough of them to reach the action.
        if (o.params["act"] === "discardForIntercept") {
          return Number(o.params["have"]) >= Number(o.params["short"]) ? w.playCard : w.selfOustGuard;
        }
        // DAMAGE to the acting vampire (Neighborhood Watch Commander), which
        // can be one of mine. docs/tzimisce-design.md §8.8
        if (o.params["act"] === "inflict") {
          const hit = findMinion(view, o.params["target"] ?? "");
          return hit && hit.seat !== me ? w.playCard : w.selfOustGuard;
        }
        // BLOOD FOR ANYBODY'S EMPTY VAMPIRE, and the ally is gone (Jake
        // Washington): only for one of my own, which would have to hunt.
        // docs/lasombra-design.md §8.8
        if (o.params["do"] === "burnforblood") {
          return findMinion(view, o.params["target"] ?? "")?.seat === me ? w.playCard : w.selfOustGuard;
        }
        // A LOCK THAT OFFERS A BURN to a chosen vampire (Pentex™ Loves
        // You!, The Rumor Mill): only to one of my own that can spare the
        // blood. For intercept, it also has to be a rival's action, and one
        // that my vampire is free to block and can't reach yet.
        // docs/tzimisce-design.md §8.7
        if (o.params["offerTo"] !== undefined) {
          const chosen = findMinion(view, o.params["offerTo"]);
          if (!chosen || chosen.seat !== me || chosen.m.blood <= 1) return w.selfOustGuard;
          if (o.params["grant"] === "intercept") {
            const act = view.action;
            if (!act || act.actingSeat === me || chosen.m.locked) return w.selfOustGuard;
            if (act.stealth <= (act.intercept[chosen.m.id] ?? 0)) return w.selfOustGuard;
          }
        }
        return w.playCard;

      case "useEntryAction": {
        // DON'T FEED A RIVAL OR HURT YOUR OWN, on a card that can name
        // anybody's minion (Local 1111, Dr. Morrow).
        if (o.onTarget !== undefined) {
          const named = findMinion(view, o.params["target"] ?? "");
          if (!named || o.onTarget === "nothing") return w.selfOustGuard;
          if ((o.onTarget === "helps") !== (named.seat === me)) return w.selfOustGuard;
        }
        // EQUIPMENT TAKEN FROM MY OWN MINION (Alexis Sorokin): an action
        // spent to move my own card. docs/red-list-design.md §8
        if (o.params["stealsFrom"] !== undefined && findMinion(view, o.params["stealsFrom"])?.seat === me) {
          return w.selfOustGuard;
        }
        // A CARD THAT GIVES MASTER PHASE ACTIONS, BURNED (Rumors of Gehenna):
        // only when it helps my rivals more than me. docs/laibon-design.md §2, K6
        const helped = chosenByCard(view, o.source);
        if (helped !== undefined && this.masterActionWorth(view, me, helped) >= 0) return w.selfOustGuard;
        // A CARD THAT DRAINS ITS BEARER, PASSED ON (Society of Leopold): as
        // soon as the bearer can, before a bleed for 1 or 2, and to the rival
        // that it hurts most. docs/red-list-design.md §8
        if (o.params["sheds"] !== undefined) {
          return w.bleedPrey + 2 * w.bleedPerPoint + this.drainWorth(view, me, o.params["target"] ?? "");
        }
        // A RETAINER OR EQUIPMENT BURNED (Marcus Vitel, Arcanum
        // Investigator): off the prey's minion before anyone else's, and off
        // the strongest of them. docs/red-list-design.md §8
        const loser = o.params["burnsFrom"] === undefined ? null : findMinion(view, o.params["burnsFrom"]);
        if (loser) {
          const share = RUSH_SHARE[relationTo(view, me, loser.seat)];
          return w.playCard * (0.5 + 0.5 * share) + power(loser.m) * 0.1;
        }
        // STEALTH TAKEN FROM A MINION (Darksight): burning the card helps
        // only its bearer, so only this seat's own.
        // docs/lasombra-design.md §8.4
        const marked = view.seats
          .flatMap((s) => s.minions)
          .find((m) => m.attached.some((p) => p.card.id === o.source && p.statics.stealthWhenBleeding));
        if (marked && findMinion(view, marked.id)?.seat !== me) return w.selfOustGuard;
        // A CARD THAT MAKES ITS BEARER RED LIST (Trumped-Up Charges):
        // burning it helps only its bearer, so only this seat's own.
        // docs/red-list-design.md §8
        const outlaw = view.seats
          .flatMap((s) => s.minions)
          .find((m) => m.attached.some((p) => p.card.id === o.source && p.card.id !== m.id && p.tags.includes(RED_LIST_TAG)));
        if (outlaw && findMinion(view, outlaw.id)?.seat !== me) return w.selfOustGuard;
        // A VAMPIRE BORROWED FOR THE TURN (Gengis): one action spent for one
        // of his. Off the prey while he's unlocked, it also takes a blocker
        // away, so it comes just before a bleed that he'd make as well as
        // the actor. Not from torpor, or with no blood, when all he could do
        // is leave it or hunt. docs/anarchs-design.md §8.8
        if (o.params["act"] === "borrow") {
          const him = findMinion(view, o.params["target"] ?? "");
          if (!him || him.m.inTorpor || him.m.blood === 0) return w.selfOustGuard;
          if (him.seat !== prey || him.m.locked) return w.playCard;
          const his = him.m.bleedAmount + him.m.attached.reduce((n, p) => n + (p.statics.bleed ?? 0), 0);
          return w.bleedPrey + his * w.bleedPerPoint + 1;
        }
        // A SEARCH FOR A DISCIPLINE MASTER (Lord Ashton): only while my deck,
        // as I built it, has a copy of a wanted one that I haven't seen since
        // (in my hand, my ash heap, or play). That's a player's own count,
        // and says nothing about where the copy is.
        // docs/anarchs-design.md §8.8
        if (o.params["act"] === "findMaster") {
          const seat = seatOf(view, me);
          const seen = [
            ...(Array.isArray(seat?.hand) ? seat.hand : []),
            ...(seat?.ashHeap ?? []),
            ...view.seats.flatMap((s) => s.minions.flatMap((m) => m.attached.map((p) => p.card))),
          ];
          const left = (o.params["wanted"] ?? "").split(",").some((n) => {
            const count = (cards: string[]): number => cards.filter((x) => x === n).length;
            return count(seat?.deckList?.library ?? []) > count(seen.map((c) => c.name));
          });
          return left ? w.playCard : w.selfOustGuard;
        }
        // Never the last blood (burning Bonecraft costs 2): a vampire on 0
        // must hunt (p. 21).
        const actor = findMinion(view, o.minion)?.m;
        const blood = (o.cost?.blood ?? 0) + (o.surcharge ?? 0);
        if (actor && blood > 0 && actor.blood <= blood) return w.selfOustGuard;
        // A GRANTED BLEED (Codex of the Edenic Groundskeepers, Donatien) is
        // worth what the basic one is, less its cost, and past the prey it's
        // as poor as any other. docs/sabbat-clans-design.md §8
        if (o.bleedAt) {
          if (o.bleedAt.seat !== prey) return w.bleedNonPrey;
          return this.bleedPrice(view, prey, o.bleedAt.amount) - blood * 0.5;
        }
        // A RUSH THAT BURNS THE EDGE (Hrothulf): the Edge is a pool next
        // turn and a vote until then, so only for a fight that one strike
        // wins and that the actor walks away from. Otherwise below passing.
        // docs/anarchs-design.md §8.3
        if (o.cost?.edge) {
          const foe = findMinion(view, o.params["target"] ?? "")?.m;
          const wins = actor && foe && fells(power(actor), foe) && !fells(power(foe), actor);
          return wins ? w.playCard : Math.min(0, w.pass - 1);
        }
        // DAMAGE TO EACH OF A RIVAL'S VAMPIRES (Jaroslav Pascek): one share
        // of a wound for each that it hits, and a won fight for each that goes
        // to torpor. One in torpor already only loses blood.
        // docs/red-list-design.md §8
        if (o.params["hits"] !== undefined) {
          return o.params["hits"].split(",").reduce((n, id) => {
            const hit = findMinion(view, id);
            if (!hit) return n;
            const downs = !hit.m.inTorpor && fells(Number(o.params["damage"]), hit.m);
            const share = RUSH_SHARE[relationTo(view, me, hit.seat)];
            return n + share * (downs ? w.strikeLethal + w.playCard : hit.m.blood > 0 ? w.playCard / 4 : 0);
          }, w.playCard / 2);
        }
        // DAMAGE AS AN ACTION (Marijava Thuggee): worth a won fight when it
        // sends the target to torpor, and the prey's before anyone else's.
        // Otherwise it only wounds, so it comes after a bleed.
        // docs/sabbat-clans-design.md §8
        if (o.params["damage"] !== undefined) {
          const hit = findMinion(view, o.params["target"] ?? "");
          if (!hit) return w.selfOustGuard;
          const share = RUSH_SHARE[relationTo(view, me, hit.seat)];
          const downs = fells(Number(o.params["damage"]), hit.m);
          return w.playCard / 2 + share * (downs ? w.strikeLethal + w.playCard : w.playCard / 4);
        }
        // A COUNTER TOWARD BURNING A RIVAL'S LOCATION (Dominique): the burn,
        // shared among the actions that it still takes.
        // docs/sabbat-clans-design.md §8
        if (o.params["left"] !== undefined) return w.playCard / Number(o.params["left"]);
        // MY VAMPIRE'S BLOOD FOR ONE STILL UNCONTROLLED (Ugadja): it saves as
        // much pool in transfers, so with blood to spare it's worth a card.
        // docs/laibon-design.md §2, K4
        if (o.params["fills"] !== undefined) {
          return actor && actor.blood >= Number(o.params["fills"]) + 3 ? w.playCard : w.selfOustGuard;
        }
        // AN ACTION THAT ONLY DRAWS (Beckett): new cards for old, worth half
        // a card, so after a bleed or a hunt that's needed. Not from a
        // library that is about to run out.
        // docs/anarchs-design.md §8.4
        if (o.params["draws"] !== undefined) {
          return Number(o.params["library"]) > 2 * Number(o.params["draws"]) ? w.playCard / 2 : -1;
        }
        // A HUNT THAT STEALS (Legacy of Caine, Week of Nightmares) is worth
        // a hunt: nothing off an empty vampire, and from a rival before one
        // of this seat's own, which only moves the blood.
        // docs/lasombra-design.md §8.11
        const victim = o.huntAction === true ? findMinion(view, o.params["target"] ?? "") : null;
        if (actor && victim) {
          const steals = victim.m.blood > 0 && actor.blood < actor.capacity;
          if (actor.blood === 0) return w.huntWhenEmpty + (steals ? 1 : 0) - (victim.seat === me ? 0.5 : 0);
          if (!steals || victim.seat === me) return w.huntFutile;
          return actor.blood <= 1 ? w.hunt + 2 : w.hunt;
        }
        // An ability of a card already in play costs nothing to try and
        // is usually why the card is there.
        return w.playCard;
      }

      case "useManeuver":
        return this.scoreManeuver(o, view);

      case "preventCredit":
      // Superior Mettle's per-round buy: 1 blood against a whole strike,
      // priced like the credits beside it. The engine only offers it when
      // the vampire can pay.
      case "initialStrikeBuy":
      case "strikeEscape":
      case "burnForIntercept":
      case "burnForUnlock":
      // Into Thin Air's burn: offered only when the block would otherwise
      // hold, so it is a card's worth of value for one blood.
      case "burnForPenalty":
        // Credits already paid for: spending them is free value.
        return w.playCard;
      case "burnForBleed":
        // 1 blood for +1 bleed, but not the last blood (p. 21).
        return (findMinion(view, o.minion)?.m.blood ?? 0) > 1 ? w.playCard : w.selfOustGuard;
      case "markRedList":
        // Spends the master phase action a master card would have used,
        // for a combat the bot may never take: below a card, above passing.
        return w.playCard / 2;

      case "payToCancel":
        // Never pay to cancel your own card, and when the card names a
        // victim, pay only if it is you — "ANY Methuselah can cancel this
        // card" (Personal Involvement) otherwise has every bot with spare
        // pool buying somebody else out (docs/out-of-turn-cancels-design.md §7).
        if (view.pendingCard?.seat === me) return w.selfOustGuard;
        if (o.harms !== undefined && o.harms !== me) return w.selfOustGuard;
        // Only worth it if the pool is genuinely spare — two clear of the
        // floor, which was a hard-coded 4 and is now whatever this style
        // calls safe.
        return poolAfter(view, me, o.pool) >= w.poolFloor + 2
          ? w.playCard
          : w.selfOustGuard;

      case "cancelBlock":
        // Withdrawing is rarely right for a policy this simple.
        return -1;

      case "cancelVotes": {
        // Emissary's anarch belongs to the caller, so its votes push FOR.
        // Lock to cancel them only when this seat wants the referendum to
        // fail. docs/vampire-votes-design.md §5
        const ref = view.referendum;
        if (!ref || o.targetSeat === me) return -1;
        return this.referendumValue(ref, view, me) < 0 ? w.playCard : -1;
      }

      case "chooseTerms":
        // WHERE TO AIM IT. The caller used to answer this in offered
        // order, so a bot that landed Parity Shift chose its victim by
        // coin flip — and terms are the PAYLOAD, chosen on success only
        // (p. 25's exception, p. 27), after the card, the action and the
        // referendum have all been paid for.
        return this.scoreTerms(o, view, me, trace);

      case "answerChoice":
        return this.scoreChoice(o, view, me);

    }
  }

  /**
   * HOW PRESSED THIS SEAT IS FOR POOL: 0 when comfortable, rising to 1 at
   * the floor (docs/ai-pool-preservation-design.md).
   *
   * Linear between the two, and deliberately so: the only claim being
   * made is that the price of a point of pool goes UP as the pool goes
   * down, and a curve would be a second claim nobody has measured.
   *
   * Total over silly weights — a style that set its threshold below its
   * floor would otherwise divide by a negative span and get a policy that
   * spends harder the closer it is to death.
   */
  private poolPressure(view: PlayerView, me: SeatId): number {
    const w = this.w;
    const pool = seatOf(view, me)?.pool ?? 0;
    if (pool >= w.lowPoolThreshold) return 0;
    const span = w.lowPoolThreshold - w.poolFloor;
    if (span <= 0) return pool <= w.poolFloor ? 1 : 0;
    return Math.min(1, Math.max(0, (w.lowPoolThreshold - pool) / span));
  }

  /**
   * HOW MUCH THIS SEAT CARES, 0…1 — the position scaled by temperament
   * and clamped, so `lowPoolCaution` cannot push a style past certainty.
   *
   * ONE helper, read by every site that spends pool, because one question
   * asked in two places will drift — and a bot that refuses a 3-pool
   * master while cheerfully paying the same 3 as a card's toll has not
   * learned anything. Each site scales this by its OWN local price (a
   * per-point cost, a currency fork); what none of them re-derives is how
   * pressed the seat is.
   */
  private poolUrgency(view: PlayerView, me: SeatId): number {
    return Math.min(1, this.poolPressure(view, me) * this.w.lowPoolCaution);
  }

  /** The multiplier on a point of pool: 1 when comfortable, 3 at full
   *  urgency — so a `poolCost` of −2 becomes −6. */
  private poolBite(view: PlayerView, me: SeatId): number {
    return 1 + 2 * this.poolUrgency(view, me);
  }

  /**
   * "Unless it is absolutely necessary" — the one exemption.
   *
   * A seat with NO minion in play is not saving itself by hoarding: it
   * has no way to bleed, block or hunt, and pool it never spends is pool
   * its predator takes anyway. Boardless seats influence at full price.
   */
  private boardless(view: PlayerView, me: SeatId): boolean {
    return (seatOf(view, me)?.minions.length ?? 0) === 0;
  }

  /**
   * WHICH answer to a choice frame (docs/ai-answer-choice-design.md).
   *
   * Two families, and they are the two that actually occur — measured
   * over 40 games, 98 of the 106 answerable choice decisions are one or
   * the other:
   *
   *  - **53 are a COST with a currency** (Smiling Jack's unlock toll:
   *    "burn 1 pool, or 1 blood from a vampire");
   *  - **45 are a discard-down** (p. 7).
   *
   * Everything else keeps `answerChoice` and falls to the seeded
   * tie-break. THAT FALLBACK IS LOAD-BEARING and must never become 0:
   * declining an optional choice frame is a plain `pass`, and when this
   * scored 0 against `pass` at 0.5 the AI turned down **every optional
   * payoff in the game** — Cave of Apples, Dead Pool, Hunting the Beast,
   * the rush-outcome riders. The deltas below are added to it rather than
   * replacing it, so that fix survives.
   *
   * No card text is read. The scorer is total over params it does not
   * recognise, because a key means different things on different cards —
   * the trap that ate a first draft of the referendum terms
   * (docs/ai-referendum-view-design.md §5.1).
   */
  private scoreChoice(
    o: Extract<LegalOption, { kind: "answerChoice" }>,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const base = w.answerChoice;

    // A SECRET pick (docs/malkavian-design.md §15.6). Rock, paper and
    // scissors all score alike, so the seeded tie-break makes the pick
    // uniformly random. A number is priced by its expected value.
    if (o.params["secret"] === "1") {
      const n = Number(o.params["answer"]);
      if (!Number.isInteger(n)) return base;
      const ranges = (o.params["rivalRanges"] ?? "").split(",").filter(Boolean).map(Number);
      const value = secretNumberValue(n, ranges, seatOf(view, me)?.pool ?? 0);
      return value === null ? w.selfOustGuard : base + value;
    }

    // THE TOP CARD TO THE BOTTOM, for a blood (Kurt Densch): only a card that
    // none of my minions could play, and only with blood to spare. The
    // engine says which card it is, to this seat alone.
    // docs/anarchs-design.md §8.4
    if (o.params["topCard"] === "bury") {
      const payer = findMinion(view, o.id.split(":")[2] ?? "")?.m;
      return o.params["dead"] === "1" && payer && payer.blood > 2 ? base + 1 : base - 1;
    }

    // HOW MUCH BLOOD TO MOVE (Ugadja): as much as leaves the giver 3.
    // docs/laibon-design.md §2, K4
    if (o.params["fills"] !== undefined) {
      const n = Number(o.params["fills"]);
      const from = findMinion(view, o.params["from"] ?? "")?.m;
      return n === 0 || (from && from.blood - n >= 3) ? base + n : base - n;
    }
    // BLOOD TO SEE A HAND (Reliquary: Biague): this policy makes no use of
    // what it would see. docs/laibon-design.md §2, K4
    if (o.params["looksAtHand"] !== undefined) return w.selfOustGuard;
    // WHICH DISCIPLINE TO RAISE (Reliquary: Akunanse Remains): the one that
    // the most cards in my hand can use. docs/laibon-design.md §2, K4
    if (o.params["levels"] !== undefined) return base + Number(o.params["uses"]);

    // A CARD BURNED FOR STRENGTH (The Death of My Conscience): while my minion
    // can't finish the other yet and the hand can still make up the rest. Of
    // the cards, one that none of my minions could play, then a spare copy,
    // by the rule at the end of this method. docs/laibon-design.md §2, K5
    let fuel = 0;
    if (o.params["gained"] !== undefined) {
      if (o.params["done"] !== undefined) return base;
      if (!this.fuelPays(view, me, Number(o.params["each"]), Number(o.params["gained"]))) return base - 1;
      fuel = o.params["dead"] === "1" ? 2 : 1;
    }

    // A LOCK TO DISCARD THE CARD JUST SEEN on another library (Courier): only
    // a reaction that my prey could play, which is what stops my next bleed.
    // For anything else, the ally is worth more unlocked, for his own bleed.
    // The engine says which card it is, to this seat alone.
    // docs/sabbat-clans-design.md §8
    if (o.params["bledCard"] === "discard") {
      const stopsMe = o.params["reaction"] === "1" && o.params["dead"] !== "1";
      return stopsMe && o.params["pile"] === preyOf(view, me) ? base + 1 : base - 1;
    }

    // PAY TO CARRY ON BLOCKING, or resign for nothing (Tenebrous Form): the
    // judgement `scoreBlock` makes of a block at that price, against passing.
    // An ally that pays its last life is burned, and blocks nothing.
    // docs/block-tax-design.md §3
    if (o.params["blockCost"] !== undefined) {
      if (o.params["answer"] === "resign") return w.pass;
      const minion = o.params["minion"] ?? "";
      const toll = Number(o.params["blockCost"]);
      const blocker = findMinion(view, minion)?.m;
      if (!blocker || (blocker.kind === "ally" && blocker.blood <= toll)) return -Infinity;
      const intercept = Number(o.params["intercept"]);
      const stealth = Number(o.params["stealth"]);
      return this.scoreBlock(
        { id: o.id, kind: "declareBlock", label: o.label, minion, intercept, stealth, wouldSucceed: intercept >= stealth, toll },
        view,
        me,
      );
    }

    // A DISCIPLINE MASTER FOUND (Lord Ashton): that's what the action was
    // for. docs/anarchs-design.md §8.8
    if (o.params["found"] !== undefined) return o.params["found"] === "none" ? base : base + 1;

    // WHOSE VOTES TO TAKE, and what becomes of them (Kindred Coercion).
    // docs/vote-changing-design.md §2
    if (o.params["silences"] === "1") {
      return base + this.silenceWorth(view, me, o.params["minion"] ?? "");
    }
    // WHAT TO MOVE BETWEEN TWO OF MY OWN (Heidelberg Castle), until nothing
    // more is worth it: "done" sits between a move that is and one that isn't,
    // so the questions end. docs/red-list-design.md §8
    if (o.params["pairMove"] !== undefined) {
      const from = o.params["from"] ?? "";
      const to = o.params["to"] ?? "";
      if (o.params["pairMove"] === "card") return base + (this.gearIdle(view, from, to) ? 1 : -1);
      if (o.params["pairMove"] === "blood") {
        const best = this.bloodToMove(view, from, to);
        return best > 0 ? base + 1 - Math.abs(Number(o.params["blood"]) - best) : base - 1;
      }
      return o.params["pairMove"] === "done" ? base : base - 1;
    }
    // A POINT OF THE HUNT FOR MY POOL (Rabbat), when the hunter can spare it.
    // docs/red-list-design.md §8
    if (o.params["huntTo"] !== undefined) {
      const hunter = findMinion(view, o.params["minion"] ?? "")?.m;
      const spare = (hunter?.blood ?? 0) >= 2;
      return base + ((o.params["huntTo"] === "pool") === spare ? 1 : 0);
    }
    // WHICH OF THE PREY'S MINIONS TO SHUT OUT (Blind Spot): one that could
    // block now, and the best blocker of those. docs/lasombra-design.md §8.10
    if (o.params["bars"] === "1") {
      const m = findMinion(view, o.params["minion"] ?? "")?.m;
      if (!m) return base;
      const intercept = m.attached.reduce((n, p) => n + (p.statics.intercept ?? 0), 0);
      return base + (m.locked || m.inTorpor ? 0 : 1 + intercept);
    }
    // WHICH MINION OF THE METHUSELAH I BLED TO HINDER (Break the Bonds, The
    // Platinum Protocol): never one of my own. No redirect in the pool sends
    // a bleed back to its own Methuselah, so that is a guard, not a case
    // that comes up. docs/secure-haven-design.md §4
    const hinders = o.params["hinders"];
    if (hinders !== undefined) {
      const held = findMinion(view, o.params["pick"] ?? "");
      if (!held) return base;
      if (held.seat === me) return w.selfOustGuard;
      const m = held.m;
      // A lock stops a blocker, so the best one of those, and one in torpor
      // blocks nothing. Counters pay off in numbers on one minion (Cave of
      // Apples steals at its capacity), so the one closest to that.
      if (hinders === "lock") {
        const intercept = m.attached.reduce((n, p) => n + (p.statics.intercept ?? 0), 0);
        return base + (m.inTorpor ? 0 : 1 + intercept);
      }
      return base + 1 / Math.max(1, m.capacity - (m.corruption?.[me] ?? 0));
    }
    // BLOOD TO STAY UNLOCKED AFTER A BLOCK (Lucas Halton): with blood to
    // spare for the combat that comes next. docs/red-list-design.md §8
    if (o.params["staysUnlocked"] !== undefined) {
      const m = findMinion(view, o.params["staysUnlocked"])?.m;
      return m && m.blood - Number(o.params["blood"]) > 2 ? base + 1 : base - 1;
    }
    // WHICH OF MY MINIONS TAKES DAMAGE THAT NOTHING PREVENTS (Deploy the
    // Hand): the one with the most to spare. Torpor and a burned ally are the
    // worst, then a vampire left with no blood (p. 21), and an ally never gets
    // its life back. docs/sabbat-clans-design.md §8
    if (o.params["suffers"] !== undefined) {
      const m = findMinion(view, o.params["minion"] ?? "")?.m;
      if (!m) return base;
      const n = Number(o.params["suffers"]);
      const spare = m.blood - n;
      if (m.kind === "ally" ? spare <= 0 : spare < 0) return base - 6 - m.capacity * 0.3;
      return base - (m.kind === "ally" ? 2 : 0) - (spare === 0 ? 1.5 : 0) + Math.min(spare, 8) * 0.1;
    }
    // WHOM TO HELP (Bloodlust's press and rush): my own, never a rival's.
    // docs/bearer-rush-grants-design.md §9.3
    if (o.params["helps"] === "1") {
      return findMinion(view, o.params["minion"] ?? "")?.seat === me ? base : w.selfOustGuard;
    }
    // WHOSE TITLE TO TAKE (Inquisition), best first, and when to stop: each
    // Methuselah who is named can try to block, so a bishop across the table
    // isn't worth a pick. docs/sabbat-clans-design.md §8
    if (o.params["strips"] !== undefined) {
      const worth = this.stripWorth(view, me, o.params["minion"] ?? "", Number(o.params["strips"]));
      return worth > 0 ? base + worth : w.selfOustGuard;
    }
    if (o.params["picked"] === "1") return base + STRIP_ENOUGH;
    if (o.params["coerces"] === "1" && view.referendum) {
      const answer = o.params["answer"];
      if (answer === "abstain") return base + 1;
      const wanted = this.referendumValue(view.referendum, view, me) > 0;
      return (answer === "for") === wanted ? base + 2 : base;
    }

    // ANOTHER COMBAT WITH THE SAME MINION (Akram), for that much blood. A
    // press by another name, so it's priced as one. Never after this seat's
    // own strike ended the combat, for `scorePlay`'s reason, and never with
    // the last blood: a vampire on 0 must hunt (p. 21).
    // docs/brujah-camarilla-design.md §14.2
    const rematch = o.params["rematch"];
    if (rematch !== undefined) {
      const spend = Number(rematch);
      const { mine } = this.fight(view, me);
      if (view.combat?.endedByMyStrike || (mine && mine.blood <= spend)) return w.selfOustGuard;
      return this.moreCombat(view, me, spend);
    }

    // HOW MUCH BLOOD TO ADD (Jake Washington): all of it to my own vampire.
    // docs/lasombra-design.md §8.8
    if (o.params["gives"] !== undefined) {
      const n = Number(o.params["gives"]);
      return base + (findMinion(view, o.params["target"] ?? "")?.seat === me ? n : -n);
    }

    // A DRAIN BEFORE OR AFTER THE STEALS (Darkness Within), asked only when it
    // matters. My own goes last: my steal then takes all it can, and theirs
    // has filled up before mine bites. Theirs goes first, for the mirror
    // reasons. docs/lasombra-design.md §8.7
    const drain = o.params["drain"];
    if (drain !== undefined) {
      const mine = seatOf(view, me)?.permanents.some((p) => p.card.id === drain) === true;
      return base + ((o.params["order"] === "after") === mine ? 1 : 0);
    }

    // DISCARD X FOR X INTERCEPT (Angelica): stop at what the block needs.
    // Which card goes is the discard rule at the end of this method.
    if (o.params["need"] !== undefined && o.params["done"] === "1") {
      return Number(o.params["need"]) > 0 ? base - 1 : base + 10;
    }

    // A COST, with a choice of currency. Pool is life (p. 4); blood is
    // fuel — so blood, unless the vampire cannot spare it.
    const pay = o.params["pay"];
    // Priced off the same urgency as every other pool spend, so the
    // currency fork moves with the pool instead of being settled once at
    // design time.
    //
    // At a comfortable pool this is `base` exactly, as it was — which
    // matters more than it looks: `base` is what keeps an OPTIONAL frame
    // above `pass`, and the note above records what happened the last
    // time this fell to 0. At full urgency it lands just below
    // `choicePayBloodEmpty`, which is the claim in one line: a pressed
    // seat would rather send a vampire out to hunt (p. 21) than pay with
    // its life, and it declines an optional frame that only takes pool.
    if (pay === "pool") {
      return base + (w.choicePayBloodEmpty - 1) * this.poolUrgency(view, me);
    }
    // A VAMPIRE INSTEAD OF THE POOL (Antediluvian Awakening): only when the
    // pool would be the last, because the card taxes the whole table. Then the
    // one that is worth least: in torpor first, and then the smallest.
    // docs/sabbat-clans-design.md §8
    if (pay === "vampire") {
      const given = findMinion(view, o.params["pick"] ?? "")?.m;
      if (!given || poolAfter(view, me, Number(o.params["amount"])) > 0) return w.selfOustGuard;
      return base + (given.inTorpor ? 1 : 0) - given.capacity * 0.05;
    }
    // THE VAMPIRE ITSELF, INSTEAD OF ITS BLOOD (Society of Leopold): never.
    // An empty one can still hunt. docs/red-list-design.md §8
    if (pay === "bearer") return w.selfOustGuard;
    if (pay === "blood") {
      const payer = o.params["pick"] ? findMinion(view, o.params["pick"]) : null;
      // A derived read must be TOTAL: the named vampire can have left
      // play between the frame opening and this decision.
      if (!payer) return base;
      // "A vampire with no blood left to mend goes to torpor" (p. 31) and
      // one at 0 MUST hunt (p. 21). Taking the last blood is not a saving.
      if (payer.m.blood <= 1) return base + w.choicePayBloodEmpty;
      return base + w.choicePayBlood;
    }

    // A CONTEST: `yield` is an answer no other choice has. Inert at 0. A
    // vampire in play is contesting a title, which costs blood, not pool.
    if (
      o.params["answer"] === "yield" &&
      w.contestPay !== 0 &&
      !findMinion(view, o.id.slice("choice:contest:".length, -":contest:yield".length))
    ) {
      return poolAfter(view, me, 1) > w.poolFloor ? base - w.contestPay : base + w.contestPay;
    }

    // A BID to keep a Methuselah in the game (Extremis Boon). The opening
    // bid, when there is pool to spare and the victim is not my prey —
    // whose oust is my point and 6 pool. Anything above the opening bid
    // loses to the pass answer, which scores `base`: this policy does not
    // bid a debt up. docs/boons-design.md §7
    const bidFor = o.params["bidFor"];
    if (bidFor !== undefined) {
      const bid = Number(o.params["bid"]);
      if (bidFor === preyOf(view, me)) return base - 1;
      if (poolAfter(view, me, bid) <= w.poolFloor) return base - 1;
      return o.params["minimum"] === "1" ? base + 1 : base - 1;
    }

    // A BID for control of a vampire (Hostile Takeover, Temptation of
    // Greater Power). The least bid that tops the table, while what winning
    // costs (`pays`: half, for the controller) stays within half the
    // vampire's capacity and above the pool floor — so the controller
    // defends its own vampire at half price. Never where the runner-up pays
    // too (Malkavian Time Auction): a losing bid there is pool for nothing.
    // docs/auctions-design.md §6
    const bidOn = o.params["bidOn"];
    if (bidOn !== undefined) {
      if (o.params["runnerUpPays"] === "1") return base - 1;
      const target = findMinion(view, bidOn)?.m;
      if (!target || target.kind !== "vampire") return base - 1;
      const pays = Number(o.params["pays"] ?? o.params["bid"]);
      if (poolAfter(view, me, pays) <= w.poolFloor) return base - 1;
      if (pays > Math.ceil(target.capacity / 2)) return base - 1;
      return o.params["minimum"] === "1" ? base + 1 : base - 1;
    }

    // HOW MUCH TO OWE (Temptation of Greater Power): the most. The total is
    // the same either way, and pool kept now is pool that can still be
    // spent.
    const credit = o.params["credit"];
    if (credit !== undefined) return base + Number(credit) / 10;

    // A DISCARD, or any choice that names one of my cards: shed the most
    // redundant one.
    //
    // `deckList` is the deck AS BUILT, not what is left in it — it is not
    // decremented as cards are drawn, and `search.ts` has to subtract the
    // ash heap and the table to get a remainder. Copies-as-built is a
    // deliberately cruder signal and the right one here: it is monotone
    // with what remains, it needs no second reconstruction of the deck,
    // and "I built four of these" is exactly the reason one of them is
    // cheap to lose.
    const mine = seatOf(view, me);
    const hand = Array.isArray(mine?.hand) ? mine.hand : [];
    // The engine backfills the card's NAME where it can — but a
    // discard-down names the card by INSTANCE ID in `params.card`, and
    // measured over 40 games that is the form 45 of 45 of them take, so
    // reading only `o.card` fired on none of them. Resolve the id against
    // the hand, which the viewer may read in full (p. 7).
    const name = o.card ?? hand.find((c) => c.id === o.params["card"])?.name;
    if (name) {
      const built = (mine?.deckList?.library ?? []).filter((n) => n === name).length;
      const inHand = hand.filter((c) => c.name === name).length;
      // −1 so a singleton scores 0 rather than a bonus: the term is about
      // REDUNDANCY, and one copy is not redundant.
      const redundancy = Math.max(0, built + inHand - 1);
      return base + fuel + redundancy * w.choiceDiscardRedundant;
    }

    return base + fuel;
  }

  /**
   * WHICH uncontrolled vampire gets the counter.
   *
   * The policy used not to ask: every transfer scored a flat
   * `influenceTransfer`, so the ties broke on the tie-breaking stream and
   * the AI decided by coin flip — spreading counters thinly across its
   * whole uncontrolled region and taking far longer to put anything on
   * the table. The data was in `PlayerView` the whole time: a seat's own
   * uncontrolled region is readable to its owner (p. 14).
   *
   * Two terms, and the first does most of the work:
   *
   *  - **`influenceProgress / remaining`.** Counters already spent buy
   *    nothing until the vampire is actually in play, so finishing one is
   *    worth more than starting two — and the same term prefers a cheap
   *    vampire over an expensive one, which is the right early-game
   *    instinct for the same reason.
   *  - **`influenceCapacity × capacity`**, a tie-break: among vampires
   *    needing the same number of counters, take the bigger one. Small
   *    enough that it never beats being closer to done.
   *
   * Capacity is read through the view's own `MinionState`, so a granted
   * point of capacity counts, and the score can never fall to where
   * passing the influence phase would win — a policy that stopped
   * influencing would never build a board at all.
   */
  private scoreInfluence(
    o: Extract<LegalOption, { kind: "transferToVampire" }>,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const seat = seatOf(view, me);
    // A TRANSFER IS A POOL SPEND, and this scorer had no idea: every
    // transfer scored 6 or more against a `pass` of 0.5, so a bot on 4
    // pool moved four of them onto a 7-capacity vampire it would never
    // finish and handed its predator a one-bleed oust. This is the worst
    // of the three sites, because it is the one the bot reaches every
    // single turn.
    //
    // A CLIFF, not a gradient, and by the §8 law rather than by taste:
    // the pool is identical for every candidate in an influence decision,
    // so a smooth discount cannot choose between them, and it cannot beat
    // `pass` either without being large enough to stop the bot building a
    // board at all. What the floor does is stop the phase.
    //
    // The exemption is the one that matters: a seat with nothing in play
    // influences at full price, because hoarding pool behind an empty
    // table is a slower way of losing, not a way of surviving.
    if (!this.boardless(view, me) && poolAfter(view, me, 1) <= w.poolFloor) {
      return w.selfOustGuard;
    }
    // A second copy of a vampire this seat has can't come out (p. 17), so a
    // counter on it buys nothing: priced as undoing influence is.
    if (o.secondCopy) return -w.influenceTransfer;
    const entry = seat?.uncontrolled.find((u) => u.card?.id === o.minion);
    // A vampire the view will not show us (it cannot be one of ours) —
    // score it as an ordinary transfer rather than guessing.
    if (!entry?.card) return w.influenceTransfer;
    const capacity = entry.card.capacity;
    const remaining = Math.max(1, capacity - entry.counters);
    // WHICH vampire unlocks the hand you are actually holding. A card's
    // requirements live in the handler registry, which this policy has no
    // access to and should not — so the engine counts them and says
    // (docs/richer-options-design.md §7). Absent on an old fixture's
    // option, which then scores exactly as it did before.
    const unlocks = o.playableCards ?? 0;
    return (
      w.influenceTransfer +
      w.influenceProgress / remaining +
      w.influenceCapacity * capacity +
      w.influenceUnlocks * unlocks
    );
  }

  /**
   * MERGE the two versions of one vampire (p. 37): 4 transfers and 1 pool,
   * so a whole influence phase.
   *
   * It gains something when the vampire gets bigger or gets a title it
   * doesn't have. The transfers are needed more elsewhere when they'd bring
   * out another vampire this phase, or when there's one to build and fewer
   * than two in play: a second vampire is a second action every turn. The
   * merge then waits, below every useful transfer and above passing.
   * docs/anarchs-design.md §8.8
   */
  private scoreMerge(
    o: Extract<LegalOption, { kind: "mergeVampires" }>,
    dp: DecisionPoint,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    if (poolAfter(view, me, 1) <= w.poolFloor) return w.selfOustGuard;
    const seat = seatOf(view, me);
    const now = seat?.minions.find((m) => m.id === o.with);
    if (!seat || !now) return -w.mergeVampires;
    const gains = o.capacity > now.capacity || (o.title !== undefined && o.title !== effectiveTitle(now));
    if (!gains) return -w.mergeVampires;
    const toBuild = dp.options.flatMap((x) => {
      if (x.kind !== "transferToVampire" || x.secondCopy) return [];
      const u = seat.uncontrolled.find((e) => e.card?.id === x.minion);
      return u?.card ? [Math.max(0, u.card.capacity - u.counters)] : [];
    });
    const ready = seat.minions.filter((m) => !m.inTorpor).length;
    const wait = toBuild.some((left) => left <= o.transfers) || (ready < 2 && toBuild.length > 0);
    return wait ? w.influenceTransfer / 2 : w.mergeVampires;
  }

  /**
   * What a directed action's extra blood is worth (Talons of the Dead): half
   * a point each, as a granted action's cost is. When it's the last blood,
   * the next turn goes to a hunt as well (p. 21), so that hunt is its price.
   * A bleed that ousts is still worth far more.
   * docs/sabbat-clans-design.md §8
   */
  private surchargePrice(o: Extract<LegalOption, { kind: "takeAction" }>, view: PlayerView): number {
    const blood = o.surcharge ?? 0;
    if (blood === 0) return 0;
    const actor = findMinion(view, o.minion)?.m;
    return blood * 0.5 + (actor && actor.blood <= blood ? this.w.hunt + 2 : 0);
  }

  private scoreAction(
    o: Extract<LegalOption, { kind: "takeAction" }>,
    view: PlayerView,
    me: SeatId,
    prey: SeatId | null,
    trace?: Trace,
  ): number {
    const w = this.w;
    const actor = findMinion(view, o.minion)?.m;
    switch (o.action) {
      case "bleed": {
        // The engine offers a bleed at the prey by default (p. 21), and
        // now says what it is WORTH — every static, aura and conditional
        // already in the number.
        //
        // This used to read `bleedAmount`, the minion's PRINTED field, so
        // a card in play that made a bleed worth three looked like a
        // bleed worth one and the AI scored its most common decision on
        // the wrong number. Falling back to the printed value keeps old
        // fixtures working rather than assuming 1
        // (docs/richer-options-design.md).
        const amount = o.bleed ?? actor?.bleedAmount ?? 1;
        const price = this.bleedPrice(view, prey, amount);
        // NOTE: between "ousts them" and "does not" there is nothing — a
        // bleed at a prey on 4 scores exactly like one at a prey on 25.
        // A pressure GRADIENT was built here and measured: it flips 0 of
        // 7361 decisions even at 5x strength, because the prey's pool is
        // the same for every bleed option in a decision and so cannot
        // change an argmax (docs/richer-options-design.md §8).
        // ONE factor, because one sentence says all of it: the prey, the
        // amount, and whether it is their last pool.
        if (prey) {
          const last = amount >= (seatOf(view, prey)?.pool ?? Infinity);
          trace?.({ kind: "bleed", seat: prey, amount, last }, price);
        }
        return price;
      }
      case "hunt": {
        if (!actor) return 0;
        // A vampire at 0 blood MUST hunt (p. 21) and is offered nothing
        // else, so this is really about the vampire that MAY.
        if (actor.blood === 0) return w.huntWhenEmpty;
        // What the hunt would actually put on them, which the engine now
        // says. A vampire at capacity gains NOTHING — p. 6 sends the
        // excess to the blood bank, not to the Methuselah's pool — so
        // that hunt is a minion phase spent on nothing and should lose to
        // passing. The option stays legal because hunting triggers cards
        // that care (docs/futile-options-design.md).
        const gain = o.gain ?? 1;
        if (gain === 0) return w.huntFutile;
        // Hunting is otherwise a wasted action for a vampire that can act,
        // and worth more the emptier they are.
        return (actor.blood <= 1 ? w.hunt + 2 : w.hunt) + (gain - 1);
      }
      case "becomeAnarch": {
        // Worth what it turns on: the hand and table cards that need an
        // Anarch, which the engine counts, less those that need the sect
        // the vampire leaves. With nothing to turn on it's a lock and a
        // cost for nothing. docs/anarchs-design.md §8.2
        const gain = o.sectGain ?? 0;
        const cost = o.cost?.blood ?? 0;
        if (!actor || gain <= 0) return -w.becomeAnarch;
        // A vampire it leaves with no blood must hunt next turn (p. 21).
        const emptied = actor.blood <= cost ? w.becomeAnarch / 2 : 0;
        return w.becomeAnarch + Math.min(gain, 3) * w.becomeAnarchPerCard - cost - emptied;
      }
      case "leaveTorpor":
        return w.rescue;
      case "rescue":
        return w.rescue;
      case "diablerize":
        return w.diablerize;
      case "cardEffect":
        return w.playCard;
    }
    // A bleed aimed somewhere other than the prey (the option list can
    // carry a chosen target) is money handed to a player you cannot oust.
    return w.bleedNonPrey;
  }

  /**
   * HOW TO VOTE (docs/ai-vote-scoring-design.md).
   *
   * Price the referendum, then take the side of the price. The bots used
   * to vote FOR everything — 70 of 70 over 20 games, including
   * referendums that burned their own pool — because the weights were
   * named for a condition nothing in scope could evaluate.
   *
   * `value` is "how much I want this to pass", so the two sides of the
   * fork are `+value` and `-value` and the argmax picks the side. That is
   * the structural property §8 demands and the reason this is worth
   * building where a pressure gradient was not.
   */
  private scoreVote(
    o: Extract<LegalOption, { kind: "castVote" }>,
    dp: DecisionPoint,
    view: PlayerView,
    me: SeatId,
    trace?: Trace,
  ): number {
    const w = this.w;
    const ref = view.referendum;
    // Votes that the tally ignores (a magaji's, for Overseer) buy nothing.
    if (o.ignored) return w.pass - 1;
    // Blood is blood, whether it's burned to cast or once the votes are
    // tallied (Hartmut Stover).
    const cost = ((o.toll ?? 0) + (o.tallyTax ?? 0)) * w.voteTollCost;

    // NEVER PAY INTO A SETTLED REFERENDUM. "More for than against passes,
    // ties fail" (p. 28) — and the engine has already worked out that no
    // combination of remaining sources changes it. A blood toll or a
    // bought vote here buys nothing that exists.
    //
    // Gates the COST only, never the direction: a hand nobody can see can
    // still grant votes, so `decided` has a known false-positive mode and
    // must not be trusted with anything but money
    // (docs/ai-vote-economy-design.md §4).
    if (o.decided && cost > 0) return w.pass - 1;

    // NOT THE LAST BLOOD FOR ONE BOUGHT VOTE (Sundown, Mob Rule): a vampire
    // on 0 must hunt (p. 21). docs/anarchs-design.md §8.5
    if (/^(own)?blood:/.test(o.source) && o.count <= 1) {
      const payer = findMinion(view, o.tollFrom ?? "")?.m;
      if (payer && payer.blood <= (o.toll ?? 0)) return w.pass - 1;
    }

    // No referendum projected (an older view, or a granted referendum
    // that declared nothing): fall back to the old prior rather than to
    // zero, so the bots still take part.
    //
    // `weight` is HOW MANY VOTES THIS CAST MOVES. A ballot isn't a vote: it
    // moves the prisci block, or doesn't, and the engine says by how much
    // (docs/ballots-design.md §4).
    const weight = o.swing ?? o.count;
    if (!ref) return (o.inFavor ? w.voteOwn : w.voteAgainstOthers) + weight * 0.5 - cost;

    // What argues for the referendum argues against a vote against it. The
    // vote count is not a part: it is the same whichever way the vote goes.
    const value = this.referendumValue(
      ref,
      view,
      me,
      trace && ((f, worth) => trace(f, o.inFavor ? worth : -worth)),
    );

    // A DIRECTED GRANT can only be cast one way — "+N votes AGAINST the
    // referendum" (Protected District) is bucketed by direction and may
    // only be spent that way (docs/polling-votes-design.md §3). So this
    // is not a fork at all: it is cast-or-decline, and scoring it as one
    // half of a fork would compare it against `pass` by accident.
    //
    // Found by a test rather than by reading: 30 of 31 vote decisions on
    // the politics table fork, and the one that does not is a grant
    // (docs/ai-vote-scoring-design.md §2.1).
    const sameSource = dp.options.filter(
      (x): x is Extract<LegalOption, { kind: "castVote" }> =>
        x.kind === "castVote" && x.source === o.source,
    );
    const oneWay = !sameSource.some((x) => x.inFavor !== o.inFavor);
    const wanted = o.inFavor ? value : -value;
    if (oneWay) {
      // Cast it only if it pushes the way we want; otherwise leave the
      // source unspent, which is a real option and costs nothing.
      return wanted > 0 ? wanted + weight * 0.5 - cost : w.pass - 1;
    }
    return wanted + weight * 0.5 - cost;
  }

  /** What a rival's referendum costs this seat when nothing in it can be
   *  priced, as `referendumValue` has it. The search asks for a card that it
   *  can't see. */
  get unpricedRivalReferendum(): number {
    return this.w.voteAgainstOthers;
  }

  /**
   * How much this seat wants the referendum to PASS. Positive means yes.
   *
   * Everything here is read off the projection, which carries only what
   * is face up at the table: who called it, what it declared, and which
   * seats its terms named.
   */
  private referendumValue(
    ref: NonNullable<PlayerView["referendum"]>,
    view: PlayerView,
    me: SeatId,
    trace?: Trace,
  ): number {
    const w = this.w;

    // A BLOOD HUNT burns a vampire, not pool (p. 35), so `perSeat` is the
    // wrong instrument entirely — the question is whose vampire it is.
    if (ref.variant === "bloodHunt") {
      const target = ref.bloodHuntTarget ? findMinion(view, ref.bloodHuntTarget) : null;
      if (!target) return 0;
      const mine = target.seat === me;
      const worth = mine ? w.voteBurnMyMinion : w.voteBurnTheirMinion;
      trace?.({ kind: "bloodHunt", name: target.m.name, mine }, worth);
      return worth;
    }

    // Dramatic Upheaval (docs/malkavian-design.md §15.6): FOR only when
    // this seat is one of the two and comes out with a weaker prey;
    // AGAINST otherwise, the caller's own vote included.
    const other = ref.terms["seat"];
    if (ref.terms["swap"] === "1" && other) {
      const mine = me === ref.caller || me === other;
      const gain = mine ? seatSwapGain(view, me, ref.caller, other) : 0;
      if (gain > 0) {
        trace?.({ kind: "weakerPrey" }, gain);
        trace?.({ kind: "other" }, w.voteOwn);
      }
      return gain > 0 ? w.voteOwn + gain : -w.voteAgainstOthers;
    }

    let value = 0;
    const perSeat = ref.perSeat;
    if (perSeat) {
      for (const [seat, delta] of Object.entries(perSeat)) {
        const before = value;
        // `delta` is signed: positive means that seat GAINS pool.
        value += delta * this.poolWeight(view, me, seat);
        // The cliff. A seat this would take to zero is ousted, and the
        // seat that profits is their PREDATOR — 1 victory point and 6
        // pool (p. 44, p. 36), whoever caused it.
        const pool = seatOf(view, seat)?.pool ?? 0;
        const last = delta < 0 && pool + delta <= 0;
        if (last) {
          value += this.oustWeight(view, me, seat);
        }
        trace?.({ kind: "pool", seat, gains: delta > 0, last }, value - before);
      }
    }

    // Political Flux's number, Rumors of Gehenna's Methuselahs, and the
    // referendum that would burn it. docs/laibon-design.md §2, K6
    const gifts =
      this.oustPoolWorth(view, me, ref.terms["oustPool"]) +
      this.masterActionWorth(view, me, ref.terms["favored"]) -
      this.masterActionWorth(view, me, chosenByCard(view, ref.burnsCard));
    value += gifts;
    if (gifts !== 0) trace?.({ kind: "other" }, gifts);

    // Deploy the Hand's counters.
    const wounds = this.woundsWorth(view, me, ref.terms["wounds"]);
    value += wounds;
    if (wounds !== 0) trace?.({ kind: "other" }, wounds);

    // Free States Rant's allocation.
    for (const share of ref.terms["burns"]?.split(",") ?? []) {
      const [id, points] = share.split("=");
      const worth = this.bloodBurnWorth(view, me, id ?? "", Number(points));
      value += worth;
      if (worth !== 0) trace?.({ kind: "other" }, worth);
    }

    // Nothing priceable — a title grant, or a card that charges the table
    // from the board rather than from its terms. Fall back to the prior:
    // mine is probably good for me, theirs is probably good for them.
    const whose: Factor =
      ref.caller === me
        ? { kind: "ownReferendum" }
        : { kind: "rivalReferendum", caller: ref.caller };
    if (value === 0) {
      const prior = ref.caller === me ? w.voteOwn : -w.voteAgainstOthers;
      value += prior;
      trace?.(whose, prior);
    } else if (ref.caller === me) {
      // A tie-break, not a decision — it must never outweigh the pool
      // arithmetic, which is why it is small and added rather than
      // replacing anything. The bot CAN vote against its own referendum
      // when the terms turned out badly, which is a real VTES play.
      value += w.voteOwn * 0.25;
      trace?.(whose, w.voteOwn * 0.25);
    }
    // A rival's that would make the next referendum pass automatically
    // (Charming Lobby) is worth less to this seat than it looks, since the
    // rival calls again before anyone else can.
    if (ref.armsNextPass && ref.caller !== me) {
      value -= NEXT_PASSES;
      trace?.({ kind: "other" }, -NEXT_PASSES);
    }
    return value;
  }

  /**
   * WHERE TO AIM YOUR OWN REFERENDUM
   * (docs/ai-referendum-terms-design.md).
   *
   * Reads the deltas the engine resolved onto the option — no parsing of
   * `params` here, deliberately. The same keys carry opposite signs on
   * different cards, so a scorer that parsed them would aim a burn at its
   * own prey on one card and a gift at it on another.
   *
   * **The whole option list is ONE referendum**, so the polarity, the
   * card and the caller are constant across it — by the
   * `richer-options-design.md` §8 law only what VARIES can change the
   * choice, and what varies is exactly which seats the option names.
   * That is why this term works where a pressure gradient did not.
   *
   * An option the engine could not price (a clan, a location, a minion,
   * a title) scores at the old flat value and falls to the seeded
   * tie-break — which is the previous behaviour, kept on purpose so an
   * unpriceable card is no worse off than it was.
   */
  private scoreTerms(
    o: Extract<LegalOption, { kind: "chooseTerms" }>,
    view: PlayerView,
    me: SeatId,
    trace?: Trace,
  ): number {
    const w = this.w;
    // Dramatic Upheaval: the seat whose place gives me the weakest prey.
    const other = o.params["seat"];
    if (o.params["swap"] === "1" && other) {
      const gain = seatSwapGain(view, me, me, other);
      trace?.({ kind: "weakerPrey" }, gain);
      return w.answerChoice + gain;
    }
    // Revolutionary Council's answers. Each Anarch locked is 2 points, which
    // can all go to a rival. A card is worth less than the same point of a
    // prey's pool, and never my own.
    if (o.params["locks"] !== undefined) return w.answerChoice + Number(o.params["locks"]) * 0.5;
    // Free States Rant's points: where they burn the most blood that isn't
    // mine. My own vampires come last, even with no blood to burn.
    const burnsFrom = o.params["burnsFrom"];
    if (burnsFrom !== undefined) {
      const own = findMinion(view, burnsFrom)?.seat === me;
      const worth = this.bloodBurnWorth(view, me, burnsFrom, Number(o.params["points"]));
      return w.answerChoice + worth - (own ? 1 : 0);
    }
    if (o.params["wounds"] !== undefined) {
      return w.answerChoice + this.woundsWorth(view, me, o.params["wounds"]);
    }
    // Political Flux's number, and Rumors of Gehenna's Methuselahs.
    if (o.params["oustPool"] !== undefined) {
      return w.answerChoice + this.oustPoolWorth(view, me, o.params["oustPool"]);
    }
    if (o.params["favored"] !== undefined) {
      return w.answerChoice + this.masterActionWorth(view, me, o.params["favored"]);
    }
    // Trumped-Up Charges: the rival minion that I can hunt best. Its
    // controller gets votes too, for every rival alike.
    if (o.params["hunted"] !== undefined) {
      const worth = this.outlawWorth(view, me, o.params["minion"] ?? "");
      return worth > 0 ? w.answerChoice + worth : w.selfOustGuard;
    }
    if (o.burnsCardOf !== undefined) return w.answerChoice + (o.burnsCardOf === me ? -2 : 0.5);
    if (o.idle) return w.answerChoice - 1;
    if (!o.perSeat) return w.answerChoice;
    let value = w.answerChoice;
    for (const [seat, delta] of Object.entries(o.perSeat)) {
      const before = value;
      value += delta * this.poolWeight(view, me, seat);
      // Aiming a referendum at a seat it would OUST is the best a
      // political action ever does — and at yourself, the worst.
      const pool = seatOf(view, seat)?.pool ?? 0;
      const last = delta < 0 && pool + delta <= 0;
      if (last) value += this.oustWeight(view, me, seat);
      trace?.({ kind: "pool", seat, gains: delta > 0, last }, value - before);
    }
    return value;
  }

  /**
   * WHICH RANGE SUITS THIS MINION (docs/ai-combat-range-design.md §5.1).
   *
   * A ranged strike works at any range and a hand strike only at close
   * (p. 30), so the question is not "close is good" but "which of us is
   * armed for the range we would end up at":
   *
   *  - **no reach, and we are at LONG** — our strike does nothing where
   *    we stand. Closing rescues it, and this is the big one.
   *  - **reach, and we are at CLOSE** — opening denies a bare-handed
   *    opponent their strike while ours still works. Smaller, because it
   *    only denies rather than rescues, and because this policy cannot
   *    see whether they are armed too.
   *  - otherwise the range already suits us, and moving is a cost.
   *
   * Below `pass` in that last case rather than merely cheap: "spend the
   * credit because it is there" is how a bot maneuvers itself out of its
   * own combat.
   */
  private scoreManeuver(
    o: Extract<LegalOption, { kind: "useManeuver" }>,
    view: PlayerView,
  ): number {
    const w = this.w;
    const long = view.combat?.range === "long";
    const side = view.combat?.side;
    const mine = side ? findMinion(view, view.combat![side])?.m : undefined;
    // Long range suits a weapon that reaches, unless a shot there would set it
    // off (Improvised Flamethrower).
    const armed = o.rangedStrikeAvailable === true && !this.shotWouldBackfire(mine, o.opposingRangedStrikeAvailable);
    // One that burns blood (Improvised Tactics) comes after a free one, and
    // never takes the last blood (p. 21). docs/anarchs-design.md §8.6
    const price = (o.blood ?? 0) * 0.5;
    if (price > 0 && (mine?.blood ?? 0) <= (o.blood ?? 0)) return w.pass - 1;
    if (long && !armed) return w.maneuverToClose - price;
    if (!long && armed) return w.maneuverToOpen - price;
    return w.pass - 1;
  }

  /**
   * Which range to set for the round, by `scoreManeuver`'s question: who can
   * strike there? Long with a strike that reaches. Without one, close, which
   * also stops the other minion from maneuvering away; but long when this
   * fight is being lost, because no hand strike lands there (p. 29), unless
   * the other minion carries a gun. The other range is worth less than
   * passing. A range that costs blood is bought only where it changes
   * something: never close against bare hands, and never with the last blood
   * (p. 21). docs/sabbat-clans-design.md §8
   */
  private scoreSetRange(
    r: NonNullable<Extract<LegalOption, { kind: "useAbility" }>["setsRange"]>,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const { mine, foe, lethal, losing } = this.fight(view, me);
    if (r.blood > 0 && (mine?.blood ?? 0) <= r.blood) return w.selfOustGuard;
    const armed = r.rangedStrikeAvailable === true && !this.shotWouldBackfire(mine, r.opposingRangedStrikeAvailable);
    const foeShoots = foe?.attached.some((p) => p.tags.includes("gun")) === true;
    const hide = !armed && !foeShoots && losing && !lethal;
    if (r.to !== (armed || hide ? "long" : "close")) return w.pass - 1;
    if (r.to === "close" && r.blood > 0 && !foeShoots) return w.pass - 1;
    return (hide ? w.dodgeWhenLosing : armed ? w.maneuverToOpen : w.playCard) - r.blood * 0.5;
  }

  /** What damage to a minion of each of these Methuselahs, in every unlock
   *  phase of theirs, is worth to this seat (Deploy the Hand): as 1.5 pool a
   *  seat. docs/sabbat-clans-design.md §8 */
  private woundsWorth(view: PlayerView, me: SeatId, seats: string | undefined): number {
    return (seats ?? "")
      .split(",")
      .filter(Boolean)
      .reduce((n, seat) => n - 1.5 * this.poolWeight(view, me, seat), 0);
  }

  /** What it's worth to this seat that the next oust pays this much pool
   *  (Political Flux), against what it would pay now. The next predator to be
   *  paid is most likely the one whose prey has the least pool, and the oust
   *  is still to come, so it's worth half as much as pool now. With a tie,
   *  each of them is as likely. docs/laibon-design.md §2, K6 */
  private oustPoolWorth(view: PlayerView, me: SeatId, amount: string | undefined): number {
    if (amount === undefined) return 0;
    const standing = view.seats.filter((s) => !s.ousted);
    const least = Math.min(...standing.map((s) => s.pool));
    const paid = standing.filter((s) => s.pool === least).map((s) => predatorOf(view, s.id));
    const weight = paid.reduce((n, seat) => n + (seat === null ? 0 : this.poolWeight(view, me, seat)), 0);
    return ((Number(amount) - (view.nextOustPool ?? OUST_POOL)) * weight * 0.5) / Math.max(1, paid.length);
  }

  /** What a second master phase action every turn for each of these
   *  Methuselahs is worth to this seat (Rumors of Gehenna): as 1.5 pool
   *  each. docs/laibon-design.md §2, K6 */
  private masterActionWorth(view: PlayerView, me: SeatId, seats: string | undefined): number {
    return -this.woundsWorth(view, me, seats);
  }

  /**
   * VOTES FOR BLOOD (Awe): only when the votes cast, and those that this seat
   * has still to cast, don't carry the referendum its way, and then the
   * smallest X that does. Never the last blood (p. 21), and never more blood
   * than the result is worth. docs/laibon-design.md §2, K6
   */
  private scoreBoughtVotes(
    gained: number,
    blood: number,
    has: number,
    dp: DecisionPoint,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const ref = view.referendum;
    if (!ref || (blood > 0 && has <= blood)) return w.selfOustGuard;
    const value = this.referendumValue(ref, view, me);
    const wanted = value > 0;
    const left = new Map<string, number>();
    for (const x of dp.options) {
      if (x.kind !== "castVote" || x.ignored || x.inFavor !== wanted || (x.toll ?? 0) > 0) continue;
      // One vote from a political action card for each Methuselah in a
      // referendum, the calling card included (p. 28), so they're one source.
      const source = x.source === "caller" || x.source.startsWith("card:") ? "cardvote" : x.source;
      left.set(source, Math.max(left.get(source) ?? 0, x.swing ?? x.count));
    }
    const mine = [...left.values()].reduce((n, v) => n + v, 0);
    const lead = (wanted ? 1 : -1) * (ref.votesFor - ref.votesAgainst) + mine;
    // A tie fails (p. 28), so it's enough against and not enough for.
    const carries = (n: number): boolean => (wanted ? n > 0 : n >= 0);
    if (value === 0 || carries(lead) || !carries(lead + gained)) return w.selfOustGuard;
    return w.playCard + Math.abs(value) - blood * w.voteTollCost * 0.5;
  }

  /** What taking this vampire's title and doing it this much damage is worth
   *  (Inquisition): a vote for the rest of the game, some blood, and much
   *  more when it goes to torpor. By `RUSH_SHARE`, so 0 for my own. */
  private stripWorth(view: PlayerView, me: SeatId, minion: string, damage: number): number {
    const t = findMinion(view, minion);
    if (!t || t.seat === me) return 0;
    const downs = !t.m.inTorpor && fells(damage, t.m);
    return RUSH_SHARE[relationTo(view, me, t.seat)] * (1 + (downs ? 2 : 0.5));
  }

  /** What taking this vampire's votes is worth: the most when it cast them
   *  the way this seat doesn't want, something when it hasn't voted, and less
   *  than nothing when it's on this seat's side. */
  private silenceWorth(view: PlayerView, me: SeatId, minion: string): number {
    const ref = view.referendum;
    const t = findMinion(view, minion);
    if (!ref || !t) return 0;
    if (t.seat === me) return -2;
    const cast = ref.cast?.[minion];
    // The calling vampire will vote for its own referendum.
    if (cast === undefined && minion === ref.callingMinion) {
      return this.referendumValue(ref, view, me) < 0 ? 1 : -1;
    }
    if (cast === undefined) return 1;
    return cast === this.referendumValue(ref, view, me) > 0 ? -1 : 3;
  }

  /** What it is worth to `me` that a vampire burns up to `points` blood: at
   *  most what it has, and half as much as the same pool.
   *  docs/anarchs-design.md §8.5 */
  private bloodBurnWorth(view: PlayerView, me: SeatId, minion: string, points: number): number {
    const t = findMinion(view, minion);
    return t ? -Math.min(points, t.m.blood) * this.poolWeight(view, me, t.seat) * 0.5 : 0;
  }

  /** What a point of pool moving onto `seat` is worth to `me`. */
  private poolWeight(view: PlayerView, me: SeatId, seat: SeatId): number {
    const w = this.w;
    switch (relationTo(view, me, seat)) {
      case "me":
        return w.votePoolMe;
      case "prey":
        return w.votePoolPrey;
      case "predator":
        return w.votePoolPredator;
      case "cross":
        return w.votePoolCross;
    }
  }

  /** What ousting `seat` is worth to `me`. */
  private oustWeight(view: PlayerView, me: SeatId, seat: SeatId): number {
    const w = this.w;
    switch (relationTo(view, me, seat)) {
      // Ousting yourself dominates everything, exactly as it does
      // everywhere else in this file.
      case "me":
        return w.selfOustGuard;
      case "prey":
        return w.voteOustsPrey;
      // Good — the pressure on us stops — but their predator takes the
      // victory point, not us.
      case "predator":
        return w.voteOustsPredator;
      case "cross":
        return w.voteOustsCross;
    }
  }

  private scoreBlock(
    o: Extract<LegalOption, { kind: "declareBlock" }>,
    view: PlayerView,
    me: SeatId,
    trace?: Trace,
  ): number {
    const w = this.w;
    const blocker = findMinion(view, o.minion)?.m;
    const act = view.action;
    if (!blocker || !act) return 0;

    // NEVER attempt a block that cannot succeed. p. 25 lets a failed
    // attempt be retried "as often as the blocking Methuselah wishes",
    // so an agent that attempts a hopeless block does not merely waste a
    // decision — it can loop forever, which is exactly what the first
    // batch run did (docs/ai-v1-design.md §3). The termination is a
    // judgement, and this is the judgement.
    //
    // Read off the OPTION, which the engine now fills in: it computed
    // this to build the option in the first place, so asking it is both
    // cheaper and safer than re-deriving from the view
    // (docs/richer-options-design.md §1).
    //
    // One that this minion can pay to win (Matteus) can succeed, when it
    // keeps some blood (p. 21), and it ends the loop too: each attempt
    // burns blood, or the price is out of reach the next time.
    const price = o.wouldSucceed ? 0 : (o.interceptPrice ?? Infinity);
    if (price > 0 && blocker.blood - o.toll <= price) return -Infinity;
    // The toll is paid to ATTEMPT, not to succeed — so it is a real cost
    // even on a block that works.
    const toll = o.toll + price;

    // What is the action worth stopping? A bleed at us is pool; anything
    // else is worth less.
    // The LIVE value, which the view now reports. This read the acting
    // minion's PRINTED `bleedAmount` — the same wrong number the bleed
    // option itself used to carry, surviving one decision along, and in
    // the place it matters most: 236 of 269 block decisions in real games
    // are against a bleed. Falling back to the printed field keeps old
    // fixtures working rather than assuming 1.
    const bleedAtMe =
      act.kind === "bleed" && act.target === me
        ? (act.bleed ?? findMinion(view, act.acting)?.m.bleedAmount ?? 1)
        : 0;
    // What is this action worth stopping? A bleed is pool off our own
    // total; everything else is worth what it would have DONE, which
    // varies enormously — see the weights.
    const worthStopping = (): number => {
      if (bleedAtMe > 0) return w.blockBleed + bleedAtMe * w.blockPerBleedPoint;
      switch (act.kind) {
        case "diablerize":
          return w.blockDiablerize;
        case "hunt":
          return w.blockHunt;
        case "rescue":
        case "leaveTorpor":
          return w.blockRescue;
        case "cardEffect":
          // WHAT THE CARD IS, which the projection now says. Only one
          // distinction is drawn, and only one is safe to draw without a
          // table of card names: a political action's success calls a
          // referendum, and stopping the action is the cheapest way there
          // is to stop the referendum.
          // When the next one passes automatically (Charming Lobby), the
          // block is the only way.
          return act.political ? w.blockPolitical + (view.nextReferendumAutoPasses ? NEXT_PASSES : 0) : w.blockCardEffect;
        // A bleed aimed at somebody else. Stopping it protects a player
        // we are not trying to protect, and costs us the blocker. An
        // equip from another minion moves gear the table already sees.
        // A vampire becoming Anarch takes nothing from anybody.
        case "bleed":
        case "equip":
        case "becomeAnarch":
          return w.blockOther;
      }
    };
    let score = worthStopping() - toll;
    // Everything past what the action is worth stopping, for `explain`.
    const stopping = score;

    // WHOSE action it is. At 0 by default — live, unvalidated, and one
    // flag away (see the weight). The actor is the same for every blocker
    // in this decision, so by the §8 law it cannot choose BETWEEN
    // blockers; what it can move is whether to block at all, which is a
    // real fork against `pass`.
    if (w.blockActorRelation !== 0) {
      const byRelation: Record<string, number> = {
        predator: 1,
        prey: 0.4,
        cross: -0.8,
        me: 0,
      };
      score += w.blockActorRelation * (byRelation[relationTo(view, me, act.actingSeat)] ?? 0);
    }

    // A bleed that would oust us must be stopped almost regardless of
    // what the combat costs.
    // So must one that ousts us together with the bleeds still to come this
    // turn (docs/ai-keep-blocker-design.md §2, place 3).
    const myPool = seatOf(view, me)?.pool ?? 0;
    const cliff = bleedAtMe >= myPool || (bleedAtMe > 0 && stopsOustingBleeds(view, o.minion)) ? 50 : 0;
    score += cliff;
    // Below that cliff there is NO gradient, and that was measured rather
    // than overlooked: a term scaling with "this bleed as a fraction of
    // the pool I have left" flips 0 of 7361 decisions even at 5x
    // strength, because it is identical for every blocker in the
    // decision and blocking already beats passing whenever it is legal
    // (docs/richer-options-design.md §8).

    // Blocking with someone who will be flattened is usually a mistake —
    // unless the bleed is lethal, which the bonus above outweighs.
    const actor = findMinion(view, act.acting)?.m;
    if (actor && power(actor) > power(blocker) + blocker.blood) score += w.blockOutmatched;
    // A nearly-empty blocker cannot pay tolls or mend damage (p. 31).
    if (blocker.kind === "vampire" && blocker.blood <= 1) score += w.blockOutmatched / 2;
    if (trace) {
      // `last` is about this bleed alone, because the sentence is.
      const last = bleedAtMe > 0 && bleedAtMe >= myPool;
      const why: Factor =
        bleedAtMe > 0
          ? { kind: "stopBleed", amount: bleedAtMe, last }
          : act.kind === "diablerize"
            ? { kind: "stopDiablerie" }
            : act.kind === "cardEffect" && act.political
              ? { kind: "stopReferendum" }
              : { kind: "other" };
      trace(why, worthStopping() + cliff);
      trace({ kind: "other" }, -toll);
      trace({ kind: "other" }, score - stopping - cliff);
    }
    return score;
  }

  /**
   * How this seat's fight stands: would its hand strike end it, and would
   * theirs?
   *
   * WHO WE ARE FIGHTING, which the view now says. The policy used to
   * score strikes on kind alone and approximate "are we losing" from our
   * own weakest ready minion — a guess about the wrong minion, since the
   * one in the fight may be neither the weakest nor even in danger.
   *
   * `spend` is blood this minion would burn first.
   */
  private fight(
    view: PlayerView,
    me: SeatId,
    spend = 0,
  ): { mine: MinionState | null; foe: MinionState | null; lethal: boolean; losing: boolean } {
    const c = view.combat;
    const mine =
      (c?.side ? findMinion(view, c.side === "acting" ? c.acting : c.opposing)?.m : null) ?? null;
    const foe = (c?.opponent ? findMinion(view, c.opponent)?.m : null) ?? null;
    return {
      mine,
      foe,
      lethal: foe !== null && fells(power(mine ?? foe), foe),
      // Losing is about THIS combat: their strength against our blood.
      losing: mine && foe ? fells(power(foe), mine, mine.blood - spend) : this.fragile(view, me),
    };
  }

  private scoreStrike(
    o: Extract<LegalOption, { kind: "chooseStrike" }>,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const c = view.combat;
    const { lethal, losing } = this.fight(view, me);

    // "A hand strike does not reach at long range" (p. 29) — the engine
    // resolves it to nothing. Only the BARE hand strike is affected: a
    // weapon's strike arrives as a `useAbility` option, never as a
    // `chooseStrike`, so this cannot silently disarm a gun.
    const unreachable = c?.range === "long";

    switch (o.strike) {
      case "hand":
        // Before the `lethal` bonus, not after: a strike that cannot land
        // cannot be the killing blow, and awarding it there made a futile
        // hand strike the best-scoring option on the list.
        return unreachable ? w.strikeUnreachable : w.strikeDamage + (lethal ? w.strikeLethal : 0);
      case "dodge":
        // Dodging is right when the minion in the fight is the one at
        // risk — and pointless when our own strike would end it first.
        return losing && !lethal ? w.dodgeWhenLosing : 0;
      case "combatEnds":
        return losing && !lethal ? w.dodgeWhenLosing + 1 : 1;
      case "burnEquipment":
        return w.strikeDamage + 1;
      case "stealBlood":
        return w.strikeDamage + 1;
      case "ranged":
        // Offered only at long range (Improvised Tactics), so it's worth what
        // a gun is there. docs/anarchs-design.md §8.6
        return w.strikeRangedAtLong;
      case "card":
        // Chosen when the card was played for its maneuver, and the only
        // strike there is. docs/lasombra-design.md §8.5
        return w.strikeDamage;
    }
    return 0;
  }

  /** How much blood is worth moving from one of my vampires to another: half
   *  the difference, for one that is about to have to hunt (p. 21) and from
   *  one with at least 3 more. Otherwise 0. */
  private bloodToMove(view: PlayerView, from: string, to: string): number {
    const giver = findMinion(view, from)?.m;
    const taker = findMinion(view, to)?.m;
    if (!giver || !taker || taker.blood > 1 || giver.blood - taker.blood < 3) return 0;
    return Math.min(Math.floor((giver.blood - taker.blood) / 2), taker.capacity - taker.blood);
  }

  /** Would a card do more on `to`? A locked vampire neither acts nor blocks
   *  with what it carries, and an unlocked one can. */
  private gearIdle(view: PlayerView, from: string, to: string): boolean {
    return findMinion(view, from)?.m.locked === true && findMinion(view, to)?.m.locked === false;
  }

  /**
   * A vampire's own ranged strike, which may cost blood (Laika's 2R). At
   * long range it's worth what a gun is, because hands don't reach. Up close
   * it has to do more than the hand strike, by more than its blood is worth.
   * Never with the last blood: a vampire on 0 must hunt (p. 21). A strike
   * that steals (Leopold) is worth nothing against an empty minion, and
   * otherwise what a granted steal is.
   * docs/tzimisce-design.md §8.5, docs/lasombra-design.md §8.6
   */
  private scoreOwnStrike(params: Record<string, string>, view: PlayerView, me: SeatId): number {
    const w = this.w;
    const { mine, foe } = this.fight(view, me);
    const blood = Number(params["blood"] ?? "0");
    if (!mine || (blood > 0 && mine.blood <= blood)) return w.selfOustGuard;
    // Torpor or the ash heap, whatever they have left (Rabbat): as good as a
    // strike that finishes them. docs/red-list-design.md §8
    if (params["torporOrBurn"] !== undefined) return w.strikeDamage + 1 + w.strikeLethal;
    const steals = params["steal"] !== undefined;
    if (steals && foe?.blood === 0) return 0;
    if (view.combat?.range === "long") return w.strikeRangedAtLong;
    const damage = Number(params["steal"] ?? params["damage"]);
    if (steals) return w.strikeDamage + 1 + (foe?.kind === "ally" && damage >= foe.blood ? w.strikeLethal : 0);
    const lethal = foe !== null && fells(damage, foe);
    return w.strikeDamage + (lethal ? w.strikeLethal : 0) + (damage - power(mine)) - blood * 0.5;
  }

  /**
   * Juggler's "strike: dodge and gain an additional strike", at long range
   * and for blood. It pays only against a minion whose gun reaches there: it
   * dodges the shot, and with a gun of his own he still fires after it. Never
   * with the last blood: a vampire on 0 must hunt (p. 21).
   * docs/red-list-design.md §8
   */
  private scoreDodgeAgain(params: Record<string, string>, view: PlayerView, me: SeatId): number {
    const w = this.w;
    const { mine, foe } = this.fight(view, me);
    const blood = Number(params["blood"] ?? "0");
    const shoots = (m: MinionState | null): boolean => m?.attached.some((p) => p.tags.includes("gun")) === true;
    if (!mine || mine.blood <= blood || !shoots(foe)) return w.selfOustGuard;
    return (shoots(mine) ? w.strikeRangedAtLong + 1 : w.strikeDamage) - blood * 0.5;
  }

  /**
   * Is it worth making this minion's hand strikes aggravated now, for this
   * much blood? Not when a hand strike can't reach (p. 29) or the other
   * strike stops it, not against an ally, whose life an aggravated point
   * burns like any other, and not with the last blood (p. 21).
   * docs/tzimisce-design.md §8.5
   */
  private aggravationPays(view: PlayerView, me: SeatId, spend: number): boolean {
    const { mine, foe } = this.fight(view, me);
    if (view.combat?.range === "long" || view.combat?.myStrikeStopped) return false;
    return foe?.kind === "vampire" && mine !== null && (spend === 0 || mine.blood > spend);
  }

  /**
   * Would cards burned from this hand, for `each` strength apiece, let my
   * minion finish the one it's fighting? Not when `gained` already does, not
   * at long range, where hands don't reach (p. 29), and not when the whole
   * hand falls short. The cards come back after combat, so a hand spent on
   * sending a vampire to torpor is well spent. docs/laibon-design.md §2, K5
   */
  private fuelPays(view: PlayerView, me: SeatId, each: number, gained: number, holdBack = 0): boolean {
    const { mine, foe } = this.fight(view, me);
    if (!mine || !foe || each <= 0) return false;
    if (view.combat?.range === "long" || view.combat?.myStrikeStopped) return false;
    const now = power(mine) + gained;
    if (fells(now, foe)) return false;
    const hand = seatOf(view, me)?.hand;
    const cards = (Array.isArray(hand) ? hand.length : 0) - holdBack;
    // Four at most, with what `gained` has used already.
    const left = Math.min(4 - gained / each, cards);
    return left > 0 && fells(now + left * each, foe);
  }

  /** Does my minion carry a weapon that goes off in its hands when the other
   *  one damages it at long range (Improvised Flamethrower), and can that one
   *  strike there, with a gun or anything else (Kerrie)? The engine says so
   *  on the option. docs/laibon-design.md §2, K5 */
  private shotWouldBackfire(mine: MinionState | null | undefined, foeReaches: boolean | undefined): boolean {
    return foeReaches === true && mine?.attached.some((p) => p.statics.backfiresAtLongRange !== undefined) === true;
  }

  /** Are our minions in poor shape? Used to prefer defensive strikes. */
  private fragile(view: PlayerView, me: SeatId): boolean {
    const mine = seatOf(view, me)?.minions ?? [];
    const ready = mine.filter((m) => !m.inTorpor);
    if (ready.length === 0) return true;
    return ready.some((m) => m.blood <= 1);
  }

  private scorePress(
    o: Extract<LegalOption, { kind: "usePress" }>,
    view: PlayerView,
    me: SeatId,
  ): number {
    return o.toContinue ? this.moreCombat(view, me) : 0;
  }

  /** What another round, or another combat, with the same minion is worth.
   *  `spend` is the blood it costs first. */
  private moreCombat(view: PlayerView, me: SeatId, spend = 0): number {
    const w = this.w;
    // Pressing keeps a combat going, so it is worth it exactly when we
    // are winning THIS one — measured against the minion we are actually
    // fighting rather than against our own weakest vampire elsewhere.
    // Close to finishing them, and not close to being finished, comes first.
    const { mine, foe, lethal, losing } = this.fight(view, me, spend);
    if (mine && foe && lethal) return w.pressToFinish + 3;
    return losing ? w.pressWhenLosing : w.pressToFinish;
  }

  /**
   * "Cost: X pool" (Secret Horde, Bounty) offers one option per X, and the
   * options otherwise tie, so offered order would always pick X = 0. The
   * pool floor is already priced through `o.cost`, which carries X; this
   * only breaks the tie toward the largest X left standing. A store put ON
   * a minion (Bounty) pays whoever brings that minion down, so it goes on
   * a rival's vampire, never mine, and never past X = 2.
   * docs/x-cost-investments-design.md §4
   */
  private xPoolTieBreak(o: LegalOption, view: PlayerView, me: SeatId): number {
    if (o.kind !== "playCard") return 0;
    const raw = o.params["xPool"];
    if (raw === undefined) return 0;
    const x = Number(raw);
    const target = o.params["target"];
    if (target !== undefined) {
      const t = findMinion(view, target);
      if (!t || t.seat === me || x > 2) return -1000;
    }
    return x * 0.01;
  }

  private scorePlay(
    o: Extract<LegalOption, { kind: "playCard" }>,
    dp: DecisionPoint,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    // The AI does not read card TEXT — that would be a second, drifting
    // model of what cards do. It reads what the engine now reports on the
    // option: the LIVE cost, already including every modifier in force
    // (docs/richer-options-design.md §2).
    const pool = seatOf(view, me)?.pool ?? 0;
    // `more` is the card that the action equips or employs (Jack of Both
    // Sides), or a rescue's tax: paid as the action resolves. `surcharge` is
    // a directed action's extra blood (Talons of the Dead).
    const cost = {
      blood: (o.cost?.blood ?? 0) + (o.more?.blood ?? 0) + (o.surcharge ?? 0),
      pool: (o.cost?.pool ?? 0) + (o.more?.pool ?? 0),
    };

    // Pool is life. Never spend down to a position an ordinary bleed
    // would oust you from, whatever the card promises.
    //
    // NET of what the play pays back: the cliff used to read the gross
    // cost, so a seat on 4 pool refused the blood-to-pool master that
    // would have put it back on 7 — it refused the cure because it had
    // the disease (docs/ai-pool-preservation-design.md §3).
    const netPool = cost.pool - poolGainOf(o.effects);
    if (netPool > 0 && pool - netPool <= w.poolFloor) return w.selfOustGuard;
    if (o.calls) return this.scoreCallThrough(o, o.calls, cost.blood, dp, view, me);

    // A blood cost is real but recoverable — a vampire can hunt. Charge
    // it lightly, and refuse a play that would empty the payer, since a
    // vampire at 0 blood must hunt and can do nothing else (p. 21).
    const payer = o.minion === null ? null : findMinion(view, o.minion)?.m;

    // A BLEED THAT WOUNDS ITS OWN VAMPIRE (Force of Will): a point of
    // aggravated damage is torpor, and each one after it burns a blood or the
    // vampire (p. 32). Worth that when it takes the prey's last pool, which
    // is worth burning the vampire too, or when the bleed is big and the
    // vampire survives it. Never for a small bleed.
    // docs/anarchs-design.md §8.7
    let wound = 0;
    const hurt = (o.effects ?? []).find((e) => e.tag === "hurtsActor");
    if (hurt) {
      const target = preyOf(view, me);
      if (!payer || target === null) return w.selfOustGuard;
      const bonus = (o.effects ?? []).find((e) => e.tag === "bleed")?.amount ?? 0;
      const amount =
        payer.bleedAmount + payer.attached.reduce((n, p) => n + (p.statics.bleed ?? 0), 0) + bonus;
      if (amount >= (seatOf(view, target)?.pool ?? Infinity)) return w.bleedPrey + amount * w.bleedPerPoint + 25;
      const survives = payer.blood - cost.blood >= (hurt.amount ?? 1) - 1;
      if (amount < BLEED_WORTH_TORPOR || !survives) return w.selfOustGuard;
      wound = w.rescue;
    }
    if (payer && cost.blood > 0 && payer.blood - cost.blood <= 0) return w.selfOustGuard;

    // HARDER HANDS FOR AN ACTION THAT WON'T FIGHT (Uncontrollable Rage). It's
    // played before anyone can block, so only a rush is sure to use it.
    // docs/anarchs-design.md §8.7
    if ((o.effects ?? []).some((e) => e.tag === "handsThisAction") && !view.action?.entersCombat) {
      return w.selfOustGuard;
    }

    // ENDING MY OWN ACTION TO AVOID A BLOCK (The Kiss of Ra) throws the
    // action away, so never for a block that fails anyway. Sending the
    // blocker to torpor is worth more, the bigger the blocker.
    // docs/anarchs-design.md §8.7
    let avoided = 0;
    if ((o.effects ?? []).some((e) => e.tag === "cancelsAction")) {
      const attempt = view.action?.attempt;
      const blocker = attempt?.wouldSucceed ? findMinion(view, attempt.blocker)?.m : null;
      if (!blocker) return w.selfOustGuard;
      // The basic version is for a fight that this vampire would lose.
      const beaten = !!payer && fells(power(blocker), payer);
      avoided = o.mode === "superior" ? 1 + blocker.capacity * 0.3 : beaten ? 1 : 0;
    }

    // A STRIKE CARD PLAYED FOR ITS MANEUVER (Shadow Strike, Slam) is
    // `scoreManeuver`'s question, about the strike it commits to. The new
    // range is the one that strike is made at, so it's worth a card only
    // when it opens for a strike that reaches, or closes for one that
    // doesn't. docs/lasombra-design.md §8.5
    if (o.strikeManeuver) {
      const long = view.combat?.range === "long";
      if (long === o.strikeManeuver.reaches) return w.pass - 1;
      return (long ? w.maneuverToClose : w.maneuverToOpen) - cost.blood * 0.5;
    }

    // NEVER KEEP YOUR OWN PREY IN THE GAME. In the oust window a play saves
    // the Methuselah it names (Life Boon), and when that is our prey it
    // throws away our own victory point and 6 pool. The price is a pool
    // gift the option does not carry as a cost, so a seat near its floor
    // keeps it too. docs/victory-points-design.md §7
    if (dp.window === "oust") {
      const saved = o.params["seat"];
      if (saved === undefined || saved === preyOf(view, me)) return w.selfOustGuard;
      // Saving YOURSELF costs nothing (Extremis Boon asks the table to pay),
      // and a seat on no pool is always under its floor — so the floor
      // prices a gift to someone else, never a rescue of me.
      // docs/boons-design.md §7
      if (saved !== me && pool - 1 <= w.poolFloor) return w.selfOustGuard;
    }

    // AN AUCTION. Selling one of my own cards (Malkavian Time Auction) is a
    // price this policy cannot set, so it never calls one. An auction for
    // control is called only on a rival's vampire worth bidding for, with
    // pool left after the card to open the bidding. docs/auctions-design.md §6
    const auction = o.params["auction"];
    if (auction === "sale") return w.selfOustGuard;
    if (auction === "control") {
      const target = findMinion(view, o.params["target"] ?? "");
      if (!target || target.seat === me) return w.selfOustGuard;
      if (Math.ceil(target.m.capacity / 2) < 2) return w.selfOustGuard;
      if (pool - cost.pool - 1 <= w.poolFloor) return w.selfOustGuard;
    }

    // DRAMATIC UPHEAVAL only when some seat's place would give this seat a
    // weaker prey. docs/malkavian-design.md §15.6
    if ((o.effects ?? []).some((e) => e.tag === "seatSwap") && bestSeatSwapGain(view, me) <= 0) {
      return w.selfOustGuard;
    }

    // A WAGER (Malkavian Game): on the richest Methuselah only, and only
    // while this seat's pool is above the stake, so losing the game can
    // never oust it. docs/malkavian-design.md §15.6
    const wager = o.params["wager"];
    if (wager !== undefined) {
      const against = o.params["seat"];
      if (!against || pool <= Number(wager)) return w.selfOustGuard;
      const richest = Math.max(
        ...view.seats.filter((s) => !s.ousted && s.id !== me).map((s) => s.pool),
      );
      if ((seatOf(view, against)?.pool ?? 0) < richest) return w.selfOustGuard;
    }

    // NEVER UNDO YOUR OWN BLOCK. "The action resolves as if unblocked
    // instead" (Lesser Boon) lets through the very action this seat chose
    // to stop, for a promise this policy cannot price.
    if (o.params["unblock"] !== undefined) return w.selfOustGuard;

    // NEVER UNDO YOUR OWN COMBAT END. A new round or a rematch (Telepathic
    // Tracking, Hunting the Quarry, Psyche!) loses what the ending strike
    // does after combat, such as Torrent's "continue the action as if
    // unblocked" [RTR 20020501]. After a rival's strike, that is the point
    // of the card. docs/hand-play-design.md §14.17.19
    if (view.combat?.endedByMyStrike && (o.effects ?? []).some((e) => e.tag === "restartCombat")) {
      return w.selfOustGuard;
    }

    // PAYING SOMEBODY ELSE'S BLEED (Major Boon) is a pool spend the option
    // does not carry as a cost. Only to stop an oust — the bleed takes the
    // target's last pool — never for my prey, whose oust is my point, and
    // never down to the floor.
    const pays = o.params["pays"];
    if (pays !== undefined) {
      const saved = o.params["seat"];
      const amount = Number(pays);
      const savedPool = saved ? (seatOf(view, saved)?.pool ?? 0) : 0;
      if (!saved || saved === preyOf(view, me)) return w.selfOustGuard;
      if (amount < savedPool || pool - amount <= w.poolFloor) return w.selfOustGuard;
    }

    // KEEPING A VAMPIRE OUT OF TORPOR (Minor Boon) is a gift unless the
    // vampire is my predator's: then the card's own clause, "this vampire
    // cannot bleed you", turns it against them.
    if (dp.window === "torpor") {
      const kept = o.params["target"] ? findMinion(view, o.params["target"]) : null;
      if (!kept || kept.seat !== predatorOf(view, me)) return w.selfOustGuard;
    }

    // FLEEING AN AGGRAVATED STRIKE (Rötschreck) costs the vampire its next
    // unlock and a trip to torpor, so it is worth it only on my own vampire
    // and only when the strike would otherwise BURN it: the first point
    // wounds, every point after it costs a blood (p. 32).
    // docs/commons-design.md §4.1
    const aggravated = o.params["aggravated"];
    if (aggravated !== undefined) {
      const t = findMinion(view, o.params["target"] ?? "");
      if (!t || t.seat !== me || Number(aggravated) - 1 <= t.m.blood) return w.selfOustGuard;
    }

    // NO EQUIPMENT, NO PRESS TO END, AND ANOTHER ROUND (Frenzy): only on the
    // minion that mine is fighting, and only in a fight I want to go on. It
    // spends the next master phase action too (p. 9), so there has to be
    // something to gain: a weapon to take away, or a minion that one round of
    // hand strikes leaves standing and two don't.
    // docs/anarchs-design.md §8.6
    const frenzied = o.params["frenzied"];
    if (frenzied !== undefined) {
      const { mine, foe } = this.fight(view, me);
      if (!mine || foe?.id !== frenzied || this.moreCombat(view, me) <= 0) return w.selfOustGuard;
      const armed = foe.attached.some((p) => p.tags.includes("equipment"));
      const inTwo = !fells(power(mine), foe) && fells(power(mine) * 2, foe);
      if (!armed && !inTwo) return w.selfOustGuard;
    }

    // AGGRAVATED HANDS THAT WON'T LAND (Claws of the Dead, Chiropteran
    // Marauder) are a wasted card. docs/tzimisce-design.md §8.5
    const hands = (o.effects ?? []).find((e) => e.tag === "aggravatedHands");
    if (hands && !this.aggravationPays(view, me, cost.blood + (hands.amount ?? 0))) {
      return w.selfOustGuard;
    }

    // STRENGTH FOR CARDS FROM MY HAND (The Death of My Conscience): only when
    // it finishes the other minion this round, and never for the last blood
    // (p. 21) or from a minion that their strike would send down once it has
    // paid. docs/laibon-design.md §2, K5
    let finishes = 0;
    const fuel = (o.effects ?? []).find((e) => e.tag === "strengthForCards");
    if (fuel) {
      const { mine, losing } = this.fight(view, me, cost.blood);
      if (!mine || mine.blood <= cost.blood || losing) return w.selfOustGuard;
      if (!this.fuelPays(view, me, fuel.amount ?? 0, 0, 1)) return w.selfOustGuard;
      // The superior does it with fewer cards.
      finishes = w.strikeLethal + (fuel.amount ?? 0) * 0.5;
    }

    // DEALING BACK WHAT THEIR STRIKES INFLICT (Blood of Acid) is worth what
    // those strikes do: nothing against a minion that hits for 1, which costs
    // more than it returns. Its superior only wounds a vampire more.
    // docs/tzimisce-design.md §8.10
    let returned = 0;
    if ((o.effects ?? []).some((e) => e.tag === "returnedDamage")) {
      const { foe } = this.fight(view, me);
      if (!foe || power(foe) < 2) return w.selfOustGuard;
      returned = power(foe) + (o.mode === "superior" && foe.kind === "vampire" ? 0.5 : 0);
    }

    // A STRIKE TAKEN BACK (Primal Instincts superior) pays only when the hand
    // holds a better answer to theirs, and this policy doesn't plan two plays
    // ahead. It chose the best strike it had, so it keeps it.
    if ((o.effects ?? []).some((e) => e.tag === "strikeAgain")) return w.selfOustGuard;

    // A STRIKE THAT DOES NOTHING BUT END THE COMBAT AFTER IT (Autonomic
    // Mastery superior) takes this round's strike and refuses the next. It's
    // for a minion who stands after one of theirs and wouldn't after two;
    // anyone else would rather strike. docs/lasombra-design.md §8.7
    if ((o.effects ?? []).some((e) => e.tag === "endsCombatAfter")) {
      const { mine, foe, lethal } = this.fight(view, me);
      if (!mine || !foe || lethal) return 0;
      const theirs = power(foe);
      return !fells(theirs, mine) && fells(theirs * 2, mine) ? w.dodgeWhenLosing : 0;
    }

    // SAVING MY OWN VAMPIRE FROM BEING BURNED (Reform Body): the window opens
    // only for its controller, and the superior gives the same and 2 blood.
    if (dp.window === "burning") return w.playCard + w.strikeLethal + (o.mode === "superior" ? 1 : 0);

    // Bloodlust at an X that would have to help a rival's minion too.
    if (o.helpsRival) return w.selfOustGuard;

    // An Abbot on Mata Hari, who can play it as a Sabbat vampire but isn't
    // one while it's in play, or a title that would only cost her her own.
    if (o.idle) return w.selfOustGuard;

    // VOTES FOR BLOOD (Awe), whose X is part of the cost.
    if (o.votesGained !== undefined) {
      return this.scoreBoughtVotes(o.votesGained, cost.blood, payer?.blood ?? 0, dp, view, me);
    }

    // "FORCE X VAMPIRES TO ABSTAIN" (Kindred Coercion), for X blood: one X
    // for each rival vampire that voted the way this seat doesn't want, and
    // never the last blood. The superior costs the same and can turn the
    // votes too. docs/vote-changing-design.md §2
    const x = Number(o.params["xBlood"] ?? "0");
    let silenced = 0;
    if (view.referendum && x > 0 && payer) {
      const against = view.seats
        .flatMap((s) => s.minions)
        .filter((m) => m.capacity <= payer.capacity && this.silenceWorth(view, me, m.id) > 1);
      if (x > against.length || payer.blood - cost.blood - x <= 0) return w.selfOustGuard;
      silenced = x * 0.5 + (o.mode === "superior" ? 0.1 : 0);
    }
    // ONE NAMED VAMPIRE'S VOTES (Pulling Strings, Confusion of the Eye): not
    // my own vampire's, and not votes that go my way. Turning them (Kindred
    // Manipulation) is only for votes already cast against me, to my side.
    // docs/sabbat-clans-design.md §8
    const silences = view.referendum !== undefined && (o.effects ?? []).some((e) => e.tag === "silence");
    if (view.referendum && silences) {
      const worth = this.silenceWorth(view, me, o.params["target"] ?? "");
      const way = o.params["way"];
      const wanted = this.referendumValue(view.referendum, view, me) > 0;
      if (worth <= (way === undefined ? 0 : 1)) return w.selfOustGuard;
      if (way !== undefined && (way === "for") !== wanted) return w.selfOustGuard;
      silenced = worth * 0.5;
    }

    // NEVER CANCEL YOUR OWN CARD. Inside another card's as-played window a
    // "deny" play is a cancel of that card (p. 7), and Direct Intervention
    // or Hide the Mind will happily name one of this seat's own.
    // docs/out-of-turn-cancels-design.md §7
    if (
      dp.window === "card.asPlayed" &&
      view.pendingCard?.seat === me &&
      (o.effects ?? []).some((e) => e.tag === "deny")
    ) {
      return w.selfOustGuard;
    }

    // DO NOT GIVE CARDS AWAY. Several cards read "put this card on a
    // vampire" and enumerate EVERY seat's minions, because the card says
    // "a vampire" and the rules mean it — Vessel is the one that got
    // played on a prey's vampire in a real game (owner report), handing
    // them a blood engine for 1 pool.
    //
    // The test is what the play DOES, not which card it is: a permanent
    // landing on somebody else's minion is fine when it is hostile
    // (a corruption counter, a lock, a burn) and is a gift otherwise. So
    // an option that targets a minion this seat does not control has to
    // carry at least one effect that hurts, or it is not considered.
    //
    // A RUSH is the reverse: "enter combat with a minion" can name one of
    // this seat's own, and a bot never attacks itself.
    // docs/ai-action-prices-design.md §5
    const onTarget = o.params["target"];
    const rushes = (o.effects ?? []).some((e) => e.tag === "rush");
    let prize = 0;
    let fight = 0;
    if (onTarget) {
      const holder = findMinion(view, onTarget);
      if (rushes && holder?.seat === me) return w.selfOustGuard;
      if (rushes && holder && payer && w.rush > 0) {
        fight = this.rushPrice(view, me, payer, holder, cost.blood) - w.playCard;
      }
      if (holder && holder.seat !== me) {
        // A card that wins its bearer's votes (Political Struggle) goes on a
        // titled one. docs/lasombra-design.md §8.9
        const tags = (o.effects ?? []).map((e) => e.tag);
        if (tags.includes("deny") && tags.includes("votes") && effectiveTitle(holder.m) !== null) prize = 1;
        const hostile = (o.effects ?? []).some(
          (e) =>
            e.tag === "deny" ||
            e.tag === "damage" ||
            e.tag === "poolDrain" ||
            e.tag === "steal" ||
            e.tag === "silence" ||
            e.tag === "makesRedList" ||
            e.tag === "rush",
        );
        if (!hostile) return w.selfOustGuard;
      }
    }

    // A SECOND COMBAT AT ONCE, whose foe can't strike in the first round
    // (Fast Reaction, Hidden Lurker): worth most when one hand strike beats
    // the foe, and half that when two would. During my own action it also
    // locks a vampire that could still act, so without a kill in reach it
    // costs that vampire's bleed. docs/red-list-design.md §8
    const foe = o.fights === undefined ? null : findMinion(view, o.fights);
    if (foe && payer) {
      const hit = power(payer);
      const near = fells(hit, foe.m) ? 1 : fells(hit * 2, foe.m) ? 0.5 : 0;
      const reach = near * RUSH_SHARE[relationTo(view, me, foe.seat)];
      const stake = view.action?.actingSeat === me ? w.bleedPrey + payer.bleedAmount * w.bleedPerPoint : 0;
      fight += w.strikeLethal * reach - stake * (1 - reach);
    }

    // A RUSH THAT PAYS MORE AGAINST A RED LIST MINION (Big Game): the credit
    // and the unlock are worth about a card, by whose minion it is.
    // docs/red-list-design.md §8
    if (onTarget && (o.effects ?? []).some((e) => e.tag === "huntsRedList")) {
      const quarry = findMinion(view, onTarget);
      if (quarry && isRedList(quarry.m)) prize += RUSH_SHARE[relationTo(view, me, quarry.seat)];
    }

    // A CARD THAT DRAINS ITS BEARER (Society of Leopold): on a rival's vampire
    // with little blood, and never on my own. docs/red-list-design.md §8
    if ((o.effects ?? []).some((e) => e.tag === "drainsBearer")) {
      const worth = this.drainWorth(view, me, onTarget ?? "");
      if (worth <= 0) return w.selfOustGuard;
      prize += worth;
    }

    // TAKING STEALTH FROM A VAMPIRE (New in Town): never my own. It helps
    // whoever would block that vampire, so my predator's comes first, whose
    // bleeds are aimed at me, and the one that bleeds hardest.
    // docs/laibon-design.md §4
    if ((o.effects ?? []).some((e) => e.tag === "exposesBearer")) {
      const named = findMinion(view, onTarget ?? "");
      if (!named || named.seat === me) return w.selfOustGuard;
      const near = relationTo(view, me, named.seat);
      prize += (near === "predator" ? 0.5 : 0) + named.m.bleedAmount * 0.1 - (named.m.inTorpor ? 0.5 : 0);
    }

    // A BIGGER HUNT (The Guruhi Are the Land) is worth the blood that the
    // hunter has room for beyond the hunt's own point.
    // docs/laibon-design.md §4
    const bigger = (o.effects ?? []).find((e) => e.tag === "huntBonus");
    if (bigger) {
      const room = payer ? payer.capacity - payer.blood - 1 : 0;
      if (room <= 0) return w.selfOustGuard;
      prize += Math.min(room, bigger.amount ?? 1) * 0.5;
    }

    // MAKING A MINION RED LIST (Red List, and Trumped-Up Charges, whose
    // minion is chosen in the terms): never my own, and worth most on one
    // that a vampire of mine can beat. docs/red-list-design.md §8
    if ((o.effects ?? []).some((e) => e.tag === "makesRedList")) {
      const worth = onTarget
        ? this.outlawWorth(view, me, onTarget)
        : Math.max(
            0,
            ...view.seats
              .flatMap((s) => s.minions)
              .filter((m) => !m.inTorpor && !isRedList(m))
              .map((m) => this.outlawWorth(view, me, m.id)),
          );
      if (worth <= 0) return w.selfOustGuard;
      prize += worth;
    }

    // DAMAGE THAT NAMES ITS TARGET (Shadow Twin) can name this seat's own
    // minion or retainer: never that. It's worth most where 1 point takes
    // something off the table. docs/lasombra-design.md §8.10
    if (onTarget && (o.effects ?? []).some((e) => e.tag === "hurtsTarget")) {
      const named = findMinion(view, onTarget);
      const bearer = view.seats
        .flatMap((s) => s.minions)
        .find((m) => m.attached.some((p) => p.card.id === onTarget));
      const side = named?.seat ?? bearer?.controller;
      if (side === undefined || side === me) return w.selfOustGuard;
      const damage = (o.effects ?? []).find((e) => e.tag === "damage");
      // POISON (Vicissitude Poisoning) does nothing to a vampire without the
      // Discipline, and burns a small one first. docs/lasombra-design.md §8.11
      if (!damage) {
        if (named?.m.disciplines["vic"] === undefined) return w.selfOustGuard;
        prize += (6 - named.m.capacity) * 0.2;
      }
      const hurt = damage?.amount ?? (damage ? 1 : 0);
      const life = named
        ? named.m.inTorpor
          ? Infinity
          : named.m.kind === "ally"
            ? named.m.blood
            : named.m.blood + 1
        : (bearer?.attached.find((p) => p.card.id === onTarget)?.life ?? Infinity);
      if (life <= hurt) prize += 1;
      else if (named?.m.inTorpor) prize -= 0.5;
    }

    // LOCKING A MINION OR BURNING ITS HAVEN (Brick Laying): the prey's first,
    // because its unlocked minions block. A minion in torpor blocks nobody,
    // and a locked one only takes the damage. docs/sabbat-clans-design.md §8
    if (onTarget && (o.effects ?? []).some((e) => e.tag === "locksTarget")) {
      const named = findMinion(view, onTarget);
      const seat =
        named?.seat ??
        view.seats.flatMap((s) => s.minions).find((m) => m.attached.some((p) => p.card.id === onTarget))
          ?.controller;
      if (seat === undefined || seat === me) return w.selfOustGuard;
      const works = named === null || (!named.m.locked && !named.m.inTorpor);
      prize += RUSH_SHARE[relationTo(view, me, seat)] * (works ? 1 : 0.2);
    }

    // BURNING A VAMPIRE (Out of Control, Toy Chest Test, Vulnerability): never
    // my own, and worth about the pool its controller put into it, less for
    // one in torpor. A vampire across the table isn't worth the card.
    // docs/sabbat-clans-design.md §8
    if (onTarget && (o.effects ?? []).some((e) => e.tag === "burnsVampire")) {
      const burned = findMinion(view, onTarget);
      if (!burned || burned.seat === me) return w.selfOustGuard;
      const share = RUSH_SHARE[relationTo(view, me, burned.seat)];
      prize += (share * (2 + burned.m.capacity)) / (burned.m.inTorpor ? 2 : 1);
    }

    // TAKING TITLES (Inquisition): the rivals' that are worth choosing, and
    // nothing when the only bishops are my own or across the table. The picks
    // that follow are scored the same way, in `scoreChoice`.
    // docs/sabbat-clans-design.md §8
    if (o.mayStrip) {
      const { minions, damage } = o.mayStrip;
      const worth = minions.map((id) => this.stripWorth(view, me, id, damage)).filter((n) => n > STRIP_ENOUGH);
      if (worth.length === 0) return w.selfOustGuard;
      prize += worth.reduce((a, b) => a + b, 0);
    }

    // BURNING A LOCATION that may be this seat's own (Goblinism, Rampage):
    // only a rival's. docs/lasombra-design.md §8.10
    const permanent = o.params["permanent"];
    if (
      permanent !== undefined &&
      (o.effects ?? []).some((e) => e.tag === "deny") &&
      controlsCard(view, me, permanent)
    ) {
      return w.selfOustGuard;
    }

    // A MASTER THAT TAKES A LOCATION (Political Seizure) costs its holder 1
    // pool a turn while they fight for it: the prey's first.
    // docs/lasombra-design.md §8.11
    const prey = preyOf(view, me);
    if (
      permanent !== undefined &&
      prey !== null &&
      o.minion === null &&
      (o.effects ?? []).some((e) => e.tag === "steal") &&
      controlsCard(view, prey, permanent)
    ) {
      prize += 0.5;
    }

    // CLEARING THE WAY FOR ONE VAMPIRE (Blind Spot) is worth the bleed it
    // lets through, and nothing for a vampire that can't act this turn.
    // docs/lasombra-design.md §8.10
    if ((o.effects ?? []).some((e) => e.tag === "barsMinion")) {
      const freed = findMinion(view, onTarget ?? "");
      if (!freed || freed.seat !== me || freed.m.locked || freed.m.inTorpor) return w.selfOustGuard;
      prize += freed.m.bleedAmount * 0.5;
    }

    // UNLOCKING ITS OWN ACTOR AND ANOTHER (Patronage) comes before that
    // actor's bleed, which is still there afterward, so it's worth that bleed
    // and a little more. It's worth nothing for one in torpor, which can't
    // act or block. docs/sabbat-clans-design.md §8
    if (payer && (o.effects ?? []).some((e) => e.tag === "unlocksActor")) {
      const other = findMinion(view, onTarget ?? "")?.m;
      if (!other || other.inTorpor) return w.selfOustGuard;
      prize += w.bleedPrey + payer.bleedAmount * w.bleedPerPoint + 0.5;
    }

    // THE GRADIENT, above the cliff. A point of pool is dearer the less
    // of it there is, so a seat under the threshold stops preferring the
    // expensive card in hand and — when the price outweighs what the card
    // does — stops playing it at all, because `pass` is still 0.5.
    //
    // Charged on the GROSS cost, at a multiplier that is 1 unless the
    // seat is under the threshold — so at a comfortable pool this is
    // arithmetically the line it replaced, and every measurement behind
    // `poolCost` and `effectValue` still describes the policy. A play
    // that pays for itself keeps the ordinary price: the bite is a brake
    // on SPENDING pool, and a card that returns more than it takes is not
    // spending it.
    const bite = netPool > 0 ? this.poolBite(view, me) : 1;
    let score = w.playCard + cost.pool * w.poolCost * bite - cost.blood * 0.5 + silenced + returned + finishes;
    // What the card actually does. Before this, everything a card did was
    // invisible here and only its price was not — so the policy reliably
    // preferred the cheapest card in hand, which is the opposite of how
    // the game is played.
    //
    // AN ACTION CARD THAT BLEEDS is the plain bleed it replaces, and then
    // some. Priced for its bonus alone, it lost to that plain bleed every
    // time. Force of Will has its own rule, in `wound`, and a bleed aimed
    // at some other seat is not the prey's.
    // docs/ai-action-prices-design.md §3
    const aimed = o.params["seat"] ?? prey;
    let effects = o.effects;
    if (o.bleed !== undefined && !hurt && prey !== null && aimed === prey) {
      score += this.bleedPrice(view, prey, o.bleed);
      effects = effects?.filter((e) => e.tag !== "bleed");
    }
    // A POLITICAL ACTION is worth its referendum, when that beats what the
    // effect tags say. A tag has no amount, so 4 pool read as 1.
    // docs/ai-action-prices-design.md §4
    let worth = this.effectValue(effects);
    if (o.referendum) {
      // Never call one that costs this seat its last pool whatever it chooses.
      const fatal = (c: Record<SeatId, number>): boolean => (c[me] ?? 0) < 0 && pool + c[me]! <= 0;
      if (o.referendum.choices.every(fatal)) return w.selfOustGuard;
      worth = Math.max(worth, this.callPrice(o.referendum, view, me));
    }
    score += worth + prize + fight + avoided - wound;
    // A STRIKE THAT IS ALSO A DODGE (Stutter-Step superior) is worth what
    // its hand strike is, and the dodge on top when this minion is losing.
    // Unlike a plain dodge, that holds when the strike is lethal too:
    // strikes resolve together, so the one that ends them doesn't stop
    // theirs. docs/brujah-camarilla-design.md §14.3
    if ((o.effects ?? []).some((e) => e.tag === "strikeAndDodge")) {
      const { lethal, losing } = this.fight(view, me);
      score += w.strikeDamage + (lethal ? w.strikeLethal : 0) + (losing ? w.dodgeWhenLosing : 0);
    }
    // Prefer using cards during our own actions over speculative ones.
    if (windowIsOurAction(dp.window)) score += 1;
    return score;
  }

  /**
   * CALLING ANOTHER CARD'S REFERENDUM (Charming Lobby) is worth what calling
   * it directly is, less the second card. What the calling card adds can beat
   * that: its votes, which count toward passing, and the automatic pass, only
   * when another vampire of this seat's can call the next referendum this
   * turn. Otherwise the pass may be a rival's. docs/laibon-design.md §4
   */
  private scoreCallThrough(
    o: Extract<LegalOption, { kind: "playCard" }>,
    calls: NonNullable<Extract<LegalOption, { kind: "playCard" }>["calls"]>,
    blood: number,
    dp: DecisionPoint,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    const payer = o.minion === null ? null : findMinion(view, o.minion)?.m;
    if (payer && blood > 0 && payer.blood - blood <= 0) return w.selfOustGuard;
    const { play, votes = 0 } = calls;
    const ref = play.kind === "playCard" ? play.referendum : undefined;
    const direct = this.score(
      play.kind === "playCard" && ref
        ? { ...play, referendum: { ...ref, votes: { ...ref.votes, [me]: (ref.votes[me] ?? 0) + votes } } }
        : play,
      dp,
      view,
    );
    if (direct <= w.pass) return direct;
    // Another card for another vampire: this one is locked, and so is its card.
    const follows = dp.options.some(
      (x) =>
        x.kind === "playCard" &&
        x.minion !== o.minion &&
        (x.referendum !== undefined || x.calls !== undefined) &&
        x.card !== o.card &&
        (play.kind !== "playCard" || (x.card !== play.card && !(x.calls?.play.kind === "playCard" && x.calls.play.card === play.card))),
    );
    // The chosen card's own cost is in `direct`.
    return direct - (o.cost?.blood ?? 0) * 0.5 - SECOND_CARD + votes * 0.25 + (calls.nextPasses && follows ? NEXT_PASSES : 0);
  }

  /** What a bleed is worth, by the built-in action or by a card. A bleed the
   *  target can absorb forever is still progress; a bleed that can OUST them
   *  is the whole game. */
  private bleedPrice(view: PlayerView, target: SeatId | null, amount: number): number {
    const seat = target ? seatOf(view, target) : null;
    const lethal = seat && amount >= seat.pool ? 25 : 0;
    return this.w.bleedPrey + amount * this.w.bleedPerPoint + lethal;
  }

  /**
   * What entering combat with a rival's minion is worth: most against the
   * prey, and more when one hand strike would send the target to torpor (or
   * burn it, for an ally). It loses worth when the target's hand strike would
   * do that to the attacker, once the attacker has paid `spend` blood for the
   * card. It reads strength and blood, not the combat cards in hand.
   * docs/ai-action-prices-design.md §5
   */
  private rushPrice(
    view: PlayerView,
    me: SeatId,
    attacker: MinionState,
    target: { m: MinionState; seat: SeatId },
    spend: number,
  ): number {
    const w = this.w;
    const wins = fells(power(attacker), target.m);
    const falls = fells(power(target.m), attacker, attacker.blood - spend);
    const share = RUSH_SHARE[relationTo(view, me, target.seat)];
    return (w.rush + (wins ? w.strikeLethal : 0)) * share - (falls ? RUSH_INTO_TORPOR : 0);
  }

  /** What it's worth that this vampire burns 1 blood each turn or is burned
   *  (Society of Leopold): more for a big vampire that has little blood, by
   *  whose it is, and less than nothing on my own. docs/red-list-design.md §8 */
  private drainWorth(view: PlayerView, me: SeatId, id: string): number {
    const t = findMinion(view, id);
    if (!t) return 0;
    const cost = 0.5 + t.m.capacity / (2 * (1 + t.m.blood));
    return t.seat === me ? -cost : cost * RUSH_SHARE[relationTo(view, me, t.seat)];
  }

  /** What it's worth to make this minion Red List (p. 41): nothing on my
   *  own, and more on one that a ready vampire of mine would beat, since I
   *  can then mark it and fight it. docs/red-list-design.md §8 */
  private outlawWorth(view: PlayerView, me: SeatId, id: string): number {
    const t = findMinion(view, id);
    if (!t || t.seat === me) return 0;
    const beaten = (seatOf(view, me)?.minions ?? []).some(
      (m) => m.kind === "vampire" && !m.inTorpor && m.blood > 1 && fells(power(m), t.m) && !fells(power(t.m), m, m.blood - 1),
    );
    return RUSH_SHARE[relationTo(view, me, t.seat)] * (beaten ? 2 : 0.5);
  }

  /**
   * What calling a referendum is worth, by the best choice of terms for this
   * seat. It uses the weights that price a vote, and a point there counts as
   * a point of bleed. A choice that is no good for this seat is worth
   * nothing, so the card keeps its other price.
   *
   * The call loses most of its worth when it isn't likely to pass: this
   * seat's votes and the card's own, against the votes of the seats that the
   * choice takes pool from and half of everyone else's.
   * docs/ai-action-prices-design.md §4
   */
  private callPrice(
    call: NonNullable<Extract<LegalOption, { kind: "playCard" }>["referendum"]>,
    view: PlayerView,
    me: SeatId,
  ): number {
    const w = this.w;
    let best = { value: 0, oust: 0 };
    let terms: Record<SeatId, number> = {};
    for (const choice of call.choices) {
      let value = 0;
      let oust = 0;
      for (const [seat, delta] of Object.entries(choice)) {
        value += delta * this.poolWeight(view, me, seat);
        const pool = seatOf(view, seat)?.pool ?? 0;
        if (delta < 0 && pool + delta <= 0) oust += this.oustWeight(view, me, seat);
      }
      if (value + oust > best.value + best.oust) {
        best = { value, oust };
        terms = choice;
      }
    }
    if (best.value + best.oust <= 0) return 0;
    const ours = (call.votes[me] ?? 0) + 1;
    let theirs = 0;
    for (const [seat, votes] of Object.entries(call.votes)) {
      if (seat !== me) theirs += (terms[seat] ?? 0) < 0 ? votes : votes / 2;
    }
    const price = w.bleedPrey + best.value * w.bleedPerPoint + best.oust;
    // The next referendum that any vampire calls passes automatically, so
    // nobody's votes count against this one (Charming Lobby).
    if (view.nextReferendumAutoPasses) return price;
    return ours > theirs ? price : price * CALL_WITHOUT_THE_VOTES;
  }

  /**
   * Price a play's effect summary.
   *
   * An ABSENT amount counts as ONE, not as zero: a cancel, a wake or a
   * card put into play has no natural size, and treating "no number" as
   * "no value" would price exactly the cards whose whole point is not
   * numeric — which is the trap the summary's own doc warns about.
   *
   * A negative amount is a REDUCTION (a card that takes a bleed away),
   * and it keeps its sign: taking two bleed off an opponent's action is
   * worth about what adding two to your own is.
   */
  private effectValue(effects: PlayEffect[] | undefined): number {
    let total = 0;
    for (const e of effects ?? []) total += (this.w.effectValue[e.tag] ?? 0) * (e.amount ?? 1);
    return total;
  }
}

/** The Methuselahs whom a card in play gives master phase actions to (Rumors
 *  of Gehenna), as terms list them. Undefined for any other card. */
function chosenByCard(view: PlayerView, card: string | undefined): string | undefined {
  const entry = view.seats
    .flatMap((s) => s.permanents)
    .find((p) => p.card.id === card && p.statics.chosenSeatMasterActions !== undefined);
  return entry && (entry.chosenSeats ?? []).join(",");
}

function windowIsOurAction(win: WindowId): boolean {
  return win === "action.announce" || win === "action.effects";
}
