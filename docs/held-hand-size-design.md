# Hand size while a card isn't replaced yet

Status: approved by the owner with the recommended answers in §6, and built on
2026-12-24.

This is the other half of defect 9 in `docs/brujah-camarilla-design.md`. The
first half was `docs/replacement-timing-design.md`.

A *held replacement* is a card that you're owed but don't draw yet, such as
after Dodge ("Do not replace until after combat").

## 1. The rule

- **Page 7:** "cards that are replaced later reduce your hand size for the
  duration of the effect". When a hand size changes, or cards are added or
  removed, you "immediately discard down to or draw up to match" it.
- **Page 50 (Mirror Walk):** with a hand size of 7 before you play it, "you now
  have a hand size of 6 until your discard phase".
- **[ANK 20180318] (Dreams of the Sphinx):** cards that aren't replaced count
  against the hand size.
- **[ANK 20180318] [ANK 20231229] (Hagar Stone):** the hand size is effectively
  lower, so additional draws require a discard.
- **Page 52 (Visit from the Capuchin):** a card that isn't replaced burns no
  counter when you play it, only when you replace it.

## 2. What went wrong

`handSizeOf` didn't count held replacements. A hand that was short because of one
looked like a hand with room in it. When the held card arrived, nothing checked
the hand again, so the extra card stayed until your hand size next went down.

| Case | Before | By the rule |
| --- | --- | --- |
| **The hand size grows.** You play Mirror Walk, and then lock Dreams of the Sphinx for +2. | You draw up to 9, and Mirror Walk's replacement makes 10. | You draw up to 8, and the replacement makes 9. |
| **You draw, then discard down.** You're owed a card, and Beckett draws 3. | You discard 2, and end with 8. | You discard 3, and end with 7. |
| **You draw back up.** You play Lupine Assault. | You draw up to 7, and its replacement makes 8. A test expected that 7. | You draw up to 6, and the replacement makes 7. |
| **Two draws are owed at once.** See the following paragraph. | You can end with 8. | You end with 7. |

**The last case came with version 0.14.25.** The draw fix caused it. You
play a card with Count Vladimir Rustovitch, and then play a wake inside that
card's as-played window. Both replacements wait for the window to close.
Vladimir's additional card comes between them, when the hand still looks short,
so you're never asked to discard. Duality and Ira Rivers use the same check.

**How common it is.** I played 130 random games with the preconstructed decks and
compared every hand with its hand size, less the held cards. In 1.85 million
comparisons, that count was right except in these cases:

- One game had the Vladimir case.
- Twelve games had a separate bug, which §5 describes.

The first three cases didn't come up in those games. The tests show them.

## 3. The change

1. **One count.** A new function in `derived.ts`, `heldReplacements`, counts the
   replacements that a Methuselah is still owed. It reads the records that the
   releases use, so there's no second record that could drift:

   | Waiting for | Where it's recorded |
   | --- | --- |
   | Your unlock phase, or a discard under Port Authority | `delayedDraws` |
   | Your influence phase | `delayedDrawsInfluence` |
   | Your discard phase | `delayedDrawsDiscard` |
   | Nothing more, except a discard that comes first | `drawsDue` |
   | A condition, such as diablerie | `drawWhenCondition` |
   | The card to leave play | `drawWhenLeavesPlay` |
   | The end of the action, combat, or turn | `drawAfter`, `drawAfterCombat`, `drawAfterTurn` |
   | An as-played window to close | `owedDraws` with `draw` set |
   | A card still being played | `heldReplacement`, only for the kinds that aren't in a list yet |
   | An earlier Infernal Pursuit replacement | `replaceExtraOwed` with `waiting` set |

2. **The hand size.** `handSizeOf` subtracts that count and stops at 0. Every
   draw-up and discard-down already asks `handSizeOf`, so no card changes.
   `reconcileHandSize` loses its own count of owed draws.
