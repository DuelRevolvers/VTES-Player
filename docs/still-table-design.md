# Table cards that don't move

Owner-approved 2026-12-31, from a mockup. Locking, bleeding, adding a counter, or equipping moves no other card, at every card size. UI only: the engine, the option ids, and `GameTransport` don't change.

## 1. A card's place

- **A card that can lock has a square space,** as wide and as tall as its scan is tall. An unlocked scan is at the left of its space. A locked one turns inside it. An uncontrolled card doesn't lock, so its space is the size of its scan.
- **Attached cards use the spare part of the square,** in one column at its right edge, over the end of a locked card. When there are too many for the height, they overlap. An attached card that locks turns inside its own small space.
- **Nothing grows under a card.** Counters, badges, and the transfer buttons lie on it, at every size. Where Disciplines are shown (80 px and up), they have one line, reserved for every minion and cut short if it's too long, with the whole list in the tooltip.
- **A locked copy leaves its stack** of identical cards and takes a free place. The stack and the other cards stay.

## 2. Sections

Each section grows from its own corner of the playfield: Ready from the top left, Torpor in one column from the top right, Uncontrolled from the bottom left, and Cards in play from the bottom right. An empty section takes no room, so the "Empty:" line is gone.

- Torpor goes under Ready where, beside it, it would leave Ready a single column.
- Uncontrolled and Cards in play share the bottom row in a way that depends only on the playfield's size and the card size, so one growing doesn't move the other.
- In a playfield that's too full, the lower sections come right under Ready and grow downward, so a card added to one goes to the end of the scroll. Copies in a stack count as if they had left it, so a copy that locks never changes this.
- A minimized playfield has every section in turn, with no badges. The full-width view has no gaps, and is as tall as its cards.

**A card that leaves keeps its gap** until another card arrives in that section. Gaps at the end of a section are dropped. The places are view state for this viewer (`src/ui/places.ts`, pure), so a loaded or replayed game starts without gaps.

## 3. Playfields and Auto

- **A playfield's size doesn't depend on what's in it.** Playfields in a column share its height equally. One that's too full scrolls by itself, with a visible scrollbar, and keeps its place across a repaint. The table itself doesn't scroll, except in a window too short for the smallest playfield.
- **The header is one line,** whatever badges or buttons it holds.
- **Auto** gives each column the largest even width from 44 to 108 px at which four ready minions, four uncontrolled cards, and two cards in play fit, with room for one card in torpor. It's calculated from the size of the playfield and never from the cards in it, so it changes only with the window, the number of playfields in the column, **Card size**, or a minimized playfield.
- A minimized playfield (40 px) is as tall as its cards, as before, and the others in its column share the rest.

## 4. What can still move a card

- A new card that starts another row in a full playfield moves that player's other sections.
- The first card in an empty section, or the last one to leave, can move that player's cards in the section beside it (Torpor beside Ready, and Uncontrolled beside Cards in play), because an empty section takes no room.
- A banner over the table (a lost connection or a rewind request, for example) makes the table shorter while it shows.
- Resizing the window, changing **Card size**, and minimizing a playfield resize the cards.
- `playMoves` slides a card only when its place changed. A card that turns in its space hasn't moved.
