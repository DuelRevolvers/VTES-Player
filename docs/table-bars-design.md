# The two fixed bars

Owner-approved 2026-12-23, from a mockup. The table screen has a top bar and a bottom bar. Each keeps one size, shape, and place for the whole game, so the table never moves. UI only: the engine, the option ids, and `GameTransport` don't change.

## 1. Top bar: 100 px

It replaces the stage band (`actionStrip`, `voteStrip`, `combatStrip`), the tip row, and the floating **Continue** pop-up. It has three sections:

- **Now:** a title, the step tracker, and the facts for the innermost action, combat, or referendum. With none on the stack, it names whose phase it is, with the master phase actions or transfers left. A minimized window's **Restore** button (`#stagewin-restore`) is here.
- **Cards played:** one row, newest first: the scan, the name, who played it, its mode, what it chose, and whether it was canceled. It merges `chainFor` with the `cardPlay` frames, with no card shown twice.
- **Latest event** (`#playback`): the scene now playing, with "N more" and **Skip** (`#pb-continue`, same key) while others wait. When the queue is empty, the last scene stays, without **Skip**.

Nothing that the old strips said is lost. What doesn't fit in a section goes in its tooltip: each possible blocker's intercept, votes by seat and by source, strikes, damage to come, and the referendum's terms. The round, the range, the terms, the running vote, strikes, and damage to come are visible text only while no window over the table shows them, which is while it's minimized. The steps are only here: the windows have no step row (owner-approved 2026-12-24).

**The header** (owner-approved 2026-12-24) keeps **Undo**, **Undo action**, and **Leave**. Everything else is in **☰ Menu**, in three groups. The panel is drawn even while closed, so each item keeps its handler and its shortcut key. A combat or vote always opens its window, and nothing pops up to say the table is waiting: the bottom bar does, and also says who nudged you.

## 2. Bottom bar: 88 px, under the hand

| Part | Holds |
| --- | --- |
| Left | "Your decision" or "Waiting", a plain question, and one short reason. The reason follows the phase tips setting. No window ids or sequence numbers. |
| Middle | The choices, or one line that says where they are: lit cards, the window, or the menu over the table. A transfer plan's text and buttons go here too. |
| Right | The one option that moves on (**Pass**, **End minion phase**, **Don't block**, **Done**), then **Hint**, the clock, and **Wait**. |

- **Color:** a gold top line and label mean that the game is waiting for you. While someone else decides, the bar is gray. Choices are muted gold. The option that moves on is neutral, so it doesn't look recommended. A block that would fail is weaker still, and says why.
- **Clicking a card is unchanged:** a lit card on the table or in the hand opens its own menu of what it can do.
- **There is one `#decision`,** which the keys, the clock, the misclick guard, and the tutorial find. While a combat or referendum window is open, `#decision` is that window's footer, and the bottom bar keeps its size and says so.
- **Taller content opens over the table,** above the hand, and never makes the bar grow: the hand play menu, the card picker, and the Hint panel.
- The row of playable card scans is only in a window's footer. Under the hand, the lit hand is directly above.

## 2a. Choices as a grouped grid

Owner-approved 2026-12-23, from a second mockup. A list of choices is never one long line of buttons, and the bar never scrolls.

- **In the bar:** up to six choices sit in an even grid, three across and two down, each with a name and a short detail. With more than six, the first five show, and the sixth spot is **Show all N choices**.
- **The full list** opens over the table, above the hand, as tall as it needs to be. It has labeled groups of equal-sized tiles, and a tile about a card shows that card's scan. **Hide list**, in the list and in the bar, closes it. It stays open for later long lists until the player hides it.
- **Groups follow the question:** by player when the choices are cards or players at the table (you first, then around the table, with "your prey" and "your predator"), otherwise by what the choice does.
- **What is listed:** in the minion phase, a minion's actions stay on the minion, and the bar says to click a lit card. In every other decision, choices that belong to a card on the table are listed too, as well as being on the card. A card with more than eight choices gets one tile, which opens that card's menu. Plays from the hand are one tile that closes the list and points out the lit cards.
- **The menu on a clicked card** uses the same tiles and group labels, with the card's name and the number of choices at the top. The one-question-at-a-time steps for big menus are unchanged.
- **In a window's footer,** the same groups and tiles are used, without **Show all**.
- **A choice of several players, minions, or cards** isn't a tile for each combination. It uses the selection panel: `docs/selection-panel-design.md`.

The pile boxes on each mat (Crypt, Library, Hand, Ash, Contested) are one row of equal height, 20 px. Only the ones that open have a border.

`src/ui/choices.ts` is pure: it turns options into groups and tiles, and never builds or changes an option id.

## 3. Words

`src/ui/bars.ts` is pure and derived, like `phasetips.ts`: it reads public state, and another seat's options never. Its questions are a `Record` over `WindowId`, so a new window is a compile error until it has one. A label for the option that moves on may say more than the engine's label only where the engine makes it true.
