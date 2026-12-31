# The selection panel

Owner-approved 2026-12-31, from a mockup. A choice that combines players, minions, or cards is one row for each, with a selector and one **Confirm** button, instead of a button for each combination. UI only: the engine, the option ids, and `GameTransport` don't change.

## 1. When it's used

A set of options is one *selection* when all of these are true:

- The options are the same kind and agree on everything except one list of ids: `seats`, `minions`, `pick`, or the cards taken from another minion (`equip:`).
- At least one option in the set has two or more ids. "Choose a Methuselah" stays a row of buttons.

An allocation (`alloc=`) is a selection too, with points in place of check marks. The panel replaces the old **Allocate N points** dialog.

`src/ui/selection.ts` is pure. It turns a decision into the panel's rows and matches a draft to an option. **It never builds an option id,** so a draft with no matching option can't be confirmed.

## 2. The panel

- **Place:** over the table, above the hand. The hand and the bottom bar don't move. If a combat or referendum window is open, then the panel is over that window.
- **Header:** the card's name, a plain question, and what the card lets you choose.
- **Rows:** players in table order, you first, tagged "your prey" and "your predator". Minions and cards are grouped by player, or by the minion that has them, with the card's scan.
- **What a player would pay or gain** is on the row, with the reason, pool before and after, and "ousted" at 0. The amount never comes from the option's `perSeat`: that's a floor, and it leaves out Empires Fall's and Eat the Rich's extra 3. One pure function in `src/cards/effects/` works out what a chosen player burns, and `applyReferendum` and the panel both call it, so they can't disagree. A card without such an amount shows none.
- **Points** use **–** and **+** buttons, not a text box.
- **A row that can't be added** to the current draft is gray, and the summary says why. "Can be added" means that some legal option contains the draft and that row.
- **Summary line:** what the draft does, or what's missing.
- **Clear** empties the draft. **Confirm** is off until the draft matches an option. Choosing nobody can be confirmed only where the engine offers it.
- **Hide panel** and **Show panel** are in the bottom bar. Hiding keeps the draft.

## 3. Opening and closing

- When every option except the one that moves on belongs to the selection, the panel opens by itself.
- Otherwise, one tile opens it: in the bar, the full list, or the menu on the minion's card. The separate combinations are never listed beside it.
- A draft belongs to one decision (`dp.seq`). It survives a repaint, and a new decision clears it.
- A bot's hint for one of these options points at the panel or at the tile that opens it.
- Only the deciding player sees the panel. Nothing in it uses information that the player can't see.
- Each row is a real button, so Tab and Space work. A repaint keeps the focus and the scroll position. The misclick guard covers **Confirm**, as it covers every option.

## 4. What isn't covered

These combinations still have a button each, because their options don't have the shape in section 1:

- **Versions of a card in hand,** such as Amici Noctis (`to`) and Gurchon Hall (`target`). The card's own menu asks about them one step at a time.
- **Two discards to pay to cancel a card** (`cancelpay:`). The pair is one part of a payment choice that has other prices beside it.
- **Master cards discarded to burn a card in play** (`razeMaster`). The discard is a cost beside the choice of who is burned.
- **Terms asked one at a time,** such as Revolutionary Council's. Each answer is a decision of its own.
