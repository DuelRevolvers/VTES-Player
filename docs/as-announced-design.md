# The "as the action is announced" window

Built 0.11.89. Owner ruling 2026-11-29: move [ANK 20190425] into the
shared gate, and let the rules decide whose cards close the window.

## 1. The rule

[ANK 20190425], attached to about 40 cards in the KRCG rulings:

- "Cards and effects that are played 'as the action is announced' must be
  played before playing 'regular' action modifier or reaction cards."
- "Must be played (as well as other 'as the action is announced' action
  modifiers) before action modifiers that are not explicitly played 'as
  the action is announced' (e.g., Conditioning)."
- "The ability to fail an action must be used before action modifiers or
  reactions that are not explicitly played 'as the action is announced'."
  (Screamer, Yoruba Shrine.)

[LSJ 20081105]: the acting player gets the first chance to play "as
announced" effects. The impulse order already gives them that.

## 2. Whose card closes it

**Any seat's.** The ruling names a kind of card, "regular" action
modifiers and reactions, and says nothing about who plays it. The window
is a point in the action's timeline, not a privilege of one player, so a
reaction from any Methuselah closes it. Another "as announced" card does
not.

Only CARDS close it. The ruling's wording is "action modifier or
reaction cards"; an in-play ability used in state A does not.

## 3. The one reading

`asAnnouncedOpen(ctx, af)` in `compile.ts`:

1. State A, with no block attempt underway (the reading every
   "as announced" gate already used).
2. No `CardPlayed` since this action's `ActionAnnounced` whose mode is an
   action modifier or reaction and is not `playedAsAnnounced`.

`CardHandler.playedAsAnnounced(mode)` is per MODE: Form of the Cobra's
superior is played as announced, its strike is not; Approximation of
Loyalty's basic is, its superior is not. `compileSpec` answers it from
`onlyAsAnnounced` and `asUndeadRecruit`; a bespoke handler declares it.

Readers, all through the one helper:

- `onlyAsAnnounced` in `rulesHold` (every spec card that prints it)
- `asUndeadRecruit` (Paths in Two Worlds), which had no state-A check
- `atAnnouncement` locations (Creepshow Casino, Warsaw Station, Club
  Illusion)
- an ally's `burnToFailAction` (Screamer)
- Yoruba Shrine's action half
- Approximation of Loyalty, whose private `modifierOrReactionPlayed` is
  gone

## 4. Found

- **Seduction and Form of the Cobra's superior print "Only usable as the
  action is announced" and had no gate at all.** Seduction's spec comment
  said the rule was "naturally satisfied", which is false: it was playable
  after a block attempt failed. Both now carry `onlyAsAnnounced`.
- **Paths in Two Worlds** checked the recruited card's sub-type but not
  the timing, so it was playable late in the action.
- The old Approximation test used Seduction as its "regular" modifier.
  Seduction is itself an "as announced" card, so under the ruling it does
  NOT close the window; the test now uses Conditioning, with a second test
  that Seduction leaves it open.

Tests: `tests/cards/as-announced.test.ts` and the Approximation block in
`tests/cards/keepers-titles.test.ts`.
