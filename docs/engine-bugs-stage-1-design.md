# Four engine bugs: hand size, Yawp Court, contested cities, and ousting

Status: built December 31, 2026. The owner approved it the same day, with the answers in section 7. Withdrawing (section 4) and borrowed minions (section 4a) were added with that approval.

The tests in `tests/engine/stage-1-bugs.test.ts` showed each bug before the fixes, and also check nearby cases that already worked.

## 1. Hand size doesn't follow who is ready

**What you see.** Nangila Were gives you a hand of 8 while she's ready. When she goes to torpor or burns, you keep the eighth card. When she leaves torpor, you don't draw one. You don't draw when you influence her out either, and that's the most common case.

**Rule.** "Whenever an effect changes your hand size … immediately discard down to or draw up to match" (p. 7).

**Cause.** `emit` in `engine.ts` compares hand sizes only around the events in `HAND_SIZE_EVENTS`. The list misses every event that changes who is ready. Also affected: Christanius Lionel, Carmelita Neillson, Aristotle de Laurent (every hand), Tomaine (your prey's hand), and Khin Aye, who counts ready minions, so any minion can change her bonus.

**Fix.** Add eight events to the list: `WentToTorpor`, `LeftTorpor`, `MinionBurned`, `MinionRemovedFromGame`, `VampireEnteredPlay`, `AllyEnteredPlay`, `VampireTokenEnteredPlay`, and `MinionSectChanged` (Tomaine). Show the vampire's name on the question, not "Hand size".

**When you're asked.** At once, even in the middle of a combat, an action, or a referendum. If an action is resolving, the question waits until it has resolved, as other questions do. The draw or discard uses the existing path, so a card that you're still owed counts as `held-hand-size-design.md` §3 says. `MinionBurned` needs no special order, because the size is read before the vampire leaves. Moves to the uncontrolled region, contests, and control changes already work.

**Effects.** You see one more discard question. Bots already answer it. Nothing hidden is shown.

**Fuzz seeds, in the scratch copy.**

- `SABBAT_CLANS` seed 28 and `LAIBON` seed 4 pass, so both can come back.
- `SABBAT_CLANS` seeds 1 to 40 and 47 all pass, and so do `LAIBON` seeds 1 to 40, 155, 247, and 310, with the smaller allowance in the next point.
- `whileReadyBonus` can go, and so can its use in `handMismatch`. `handMismatch` itself is the check and stays. The allowance also hid a different known bug: Storage Annex takes a card from your hand and you don't draw. Until that's fixed, the check needs a smaller allowance, one missing card for each Storage Annex. Without it, nine of `LAIBON` seeds 1 to 40 fail.
- `LAIBON` seed 155 finishes but no longer plays Rumors of Gehenna, so its test fails. Seeds 32 and 36 play the four cards that it was chosen for.

## 2. Yawp Court: the referendum is called for a vampire who isn't ready

**What you see.** Yawp Court's combat sends the acting vampire to torpor, or burns them, and the vote goes ahead anyway.

**Rule.** "If the acting minion is not ready after the combat, then the action ends and no referendum is conducted" [LSJ 20060902]. That holds even if they leave torpor immediately, for example with Warsaw Station [LSJ 20090325-1].

**Cause.** In `settle`, the `beforeReferendum` step calls `callReferendum` and never asks about the vampire.

**Fix.** Mark the action when its vampire goes to torpor or leaves play during that step. `settle` then ends the action before anybody is asked anything else. A mark is needed, because a check made later would miss a vampire who has already left torpor. As the action ends:

| Part | What happens |
| --- | --- |
| Action's cost | Stays paid. It's paid before Yawp Court is locked [LSJ 20080201]. |
| Lock and once-a-turn limit | Stay. The action was successful, because nobody blocked it (p. 47). |
| Action card | Usually burned already. A card that waits for the vote, such as a Praxis Seizure, must be burned now, as when the vote fails (p. 27). Without this step, it vanishes. |
| "After the action" effects | Still happen, through `afterActionPayoff` (question 1). |
| Bonuses for "the next referendum" | Not used up, because there was none. |
| Log | "No referendum is called: V isn't ready after the combat." |

The log reuses the `ReferendumNotCalled` event with a new optional reason. `narrate.ts` needs the new sentence. `unseenCallCost` in `src/ai/search.ts` reads the same event and skips this reason.

## 3. A title card that wins its contest loses its city

**What you see.** You win the contest for Praxis Seizure: Boston. Your vampire is a prince again, but of no city, so a later prince of Boston doesn't contest the title. Fee Stakes and Crusades do the same.

**Rule.** The winning card is "turned face up … ending the contest" (p. 17). A prince's title belongs to a city, and any title to the same city contests it (p. 39).

**Cause.** `turnContestedDown` saves the title on the `ContestBegan` event and on `ContestedCard`, but not the city. The `ContestWon` step then grants the title with no city, which erases the vampire's own record of it.

**Fix.** Add an optional `city` in both places, and pass it on when the title comes back. If the title is itself contested at that moment, take the city from `titleContest`.

**Effects.** A record without a city works as it does today. `wire.ts` doesn't change: `ContestBegan` is already public, and so is the city.

## 4. An ousted Methuselah's master cards stay in play

**What you see.** Alice puts Haven Uncovered on Bob's vampire and is ousted. The card stays, and everybody can go on using it.

**Rule.** "If you are ousted, all the cards you control are removed from the game" (p. 37). You control a master card that you played, "even if it is played on a card controlled by another Methuselah" (p. 16). A minion card belongs to the controller of the minion it's on (p. 10), so it stays. So do cards that you own and somebody else controls (p. 16, p. 37).

**Cause.** The `Ousted` step clears the seat's own minions and cards, and nothing else.

**Fix.** In `oustBatch`, before the `Ousted` events, remove each card that the leaving Methuselah controls on other minions. Two details matter:

- **Ask `seatTargetedThrough` who controls the card, never `entry.controller`.** That field names the player of the card, even for a minion card such as Pulled Fangs. Using it would wrongly remove minion cards.
- **Go through `burnPermanent`, with a new "removed" option.** It takes away a title that the card gave and runs the card's own "leaves play" step. The card doesn't go to an ash heap.

**The other cards involved:**

- **A rival's master card on a vampire who leaves** disappears today. It should burn to its owner's ash heap, because cards on a removed card are burned (p. 16). The same loop does this.
- **Contested cards** need no change: contests already ignore an ousted seat's claims.
- **Granted effects** end by themselves, because the game reads them from the cards in play.
- **Cards on a vampire who is out of play** (contested or uncontrolled) should be dropped by the `Ousted` step, or they come back with the vampire.
- **Conservation:** the fuzz check follows only crypt cards, so it wouldn't notice a lost library card. The new tests check the ash heaps.

**Withdrawing.** Today the `Withdrew` step only marks the seat as out, so a withdrawn player's Aristotle de Laurent still gives everybody +1 hand size. Page 38 doesn't say what happens to the cards, and I found no ruling. The owner's house rule is that they leave the game, as for an oust (question 2). `resolveWithdrawal` uses the same removal as `oustBatch`, after the cards that answer a withdrawal (`onSeatWithdrew`) and before the `Withdrew` event, which then clears the seat as `Ousted` does. A withdrawal still isn't an oust: the predator gains nothing, and `onSeatOusted` stays silent. A Life Boon that another Methuselah holds on the withdrawer still takes the point.

## 4a. A borrowed minion outlives its ousted owner

**What you see.** Bob takes Alice's vampire with Puppet Master or Malkavian Dementia, and Alice is ousted. When the loan ends, Bob keeps the vampire.

**Rule.** "The stolen minion is removed from the game when he should return to a Methuselah who has been ousted" [ANK 20181110]. If the borrower is ousted, the minion is removed from the game too [ANK 20181110] [LSJ 20081105]. The `Ousted` step already does that.

**Cause.** `returnBorrowedMinions` leaves the minion where it is when its Methuselah is out.

**Fix.** Remove the minion from the game at the moment the loan ends, not when its Methuselah leaves. It goes through the engine's existing removal of a minion, so the cards on it go where that removal sends them, and a rival's cards burn to their owners' ash heaps (p. 16). A Methuselah who withdrew counts as out too, under the same house rule.

## 4b. What the review changed

A review on December 31, 2026 found that these cases also needed fixes:

- **A question can lie above a frame that is ending.** An ally that burns as a combat ends can raise a discard, and `pop` then removed the question and ended the combat twice. `drop(frame)` removes that frame wherever it is. Use `pop` only before any event.
- **Going to torpor isn't being in torpor.** A vampire is already not ready at `TorporPending`, but nobody discards then, because Minor Boon can still save her. `ENDS_READY` compares the hand size with what it was before that. `TorporPrevented` is on the list too, for a draw that was missed in between.
- **A trophy follows its vampire.** It's the one master card that the vampire's controller controls (p. 9).
- **A Methuselah who is leaving isn't asked to discard,** whether they're ousted or they withdraw.
- **A rival's master card on a leaving Methuselah's out-of-play vampire** goes to its owner's ash heap too (p. 16).

## 5. Effects on saves and seeded games

A save replays its commands, so one can stop loading if a fix changes a question in it. Fixes 1, 2, and 4 can add or remove questions. Fix 3 matters only if a later vampire claims the same city. Seeded games can change from the point where a fix applies.

## 6. Test plan

1. Build each fix until its tests in `stage-1-bugs.test.ts` pass.
2. Add tests for the parts marked "not tried", and for a discard question during a referendum and beside a held replacement.
3. Bring back the two seeds, narrow the allowance, replace seed 155, and correct the notes in `sabbat-clans-13.test.ts` and `laibon-2.test.ts`.
4. Run `npm run check` and `npm run simulate:politics`. Both passed on December 31, 2026.

## 7. Questions for the owner

The owner answered yes to all three on December 31, 2026, and accepted that some existing saves might not load.

1. **After Yawp Court ends an action, can players still use "after the action" cards?** The ruling says only that "the action ends". Recommended: yes, because even after a failed action such cards "can still be used afterwards" [LSJ 20041022] [ANK 20220118]. The rulings that forbid it are about cards that end the action themselves [RTR 20180719].
2. **When a Methuselah withdraws, do their cards leave the game, as for an oust?** Recommended: yes. This is my reading, not a citation: to withdraw is to "end your participation in the game" (p. 38), and today the cards of someone who has left still affect everybody.
3. **Do we leave the other gaps in `held-hand-size-design.md` §9 for later?** They are Raptor's penalty, Fleshforge Chamber, and Storage Annex. The Bitter and Sweet Story has one too: gaining a victory point draws no cards. Recommended: yes, as one later piece.
