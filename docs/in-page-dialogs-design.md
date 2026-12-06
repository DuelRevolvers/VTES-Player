# In-page dialogs

Built in 0.12.01. Owner request, 2026-12-05: replace the browser's own
pop-ups with ones drawn by the platform.

## 1. What changed

Every `confirm`, `prompt` and `alert` the platform used is now one of three
functions in `src/ui/dialog.ts`:

| Function     | Replaces  | Resolves with                                   |
| ------------ | --------- | ----------------------------------------------- |
| `askConfirm` | `confirm` | `true` for the yes button, otherwise `false`    |
| `askText`    | `prompt`  | the text in the box, or `null` for a cancel     |
| `tell`       | `alert`   | nothing; it resolves when the box is closed     |

Each question names its yes button after the act: **Delete**,
**Overwrite**, **Rename**, **Leave**, **Load**, **Keep**, **Save** or
**Remove**. A question that can't be undone marks that button as
dangerous (`danger: true`), which draws it in the blood colour.

The questions that changed:

- **Deck Builder:** overwrite a saved deck, delete a deck, rename a deck,
  and remove the cards this player can't deal.
- **Saved games:** keep the last game, rename a save, delete a save, and
  load a save that doesn't record its bot seats.
- **Menu and lobby:** leave a table, delete every recorded result, and load
  a backup.
- **Game table:** save the game, leave the game, remove a player (the host
  only), a rejected move, and a game file that can't be loaded.

The Deck Builder's **Save before closing?** box was already in the page
(0.11.17). It's unchanged.

`tests/ui/in-page-dialogs.test.ts` fails if any file under `src` calls the
browser's boxes again.

## 2. The page no longer freezes while a question is open

This is the one difference that matters. While the browser's box was open,
nothing on the page ran: no bot moved, no network message arrived, and no
timer fired. The new boxes don't stop anything. That has two consequences
for code that asks a question:

1. **Read what the question is about before asking.** **Save this game**
   takes its snapshot at the click, so the save holds the game as it was
   when you clicked, not when you finished typing the name. Before 0.12.01
   those were the same moment.
2. **Check that it's still there after the answer.** The overwrite and
   remove-cards questions check that the same deck draft is still open
   before they change it.

The table keeps playing while a question is open. Bots move, and the pass
clock, if the host turned it on, keeps counting. So the clock can pass for
you while a box is open, just as it would if you were looking away. It
still never runs on your own turn (`docs/pass-timeout-design.md` §0).

**Save, then close** in the Deck Builder now waits for the overwrite
answer with `await`. **Overwrite** saves and closes the deck. **Cancel**
leaves it open. The browser's box did this by freezing the page, and the
`await` does it by holding the step until the answer comes.

## 3. How the box behaves

The box follows the same pattern as **Save successful** (`notice.ts`,
`docs/deck-builder-design.md` §19):

- It goes on `document.body`, outside the root each screen repaints, so a
  repaint can't remove it.
- It holds the keyboard. It listens on the window in the capture phase and
  stops every key from reaching the page, so a table shortcut can't act
  behind it. Typing in the text box still works.
- **Enter** answers with the focused button. From the text box, Enter
  means yes, as it did in the browser's box. **Escape** cancels. **Tab**
  moves between the box's own controls only.
- Focus starts on the yes button, or in the text box with its text
  selected, as in the browser's boxes.
- A click on the dim backdrop cancels, as in **Save before closing?**. It
  counts only when the press also started on the backdrop, so dragging to
  select text in the box and letting go outside it doesn't cancel.
- Only one question shows at a time. A second question waits until the
  first is answered.
- Everything people typed, such as deck names and seat names, is inserted
  with `textContent`, never `innerHTML`.
