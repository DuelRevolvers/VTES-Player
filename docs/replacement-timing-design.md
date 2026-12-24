# When a played card is replaced

Status: approved by the owner and built on 2026-12-24.

This fixes the timing half of defect 9 in `docs/brujah-camarilla-design.md`.

## 1. The rule

- **Page 7:** cancels and wakes "are the only effects allowed during the 'as
  played' time period of another card. Even drawing to replace cards, comes
  after this time period."
- **[LSJ 20061207]:** cards aren't replaced during the as-played window.
- **Page 52 (Visit from the Capuchin):** you play the card, replace it, and then
  draw 4 more. So the replacement comes before the card's effect.
- **[LSJ 20080630]:** a canceled card is replaced normally, and a "do not
  replace until" clause is canceled with it.

The order is: play the card, close the as-played window, draw the replacement,
and then apply the effect or the cancel.

## 2. The defect

`playCard` calls `scheduleReplacement` before it pushes the `cardPlay` frame, and
the last branch there draws at once. So the player of a card holds its
replacement while the window is open, and can use it there. For example, a
Methuselah whose master is canceled can draw a Sudden Reversal and cancel the
cancel with it.

## 3. The change

1. **A new hold, `"asPlayed"`.** The last branch of `scheduleReplacement` returns
   it for a card played through `playCard`, instead of drawing. Every "do not
   replace until" hold stays as it is.
2. **The draw.** When a `cardPlay` frame is quiescent, `settle` makes the draws
   that it owes, marks the frame as replaced, and goes around again.
   `resolveCardPlay` runs on a later pass, after any question that the draw
   raised (Black Market Cache, Shilmulo Tarot, Learjet, Duality) and after
   Infernal Pursuit's additional cards. The frame stays on the stack meanwhile,
   with no more plays offered in it.
3. **A card played inside another card's window.** A cancel or a wake closes its
   own window first, but the outer window is still open. Its draw is recorded on
   the outermost open `cardPlay` frame and is made when that window closes. The draws
   are made in the order that the cards were played. The same goes for a hold
   that a cancel releases.
4. **Ira Rivers.** "When Ira plays a card" is asked with these draws, after the
   replacement, because a draw isn't a cancel or a wake. It's still asked if the
   card is canceled, because a canceled card was played (p. 16).
5. **Hand size.** If a hand grows while a window is open, `reconcileHandSize`
   counts the draws owed by open plays, so that the same card isn't drawn twice.

The `replaceBonusHold` and `playBonusAsked` fields go away, because nothing is
drawn before the frame is pushed anymore.

## 4. What doesn't change

- Cards put into play from the hand by another effect (`playCardFromHand`:
  Concealed Weapon, Pack Alpha). They have no as-played window, and they're
  replaced immediately [LSJ 20080702-2].
- Infernal Pursuit superior, which draws after it resolves.
- Discards, and every delayed replacement.
- When costs are paid.

## 5. Effects outside the rules

- **Saved games:** a save stores commands and replays them. Most still load. One
  stops loading if somebody used a just-drawn card in the same window, or if a
  question from §3 now comes later than the save recorded it.
- **Table:** the hand shows one card fewer until the window closes.
- **Bots:** they need no new policy. They choose from the legal options, and
  those no longer include the replacement.

## 6. Tests

- While the window is open, the hand is one card short, and the library is
  untouched. After it closes, the replacement is there before the effect.
- A Sudden Reversal on top of the library can't answer a cancel of the card that
  would draw it.
- A canceled card is replaced once, with and without a "do not replace" clause.
- A cancel and a wake played in another card's window are replaced only after
  that window closes, in the order played.
- A wake played outside an as-played window is replaced before the next
  decision (On the Qui Vive, p. 50).
- Visit from the Capuchin: its own replacement, and then 4 cards.
- Black Market Cache, Learjet, Duality, and Infernal Pursuit: each question is
  answered before the card takes effect.
- Ira Rivers: asked after the window, and also for a canceled card.
- An empty library draws nothing, and the card still resolves.
- The full check, which includes the fuzz seeds and their log replay.

## 7. Not included

`handSizeOf` ignores held replacements in general, but page 7 says that cards
replaced later reduce your hand size. That's the other half of defect 9, and it
needs its own review.