3. **Release, then draw.** Every hold that ends moves to one list in the game
   state, `drawsDue`, which `heldReplacements` also counts. Taking a card off that
   list and drawing it happen together, so the hand and the hand size rise
   together. A due card waits while its owner still has to discard down, and then
   `settle` draws it before anything else goes on. When Psyche! queues a combat,
   the discard goes on top of the new combat's frame, so both come first. So do
   the questions that a replacement asks, such as Learjet's [PIB 20110718]. The
   window for Minor Boon waits for the discard too.
4. **Sonar.** Its release draws up to the hand size. It becomes one replacement
   for each card, like the others. That also makes it burn a counter from Visit
   from the Capuchin, as page 52 says.

## 4. What doesn't change

- When a held card is replaced, except for Lupine Assault (§5).
- Infernal Pursuit, which counts the cards it drew and not the hand size.
- Learjet, which always discards one card.
- Deal with the Devil: you still end with a full new hand. With Visit from the
  Capuchin in play, its replacement should burn a counter, and it doesn't. That
  isn't part of this change.
- A canceled card: its hold ends, and it's replaced normally.

## 5. Related bugs, now fixed

The owner approved the first two. The review of this change found the third,
which the change would have made more common.

- **A Discipline from your hand after diablerie isn't replaced.** Page 35 says to
  "draw back up to their hand size as necessary". The engine attached the card
  and drew nothing, so the hand stayed one card short. This was the bug from the
  12 games.
- **Lupine Assault is replaced too early.** The card says "until your influence
  phase", but it was built with the unlock phase hold. It has its own hold now,
  `delayedDrawsInfluence`.
- **A question raised as a turn ends was lost.** When a borrowed vampire with a
  hand size bonus went home, the new turn's frame replaced the discard question
  and not the old turn's frame. Nobody discarded, and the old turn stayed on the
  stack for the rest of the game, with its "this turn" bonuses.

## 6. The owner's answers (2026-12-24)

1. **When a bonus and a hold end together, do you discard before you see the
   replacement?** This happens with Rage of Apedemak and Dodge as combat ends,
   and with Dreams of the Sphinx and Sonar as the turn ends. You keep the same
   number of cards either way, and no ruling covers it. **Yes:** the bonus lasts
   for "this combat", and the replacement comes "after combat".
2. **Can you withdraw if your hand is short only because of held cards?** Page 38
   asks for an empty library and "less than a full hand". **No:** page 7 lowers the
   hand size, so that hand is full.
3. **Are the first two bugs in §5 fixed in the same change?** **Yes.**

## 7. Effects outside the rules

- **Saved games:** a save replays its commands. One stops loading if a hand in it
  now draws or discards differently.
- **Table:** you're asked to discard in some cases where you weren't before.
  Nothing new is drawn on the screen.
- **Bots:** no bot code reads the hand size, so they need no new policy.
- **Fuzz seeds:** some might need replacing, because the random games change.

## 8. Tests

`tests/engine/held-hand-size.test.ts` has a test for each kind of hold, each
case in §2, and each answer in §6. The fuzz games with real decks also check at
every decision that each hand matches its hand size, or is smaller with an empty
library. The games in `fuzz-game.ts` can't check that, because their vampires
that raise a hand size are dealt into play beside hands of 7.

## 9. Not included

Page 7 says to draw up or discard down whenever a hand size changes. The engine
does that when a card enters play, leaves play, moves, or changes controller, and
when a temporary bonus ends. Since December 31, 2026, it also does that when who
is ready changes (`docs/engine-bugs-stage-1-design.md` §1). These changes are
still missed, and the owner left them to do later as one piece:

- **A combat starts or ends:** Raptor's penalty.
- **A card from your hand is put on a card in play:** Fleshforge Chamber. The hand
  isn't drawn back up.
- **A card from your hand is taken by a card in play:** Storage Annex. You don't
  draw to replace it.
- **A victory point is gained:** The Bitter and Sweet Story. No cards are drawn.

They're older than this change, and they need their own design.
